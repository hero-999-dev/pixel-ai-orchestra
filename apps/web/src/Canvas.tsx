import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type EditGuardMode, type State } from './api.ts';
import { Terminal } from './Terminal.tsx';

/** Visual workspace: CLI session boxes + project diamonds + role-labelled connectors. */

export interface LayoutNode {
  id: string;
  type: 'agent' | 'project';
  agentId?: string;
  projectId?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  sessionId?: string;
  /** The CLI conversation this box last had open; Resume reopens it. */
  conversationId?: string;
}
export interface LayoutLink {
  id: string;
  from: string; // agent node id
  to: string; // project node id
  role: string;
}
export interface Layout {
  nodes: LayoutNode[];
  links: LayoutLink[];
}

const ROLES = ['Reasoning', 'Coding', 'Testing', 'Review', 'Shell'];
const ROLE_COLOR: Record<string, string> = { Reasoning: '#c4b5fd', Coding: '#60a5fa', Testing: '#34d399', Review: '#fbbf24', Shell: '#8a94a8' };
const AGENT_SIZE = { w: 460, h: 320 };
const PROJECT_SIZE = { w: 170, h: 170 };
const uid = () => Math.random().toString(36).slice(2, 10);
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 2;
const ZOOM_KEY = 'orchestra.canvasZoom';
const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100));
const CONFLICTS_SEEN_KEY = 'orchestra.conflictsSeen';
const WORKFLOW_KEY = 'orchestra.lastWorkflow';
const BYPASS_WARNING = 'Bypass permissions: every CLI (Claude, Codex, Vibe, Cursor agent) runs without asking before it edits files or runs commands, anywhere on this computer. Applies to CLI boxes started from now on and to every headless task. Turn it on?';
const GUARD_MODES: { value: EditGuardMode; label: string; title: string }[] = [
  { value: 'queue', label: 'Queue', title: 'One CLI writes to a project at a time; a prompt sent to another CLI of the same project waits until the first one goes quiet' },
  { value: 'warn', label: 'Warn only', title: 'CLIs write freely; a file changed while two of them were working is reported' },
  { value: 'off', label: 'Off', title: 'No edit protection' },
];

/** CLI-only providers and API providers that also ship a CLI (Mistral Vibe) get a terminal. */
const hasTerminal = (agent: any) => !!agent?.provider?.command;

/**
 * Terminal size for a box before xterm has measured it. Sessions used to start at
 * 120 columns, so a TUI such as Codex drew its first screen wider than the box.
 * Cell size matches Terminal.tsx (12px Cascadia Mono ≈ 7.3 × 15 px).
 */
function termSizeFor(n: LayoutNode) {
  const cols = Math.floor((n.w - 4 - 8) / 7.3);
  const rows = Math.floor((n.h - 4 - 40 - 36 - 8) / 15);
  return { cols: Math.max(20, cols), rows: Math.max(5, rows) };
}

interface Props {
  state: State;
  sendTerminal: (sessionId: string, data: string) => void;
  resizeTerminal: (sessionId: string, cols: number, rows: number) => void;
  onTerminalData: (sessionId: string, fn: (d: string) => void) => () => void;
  refresh: () => void;
  flash: (msg: string) => void;
  menuCommand?: string | null;
  onMenuHandled?: () => void;
  onInspectProject: (projectId: string) => void;
  /** Each profile has its own canvas. */
  profileId: string;
}

