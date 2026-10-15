import { watch } from 'node:fs';
import path from 'node:path';
import type { EventBus, SessionInfo } from '@orchestra/core';

/**
 * queue: one writer per project at a time; other prompts wait for their turn.
 * warn:  everyone writes freely; overlapping writes to a file are reported.
 * off:   no tracking beyond pass-through.
 */
export type EditGuardMode = 'queue' | 'warn' | 'off';

export interface EditGuardOptions {
  bus: EventBus;
  /** Writes straight to the session's terminal (bypasses the guard). */
  write: (sessionId: string, data: string) => void;
  projectPath: (projectId: string) => string | undefined;
  labelFor?: (agentId: string) => string;
  mode?: EditGuardMode;
  /** A busy session with no output for this long has finished its turn. */
  quietMs?: number;
  /** Interval of the idle check; 0 = call tick() yourself (tests). */
  tickMs?: number;
  now?: () => number;
  /** File watcher factory; returns a closer. Defaults to recursive fs.watch. */
  watchDir?: (dir: string, onChange: (relPath: string) => void) => () => void;
  /** Report the same file overlap at most once per window. */
  conflictWindowMs?: number;
}

interface Writer {
  kind: 'session' | 'task';
  id: string;
  projectId: string;
  agentId?: string;
  label: string;
  busy: boolean;
  busySince: number;
  lastActivity: number;
  inPaste: boolean;
  turnFiles: Set<string>;
}

interface Held {
  sessionId: string;
  data: string;
  since: number;
}

interface Waiter {
  id: string;
  projectId: string;
  label: string;
  since: number;
  grant: () => void;
  fail: (err: Error) => void;
}

/** Folders whose churn never means "an agent edited the project". */
const IGNORED = new Set(['.git', 'node_modules', '.orchestra', 'dist', 'build', 'out', 'release', 'coverage', '.next', '.vite', '.turbo', '.cache', 'target', '__pycache__', '.venv', 'venv']);

export function isIgnoredPath(rel: string): boolean {
  return rel.split(/[\\/]/).some((part) => IGNORED.has(part));
}

/**
 * Index of the first Enter that submits a prompt, or -1. Enter inside a bracketed
 * paste (multi-line paste) and Alt+Enter (ESC CR, a newline in most TUIs) do not submit.
 */
export function findSubmit(data: string, inPaste = false): { index: number; inPaste: boolean } {
  let paste = inPaste;
  let found = -1;
  for (let i = 0; i < data.length; i++) {
    if (data.startsWith('\x1b[200~', i)) {
      paste = true;
      i += 5;
      continue;
    }
    if (data.startsWith('\x1b[201~', i)) {
      paste = false;
      i += 5;
      continue;
    }
    if (found < 0 && !paste && data[i] === '\r' && data[i - 1] !== '\x1b') found = i;
  }
  return { index: found, inPaste: paste };
}

let taskSeq = 0;

/**
 * Keeps CLI sessions (and headless tasks) that share a project folder from
 * writing at the same time. A session's turn starts when a prompt is submitted
 * (Enter) and ends when its terminal has been quiet for `quietMs`. In queue mode
 * an Enter sent to a second session of the same project is held back and
 * delivered when the project is free; a headless task waits the same way.
 */
export class EditGuard {
  private writers = new Map<string, Writer>();
  private held = new Map<string, Held>();
  private waiters: Waiter[] = [];
  private watchers = new Map<string, () => void>();
  private turnKeys = new Map<string, string>();
  private reported = new Map<string, number>();
  private conflicts: { projectId: string; path: string; writers: string[]; at: number }[] = [];
  private timer?: NodeJS.Timeout;
  private unsubs: (() => void)[] = [];
  private _mode: EditGuardMode;
  private readonly quietMs: number;
  private readonly now: () => number;

  constructor(private readonly opts: EditGuardOptions) {
    this._mode = opts.mode ?? 'queue';
    this.quietMs = opts.quietMs ?? 6000;
    this.now = opts.now ?? Date.now;
    const bus = opts.bus;
    this.unsubs.push(
      bus.on('terminal.started', (e) => this.track(e.payload.session)),
      bus.on('terminal.data', (e) => this.activity(e.payload.sessionId)),
      bus.on('terminal.exit', (e) => this.untrack(e.payload.sessionId)),
    );
    const tickMs = opts.tickMs ?? 1000;
    if (tickMs > 0) {
      this.timer = setInterval(() => this.tick(), tickMs);
      this.timer.unref?.();
    }
  }

