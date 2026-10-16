import type { Project, Task, TaskKind } from '../types/domain.ts';
import type { OrchestrationDeps } from './deps.ts';
import { executeAttempt } from './executor.ts';
import { BudgetGuard, LimitExceeded } from './limits.ts';
import { runQaWorkflow, type QaReport } from './qa.ts';

export interface RelayOptions {
  projectId: string;
  request: string;
  /** Builds the change, briefs the tester, presents the final report. Default: architect (Claude). */
  builder?: string;
  /** Tests from the builder's brief. Default: QA policy primary (Mistral). */
  tester?: string;
  /** Watches every step read-only and gives a final assessment. Default: coder (Codex). Empty string = no observer. */
  observer?: string;
  workflowId?: string;
  signal?: AbortSignal;
  guard?: BudgetGuard;
  /** Called with the root task id right after it is created. */
  onRoot?: (taskId: string) => void;
}

export type RelayStepName = 'build' | 'brief' | 'test' | 'assessment' | 'report';

export interface RelayStep {
  step: RelayStepName | 'observe';
  agentId?: string;
  taskId: string;
  status: 'completed' | 'failed' | 'blocked' | 'skipped';
  text: string;
  changedFiles: string[];
  /** For observe steps: the step that was watched. */
  observes?: RelayStepName;
}

export interface RelayResult {
  rootTaskId: string;
  status: 'completed' | 'failed' | 'blocked' | 'cancelled';
  steps: RelayStep[];
  brief?: string;
  testReport?: string;
  qa?: QaReport;
  observations: string[];
  finalReport?: string;
}

/**
 * Build → test → report relay:
 *   1. builder implements the request
 *   2. builder writes a hand-over brief (project + test task) for the tester
 *   3. tester runs the QA workflow with that brief; the real test command decides
 *   4. observer gives a final assessment of the whole run
 *   5. builder presents the final report (tester's report + observer notes)
 * The observer watches each of steps 1-3 in the background, read-only, so the
 * relay never waits for it until the final assessment.
 */
