import type { ReserveJustification } from '../routing/router.ts';
import type { CouncilLimits, CouncilMessage, CouncilSummary, CouncilThread } from '../types/domain.ts';
import type { OrchestrationDeps } from './deps.ts';
import { executeAttempt } from './executor.ts';
import { BudgetGuard, LimitExceeded } from './limits.ts';

export interface CouncilOptions {
  projectId: string;
  topic: string;
  participants: string[];
  limits?: Partial<CouncilLimits>;
  /** Who writes the final summary; defaults to the first participant. */
  summarizer?: string;
  files?: string[];
  signal?: AbortSignal;
  guard?: BudgetGuard;
  /** Called after each round; return false to stop (user interrupt). */
  onRound?: (round: number, messages: CouncilMessage[]) => boolean | Promise<boolean>;
  /** Called with the root task id as soon as it exists. */
  onRoot?: (taskId: string) => void;
}

const CONSENSUS_MARKER = /\[(CONSENSUS|AGREE)\]/i;

/**
 * Council mode: bounded multi-agent discussion. Every participant is routed as
 * a normal task (so reserve/quota rules still apply; a reserve participant is
 * justified as 'second_opinion'). Terminates on consensus, round/message/call
 * limits, timeout, or user stop. Ends with a structured summary.
 */
export async function runCouncil(deps: OrchestrationDeps, opts: CouncilOptions): Promise<CouncilThread> {
  const project = deps.projects.get(opts.projectId);
  const limits: CouncilLimits = {
    maxRounds: Math.min(opts.limits?.maxRounds ?? deps.limits.maxCouncilRounds, deps.limits.maxCouncilRounds),
    maxMessages: opts.limits?.maxMessages ?? 24,
    maxAgentCalls: opts.limits?.maxAgentCalls ?? deps.limits.maxAgentCalls,
    timeoutMs: opts.limits?.timeoutMs ?? 20 * 60 * 1000,
    requireConsensus: opts.limits?.requireConsensus ?? false,
  };
  const guard = opts.guard ?? new BudgetGuard({ ...deps.limits, maxAgentCalls: limits.maxAgentCalls!, maxReasoningAgents: 99 }, () => deps.clock.now());
  const council: CouncilThread = {
    id: deps.ids(),
    topic: opts.topic,
    projectId: project.id,
    participants: opts.participants,
    limits,
    rounds: [],
    status: 'running',
    startedAt: deps.clock.now(),
  };
  const root = deps.tasks.create({ title: `Council: ${opts.topic.slice(0, 70)}`, projectId: project.id, kind: 'reasoning', mode: 'council', description: opts.topic, thread: `council:${council.id}` });
  opts.onRoot?.(root.id);
  deps.tasks.transition(root.id, 'running');
  deps.bus.emit('council.started', { councilId: council.id, topic: opts.topic, participants: opts.participants });

  const transcript: CouncilMessage[] = [];
  let stopReason: string | undefined;

  try {
    rounds: for (let round = 1; round <= limits.maxRounds; round++) {
      const roundMsgs: CouncilMessage[] = [];
      for (const agentId of opts.participants) {
        if (opts.signal?.aborted) {
          stopReason = 'stopped by user';
          break rounds;
        }
        if (deps.clock.now() - council.startedAt > limits.timeoutMs!) {
          stopReason = 'timeout';
          break rounds;
        }
        if (transcript.length + roundMsgs.length >= limits.maxMessages!) {
          stopReason = 'max messages reached';
          break rounds;
        }
        const def = deps.registry.agent(agentId);
        const justification: ReserveJustification[] | undefined = def.reserveAgent ? ['second_opinion', 'user_requested'] : undefined;
        const task = deps.tasks.create({ title: `Council r${round}: ${agentId}`, projectId: project.id, kind: 'question', mode: 'council', parentTaskId: root.id, thread: root.thread });
        const decision = deps.router.route({ taskId: task.id, kind: 'question', candidates: [agentId], justification });
        deps.tasks.recordRouting(task.id, decision);
        if (!decision.selectedAgentId) {
          deps.tasks.fail(task.id, decision.summary.join(' | '));
          continue;
        }
        deps.tasks.assign(task.id, agentId);
        const ctx = await deps.context.buildTaskContext(project, { files: opts.files, instructions: 'Council discussion; do not edit files.' });
        const description = buildCouncilPrompt(opts.topic, agentId, round, limits.maxRounds, [...transcript, ...roundMsgs]);
        const outcome = await executeAttempt(deps, { task, agentId, project, ctx, description, writeScope: [], guard, signal: opts.signal });
        const content = outcome.result.answer ?? outcome.result.summary;
        const msg: CouncilMessage = { round, agentId, content, ts: deps.clock.now() };
        roundMsgs.push(msg);
        deps.bus.emit('agent.message', { from: agentId, to: 'council', project: project.id, thread: root.thread, taskId: task.id, message: content });
        if (outcome.result.status === 'completed') deps.tasks.complete(task.id, content);
        else deps.tasks.fail(task.id, content);
      }
      council.rounds.push(roundMsgs);
      transcript.push(...roundMsgs);
      deps.bus.emit('council.round', { councilId: council.id, round, messages: roundMsgs.map((m) => ({ agentId: m.agentId, content: m.content })) });

      if (opts.onRound && !(await opts.onRound(round, roundMsgs))) {
        stopReason = 'stopped by user';
        break;
      }
      if (roundMsgs.length > 0 && roundMsgs.every((m) => CONSENSUS_MARKER.test(m.content))) {
        stopReason = `consensus reached in round ${round}`;
        break;
      }
      if (roundMsgs.length === 0) {
        stopReason = 'no participant could respond';
        break;
      }
    }
  } catch (err) {
    stopReason = err instanceof LimitExceeded ? err.message : (err as Error).message;
  }

  council.stopReason = stopReason ?? `max rounds (${limits.maxRounds}) reached`;
  council.status = stopReason === 'timeout' ? 'timeout' : stopReason === 'stopped by user' ? 'stopped' : 'completed';

  // Summary by the summarizer (best effort; falls back to a mechanical digest)
  try {
    if (opts.signal?.aborted) {
      // stopped by the user: create no further tasks and call no agents; digest only
      council.summary = mechanicalSummary(transcript);
    } else {
      const summarizer = opts.summarizer ?? opts.participants[0];
      const task = deps.tasks.create({ title: `Council summary: ${opts.topic.slice(0, 50)}`, projectId: project.id, kind: 'review', mode: 'council', parentTaskId: root.id, thread: root.thread });
      const decision = deps.router.route({ taskId: task.id, kind: 'review', candidates: [summarizer], justification: deps.registry.agent(summarizer).reserveAgent ? ['user_requested'] : undefined });
      deps.tasks.recordRouting(task.id, decision);
      if (decision.selectedAgentId && transcript.length) {
        deps.tasks.assign(task.id, summarizer);
        const ctx = await deps.context.buildTaskContext(project, { instructions: 'Summarize the council. Do not edit files.' });
        const outcome = await executeAttempt(deps, { task, agentId: summarizer, project, ctx, description: buildSummaryPrompt(opts.topic, transcript), writeScope: [], guard, signal: opts.signal });
        council.summary = parseSummary(outcome.result.answer ?? outcome.result.summary) ?? mechanicalSummary(transcript);
        deps.tasks.complete(task.id, council.summary.decision);
      } else {
        council.summary = mechanicalSummary(transcript);
        deps.tasks.fail(task.id, 'summarizer unavailable; mechanical summary used');
      }
    }
  } catch {
    council.summary = mechanicalSummary(transcript);
  }

  council.endedAt = deps.clock.now();
  deps.bus.emit('council.completed', { councilId: council.id, status: council.status, summary: council.summary, stopReason: council.stopReason });
  deps.tasks.complete(root.id, `${council.stopReason}; decision: ${council.summary?.decision ?? 'n/a'}`);
  return council;
}

