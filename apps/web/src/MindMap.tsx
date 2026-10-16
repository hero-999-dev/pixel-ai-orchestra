import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type MindmapLink, type State } from './api.ts';

/**
 * Plan as a mind map: the goal in the middle, branches around it. A branch can be
 * sent to an agent (Solo) or to a workflow (e.g. build → test → report); its task
 * status then shows on the branch. One map per profile.
 */

export interface MapNode {
  id: string;
  parentId: string | null;
  text: string;
  note?: string;
  x: number; // centre
  y: number;
}
interface MapData {
  nodes: MapNode[];
}

const uid = () => Math.random().toString(36).slice(2, 10);
const PALETTE = ['#7dd3fc', '#c4b5fd', '#34d399', '#fbbf24', '#f472b6', '#fb923c', '#a3e635', '#60a5fa'];
const ZOOM_KEY = 'orchestra.mindmapZoom';
const SEND_KEY = 'orchestra.mindmapSend';
const ZOOM_MIN = 0.3;
const ZOOM_MAX = 2;
const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100));
const MARGIN = { x: 160, y: 80 };

export type BranchStatus = 'waiting' | 'working' | 'done' | 'failed' | 'stopped';
const STATUS_LABEL: Record<BranchStatus, string> = { waiting: 'waiting', working: 'working', done: 'done', failed: 'failed', stopped: 'stopped' };
const STATUS_PILL: Record<BranchStatus, string> = { waiting: 'muted', working: 'run', done: 'ok', failed: 'bad', stopped: 'warn' };

export function branchStatus(link: MindmapLink | undefined, tasks: any[]): { status: BranchStatus; task?: any } | undefined {
  if (!link) return undefined;
  if (link.error) return { status: 'failed' };
  const task = link.taskId ? tasks.find((t) => t.id === link.taskId) : undefined;
  if (!task) return { status: link.taskId ? 'done' : 'waiting' }; // a task that is no longer listed has finished long ago
  if (task.status === 'completed') return { status: 'done', task };
  if (task.status === 'failed') return { status: 'failed', task };
  if (task.status === 'cancelled') return { status: 'stopped', task };
  if (task.status === 'running' || task.status === 'testing') return { status: 'working', task };
  return { status: 'waiting', task };
}

/** The text an agent gets for a branch: the branch, its note, its sub-points and where it sits in the plan. */
export function branchRequest(node: MapNode, nodes: MapNode[]): string {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const chain: MapNode[] = [];
  for (let p = node.parentId ? byId.get(node.parentId) : undefined; p; p = p.parentId ? byId.get(p.parentId) : undefined) chain.unshift(p);
  const kids = nodes.filter((n) => n.parentId === node.id);
  const parts = [node.text.trim()];
  if (node.note?.trim()) parts.push(node.note.trim());
  if (kids.length) parts.push(`Sub-points:\n${kids.map((k) => `- ${k.text.trim()}${k.note?.trim() ? ` — ${k.note.trim()}` : ''}`).join('\n')}`);
  if (chain.length) parts.push(`Context: this is one branch of the plan "${chain[0]!.text.trim()}"${chain.length > 1 ? ` (${chain.slice(1).map((c) => c.text.trim()).join(' › ')})` : ''}. Do only this branch; other branches are handled separately.`);
  return parts.join('\n\n');
}

/** Radial layout around the goal: each branch gets a wedge sized by its number of leaves. */
export function autoLayout(nodes: MapNode[]): MapNode[] {
  const root = nodes.find((n) => !n.parentId);
  if (!root) return nodes;
  const kids = new Map<string, MapNode[]>();
  for (const n of nodes) if (n.parentId) kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n]);
  const leaves = new Map<string, number>();
  const count = (id: string): number => {
    const ks = kids.get(id) ?? [];
    const v = ks.length ? ks.reduce((s, k) => s + count(k.id), 0) : 1;
    leaves.set(id, v);
    return v;
  };
  count(root.id);
  const pos = new Map<string, { x: number; y: number }>([[root.id, { x: root.x, y: root.y }]]);
  const place = (id: string, a0: number, a1: number, depth: number) => {
    const ks = kids.get(id) ?? [];
    const total = ks.reduce((s, k) => s + leaves.get(k.id)!, 0);
    let a = a0;
    for (const k of ks) {
      const span = ((a1 - a0) * leaves.get(k.id)!) / total;
      const mid = a + span / 2;
      pos.set(k.id, { x: root.x + Math.cos(mid) * 300 * depth, y: root.y + Math.sin(mid) * 170 * depth });
      place(k.id, a, a + span, depth + 1);
      a += span;
    }
  };
  place(root.id, -Math.PI / 2, (3 * Math.PI) / 2, 1);
  return normalize(nodes.map((n) => ({ ...n, ...(pos.get(n.id) ?? {}) })));
}

