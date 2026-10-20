import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, useOrchestra, type AnyEvent } from './api.ts';
import { Canvas } from './Canvas.tsx';
import { MindMap } from './MindMap.tsx';
import { Terminal } from './Terminal.tsx';

const STATUS_CLASS: Record<string, string> = { completed: 'ok', failed: 'bad', cancelled: 'muted', running: 'run', testing: 'run', queued: 'muted', blocked: 'warn', waiting: 'warn', review: 'warn' };
const QUOTA_CLASS: Record<string, string> = { healthy: 'ok', unknown: 'muted', moderate: 'warn', low: 'warn', reserved: 'bad', exhausted: 'bad' };

export function App() {
  const o = useOrchestra();
  const s = o.state;
  const [projectId, setProjectId] = useState<string>();
  const [taskId, setTaskId] = useState<string>();
  const [tab, setTab] = useState<'tasks' | 'council' | 'events' | 'messages' | 'pools'>('tasks');
  const [flash, setFlash] = useState<string>();
  const [view, setView] = useState<'canvas' | 'mindmap' | 'classic'>(() => (localStorage.getItem('orchestra.view') as any) || 'canvas');
  const [menuCmd, setMenuCmd] = useState<string | null>(null);
  const bottom = useBottomPanel();
  const desktop = (window as any).orchestraDesktop;

  useEffect(() => {
    if (!s) return;
    // after a profile switch the selected project may belong to the other profile
    if (projectId && !s.projects.some((x) => x.id === projectId)) setProjectId(s.projects[0]?.id);
    else if (!projectId && s.projects[0]) setProjectId(s.projects[0].id);
  }, [s, projectId]);
  useEffect(() => localStorage.setItem('orchestra.view', view), [view]);
  useEffect(() => {
    const flavor = s?.workspace?.flavor ?? 'normal';
    document.body.dataset.flavor = flavor;
    document.title = flavor === 'test' ? 'Test Orchestra' : 'Orchestra — AI Workspace OS';
  }, [s?.workspace?.flavor]);
  useEffect(() => {
    if (!desktop?.onMenu) return;
    const off = desktop.onMenu((cmd: string) => {
      if (cmd === 'view-canvas') setView('canvas');
      else if (cmd === 'view-classic') setView('classic');
      else if (cmd === 'view-mindmap') setView('mindmap');
      else if (cmd === 'stop-all') void api('/stop-all', 'POST', { reason: 'menu' }).then(o.refresh);
      else if (cmd === 'refresh-health') void api('/health/refresh', 'POST').then(() => { o.refresh(); showFlash('installed CLIs re-detected'); });
      else setMenuCmd(cmd);
    });
    const off2 = desktop.onDaemonExit?.((e: { code: number; restarting: boolean } | number) => {
      const { code, restarting } = typeof e === 'number' ? { code: e, restarting: false } : e;
      setFlash(restarting ? `daemon stopped (${code}) — restarting it; the CLI boxes were closed, start them again` : `daemon stopped (${code}) — restart the app; see Help → Open daemon log`);
    });
    const off3 = desktop.onDaemonRestarted?.(() => setFlash('daemon restarted — the CLI boxes were closed; press Resume on a box, or right-click the canvas → Resume all closed CLI boxes'));
    return () => {
      off?.();
      off2?.();
      off3?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const showFlash = (msg: string) => {
    setFlash(msg);
    setTimeout(() => setFlash(undefined), 5000);
  };

  const project = s?.projects.find((p) => p.id === projectId);
  const profileId = s?.profiles?.active ?? 'default';
  const sessions = useMemo(() => (s?.sessions ?? []).filter((x) => x.projectId === projectId && x.status !== 'exited'), [s, projectId]);
  const tasks = useMemo(() => (s?.tasks ?? []).filter((t) => !projectId || t.projectId === projectId).slice().reverse(), [s, projectId]);
  const task = s?.tasks.find((t) => t.id === taskId);

  const run = async (fn: () => Promise<any>, label: string) => {
    try {
      const r = await fn();
      setFlash(`${label}: ${typeof r === 'object' && r?.started ? 'started' : r?.status ?? 'ok'}`);
      o.refresh();
    } catch (e) {
      setFlash(`${label} failed: ${(e as Error).message}`);
    }
    setTimeout(() => setFlash(undefined), 4000);
  };

  if (!s) return <div className="boot">Connecting to Orchestra daemon… {o.connected ? '' : '(start it with `npm run start:server`)'}</div>;

  return (
    <div className={`app ${view !== 'classic' ? 'canvas-mode' : ''}`}>
      <header>
        <div className="brand">
          <img src={s.workspace.flavor === 'test' ? '/orchestra-test.png' : '/orchestra.png'} alt="" width="22" height="22" style={{ verticalAlign: 'middle', marginRight: 8 }} />
          {s.workspace.flavor === 'test' ? 'TEST ORCHESTRA' : 'ORCHESTRA'} <span className="sub">AI Workspace OS · v{s.workspace.version}</span>
          {s.workspace.flavor === 'test' && <span className="flavor-tag">TEST BUILD</span>}
        </div>
        <ProfileMenu state={s} refresh={o.refresh} flash={showFlash} onCreated={() => { setTaskId(undefined); setView('mindmap'); }} onSwitched={() => setTaskId(undefined)} />
        <nav className="view-switch">
          <button className={view === 'canvas' ? 'active' : ''} onClick={() => setView('canvas')}>Canvas</button>
          <button className={view === 'mindmap' ? 'active' : ''} onClick={() => setView('mindmap')}>Mind map</button>
          <button className={view === 'classic' ? 'active' : ''} onClick={() => setView('classic')}>Classic</button>
        </nav>
        <div className="hdr-right">
          {s.workspace.simulate && <span className="pill warn">SIMULATED PROVIDERS</span>}
          <span className={`pill ${o.connected ? 'ok' : 'bad'}`}>{o.connected ? 'daemon connected' : 'disconnected'}</span>
          <span className="pill muted">terminals: {s.workspace.terminalBackend}</span>
          {s.runs.length > 0 && <span className="pill run">{s.runs.length} workflow(s) running</span>}
          <button className="danger" onClick={() => run(() => api('/stop-all', 'POST', { reason: 'ui kill switch' }), 'STOP ALL')}>
            STOP ALL AGENTS
          </button>
          <span className="vibe-credit">vibe coded with fable 5.1, grok 4.6, grok 4.7</span>
        </div>
      </header>

      {view === 'classic' && (
        <aside className="sidebar">
          <Projects state={s} projectId={projectId} onSelect={(id) => (setProjectId(id), setTaskId(undefined))} onChanged={o.refresh} />
          <Quota state={s} onSet={(pool, state) => run(() => api(`/quota/${pool}`, 'POST', { state }), `quota ${pool}`)} />
          <Agents state={s} />
        </aside>
      )}

      <main style={{ gridTemplateRows: `auto minmax(0, 1fr) ${bottom.height}px` }}>
        {view !== 'classic' ? (
          <>
            <div className="top">
              {flash && <div className="flash">{flash}</div>}
              <Permissions state={s} run={run} />
            </div>
            {view === 'mindmap' ? (
              <MindMap key={profileId} profileId={profileId} state={s} refresh={o.refresh} flash={showFlash} onOpenTask={(t) => { setProjectId(t.projectId); setTaskId(t.id); setTab('tasks'); if (bottom.height < 120) bottom.toggle(); }} />
            ) : (
            <Canvas key={profileId} profileId={profileId} state={s} sendTerminal={o.sendTerminal} resizeTerminal={o.resizeTerminal} onTerminalData={o.onTerminalData} refresh={o.refresh} flash={showFlash} menuCommand={menuCmd} onMenuHandled={() => setMenuCmd(null)} onInspectProject={(id) => { setProjectId(id); setTab('tasks'); }} />
            )}
          </>
        ) : project ? (
          <>
            <div className="top">
              <ActionBar state={s} project={project} run={run} onSession={async (agentId) => run(() => api('/sessions', 'POST', { projectId: project.id, agentId }), `start ${agentId}`)} />
              {flash && <div className="flash">{flash}</div>}
              <Permissions state={s} run={run} />
            </div>
            <section className="terminals">
              {sessions.length === 0 && <div className="empty">No terminals. Start Claude, Codex, Cursor, Mistral Vibe or a shell above.</div>}
              {sessions.map((sess) => (
                <div className="term" key={sess.id}>
                  <div className="term-hdr">
                    <b>{agentLabel(s, sess.agentId)}</b> <span className="muted">pid {sess.pid ?? '?'} · {sess.backend}</span>
                    <button className="x" onClick={() => run(() => api(`/sessions/${sess.id}`, 'DELETE'), 'stop session')}>
                      ✕
                    </button>
                  </div>
                  <Terminal sessionId={sess.id} onInput={(d) => o.sendTerminal(sess.id, d)} onResize={(c, r) => o.resizeTerminal(sess.id, c, r)} subscribe={(fn) => o.onTerminalData(sess.id, fn)} />
                </div>
              ))}
            </section>
          </>
        ) : (
          <>
            <div className="top" />
            <div className="empty big">Add a project to begin.</div>
          </>
        )}

        <section className="bottom">
          <div className="bottom-resizer" title="Drag to resize · double-click to collapse/restore" onPointerDown={bottom.startDrag} onDoubleClick={bottom.toggle} />
          <nav className="tabs">
            {(view !== 'classic' ? (['tasks', 'pools', 'council', 'messages', 'events'] as const) : (['tasks', 'council', 'messages', 'events'] as const)).map((t) => (
              <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
                {t === 'pools' ? 'QUOTA & AGENTS' : t.toUpperCase()}
              </button>
            ))}
            {view !== 'classic' && (
              <span className="tab-ctx muted">
                tasks for: <select value={projectId ?? ''} onChange={(e) => setProjectId(e.target.value || undefined)}><option value="">all projects</option>{s.projects.map((pr) => <option key={pr.id} value={pr.id}>{pr.name}</option>)}</select>
              </span>
            )}
          </nav>
          <div className="bottom-body">
            {tab === 'pools' && (
              <div className="pools-grid">
                <Quota state={s} onSet={(pool, state) => run(() => api(`/quota/${pool}`, 'POST', { state }), `quota ${pool}`)} />
                <Agents state={s} />
                {project && <ActionBar state={s} project={project} run={run} onSession={async (agentId) => run(() => api('/sessions', 'POST', { projectId: project.id, agentId }), `start ${agentId}`)} />}
              </div>
            )}
            {tab === 'tasks' && (
              <div className="split">
                <TaskList tasks={tasks} state={s} selected={taskId} onSelect={setTaskId} onCancel={(id) => run(() => api(`/tasks/${id}/cancel`, 'POST'), 'cancel')} />
                <TaskDetail task={task} state={s} events={o.events} />
              </div>
            )}
            {tab === 'council' && <Council events={o.events} />}
            {tab === 'messages' && <Messages events={o.events} />}
            {tab === 'events' && <Events events={o.events} />}
          </div>
        </section>
      </main>
    </div>
  );
}

const BOTTOM_KEY = 'orchestra.bottomHeight';
const BOTTOM_MIN = 34; // just the tab strip

/** Height of the bottom panel in px: drag its top edge, double-click to collapse/restore; remembered per viewer. */
function useBottomPanel() {
  const maxHeight = () => Math.max(BOTTOM_MIN, window.innerHeight - 200);
  const clamp = (h: number) => Math.round(Math.min(maxHeight(), Math.max(BOTTOM_MIN, h)));
  const [height, setHeight] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem(BOTTOM_KEY));
      if (v > 0) return clamp(v);
    } catch {
      /* storage unavailable */
    }
    return clamp(window.innerHeight * 0.35);
  });
  const [restore, setRestore] = useState(260);
  useEffect(() => {
    try {
      localStorage.setItem(BOTTOM_KEY, String(height));
    } catch {
      /* storage unavailable */
    }
  }, [height]);
  useEffect(() => {
    const onResize = () => setHeight((h) => clamp(h));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const startDrag = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startY = e.clientY;
    const startH = height;
    document.body.classList.add('resizing-rows');
    const move = (ev: PointerEvent) => setHeight(clamp(startH - (ev.clientY - startY)));
    const up = () => {
      document.body.classList.remove('resizing-rows');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const toggle = () => {
    if (height > BOTTOM_MIN + 10) {
      setRestore(height);
      setHeight(BOTTOM_MIN);
    } else setHeight(clamp(restore));
  };
  return { height, startDrag, toggle };
}

function agentLabel(s: any, id: string) {
  return s.agents.find((a: any) => a.id === id)?.displayName ?? id;
}

// ---------------------------------------------------------------- sidebar

function Projects({ state, projectId, onSelect, onChanged }: { state: any; projectId?: string; onSelect: (id: string) => void; onChanged: () => void }) {
  const [path, setPath] = useState('');
  const [test, setTest] = useState('');
  return (
    <div className="panel">
      <h3>PROJECTS</h3>
      {state.projects.map((p: any) => (
        <div key={p.id} className={`row ${p.id === projectId ? 'sel' : ''}`} onClick={() => onSelect(p.id)}>
          <span>{p.id === projectId ? '› ' : '  '}{p.name}</span>
          <small className="muted">{p.branch ?? ''} {p.commands?.test ? '· tests' : '· no test cmd'}</small>
        </div>
      ))}
      <form
        className="add"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!path) return;
          await api('/projects', 'POST', { path, test: test || undefined });
          setPath('');
          setTest('');
          onChanged();
        }}
      >
        <input placeholder="absolute path to repo" value={path} onChange={(e) => setPath(e.target.value)} />
        <input placeholder="test command (auto-detected if empty)" value={test} onChange={(e) => setTest(e.target.value)} />
        <button>Add project</button>
      </form>
    </div>
  );
}