export async function runRelay(deps: OrchestrationDeps, opts: RelayOptions): Promise<RelayResult> {
  const project = deps.projects.get(opts.projectId);
  const guard = opts.guard ?? new BudgetGuard(deps.limits, () => deps.clock.now());
  const builder = opts.builder ?? 'architect';
  const tester = opts.tester ?? deps.qaPolicy.primary;
  const observer = opts.observer ?? 'coder';
  const name = (id: string) => (deps.registry.has(id) ? deps.registry.agent(id).displayName ?? id : id);
  const root = deps.tasks.create({
    // agents read the title as "# Task:", so a shortened one must look shortened, not cut off
    title: opts.request.length > 80 ? `${opts.request.slice(0, 77).replace(/\s+\S*$/, '')}…` : opts.request,
    projectId: project.id,
    kind: 'implement_feature',
    mode: 'orchestra',
    description: opts.request,
    thread: `relay:${opts.workflowId ?? 'build_test_report'}`,
    assignedAgentId: builder,
  });
  deps.tasks.transition(root.id, 'running');
  opts.onRoot?.(root.id);
  const result: RelayResult = { rootTaskId: root.id, status: 'completed', steps: [], observations: [] };
  const history: string[] = [];
  let changed: string[] = [];
  let watching: Promise<void> = Promise.resolve();
  const step = (s: Omit<StepSpec, 'files' | 'history'>) => runStep(deps, root, project, guard, opts.signal, { ...s, files: changed, history: [...history] });

  const observe = (of: RelayStepName, text: string) => {
    if (!observer) return;
    const files = [...changed];
    const seen = [...history];
    watching = watching.then(async () => {
      if (opts.signal?.aborted) return;
      try {
        const s = await runStep(deps, root, project, guard, opts.signal, {
          name: `observe ${of}`,
          agentId: observer,
          kind: 'review',
          from: 'orchestrator',
          message: `watch the ${of} step`,
          description: observePrompt(of, text, opts.request, name(builder), name(tester)),
          files,
          history: seen,
        });
        result.steps.push({ ...s, step: 'observe', observes: of });
        if (s.status === 'completed') result.observations.push(`[${of}] ${s.text}`);
      } catch (err) {
        // A spent budget stops the observer only; the relay itself checks the guard on its next call.
        deps.tasks.note(root.id, `observer stopped: ${(err as Error).message}`);
      }
    });
  };

  const finish = async (status: RelayResult['status'], why: string) => {
    await watching;
    result.status = status;
    if (status === 'cancelled') deps.tasks.cancel(root.id);
    else if (status === 'completed') deps.tasks.complete(root.id, why);
    else deps.tasks.fail(root.id, why);
    return result;
  };

  try {
    // ---- 1. build
    if (opts.signal?.aborted) return finish('cancelled', 'cancelled');
    const build = await step({ name: 'build', agentId: builder, kind: 'implement_feature', writeScope: ['**'], message: opts.request, description: buildPrompt(opts.request, name(tester)) });
    result.steps.push(build);
    history.push(`[build by ${build.agentId ?? builder}] ${firstLines(build.text, 6)}`);
    changed = [...new Set([...changed, ...build.changedFiles])];
    if (build.status !== 'completed') return finish(build.status === 'blocked' ? 'blocked' : 'failed', `build ${build.status}: ${firstLines(build.text, 3)}`);
    observe('build', build.text);

    // ---- 2. brief for the tester
    if (opts.signal?.aborted) return finish('cancelled', 'cancelled');
    const brief = await step({ name: 'brief', agentId: builder, kind: 'plan', writeScope: [], message: `brief ${name(tester)}`, description: briefPrompt(opts.request, build, project, name(tester)) });
    result.steps.push(brief);
    result.brief = brief.status === 'completed' && brief.text.trim() ? brief.text : fallbackBrief(opts.request, build, project);
    if (brief.status !== 'completed') deps.tasks.note(root.id, `brief failed (${firstLines(brief.text, 2)}); ${name(tester)} gets the request and build summary instead`);
    history.push(`[brief by ${builder}] handed to ${tester}`);
    deps.bus.emit('agent.message', { from: builder, to: tester, project: project.id, thread: root.thread, taskId: root.id, message: result.brief });
    observe('brief', result.brief);

    // ---- 3. test
    if (opts.signal?.aborted) return finish('cancelled', 'cancelled');
    const qa = await runQaWorkflow(deps, {
      projectId: project.id,
      parentTaskId: root.id,
      title: `test: ${root.title}`,
      hintFiles: changed,
      instructions: `Hand-over brief from ${name(builder)}:\n${result.brief}\n\nWhen done, write your test report: what you tested, the commands you ran and their results, failures with their cause, and anything you could not test.`,
      // The user asked for this tester; failures go back to the builder's report, not to another agent.
      noEscalate: true,
      override: tester !== deps.qaPolicy.primary ? { forceAgentId: tester } : undefined,
      guard,
      signal: opts.signal,
      thread: root.thread,
    });
    result.qa = qa;
    if (qa.status === 'cancelled') return finish('cancelled', 'cancelled');
    const reply = qa.attempts.filter((a) => a.answer?.trim()).at(-1)?.answer ?? qa.attempts.at(-1)?.summary ?? '';
    result.testReport = [reply.trim(), '', ...qa.lines].join('\n').trim();
    result.steps.push({ step: 'test', agentId: tester, taskId: qa.taskId, status: qa.status === 'passed' ? 'completed' : qa.status === 'blocked' ? 'blocked' : 'failed', text: result.testReport, changedFiles: qa.changedTestFiles });
    changed = [...new Set([...changed, ...qa.changedTestFiles])];
    history.push(`[test by ${tester}] ${qa.status}: ${qa.finalTest?.summary ?? 'no test run'}`);
    deps.bus.emit('agent.message', { from: tester, to: builder, project: project.id, thread: root.thread, taskId: root.id, message: result.testReport });
    observe('test', result.testReport);

    // ---- 4. observer's final assessment (waits for the background observations)
    await watching;
    if (opts.signal?.aborted) return finish('cancelled', 'cancelled');
    if (observer) {
      const assessment = await step({ name: 'assessment', agentId: observer, kind: 'review', writeScope: [], message: 'final assessment of the run', description: assessmentPrompt(opts.request, history, result.observations, name(builder), name(tester)) });
      result.steps.push(assessment);
      if (assessment.status === 'completed') result.observations.push(`[final] ${assessment.text}`);
    }

    // ---- 5. final report by the builder
    if (opts.signal?.aborted) return finish('cancelled', 'cancelled');
    const report = await step({ name: 'report', agentId: builder, kind: 'review', writeScope: [], message: 'final report', description: reportPrompt(opts.request, build, result.brief, result.testReport, qa, result.observations, name(tester), observer ? name(observer) : '') });
    result.steps.push(report);
    result.finalReport = report.status === 'completed' ? report.text : [`Final report step ${report.status}: ${report.text}`, '', result.testReport].join('\n');
    deps.bus.emit('agent.message', { from: builder, to: 'user', project: project.id, thread: root.thread, taskId: root.id, message: result.finalReport });

    const ok = qa.status === 'passed' && report.status === 'completed';
    return finish(ok ? 'completed' : qa.status === 'blocked' ? 'blocked' : 'failed', result.finalReport);
  } catch (err) {
    if (err instanceof LimitExceeded) return finish('blocked', `stopped: ${err.message}`);
    return finish('failed', (err as Error).message);
  }
}

