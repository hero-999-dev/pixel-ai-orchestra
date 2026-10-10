import { AgentRegistry } from '../agents/registry.ts';
import { defaultWorkspaceConfig } from '../config/defaults.ts';
import { EventBus } from '../events/bus.ts';
import type { OrchestrationDeps, TestRunner } from '../orchestration/deps.ts';
import { PermissionEngine } from '../permissions/engine.ts';
import { QuotaManager } from '../quota/quotaManager.ts';
import { TaskRouter } from '../routing/router.ts';
import { TaskService } from '../tasks/taskService.ts';
import type { ContextBundle, Project, ProposedEdit, TestRunResult, WorkspaceConfig } from '../types/domain.ts';
import type { OrchestraEvent } from '../types/events.ts';
import { FakeClock, sequentialIds } from '../util/clock.ts';
import { SimulatedAdapter } from './simulatedAdapter.ts';

export type ScriptedTest = boolean | Partial<TestRunResult>;

/** Test runner whose results are scripted; the last entry repeats. */
export class ScriptedTestRunner implements TestRunner {
  readonly runs: string[] = [];
  constructor(private script: ScriptedTest[] = [true]) {}
  setScript(script: ScriptedTest[]) {
    this.script = [...script];
  }
  async run(project: Project): Promise<TestRunResult> {
    this.runs.push(project.id);
    const step = this.script.length > 1 ? this.script.shift()! : this.script[0];
    const passed = typeof step === 'boolean' ? step : step.passed ?? false;
    const base: TestRunResult = {
      command: project.commands.test ?? 'npm test',
      exitCode: passed ? 0 : 1,
      passed,
      durationMs: 10,
      summary: passed ? '3 / 3 tests passed' : '2 / 3 tests passed, 1 failed',
      stdout: passed ? 'ok' : 'FAIL tests/x.test.ts\nAssertionError: expected 1 to equal 2',
      stderr: '',
    };
    return typeof step === 'boolean' ? base : { ...base, ...step };
  }
}

export class InMemoryFs {
  files = new Map<string, string>();
  async apply(_project: Project, edits: ProposedEdit[], allowed: (e: ProposedEdit) => Promise<boolean>) {
    const applied: string[] = [];
    const rejected: string[] = [];
    for (const e of edits) {
      if (await allowed(e)) {
        if (e.action === 'delete') this.files.delete(e.path);
        else this.files.set(e.path, e.content);
        applied.push(e.path);
      } else rejected.push(e.path);
    }
    return { applied, rejected };
  }
}

export interface Harness {
  deps: OrchestrationDeps;
  bus: EventBus;
  clock: FakeClock;
  adapters: Record<string, SimulatedAdapter>;
  testRunner: ScriptedTestRunner;
  fs: InMemoryFs;
  events: OrchestraEvent[];
  config: WorkspaceConfig;
  project: Project;
  eventsOf<T extends OrchestraEvent['type']>(type: T): OrchestraEvent<T>[];
}

/**
 * Builds a complete orchestration core with simulated providers. No real CLI
 * or paid model is ever touched. Used by unit tests and the offline demo.
 */
export function createHarness(overrides: Partial<WorkspaceConfig> = {}): Harness {
  const clock = new FakeClock();
  const ids = sequentialIds('t');
  const bus = new EventBus(clock, sequentialIds('e'));
  const events: OrchestraEvent[] = [];
  bus.on('*', (e) => events.push(e));

  const project: Project = { id: 'backend', name: 'backend', path: '/repos/backend', commands: { test: 'npm test' } };
  const config = defaultWorkspaceConfig({ projects: [project], ...overrides });
  const registry = new AgentRegistry(config.providers, config.agents);
  const adapters: Record<string, SimulatedAdapter> = {};
  for (const p of Object.values(config.providers)) {
    adapters[p.id] = new SimulatedAdapter(p.id, p.capabilities, [], p.type);
    registry.registerAdapter(adapters[p.id]);
  }
  const quota = new QuotaManager(config.quotaPools, bus, undefined, clock);
  const tasks = new TaskService(bus, undefined, clock, ids);
  const router = new TaskRouter(registry, quota, clock);
  const permissions = new PermissionEngine(config.permissions);
  const testRunner = new ScriptedTestRunner();
  const fs = new InMemoryFs();

  const deps: OrchestrationDeps = {
    bus,
    tasks,
    registry,
    quota,
    permissions,
    router,
    testRunner,
    edits: fs,
    projects: { get: (id) => (id === project.id ? project : config.projects.find((p) => p.id === id)!), list: () => config.projects },
    context: {
      async buildQaContext(p, opts): Promise<ContextBundle> {
        return { projectId: p.id, gitDiff: 'diff --git a/src/a.ts', changedFiles: (opts.hintFiles ?? ['src/a.ts']).map((path) => ({ path })), nearbyTests: [{ path: 'tests/a.test.ts' }], failingOutput: opts.failingOutput, instructions: opts.instructions, approxChars: 500 };
      },
      async buildTaskContext(p, opts): Promise<ContextBundle> {
        return { projectId: p.id, changedFiles: (opts.files ?? []).map((path) => ({ path })), nearbyTests: [], recentHistory: opts.history, instructions: opts.instructions, approxChars: 200 };
      },
      async changedFiles() {
        return ['src/a.ts'];
      },
    },
    qaPolicy: config.qaPolicy,
    limits: config.limits,
    clock,
    ids,
  };
  return {
    deps,
    bus,
    clock,
    adapters,
    testRunner,
    fs,
    events,
    config,
    project,
    eventsOf: (type) => events.filter((e) => e.type === type) as any,
  };
}

export const ok = (summary: string, changedFiles: string[] = []) => ({ status: 'completed' as const, summary, changedFiles });
export const fail = (summary: string, reason: 'incorrect_code' | 'quota_failure' | 'timeout' | 'authentication_failure' = 'incorrect_code') => ({
  status: 'failed' as const,
  summary,
  changedFiles: [],
  failure: { reason, message: summary },
});