export function Canvas(p: Props) {
  const { state } = p;
  const [layout, setLayout] = useState<Layout>({ nodes: [], links: [] });
  const [loaded, setLoaded] = useState(false);
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number } | null>(null);
  const [resize, setResize] = useState<{ id: string; sx: number; sy: number; w: number; h: number } | null>(null);
  const [linking, setLinking] = useState<{ from: string; x: number; y: number } | null>(null);
  const [rolePick, setRolePick] = useState<{ linkId?: string; from?: string; to?: string; x: number; y: number } | null>(null);
  const [agentPick, setAgentPick] = useState(false);
  const [ctx, setCtx] = useState<{ x: number; y: number; nodeId?: string; sub?: 'agents' } | null>(null);
  const [assign, setAssign] = useState<{ nodeId: string } | null>(null);
  const [startPick, setStartPick] = useState<{ nodeId: string; resume?: boolean } | null>(null);
  const [orchestraAsk, setOrchestraAsk] = useState<{ projectId: string; name: string } | null>(null);
  const [zoom, setZoomState] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem(ZOOM_KEY));
      if (v > 0) return clampZoom(v);
    } catch {
      /* storage unavailable */
    }
    return 1;
  });
  const [pan, setPan] = useState<{ sx: number; sy: number; left: number; top: number } | null>(null);
  const [conflictsSeen, setConflictsSeen] = useState<number>(() => {
    try {
      return Number(localStorage.getItem(CONFLICTS_SEEN_KEY)) || 0;
    } catch {
      return 0;
    }
  });
  const surface = useRef<HTMLDivElement>(null);
  const saveTimer = useRef<number | undefined>(undefined);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  // ---- zoom: keeps the point under `anchor` (viewport px inside the canvas) fixed
  const setZoom = useCallback((next: number, anchor?: { x: number; y: number }) => {
    const el = surface.current;
    const prev = zoomRef.current;
    const z = clampZoom(next);
    if (z === prev) return;
    const a = anchor ?? (el ? { x: el.clientWidth / 2, y: el.clientHeight / 2 } : { x: 0, y: 0 });
    const lx = el ? (a.x + el.scrollLeft) / prev : 0;
    const ly = el ? (a.y + el.scrollTop) / prev : 0;
    zoomRef.current = z;
    setZoomState(z);
    try {
      localStorage.setItem(ZOOM_KEY, String(z));
    } catch {
      /* storage unavailable */
    }
    if (el) requestAnimationFrame(() => {
      el.scrollLeft = lx * z - a.x;
      el.scrollTop = ly * z - a.y;
    });
  }, []);
  useEffect(() => {
    const el = surface.current;
    if (!el) return;
    // Ctrl+wheel (and touchpad pinch, which arrives as Ctrl+wheel) zooms; a plain wheel still scrolls.
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      setZoom(zoomRef.current * Math.exp(-e.deltaY * 0.0015), { x: e.clientX - r.left, y: e.clientY - r.top });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [setZoom]);

  // ---- load / persist
  useEffect(() => {
    api<Layout>(`/layout?profile=${encodeURIComponent(p.profileId)}`).then((l) => {
      setLayout(l && Array.isArray(l.nodes) ? l : { nodes: [], links: [] });
      setLoaded(true);
    });
  }, []);
  const update = useCallback((fn: (l: Layout) => Layout) => {
    setLayout((prev) => {
      const next = fn(prev);
      window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => api(`/layout?profile=${encodeURIComponent(p.profileId)}`, 'POST', next).catch(() => {}), 400);
      return next;
    });
  }, []);

  // ---- keep nodes in sync with projects/sessions that disappeared
  useEffect(() => {
    if (!loaded) return;
    update((l) => {
      const live = state.sessions.filter((s) => s.status !== 'exited');
      let nodes = l.nodes
        .filter((n) => n.type !== 'project' || state.projects.some((pr) => pr.id === n.projectId))
        .map((n) => (n.sessionId && !live.some((s) => s.id === n.sessionId) ? { ...n, sessionId: undefined } : n));
      // A running session no box shows (started from Classic or the API, or the box lost it on a reload) goes to an
      // idle box of the same CLI, preferring the box that remembers that conversation.
      const shown = new Set(nodes.map((n) => n.sessionId).filter(Boolean));
      for (const byConversation of [true, false]) {
        nodes = nodes.map((n) => {
          if (n.type !== 'agent' || n.sessionId) return n;
          const s = live.find((x) => !shown.has(x.id) && x.agentId === n.agentId && (!byConversation || (!!n.conversationId && x.conversationId === n.conversationId)));
          if (!s) return n;
          shown.add(s.id);
          return { ...n, sessionId: s.id };
        });
      }
      nodes = nodes.map((n) => {
        const s = n.sessionId ? live.find((x) => x.id === n.sessionId) : undefined;
        return s?.conversationId && s.conversationId !== n.conversationId ? { ...n, conversationId: s.conversationId } : n;
      });
      return { nodes, links: l.links };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.projects.length, state.sessions.map((s) => s.id + s.status + (s.conversationId ?? '')).join(), loaded]);

  // ---- menu commands from the Electron shell
  useEffect(() => {
    if (!p.menuCommand) return;
    if (p.menuCommand === 'add-project') void addProject();
    if (p.menuCommand === 'add-agent') setAgentPick(true);
    p.onMenuHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.menuCommand]);

  const nodeById = (id: string) => layout.nodes.find((n) => n.id === id);
  const projectOf = (projectId?: string) => state.projects.find((x) => x.id === projectId);
  const agentOf = (agentId?: string) => state.agents.find((a) => a.id === agentId);
  const linksFrom = (nodeId: string) => layout.links.filter((l) => l.from === nodeId);
  const healthOf = (agentId?: string) => {
    const a = agentOf(agentId);
    return a ? (state as any).providerHealth?.[a.provider.id] : undefined;
  };
  const connectedProjectIds = (nodeId: string) => linksFrom(nodeId).map((l) => nodeById(l.to)?.projectId).filter(Boolean) as string[];

  // ---- add nodes
  const freeSpot = (w: number, h: number) => {
    let x = 60;
    let y = 80;
    for (let i = 0; i < 40; i++) {
      const hit = layout.nodes.some((n) => x < n.x + n.w + 20 && x + w + 20 > n.x && y < n.y + n.h + 20 && y + h + 20 > n.y);
      if (!hit) break;
      x += 80;
      y += 60;
    }
    return { x, y };
  };
  async function addProject(at?: { x: number; y: number }) {
    let path: string | null = null;
    const desk = (window as any).orchestraDesktop;
    if (desk?.pickFolder) path = await desk.pickFolder();
    else path = window.prompt('Absolute path of the project folder');
    if (!path) return;
    try {
      const project = await api('/projects', 'POST', { path });
      p.refresh();
      const pos = at ? { x: Math.max(0, at.x - PROJECT_SIZE.w / 2), y: Math.max(0, at.y - PROJECT_SIZE.h / 2) } : freeSpot(PROJECT_SIZE.w, PROJECT_SIZE.h);
      update((l) => (l.nodes.some((n) => n.projectId === project.id) ? l : { ...l, nodes: [...l.nodes, { id: uid(), type: 'project', projectId: project.id, ...pos, ...PROJECT_SIZE }] }));
      p.flash(`project ${project.name} added${project.commands?.test ? ` (tests: ${project.commands.test})` : ' — no test command detected'}`);
    } catch (e) {
      p.flash(`add project failed: ${(e as Error).message}`);
    }
  }
  function placeProject(projectId: string, at?: { x: number; y: number }) {
    const pos = at ? { x: Math.max(0, at.x - PROJECT_SIZE.w / 2), y: Math.max(0, at.y - PROJECT_SIZE.h / 2) } : freeSpot(PROJECT_SIZE.w, PROJECT_SIZE.h);
    update((l) => ({ ...l, nodes: [...l.nodes, { id: uid(), type: 'project', projectId, ...pos, ...PROJECT_SIZE }] }));
  }
  function addAgent(agentId: string, at?: { x: number; y: number }) {
    setAgentPick(false);
    setCtx(null);
    const pos = at ? { x: Math.max(0, at.x - 40), y: Math.max(0, at.y - 20) } : freeSpot(AGENT_SIZE.w, AGENT_SIZE.h);
    update((l) => ({ ...l, nodes: [...l.nodes, { id: uid(), type: 'agent', agentId, ...pos, ...AGENT_SIZE }] }));
  }
  function placeInstalled() {
    const installed = state.agents.filter((a) => healthOf(a.id)?.installed === true && (a.provider.type !== 'api' || healthOf(a.id)?.authenticated));
    if (installed.length === 0) {
      p.flash('no CLIs found on PATH — install one, then Re-detect');
      return;
    }
    update((l) => {
      const present = new Set(l.nodes.filter((n) => n.type === 'agent').map((n) => n.agentId));
      const adding = installed.filter((a) => !present.has(a.id));
      if (adding.length === 0) return l;
      const nodes = [...l.nodes];
      adding.forEach((a, i) => {
        const col = (nodes.filter((n) => n.type === 'agent').length) % 3;
        nodes.push({ id: uid(), type: 'agent', agentId: a.id, x: 40 + col * 500, y: 40 + Math.floor(i / 3) * 360, ...AGENT_SIZE });
      });
      return { ...l, nodes };
    });
    p.flash(`placed ${installed.length} installed CLI${installed.length === 1 ? '' : 's'}`);
  }
  async function assignTask(node: LayoutNode, input: { request: string; mode: 'solo' | 'orchestra' | 'ask'; projectId: string }) {
    setAssign(null);
    try {
      if (input.mode === 'ask') {
        const r = await api('/ask', 'POST', { projectId: input.projectId, to: node.agentId, question: input.request });
        p.flash(r.status === 'completed' ? `${agentOf(node.agentId)?.displayName}: ${String(r.answer).slice(0, 160)}` : `ask ${r.status}: ${r.explanation?.join(' | ')}`);
      } else if (input.mode === 'orchestra') {
        await api('/orchestra', 'POST', { projectId: input.projectId, request: input.request, force: node.agentId });
        p.flash(`orchestra started — ${agentOf(node.agentId)?.displayName} on the non-QA stages, QA stays Mistral-first`);
      } else {
        await api('/solo', 'POST', { projectId: input.projectId, request: input.request, force: node.agentId });
        p.flash(`task assigned to ${agentOf(node.agentId)?.displayName}`);
      }
      p.refresh();
    } catch (e) {
      p.flash(`assign failed: ${(e as Error).message}`);
    }
  }
  function removeNode(id: string) {
    const n = nodeById(id);
    if (n?.sessionId) void api(`/sessions/${n.sessionId}`, 'DELETE').then(p.refresh);
    update((l) => ({ nodes: l.nodes.filter((x) => x.id !== id), links: l.links.filter((x) => x.from !== id && x.to !== id) }));
  }

  // ---- sessions
  /** `resume`: reopen the box's last conversation (or the folder's latest one this CLI saved) instead of a new one. */
  async function startSession(node: LayoutNode, projectId?: string, resume = false) {
    const targets = connectedProjectIds(node.id);
    const chosen = projectId ?? (targets.length === 1 ? targets[0] : targets.length === 0 ? state.projects[0]?.id : undefined);
    if (targets.length > 1 && !projectId) {
      setStartPick({ nodeId: node.id, resume });
      return;
    }
    if (!chosen) return p.flash('connect this CLI to a project first (drag from its port to a project)');
    const h = healthOf(node.agentId);
    if (h && h.installed === false) return p.flash(`${agentOf(node.agentId)?.displayName}: CLI "${agentOf(node.agentId)?.provider?.command}" is not installed on this computer`);
    try {
      const s = await api('/sessions', 'POST', { projectId: chosen, agentId: node.agentId, ...termSizeFor(node), ...(resume ? { resume: node.conversationId ?? 'latest' } : {}) });
      update((l) => ({ ...l, nodes: l.nodes.map((n) => (n.id === node.id ? { ...n, sessionId: s.id, conversationId: s.conversationId } : n)) }));
      p.refresh();
    } catch (e) {
      p.flash(`${resume ? 'resume' : 'start'} failed: ${(e as Error).message}`);
    }
  }
  const canResumeNode = (n: LayoutNode) => n.type === 'agent' && !!agentOf(n.agentId)?.resumable && !(n.sessionId && state.sessions.some((s) => s.id === n.sessionId && s.status !== 'exited'));
  /** After a crash: reopen every closed box that remembers its conversation. */
  async function resumeAll() {
    const closed = layout.nodes.filter((n) => canResumeNode(n) && n.conversationId);
    if (!closed.length) return p.flash('no closed CLI box remembers a conversation');
    for (const n of closed) await startSession(n, undefined, true);
    p.flash(`resumed ${closed.length} CLI box${closed.length === 1 ? '' : 'es'}`);
  }
  async function changeFolder(node: LayoutNode) {
    const desk = (window as any).orchestraDesktop;
    const path = desk?.pickFolder ? await desk.pickFolder() : window.prompt('New folder');
    if (!path || !node.projectId) return;
    const previous = node.projectId;
    try {
      const pr = await api('/projects', 'POST', { path });
      update((l) => ({ ...l, nodes: l.nodes.map((x) => (x.id === node.id ? { ...x, projectId: pr.id } : x)) }));
      if (pr.id !== previous) await api(`/projects/${previous}`, 'DELETE');
      p.refresh();
      p.flash(`folder is now ${pr.name}`);
    } catch (e) {
      p.flash(`change folder failed: ${(e as Error).message}`);
    }
  }
  async function setTestCommand(projectId: string, test: string) {
    try {
      await api(`/projects/${projectId}/commands`, 'POST', { test });
      p.refresh();
      p.flash(`test command set: ${test}`);
    } catch (e) {
      p.flash(`could not set test command: ${(e as Error).message}`);
    }
  }
  async function stopSession(node: LayoutNode) {
    if (!node.sessionId) return;
    await api(`/sessions/${node.sessionId}`, 'DELETE');
    update((l) => ({ ...l, nodes: l.nodes.map((n) => (n.id === node.id ? { ...n, sessionId: undefined } : n)) }));
    p.refresh();
  }

  // ---- pointer handling (drag / resize / link)
  const toLocal = (e: { clientX: number; clientY: number }) => {
    const r = surface.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left + surface.current!.scrollLeft) / zoom, y: (e.clientY - r.top + surface.current!.scrollTop) / zoom };
  };
  // Dragging the empty background (or any middle-button drag) pans the map.
  const onSurfacePointerDown = (e: React.PointerEvent) => {
    const t = e.target as HTMLElement;
    const background = t === surface.current || t.classList.contains('canvas-inner') || t.classList.contains('canvas-scale') || t.tagName.toLowerCase() === 'svg';
    if (!(e.button === 1 || (e.button === 0 && background))) return;
    e.preventDefault();
    setPan({ sx: e.clientX, sy: e.clientY, left: surface.current!.scrollLeft, top: surface.current!.scrollTop });
  };
  const fitAll = () => {
    const el = surface.current;
    if (!el || layout.nodes.length === 0) return setZoom(1);
    const maxX = Math.max(...layout.nodes.map((n) => n.x + n.w)) + 40;
    const maxY = Math.max(...layout.nodes.map((n) => n.y + n.h)) + 40;
    const z = clampZoom(Math.min(el.clientWidth / maxX, el.clientHeight / maxY, 1));
    setZoom(z);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      el.scrollLeft = 0;
      el.scrollTop = 0;
    }));
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (pan) {
      surface.current!.scrollLeft = pan.left - (e.clientX - pan.sx);
      surface.current!.scrollTop = pan.top - (e.clientY - pan.sy);
      return;
    }
    const pt = toLocal(e);
    if (drag) update((l) => ({ ...l, nodes: l.nodes.map((n) => (n.id === drag.id ? { ...n, x: Math.max(0, pt.x - drag.dx), y: Math.max(0, pt.y - drag.dy) } : n)) }));
    else if (resize) update((l) => ({ ...l, nodes: l.nodes.map((n) => (n.id === resize.id ? { ...n, w: Math.max(300, resize.w + pt.x - resize.sx), h: Math.max(200, resize.h + pt.y - resize.sy) } : n)) }));
    else if (linking) setLinking({ ...linking, x: pt.x, y: pt.y });
  };
  function finishLink(projectNodeId: string, pt: { x: number; y: number }) {
    if (!linking) return;
    if (!layout.links.some((l) => l.from === linking.from && l.to === projectNodeId)) {
      setRolePick({ from: linking.from, to: projectNodeId, x: pt.x, y: pt.y });
    }
    setLinking(null);
  }
  const onPointerUp = (e: React.PointerEvent) => {
    if (linking) {
      const pt = toLocal(e);
      const target = layout.nodes.find((n) => n.type === 'project' && pt.x >= n.x && pt.x <= n.x + n.w && pt.y >= n.y && pt.y <= n.y + n.h);
      if (target) finishLink(target.id, pt);
      else setLinking(null);
    }
    setDrag(null);
    setResize(null);
    setPan(null);
  };
  const onContextMenu = (e: React.MouseEvent, nodeId?: string) => {
    e.preventDefault();
    e.stopPropagation();
    const pt = toLocal(e);
    setCtx({ x: pt.x, y: pt.y, nodeId });
    setRolePick(null);
    setAgentPick(false);
  };
  const startDrag = (e: React.PointerEvent, n: LayoutNode) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, select, input, textarea, .xterm, .port, .resize')) return;
    const pt = toLocal(e);
    if (linking && n.type === 'project') {
      e.preventDefault();
      e.stopPropagation();
      finishLink(n.id, pt);
      return;
    }
    setDrag({ id: n.id, dx: pt.x - n.x, dy: pt.y - n.y });
    e.preventDefault();
  };

  function setLinkRole(role: string) {
    if (!rolePick) return;
    if (rolePick.linkId) update((l) => ({ ...l, links: l.links.map((x) => (x.id === rolePick.linkId ? { ...x, role } : x)) }));
    else if (rolePick.from && rolePick.to) update((l) => ({ ...l, links: [...l.links, { id: uid(), from: rolePick.from!, to: rolePick.to!, role }] }));
    setRolePick(null);
  }
  function deleteLink() {
    if (rolePick?.linkId) update((l) => ({ ...l, links: l.links.filter((x) => x.id !== rolePick.linkId) }));
    setRolePick(null);
  }

  // ---- geometry for connectors
  const center = (n: LayoutNode) => ({ x: n.x + n.w / 2, y: n.y + n.h / 2 });
  const portOf = (n: LayoutNode) => ({ x: n.x + n.w, y: n.y + 28 });
  const edgePoint = (from: { x: number; y: number }, n: LayoutNode) => {
    // intersection of segment from->center(n) with n's bounding box
    const c = center(n);
    const dx = from.x - c.x;
    const dy = from.y - c.y;
    const sx = n.w / 2 / Math.max(1e-6, Math.abs(dx));
    const sy = n.h / 2 / Math.max(1e-6, Math.abs(dy));
    const s = Math.min(sx, sy, 1);
    return { x: c.x + dx * s, y: c.y + dy * s };
  };
  const edges = useMemo(
    () =>
      layout.links.flatMap((l) => {
        const a = nodeById(l.from);
        const b = nodeById(l.to);
        if (!a || !b) return [];
        const s = edgePoint(center(b), a); // leave the CLI box on the side facing the project
        const t = edgePoint(s, b);
        return [{ l, s, t, mx: (s.x + t.x) / 2, my: (s.y + t.y) / 2, col: ROLE_COLOR[l.role] ?? '#d6deeb' }];
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [layout],
  );
  const size = useMemo(() => {
    const maxX = Math.max(1400, ...layout.nodes.map((n) => n.x + n.w + 200));
    const maxY = Math.max(900, ...layout.nodes.map((n) => n.y + n.h + 200));
    return { w: maxX, h: maxY };
  }, [layout.nodes]);

  const projectsWithoutNode = state.projects.filter((pr) => !layout.nodes.some((n) => n.projectId === pr.id));

  // ---- edit guard (simultaneous-edit protection)
  const guard = state.editGuard;
  const newConflicts = (guard?.conflicts ?? []).filter((c) => c.at > conflictsSeen);
  const dismissConflicts = () => {
    const at = Math.max(conflictsSeen, ...newConflicts.map((c) => c.at));
    setConflictsSeen(at);
    try {
      localStorage.setItem(CONFLICTS_SEEN_KEY, String(at));
    } catch {
      /* storage unavailable */
    }
  };
  async function setGuardMode(mode: EditGuardMode) {
    try {
      await api('/edit-guard', 'POST', { mode });
      p.refresh();
      p.flash(`edit guard: ${GUARD_MODES.find((m) => m.value === mode)?.label}`);
    } catch (e) {
      p.flash(`edit guard: ${(e as Error).message}`);
    }
  }
  async function setBypass(on: boolean) {
    if (on && !window.confirm(BYPASS_WARNING)) return;
    try {
      await api('/bypass', 'POST', { on });
      p.refresh();
      p.flash(on ? 'bypass permissions ON — restart running CLI boxes to apply it to them' : 'bypass permissions off');
    } catch (e) {
      p.flash(`bypass permissions: ${(e as Error).message}`);
    }
  }
  const guardAction = (sessionId: string, action: 'release' | 'cancel-queued') =>
    api(`/sessions/${sessionId}/${action}`, 'POST').then(p.refresh).catch((e) => p.flash(e.message));

  return (
    <div className="canvas-wrap">
      <div className="canvas-toolbar">
        <button className="primary" onClick={() => setAgentPick((v) => !v)}>+ CLI session</button>
        <button className="primary" onClick={() => void addProject()}>+ Project folder</button>
        {projectsWithoutNode.length > 0 && (
          <select value="" onChange={(e) => { const pr = state.projects.find((x) => x.id === e.target.value); if (pr) update((l) => ({ ...l, nodes: [...l.nodes, { id: uid(), type: 'project', projectId: pr.id, ...freeSpot(PROJECT_SIZE.w, PROJECT_SIZE.h), ...PROJECT_SIZE }] })); }}>
            <option value="">place existing project…</option>
            {projectsWithoutNode.map((pr) => <option key={pr.id} value={pr.id}>{pr.name}</option>)}
          </select>
        )}
        {linking ? <span className="link-hint">Click a project diamond to connect this CLI</span> : <span className="muted hint">Drag boxes to arrange · drag the ● port of a CLI onto a project diamond to connect it (choose its role) · click a label to change/remove · double-click a diamond to inspect · drag the background to pan · Ctrl+wheel to zoom</span>}
        <label className="guard-mode" title={GUARD_MODES.find((m) => m.value === (guard?.mode ?? 'queue'))?.title}>
          Edit guard
          <select value={guard?.mode ?? 'queue'} onChange={(e) => void setGuardMode(e.target.value as EditGuardMode)}>
            {GUARD_MODES.map((m) => <option key={m.value} value={m.value} title={m.title}>{m.label}</option>)}
          </select>
        </label>
        <label className={`bypass-toggle ${state.bypassPermissions ? 'on' : ''}`} title="CLIs start and run without their own permission prompts (claude --dangerously-skip-permissions, codex --dangerously-bypass-approvals-and-sandbox, vibe --auto-approve, agent --force)">
          <input type="checkbox" checked={!!state.bypassPermissions} onChange={(e) => void setBypass(e.target.checked)} /> Bypass permissions
        </label>
        <div className="zoom" title="Zoom (Ctrl + mouse wheel)">
          <button onClick={() => setZoom(zoom / 1.2)} disabled={zoom <= ZOOM_MIN} title="Zoom out">−</button>
          <button className="zoom-pct" onClick={() => setZoom(1)} title="Reset to 100%">{Math.round(zoom * 100)}%</button>
          <button onClick={() => setZoom(zoom * 1.2)} disabled={zoom >= ZOOM_MAX} title="Zoom in">+</button>
          <button onClick={fitAll} title="Fit everything in view">Fit</button>
        </div>
        {agentPick && <div className="popover"><AgentList state={state} healthOf={healthOf} onPick={(id) => addAgent(id)} /></div>}
      </div>

      {newConflicts.length > 0 && (
        <div className="guard-banner">
          <b>Overlapping edits</b>
          <span className="guard-list">
            {newConflicts.slice(-4).map((c, i) => <span key={i}><code>{c.path}</code> in {projectOf(c.projectId)?.name ?? c.projectId} — {c.writers.join(' + ')} were both working</span>)}
            {newConflicts.length > 4 && <span className="muted">and {newConflicts.length - 4} more</span>}
          </span>
          <span className="muted small">Check these files before either CLI continues.</span>
          <button onClick={dismissConflicts}>Dismiss</button>
        </div>
      )}
      <div className={`canvas ${pan ? 'panning' : ''}`} ref={surface} onPointerDown={onSurfacePointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerLeave={onPointerUp} onContextMenu={(e) => onContextMenu(e)} onClick={() => setCtx(null)}>
        <div className="canvas-scale" style={{ width: size.w * zoom, height: size.h * zoom }}>
        <div className="canvas-inner" style={{ width: size.w, height: size.h, transform: zoom === 1 ? undefined : `scale(${zoom})` }}>
          <svg className="edges" width={size.w} height={size.h}>
            <defs>
              <marker id="arrow" markerWidth="12" markerHeight="12" refX="10" refY="6" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L12,6 L0,12 z" fill="#d6deeb" /></marker>
            </defs>
            {edges.map(({ l, s, t, col }) => (
              <line key={l.id} x1={s.x} y1={s.y} x2={t.x} y2={t.y} stroke={col} strokeWidth={3} markerEnd="url(#arrow)" />
            ))}
            {linking && (() => { const a = nodeById(linking.from); if (!a) return null; const s = portOf(a); return <line x1={s.x} y1={s.y} x2={linking.x} y2={linking.y} stroke="#7dd3fc" strokeWidth={2} strokeDasharray="6 4" />; })()}
          </svg>
          <svg className="edges labels" width={size.w} height={size.h}>
            {edges.map(({ l, mx, my, col }) => (
              <g key={l.id} className="edge-label" onClick={() => setRolePick({ linkId: l.id, x: mx, y: my })} style={{ cursor: 'pointer' }}>
                <rect x={mx - 46} y={my - 12} width={92} height={24} rx={12} fill="#111622" stroke={col} strokeWidth={1.5} />
                <text x={mx} y={my + 4} textAnchor="middle" fill={col} fontSize={12} fontWeight={600}>{l.role}</text>
              </g>
            ))}
          </svg>

          {layout.nodes.map((n) =>
            n.type === 'agent' ? (
              <AgentNode key={n.id} node={n} agent={agentOf(n.agentId)} health={healthOf(n.agentId)} session={state.sessions.find((s) => s.id === n.sessionId)} roles={linksFrom(n.id).map((l) => ({ role: l.role, project: projectOf(nodeById(l.to)?.projectId)?.name }))}
                onDrag={(e: React.PointerEvent) => startDrag(e, n)} onContext={(e: React.MouseEvent) => onContextMenu(e, n.id)} onAssign={() => setAssign({ nodeId: n.id })} onRemove={() => removeNode(n.id)} onStart={() => startSession(n)} onResume={() => startSession(n, undefined, true)} onStop={() => stopSession(n)}
                onPort={(e: React.PointerEvent) => { e.stopPropagation(); e.preventDefault(); const pt = toLocal(e); setLinking({ from: n.id, x: pt.x, y: pt.y }); }}
                onResize={(e: React.PointerEvent) => { e.stopPropagation(); const pt = toLocal(e); setResize({ id: n.id, sx: pt.x, sy: pt.y, w: n.w, h: n.h }); }}
                send={p.sendTerminal} resize={p.resizeTerminal} subscribe={p.onTerminalData}
                guard={n.sessionId ? guard?.sessions?.[n.sessionId] : undefined} guardMode={guard?.mode}
                onSendNow={() => n.sessionId && guardAction(n.sessionId, 'release')} onCancelQueued={() => n.sessionId && guardAction(n.sessionId, 'cancel-queued')} />
            ) : (
              <ProjectNode key={n.id} node={n} project={projectOf(n.projectId)} connected={layout.links.filter((l) => l.to === n.id).map((l) => ({ role: l.role, agent: agentOf(nodeById(l.from)?.agentId)?.displayName }))}
                tasks={state.tasks.filter((t) => t.projectId === n.projectId)} turn={n.projectId ? guard?.projects?.[n.projectId] : undefined} onDrag={(e: React.PointerEvent) => startDrag(e, n)} onContext={(e: React.MouseEvent) => onContextMenu(e, n.id)} onRemove={() => removeNode(n.id)} onInspect={() => n.projectId && p.onInspectProject(n.projectId)}
                onQa={() => n.projectId && api('/qa', 'POST', { projectId: n.projectId, title: `QA: ${projectOf(n.projectId)?.name} changes` }).then(() => p.flash('QA started')).catch((e) => p.flash(e.message))}
                onChangeFolder={() => void changeFolder(n)}
                onSetTest={(test: string) => n.projectId && void setTestCommand(n.projectId, test)} />
            ),
          )}

          {rolePick && (
            <div className="popover role" style={{ left: rolePick.x + 8, top: rolePick.y + 8 }}>
              <div className="muted" style={{ marginBottom: 4 }}>role of this CLI in the project</div>
              {ROLES.map((r) => <button key={r} style={{ borderColor: ROLE_COLOR[r] }} onClick={() => setLinkRole(r)}>{r}</button>)}
              <input placeholder="custom…" onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLInputElement).value) setLinkRole((e.target as HTMLInputElement).value); }} />
              {rolePick.linkId && <button className="danger" onClick={deleteLink}>Remove connection</button>}
              <button onClick={() => setRolePick(null)}>Cancel</button>
            </div>
          )}
          {ctx && (
            <div className="popover ctx" style={{ left: ctx.x + 4, top: ctx.y + 4 }} onClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>
              {(() => {
                const n = ctx.nodeId ? nodeById(ctx.nodeId) : undefined;
                if (!n) {
                  return ctx.sub === 'agents' ? (
                    <AgentList state={state} healthOf={healthOf} onPick={(id) => addAgent(id, ctx)} />
                  ) : (
                    <>
                      <button onClick={() => setCtx({ ...ctx, sub: 'agents' })}>+ Add CLI here ▸</button>
                      <button onClick={() => { setCtx(null); void addProject(ctx); }}>+ Add project folder here…</button>
                      {projectsWithoutNode.map((pr) => <button key={pr.id} onClick={() => { setCtx(null); placeProject(pr.id, ctx); }}>Place project “{pr.name}” here</button>)}
                      {layout.nodes.some((x) => canResumeNode(x) && x.conversationId) && <button onClick={() => { setCtx(null); void resumeAll(); }}>Resume all closed CLI boxes</button>}
                      <button onClick={() => { setCtx(null); void api('/health/refresh', 'POST').then(p.refresh); }}>Re-detect installed CLIs</button>
                    </>
                  );
                }
                if (n.type === 'agent') {
                  const live = n.sessionId && state.sessions.some((s) => s.id === n.sessionId && s.status !== 'exited');
                  return (
                    <>
                      <div className="ctx-title">{agentOf(n.agentId)?.displayName ?? n.agentId}</div>
                      <button onClick={() => { setCtx(null); setAssign({ nodeId: n.id }); }}>Assign task…</button>
                      {hasTerminal(agentOf(n.agentId)) && (live ? <button onClick={() => { setCtx(null); void stopSession(n); }}>Stop session</button> : <><button onClick={() => { setCtx(null); void startSession(n); }}>Start new session</button>{canResumeNode(n) && <button onClick={() => { setCtx(null); void startSession(n, undefined, true); }}>Resume last conversation</button>}</>)}
                      <button onClick={() => { setCtx(null); setLinking({ from: n.id, x: ctx.x, y: ctx.y }); }}>Connect to project (then click a diamond)</button>
                      <button className="danger" onClick={() => { setCtx(null); removeNode(n.id); }}>Remove from canvas</button>
                    </>
                  );
                }
                const pr = projectOf(n.projectId);
                return (
                  <>
                    <div className="ctx-title">{pr?.name}</div>
                    <button onClick={() => { setCtx(null); void api('/qa', 'POST', { projectId: n.projectId, title: `QA: ${pr?.name} changes` }).then(() => p.flash('QA started')); }}>Run QA on changes</button>
                    <button onClick={() => { setCtx(null); if (n.projectId) setOrchestraAsk({ projectId: n.projectId, name: pr?.name ?? 'project' }); }}>Run Orchestra workflow…</button>
                    <button onClick={() => { setCtx(null); n.projectId && p.onInspectProject(n.projectId); }}>Show tasks</button>
                    <button onClick={() => { setCtx(null); const desk = (window as any).orchestraDesktop; if (pr?.path) (desk?.openPath ? desk.openPath(pr.path) : window.open('file:///' + pr.path)); }}>Open folder</button>
                    <button className="danger" onClick={() => { setCtx(null); removeNode(n.id); }}>Remove from canvas</button>
                  </>
                );
              })()}
            </div>
          )}
          {layout.nodes.length === 0 && loaded && (
            <div className="canvas-empty">
              <h3>Empty workspace</h3>
              <p>Add a project folder and the CLIs that are already installed on this computer. Drag a CLI's ● port onto a diamond and give it a role — Reasoning, Coding, Testing. The box is a live terminal in that folder.</p>
              <div className="line" style={{ justifyContent: 'center', marginTop: 12 }}>
                <button className="primary" onClick={() => void addProject()}>Add project folder</button>
                <button className="primary" onClick={placeInstalled}>Place installed CLIs</button>
              </div>
            </div>
          )}
        </div>
        </div>
      </div>

      {/* Dialogs live outside the zoomed layer: a transformed ancestor would trap their position:fixed backdrop. */}
      {assign && (() => { const n = nodeById(assign.nodeId); if (!n) return null; return <AssignDialog node={n} agent={agentOf(n.agentId)} projects={state.projects} connected={connectedProjectIds(n.id)} onCancel={() => setAssign(null)} onSubmit={(v) => assignTask(n, v)} />; })()}
      {startPick && (() => {
        const n = nodeById(startPick.nodeId);
        if (!n) return null;
        const ids = connectedProjectIds(n.id);
        return (
          <div className="modal-backdrop" onClick={() => setStartPick(null)}>
            <div className="modal" onClick={(e) => e.stopPropagation()}>
              <h4>Start {agentOf(n.agentId)?.displayName} in which project?</h4>
              <div className="line" style={{ flexWrap: 'wrap' }}>
                {ids.map((id) => <button key={id} className="primary" onClick={() => { setStartPick(null); void startSession(n, id, startPick.resume); }}>{projectOf(id)?.name ?? id}</button>)}
              </div>
              <div className="line" style={{ justifyContent: 'flex-end' }}><button onClick={() => setStartPick(null)}>Cancel</button></div>
            </div>
          </div>
        );
      })()}
      {orchestraAsk && <OrchestraDialog name={orchestraAsk.name} workflows={state.workflows} agents={state.agents} bypass={!!state.bypassPermissions} onCancel={() => setOrchestraAsk(null)} onSubmit={(request, workflow) => { const id = orchestraAsk.projectId; setOrchestraAsk(null); void api('/orchestra', 'POST', { projectId: id, request, workflow }).then(() => p.flash(state.workflows?.[workflow]?.mode === 'relay' ? 'relay started — progress and the final report in the TASKS panel' : 'orchestra started — QA stays Mistral-first')).catch((e) => p.flash(e.message)); }} />}
    </div>
  );
}

