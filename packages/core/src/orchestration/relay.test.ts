import { describe, expect, it } from 'vitest';
import { withBypass } from '../agents/bypass.ts';
import { canResume, withResume } from '../agents/resume.ts';
import { createHarness, ok } from '../testing/harness.ts';
import { runRelay } from './relay.ts';

const answer = (text: string, files: string[] = []) => ({ status: 'completed' as const, summary: text.split('\n')[0], changedFiles: files, answer: text });

describe('Relay: Claude builds, Mistral tests, Codex observes, Claude reports', () => {
  it('passes the brief to the tester and the test report + observations to the final report', async () => {
    const h = createHarness();
    h.adapters.claude.setScript([
      answer('Built rate limiting', ['src/limit.ts']),
      answer('BRIEF: Express API; src/limit.ts limits /login to 5/min; run npm test; test the 6th request'),
      answer('FINAL REPORT: rate limiting built, tests pass'),
    ]);
    h.adapters.mistral.setScript([answer('TEST REPORT: 6th request gets 429', ['tests/limit.test.ts'])]);
    h.adapters.codex.setScript([answer('obs: looks right')]);
    h.testRunner.setScript([true]);

    const res = await runRelay(h.deps, { projectId: 'backend', request: 'Add rate limiting on /login' });

    expect(res.status).toBe('completed');
    expect(res.steps.filter((s) => s.step !== 'observe').map((s) => `${s.step}:${s.agentId}:${s.status}`)).toEqual([
      'build:architect:completed',
      'brief:architect:completed',
      'test:tester:completed',
      'assessment:coder:completed',
      'report:architect:completed',
    ]);
    // Mistral got Claude's brief, not just the raw request
    expect(h.adapters.mistral.calls[0].req.description).toContain('BRIEF: Express API');
    // the brief and the report are read-only steps; only the build writes
    expect(h.adapters.claude.calls.map((c) => c.req.writeScope)).toEqual([['**'], [], []]);
    // Codex only watches: one observation per step (build, brief, test) + the final assessment, never writes
    expect(h.adapters.codex.calls).toHaveLength(4);
    expect(h.adapters.codex.calls.every((c) => c.req.writeScope.length === 0)).toBe(true);
    expect(res.steps.filter((s) => s.step === 'observe').map((s) => s.observes)).toEqual(['build', 'brief', 'test']);
    // the final report saw the tester's report and the observer's notes
    const finalPrompt = h.adapters.claude.calls[2].req.description;
    expect(finalPrompt).toContain('TEST REPORT: 6th request gets 429');
    expect(finalPrompt).toContain('obs: looks right');
    expect(res.finalReport).toBe('FINAL REPORT: rate limiting built, tests pass');
    expect(h.deps.tasks.get(res.rootTaskId).notes.at(-1)).toBe(res.finalReport);
    // the hand-over is visible as a message from Claude to Mistral
    expect(h.eventsOf('agent.message').some((e) => e.payload.from === 'architect' && e.payload.to === 'tester' && e.payload.message.includes('BRIEF'))).toBe(true);
    expect(h.adapters.grok.calls).toHaveLength(0);
    expect(h.adapters.composer.calls).toHaveLength(0);
  });

  it('failing tests are not escalated; Claude still reports and the run is marked failed', async () => {
    const h = createHarness();
    h.adapters.claude.setScript([answer('built', ['src/x.ts']), answer('brief'), answer('FINAL: tests fail in x')]);
    h.adapters.mistral.setScript([ok('t1'), ok('t2')]);
    h.testRunner.setScript([false]);
    const res = await runRelay(h.deps, { projectId: 'backend', request: 'feature X' });
    expect(res.status).toBe('failed');
    expect(res.qa?.status).toBe('failed');
    expect(res.qa?.escalation).toBeUndefined();
    expect(h.adapters.composer.calls).toHaveLength(0);
    expect(res.finalReport).toBe('FINAL: tests fail in x');
  });

  it('a failed build stops before the tester', async () => {
    const h = createHarness();
    h.adapters.claude.setScript([{ status: 'failed', summary: 'could not build', changedFiles: [], failure: { reason: 'incorrect_code', message: 'x' } }]);
    const res = await runRelay(h.deps, { projectId: 'backend', request: 'feature X', observer: '' });
    expect(res.status).toBe('failed');
    expect(h.adapters.mistral.calls).toHaveLength(0);
    expect(h.adapters.codex.calls).toHaveLength(0);
  });

  it('every task request carries the bypass setting', async () => {
    const h = createHarness();
    h.deps.bypassPermissions = () => true;
    h.adapters.claude.setScript([answer('built'), answer('brief'), answer('report')]);
    h.adapters.mistral.setScript([ok('tests')]);
    h.adapters.codex.setScript([answer('fine')]);
    await runRelay(h.deps, { projectId: 'backend', request: 'feature X' });
    const all = [...h.adapters.claude.calls, ...h.adapters.mistral.calls, ...h.adapters.codex.calls];
    expect(all.length).toBeGreaterThan(0);
    expect(all.every((c) => c.req.bypassPermissions === true)).toBe(true);
  });
});