/** Shifts everything so no node sits left of / above the margin. */
function normalize(nodes: MapNode[]): MapNode[] {
  if (!nodes.length) return nodes;
  const dx = Math.max(0, MARGIN.x - Math.min(...nodes.map((n) => n.x)));
  const dy = Math.max(0, MARGIN.y - Math.min(...nodes.map((n) => n.y)));
  return dx || dy ? nodes.map((n) => ({ ...n, x: n.x + dx, y: n.y + dy })) : nodes;
}

function spotForChild(parent: MapNode, nodes: MapNode[]): { x: number; y: number } {
  const siblings = nodes.filter((n) => n.parentId === parent.id).length;
  const grand = parent.parentId ? nodes.find((n) => n.id === parent.parentId) : undefined;
  if (!grand) {
    const a = -Math.PI / 2 + siblings * (Math.PI / 3) + Math.floor(siblings / 6) * (Math.PI / 6);
    return { x: parent.x + Math.cos(a) * 300, y: parent.y + Math.sin(a) * 170 };
  }
  let dx = parent.x - grand.x;
  let dy = parent.y - grand.y;
  const len = Math.hypot(dx, dy) || 1;
  dx /= len;
  dy /= len;
  const off = (siblings % 2 ? 1 : -1) * Math.ceil(siblings / 2) * 64;
  return { x: parent.x + dx * 240 - dy * off, y: parent.y + dy * 150 + dx * off };
}

interface Props {
  state: State;
  profileId: string;
  flash: (msg: string) => void;
  refresh: () => void;
  onOpenTask: (task: any) => void;
}