function AgentList({ state, healthOf, onPick }: { state: State; healthOf: (id?: string) => any; onPick: (agentId: string) => void }) {
  return (
    <>
      {state.agents.map((a) => {
        const h = healthOf(a.id);
        const missing = a.provider.type !== 'api' && h && h.installed === false;
        return (
          <button key={a.id} onClick={() => onPick(a.id)} title={missing ? `"${a.provider.command}" not found on PATH` : h?.version ?? ''}>
            {a.displayName ?? a.id} <small className={missing ? 'bad' : 'muted'}>{a.provider.type === 'api' ? (h?.authenticated ? (h.version ? `CLI ok · ${h.version}` : 'API key ok') : 'API (set key)') : missing ? 'missing on this computer' : h?.version ? `installed · ${h.version}` : a.provider.command}</small>
          </button>
        );
      })}
    </>
  );
}

function AssignDialog({ node, agent, projects, connected, onCancel, onSubmit }: { node: LayoutNode; agent: any; projects: any[]; connected: string[]; onCancel: () => void; onSubmit: (v: { request: string; mode: 'solo' | 'orchestra' | 'ask'; projectId: string }) => void }) {
  const [request, setRequest] = useState('');
  const [mode, setMode] = useState<'solo' | 'orchestra' | 'ask'>('solo');
  const [projectId, setProjectId] = useState(connected[0] ?? projects[0]?.id ?? '');
  const isApi = agent?.provider?.type === 'api';
  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h4>Assign task to {agent?.displayName ?? node.agentId}</h4>
        <label className="col">Project
          <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}{connected.includes(p.id) ? ' (connected)' : ''}</option>)}</select>
        </label>
        <label className="col">How
          <select value={mode} onChange={(e) => setMode(e.target.value as any)}>
            <option value="solo">Solo — this CLI does the task headless (routed with this agent forced)</option>
            <option value="orchestra">Orchestra — this CLI runs the non-QA stages; QA stays Mistral-first</option>
            <option value="ask">Ask — one focused question, no file edits</option>
          </select>
        </label>
        <textarea rows={5} autoFocus placeholder={isApi ? 'e.g. Generate edge-case tests for the payment module' : 'e.g. Implement rate limiting on /api/login and add tests'} value={request} onChange={(e) => setRequest(e.target.value)} />
        <div className="muted small">Headless run: the CLI is invoked in print mode inside the project folder; the result, changed files and routing explanation appear in the TASKS panel. Orchestra still sends QA to Mistral. For an interactive chat use the terminal in the box.</div>
        <div className="line" style={{ justifyContent: 'flex-end' }}>
          <button onClick={onCancel}>Cancel</button>
          <button className="primary" disabled={!request.trim() || !projectId} onClick={() => onSubmit({ request: request.trim(), mode, projectId })}>Assign</button>
        </div>
      </div>
    </div>
  );
}