describe('withBypass', () => {
  it('claude: drops --permission-mode and its value, adds --dangerously-skip-permissions', () => {
    expect(withBypass(['-p', '--output-format', 'json', '--permission-mode', 'acceptEdits'], { command: 'claude' }, 'headless')).toEqual(['-p', '--output-format', 'json', '--dangerously-skip-permissions']);
    expect(withBypass([], { command: 'claude' }, 'interactive')).toEqual(['--dangerously-skip-permissions']);
  });
  it('codex: replaces the sandbox, keeps exec first', () => {
    expect(withBypass(['exec', '--json', '--skip-git-repo-check', '--sandbox', 'workspace-write'], { command: 'codex' }, 'headless')).toEqual(['exec', '--json', '--skip-git-repo-check', '--dangerously-bypass-approvals-and-sandbox']);
    expect(withBypass(['--no-daemon'], { command: 'C:\\tools\\codex.cmd' }, 'interactive')).toEqual(['--no-daemon', '--dangerously-bypass-approvals-and-sandbox']);
  });
  it('vibe, cursor agent, unknown CLIs and provider overrides', () => {
    expect(withBypass([], { command: 'vibe' }, 'interactive')).toEqual(['--auto-approve', '--trust']);
    expect(withBypass(['--model', 'composer-2.5', '-p', '--trust', '--force'], { command: 'agent' }, 'headless')).toEqual(['--model', 'composer-2.5', '-p', '--trust', '--force']);
    expect(withBypass(['-NoLogo'], { command: 'powershell.exe' }, 'interactive')).toEqual(['-NoLogo']);
    expect(withBypass(['--x'], { command: 'mycli', bypassArgs: { interactive: ['--yolo'], strip: ['--x'] } }, 'interactive')).toEqual(['--yolo']);
  });
});

describe('withResume', () => {
  const id = '44444444-0000-4000-8000-000000000000';
  it('puts each CLI resume flag where that CLI expects it', () => {
    expect(withResume(['--dangerously-skip-permissions'], { command: 'claude' }, id)).toEqual(['--dangerously-skip-permissions', '--resume', id]);
    expect(withResume(['--no-daemon', '--dangerously-bypass-approvals-and-sandbox'], { command: 'C:/tools/codex.cmd' }, id)).toEqual(['resume', id, '--no-daemon', '--dangerously-bypass-approvals-and-sandbox']);
    expect(withResume(['--auto-approve', '--trust'], { command: 'vibe' }, id)).toEqual(['--auto-approve', '--trust', '--resume', id]);
    expect(withResume([], { command: 'agent' }, id)).toEqual(['--resume', id]);
  });
  it('refuses unknown CLIs and ids that could reach the cmd.exe line', () => {
    expect(canResume({ command: 'powershell.exe' })).toBe(false);
    expect(() => withResume([], { command: 'powershell.exe' }, id)).toThrow(/no known way/);
    expect(() => withResume([], { command: 'claude' }, 'x" & calc & "')).toThrow(/invalid conversation id/);
  });
});
