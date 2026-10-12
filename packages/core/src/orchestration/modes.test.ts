import { describe, expect, it } from 'vitest';
import { createHarness, ok } from '../testing/harness.ts';
import { askAgent } from './askAgent.ts';
import { runCouncil } from './council.ts';
import { runOrchestra } from './orchestra.ts';

describe('Orchestra mode (demo 2)', () => {
  it('plan -> implement -> QA -> review with Claude lead, Codex coder, Mistral QA', async () => {
    const h = createHarness();
    h.adapters.claude.setScript([ok('PLAN: add AuthService + routes'), ok('REVIEW: looks good')]);
    h.adapters.codex.setScript([ok('implemented AuthService', ['src/auth/service.ts', 'src/auth/routes.ts'])]);
    h.adapters.mistral.setScript([ok('17 tests generated', ['tests/auth/login.test.ts'])]);
    h.testRunner.setScript([true]);
    const res = await runOrchestra(h.deps, { projectId: 'backend', request: 'Implement OAuth login', workflow: h.config.workflows.feature });
    expect(res.status).toBe('completed');
    expect(res.stages.map((s) => `${s.stage}:${s.agentId}:${s.status}`)).toEqual([
      'plan:architect:completed',
      'implementation:coder:completed',
      'qa:tester:completed',
      'final_review:architect:completed',
    ]);
    // QA received the implementation's changed files as hints, not the whole repo
    expect(h.adapters.mistral.calls[0].ctx.changedFiles.map((f) => f.path)).toEqual(['src/auth/service.ts', 'src/auth/routes.ts']);
    // reviewer got summarized history, not raw logs
    expect(h.adapters.claude.calls[1].req.description).toContain('Previous stages');
    expect(h.adapters.grok.calls).toHaveLength(0);
    const root = h.deps.tasks.get(res.rootTaskId);
    expect(root.status).toBe('completed');
    expect(h.deps.tasks.list({ parentTaskId: root.id })).toHaveLength(4);
  });

  it('QA failure twice -> Composer inside orchestra; root still completes', async () => {
    const h = createHarness();
    h.adapters.claude.setScript([ok('plan'), ok('review ok')]);
    h.adapters.codex.setScript([ok('impl', ['src/x.ts'])]);
    h.adapters.mistral.setScript([ok('t1'), ok('t2')]);
    h.adapters.composer.setScript([ok('fixed mock setup', ['tests/x.test.ts'])]);
    h.testRunner.setScript([{ passed: false, stdout: 'mock is not a function' }, { passed: false, stdout: 'mock is not a function' }, true]);
    const res = await runOrchestra(h.deps, { projectId: 'backend', request: 'feature X', workflow: h.config.workflows.feature });
    expect(res.status).toBe('completed');
    expect(res.stages[2].qa?.escalation?.toAgentId).toBe('advanced_worker');
    expect(h.adapters.grok.calls).toHaveLength(0);
  });

  it('a forced coder still leaves QA on the tester', async () => {
    const h = createHarness();
    h.adapters.codex.setScript([ok('plan'), ok('impl', ['src/x.ts']), ok('review')]);
    h.adapters.mistral.setScript([ok('tests', ['tests/x.test.ts'])]);
    h.testRunner.setScript([true]);
    const res = await runOrchestra(h.deps, { projectId: 'backend', request: 'feature', workflow: h.config.workflows.feature, override: { forceAgentId: 'coder' } });
    expect(res.status).toBe('completed');
    expect(res.stages.find((s) => s.stage === 'qa')!.agentId).toBe('tester');
    expect(h.adapters.mistral.calls).toHaveLength(1);
    expect(res.stages.filter((s) => s.stage !== 'qa').every((s) => s.agentId === 'coder')).toBe(true);
    expect(h.adapters.grok.calls).toHaveLength(0);
  });

  it('skipQa and forced agent overrides are honoured', async () => {
    const h = createHarness();
    h.adapters.codex.setScript([ok('did everything', ['src/x.ts'])]);
    const res = await runOrchestra(h.deps, { projectId: 'backend', request: 'tiny fix', workflow: h.config.workflows.feature, skipQa: true, override: { forceAgentId: 'coder' } });
    expect(res.status).toBe('completed');
    expect(res.stages.filter((s) => s.status !== 'skipped').every((s) => s.agentId === 'coder')).toBe(true);
    expect(res.stages.find((s) => s.stage === 'qa')!.status).toBe('skipped');
    expect(h.adapters.mistral.calls).toHaveLength(0);
  });
});