  get mode(): EditGuardMode {
    return this._mode;
  }

  setMode(mode: EditGuardMode) {
    if (mode === this._mode) return;
    this._mode = mode;
    this.opts.bus.emit('edit.mode', { mode });
    if (mode !== 'queue') {
      for (const h of [...this.held.values()]) this.deliver(h, 'mode');
      for (const w of [...this.waiters]) this.grantTask(w, 'mode');
    }
    for (const p of this.projectIds()) this.syncWatcher(p);
  }

  /** Terminal input from the UI. Everything except a held-back Enter goes straight through. */
  input(sessionId: string, data: string) {
    const w = this.writers.get(sessionId);
    if (!w || this._mode === 'off') return this.opts.write(sessionId, data);
    const held = this.held.get(sessionId);
    if (held) {
      // Ctrl+C while waiting gives the prompt back instead of sending it later.
      if (data.includes('\x03')) {
        this.cancel(sessionId);
        return this.opts.write(sessionId, data);
      }
      held.data += data;
      return;
    }
    const { index, inPaste } = findSubmit(data, w.inPaste);
    w.inPaste = inPaste;
    if (index < 0) return this.opts.write(sessionId, data);
    const blockers = this.blockers(w);
    if (this._mode === 'queue' && (blockers.length || this.queueLength(w.projectId))) {
      if (index > 0) this.opts.write(sessionId, data.slice(0, index));
      this.held.set(sessionId, { sessionId, data: data.slice(index), since: this.now() });
      this.opts.bus.emit('edit.queued', { projectId: w.projectId, id: w.id, kind: 'session', label: w.label, waitingFor: blockers.map((b) => b.label) });
      this.pump(w.projectId);
      return;
    }
    this.opts.write(sessionId, data);
    this.startTurn(w);
  }

  /** "Send now": deliver a held prompt even though another writer is busy. */
  release(sessionId: string): boolean {
    const h = this.held.get(sessionId);
    if (!h) return false;
    this.deliver(h, 'manual');
    return true;
  }

  /** Drop a held Enter; the typed prompt stays in the CLI's input box. */
  cancel(sessionId: string): boolean {
    const h = this.held.get(sessionId);
    const w = this.writers.get(sessionId);
    if (!h || !w) return false;
    this.held.delete(sessionId);
    this.opts.bus.emit('edit.cancelled', { projectId: w.projectId, id: w.id, kind: 'session', label: w.label });
    this.pump(w.projectId);
    return true;
  }

  /**
   * Waits until the project has no busy writer, then holds it for a headless
   * task. Call the returned function when the task is done.
   */
  acquireTask(projectId: string, label: string, signal?: AbortSignal): Promise<() => void> {
    const id = `task-${++taskSeq}`;
    return new Promise((resolve, reject) => {
      const done = () => this.finishTask(id);
      const waiter: Waiter = {
        id,
        projectId,
        label,
        since: this.now(),
        grant: () => resolve(done),
        fail: reject,
      };
      if (signal?.aborted) return reject(new Error('aborted'));
      signal?.addEventListener('abort', () => {
        const i = this.waiters.indexOf(waiter);
        if (i < 0) return;
        this.waiters.splice(i, 1);
        this.opts.bus.emit('edit.cancelled', { projectId, id, kind: 'task', label });
        reject(new Error('aborted while waiting for the project'));
        this.pump(projectId);
      });
      const busy = this.busyWriters(projectId);
      if (this._mode !== 'queue' || (!busy.length && !this.queueLength(projectId))) return this.grantTask(waiter);
      this.waiters.push(waiter);
      this.opts.bus.emit('edit.queued', { projectId, id, kind: 'task', label, waitingFor: busy.map((b) => b.label) });
    });
  }