interface StepSpec {
  name: string;
  agentId: string;
  kind: TaskKind;
  description: string;
  writeScope?: string[];
  files: string[];
  history: string[];
  from?: string;
  message?: string;
}

async function runStep(deps: OrchestrationDeps, root: Task, project: Project, guard: BudgetGuard, signal: AbortSignal | undefined, s: StepSpec): Promise<RelayStep> {
  const stepName = s.name as RelayStep['step'];
  const task = deps.tasks.create({
    title: `${s.name}: ${root.title}`,
    projectId: project.id,
    kind: s.kind,
    mode: 'orchestra',
    parentTaskId: root.id,
    thread: root.thread,
    description: s.description,
    files: s.files,
  });
  const decision = deps.router.route({ taskId: task.id, kind: s.kind, candidates: [s.agentId], complexity: s.kind === 'implement_feature' ? 'moderate' : 'hard' });
  deps.tasks.recordRouting(task.id, decision);
  if (!decision.selectedAgentId) {
    deps.tasks.fail(task.id, `no eligible agent: ${decision.summary.join(' | ')}`);
    return { step: stepName, agentId: s.agentId, taskId: task.id, status: 'blocked', text: decision.summary.join('\n'), changedFiles: [] };
  }
  const agentId = decision.selectedAgentId;
  deps.tasks.assign(task.id, agentId);
  deps.bus.emit('agent.message', { from: s.from ?? root.assignedAgentId ?? 'orchestrator', to: agentId, project: project.id, thread: root.thread, taskId: task.id, message: `${s.name}: ${s.message ?? root.title}` });
  const ctx = await deps.context.buildTaskContext(project, { files: s.files, history: s.history });
  let outcome: Awaited<ReturnType<typeof executeAttempt>>;
  try {
    outcome = await executeAttempt(deps, { task, agentId, project, ctx, description: s.description, writeScope: s.writeScope ?? [], guard, signal });
  } catch (err) {
    deps.tasks.fail(task.id, (err as Error).message);
    throw err;
  }
  const text = outcome.result.answer?.trim() || outcome.result.summary;
  if (outcome.result.status === 'completed') deps.tasks.complete(task.id, outcome.result.summary);
  else deps.tasks.fail(task.id, outcome.result.summary);
  return { step: stepName, agentId, taskId: task.id, status: outcome.result.status === 'completed' ? 'completed' : 'failed', text, changedFiles: outcome.result.changedFiles };
}

// ---- prompts --------------------------------------------------------------------------

