import type { ReserveJustification, RoutingOverride } from '../routing/router.ts';
import type { ContextBundle, Escalation, FailureClass, Project, Task, TestRunResult } from '../types/domain.ts';
import { classifyFailure } from './classifyFailure.ts';
import type { OrchestrationDeps } from './deps.ts';
import { executeAttempt } from './executor.ts';
import { BudgetGuard, LimitExceeded } from './limits.ts';

export interface QaOptions {
  projectId: string;
  parentTaskId?: string;
  title?: string;
  /** Files changed by the implementation stage (helps when git has no diff). */
  hintFiles?: string[];
  /** Extra instructions for the tester. */
  instructions?: string;
  override?: RoutingOverride;
  /** User said "do not escalate". */
  noEscalate?: boolean;
  guard?: BudgetGuard;
  signal?: AbortSignal;
  thread?: string;
  mode?: Task['mode'];
  /** Called with the root task id as soon as it exists (lets the caller abort just this run). */
  onRoot?: (taskId: string) => void;
}

export interface QaReport {
  taskId: string;
  status: 'passed' | 'failed' | 'cancelled' | 'blocked';
  attempts: { agentId: string; outcome: string; summary?: string; testSummary?: string; /** The agent's full reply (its own test report). */ answer?: string }[];
  escalation?: Escalation & { summary?: string };
  finalTest?: TestRunResult;
  changedTestFiles: string[];
  lines: string[];
}

/**
 * Mistral-first QA with bounded retries and classified escalation.
 *   tester x maxAttempts -> real test runner each time
 *   -> classify -> Composer (code/test/infra) or Claude/Codex (reasoning)
 * Grok is never a QA target: it is not in the candidate list and the router
 * refuses reserve agents for test kinds anyway.
 */
