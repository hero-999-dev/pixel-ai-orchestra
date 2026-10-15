import { describe, expect, it } from 'vitest';
import { EventBus, type SessionInfo } from '@orchestra/core';
import { EditGuard, findSubmit, isIgnoredPath, type EditGuardMode } from './editGuard.ts';

function setup(mode: EditGuardMode = 'queue') {
  const bus = new EventBus();
  let t = 1000;
  const writes: [string, string][] = [];
  const changes = new Map<string, (rel: string) => void>();
  const guard = new EditGuard({
    bus,
    mode,
    write: (id, data) => writes.push([id, data]),
    projectPath: (id) => `/p/${id}`,
    labelFor: (a) => a.toUpperCase(),
    now: () => t,
    quietMs: 5000,
    tickMs: 0,
    watchDir: (dir, onChange) => {
      changes.set(dir, onChange);
      return () => changes.delete(dir);
    },
  });
  const events: { type: string; payload: any }[] = [];
  bus.on('*', (e) => events.push({ type: e.type, payload: e.payload }));
  const start = (id: string, agentId: string, projectId = 'nebula') => {
    const session: SessionInfo = { id, projectId, agentId, providerId: agentId, status: 'running', cols: 80, rows: 24, startedAt: t, backend: 'pty' };
    bus.emit('terminal.started', { session });
  };
  const output = (id: string) => bus.emit('terminal.data', { sessionId: id, data: 'x' });
  const advance = (ms: number) => {
    t += ms;
    guard.tick();
  };
  const sent = (id: string) => writes.filter((w) => w[0] === id).map((w) => w[1]).join('');
  return { bus, guard, writes, events, start, output, advance, sent, changes };
}

describe('findSubmit', () => {
  it('finds a plain Enter', () => {
    expect(findSubmit('fix the bug\r').index).toBe(11);
  });
  it('ignores Enter inside a bracketed paste and Alt+Enter', () => {
    expect(findSubmit('\x1b[200~a\rb\x1b[201~').index).toBe(-1);
    expect(findSubmit('a\x1b\rb').index).toBe(-1);
    expect(findSubmit('\x1b[200~a\rb\x1b[201~\r').index).toBe(15);
  });
  it('keeps paste state across chunks', () => {
    const first = findSubmit('\x1b[200~line one\r');
    expect(first).toEqual({ index: -1, inPaste: true });
    expect(findSubmit('line two\r\x1b[201~', true).index).toBe(-1);
  });
});

describe('isIgnoredPath', () => {
  it('skips build and VCS folders', () => {
    expect(isIgnoredPath('node_modules/x/index.js')).toBe(true);
    expect(isIgnoredPath('.git/index')).toBe(true);
    expect(isIgnoredPath('src/app.ts')).toBe(false);
  });
});