describe('Ask Agent mode', () => {
  it('Codex asks Claude one question; answer flows back over the bus', async () => {
    const h = createHarness();
    h.adapters.claude.setScript([{ status: 'completed', summary: 'answered', changedFiles: [], answer: 'Use optimistic locking.' }]);
    const r = await askAgent(h.deps, { fromAgentId: 'coder', toAgentId: 'architect', projectId: 'backend', question: 'Review this transaction design' });
    expect(r.status).toBe('completed');
    expect(r.answer).toBe('Use optimistic locking.');
    const msgs = h.eventsOf('agent.message').map((e) => `${e.payload.from}->${e.payload.to}`);
    expect(msgs).toContain('coder->architect');
    expect(msgs).toContain('architect->coder');
    expect(h.adapters.claude.calls[0].req.writeScope).toEqual([]);
  });

  it('asking Grok without justification is refused; with second_opinion it is allowed', async () => {
    const h = createHarness();
    h.adapters.grok.setScript([{ status: 'completed', summary: 'x', changedFiles: [], answer: 'Race in refresh rotation.' }]);
    const refused = await askAgent(h.deps, { fromAgentId: 'coder', toAgentId: 'reasoning_backup', projectId: 'backend', question: 'thoughts?' });
    expect(refused.status).toBe('refused');
    const allowed = await askAgent(h.deps, { fromAgentId: 'coder', toAgentId: 'reasoning_backup', projectId: 'backend', question: 'thoughts?', justification: ['second_opinion'] });
    expect(allowed.status).toBe('completed');
    expect(allowed.answer).toContain('Race');
  });
});

describe('Council mode (demo 3)', () => {
  it('runs bounded rounds, stops on consensus, produces structured summary', async () => {
    const h = createHarness();
    h.adapters.claude.setScript([
      { status: 'completed', summary: '', changedFiles: [], answer: 'Approach A: short-lived tokens.' },
      { status: 'completed', summary: '', changedFiles: [], answer: '[CONSENSUS] A with idempotent refresh.' },
      { status: 'completed', summary: '', changedFiles: [], answer: '{"decision":"A","reasoning":"r","disagreements":["cost"],"risks":["race"],"implementationRecommendation":"i","testingImplications":"t"}' },
    ]);
    h.adapters.codex.setScript([
      { status: 'completed', summary: '', changedFiles: [], answer: 'Middleware makes A expensive.' },
      { status: 'completed', summary: '', changedFiles: [], answer: '[CONSENSUS] fine.' },
    ]);
    h.adapters.grok.setScript([
      { status: 'completed', summary: '', changedFiles: [], answer: 'Race condition in refresh rotation.' },
      { status: 'completed', summary: '', changedFiles: [], answer: '[CONSENSUS] agree.' },
    ]);
    const c = await runCouncil(h.deps, { projectId: 'backend', topic: 'Auth state: A or B?', participants: ['architect', 'coder', 'reasoning_backup'], limits: { maxRounds: 4 } });
    expect(c.status).toBe('completed');
    expect(c.rounds).toHaveLength(2);
    expect(c.stopReason).toMatch(/consensus reached in round 2/);
    expect(c.summary?.decision).toBe('A');
    expect(c.summary?.risks).toEqual(['race']);
    // Grok participated as an explicit participant (second opinion), 2 calls only
    expect(h.adapters.grok.calls).toHaveLength(2);
    expect(h.eventsOf('council.round')).toHaveLength(2);
    expect(h.eventsOf('council.completed')).toHaveLength(1);
  });

  it('hard-stops at max rounds without consensus', async () => {
    const h = createHarness();
    const talk = { status: 'completed' as const, summary: '', changedFiles: [], answer: 'I still disagree.' };
    h.adapters.claude.setScript([talk]);
    h.adapters.codex.setScript([talk]);
    const c = await runCouncil(h.deps, { projectId: 'backend', topic: 'x', participants: ['architect', 'coder'], limits: { maxRounds: 3 } });
    expect(c.rounds).toHaveLength(3);
    expect(c.stopReason).toMatch(/max rounds/);
    expect(h.adapters.claude.calls.length + h.adapters.codex.calls.length).toBe(7); // 6 + summary
  });

  it('user interrupt stops the council after a round', async () => {
    const h = createHarness();
    const talk = { status: 'completed' as const, summary: '', changedFiles: [], answer: 'hmm' };
    h.adapters.claude.setScript([talk]);
    h.adapters.codex.setScript([talk]);
    const c = await runCouncil(h.deps, { projectId: 'backend', topic: 'x', participants: ['architect', 'coder'], onRound: (r) => r < 1 });
    expect(c.status).toBe('stopped');
    expect(c.rounds).toHaveLength(1);
  });
});
