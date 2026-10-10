import type { EventBus } from '../events/bus.ts';
import type { QuotaPoolDefinition, QuotaPoolStatus, QuotaState, UsageRecord } from '../types/domain.ts';
import type { Clock } from '../util/clock.ts';
import { systemClock } from '../util/clock.ts';

export interface UsageStore {
  append(record: UsageRecord): void;
  loadUsage(): UsageRecord[];
}

const STATE_ORDER: QuotaState[] = ['unknown', 'healthy', 'moderate', 'low', 'reserved', 'exhausted'];

export function stateFromFraction(remaining: number, reserve = 0): QuotaState {
  if (remaining <= 0) return 'exhausted';
  if (reserve > 0 && remaining <= reserve) return 'reserved';
  if (remaining <= 0.2 || (reserve > 0 && remaining <= reserve + 0.1)) return 'low';
  if (remaining <= 0.5) return 'moderate';
  return 'healthy';
}

/** Pressure 0..1 used by the router. Unknown is treated as moderate: never fake precision. */
export function pressureForState(state: QuotaState): number {
  switch (state) {
    case 'healthy':
      return 0;
    case 'unknown':
    case 'moderate':
      return 0.35;
    case 'low':
      return 0.65;
    case 'reserved':
      return 0.85;
    case 'exhausted':
      return 1;
  }
}

/**
 * Tracks quota pools. Composer and Grok share the `cursor` pool, so usage by
 * one debits the other. Supports provider-reported fractions, locally-estimated
 * usage against a user budget, and purely qualitative states.
 */
export class QuotaManager {
  private pools = new Map<string, QuotaPoolStatus>();
  private defs = new Map<string, QuotaPoolDefinition>();
  private agentPool = new Map<string, string>();

  constructor(
    definitions: Record<string, QuotaPoolDefinition>,
    private readonly bus: EventBus,
    private readonly store?: UsageStore,
    private readonly clock: Clock = systemClock,
  ) {
    for (const def of Object.values(definitions)) {
      this.defs.set(def.id, def);
      for (const a of def.agents) this.agentPool.set(a, def.id);
      this.pools.set(def.id, {
        id: def.id,
        state: def.initialState ?? 'unknown',
        remainingFraction: def.budgetUnits ? 1 : undefined,
        source: def.budgetUnits ? 'estimated' : 'unknown',
        usedUnits: 0,
        budgetUnits: def.budgetUnits,
        reasoningReserve: def.reasoningReserve,
        reserveProtected: false,
        updatedAt: clock.now(),
      });
    }
    for (const rec of store?.loadUsage() ?? []) this.applyUsage(rec, false);
    for (const id of this.pools.keys()) this.recompute(id, false);
  }

  poolOf(agentId: string): string | undefined {
    return this.agentPool.get(agentId);
  }

  registerAgent(agentId: string, poolId: string) {
    this.agentPool.set(agentId, poolId);
  }

  status(poolId: string): QuotaPoolStatus {
    const p = this.pools.get(poolId);
    if (!p) throw new Error(`Unknown quota pool ${poolId}`);
    return p;
  }

  statusForAgent(agentId: string): QuotaPoolStatus | undefined {
    const pool = this.agentPool.get(agentId);
    return pool ? this.pools.get(pool) : undefined;
  }

  all(): QuotaPoolStatus[] {
    return [...this.pools.values()];
  }

  /** Record usage by an agent; debits the shared pool. */
  recordUsage(agentId: string, units: number, taskId?: string, kind: UsageRecord['kind'] = 'estimate') {
    const poolId = this.agentPool.get(agentId);
    if (!poolId) return;
    const rec: UsageRecord = { ts: this.clock.now(), agentId, poolId, taskId, units, kind };
    this.store?.append(rec);
    this.applyUsage(rec, true);
  }

  /** Provider reported an exact remaining fraction. */
  reportProviderFraction(poolId: string, remaining: number) {
    const p = this.status(poolId);
    p.remainingFraction = Math.max(0, Math.min(1, remaining));
    p.source = 'provider';
    this.recompute(poolId, true);
  }

  /** User or an adapter (e.g. after quota_failure) sets a qualitative state. */
  setState(poolId: string, state: QuotaState, source: QuotaPoolStatus['source'] = 'user') {
    const p = this.status(poolId);
    p.state = state;
    p.source = source;
    if (state === 'exhausted') p.remainingFraction = 0;
    if (source === 'user' && state !== 'exhausted') p.remainingFraction = undefined;
    p.reserveProtected = this.isReserveProtected(p);
    p.updatedAt = this.clock.now();
    this.emitState(p);
  }

  /** Would a call by this agent be blocked by the reserve rule? */
  isBlockedByReserve(agentId: string, isReserveAgent: boolean): boolean {
    const p = this.statusForAgent(agentId);
    if (!p) return false;
    if (p.state === 'exhausted') return true;
    if (!isReserveAgent && p.reserveProtected) return true;
    return false;
  }

  private applyUsage(rec: UsageRecord, emit: boolean) {
    const p = this.pools.get(rec.poolId);
    if (!p) return;
    p.usedUnits += rec.units;
    if (p.budgetUnits && p.source !== 'provider') {
      p.remainingFraction = Math.max(0, 1 - p.usedUnits / p.budgetUnits);
      p.source = 'estimated';
    }
    this.recompute(rec.poolId, emit);
  }

  private recompute(poolId: string, emit: boolean) {
    const p = this.status(poolId);
    const prev = p.state;
    if (p.remainingFraction !== undefined && p.source !== 'user') {
      p.state = stateFromFraction(p.remainingFraction, p.reasoningReserve ?? 0);
    }
    p.reserveProtected = this.isReserveProtected(p);
    p.updatedAt = this.clock.now();
    if (emit && prev !== p.state) this.emitState(p);
    else if (emit) this.bus.emit('quota.updated', { pool: { ...p } });
  }

  private isReserveProtected(p: QuotaPoolStatus): boolean {
    if (!p.reasoningReserve) return false;
    return STATE_ORDER.indexOf(p.state) >= STATE_ORDER.indexOf('reserved');
  }

  private emitState(p: QuotaPoolStatus) {
    this.bus.emit('quota.updated', { pool: { ...p } });
    if (p.state === 'low') this.bus.emit('quota.low', { poolId: p.id });
    if (p.state === 'reserved') this.bus.emit('quota.reserved', { poolId: p.id });
    if (p.state === 'exhausted') this.bus.emit('quota.exhausted', { poolId: p.id });
  }
}
