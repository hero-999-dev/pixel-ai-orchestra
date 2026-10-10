import type { AgentRegistry } from '../agents/registry.ts';
import type { QuotaManager } from '../quota/quotaManager.ts';
import { pressureForState } from '../quota/quotaManager.ts';
import type { Capability, RoutingCandidate, RoutingDecision, TaskKind } from '../types/domain.ts';
import type { Clock } from '../util/clock.ts';
import { systemClock } from '../util/clock.ts';

export type ReserveJustification =
  | 'primary_unavailable'
  | 'primary_quota_constrained'
  | 'user_requested'
  | 'reasoning_hard'
  | 'second_opinion'
  | 'primary_disagreement';

export interface RoutingOverride {
  forceAgentId?: string;
  excludeAgentIds?: string[];
}

export interface AgentHistory {
  successes: number;
  failures: number;
}

export interface RoutingInput {
  taskId: string;
  kind: TaskKind;
  complexity?: 'routine' | 'moderate' | 'hard';
  /** Agents that already failed this task; they are excluded. */
  failedAgentIds?: string[];
  justification?: ReserveJustification[];
  override?: RoutingOverride;
  history?: Record<string, AgentHistory>;
  /** Restrict candidates to this set (e.g. workflow stage, QA policy). */
  candidates?: string[];
}

/** Role weights per task kind. 1 = ideal, 0 = unsuitable. */
const ROLE_WEIGHTS: Record<TaskKind, Partial<Record<Capability, number>>> = {
  plan: { architecture: 1, planning: 1, reasoning: 0.8, review: 0.4 },
  implement_feature: { implementation: 1, refactor: 0.5, code_fallback: 0.6, debugging: 0.4 },
  fix_bug: { debugging: 1, implementation: 0.8, reasoning: 0.4, code_fallback: 0.6 },
  refactor: { refactor: 1, implementation: 0.8, code_fallback: 0.5 },
  review: { review: 1, architecture: 0.8, reasoning: 0.6, second_opinion: 0.5 },
  generate_tests: { tests: 1, qa: 0.9, edge_cases: 0.8, advanced_tests: 0.7 },
  fix_tests: { advanced_tests: 1, tests: 0.9, qa: 0.8, code_fallback: 0.8, debugging: 0.5 },
  analyze_logs: { logs: 1, qa: 0.8, tests: 0.5 },
  qa: { qa: 1, tests: 0.9, edge_cases: 0.8, advanced_tests: 0.6 },
  reasoning: { reasoning: 1, architecture: 0.8, reasoning_fallback: 0.9, second_opinion: 0.6, debugging: 0.5 },
  question: { reasoning: 0.8, review: 0.6, second_opinion: 0.7, architecture: 0.5, implementation: 0.4 },
  lint: { shell: 1, tests: 0.3 },
  format: { shell: 1, tests: 0.3 },
  shell: { shell: 1 },
};

/** Task kinds a reserve agent (Grok) must never take automatically. */
const RESERVE_DENIED_KINDS: TaskKind[] = ['generate_tests', 'fix_tests', 'lint', 'format', 'analyze_logs', 'qa', 'shell'];

const W = {
  roleMatch: 4,
  capability: 2,
  history: 1,
  availability: 2,
  quotaPressure: 3,
  cost: 1,
  latency: 0.5,
  reserve: 6,
};

export class TaskRouter {
  constructor(
    private readonly registry: AgentRegistry,
    private readonly quota: QuotaManager,
    private readonly clock: Clock = systemClock,
  ) {}

