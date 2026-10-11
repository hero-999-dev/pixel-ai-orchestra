import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type State } from './api.ts';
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
  const surface = useRef<HTMLDivElement>(null);
  const saveTimer = useRef<number | undefined>(undefined);

  // ---- load / persist
  useEffect(() => {
    api<Layout>('/layout').then((l) => {
      setLayout(l && Array.isArray(l.nodes) ? l : { nodes: [], links: [] });
      setLoaded(true);
    });
  }, []);
  const update = useCallback((fn: (l: Layout) => Layout) => {
    setLayout((prev) => {
      const next = fn(prev);
      window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => api('/layout', 'POST', next).catch(() => {}), 400);
      return next;
    });
  }, []);

  // ---- keep nodes in sync with projects/sessions that disappeared
  useEffect(() => {
    if (!loaded) return;
    update((l) => ({
      nodes: l.nodes
        .filter((n) => n.type !== 'project' || state.projects.some((pr) => pr.id === n.projectId))
        .map((n) => (n.sessionId && !state.sessions.some((s) => s.id === n.sessionId && s.status !== 'exited') ? { ...n, sessionId: undefined } : n)),
      links: l.links,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.projects.length, state.sessions.map((s) => s.id + s.status).join(), loaded]);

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
  async function addProject() {
    let path: string | null = null;
    const desk = (window as any).orchestraDesktop;
    if (desk?.pickFolder) path = await desk.pickFolder();
    else path = window.prompt('Absolute path of the project folder');
    if (!path) return;
    try {
      const project = await api('/projects', 'POST', { path });
      p.refresh();
      update((l) => (l.nodes.some((n) => n.projectId === project.id) ? l : { ...l, nodes: [...l.nodes, { id: uid(), type: 'project', projectId: project.id, ...freeSpot(PROJECT_SIZE.w, PROJECT_SIZE.h), ...PROJECT_SIZE }] }));
      p.flash(`project ${project.name} added${project.commands?.test ? ` (tests: ${project.commands.test})` : ' — no test command detected'}`);
    } catch (e) {
      p.flash(`add project failed: ${(e as Error).message}`);
    }
  }
  function addAgent(agentId: string) {
    setAgentPick(false);
    update((l) => ({ ...l, nodes: [...l.nodes, { id: uid(), type: 'agent', agentId, ...freeSpot(AGENT_SIZE.w, AGENT_SIZE.h), ...AGENT_SIZE }] }));
  }
  function removeNode(id: string) {
    const n = nodeById(id);
    if (n?.sessionId) void api(`/sessions/${n.sessionId}`, 'DELETE').then(p.refresh);
    update((l) => ({ nodes: l.nodes.filter((x) => x.id !== id), links: l.links.filter((x) => x.from !== id && x.to !== id) }));
  }

  // ---- sessions
  async function startSession(node: LayoutNode) {
    const targets = linksFrom(node.id).map((l) => nodeById(l.to)?.projectId).filter(Boolean) as string[];
    const projectId = targets[0] ?? state.projects[0]?.id;
    if (!projectId) return p.flash('connect this CLI to a project first (drag from its port to a project)');
    try {
      const s = await api('/sessions', 'POST', { projectId, agentId: node.agentId });
      update((l) => ({ ...l, nodes: l.nodes.map((n) => (n.id === node.id ? { ...n, sessionId: s.id } : n)) }));
      p.refresh();
    } catch (e) {
      p.flash(`start failed: ${(e as Error).message}`);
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
    return { x: e.clientX - r.left + surface.current!.scrollLeft, y: e.clientY - r.top + surface.current!.scrollTop };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const pt = toLocal(e);
    if (drag) update((l) => ({ ...l, nodes: l.nodes.map((n) => (n.id === drag.id ? { ...n, x: Math.max(0, pt.x - drag.dx), y: Math.max(0, pt.y - drag.dy) } : n)) }));
    else if (resize) update((l) => ({ ...l, nodes: l.nodes.map((n) => (n.id === resize.id ? { ...n, w: Math.max(300, resize.w + pt.x - resize.sx), h: Math.max(200, resize.h + pt.y - resize.sy) } : n)) }));
    else if (linking) setLinking({ ...linking, x: pt.x, y: pt.y });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (linking) {
      const pt = toLocal(e);
      const target = layout.nodes.find((n) => n.type === 'project' && pt.x >= n.x && pt.x <= n.x + n.w && pt.y >= n.y && pt.y <= n.y + n.h);
      if (target && !layout.links.some((l) => l.from === linking.from && l.to === target.id)) {
        setRolePick({ from: linking.from, to: target.id, x: pt.x, y: pt.y });
      }
    }
    setDrag(null);
    setResize(null);
    setLinking(null);
  };
  const startDrag = (e: React.PointerEvent, n: LayoutNode) => {
    if ((e.target as HTMLElement).closest('button, select, input, .xterm, .port, .resize')) return;
    const pt = toLocal(e);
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
        <span className="muted hint">Drag boxes to arrange · drag the ● port of a CLI onto a project diamond to connect it (choose its role) · click a label to change/remove · double-click a diamond to inspect</span>
        {agentPick && (
          <div className="popover">
            {state.agents.map((a) => (
              <button key={a.id} onClick={() => addAgent(a.id)} disabled={a.provider.type === 'api' && false}>
                {a.displayName ?? a.id} <small className="muted">{a.provider.type === 'api' ? 'API (headless)' : a.provider.command}</small>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="canvas" ref={surface} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerLeave={onPointerUp}>
        <div className="canvas-inner" style={{ width: size.w, height: size.h }}>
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
              <AgentNode key={n.id} node={n} agent={agentOf(n.agentId)} session={state.sessions.find((s) => s.id === n.sessionId)} roles={linksFrom(n.id).map((l) => ({ role: l.role, project: projectOf(nodeById(l.to)?.projectId)?.name }))}
                onDrag={(e: React.PointerEvent) => startDrag(e, n)} onRemove={() => removeNode(n.id)} onStart={() => startSession(n)} onStop={() => stopSession(n)}
                onPort={(e: React.PointerEvent) => { e.stopPropagation(); e.preventDefault(); const pt = toLocal(e); setLinking({ from: n.id, x: pt.x, y: pt.y }); }}
                onResize={(e: React.PointerEvent) => { e.stopPropagation(); const pt = toLocal(e); setResize({ id: n.id, sx: pt.x, sy: pt.y, w: n.w, h: n.h }); }}
                send={p.sendTerminal} resize={p.resizeTerminal} subscribe={p.onTerminalData} />
            ) : (
              <ProjectNode key={n.id} node={n} project={projectOf(n.projectId)} connected={layout.links.filter((l) => l.to === n.id).map((l) => ({ role: l.role, agent: agentOf(nodeById(l.from)?.agentId)?.displayName }))}
                tasks={state.tasks.filter((t) => t.projectId === n.projectId)} onDrag={(e: React.PointerEvent) => startDrag(e, n)} onRemove={() => removeNode(n.id)} onInspect={() => n.projectId && p.onInspectProject(n.projectId)}
                onQa={() => n.projectId && api('/qa', 'POST', { projectId: n.projectId, title: `QA: ${projectOf(n.projectId)?.name} changes` }).then(() => p.flash('QA started')).catch((e) => p.flash(e.message))}
                onChangeFolder={async () => { const desk = (window as any).orchestraDesktop; const path = desk?.pickFolder ? await desk.pickFolder() : window.prompt('New folder'); if (!path || !n.projectId) return; await api(`/projects/${n.projectId}`, 'DELETE'); const pr = await api('/projects', 'POST', { path }); update((l) => ({ ...l, nodes: l.nodes.map((x) => (x.id === n.id ? { ...x, projectId: pr.id } : x)) })); p.refresh(); }} />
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
          {layout.nodes.length === 0 && loaded && (
            <div className="canvas-empty">
              <h3>Empty workspace</h3>
              <p>Add a <b>project folder</b> (diamond) and some <b>CLI sessions</b> (boxes), then drag a CLI's ● port onto a project and give it a role — Reasoning, Coding, Testing… Each CLI box is a live terminal running in that project folder, so you never need a separate PowerShell window.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function AgentNode({ node: n, agent, session, roles, onDrag, onRemove, onStart, onStop, onPort, onResize, send, resize, subscribe }: any) {
  const running = session && session.status !== 'exited';
  const isApi = agent?.provider?.type === 'api';
  return (
    <div className={`node agent ${running ? 'live' : ''}`} style={{ left: n.x, top: n.y, width: n.w, height: n.h }} onPointerDown={onDrag}>
      <div className="node-hdr">
        <b>{agent?.displayName ?? n.agentId}</b>
        <span className="muted">{agent?.provider?.name}</span>
        {roles.map((r: any, i: number) => <span key={i} className="pill" style={{ color: ROLE_COLOR[r.role] ?? undefined, borderColor: ROLE_COLOR[r.role] ?? undefined }}>{r.role}{r.project ? ` → ${r.project}` : ''}</span>)}
        <span className="spacer" />
        {running ? <span className="pill ok">live · pid {session.pid}</span> : <span className="pill muted">{isApi ? 'headless API' : 'idle'}</span>}
        {!isApi && (running ? <button className="x" onClick={onStop}>stop</button> : <button className="primary" onClick={onStart}>Start</button>)}
        <button className="x" title="remove from canvas" onClick={onRemove}>✕</button>
      </div>
      <div className="port" title="drag to a project to connect" onPointerDown={onPort} />
      <div className="node-body">
        {running ? (
          <Terminal sessionId={session.id} onInput={(d: string) => send(session.id, d)} onResize={(c: number, r: number) => resize(session.id, c, r)} subscribe={(fn: any) => subscribe(session.id, fn)} />
        ) : isApi ? (
          <div className="empty small">{agent?.displayName} runs headless through the orchestrator (QA tasks, Ask). Connect it to a project with the <b>Testing</b> role; results appear in the task panel.</div>
        ) : (
          <div className="empty small">CLI session — press <b>Start</b> to launch <code>{agent?.provider?.command}</code> inside the connected project folder. Type here instead of opening PowerShell.</div>
        )}
      </div>
      <div className="resize" onPointerDown={onResize} />
    </div>
  );
}

function ProjectNode({ node: n, project, connected, tasks, onDrag, onRemove, onInspect, onQa, onChangeFolder }: any) {
  const active = tasks.filter((t: any) => ['queued', 'running', 'testing'].includes(t.status)).length;
  const last = tasks[tasks.length - 1];
  return (
    <div className="node project" style={{ left: n.x, top: n.y, width: n.w, height: n.h }} onPointerDown={onDrag} onDoubleClick={onInspect} title={`${project?.path ?? ''}${connected.length ? '\n' + connected.map((c: any) => `${c.agent}: ${c.role}`).join('\n') : ''}`}>
      <div className="diamond" />
      <div className="diamond-content">
        <b>{project?.name ?? 'missing'}</b>
        <small className="muted">{project?.commands?.test ? project.commands.test : 'no test cmd'}</small>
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