function Quota({ state, onSet }: { state: any; onSet: (pool: string, s: string) => void }) {
  return (
    <div className="panel">
      <h3>QUOTA / RESOURCE POOLS</h3>
      {state.quota.map((q: any) => (
        <div key={q.id} className="row col">
          <div>
            <span className="pool">{q.id}</span> <span className={`pill ${QUOTA_CLASS[q.state]}`}>{q.state}</span>
            {q.reasoningReserve ? <small className="muted"> reserve {Math.round(q.reasoningReserve * 100)}% {q.reserveProtected ? '· Grok reserve protected' : ''}</small> : null}
          </div>
          <small className="muted">
            used {q.usedUnits}
            {q.budgetUnits ? `/${q.budgetUnits}` : ''} · {q.source}
            {q.remainingFraction !== undefined ? ` · ${Math.round(q.remainingFraction * 100)}% left` : ''}
          </small>
          <select value="" onChange={(e) => e.target.value && onSet(q.id, e.target.value)}>
            <option value="">set state…</option>
            {['unknown', 'healthy', 'moderate', 'low', 'reserved', 'exhausted'].map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </div>
      ))}
    </div>
  );
}

function Agents({ state }: { state: any }) {
  return (
    <div className="panel">
      <h3>AGENTS</h3>
      {state.agents.map((a: any) => (
        <div key={a.id} className="row col">
          <div>
            <b>{a.displayName ?? a.id}</b> {a.reserveAgent && <span className="pill bad">reserve</span>} {!a.available && <span className="pill bad" title="CLI not found on this computer">missing</span>}
            {state.providerHealth?.[a.provider.id]?.version && <small className="muted"> · {String(state.providerHealth[a.provider.id].version).slice(0, 24)}</small>}
          </div>
          <small className="muted">
            {a.provider.name} · pool {a.quotaPool ?? a.provider.quotaPool} · {a.roles.join(', ')}
          </small>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- actions

function ActionBar({ state, project, run, onSession }: { state: any; project: any; run: (fn: () => Promise<any>, label: string) => void; onSession: (agentId: string) => void }) {
  const [request, setRequest] = useState('');
  const [force, setForce] = useState('');
  const [skipQa, setSkipQa] = useState(false);
  const [noEsc, setNoEsc] = useState(false);
  const [workflow, setWorkflow] = useState('feature');
  const [askTo, setAskTo] = useState('architect');
  const terminalAgents = state.agents.filter((a: any) => !!a.provider.command);
  const councilWfs = Object.values(state.workflows).filter((w: any) => w.mode === 'council') as any[];
  const orchestraWfs = Object.values(state.workflows).filter((w: any) => w.mode === 'orchestra' || w.mode === 'relay') as any[];
  return (
    <div className="actions">
      <div className="line">
        <span className="lbl">{project.name}</span>
        <span className="muted">{project.path}</span>
        <span className="spacer" />
        {terminalAgents.map((a: any) => (
          <button key={a.id} onClick={() => onSession(a.id)}>
            + {a.displayName ?? a.id}
          </button>
        ))}
      </div>
      <div className="line">
        <input className="grow" placeholder="Describe the task… (Orchestra / Solo / Council topic / Ask question)" value={request} onChange={(e) => setRequest(e.target.value)} />
        <select value={force} onChange={(e) => setForce(e.target.value)} title="User override: force an agent">
          <option value="">auto-route</option>
          {state.agents.filter((a: any) => a.id !== 'shell').map((a: any) => (
            <option key={a.id} value={a.id}>
              use {a.displayName ?? a.id}
            </option>
          ))}
        </select>
        <label>
          <input type="checkbox" checked={skipQa} onChange={(e) => setSkipQa(e.target.checked)} /> skip QA
        </label>
        <label>
          <input type="checkbox" checked={noEsc} onChange={(e) => setNoEsc(e.target.checked)} /> no escalate
        </label>
      </div>
      <div className="line">
        <button className="primary" disabled={!request} onClick={() => run(() => api('/solo', 'POST', { projectId: project.id, request, force: force || undefined }), 'Solo')}>
          Solo
        </button>
        <select value={workflow} onChange={(e) => setWorkflow(e.target.value)}>
          {orchestraWfs.map((w) => (
            <option key={w.id} value={w.id}>
              {w.id}
            </option>
          ))}
        </select>
        <button className="primary" disabled={!request} onClick={() => run(() => api('/orchestra', 'POST', { projectId: project.id, request, workflow, force: force || undefined, skipQa, noEscalate: noEsc }), 'Orchestra')}>
          Orchestra
        </button>
        <button onClick={() => run(() => api('/qa', 'POST', { projectId: project.id, force: force || undefined, noEscalate: noEsc, title: `QA: ${project.name} changes` }), 'QA on changes')}>Run QA on changes</button>
        <button disabled={!request} onClick={() => run(() => api('/council', 'POST', { projectId: project.id, topic: request, workflow: councilWfs[0]?.id }), 'Council')}>
          Council
        </button>
        <select value={askTo} onChange={(e) => setAskTo(e.target.value)}>
          {state.agents.filter((a: any) => a.id !== 'shell').map((a: any) => (
            <option key={a.id} value={a.id}>
              ask {a.displayName ?? a.id}
            </option>
          ))}
        </select>
        <button disabled={!request} onClick={() => run(() => api('/ask', 'POST', { projectId: project.id, to: askTo, question: request }), `Ask ${askTo}`)}>
          Ask
        </button>
      </div>
    </div>
  );
}

function Permissions({ state, run }: { state: any; run: (fn: () => Promise<any>, label: string) => void }) {
  if (!state.pendingPermissions.length) return null;
  return (
    <div className="perm">
      {state.pendingPermissions.map((p: any) => (
        <div key={p.requestId} className="line">
          <b>PERMISSION</b> {p.agentId} wants <code>{p.action}</code> — {p.detail}
          <span className="spacer" />
          <button className="primary" onClick={() => run(() => api(`/permissions/${p.requestId}`, 'POST', { approve: true }), 'approve')}>
            Approve
          </button>
          <button className="danger" onClick={() => run(() => api(`/permissions/${p.requestId}`, 'POST', { approve: false }), 'deny')}>
            Deny
          </button>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- tasks

function TaskList({ tasks, state, selected, onSelect, onCancel }: { tasks: any[]; state: any; selected?: string; onSelect: (id: string) => void; onCancel: (id: string) => void }) {
  // group child tasks under their parent so a multi-stage run reads as one flow
  const childrenOf = new Map<string, any[]>();
  const roots: any[] = [];
  for (const t of tasks) {
    if (t.parentTaskId && tasks.some((p) => p.id === t.parentTaskId)) childrenOf.set(t.parentTaskId, [...(childrenOf.get(t.parentTaskId) ?? []), t]);
    else roots.push(t); // roots, plus orphans whose parent is outside the current filter
  }
  return (
    <div className="tasklist">
      {tasks.length === 0 && <div className="empty">No tasks yet.</div>}
      {roots.map((t) => {
        const kids = (childrenOf.get(t.id) ?? []).slice().sort((a, b) => a.createdAt - b.createdAt);
        const done = kids.filter((k) => ['completed', 'failed', 'cancelled'].includes(k.status)).length;
        return (
          <div key={t.id}>
            <TaskRow task={t} state={state} selected={selected} onSelect={onSelect} onCancel={onCancel}>
              {kids.length > 0 && (
                <span className="pill muted" title={`${done} of ${kids.length} steps finished`}>
                  {done}/{kids.length} steps
                </span>
              )}
            </TaskRow>
            {kids.map((k) => (
              <div className="tgroup" key={k.id}>
                <TaskRow task={k} state={state} selected={selected} onSelect={onSelect} onCancel={onCancel} />
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function TaskRow({ task, state, selected, onSelect, onCancel, children }: { task: any; state: any; selected?: string; onSelect: (id: string) => void; onCancel: (id: string) => void; children?: ReactNode }) {
  const t = task;
  return (
    <div className={`trow ${t.id === selected ? 'sel' : ''}`} onClick={() => onSelect(t.id)}>
      <span className="tid">#{t.id.slice(0, 6)}</span>
      <span className="ttl">
        {t.parentTaskId ? '↳ ' : ''}
        {t.title}
      </span>
      <span className="agent">{t.assignedAgentId ? agentLabel(state, t.assignedAgentId) : '—'}</span>
      <span className={`pill ${STATUS_CLASS[t.status] ?? ''}`}>{t.status.toUpperCase()}</span>
      {t.testStatus && <span className={`pill ${t.testStatus === 'passed' ? 'ok' : t.testStatus === 'failed' ? 'bad' : 'muted'}`}>tests {t.testStatus}</span>}
      {t.escalations?.length > 0 && <span className="pill warn">escalated</span>}
      {children}
      {!['completed', 'failed', 'cancelled'].includes(t.status) && (
        <button
          className="x"
          onClick={(e) => {
            e.stopPropagation();
            onCancel(t.id);
          }}
        >
          stop
        </button>
      )}
    </div>
  );
}

function TaskDetail({ task, state, events }: { task?: any; state: any; events: AnyEvent[] }) {
  if (!task) return <div className="detail empty">Select a task to inspect attempts, routing decisions, escalations, messages and test results.</div>;
  const msgs = events.filter((e) => e.type === 'agent.message' && e.payload.taskId === task.id);
  const perms = events.filter((e) => (e.type === 'permission.requested' || e.type === 'permission.denied' || e.type === 'permission.approved') && e.payload.taskId === task.id);
  return (
    <div className="detail">
      <h4>
        #{task.id.slice(0, 8)} {task.title} <span className={`pill ${STATUS_CLASS[task.status]}`}>{task.status}</span>
      </h4>
      <div className="kv">
        <span>mode</span><b>{task.mode}</b>
        <span>kind</span><b>{task.kind}</b>
        <span>agent</span><b>{task.assignedAgentId ? agentLabel(state, task.assignedAgentId) : '—'}</b>
        <span>attempts</span><b>{task.attempts.length}</b>
        <span>agent calls</span><b>{task.usage.agentCalls}</b>
        <span>pool usage</span><b>{Object.entries(task.usage.perPool).map(([k, v]) => `${k}:${v}`).join(' ') || '—'}</b>
        <span>created</span><b>{new Date(task.createdAt).toLocaleTimeString()}</b>
        {task.endedAt && (<><span>ended</span><b>{new Date(task.endedAt).toLocaleTimeString()}</b></>)}
      </div>

      {task.changedFiles.length > 0 && (
        <>
          <h5>Changed files</h5>
          <ul className="files">{task.changedFiles.map((f: string) => <li key={f}>{f}</li>)}</ul>
        </>
      )}

      <h5>Attempts</h5>
      {task.attempts.map((a: any) => (
        <div key={a.n} className="attempt">
          <div>
            <b>#{a.n} {agentLabel(state, a.agentId)}</b> <span className={`pill ${a.outcome === 'success' ? 'ok' : a.outcome === 'failure' ? 'bad' : 'muted'}`}>{a.outcome}</span>
            {a.failure && <span className="muted"> · {a.failure.reason}</span>}
          </div>
          <div className="muted">{a.summary}</div>
          {a.testResult && (
            <details>
              <summary className={a.testResult.passed ? 'ok' : 'bad'}>
                tests: {a.testResult.summary} · <code>{a.testResult.command}</code> · exit {a.testResult.exitCode}
              </summary>
              <pre>{(a.testResult.stdout + '\n' + a.testResult.stderr).trim().slice(0, 6000)}</pre>
            </details>
          )}
        </div>
      ))}

      {task.escalations.length > 0 && (
        <>
          <h5>Escalation history</h5>
          {task.escalations.map((e: any, i: number) => (
            <div key={i} className="esc">
              {agentLabel(state, e.fromAgentId)} → <b>{agentLabel(state, e.toAgentId)}</b> <span className="pill warn">{e.failureClass}</span> <span className="muted">{e.reason}</span>
            </div>
          ))}
        </>
      )}

      <h5>Routing decisions</h5>
      {task.routing.map((r: any, i: number) => (
        <details key={i} open={i === task.routing.length - 1} className="routing">
          <summary>
            {r.taskKind}: <b>{r.selectedAgentId ? agentLabel(state, r.selectedAgentId) : 'no eligible agent'}</b> {r.override && <span className="pill warn">user override</span>}
          </summary>
          <pre>{r.summary.join('\n')}</pre>
          <table>
            <tbody>
              {r.candidates.map((c: any) => (
                <tr key={c.agentId} className={c.eligible ? '' : 'muted'}>
                  <td>{agentLabel(state, c.agentId)}</td>
                  <td>{c.eligible ? c.score : '—'}</td>
                  <td>{c.eligible ? c.reasons.join('; ') : c.rejectedBecause}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ))}

      {msgs.length > 0 && (
        <>
          <h5>Agent messages</h5>
          {msgs.map((m) => (
            <div key={m.id} className="msg">
              <b>{agentLabel(state, m.payload.from)}</b> → {agentLabel(state, m.payload.to)}: <span>{m.payload.message}</span>
            </div>
          ))}
        </>
      )}
      {perms.length > 0 && (
        <>
          <h5>Permissions</h5>
          {perms.map((p) => <div key={p.id} className="muted">{p.type} {p.payload.action ?? ''} {p.payload.detail ?? ''}</div>)}
        </>
      )}
      {task.notes.length > 0 && (
        <>
          <h5>Notes</h5>
          <pre>{task.notes.join('\n')}</pre>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- council / messages / events

function Council({ events }: { events: AnyEvent[] }) {
  const councils = new Map<string, { topic?: string; participants?: string[]; rounds: any[]; done?: any }>();
  for (const e of events) {
    if (e.type === 'council.started') councils.set(e.payload.councilId, { topic: e.payload.topic, participants: e.payload.participants, rounds: [] });
    if (e.type === 'council.round') councils.get(e.payload.councilId)?.rounds.push(e.payload);
    if (e.type === 'council.completed') {
      const c = councils.get(e.payload.councilId) ?? { rounds: [] };
      c.done = e.payload;
      councils.set(e.payload.councilId, c);
    }
  }
  const list = [...councils.entries()].reverse();
  if (!list.length) return <div className="empty">No councils yet. Type a topic and press Council.</div>;
  return (
    <div className="council">
      {list.map(([id, c]) => (
        <div key={id} className="cthread">
          <h4>
            {c.topic ?? id} <span className={`pill ${c.done ? 'ok' : 'run'}`}>{c.done ? c.done.status : 'running'}</span> <small className="muted">{c.participants?.join(', ')}</small>
          </h4>
          {c.rounds.map((r) => (
            <div key={r.round} className="round">
              <div className="muted">Round {r.round}</div>
              {r.messages.map((m: any, i: number) => (
                <div key={i} className="msg">
                  <b>{m.agentId}</b>
                  <div>{m.content}</div>
                </div>
              ))}
            </div>
          ))}
          {c.done?.summary && (
            <div className="summary">
              <b>Decision:</b> {c.done.summary.decision}
              <br />
              <b>Reasoning:</b> {c.done.summary.reasoning}
              <br />
              <b>Disagreements:</b> {c.done.summary.disagreements.join('; ') || '—'}
              <br />
              <b>Risks:</b> {c.done.summary.risks.join('; ') || '—'}
              <br />
              <b>Implementation:</b> {c.done.summary.implementationRecommendation || '—'}
              <br />
              <b>Testing implications:</b> {c.done.summary.testingImplications || '—'}
              <br />
              <small className="muted">{c.done.stopReason}</small>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function Messages({ events }: { events: AnyEvent[] }) {
  const msgs = events.filter((e) => e.type === 'agent.message').slice(-200).reverse();
  if (!msgs.length) return <div className="empty">No agent messages yet.</div>;
  return (
    <div className="log">
      {msgs.map((m) => (
        <div key={m.id} className="msg">
          <span className="muted">{new Date(m.ts).toLocaleTimeString()}</span> <b>{m.payload.from}</b> → {m.payload.to} <span className="muted">[{m.payload.project}{m.payload.thread ? ` · ${m.payload.thread}` : ''}]</span>
          <div>{m.payload.message}</div>
        </div>
      ))}
    </div>
  );
}

function Events({ events }: { events: AnyEvent[] }) {
  const list = events.filter((e) => e.type !== 'task.updated').slice(-400).reverse();
  return (
    <div className="log mono">
      {list.map((e) => (
        <div key={e.id}>
          <span className="muted">{new Date(e.ts).toLocaleTimeString()}</span> <b>{e.type}</b> <span className="muted">{JSON.stringify(e.payload, (k, v) => (['stdout', 'stderr', 'task', 'candidates', 'pool'].includes(k) ? undefined : v)).slice(0, 220)}</span>
        </div>
      ))}
    </div>
  );
}

/** Profiles: separate workspaces (projects, canvas, mind map, settings). Sessions of the other profiles keep running. */
function ProfileMenu({ state, refresh, flash, onCreated, onSwitched }: { state: any; refresh: () => void; flash: (m: string) => void; onCreated: () => void; onSwitched: () => void }) {
  const profiles = state.profiles as { active: string; list: { id: string; name: string; projects: number; liveSessions: number }[] } | undefined;
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<{ kind: 'new' } | { kind: 'rename'; id: string; name: string } | null>(null);
  if (!profiles) return null;
  const active = profiles.list.find((x) => x.id === profiles.active);
  const go = async (fn: () => Promise<any>, ok?: string) => {
    try {
      await fn();
      refresh();
      if (ok) flash(ok);
      return true;
    } catch (e) {
      flash((e as Error).message);
      return false;
    }
  };
  const switchTo = (id: string, name: string) => {
    setOpen(false);
    if (id === profiles.active) return;
    void go(() => api(`/profiles/${encodeURIComponent(id)}/activate`, 'POST'), `profile: ${name}`).then((ok) => ok && onSwitched());
  };
  const remove = (id: string, name: string, live: number) => {
    setOpen(false);
    if (!window.confirm(`Delete profile "${name}"? Its canvas and mind map are removed; projects no other profile shows are forgotten${live ? ` and their ${live} running session(s) stopped` : ''}. Project folders on disk are not touched.`)) return;
    void go(() => api(`/profiles/${encodeURIComponent(id)}`, 'DELETE'), `profile ${name} deleted`);
  };
  return (
    <div className="profile-menu">
      <button className="profile-btn" onClick={() => setOpen(!open)} title="Profiles: each one has its own projects, canvas, mind map and settings">
        <span className="muted">profile</span> <b>{active?.name ?? profiles.active}</b> ▾
      </button>
      {open && (
        <>
          <div className="profile-shade" onClick={() => setOpen(false)} />
          <div className="popover profile-pop">
            {profiles.list.map((pr) => (
              <div key={pr.id} className={`profile-row ${pr.id === profiles.active ? 'sel' : ''}`}>
                <button className="profile-pick" onClick={() => switchTo(pr.id, pr.name)}>
                  {pr.id === profiles.active ? '● ' : '○ '}{pr.name}
                  <span className="muted small"> · {pr.projects} project{pr.projects === 1 ? '' : 's'}{pr.liveSessions ? ` · ${pr.liveSessions} live` : ''}</span>
                </button>
                <button className="icon" title="Rename" onClick={() => { setOpen(false); setDialog({ kind: 'rename', id: pr.id, name: pr.name }); }}>✎</button>
                {pr.id !== profiles.active && <button className="icon danger" title="Delete profile" onClick={() => remove(pr.id, pr.name, pr.liveSessions)}>✕</button>}
              </div>
            ))}
            <button className="primary" style={{ marginTop: 6, width: '100%' }} onClick={() => { setOpen(false); setDialog({ kind: 'new' }); }}>+ New profile…</button>
          </div>
        </>
      )}
      {dialog?.kind === 'new' && <NewProfileDialog onCancel={() => setDialog(null)} onDone={(msg) => { setDialog(null); refresh(); flash(msg); onCreated(); }} onError={flash} />}
      {dialog?.kind === 'rename' && (
        <RenameDialog name={dialog.name} onCancel={() => setDialog(null)} onSave={(name) => void go(() => api(`/profiles/${encodeURIComponent(dialog.id)}/rename`, 'POST', { name }), `renamed to ${name}`).then((ok) => ok && setDialog(null))} />
      )}
    </div>
  );
}

function NewProfileDialog({ onCancel, onDone, onError }: { onCancel: () => void; onDone: (msg: string) => void; onError: (m: string) => void }) {
  const [name, setName] = useState('');
  const [path, setPath] = useState('');
  const [busy, setBusy] = useState(false);
  const desktop = (window as any).orchestraDesktop;
  async function pick() {
    const p = await desktop?.pickFolder?.();
    if (p) setPath(p);
  }
  async function create() {
    setBusy(true);
    try {
      const pr = await api('/profiles', 'POST', { name: name.trim() });
      await api(`/profiles/${encodeURIComponent(pr.id)}/activate`, 'POST');
      let extra = '';
      if (path.trim()) {
        try {
          const proj = await api('/projects', 'POST', { path: path.trim() });
          extra = ` with project ${proj.name}`;
        } catch (e) {
          extra = ` — project not added: ${(e as Error).message}`;
        }
      }
      onDone(`profile ${pr.name} created${extra}`);
    } catch (e) {
      setBusy(false);
      onError((e as Error).message);
    }
  }
  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h4>New profile</h4>
        <div className="muted small">A separate workspace: its own projects, canvas, mind map and settings (bypass, edit guard). The current profile keeps everything, and its sessions keep running.</div>
        <label className="col">Name
          <input autoFocus value={name} placeholder="e.g. Shop plan" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) void create(); }} />
        </label>
        <label className="col">Project folder (optional, can be added later)
          <div className="line" style={{ gap: 6 }}>
            <input style={{ flex: 1 }} value={path} placeholder="C:\path\to\project" onChange={(e) => setPath(e.target.value)} />
            {desktop?.pickFolder && <button onClick={() => void pick()}>Browse…</button>}
          </div>
        </label>
        <div className="line" style={{ justifyContent: 'flex-end' }}>
          <button onClick={onCancel}>Cancel</button>
          <button className="primary" disabled={busy || !name.trim()} onClick={() => void create()}>Create and open</button>
        </div>
      </div>
    </div>
  );
}

function RenameDialog({ name, onCancel, onSave }: { name: string; onCancel: () => void; onSave: (name: string) => void }) {
  const [v, setV] = useState(name);
  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h4>Rename profile</h4>
        <input autoFocus value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && v.trim()) onSave(v.trim()); }} />
        <div className="line" style={{ justifyContent: 'flex-end' }}>
          <button onClick={onCancel}>Cancel</button>
          <button className="primary" disabled={!v.trim()} onClick={() => onSave(v.trim())}>Save</button>
        </div>
      </div>
    </div>
  );
}
