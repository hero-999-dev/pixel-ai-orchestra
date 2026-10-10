/**
 * DEMO 1 (brief §40), fully offline:
 *   real repo + real git + real filesystem + real `node --test`
 *   simulated Codex / Mistral / Composer / Grok (no paid calls)
 *
 *   1. open a repository            6. Mistral receives diff + changed files + nearby tests
 *   2. start Codex / Mistral / shell 7. Mistral creates tests (wrong twice)
 *   3. Codex modifies a feature      8. real test command executes each time
 *   4. orchestrator detects change   9/10. second failure -> Composer gets compact escalation package
 *   5. QA task is generated          11. Grok is NOT called   12/13. task view with full audit trail
 */
import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultWorkspaceConfig, SimulatedAdapter, type ProposedEdit } from '@orchestra/core';
import { exec } from '@orchestra/runtime';
import { App } from './app.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const sample = path.resolve(here, '../../../examples/sample-repo');

async function main() {
  // 1. open a repository (fresh copy with a baseline commit)
  const repo = await mkdtemp(path.join(os.tmpdir(), 'orchestra-demo-'));
  await cp(sample, repo, { recursive: true });
  for (const args of [['init', '-q', '-b', 'main'], ['add', '-A'], ['-c', 'user.name=demo', '-c', 'user.email=demo@local', 'commit', '-q', '-m', 'baseline']]) await exec({ command: 'git', args, cwd: repo });

  const config = defaultWorkspaceConfig({ projects: [{ id: 'backend', name: 'backend', path: repo, commands: { test: 'npm test' } }] });
  const app = new App({ config, dbFile: path.join(repo + '-state', 'orchestra.sqlite'), simulate: true });
  const log: string[] = [];
  app.bus.on('*', (e) => {
    if (e.type === 'terminal.data' || e.type === 'task.updated') return;
    log.push(`${new Date(e.ts).toISOString().slice(11, 19)} ${e.type.padEnd(22)} ${short(e.payload)}`);
  });

  const sim = (id: string) => app.registry.adapter(id) as SimulatedAdapter;

  // 2. start Codex, Mistral (API: no terminal) and a shell. Shell is a real PTY; Codex terminal is simulated here.
  const shell = await app.startSession({ projectId: 'backend', agentId: 'shell', cols: 100, rows: 24 });
  app.sessions.write(shell.id, process.platform === 'win32' ? 'echo orchestra-shell-ok\r' : 'echo orchestra-shell-ok\n');
  await sleep(1500);
  const shellOut = app.sessions.scrollback(shell.id);
  app.sessions.stop(shell.id);

  // 3. "Codex" modifies a small feature: real file edit on disk, returned as a normal TaskResult
  sim('codex').setScript([
    async (req) => {
      const file = path.join(req.projectPath, 'src/math.js');
      const src = await readFile(file, 'utf8');
      await writeFile(file, src.replace('module.exports = { add, multiply };', "function clamp(value, min, max) {\n  if (min > max) throw new RangeError('min > max');\n  return Math.min(Math.max(value, min), max);\n}\n\nmodule.exports = { add, multiply, clamp };\n"));
      return { status: 'completed', summary: 'SUMMARY: added clamp(value, min, max) to src/math.js', changedFiles: ['src/math.js'] };
    },
  ]);

  // 7. Mistral: first two attempts produce an incorrect test (realistic: wrong edge-case expectation)
  const wrongTest = (variant: number): ProposedEdit => ({
    path: 'tests/clamp.test.js',
    action: 'create',
    content: `'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { clamp } = require('../src/math');

test('clamp within range', () => assert.strictEqual(clamp(2, 1, 3), 2));
test('clamp above max', () => assert.strictEqual(clamp(5, 1, 3), ${variant === 1 ? 5 : 1}));
test('clamp min>max throws', () => assert.throws(() => clamp(1, 3, 1), RangeError));
`,
  });
  sim('mistral').setScript([
    { status: 'completed', summary: 'generated 3 tests for clamp (edge cases: in-range, above max, inverted bounds)', changedFiles: [], proposedEdits: [wrongTest(1)] },
    { status: 'completed', summary: 'adjusted expectation for above-max case', changedFiles: [], proposedEdits: [wrongTest(2)] },
  ]);

  // 10. Composer: receives the compact escalation package and repairs the test on disk (CLI agents edit files directly)
  sim('composer').setScript([
    async (req, ctx) => {
      const file = path.join(req.projectPath, 'tests/clamp.test.js');
      const src = await readFile(file, 'utf8');
      await writeFile(file, src.replace(/assert\.strictEqual\(clamp\(5, 1, 3\), \d\)/, 'assert.strictEqual(clamp(5, 1, 3), 3)').replace(/\n$/, "\ntest('clamp below min', () => assert.strictEqual(clamp(-4, 1, 3), 1));\n"));
      return { status: 'completed', summary: `SUMMARY: fixed above-max expectation (clamp returns max), added below-min case; escalation context was ${ctx.approxChars} chars`, changedFiles: ['tests/clamp.test.js'] };
    },
  ]);
  sim('grok').setScript([{ status: 'completed', summary: 'GROK SHOULD NEVER BE CALLED IN THIS DEMO', changedFiles: [] }]);

  // 3. run Codex as a solo task
  const coder = await app.solo({ projectId: 'backend', request: 'Add a clamp(value, min, max) helper to src/math.js', force: 'coder' });

  // 4. orchestrator detects the change from the real working tree
  const changed = await app.git.changedFiles(repo);

  // 5-11. QA task generated; Mistral-first; real runner; escalation
  const report = await app.qa({ projectId: 'backend', hintFiles: changed, title: 'QA: clamp helper' });

  // 12/13. task view
  const task = app.tasks.get(report.taskId);
  const hr = '─'.repeat(78);
  console.log(`\n${hr}\nORCHESTRA DEMO 1 — repo: ${repo}\n${hr}`);
  console.log(`shell PTY (${shell.backend}): ${/orchestra-shell-ok/.test(shellOut) ? 'ok' : 'no echo captured'}`);
  console.log(`Codex task #${coder.taskId.slice(0, 8)}: ${coder.status} — ${coder.summary}`);
  console.log(`working tree changes detected: ${changed.join(', ')}`);
  console.log(`\nTASK #${task.id.slice(0, 8)}  ${task.title}\n  status=${task.status}  testStatus=${task.testStatus}  agent=${task.assignedAgentId}  calls=${task.usage.agentCalls}  pools=${JSON.stringify(task.usage.perPool)}`);
  console.log('\nATTEMPTS');
  for (const a of task.attempts) console.log(`  #${a.n} ${a.agentId.padEnd(16)} ${a.outcome.padEnd(8)} ${a.summary ?? ''}${a.testResult ? `\n     tests: ${a.testResult.summary} (${a.testResult.command}, exit ${a.testResult.exitCode})` : ''}`);
  console.log('\nESCALATION HISTORY');
  for (const e of task.escalations) console.log(`  ${e.fromAgentId} -> ${e.toAgentId}  [${e.failureClass}] ${e.reason}`);
  console.log('\nROUTING DECISIONS');
  for (const r of task.routing) {
    console.log(`  ${r.taskKind}:`);
    for (const line of r.summary) console.log(`    ${line}`);
  }
  console.log('\nCONTEXT SENT TO MISTRAL (attempt 1)');
  const c0 = sim('mistral').calls[0]?.ctx;
  if (c0) console.log(`  diff: ${c0.gitDiff?.length ?? 0} chars | changed files: ${c0.changedFiles.map((f) => f.path).join(', ')} | nearby tests: ${c0.nearbyTests.map((f) => f.path).join(', ')} | total ≈ ${c0.approxChars} chars`);
  const c1 = sim('mistral').calls[1]?.ctx;
  if (c1) console.log(`  attempt 2 received failing output: ${c1.failingOutput ? 'yes (' + (c1.failingOutput.split(/\r?\n/).find((l) => /not ok|fail|Error/i.test(l)) ?? '').trim().slice(0, 70) + '…)' : 'no'}`);
  console.log('\nAGENT MESSAGES');
  for (const e of app.bus.recent((e) => e.type === 'agent.message')) {
    const p = e.payload as any;
    console.log(`  ${p.from} -> ${p.to}: ${String(p.message).slice(0, 100)}`);
  }
  console.log('\nQUOTA POOLS');
  for (const q of app.quota.all()) console.log(`  ${q.id.padEnd(8)} ${q.state.padEnd(9)} used=${q.usedUnits}${q.budgetUnits ? '/' + q.budgetUnits : ''}${q.reasoningReserve ? `  reserve ${q.reasoningReserve * 100}% ${q.reserveProtected ? 'PROTECTING GROK' : 'not yet engaged'}` : ''}`);
  console.log(`\nGrok calls: ${sim('grok').calls.length}  (must be 0)`);
  console.log(`\n${report.lines.join('\n')}`);
  console.log(`\nEVENT LOG (${log.length} events, last 25)`);
  for (const l of log.slice(-25)) console.log('  ' + l);
  console.log(hr);

  const final = await readFile(path.join(repo, 'tests/clamp.test.js'), 'utf8');
  const okay = report.status === 'passed' && report.escalation?.toAgentId === 'advanced_worker' && sim('grok').calls.length === 0 && /clamp\(5, 1, 3\), 3\)/.test(final);
  console.log(okay ? 'DEMO 1: PASS' : 'DEMO 1: FAIL');
  app.close();
  process.exit(okay ? 0 : 1);
}

function short(p: any) {
  const s = JSON.stringify(p, (k, v) => (k === 'stdout' || k === 'stderr' || k === 'task' || k === 'candidates' ? undefined : v));
  return s.length > 110 ? s.slice(0, 110) + '…' : s;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
