import type { ReserveJustification } from '../routing/router.ts';
import type { OrchestrationDeps } from './deps.ts';
import { executeAttempt } from './executor.ts';
import type { BudgetGuard } from './limits.ts';

export interface AskAgentOptions {
  fromAgentId: string;
  toAgentId: string;
  projectId: string;
  question: string;
  files?: string[];
  parentTaskId?: string;
  thread?: string;
  /** Required when the target is a reserve agent (e.g. 'second_opinion', 'user_requested'). */
  justification?: ReserveJustification[];
  guard?: BudgetGuard;
  signal?: AbortSignal;
  /** Called with the task id as soon as it exists. */
  onRoot?: (taskId: string) => void;
}

export interface AskAgentResult {
  taskId: string;
  answer?: string;
  status: 'completed' | 'failed' | 'refused';
  explanation: string[];
}

/** One agent asks another one focused question. Cheaper than a Council; no file edits. */
export async function askAgent(deps: OrchestrationDeps, opts: AskAgentOptions): Promise<AskAgentResult> {
  const project = deps.projects.get(opts.projectId);
  const task = deps.tasks.create({
    title: `Ask ${opts.toAgentId}: ${opts.question.slice(0, 60)}`,
    projectId: project.id,
    kind: 'question',
    mode: 'ask',
    parentTaskId: opts.parentTaskId,
    thread: opts.thread,
    files: opts.files,
    description: opts.question,
  });
  opts.onRoot?.(task.id);
  deps.bus.emit('agent.message', {
    from: opts.fromAgentId,
    to: opts.toAgentId,
    project: project.id,
    thread: opts.thread,
    taskId: task.id,
    message: opts.question,
  });
  const decision = deps.router.route({
    taskId: task.id,
    kind: 'question',
    candidates: [opts.toAgentId],
    justification: opts.justification,
  });
  deps.tasks.recordRouting(task.id, decision);
  if (!decision.selectedAgentId) {
    deps.tasks.fail(task.id, `refused: ${decision.summary.join(' | ')}`);
    return { taskId: task.id, status: 'refused', explanation: decision.summary };
  }
  deps.tasks.assign(task.id, opts.toAgentId);
  const ctx = await deps.context.buildTaskContext(project, { files: opts.files, instructions: 'Answer the question concisely. Do not edit files.' });
  const outcome = await executeAttempt(deps, {
    task,
    agentId: opts.toAgentId,
    project,
    ctx,
    description: `Question from ${opts.fromAgentId}:\n${opts.question}\n\nAnswer directly and concisely. Do not modify files.`,
    writeScope: [],
    guard: opts.guard,
    signal: opts.signal,
  });
  const answer = outcome.result.answer ?? outcome.result.summary;
  if (outcome.result.status === 'completed') {
    deps.tasks.complete(task.id, answer);
    deps.bus.emit('agent.message', { from: opts.toAgentId, to: opts.fromAgentId, project: project.id, thread: opts.thread, taskId: task.id, message: answer });
    return { taskId: task.id, answer, status: 'completed', explanation: decision.summary };
  }
  deps.tasks.fail(task.id, outcome.result.summary);
  return { taskId: task.id, status: 'failed', explanation: decision.summary };
}
