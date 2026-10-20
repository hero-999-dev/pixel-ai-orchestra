import { mkdtemp, writeFile, mkdir, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EventBus, type Project } from '@orchestra/core';
import { Database } from './persistence/db.ts';
import { parseTestSummary, ShellTestRunner } from './testing/testRunner.ts';
import { FsEditApplier } from './fs/editApplier.ts';
import { classifyShellCommand } from '@orchestra/core';
import { fromYaml } from './config/loadConfig.ts';
import { exec } from './process/exec.ts';

describe('parseTestSummary', () => {
  it('parses vitest/jest/pytest/node:test summaries', () => {
    expect(parseTestSummary('Tests  2 failed | 5 passed (7)').counts).toEqual({ passed: 5, failed: 2, total: 7 });
    expect(parseTestSummary('Tests:       3 passed, 3 total').counts).toEqual({ passed: 3, failed: 0, total: 3 });
    expect(parseTestSummary('========= 1 failed, 4 passed in 0.31s =========').counts).toEqual({ passed: 4, failed: 1, total: 5 });
    expect(parseTestSummary('# pass 6\n# fail 1').counts).toEqual({ passed: 6, failed: 1, total: 7 });
  });
});

describe('Database (node:sqlite)', () => {
  it('round-trips tasks, usage and events in memory', () => {
    const db = new Database(':memory:');
    const bus = new EventBus();
    bus.addSink(db);
    bus.emit('quota.low', { poolId: 'cursor' });
    db.save({ id: 'a', title: 't', projectId: 'p', kind: 'qa', mode: 'solo', status: 'queued', priority: 'normal', files: [], dependsOn: [], attempts: [], escalations: [], routing: [], changedFiles: [], createdAt: 1, usage: { agentCalls: 0, estimatedUnits: 0, perPool: {} }, notes: [] });
    db.append({ ts: 1, agentId: 'tester', poolId: 'mistral', units: 1, kind: 'estimate' });
    expect(db.load()).toHaveLength(1);
    expect(db.loadUsage()[0].poolId).toBe('mistral');
    expect(db.recentEvents(10)[0].type).toBe('quota.low');
    db.close();
  });
});

describe('FsEditApplier', () => {
  it('writes inside the project and refuses traversal', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'orch-'));
    const project: Project = { id: 'p', name: 'p', path: dir, commands: {} };
    const res = await new FsEditApplier().apply(project, [
      { path: 'tests/a.test.js', content: 'ok', action: 'create' },
      { path: '../escape.js', content: 'bad', action: 'create' },
    ], async () => true);
    expect(res.applied).toEqual(['tests/a.test.js']);
    expect(res.rejected).toEqual(['../escape.js']);
    expect(await readFile(path.join(dir, 'tests/a.test.js'), 'utf8')).toBe('ok');
  });
});

describe('ShellTestRunner', () => {
  it('runs a real command and uses the exit code as truth', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'orch-'));
    await mkdir(path.join(dir, 'tests'), { recursive: true });
    await writeFile(path.join(dir, 'tests', 'a.test.js'), "const t=require('node:test');const a=require('node:assert');t('x',()=>a.equal(1,1));");
    const project: Project = { id: 'p', name: 'p', path: dir, commands: { test: 'node --test tests/a.test.js' } };
    const r = await new ShellTestRunner().run(project);
    expect(r.passed).toBe(true);
    expect(r.counts?.passed).toBe(1);
    await writeFile(path.join(dir, 'tests', 'a.test.js'), "const t=require('node:test');const a=require('node:assert');t('x',()=>a.equal(1,2));");
    const f = await new ShellTestRunner().run(project);
    expect(f.passed).toBe(false);
    expect(f.counts?.failed).toBe(1);
  });
});

describe('exec', () => {
  it('captures output and honours timeouts', async () => {
    const r = await exec({ command: 'node', args: ['-e', 'console.log("hi")'], cwd: process.cwd() });
    expect(r.stdout.trim()).toBe('hi');
    const t = await exec({ command: 'node', args: ['-e', 'setTimeout(()=>{}, 5000)'], cwd: process.cwd(), timeoutMs: 300 });
    expect(t.timedOut).toBe(true);
  });
});

describe('config', () => {
  it('maps yaml keys from the brief onto the domain model', () => {
    const cfg = fromYaml({
      quota_pools: { cursor: { agents: ['composer', 'grok'], reasoning_reserve: 0.4 } },
      agents: { reasoning_backup: { provider: 'grok', role: ['reasoning_fallback'], reserve_agent: true, quota_pool: 'cursor' } },
      qa_policy: { primary: 'tester', retries: { max_attempts: 2 }, escalation: { test_or_code_failure: 'advanced_worker', reasoning_failure: 'architect' } },
      projects: [{ name: 'backend', path: '.', test: 'npm test' }],
    });
    expect(cfg.quotaPools.cursor.reasoningReserve).toBe(0.4);
    expect(cfg.agents.reasoning_backup.reserveAgent).toBe(true);
    expect(cfg.qaPolicy.escalation.testOrCodeFailure).toBe('advanced_worker');
    expect(cfg.projects[0].commands.test).toBe('npm test');
    expect(classifyShellCommand('git push -f')).toBe('git_force_push');
  });
});

describe('exec', () => {
  it('turns a spawn that throws into a failed result instead of a rejection', async () => {
    // A NUL byte makes spawn throw synchronously, like Windows' spawn UNKNOWN did in the change poll.
    const r = await exec({ command: process.execPath, args: ['bad\u0000arg'], cwd: process.cwd() });
    expect(r.exitCode).toBeNull();
    expect(r.stderr).toMatch(/\[spawn error\]/);
  });
});