describe('EditGuard', () => {
  it('lets the first prompt through and holds a second CLI until the first goes quiet', () => {
    const g = setup();
    g.start('s1', 'claude');
    g.start('s2', 'codex');
    g.guard.input('s1', 'add tests\r');
    expect(g.sent('s1')).toBe('add tests\r');
    g.guard.input('s2', 'refactor\r');
    expect(g.sent('s2')).toBe('refactor');
    const queued = g.events.find((e) => e.type === 'edit.queued');
    expect(queued?.payload).toMatchObject({ id: 's2', kind: 'session', label: 'CODEX', waitingFor: ['CLAUDE'] });
    expect(g.guard.snapshot().sessions.s2).toMatchObject({ queued: true, waitingFor: ['CLAUDE'] });

    // Claude keeps printing: still its turn.
    g.advance(3000);
    g.output('s1');
    g.advance(3000);
    expect(g.sent('s2')).toBe('refactor');

    // Quiet for 5 s: Codex gets the Enter.
    g.advance(5000);
    expect(g.sent('s2')).toBe('refactor\r');
    expect(g.events.find((e) => e.type === 'edit.released')?.payload).toMatchObject({ id: 's2', reason: 'turn' });
    expect(g.guard.snapshot().projects.nebula.active.map((a) => a.label)).toEqual(['CODEX']);
  });

  it('appends typing while held and Ctrl+C cancels the hold', () => {
    const g = setup();
    g.start('s1', 'claude');
    g.start('s2', 'codex');
    g.guard.input('s1', 'go\r');
    g.guard.input('s2', 'one\r');
    g.guard.input('s2', 'more');
    expect(g.sent('s2')).toBe('one');
    g.guard.input('s2', '\x03');
    expect(g.sent('s2')).toBe('one\x03');
    expect(g.guard.snapshot().sessions.s2.queued).toBe(false);
    expect(g.events.some((e) => e.type === 'edit.cancelled')).toBe(true);
    g.advance(6000);
    expect(g.sent('s2')).toBe('one\x03');
  });

  it('Send now delivers a held prompt immediately', () => {
    const g = setup();
    g.start('s1', 'claude');
    g.start('s2', 'codex');
    g.guard.input('s1', 'go\r');
    g.guard.input('s2', 'now\r');
    expect(g.guard.release('s2')).toBe(true);
    expect(g.sent('s2')).toBe('now\r');
    expect(g.guard.snapshot().projects.nebula.active).toHaveLength(2);
  });

  it('never holds sessions of different projects or the shell', () => {
    const g = setup();
    g.start('s1', 'claude', 'nebula');
    g.start('s2', 'codex', 'other');
    g.start('sh', 'shell', 'nebula');
    g.guard.input('s1', 'a\r');
    g.guard.input('s2', 'b\r');
    g.guard.input('sh', 'dir\r');
    expect(g.sent('s2')).toBe('b\r');
    expect(g.sent('sh')).toBe('dir\r');
  });

  it('serves the queue in order and releases a held prompt when its session exits', () => {
    const g = setup();
    g.start('s1', 'claude');
    g.start('s2', 'codex');
    g.start('s3', 'vibe');
    g.guard.input('s1', 'a\r');
    g.advance(100);
    g.guard.input('s2', 'b\r');
    g.advance(100);
    g.guard.input('s3', 'c\r');
    g.bus.emit('terminal.exit', { sessionId: 's1', exitCode: 0 });
    expect(g.sent('s2')).toBe('b\r');
    expect(g.sent('s3')).toBe('c');
    g.advance(6000);
    expect(g.sent('s3')).toBe('c\r');
  });

  it('a prompt typed while the project is idle but someone queues still waits its turn', () => {
    const g = setup();
    g.start('s1', 'claude');
    g.start('s2', 'codex');
    g.guard.input('s1', 'a\r');
    g.guard.input('s2', 'b\r');
    // s1 finishes its turn and s2 starts; s1 cannot jump in front.
    g.advance(6000);
    g.guard.input('s1', 'again\r');
    expect(g.sent('s1')).toBe('a\ragain');
  });

  it('headless tasks wait for busy sessions and block new prompts while they run', async () => {
    const g = setup();
    g.start('s1', 'claude');
    g.start('s2', 'codex');
    g.guard.input('s1', 'a\r');
    let granted: (() => void) | undefined;
    const p = g.guard.acquireTask('nebula', 'QA').then((r) => (granted = r));
    await Promise.resolve();
    expect(granted).toBeUndefined();
    g.advance(6000);
    await p;
    expect(granted).toBeTypeOf('function');
    g.guard.input('s2', 'b\r');
    g.advance(60_000);
    expect(g.sent('s2')).toBe('b');
    granted!();
    expect(g.sent('s2')).toBe('b\r');
  });

  it('an aborted task leaves the queue', async () => {
    const g = setup();
    g.start('s1', 'claude');
    g.guard.input('s1', 'a\r');
    const ac = new AbortController();
    const p = g.guard.acquireTask('nebula', 'Orchestra', ac.signal);
    ac.abort();
    await expect(p).rejects.toThrow(/aborted/);
    expect(g.guard.snapshot().projects.nebula.queue).toHaveLength(0);
  });

  it('warn mode never holds input and switching to it releases the queue', () => {
    const g = setup();
    g.start('s1', 'claude');
    g.start('s2', 'codex');
    g.guard.input('s1', 'a\r');
    g.guard.input('s2', 'b\r');
    g.guard.setMode('warn');
    expect(g.sent('s2')).toBe('b\r');
    expect(g.events.find((e) => e.type === 'edit.released')?.payload.reason).toBe('mode');
    g.start('s3', 'vibe');
    g.guard.input('s3', 'c\r');
    expect(g.sent('s3')).toBe('c\r');
  });

  it('reports a file changed while two writers are busy, once per window', () => {
    const g = setup('warn');
    g.start('s1', 'claude');
    g.start('s2', 'codex');
    const onChange = g.changes.get('/p/nebula')!;
    g.guard.input('s1', 'a\r');
    onChange('src/a.ts');
    expect(g.events.some((e) => e.type === 'edit.conflict')).toBe(false);
    g.guard.input('s2', 'b\r');
    onChange('src/a.ts');
    onChange('src/a.ts');
    onChange('node_modules/x.js');
    const conflicts = g.events.filter((e) => e.type === 'edit.conflict');
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].payload).toMatchObject({ path: 'src/a.ts', writers: ['CLAUDE', 'CODEX'] });
    expect(g.guard.snapshot().sessions.s1.turnFiles).toEqual(['src/a.ts']);
  });

  it('off mode passes everything through and stops watching', () => {
    const g = setup();
    g.start('s1', 'claude');
    g.start('s2', 'codex');
    expect(g.changes.has('/p/nebula')).toBe(true);
    g.guard.setMode('off');
    expect(g.changes.has('/p/nebula')).toBe(false);
    g.guard.input('s1', 'a\r');
    g.guard.input('s2', 'b\r');
    expect(g.sent('s2')).toBe('b\r');
  });
});