function buildPrompt(request: string, tester: string): string {
  return [
    'Step 1 of a build → test → report relay. You are the builder. The task title is a short label; the full request follows.',
    `User request: ${request}`,
    `Implement the change in the repository. Keep the diff focused. Do not write a test report: ${tester} will test your work from a brief you write next.`,
    'Finish with the list of files you changed.',
  ].join('\n\n');
}

function briefPrompt(request: string, build: RelayStep, project: Project, tester: string): string {
  return [
    `Step 2. The build is done (result below); do not build, re-check or test it again. Your only job now is the hand-over brief: ${tester} has never seen this project and will test it from your brief alone. The task title is a short label; the full request follows.`,
    `User request: ${request}`,
    `Your build result:\n${truncate(build.text, 6000)}`,
    build.changedFiles.length ? `Files changed: ${build.changedFiles.join(', ')}` : '',
    `Test command configured for the project: ${project.commands.test ?? '(none)'}`,
    [
      'Write the hand-over brief, in this order:',
      '1. Project: what it is, the stack, how it is laid out, where the relevant code lives.',
      '2. What changed and why, file by file.',
      '3. How to run the tests (command, setup, anything slow or flaky).',
      '4. Test task: what to test, the edge cases, what counts as pass and fail.',
      '5. The report you expect back.',
    ].join('\n'),
    'Do not edit files. Output only the brief, starting with "1. Project".',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function fallbackBrief(request: string, build: RelayStep, project: Project): string {
  return [`User request: ${request}`, `Build result:\n${truncate(build.text, 4000)}`, build.changedFiles.length ? `Files changed: ${build.changedFiles.join(', ')}` : '', `Test command: ${project.commands.test ?? '(none)'}`].filter(Boolean).join('\n\n');
}

function observePrompt(of: RelayStepName, text: string, request: string, builder: string, tester: string): string {
  return [
    `You are the observer of a build → test → report relay (builder: ${builder}, tester: ${tester}). Watch only: do NOT edit files and do not run commands that change anything.`,
    `User request: ${request}`,
    `The "${of}" step just finished. Its output:\n${truncate(text, 6000)}`,
    'Check it against the request and the changes in the context. Write short observations: mistakes, risks, gaps, things the next agent should know or missed. If it all looks right, say so in one line.',
  ].join('\n\n');
}

function assessmentPrompt(request: string, history: string[], observations: string[], builder: string, tester: string): string {
  return [
    `You observed a build → test → report relay (builder: ${builder}, tester: ${tester}). Do NOT edit files.`,
    `User request: ${request}`,
    `Steps:\n${history.join('\n')}`,
    observations.length ? `Your observations so far:\n${truncate(observations.join('\n\n'), 8000)}` : '',
    'Give your final assessment of the whole run: verdict (ok / concerns / blocked), then the most important issues, in order.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function reportPrompt(request: string, build: RelayStep, brief: string, testReport: string, qa: QaReport, observations: string[], tester: string, observer: string): string {
  return [
    `Final step. You built the change and ${tester} tested it from your brief. Present the final report to the user. Do NOT edit files.`,
    `User request: ${request}`,
    `Your build result:\n${truncate(build.text, 4000)}`,
    `Your brief:\n${truncate(brief, 3000)}`,
    `${tester}'s test report (QA ${qa.status}):\n${truncate(testReport, 6000)}`,
    qa.finalTest ? `Real test command \`${qa.finalTest.command}\`: ${qa.finalTest.summary} (exit ${qa.finalTest.exitCode})` : 'The real test command did not run.',
    observations.length ? `${observer}'s observations:\n${truncate(observations.join('\n\n'), 6000)}` : '',
    'Report: what was built (files); test results (trust the real test command over any claim); what the tester found; which observer notes you agree or disagree with and why; open issues and next steps.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function truncate(s: string, n: number) {
  return s.length > n ? s.slice(0, n) + `\n...[truncated ${s.length - n} chars]` : s;
}

function firstLines(s: string, n: number) {
  return s.trim().split(/\r?\n/).filter(Boolean).slice(0, n).join(' ').slice(0, 400);
}