function buildCouncilPrompt(topic: string, agentId: string, round: number, maxRounds: number, transcript: CouncilMessage[]): string {
  return [
    `COUNCIL round ${round}/${maxRounds}. You are "${agentId}".`,
    `Topic: ${topic}`,
    transcript.length ? `Discussion so far:\n${transcript.map((m) => `[r${m.round}] ${m.agentId}: ${m.content}`).join('\n')}` : 'You speak first.',
    'Give your position in under 150 words: recommendation, key risk, what you disagree with. If you fully agree with the emerging decision, start with [CONSENSUS].',
  ].join('\n\n');
}

function buildSummaryPrompt(topic: string, transcript: CouncilMessage[]): string {
  return [
    `Summarize this council on: ${topic}`,
    transcript.map((m) => `[r${m.round}] ${m.agentId}: ${m.content}`).join('\n'),
    'Respond with JSON only: {"decision":"","reasoning":"","disagreements":[],"risks":[],"implementationRecommendation":"","testingImplications":""}',
  ].join('\n\n');
}

export function parseSummary(text: string): CouncilSummary | undefined {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return undefined;
  try {
    const j = JSON.parse(m[0]);
    return {
      decision: String(j.decision ?? ''),
      reasoning: String(j.reasoning ?? ''),
      disagreements: Array.isArray(j.disagreements) ? j.disagreements.map(String) : [],
      risks: Array.isArray(j.risks) ? j.risks.map(String) : [],
      implementationRecommendation: String(j.implementationRecommendation ?? ''),
      testingImplications: String(j.testingImplications ?? ''),
    };
  } catch {
    return undefined;
  }
}

function mechanicalSummary(transcript: CouncilMessage[]): CouncilSummary {
  const last = transcript.at(-1)?.content ?? 'no discussion';
  return {
    decision: last.slice(0, 300),
    reasoning: `${transcript.length} messages across ${new Set(transcript.map((m) => m.round)).size} rounds`,
    disagreements: [],
    risks: [],
    implementationRecommendation: '',
    testingImplications: '',
  };
}