function AgentNode({ node: n, agent, health, session, roles, onDrag, onContext, onAssign, onRemove, onStart, onResume, onStop, onPort, onResize, send, resize, subscribe, guard, guardMode, onSendNow, onCancelQueued }: any) {
  const running = session && session.status !== 'exited';
  const isApi = agent?.provider?.type === 'api';
  const terminal = hasTerminal(agent);
  const missing = !isApi && health && health.installed === false;
  const [line, setLine] = useState('');
  const sendLine = () => {
    if (!running) return;
    send(session.id, line + '\r');
    setLine('');
  };
  return (
    <div className={`node agent ${running ? 'live' : ''} ${missing ? 'missing' : ''} ${running && guard?.queued ? 'queued' : ''}`} style={{ left: n.x, top: n.y, width: n.w, height: n.h }} onPointerDown={onDrag} onContextMenu={onContext}>
      <div className="node-hdr">
        <b>{agent?.displayName ?? n.agentId}</b>
        <span className="muted">{agent?.provider?.name}</span>
        {roles.map((r: any, i: number) => <span key={i} className="pill" style={{ color: ROLE_COLOR[r.role] ?? undefined, borderColor: ROLE_COLOR[r.role] ?? undefined }}>{r.role}{r.project ? ` → ${r.project}` : ''}</span>)}
        <span className="spacer" />
        {running && guardMode !== 'off' && guard?.busy && <span className="pill run" title={guard.turnFiles?.length ? `changed this turn:\n${guard.turnFiles.join('\n')}` : 'working on a prompt — other CLIs of this project wait'}>working{guard.turnFiles?.length ? ` · ${guard.turnFiles.length} file${guard.turnFiles.length === 1 ? '' : 's'}` : ''}</span>}
        {missing ? <span className="pill bad" title={`"${agent?.provider?.command}" not found on PATH — install it or remove this box`}>missing on this computer</span> : running ? <span className="pill ok">live · pid {session.pid}</span> : <span className="pill muted">{isApi ? (health?.authenticated ? (health.version ? `ready · ${String(health.version).slice(0, 18)}` : 'headless API') : 'API · key missing') : health?.version ? `installed · ${String(health.version).slice(0, 18)}` : 'idle'}</span>}
        <button className="x" title="Assign a task to this CLI" onClick={onAssign}>task…</button>
        {terminal && !running && agent?.resumable && <button className="x" onClick={onResume} disabled={missing} title={n.conversationId ? `reopen conversation ${n.conversationId}` : `reopen the latest ${agent?.provider?.command} conversation in this folder`}>Resume</button>}
        {terminal && (running ? <button className="x" onClick={onStop}>stop</button> : <button className="primary" onClick={onStart} disabled={missing} title="start a new conversation">Start</button>)}
        <button className="x" title="remove from canvas" onClick={onRemove}>✕</button>
      </div>
      <div className="port" title="drag to a project to connect" onPointerDown={onPort} />
      <div className="node-body">
        {running ? (
          <Terminal sessionId={session.id} onInput={(d: string) => send(session.id, d)} onResize={(c: number, r: number) => resize(session.id, c, r)} subscribe={(fn: any) => subscribe(session.id, fn)} />
        ) : isApi ? (
          <div className="empty small">{agent?.displayName} runs headless through the orchestrator (QA tasks, Ask, assigned tasks). Connect it to a project with the <b>Testing</b> role; results appear in the task panel.{terminal && <> Press <b>Start</b> for an interactive <code>{agent?.provider?.command}</code> session.</>}{health && !health.authenticated && <> {health.detail}.</>}</div>
        ) : missing ? (
          <div className="empty small">The command <code>{agent?.provider?.command}</code> was not found on this computer. Install it (and log in), then right-click the canvas → <b>Re-detect installed CLIs</b>.</div>
        ) : (
          <div className="empty small">CLI session — press <b>Start</b> to launch <code>{agent?.provider?.command}</code> inside the connected project folder{agent?.resumable && <>, <b>Resume</b> to reopen {n.conversationId ? 'its last conversation' : 'the latest conversation in that folder'}</>}, or right-click → <b>Assign task…</b> for a headless job.</div>
        )}
      </div>
      {running && guard?.queued && (
        <div className="guard-queued">
          <span>Queued — waits for <b>{guard.waitingFor?.length ? guard.waitingFor.join(', ') : 'its turn'}</b>. Your Enter is held and is sent when the project is free.</span>
          <button className="primary" onClick={onSendNow} title="Send it now even though another CLI is working">Send now</button>
          <button onClick={onCancelQueued} title="Drop the held Enter; the typed text stays in the CLI">Cancel</button>
        </div>
      )}
      {running && (
        <div className="node-input">
          <input value={line} placeholder={`send a line to ${agent?.displayName ?? 'the CLI'} (Enter)`} onChange={(e) => setLine(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') sendLine(); }} />
          <button onClick={sendLine}>Send</button>
        </div>
      )}
      <div className="resize" onPointerDown={onResize} />
    </div>
  );
}

function OrchestraDialog({ name, workflows, agents, bypass, onCancel, onSubmit }: { name: string; workflows: Record<string, any>; agents: any[]; bypass: boolean; onCancel: () => void; onSubmit: (request: string, workflow: string) => void }) {
  const [request, setRequest] = useState('');
  const choices = Object.values(workflows ?? {}).filter((w: any) => w.mode === 'orchestra' || w.mode === 'relay') as any[];
  const [workflow, setWorkflow] = useState<string>(() => {
    let saved = '';
    try {
      saved = localStorage.getItem(WORKFLOW_KEY) ?? '';
    } catch {
      /* storage unavailable */
    }
    return choices.some((w) => w.id === saved) ? saved : choices.find((w) => w.mode === 'relay')?.id ?? choices[0]?.id ?? 'feature';
  });
  const wf = choices.find((w) => w.id === workflow);
  const who = (id?: string) => agents.find((a: any) => a.id === id)?.displayName ?? id ?? '—';
  const pick = (id: string) => {
    setWorkflow(id);
    try {
      localStorage.setItem(WORKFLOW_KEY, id);
    } catch {
      /* storage unavailable */
    }
  };
  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h4>Orchestra workflow for {name}</h4>
        <select value={workflow} onChange={(e) => pick(e.target.value)}>
          {choices.map((w) => <option key={w.id} value={w.id}>{w.mode === 'relay' ? `Build → test → report (${w.id})` : `${w.id}: ${(w.stages ?? []).map((s: any) => s.name).join(' → ')}`}</option>)}
        </select>
        <textarea rows={4} autoFocus placeholder="e.g. Add rate limiting on /api/login and cover it with tests" value={request} onChange={(e) => setRequest(e.target.value)} />
        {wf?.mode === 'relay' ? (
          <ol className="muted small relay-steps">
            <li><b>{who(wf.builder ?? wf.lead)}</b> builds it, then writes a brief for the tester: the project and the test task.</li>
            <li><b>{who(wf.tester ?? 'tester')}</b> tests from that brief and writes a test report; the real test command decides pass/fail (no escalation).</li>
            <li><b>{who(wf.builder ?? wf.lead)}</b> presents the final report.</li>
            {wf.observer && <li><b>{who(wf.observer)}</b> watches every step read-only and gives a final assessment.</li>}
            <li>{bypass ? <>Bypass permissions is <b>on</b>: the CLIs act without asking{wf.tester ? '; Vibe runs the tests itself' : ''}.</> : <>Bypass permissions is off: Claude/Codex keep their own prompts and Mistral proposes test edits only. Turn it on in the toolbar to let them act freely.</>}</li>
          </ol>
        ) : (
          <div className="muted small">Plan, implementation and review follow the workflow. QA stays Mistral-first and is decided by the real test runner.</div>
        )}
        <div className="line" style={{ justifyContent: 'flex-end' }}>
          <button onClick={onCancel}>Cancel</button>
          <button className="primary" disabled={!request.trim()} onClick={() => onSubmit(request.trim(), workflow)}>Run</button>
        </div>
      </div>
    </div>
  );
}

function ProjectNode({ node: n, project, connected, tasks, turn, onDrag, onContext, onRemove, onInspect, onQa, onChangeFolder, onSetTest }: any) {
  const active = tasks.filter((t: any) => ['queued', 'running', 'testing'].includes(t.status)).length;
  const last = tasks[tasks.length - 1];
  return (
    <div className="node project" style={{ left: n.x, top: n.y, width: n.w, height: n.h }} onPointerDown={onDrag} onContextMenu={onContext} onDoubleClick={onInspect} title={`${project?.path ?? ''}${connected.length ? '\n' + connected.map((c: any) => `${c.agent}: ${c.role}`).join('\n') : ''}`}>
      <div className="diamond" />
      <div className="diamond-content">
        <b>{project?.name ?? 'missing'}</b>
        {project?.commands?.test ? <small className="muted">{project.commands.test}</small> : (
          <form className="test-cmd" onSubmit={(e) => { e.preventDefault(); const v = new FormData(e.currentTarget).get('test'); if (typeof v === 'string' && v.trim()) onSetTest(v.trim()); }}>
            <input name="test" placeholder="npm test" title="Set the test command" />
          </form>
        )}
        {turn?.active?.length > 0 && <span className="pill warn" title={`writing now: ${turn.active.map((a: any) => a.label).join(', ')}${turn.queue?.length ? `\nwaiting: ${turn.queue.map((q: any) => q.label).join(', ')}` : ''}`}>✎ {turn.active.map((a: any) => a.label).join(', ')}{turn.queue?.length ? ` · ${turn.queue.length} waiting` : ''}</span>}
        {active > 0 ? <span className="pill run">{active} running</span> : last ? <span className={`pill ${last.status === 'completed' ? 'ok' : last.status === 'failed' ? 'bad' : 'muted'}`}>{last.status}</span> : null}
      </div>
      <div className="project-actions">
        <button onClick={onQa} title="Run Mistral-first QA on the working-tree changes">QA</button>
        <button onClick={onChangeFolder} title="Choose a different folder">folder</button>
        <button className="x" onClick={onRemove}>✕</button>
      </div>
    </div>
  );
}