export function MindMap(p: Props) {
  const { state } = p;
  const [nodes, setNodes] = useState<MapNode[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [editing, setEditing] = useState<string>();
  const [drag, setDrag] = useState<{ id: string; sx: number; sy: number; moved: boolean; start: Map<string, { x: number; y: number }> } | null>(null);
  const [pan, setPan] = useState<{ sx: number; sy: number; left: number; top: number } | null>(null);
  const [ctx, setCtx] = useState<{ x: number; y: number; nodeId?: string } | null>(null);
  const [send, setSend] = useState<string>();
  const [noteFor, setNoteFor] = useState<string>();
  const [goal, setGoal] = useState('');
  const [zoom, setZoomState] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem(ZOOM_KEY));
      if (v > 0) return clampZoom(v);
    } catch {
      /* storage unavailable */
    }
    return 1;
  });
  const surface = useRef<HTMLDivElement>(null);
  const saveTimer = useRef<number | undefined>(undefined);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const profileQ = `?profile=${encodeURIComponent(p.profileId)}`;

  // ---- load / persist
  useEffect(() => {
    api<MapData>(`/mindmap${profileQ}`).then((m) => {
      setNodes(Array.isArray(m?.nodes) ? m.nodes : []);
      setLoaded(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const update = useCallback((fn: (n: MapNode[]) => MapNode[]) => {
    setNodes((prev) => {
      const next = fn(prev);
      window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => api(`/mindmap${profileQ}`, 'POST', { nodes: next }).catch(() => {}), 400);
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- zoom (same feel as the canvas: Ctrl+wheel around the pointer)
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
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      setZoom(zoomRef.current * Math.exp(-e.deltaY * 0.0015), { x: e.clientX - r.left, y: e.clientY - r.top });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [setZoom]);

  const root = nodes.find((n) => !n.parentId);
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const childrenOf = (id: string) => nodes.filter((n) => n.parentId === id);
  const subtree = (id: string): string[] => [id, ...childrenOf(id).flatMap((k) => subtree(k.id))];
  const links = state.mindmapLinks ?? {};
  const statusOf = (id: string) => branchStatus(links[id], state.tasks);
  const branchColor = useMemo(() => {
    const col = new Map<string, string>();
    if (!root) return col;
    nodes.filter((n) => n.parentId === root.id).forEach((b, i) => {
      const c = PALETTE[i % PALETTE.length]!;
      const walk = (id: string) => {
        col.set(id, c);
        nodes.filter((n) => n.parentId === id).forEach((k) => walk(k.id));
      };
      walk(b.id);
    });
    return col;
  }, [nodes, root]);
  const depthOf = (n: MapNode) => {
    let d = 0;
    for (let x = n; x.parentId && byId.get(x.parentId); x = byId.get(x.parentId)!) d++;
    return d;
  };
  /** "2/5" — sent branches below this one that are done. */
  const progressOf = (id: string) => {
    const below = subtree(id).slice(1).map(statusOf).filter(Boolean) as { status: BranchStatus }[];
    return below.length ? { done: below.filter((s) => s.status === 'done').length, total: below.length } : undefined;
  };

  // ---- editing the tree
  function createGoal() {
    const text = goal.trim();
    if (!text) return;
    const el = surface.current;
    const x = Math.max(MARGIN.x + 300, (el?.clientWidth ?? 1200) / 2 / zoom);
    const y = Math.max(MARGIN.y + 170, (el?.clientHeight ?? 700) / 2 / zoom);
    const id = uid();
    update(() => [{ id, parentId: null, text, x, y }]);
    setSelected(id);
    setGoal('');
  }
  function addChild(parentId: string) {
    const parent = byId.get(parentId);
    if (!parent) return;
    const id = uid();
    update((ns) => normalize([...ns, { id, parentId, text: 'New branch', ...spotForChild(parent, ns) }]));
    setSelected(id);
    setEditing(id);
  }
  function addSibling(id: string) {
    const n = byId.get(id);
    if (!n?.parentId) return addChild(id);
    addChild(n.parentId);
  }
  function setText(id: string, text: string) {
    const clean = text.trim();
    setEditing(undefined);
    if (!clean) return;
    update((ns) => ns.map((n) => (n.id === id ? { ...n, text: clean } : n)));
  }
  function remove(id: string) {
    const ids = subtree(id);
    const n = byId.get(id);
    if (ids.length > 1 && !window.confirm(`Delete "${n?.text}" and the ${ids.length - 1} branch${ids.length === 2 ? '' : 'es'} under it?`)) return;
    if (!n?.parentId && !window.confirm('Delete the whole mind map?')) return;
    update((ns) => ns.filter((x) => !ids.includes(x.id)));
    setSelected(n?.parentId ?? undefined);
  }
  const relayout = () => update((ns) => autoLayout(ns));

  // ---- keyboard: Tab child · Enter sibling · F2 edit · Delete
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (editing || send || noteFor || !selected) return;
    if ((e.target as HTMLElement).closest('input, textarea, select')) return;
    if (e.key === 'Tab') {
      e.preventDefault();
      addChild(selected);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      addSibling(selected);
    } else if (e.key === 'F2') {
      e.preventDefault();
      setEditing(selected);
    } else if (e.key === 'Delete') {
      e.preventDefault();
      remove(selected);
    } else if (e.key === 'Escape') setSelected(undefined);
  };

  // ---- pointer: drag a branch (with everything under it) or pan the background
  const toLocal = (e: { clientX: number; clientY: number }) => {
    const r = surface.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left + surface.current!.scrollLeft) / zoom, y: (e.clientY - r.top + surface.current!.scrollTop) / zoom };
  };
  const onNodeDown = (e: React.PointerEvent, n: MapNode) => {
    if (e.button !== 0 || editing === n.id) return;
    if ((e.target as HTMLElement).closest('button, input, textarea')) return;
    e.stopPropagation();
    surface.current?.focus();
    setSelected(n.id);
    setCtx(null);
    const pt = toLocal(e);
    const start = new Map(subtree(n.id).map((id) => [id, { x: byId.get(id)!.x, y: byId.get(id)!.y }]));
    setDrag({ id: n.id, sx: pt.x, sy: pt.y, moved: false, start });
  };
  const onSurfaceDown = (e: React.PointerEvent) => {
    const t = e.target as HTMLElement;
    const background = t === surface.current || t.classList.contains('canvas-inner') || t.classList.contains('canvas-scale') || t.tagName.toLowerCase() === 'svg';
    if (!(e.button === 1 || (e.button === 0 && background))) return;
    e.preventDefault();
    surface.current?.focus();
    if (e.button === 0) setSelected(undefined);
    setCtx(null);
    setPan({ sx: e.clientX, sy: e.clientY, left: surface.current!.scrollLeft, top: surface.current!.scrollTop });
  };
  const onMove = (e: React.PointerEvent) => {
    if (pan) {
      surface.current!.scrollLeft = pan.left - (e.clientX - pan.sx);
      surface.current!.scrollTop = pan.top - (e.clientY - pan.sy);
      return;
    }
    if (!drag) return;
    const pt = toLocal(e);
    const dx = pt.x - drag.sx;
    const dy = pt.y - drag.sy;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    if (!drag.moved) setDrag({ ...drag, moved: true });
    update((ns) => ns.map((n) => {
      const s = drag.start.get(n.id);
      return s ? { ...n, x: Math.max(MARGIN.x / 2, s.x + dx), y: Math.max(MARGIN.y / 2, s.y + dy) } : n;
    }));
  };
  const onUp = () => {
    setDrag(null);
    setPan(null);
  };
  const onContext = (e: React.MouseEvent, nodeId?: string) => {
    e.preventDefault();
    e.stopPropagation();
    const pt = toLocal(e);
    if (nodeId) setSelected(nodeId);
    setCtx({ x: pt.x, y: pt.y, nodeId });
  };
  const fitAll = () => {
    const el = surface.current;
    if (!el || !nodes.length) return setZoom(1);
    const maxX = Math.max(...nodes.map((n) => n.x)) + 200;
    const maxY = Math.max(...nodes.map((n) => n.y)) + 100;
    setZoom(clampZoom(Math.min(el.clientWidth / maxX, el.clientHeight / maxY, 1)));
    requestAnimationFrame(() => requestAnimationFrame(() => {
      el.scrollLeft = 0;
      el.scrollTop = 0;
    }));
  };

  async function addProjectFolder() {
    const desk = (window as any).orchestraDesktop;
    const path: string | null = desk?.pickFolder ? await desk.pickFolder() : window.prompt('Absolute path of the project folder');
    if (!path) return;
    try {
      const pr = await api('/projects', 'POST', { path });
      p.refresh();
      p.flash(`project ${pr.name} added to this profile`);
    } catch (e) {
      p.flash(`add project failed: ${(e as Error).message}`);
    }
  }

  const size = useMemo(() => ({ w: Math.max(1600, ...nodes.map((n) => n.x + 400)), h: Math.max(1000, ...nodes.map((n) => n.y + 260)) }), [nodes]);
  const sendNode = send ? byId.get(send) : undefined;
  const noteNode = noteFor ? byId.get(noteFor) : undefined;
  const sel = selected ? byId.get(selected) : undefined;

  return (
    <div className="canvas-wrap">
      <div className="canvas-toolbar">
        <button className="primary" disabled={!root} onClick={() => addChild(sel?.id ?? root!.id)} title="Tab">+ Branch</button>
        <button disabled={!sel || !sel.parentId} onClick={() => sel && addSibling(sel.id)} title="Enter">+ Sibling</button>
        <button disabled={!sel} onClick={() => sel && setSend(sel.id)}>Send to agent…</button>
        <button disabled={nodes.length < 2} onClick={relayout}>Auto layout</button>
        {state.projects.length === 0 ? (
          <span className="mm-warn">This profile has no project folder yet — agents need one. <button className="primary" onClick={() => void addProjectFolder()}>+ Project folder</button></span>
        ) : (
          <span className="muted hint">Tab: branch · Enter: sibling · double-click: edit · drag: move with sub-branches · right-click a branch → Send to agent</span>
        )}
        <div className="zoom" title="Zoom (Ctrl + mouse wheel)">
          <button onClick={() => setZoom(zoom / 1.2)} disabled={zoom <= ZOOM_MIN} title="Zoom out">−</button>
          <button className="zoom-pct" onClick={() => setZoom(1)} title="Reset to 100%">{Math.round(zoom * 100)}%</button>
          <button onClick={() => setZoom(zoom * 1.2)} disabled={zoom >= ZOOM_MAX} title="Zoom in">+</button>
          <button onClick={fitAll} title="Fit everything in view">Fit</button>
        </div>
      </div>
      <div className={`canvas mindmap ${pan ? 'panning' : ''}`} ref={surface} tabIndex={0} onKeyDown={onKeyDown} onPointerDown={onSurfaceDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp} onContextMenu={(e) => onContext(e)} onClick={() => setCtx(null)}>
        <div className="canvas-scale" style={{ width: size.w * zoom, height: size.h * zoom }}>
          <div className="canvas-inner" style={{ width: size.w, height: size.h, transform: zoom === 1 ? undefined : `scale(${zoom})` }}>
            <svg className="edges" width={size.w} height={size.h}>
              {nodes.filter((n) => n.parentId && byId.get(n.parentId)).map((n) => {
                const a = byId.get(n.parentId!)!;
                const mx = (a.x + n.x) / 2;
                const d = depthOf(n);
                return <path key={n.id} d={`M ${a.x} ${a.y} C ${mx} ${a.y}, ${mx} ${n.y}, ${n.x} ${n.y}`} fill="none" stroke={branchColor.get(n.id) ?? '#d6deeb'} strokeWidth={Math.max(1.5, 5 - d)} strokeOpacity={0.75} />;
              })}
            </svg>
            {nodes.map((n) => {
              const st = statusOf(n.id);
              const prog = progressOf(n.id);
              const d = depthOf(n);
              const col = branchColor.get(n.id);
              return (
                <div key={n.id} className={`mm-node d${Math.min(d, 3)} ${selected === n.id ? 'sel' : ''} ${st ? `st-${st.status}` : ''}`} style={{ left: n.x, top: n.y, borderColor: col, ...(d === 1 && col ? { background: `${col}22` } : {}) }}
                  onPointerDown={(e) => onNodeDown(e, n)} onDoubleClick={(e) => { e.stopPropagation(); setEditing(n.id); }} onContextMenu={(e) => onContext(e, n.id)} title={n.note ?? ''}>
                  {editing === n.id ? (
                    <input className="mm-edit" autoFocus defaultValue={n.text} onFocus={(e) => e.target.select()} onBlur={(e) => setText(n.id, e.target.value)}
                      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') setText(n.id, (e.target as HTMLInputElement).value); if (e.key === 'Escape') setEditing(undefined); }} />
                  ) : (
                    <span className="mm-text">{n.text}</span>
                  )}
                  {(st || prog || n.note) && (
                    <span className="mm-meta">
                      {n.note && <span className="muted" title={n.note}>✎</span>}
                      {st && <button className={`pill ${STATUS_PILL[st.status]}`} title={st.task ? `#${st.task.id.slice(0, 8)} · ${st.task.title} — click to open` : links[n.id]?.error ?? 'starting — waits for the project to be free'} onClick={(e) => { e.stopPropagation(); if (st.task) p.onOpenTask(st.task); }}>{STATUS_LABEL[st.status]}{st.task?.assignedAgentId ? ` · ${agentName(state, st.task.assignedAgentId)}` : ''}</button>}
                      {prog && <span className="pill muted" title="sent branches below this one that are done">{prog.done}/{prog.total}</span>}
                    </span>
                  )}
                </div>
              );
            })}
            {ctx && (
              <div className="popover ctx" style={{ left: ctx.x + 4, top: ctx.y + 4 }} onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>
                {(() => {
                  const n = ctx.nodeId ? byId.get(ctx.nodeId) : undefined;
                  if (!n) {
                    return root ? (
                      <>
                        <button onClick={() => { setCtx(null); addChild(root.id); }}>+ Branch from the goal</button>
                        <button disabled={nodes.length < 2} onClick={() => { setCtx(null); relayout(); }}>Auto layout</button>
                      </>
                    ) : <div className="muted small">Write the goal first.</div>;
                  }
                  const st = statusOf(n.id);
                  return (
                    <>
                      <div className="ctx-title">{n.text}</div>
                      <button onClick={() => { setCtx(null); setSend(n.id); }}>Send to agent…</button>
                      {st?.task && <button onClick={() => { setCtx(null); p.onOpenTask(st.task); }}>Open task ({STATUS_LABEL[st.status]})</button>}
                      <button onClick={() => { setCtx(null); addChild(n.id); }}>+ Branch</button>
                      {n.parentId && <button onClick={() => { setCtx(null); addSibling(n.id); }}>+ Sibling</button>}
                      <button onClick={() => { setCtx(null); setEditing(n.id); }}>Edit text</button>
                      <button onClick={() => { setCtx(null); setNoteFor(n.id); }}>{n.note ? 'Edit note…' : 'Add note…'}</button>
                      <button className="danger" onClick={() => { setCtx(null); remove(n.id); }}>{n.parentId ? 'Delete branch' : 'Delete mind map'}</button>
                    </>
                  );
                })()}
              </div>
            )}
          </div>
        </div>
        {loaded && !root && (
          <div className="canvas-empty mm-goal" onPointerDown={(e) => e.stopPropagation()}>
            <h3>What is the plan?</h3>
            <p>Write the goal. It goes in the middle; add branches around it (Tab), then right-click a branch → <b>Send to agent</b> to make it a task. Its status shows on the branch.</p>
            <div className="line" style={{ justifyContent: 'center', marginTop: 12, gap: 6 }}>
              <input autoFocus style={{ width: 340 }} placeholder="e.g. Launch the shop's checkout" value={goal} onChange={(e) => setGoal(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') createGoal(); }} />
              <button className="primary" disabled={!goal.trim()} onClick={createGoal}>Start</button>
            </div>
          </div>
        )}
      </div>

      {sendNode && <SendDialog node={sendNode} nodes={nodes} state={state} profileId={p.profileId} onAddProject={() => void addProjectFolder()} onCancel={() => setSend(undefined)} onSent={(msg) => { setSend(undefined); p.flash(msg); p.refresh(); }} onError={p.flash} />}
      {noteNode && <NoteDialog node={noteNode} onCancel={() => setNoteFor(undefined)} onSave={(note) => { setNoteFor(undefined); update((ns) => ns.map((x) => (x.id === noteNode.id ? { ...x, note: note.trim() || undefined } : x))); }} />}
    </div>
  );
}

function agentName(state: State, id: string) {
  return state.agents.find((a: any) => a.id === id)?.displayName ?? id;
}

function NoteDialog({ node, onCancel, onSave }: { node: MapNode; onCancel: () => void; onSave: (note: string) => void }) {
  const [note, setNote] = useState(node.note ?? '');
  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h4>Note for “{node.text}”</h4>
        <textarea rows={6} autoFocus placeholder="Details the agent should know: acceptance criteria, files, constraints…" value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="line" style={{ justifyContent: 'flex-end' }}>
          <button onClick={onCancel}>Cancel</button>
          <button className="primary" onClick={() => onSave(note)}>Save</button>
        </div>
      </div>
    </div>
  );
}

function SendDialog({ node, nodes, state, profileId, onAddProject, onCancel, onSent, onError }: { node: MapNode; nodes: MapNode[]; state: State; profileId: string; onAddProject: () => void; onCancel: () => void; onSent: (msg: string) => void; onError: (msg: string) => void }) {
  const workflows = Object.values(state.workflows ?? {}).filter((w: any) => w.mode === 'orchestra' || w.mode === 'relay') as any[];
  const agents = state.agents.filter((a: any) => a.id !== 'shell');
  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem(SEND_KEY) ?? '{}') as { how?: string; agent?: string; projectId?: string };
    } catch {
      return {};
    }
  })();
  const defaultHow = saved.how && (saved.how === 'solo' || workflows.some((w) => w.id === saved.how)) ? saved.how : workflows.find((w) => w.mode === 'relay')?.id ?? 'solo';
  const [how, setHow] = useState<string>(defaultHow);
  const [agent, setAgent] = useState<string>(saved.agent && agents.some((a: any) => a.id === saved.agent) ? saved.agent : '');
  const [projectId, setProjectId] = useState<string>(state.projects.some((x) => x.id === saved.projectId) ? saved.projectId! : state.projects[0]?.id ?? '');
  const [request, setRequest] = useState(() => branchRequest(node, nodes));
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!projectId && state.projects[0]) setProjectId(state.projects[0].id);
  }, [state.projects, projectId]);
  const wf = workflows.find((w) => w.id === how);
  const who = (id?: string) => agents.find((a: any) => a.id === id)?.displayName ?? id ?? '—';
  async function run() {
    setBusy(true);
    try {
      localStorage.setItem(SEND_KEY, JSON.stringify({ how, agent, projectId }));
    } catch {
      /* storage unavailable */
    }
    try {
      await api('/mindmap/send', 'POST', { profileId, nodeId: node.id, projectId, request: request.trim(), mode: how === 'solo' ? 'solo' : 'orchestra', workflow: how === 'solo' ? undefined : how, force: how === 'solo' ? agent || undefined : undefined });
      onSent(how === 'solo' ? `“${node.text}” sent to ${agent ? who(agent) : 'the routed agent'}` : `“${node.text}” started as ${wf?.mode === 'relay' ? 'build → test → report' : how} — status shows on the branch`);
    } catch (e) {
      setBusy(false);
      onError(`send failed: ${(e as Error).message}`);
    }
  }
  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h4>Send to agent: {node.text}</h4>
        {state.projects.length === 0 ? (
          <div className="mm-warn">This profile has no project folder yet. <button className="primary" onClick={onAddProject}>+ Project folder</button></div>
        ) : (
          <label className="col">Project
            <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>{state.projects.map((pr) => <option key={pr.id} value={pr.id}>{pr.name} — {pr.path}</option>)}</select>
          </label>
        )}
        <label className="col">How
          <select value={how} onChange={(e) => setHow(e.target.value)}>
            {workflows.map((w) => <option key={w.id} value={w.id}>{w.mode === 'relay' ? `Build → test → report (${w.id})` : `Workflow ${w.id}: ${(w.stages ?? []).map((s: any) => s.name).join(' → ')}`}</option>)}
            <option value="solo">Solo — one agent does it headless</option>
          </select>
        </label>
        {how === 'solo' ? (
          <label className="col">Agent
            <select value={agent} onChange={(e) => setAgent(e.target.value)}>
              <option value="">auto-route</option>
              {agents.map((a: any) => <option key={a.id} value={a.id}>{a.displayName ?? a.id}</option>)}
            </select>
          </label>
        ) : wf?.mode === 'relay' ? (
          <div className="muted small">{who(wf.builder ?? wf.lead)} builds and briefs → {who(wf.tester ?? 'tester')} tests → {who(wf.builder ?? wf.lead)} reports{wf.observer ? `; ${who(wf.observer)} observes` : ''}.</div>
        ) : null}
        <textarea rows={8} value={request} onChange={(e) => setRequest(e.target.value)} />
        <div className="muted small">The request is built from the branch, its note, its sub-points and its place in the plan; edit it freely. {state.bypassPermissions ? <b className="bad">Bypass permissions is on: the CLIs act without asking.</b> : 'Bypass permissions is off.'}</div>
        <div className="line" style={{ justifyContent: 'flex-end' }}>
          <button onClick={onCancel}>Cancel</button>
          <button className="primary" disabled={busy || !request.trim() || !projectId} onClick={() => void run()}>Send</button>
        </div>
      </div>
    </div>
  );
}
