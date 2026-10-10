import { describe, expect, it } from 'vitest';
import { createHarness } from '../testing/harness.ts';

describe('TaskRouter', () => {
  it('routes test generation to Mistral and explains why', () => {
    const h = createHarness();
    const d = h.deps.router.route({ taskId: 't', kind: 'generate_tests' });
    expect(d.selectedAgentId).toBe('tester');
    expect(d.summary[0]).toBe('Selected: tester');
    const grok = d.candidates.find((c) => c.agentId === 'reasoning_backup')!;
    expect(grok.eligible).toBe(false);
    expect(grok.rejectedBecause).toMatch(/protected reasoning reserve/);
  });

  it('routes hard reasoning to Claude; Grok ineligible without justification', () => {
    const h = createHarness();
    const d = h.deps.router.route({ taskId: 't', kind: 'reasoning', complexity: 'hard' });
    expect(d.selectedAgentId).toBe('architect');
    expect(d.candidates.find((c) => c.agentId === 'reasoning_backup')!.eligible).toBe(false);
  });

  it('uses Grok when Claude and Codex are unavailable and the task is reasoning-hard', () => {
    const h = createHarness();
    h.deps.registry.setAvailable('architect', false);
    h.deps.quota.setState('openai', 'exhausted');
    const d = h.deps.router.route({ taskId: 't', kind: 'reasoning', complexity: 'hard', justification: ['primary_unavailable', 'primary_quota_constrained'] });
    expect(d.selectedAgentId).toBe('reasoning_backup');
    expect(d.summary.some((s) => /justified by: primary_unavailable/.test(s))).toBe(true);
  });

  it('never gives Grok routine test work even with a justification', () => {
    const h = createHarness();
    const d = h.deps.router.route({ taskId: 't', kind: 'fix_tests', candidates: ['reasoning_backup'], justification: ['reasoning_hard'] });
    expect(d.selectedAgentId).toBeUndefined();
    expect(d.candidates[0].rejectedBecause).toMatch(/never used for fix_tests/);
  });

  it('user can force Grok explicitly', () => {
    const h = createHarness();
    const d = h.deps.router.route({ taskId: 't', kind: 'question', override: { forceAgentId: 'reasoning_backup' }, justification: ['user_requested'] });
    expect(d.selectedAgentId).toBe('reasoning_backup');
    expect(d.override).toBe('reasoning_backup');
  });

  it('a forced agent is still blocked by an exhausted pool (safety over preference)', () => {
    const h = createHarness();
    h.deps.quota.setState('cursor', 'exhausted');
    const d = h.deps.router.route({ taskId: 't', kind: 'question', override: { forceAgentId: 'reasoning_backup' } });
    expect(d.selectedAgentId).not.toBe('reasoning_backup');
    expect(d.candidates.find((c) => c.agentId === 'reasoning_backup')!.rejectedBecause).toMatch(/exhausted/);
  });

  it('Composer loses automatic eligibility when the cursor pool enters the reserve region', () => {
    const h = createHarness();
    // budget 100, reserve 0.4 -> after 61 units remaining is 0.39
    h.deps.quota.recordUsage('advanced_worker', 61);
    expect(h.deps.quota.status('cursor').state).toBe('reserved');
    expect(h.deps.quota.status('cursor').reserveProtected).toBe(true);
    const d = h.deps.router.route({ taskId: 't', kind: 'fix_tests', candidates: ['advanced_worker', 'coder'] });
    expect(d.selectedAgentId).toBe('coder');
    // Grok still eligible in the reserve region when justified
    const g = h.deps.router.route({ taskId: 't', kind: 'reasoning', justification: ['primary_unavailable'], candidates: ['reasoning_backup'] });
    expect(g.selectedAgentId).toBe('reasoning_backup');
  });

  it('Composer usage debits the pool Grok depends on', () => {
    const h = createHarness();
    h.deps.quota.recordUsage('advanced_worker', 30);
    expect(h.deps.quota.status('cursor').usedUnits).toBe(30);
    expect(h.deps.quota.statusForAgent('reasoning_backup')!.remainingFraction).toBeCloseTo(0.7);
  });
});
