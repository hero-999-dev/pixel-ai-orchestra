import type { Limits } from '../types/domain.ts';

export const DEFAULT_LIMITS: Limits = {
  maxAgentCalls: 12,
  maxRetries: 2,
  maxCouncilRounds: 4,
  maxRuntimeMs: 30 * 60 * 1000,
  maxReasoningAgents: 2,
  maxCursorUsage: 6,
};

export class LimitExceeded extends Error {
  constructor(public readonly limit: keyof Limits, message: string) {
    super(message);
    this.name = 'LimitExceeded';
  }
}

/** Per-workflow budget guard. Deterministic; checked before every agent call. */
export class BudgetGuard {
  private agentCalls = 0;
  private cursorCalls = 0;
  private reasoningAgents = new Set<string>();
  private readonly startedAt: number;
  private killed = false;

  constructor(private readonly limits: Limits, private readonly now: () => number = () => Date.now()) {
    this.startedAt = now();
  }

  kill() {
    this.killed = true;
  }

  get calls() {
    return this.agentCalls;
  }

  checkBeforeCall(opts: { agentId: string; poolId: string; isReasoning?: boolean }) {
    if (this.killed) throw new LimitExceeded('maxAgentCalls', 'stopped by user');
    if (this.agentCalls >= this.limits.maxAgentCalls) {
      throw new LimitExceeded('maxAgentCalls', `max agent calls (${this.limits.maxAgentCalls}) reached`);
    }
    if (this.now() - this.startedAt > this.limits.maxRuntimeMs) {
      throw new LimitExceeded('maxRuntimeMs', 'max runtime exceeded');
    }
    if (opts.poolId === 'cursor' && this.limits.maxCursorUsage !== undefined && this.cursorCalls >= this.limits.maxCursorUsage) {
      throw new LimitExceeded('maxCursorUsage', `max cursor pool usage (${this.limits.maxCursorUsage}) reached`);
    }
    if (opts.isReasoning && !this.reasoningAgents.has(opts.agentId) && this.reasoningAgents.size >= this.limits.maxReasoningAgents) {
      throw new LimitExceeded('maxReasoningAgents', `max distinct reasoning agents (${this.limits.maxReasoningAgents}) reached`);
    }
  }

  recordCall(opts: { agentId: string; poolId: string; isReasoning?: boolean }) {
    this.agentCalls += 1;
    if (opts.poolId === 'cursor') this.cursorCalls += 1;
    if (opts.isReasoning) this.reasoningAgents.add(opts.agentId);
  }
}
