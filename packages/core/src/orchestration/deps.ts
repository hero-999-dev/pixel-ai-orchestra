import type { AgentRegistry } from '../agents/registry.ts';
import type { EventBus } from '../events/bus.ts';
import type { PermissionEngine } from '../permissions/engine.ts';
import type { QuotaManager } from '../quota/quotaManager.ts';
import type { TaskRouter } from '../routing/router.ts';
import type { TaskService } from '../tasks/taskService.ts';
import type { ContextBundle, Limits, Project, ProposedEdit, QaPolicy, TestRunResult } from '../types/domain.ts';
import type { Clock } from '../util/clock.ts';

export interface TestRunner {
  run(project: Project, opts?: { taskId?: string; signal?: AbortSignal }): Promise<TestRunResult>;
}

export interface QaContextOptions {
  failingOutput?: string;
  previousSummary?: string;
  instructions?: string;
  /** Files the previous stage reported changing (used when git has no diff, e.g. untracked work). */
  hintFiles?: string[];
}

export interface ContextProvider {
  buildQaContext(project: Project, opts: QaContextOptions): Promise<ContextBundle>;
  buildTaskContext(project: Project, opts: { files?: string[]; instructions?: string; history?: string[] }): Promise<ContextBundle>;
  changedFiles(project: Project): Promise<string[]>;
}

export interface EditApplier {
  /** Apply edits whose paths pass `allowed`; returns applied + rejected paths. */
  apply(project: Project, edits: ProposedEdit[], allowed: (edit: ProposedEdit) => Promise<boolean>): Promise<{ applied: string[]; rejected: string[] }>;
}

export interface ProjectProvider {
  get(projectId: string): Project;
  list(): Project[];
}

export interface PermissionPrompter {
  /** Ask the human. Resolves true when approved. Default implementation denies. */
  ask(req: { requestId: string; taskId?: string; agentId: string; action: string; detail: string }): Promise<boolean>;
}

export interface OrchestrationDeps {
  bus: EventBus;
  tasks: TaskService;
  registry: AgentRegistry;
  quota: QuotaManager;
  permissions: PermissionEngine;
  router: TaskRouter;
  testRunner: TestRunner;
  context: ContextProvider;
  edits: EditApplier;
  projects: ProjectProvider;
  prompter?: PermissionPrompter;
  qaPolicy: QaPolicy;
  limits: Limits;
  clock: Clock;
  ids: () => string;
  /** Workspace setting: CLIs run with their own permission prompts switched off. */
  bypassPermissions?: () => boolean;
}
