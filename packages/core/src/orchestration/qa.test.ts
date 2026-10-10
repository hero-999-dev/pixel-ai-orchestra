import { describe, expect, it } from 'vitest';
import { createHarness, fail, ok } from '../testing/harness.ts';
import { runQaWorkflow } from './qa.ts';

describe('QA workflow (Mistral-first, Composer escalation, Grok protected)', () => {
  it('passes on first Mistral attempt when the real runner passes', async () => {
    const h = createHarness();
    h.adapters.mistral.setScript([ok('generated 5 tests', ['tests/a.test.ts'])]);
    h.testRunner.setScript([true]);
    const report = await runQaWorkflow(h.deps, { projectId: 'backend', hintFiles: ['src/a.ts'] });
    expect(report.status).toBe('passed');
    expect(report.attempts).toHaveLength(1);
    expect(report.attempts[0].agentId).toBe('tester');
    expect(h.testRunner.runs).toHaveLength(1);
    expect(h.adapters.composer.calls).toHaveLength(0);
    expect(h.adapters.grok.calls).toHaveLength(0);
    const task = h.deps.tasks.get(report.taskId);
    expect(task.status).toBe('completed');
    expect(task.testStatus).toBe('passed');
    expect(task.routing[0].summary[0]).toBe('Selected: tester');
  });

  it('never trusts the agent: agent claims success but runner fails -> retry', async () => {
    const h = createHarness();
    h.adapters.mistral.setScript([ok('all tests pass (claimed)'), ok('fixed assertion')]);
    h.testRunner.setScript([false, true]);
    const report = await runQaWorkflow(h.deps, { projectId: 'backend' });
    expect(report.status).toBe('passed');
    expect(report.attempts.map((a) => a.agentId)).toEqual(['tester', 'tester']);
    // second attempt received the real failing output
    expect(h.adapters.mistral.calls[1].ctx.failingOutput).toContain('AssertionError');
    expect(h.adapters.mistral.calls[1].req.attempt).toBe(2);
  });

  it('escalates to Composer after two Mistral failures; Grok untouched', async () => {
    const h = createHarness();
    h.adapters.mistral.setScript([ok('attempt 1'), ok('attempt 2')]);
    h.adapters.composer.setScript([ok('fixed async fixture lifecycle', ['tests/a.test.ts'])]);
    h.testRunner.setScript([
      { passed: false, stdout: 'FAIL tests/a.test.ts\nTypeError: fixture is not a function\nopen handle detected' },
      { passed: false, stdout: 'FAIL tests/a.test.ts\nTypeError: fixture is not a function\nopen handle detected' },
      true,
    ]);
    const report = await runQaWorkflow(h.deps, { projectId: 'backend' });
    expect(report.status).toBe('passed');
    expect(report.escalation?.toAgentId).toBe('advanced_worker');
    expect(report.escalation?.failureClass).toBe('infrastructure');
    expect(h.adapters.composer.calls).toHaveLength(1);
    expect(h.adapters.grok.calls).toHaveLength(0);
    const task = h.deps.tasks.get(report.taskId);
    expect(task.escalations).toHaveLength(1);
    expect(h.eventsOf('task.escalated')).toHaveLength(1);
    // Composer got a compact escalation package, not the whole conversation
    const prompt = h.adapters.composer.calls[0].req.description;
    expect(prompt).toContain('ESCALATION PACKAGE');
    expect(prompt.length).toBeLessThan(4000);
    // routing explanation mentions the reserve
    const esc = task.routing[1];
    expect(esc.selectedAgentId).toBe('advanced_worker');
    expect(esc.candidates.find((c) => c.agentId === 'reasoning_backup')).toBeUndefined();
    expect(report.lines[0]).toBe('QA RESULT');
  });

  it('routes reasoning-class failures to the architect, not Composer', async () => {
    const h = createHarness();
    h.adapters.mistral.setScript([fail('cannot satisfy invariant; design contradiction in transaction boundary'), fail('cannot satisfy invariant; design contradiction in transaction boundary')]);
    h.adapters.claude.setScript([ok('moved transaction boundary; tests adjusted', ['src/a.ts'])]);
    h.testRunner.setScript([
      { passed: false, stdout: 'FAIL: architectural contradiction: invariant violated; transaction boundary race condition' },
      { passed: false, stdout: 'FAIL: architectural contradiction: invariant violated; transaction boundary race condition' },
      true,
    ]);
    const report = await runQaWorkflow(h.deps, { projectId: 'backend' });
    expect(report.status).toBe('passed');
    expect(report.escalation?.failureClass).toBe('reasoning');
    expect(report.escalation?.toAgentId).toBe('architect');
    expect(h.adapters.composer.calls).toHaveLength(0);
    expect(h.adapters.grok.calls).toHaveLength(0);
  });

  it('falls back to Codex when the cursor pool is in the reserve region (Composer blocked)', async () => {
    const h = createHarness();
    h.deps.quota.setState('cursor', 'reserved');
    h.adapters.mistral.setScript([ok('a1'), ok('a2')]);
    h.adapters.codex.setScript([ok('repaired test', ['tests/a.test.ts'])]);
    h.testRunner.setScript([false, false, true]);
    const report = await runQaWorkflow(h.deps, { projectId: 'backend' });
    expect(report.status).toBe('passed');
    expect(report.escalation?.toAgentId).toBe('coder');
    expect(h.adapters.composer.calls).toHaveLength(0);
    const esc = h.deps.tasks.get(report.taskId).routing[1];
    const composer = esc.candidates.find((c) => c.agentId === 'advanced_worker')!;
    expect(composer.eligible).toBe(false);
    expect(composer.rejectedBecause).toMatch(/reserve region/);
  });

  it('reports failure when escalation also fails; no further automatic hops', async () => {
    const h = createHarness();
    h.adapters.mistral.setScript([ok('a1'), ok('a2')]);
    h.adapters.composer.setScript([ok('tried')]);
    h.testRunner.setScript([false]);
    const report = await runQaWorkflow(h.deps, { projectId: 'backend' });
    expect(report.status).toBe('failed');
    expect(h.testRunner.runs).toHaveLength(3);
    expect(h.adapters.grok.calls).toHaveLength(0);
    expect(h.adapters.claude.calls).toHaveLength(0);
    expect(h.deps.tasks.get(report.taskId).status).toBe('failed');
  });

  it('respects "do not escalate"', async () => {
    const h = createHarness();
    h.adapters.mistral.setScript([ok('a1'), ok('a2')]);
    h.testRunner.setScript([false]);
    const report = await runQaWorkflow(h.deps, { projectId: 'backend', noEscalate: true });
    expect(report.status).toBe('failed');
    expect(report.escalation).toBeUndefined();
    expect(h.adapters.composer.calls).toHaveLength(0);
  });

  it('applies Mistral proposed test edits but rejects out-of-scope source edits without approval', async () => {
    const h = createHarness();
    h.adapters.mistral.setScript([
      {
        status: 'completed',
        summary: 'wrote tests',
        changedFiles: [],
        proposedEdits: [
          { path: 'tests/new.test.ts', content: 'test', action: 'create' },
          { path: 'src/secret.ts', content: 'hack', action: 'update' },
          { path: '../outside.ts', content: 'x', action: 'create' },
        ],
      },
    ]);
    h.testRunner.setScript([true]);
    const report = await runQaWorkflow(h.deps, { projectId: 'backend' });
    expect(report.status).toBe('passed');
    expect(h.fs.files.has('tests/new.test.ts')).toBe(true);
    expect(h.fs.files.has('src/secret.ts')).toBe(false);
    expect(h.eventsOf('permission.requested').map((e) => e.payload.action)).toContain('modify_unscoped_source');
    expect(h.deps.tasks.get(report.taskId).notes.join(' ')).toContain('src/secret.ts');
  });

  it('quota failure on Mistral is a hard failure that escalates immediately and marks the pool exhausted', async () => {
    const h = createHarness();
    h.adapters.mistral.setScript([fail('429 rate limited', 'quota_failure')]);
    h.adapters.composer.setScript([ok('tests done', ['tests/a.test.ts'])]);
    h.testRunner.setScript([true]);
    const report = await runQaWorkflow(h.deps, { projectId: 'backend' });
    expect(report.status).toBe('passed');
    expect(h.adapters.mistral.calls).toHaveLength(1);
    expect(h.deps.quota.status('mistral').state).toBe('exhausted');
    expect(report.escalation?.toAgentId).toBe('advanced_worker');
  });

  it('budget guard stops runaway QA', async () => {
    const h = createHarness({ limits: { maxAgentCalls: 1, maxRetries: 2, maxCouncilRounds: 4, maxRuntimeMs: 1e9, maxReasoningAgents: 2 } });
    h.adapters.mistral.setScript([ok('a1')]);
    h.testRunner.setScript([false]);
    const report = await runQaWorkflow(h.deps, { projectId: 'backend' });
    expect(report.status).toBe('blocked');
    expect(report.lines.at(-1)).toMatch(/max agent calls/);
  });
});