export async function runQaWorkflow(deps: OrchestrationDeps, opts: QaOptions): Promise<QaReport> {
  const project = deps.projects.get(opts.projectId);
  const policy = deps.qaPolicy;
  const guard = opts.guard ?? new BudgetGuard(deps.limits, () => deps.clock.now());
  const task = deps.tasks.create({
    title: opts.title ?? `QA: ${project.name}`,
    projectId: project.id,
    kind: 'generate_tests',
    mode: opts.mode ?? 'orchestra',
    parentTaskId: opts.parentTaskId,
    thread: opts.thread,
    files: opts.hintFiles ?? [],
  });
  opts.onRoot?.(task.id);
  const report: QaReport = { taskId: task.id, status: 'failed', attempts: [], changedTestFiles: [], lines: [] };
  const testScope = ['tests/**', 'test/**', '__tests__/**', 'spec/**', '**/*.test.*', '**/*.spec.*', '**/test_*.py', '**/*_test.*'];

  // ---- route to the primary tester (unless the user forced someone else)
  const decision = deps.router.route({
    taskId: task.id,
    kind: 'generate_tests',
    candidates: opts.override?.forceAgentId ? undefined : [policy.primary],
    override: opts.override,
    justification: opts.override?.forceAgentId ? ['user_requested'] : undefined,
  });
  deps.tasks.recordRouting(task.id, decision);
  if (!decision.selectedAgentId) {
    deps.tasks.fail(task.id, `no eligible QA agent: ${decision.summary.join(' | ')}`);
    report.lines.push(...decision.summary);
    return report;
  }
  const tester = decision.selectedAgentId;
  deps.tasks.assign(task.id, tester);
  const maxAttempts = Math.max(1, Math.min(policy.maxAttempts, deps.limits.maxRetries + 1, deps.registry.agent(tester).maxAttempts ?? Infinity));

  let failingOutput: string | undefined;
  let lastTest: TestRunResult | undefined;
  let hardFailure = false;

  try {
    for (let i = 1; i <= maxAttempts; i++) {
      if (opts.signal?.aborted) return cancelled(deps, task, report);
      const ctx = await deps.context.buildQaContext(project, {
        failingOutput,
        hintFiles: opts.hintFiles,
        instructions: opts.instructions,
        previousSummary: report.attempts.at(-1)?.summary,
      });
      const description = buildQaPrompt(task, ctx, i, maxAttempts);
      const outcome = await executeAttempt(deps, { task, agentId: tester, project, ctx, description, writeScope: testScope, guard, signal: opts.signal });
      const attemptRec = { agentId: tester, outcome: outcome.result.status, summary: outcome.result.summary, testSummary: '', answer: outcome.result.answer };
      report.attempts.push(attemptRec);
      report.changedTestFiles.push(...outcome.appliedFiles, ...outcome.result.changedFiles);

      if (outcome.result.status === 'failed' && isHardFailure(outcome.result.failure?.reason)) {
        hardFailure = true;
        failingOutput = outcome.result.failure?.message ?? outcome.result.summary;
        break;
      }
      lastTest = await runTests(deps, task, project, opts.signal);
      attemptRec.testSummary = lastTest.summary;
      if (lastTest.passed) {
        deps.tasks.complete(task.id, `QA passed after ${i} attempt(s) by ${tester}`);
        report.status = 'passed';
        report.finalTest = lastTest;
        report.lines = formatReport(report, tester);
        return finalize(report);
      }
      failingOutput = truncate(lastTest.stdout + '\n' + lastTest.stderr, 6000);
      if (i < maxAttempts) deps.tasks.transition(task.id, 'running', `attempt ${i} failed; retrying ${tester}`);
    }

    // ---- escalation
    deps.tasks.transition(task.id, 'failed', hardFailure ? `${tester} hard failure` : `${tester} failed ${maxAttempts} attempts`);
    if (opts.noEscalate) {
      report.lines = formatReport(report, tester);
      return finalize(report);
    }
    const classification = hardFailure
      ? { failureClass: 'code_or_test' as FailureClass, reason: `${tester} unavailable (${failingOutput?.slice(0, 80)})`, signals: [] as string[] }
      : classifyFailure(failingOutput ?? '', task.attempts);
    deps.tasks.note(task.id, `failure classified as ${classification.failureClass}: ${classification.reason}`);

    const isReasoning = classification.failureClass === 'reasoning';
    const candidates = isReasoning
      ? [policy.escalation.reasoningFailure, policy.escalation.testOrCodeFallback].filter(Boolean) as string[]
      : [policy.escalation.testOrCodeFailure, policy.escalation.testOrCodeFallback].filter(Boolean) as string[];
    const justification: ReserveJustification[] | undefined = undefined; // never auto-justify Grok from QA
    const escDecision = deps.router.route({
      taskId: task.id,
      kind: isReasoning ? 'reasoning' : 'fix_tests',
      candidates,
      failedAgentIds: [tester],
      justification,
      override: opts.override?.excludeAgentIds ? { excludeAgentIds: opts.override.excludeAgentIds } : undefined,
      complexity: isReasoning ? 'hard' : 'moderate',
    });
    deps.tasks.recordRouting(task.id, escDecision);
    if (!escDecision.selectedAgentId) {
      deps.tasks.note(task.id, `no escalation target available: ${escDecision.summary.join(' | ')}`);
      report.lines = formatReport(report, tester);
      return finalize(report);
    }
    const target = escDecision.selectedAgentId;
    const escalation: Escalation = {
      ts: deps.clock.now(),
      fromAgentId: tester,
      toAgentId: target,
      failureClass: classification.failureClass,
      reason: classification.reason,
    };
    deps.tasks.escalate(task.id, escalation);
    report.escalation = { ...escalation };

    const escCtx = await deps.context.buildQaContext(project, {
      failingOutput,
      hintFiles: opts.hintFiles,
      instructions: opts.instructions,
      previousSummary: report.attempts.map((a) => `${a.agentId}: ${a.summary}`).join('\n'),
    });
    const escDescription = buildEscalationPrompt(task, escCtx, report, classification.failureClass);
    const srcScope = isReasoning || classification.failureClass !== 'infrastructure' ? [...testScope, ...(opts.hintFiles ?? []), 'src/**'] : testScope;
    const escOutcome = await executeAttempt(deps, { task, agentId: target, project, ctx: escCtx, description: escDescription, writeScope: srcScope, guard, signal: opts.signal });
    report.escalation.summary = escOutcome.result.summary;
    report.attempts.push({ agentId: target, outcome: escOutcome.result.status, summary: escOutcome.result.summary, testSummary: '', answer: escOutcome.result.answer });
    report.changedTestFiles.push(...escOutcome.appliedFiles, ...escOutcome.result.changedFiles);

    lastTest = await runTests(deps, task, project, opts.signal);
    report.attempts.at(-1)!.testSummary = lastTest.summary;
    report.finalTest = lastTest;
    if (lastTest.passed) {
      deps.tasks.complete(task.id, `QA passed after escalation to ${target}`);
      report.status = 'passed';
    } else {
      deps.tasks.fail(task.id, `QA failed after escalation to ${target}; human review required`);
      report.status = 'failed';
    }
    report.lines = formatReport(report, tester);
    return finalize(report);
  } catch (err) {
    if (err instanceof LimitExceeded) {
      deps.tasks.note(task.id, `stopped: ${err.message}`);
      if (task.status !== 'failed' && task.status !== 'completed') deps.tasks.fail(task.id, err.message);
      report.status = 'blocked';
      report.lines = [...formatReport(report, tester), `Stopped: ${err.message}`];
      return finalize(report);
    }
    throw err;
  }
}

