import type { RoutingOverride } from '../routing/router.ts';
import type { Task, WorkflowDefinition, WorkflowStage } from '../types/domain.ts';
import type { OrchestrationDeps } from './deps.ts';
import { executeAttempt } from './executor.ts';
import { BudgetGuard, LimitExceeded } from './limits.ts';
import { runQaWorkflow, type QaReport } from './qa.ts';

export interface OrchestraOptions {
  projectId: string;
  request: string;
  workflow: WorkflowDefinition;
  override?: RoutingOverride;
  skipQa?: boolean;
  noEscalate?: boolean;
  signal?: AbortSignal;
  guard?: BudgetGuard;
  /** Called with the root task id right after it is created. */
  onRoot?: (taskId: string) => void;
}

export interface StageResult {
  stage: string;
  taskId: string;
  agentId?: string;
  status: 'completed' | 'failed' | 'skipped' | 'blocked';
  summary: string;
  changedFiles: string[];
  qa?: QaReport;
}

export interface OrchestraResult {
  rootTaskId: string;
  status: 'completed' | 'failed' | 'blocked' | 'cancelled';
  stages: StageResult[];
}

/**
 * Orchestra mode: a lead agent's workflow is executed stage by stage. The lead
 * never talks to CLIs directly; every stage is a normalized task routed through
 * the router. QA stages delegate to the Mistral-first QA workflow.
 */
export async function runOrchestra(deps: OrchestrationDeps, opts: OrchestraOptions): Promise<OrchestraResult> {
  const project = deps.projects.get(opts.projectId);
  const guard = opts.guard ?? new BudgetGuard(deps.limits, () => deps.clock.now());
  const root = deps.tasks.create({
    title: opts.request.slice(0, 80),
    projectId: project.id,
    kind: 'implement_feature',
    mode: 'orchestra',
    description: opts.request,
    thread: `orchestra:${opts.workflow.id}`,
    assignedAgentId: opts.workflow.lead,
  });
  deps.tasks.transition(root.id, 'running');
  opts.onRoot?.(root.id);
  const result: OrchestraResult = { rootTaskId: root.id, status: 'completed', stages: [] };
  const history: string[] = [];
  let changedSoFar: string[] = [];

  try {
    for (const stage of opts.workflow.stages ?? []) {
      if (opts.signal?.aborted) {
        result.status = 'cancelled';
        deps.tasks.cancel(root.id);
        return result;
      }
      if (stage.kind === 'generate_tests' || stage.kind === 'qa') {
        if (opts.skipQa) {
          result.stages.push({ stage: stage.name, taskId: '', status: 'skipped', summary: 'QA skipped by user', changedFiles: [] });
          continue;
        }
        const qa = await runQaWorkflow(deps, {
          projectId: project.id,
          parentTaskId: root.id,
          title: `${stage.name}: ${root.title}`,
          hintFiles: changedSoFar,
          instructions: opts.request,
          noEscalate: opts.noEscalate,
          // A forced CLI owns the non-QA stages only. QA stays on the policy tester (Mistral-first).
          guard,
          signal: opts.signal,
          thread: root.thread,
        });
        const summary = qa.lines.join('\n');
        history.push(`[${stage.name}] ${qa.status}: ${qa.attempts.map((a) => `${a.agentId}:${a.outcome}`).join(', ')}`);
        result.stages.push({ stage: stage.name, taskId: qa.taskId, agentId: deps.qaPolicy.primary, status: qa.status === 'passed' ? 'completed' : qa.status === 'blocked' ? 'blocked' : 'failed', summary, changedFiles: qa.changedTestFiles, qa });
        changedSoFar = [...new Set([...changedSoFar, ...qa.changedTestFiles])];
        if (qa.status !== 'passed') {
          result.status = qa.status === 'blocked' ? 'blocked' : 'failed';
          deps.tasks.fail(root.id, `stage ${stage.name} failed`);
          return result;
        }
        continue;
      }

      const stageRes = await runStage(deps, root, stage, project, opts, history, changedSoFar, guard);
      result.stages.push(stageRes);
      history.push(`[${stage.name} by ${stageRes.agentId}] ${stageRes.summary}`);
      changedSoFar = [...new Set([...changedSoFar, ...stageRes.changedFiles])];
      if (stageRes.status !== 'completed') {
        result.status = stageRes.status === 'blocked' ? 'blocked' : 'failed';
        deps.tasks.fail(root.id, `stage ${stage.name} ${stageRes.status}`);
        return result;
      }
    }
    deps.tasks.complete(root.id, `Orchestra workflow "${opts.workflow.id}" completed: ${result.stages.map((s) => `${s.stage}=${s.status}`).join(', ')}`);
    return result;
  } catch (err) {
    if (err instanceof LimitExceeded) {
      deps.tasks.fail(root.id, `stopped: ${err.message}`);
      result.status = 'blocked';
      return result;
    }
    deps.tasks.fail(root.id, (err as Error).message);
    result.status = 'failed';
    return result;
  }
}