  route(input: RoutingInput): RoutingDecision {
    const weights = ROLE_WEIGHTS[input.kind] ?? {};
    const justified = (input.justification?.length ?? 0) > 0;
    const userForced = input.justification?.includes('user_requested') || !!input.override?.forceAgentId;
    const candidates: RoutingCandidate[] = [];
    const agentIds = input.candidates ?? this.registry.listAgents().map((a) => a.id);

    for (const agentId of agentIds) {
      if (!this.registry.has(agentId)) continue;
      const def = this.registry.agent(agentId);
      const provider = this.registry.provider(def.provider);
      const poolId = def.quotaPool ?? provider.quotaPool;
      const pool = this.quota.status(poolId);
      const reasons: string[] = [];
      let rejected: string | undefined;

      const roleMatch = Math.max(0, ...def.roles.map((r) => weights[r] ?? 0));
      const capability = Math.max(0, ...provider.capabilities.map((c) => weights[c] ?? 0));
      const forced = input.override?.forceAgentId === agentId;

      // ---- hard filters (safety first; a forced override only bypasses preference filters)
      if (input.override?.excludeAgentIds?.includes(agentId)) rejected = 'excluded by user';
      else if (input.failedAgentIds?.includes(agentId)) rejected = 'already failed this task';
      else if (!this.registry.isAvailable(agentId)) rejected = 'agent unavailable';
      else if (pool.state === 'exhausted') rejected = `quota pool "${poolId}" exhausted`;
      else if (def.reserveAgent && !forced && !justified) rejected = 'protected reasoning reserve (no justification)';
      else if (def.reserveAgent && !forced && RESERVE_DENIED_KINDS.includes(input.kind) && !userForced) rejected = `reserve agent never used for ${input.kind}`;
      else if (!def.reserveAgent && pool.reserveProtected && !forced) rejected = `pool "${poolId}" is in reserve region; capacity protected for reserve agents`;
      else if (!forced && roleMatch === 0 && capability === 0) rejected = 'no matching role or capability';
      else if (!forced && def.automaticInvocation === 'manual') rejected = 'manual invocation only';

      if (rejected) {
        candidates.push({ agentId, score: -Infinity, eligible: false, reasons, rejectedBecause: rejected });
        continue;
      }

      // ---- scoring
      const hist = input.history?.[agentId];
      const historical = hist && hist.successes + hist.failures > 0 ? hist.successes / (hist.successes + hist.failures) : 0.5;
      const pressure = pressureForState(pool.state);
      const cost = provider.cost ?? 0.5;
      const latency = provider.latency ?? 0.5;
      const reservePenalty = def.reserveAgent ? (justified ? 0.3 : 1) : 0;
      const complexityBoost = input.complexity === 'hard' && def.roles.some((r) => r === 'reasoning' || r === 'architecture') ? 0.5 : 0;

      const score =
        roleMatch * W.roleMatch +
        capability * W.capability +
        historical * W.history +
        1 * W.availability -
        pressure * W.quotaPressure -
        cost * W.cost -
        latency * W.latency -
        reservePenalty * W.reserve +
        complexityBoost;

      reasons.push(`role match ${label(roleMatch)}`);
      reasons.push(`cost ${label(cost, true)}`);
      reasons.push(`quota pool "${poolId}" ${pool.state}${pool.reasoningReserve ? ` (reserve ${Math.round(pool.reasoningReserve * 100)}%)` : ''}`);
      if (hist) reasons.push(`history ${hist.successes}/${hist.successes + hist.failures} ok`);
      if (def.reserveAgent) reasons.push(`reserve agent, justified by: ${input.justification?.join(', ')}`);
      if (forced) reasons.push('forced by user');

      candidates.push({ agentId, score: round(score), eligible: true, reasons });
    }

    const eligible = candidates.filter((c) => c.eligible);
    let selected: RoutingCandidate | undefined;
    if (input.override?.forceAgentId) {
      selected = eligible.find((c) => c.agentId === input.override!.forceAgentId);
    }
    if (!selected) selected = eligible.sort((a, b) => b.score - a.score)[0];

    const summary: string[] = [];
    if (selected) {
      summary.push(`Selected: ${selected.agentId}`);
      for (const r of selected.reasons) summary.push(`+ ${r}`);
      for (const c of candidates.filter((c) => c !== selected)) {
        summary.push(c.eligible ? `- ${c.agentId}: score ${c.score} < ${selected.score}` : `- ${c.agentId}: ${c.rejectedBecause}`);
      }
    } else {
      summary.push('No eligible agent');
      for (const c of candidates) summary.push(`- ${c.agentId}: ${c.rejectedBecause}`);
    }

    return {
      ts: this.clock.now(),
      taskId: input.taskId,
      taskKind: input.kind,
      selectedAgentId: selected?.agentId,
      candidates: candidates.sort((a, b) => b.score - a.score),
      override: input.override?.forceAgentId,
      summary,
    };
  }
}

function label(v: number, invert = false): string {
  const x = invert ? 1 - v : v;
  if (x >= 0.9) return invert ? 'very low' : 'high';
  if (x >= 0.6) return invert ? 'low' : 'good';
  if (x >= 0.3) return 'medium';
  return invert ? 'high' : 'low';
}

function round(n: number) {
  return Math.round(n * 100) / 100;
}