function isHardFailure(reason?: string) {
  return reason === 'quota_failure' || reason === 'authentication_failure' || reason === 'process_crash' || reason === 'timeout';
}

function cancelled(deps: OrchestrationDeps, task: Task, report: QaReport): QaReport {
  deps.tasks.cancel(task.id);
  report.status = 'cancelled';
  return report;
}

function finalize(report: QaReport): QaReport {
  report.changedTestFiles = [...new Set(report.changedTestFiles)];
  return report;
}

async function runTests(deps: OrchestrationDeps, task: Task, project: Project, signal?: AbortSignal): Promise<TestRunResult> {
  deps.tasks.transition(task.id, 'testing');
  deps.tasks.setTestStatus(task.id, 'pending');
  const command = project.commands.test ?? '(no test command configured)';
  deps.bus.emit('test.started', { taskId: task.id, projectId: project.id, command });
  const result = await deps.testRunner.run(project, { taskId: task.id, signal });
  deps.tasks.endAttempt(task.id, { outcome: result.passed ? 'success' : 'failure', testResult: result });
  deps.tasks.setTestStatus(task.id, result.passed ? 'passed' : 'failed');
  deps.bus.emit(result.passed ? 'test.completed' : 'test.failed', { taskId: task.id, projectId: project.id, result });
  return result;
}

function buildQaPrompt(task: Task, ctx: ContextBundle, attempt: number, max: number): string {
  const parts = [
    `You are the QA worker for this project. Attempt ${attempt}/${max}.`,
    'Goal: create or repair tests for the changed code so the real test command passes. Cover edge cases. Do not modify production source unless a test reveals an obvious bug you can fix in one line; prefer fixing tests.',
    'Never claim tests passed; the orchestrator runs the real test command.',
  ];
  if (ctx.instructions) parts.push(`Instructions: ${ctx.instructions}`);
  if (ctx.failingOutput) parts.push(`Previous attempt failed. Test output:\n${ctx.failingOutput}`);
  return parts.join('\n\n');
}

function buildEscalationPrompt(task: Task, ctx: ContextBundle, report: QaReport, cls: FailureClass): string {
  return [
    `ESCALATION PACKAGE (${cls}). The QA worker failed ${report.attempts.length} attempt(s).`,
    `Previous attempts:\n${report.attempts.map((a) => `- ${a.agentId}: ${a.summary} | tests: ${a.testSummary}`).join('\n')}`,
    cls === 'reasoning'
      ? 'This looks like a design/reasoning problem. Diagnose root cause, fix code and/or tests minimally, explain the decision.'
      : 'This looks like a code/test interaction or infrastructure problem (fixtures, mocks, async lifecycle). Repair it so the real test command passes.',
    ctx.failingOutput ? `Latest failing output:\n${ctx.failingOutput}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function truncate(s: string, n: number) {
  return s.length > n ? s.slice(0, n) + `\n...[truncated ${s.length - n} chars]` : s;
}

export function formatReport(report: QaReport, tester: string): string[] {
  const lines = ['QA RESULT', ''];
  const byTester = report.attempts.filter((a) => a.agentId === tester);
  lines.push(`${tester}:`);
  for (const a of byTester) lines.push(`- attempt ${a.outcome}: ${a.summary ?? ''}${a.testSummary ? ` -> ${a.testSummary}` : ''}`);
  if (report.escalation) {
    lines.push('', `${report.escalation.toAgentId} escalation (${report.escalation.failureClass}):`);
    lines.push(`- ${report.escalation.reason}`);
    if (report.escalation.summary) lines.push(`- ${report.escalation.summary}`);
  }
  lines.push('', 'Final verification:');
  lines.push(report.finalTest ? `${report.finalTest.summary}` : 'not run');
  if (report.changedTestFiles.length) {
    lines.push('', 'Changed test files:');
    for (const f of [...new Set(report.changedTestFiles)]) lines.push(`- ${f}`);
  }
  return lines;
}