  /** Ends turns of sessions that went quiet and hands the project to the next in line. */
  tick() {
    const t = this.now();
    const touched = new Set<string>();
    for (const w of this.writers.values()) {
      if (w.kind === 'session' && w.busy && t - w.lastActivity >= this.quietMs) {
        w.busy = false;
        touched.add(w.projectId);
      }
    }
    for (const p of touched) this.emitTurn(p);
    for (const p of new Set([...touched, ...[...this.held.values()].map((h) => this.writers.get(h.sessionId)?.projectId).filter(Boolean) as string[], ...this.waiters.map((w) => w.projectId)])) this.pump(p);
  }

  snapshot() {
    const projects: Record<string, { active: { id: string; kind: string; label: string; since: number }[]; queue: { id: string; kind: string; label: string; since: number }[] }> = {};
    const sessions: Record<string, { busy: boolean; queued: boolean; queuedSince?: number; waitingFor: string[]; turnFiles: string[] }> = {};
    for (const p of this.projectIds()) {
      projects[p] = {
        active: this.busyWriters(p).map((w) => ({ id: w.id, kind: w.kind, label: w.label, since: w.busySince })),
        queue: this.queue(p).map((q) => ({ id: q.id, kind: q.kind, label: q.label, since: q.since })),
      };
    }
    for (const w of this.writers.values()) {
      if (w.kind !== 'session') continue;
      const h = this.held.get(w.id);
      sessions[w.id] = {
        busy: w.busy,
        queued: !!h,
        queuedSince: h?.since,
        waitingFor: h ? this.blockers(w).map((b) => b.label) : [],
        turnFiles: [...w.turnFiles].slice(0, 50),
      };
    }
    return { mode: this._mode, quietMs: this.quietMs, projects, sessions, conflicts: [...this.conflicts] };
  }

  /** Called for every changed file under a watched project folder. */
  fileChanged(projectId: string, relPath: string) {
    const rel = relPath.replace(/\\/g, '/');
    if (!rel || isIgnoredPath(rel)) return;
    const busy = this.busyWriters(projectId);
    for (const w of busy) w.turnFiles.add(rel);
    if (busy.length < 2) return;
    const key = `${projectId}\n${rel}`;
    const last = this.reported.get(key);
    const t = this.now();
    if (last !== undefined && t - last < (this.opts.conflictWindowMs ?? 60_000)) return;
    this.reported.set(key, t);
    const writers = busy.map((w) => w.label);
    this.conflicts = [...this.conflicts, { projectId, path: rel, writers, at: t }].slice(-20);
    this.opts.bus.emit('edit.conflict', { projectId, path: rel, writers });
    this.opts.bus.emit('orchestra.log', { level: 'warn', message: `${rel} changed while ${writers.join(' and ')} were both working in ${projectId}` });
  }

  close() {
    if (this.timer) clearInterval(this.timer);
    for (const u of this.unsubs) u();
    for (const c of this.watchers.values()) c();
    this.watchers.clear();
  }

  // ---- internals -------------------------------------------------------------------

  private track(s: SessionInfo) {
    if (s.agentId === 'shell') return; // the user's own shell box is never queued
    const label = this.opts.labelFor?.(s.agentId) ?? s.agentId;
    this.writers.set(s.id, { kind: 'session', id: s.id, projectId: s.projectId, agentId: s.agentId, label, busy: false, busySince: 0, lastActivity: 0, inPaste: false, turnFiles: new Set() });
    this.syncWatcher(s.projectId);
  }

  private untrack(sessionId: string) {
    const w = this.writers.get(sessionId);
    if (!w) return;
    this.writers.delete(sessionId);
    if (this.held.delete(sessionId)) this.opts.bus.emit('edit.cancelled', { projectId: w.projectId, id: w.id, kind: 'session', label: w.label });
    this.emitTurn(w.projectId);
    this.pump(w.projectId);
    this.syncWatcher(w.projectId);
  }

  private activity(sessionId: string) {
    const w = this.writers.get(sessionId);
    if (w?.busy) w.lastActivity = this.now();
  }

  private startTurn(w: Writer) {
    const t = this.now();
    if (!w.busy) {
      w.busySince = t;
      w.turnFiles = new Set();
    }
    w.busy = true;
    w.lastActivity = t;
    this.emitTurn(w.projectId);
  }

