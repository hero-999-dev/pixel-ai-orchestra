import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaultWorkspaceConfig, SimulatedAdapter, type Project } from '@orchestra/core';
import { App } from './app.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const sampleRepo = path.resolve(here, '../../../examples/sample-repo');
const sampleProject = (id: string): Project => ({ id, name: id, path: sampleRepo, commands: { test: 'npm test' } });

const SLOW_MS = 400;
const waitFor = async (predicate: () => boolean, ms = 8000) => {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await new Promise((r) => setTimeout(r, 10));
  }
  return false;
};

describe('App.stopTask', () => {
  let app: App;
  let home: string;

  beforeAll(() => {
    home = mkdtempSync(path.join(tmpdir(), 'orchestra-stop-'));
    app = new App({
      config: defaultWorkspaceConfig({ id: 'stop-test', name: 'stop test', projects: [sampleProject('p1'), sampleProject('p2')] }),
      dbFile: path.join(home, 'orchestra.sqlite'),
      simulate: true,
      watchIntervalMs: 0,
    });
    // slow simulated adapters so the stop lands mid-flight
    app.registry.registerAdapter(new SimulatedAdapter('mistral', ['tests', 'qa', 'logs', 'edge_cases'], [], 'api', SLOW_MS));
    app.registry.registerAdapter(new SimulatedAdapter('claude', ['architecture', 'reasoning', 'review', 'planning', 'debugging', 'implementation'], [], 'cli', SLOW_MS));
    app.registry.registerAdapter(new SimulatedAdapter('codex', ['implementation', 'debugging', 'refactor', 'review', 'reasoning'], [], 'cli', SLOW_MS));
    void app.refreshHealth();
  });

  afterAll(() => {
    app.close();
    rmSync(home, { recursive: true, force: true });
  });

  it('stopping one task aborts only its own run; a concurrent run on another project keeps going', async () => {
    const first = app.solo({ projectId: 'p1', request: 'first task', force: 'tester' });
    const second = app.solo({ projectId: 'p2', request: 'second task', force: 'tester' });

    const ready = await waitFor(() => {
      const t1 = app.tasks.list({ projectId: 'p1' })[0];
      const t2 = app.tasks.list({ projectId: 'p2' })[0];
      return t1?.status === 'running' && t2?.status === 'running';
    });
    expect(ready).toBe(true);
    const t1 = app.tasks.list({ projectId: 'p1' })[0]!;
    const t2 = app.tasks.list({ projectId: 'p2' })[0]!;

    app.stopTask(t1.id);
    const [r1, r2] = await Promise.allSettled([first, second]);

    // the stopped task ends up cancelled, the unrelated run completes
    expect(app.tasks.get(t1.id).status).toBe('cancelled');
    expect(r2.status).toBe('fulfilled');
    expect((r2 as PromiseFulfilledResult<any>).value.status).toBe('completed');
    expect(app.tasks.get(t2.id).status).toBe('completed');
    expect(r1.status).toBe('fulfilled');

    // a late failure from the aborted workflow must not resurrect the cancelled task
    app.tasks.fail(t1.id, 'late failure from aborted workflow');
    expect(app.tasks.get(t1.id).status).toBe('cancelled');
    expect(app.tasks.get(t1.id).notes.at(-1)).toMatch(/ignored \(task cancelled\)/);
  });

  it('stopping a council mid-round leaves no orphaned summary task behind', async () => {
    const running = app.council({ projectId: 'p1', topic: 'is the stop button honest?', participants: ['architect', 'coder'] });

    // wait until round 1 is in flight, then stop the council root task
    const inFlight = await waitFor(() => app.tasks.list({ projectId: 'p1' }).some((t) => t.title.startsWith('Council r1') && t.status === 'running'));
    expect(inFlight).toBe(true);
    const roundTask = app.tasks.list({ projectId: 'p1' }).find((t) => t.title.startsWith('Council r1') && t.status === 'running')!;
    const root = app.tasks.get(roundTask.parentTaskId!);

    app.stopTask(root.id);
    const [settled] = await Promise.allSettled([running]);
    expect(settled.status).toBe('fulfilled');
    const council = (settled as PromiseFulfilledResult<any>).value;
    expect(council.status).toBe('stopped');
    expect(council.summary).toBeDefined();

    // no council task is left running or queued
    const councilTasks = app.tasks.list({ projectId: 'p1' }).filter((t) => t.mode === 'council');
    expect(councilTasks.length).toBeGreaterThan(1);
    for (const t of councilTasks) expect(['completed', 'failed', 'cancelled']).toContain(t.status);
    expect(app.tasks.get(root.id).status).toBe('cancelled');
  });
});