async function runStage(
  deps: OrchestrationDeps,
  root: Task,
  stage: WorkflowStage,
  project: ReturnType<OrchestrationDeps['projects']['get']>,
  opts: OrchestraOptions,
  history: string[],
  changedSoFar: string[],
  guard: BudgetGuard,
): Promise<StageResult> {
  const task = deps.tasks.create({
    title: `${stage.name}: ${root.title}`,
    projectId: project.id,
    kind: stage.kind,
    mode: 'orchestra',
    parentTaskId: root.id,
    thread: root.thread,
    description: opts.request,
    files: changedSoFar,
  });
  const forced = opts.override?.forceAgentId;
  const decision = deps.router.route({
    taskId: task.id,
    kind: stage.kind,
    candidates: forced ? undefined : stage.agent === 'auto' ? undefined : [stage.agent],
    override: opts.override,
    justification: forced ? ['user_requested'] : undefined,
    complexity: stage.kind === 'plan' || stage.kind === 'review' ? 'hard' : 'moderate',
  });
  deps.tasks.recordRouting(task.id, decision);
  if (!decision.selectedAgentId) {
    deps.tasks.fail(task.id, `no eligible agent: ${decision.summary.join(' | ')}`);
    return { stage: stage.name, taskId: task.id, status: 'blocked', summary: decision.summary.join('\n'), changedFiles: [] };
  }
  const agentId = decision.selectedAgentId;
  deps.tasks.assign(task.id, agentId);
  deps.bus.emit('agent.message', {
    from: root.assignedAgentId ?? 'orchestrator',
    to: agentId,
    project: project.id,
    thread: root.thread,
    taskId: task.id,
    message: `${stage.name}: ${opts.request}`,
  });
  const ctx = await deps.context.buildTaskContext(project, { files: changedSoFar, history, instructions: stageInstructions(stage) });
  const description = [`Stage "${stage.name}" of an orchestrated workflow.`, `User request: ${opts.request}`, stageInstructions(stage), history.length ? `Previous stages:\n${history.join('\n')}` : ''].filter(Boolean).join('\n\n');
  const writeScope = stage.kind === 'plan' || stage.kind === 'review' || stage.kind === 'question' ? [] : ['**'];
  const outcome = await executeAttempt(deps, { task, agentId, project, ctx, description, writeScope, guard, signal: opts.signal });
  if (outcome.result.status === 'completed') {
    deps.tasks.complete(task.id, outcome.result.summary);
    return { stage: stage.name, taskId: task.id, agentId, status: 'completed', summary: outcome.result.answer ?? outcome.result.summary, changedFiles: outcome.result.changedFiles };
  }
  deps.tasks.fail(task.id, outcome.result.summary);
  return { stage: stage.name, taskId: task.id, agentId, status: 'failed', summary: outcome.result.summary, changedFiles: outcome.result.changedFiles };
}

function stageInstructions(stage: WorkflowStage): string {
  switch (stage.kind) {
    case 'plan':
      return 'Produce a concise implementation plan: files to touch, interfaces, risks. Do not edit files.';
    case 'review':
      return 'Review the changes for correctness, architecture fit and risks. Report findings; do not edit files unless a one-line fix is obvious.';
    case 'implement_feature':
    case 'fix_bug':
    case 'refactor':
      return 'Implement the change in the repository. Keep the diff focused. Report the files you changed.';
    default:
      return '';
  }
}