  private busyWriters(projectId: string): Writer[] {
    return [...this.writers.values()].filter((w) => w.projectId === projectId && w.busy);
  }

  private blockers(w: Writer): Writer[] {
    return this.busyWriters(w.projectId).filter((b) => b.id !== w.id);
  }

  private queue(projectId: string): { id: string; kind: 'session' | 'task'; label: string; since: number }[] {
    const sessions = [...this.held.values()]
      .map((h) => ({ h, w: this.writers.get(h.sessionId) }))
      .filter((x) => x.w?.projectId === projectId)
      .map((x) => ({ id: x.h.sessionId, kind: 'session' as const, label: x.w!.label, since: x.h.since }));
    const tasks = this.waiters.filter((w) => w.projectId === projectId).map((w) => ({ id: w.id, kind: 'task' as const, label: w.label, since: w.since }));
    return [...sessions, ...tasks].sort((a, b) => a.since - b.since);
  }

  private queueLength(projectId: string): number {
    return this.queue(projectId).length;
  }

  private pump(projectId: string) {
    if (this._mode !== 'queue') return;
    if (this.busyWriters(projectId).length) return;
    const next = this.queue(projectId)[0];
    if (!next) return;
    if (next.kind === 'session') this.deliver(this.held.get(next.id)!, 'turn');
    else this.grantTask(this.waiters.find((w) => w.id === next.id)!, 'turn');
  }

  private deliver(h: Held, reason: 'turn' | 'manual' | 'mode') {
    const w = this.writers.get(h.sessionId);
    this.held.delete(h.sessionId);
    if (!w) return;
    this.opts.write(h.sessionId, h.data);
    this.startTurn(w);
    this.opts.bus.emit('edit.released', { projectId: w.projectId, id: w.id, kind: 'session', label: w.label, reason });
  }

  private grantTask(waiter: Waiter, reason?: 'turn' | 'mode') {
    const i = this.waiters.indexOf(waiter);
    if (i >= 0) this.waiters.splice(i, 1);
    const t = this.now();
    this.writers.set(waiter.id, { kind: 'task', id: waiter.id, projectId: waiter.projectId, label: waiter.label, busy: true, busySince: t, lastActivity: t, inPaste: false, turnFiles: new Set() });
    if (reason) this.opts.bus.emit('edit.released', { projectId: waiter.projectId, id: waiter.id, kind: 'task', label: waiter.label, reason });
    this.emitTurn(waiter.projectId);
    this.syncWatcher(waiter.projectId);
    waiter.grant();
  }

  private finishTask(id: string) {
    const w = this.writers.get(id);
    if (!w) return;
    this.writers.delete(id);
    this.emitTurn(w.projectId);
    this.pump(w.projectId);
    this.syncWatcher(w.projectId);
  }

  private emitTurn(projectId: string) {
    const active = this.busyWriters(projectId).map((w) => w.label);
    const key = active.join('\n');
    if ((this.turnKeys.get(projectId) ?? '') === key) return;
    this.turnKeys.set(projectId, key);
    this.opts.bus.emit('edit.turn', { projectId, active });
  }

  private projectIds(): string[] {
    return [...new Set([...[...this.writers.values()].map((w) => w.projectId), ...this.waiters.map((w) => w.projectId)])];
  }

  /** Watch a project folder while it has writers (and the guard is on). */
  private syncWatcher(projectId: string) {
    const want = this._mode !== 'off' && [...this.writers.values()].some((w) => w.projectId === projectId);
    const has = this.watchers.has(projectId);
    if (want && !has) {
      const dir = this.opts.projectPath(projectId);
      if (!dir) return;
      const watchDir = this.opts.watchDir ?? defaultWatch;
      this.watchers.set(projectId, watchDir(dir, (rel) => this.fileChanged(projectId, rel)));
    } else if (!want && has) {
      this.watchers.get(projectId)!();
      this.watchers.delete(projectId);
    }
  }
}

function defaultWatch(dir: string, onChange: (rel: string) => void): () => void {
  try {
    const w = watch(dir, { recursive: true }, (_evt, file) => {
      if (file) onChange(String(file).split(path.sep).join('/'));
    });
    w.on('error', () => w.close());
    return () => w.close();
  } catch {
    return () => {};
  }
}
