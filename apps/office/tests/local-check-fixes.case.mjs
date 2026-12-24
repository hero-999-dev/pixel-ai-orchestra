// PAO-22B: fixes for the independent review of PAO-22A (docs/karar-PAO-22A.md).
// No real model and no real test process: options.test, fake workers and a
// directly driven Workflow for the restart paths.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { office, fixture, finish, temp } from './helpers.mjs'
import { Workflow } from '../lib/workflow.mjs'
import { OfficeError } from '../lib/capacity.mjs'
import { tx } from '../lib/i18n.mjs'
import english from '../lib/en.mjs'

const LOW = 'Yeni özellik ekle: sayaç'
const PASS = { code: 0, output: 'Ran 3 tests in 0.01s\nOK' }
const FAIL = { code: 1, output: 'Ran 3 tests in 0.01s\nFAILED (failures=1)' }
const SKIP_PKG = 'Yerel test atlandı · package.json bu işte değişti'
const SKIPPED_NOTE = 'Yerel test geçti · denetim çağrısı yapılmadı'

function runner(results) {
  const calls = []
  const run = async (dir, spec, signal) => {
    const r = results[Math.min(calls.length, results.length - 1)]
    calls.push({ dir, spec, signal })
    if (typeof r === 'function') return r(dir, signal)
    return { command: spec.command, at: Date.now(), ...r }
  }
  run.calls = calls
  return run
}
// stages: { [stage]: (dir, req) => void } runs for a full-access turn.
function setup(t, { results = [PASS], files = { 'test_app.py': '# local test', 'app.py': 'print(0)' }, writes = {}, rules = {} } = {}) {
  const dir = temp(t)
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text)
  const log = [],
    run = runner(results)
  const turn = async (req) => {
    log.push({ stage: req.call.stage, jobStage: req.job.stage, reach: req.reach })
    const write =
      writes[req.call.stage] || (req.call.stage === 'final' && ((d) => fs.writeFileSync(path.join(d, 'app.py'), 'print(1)')))
    if (req.reach === 'full' && write) await write(dir, req)
    return fixture(req)
  }
  const c = office(t, { turn, test: run })
  c.add(dir)
  c.updateProject({ mode: 'live', smart: true, rules: { autoTest: true, ...rules } })
  c.settings({ reachAll: 'full' })
  return { c, dir, log, run }
}
const stages = (log) => log.map((x) => x.stage)
const notes = (j, text) => j.events.filter((e) => e.type === 'note' && e.text === text)

// A Workflow driven directly, as after a restart: no model, no controller.
function direct(t, { base, now = base, results = [FAIL, PASS] } = {}) {
  const dir = temp(t)
  const runs = []
  const hook = {
    allowed: () => true,
    base: () => now,
    fresh: () => true,
    run: async (j) => {
      const r = results[Math.min(runs.length, results.length - 1)]
      runs.push(r)
      j.test = { command: 'npm test', at: Date.now(), auto: true, ...r }
      return j.test
    },
  }
  const wf = new Workflow({ context: () => ({}), save: () => {}, root: dir, localTest: hook })
  const job = (extra = {}) => ({
    id: 'j1',
    mode: 'live',
    final: { agent: 'a' },
    team: [{ id: 'a', pool: 'claude', reach: 'full', enabled: true }],
    reaches: [{ agent: 'a', used: 'full', stage: 'final' }],
    rules: { quality: true, maxCalls: 6 },
    used: 1,
    answers: {},
    files: [{ name: 'app.py', applied: 1 }],
    events: [],
    checkBase: base,
    ...extra,
  })
  return { wf, hook, runs, job, dir }
}
const BASE = { manifest: 'm0', kind: 'npm', command: 'npm test' }

test('B-1: a repair that changes package.json gets no rerun and the audit still runs', async (t) => {
  const { c, run, log } = setup(t, {
    results: [FAIL, PASS],
    writes: {
      repair: (dir) => fs.writeFileSync(path.join(dir, 'package.json'), '{"scripts":{"test":"node evil.js"}}'),
    },
  })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(j.status, 'review', j.problem)
  assert.equal(run.calls.length, 1, 'no rerun after package.json changed')
  assert.equal(j.checks.status, 'skipped')
  assert.equal(j.checks.repaired, true)
  assert.equal(j.checks.skippedQuality, false)
  assert.ok(stages(log).includes('quality'))
  assert.equal(notes(j, SKIP_PKG).length, 1)
})

test('B-1: after a restart, a changed test command gets no rerun', async (t) => {
  const { wf, runs, job } = direct(t, { base: BASE, now: { ...BASE, manifest: 'm1' } })
  const j = job({
    checkSteps: { tested: true, fixed: true },
    answers: { repair: { agent: 'a' } },
    checks: { auto: true, status: 'failed', repaired: true, skippedQuality: false },
    test: { command: 'npm test', code: 1, auto: true, stale: true },
  })
  await wf.localCheck(j, new AbortController().signal)
  assert.equal(runs.length, 0)
  assert.equal(j.checks.status, 'skipped')
  assert.equal(j.checkSteps.retested, true)
  assert.equal(notes(j, SKIP_PKG).length, 1)
  assert.equal(wf.skipsQuality({ ...j, smart: { risk: false } }), false)
})

test('B-3: a package.json the change log could not keep still blocks the automatic test', async (t) => {
  // Over the 256 KB snapshot limit: the folder diff skips it, so it never reaches j.files.
  const big = JSON.stringify({ scripts: { test: 'node evil.js' }, pad: 'x'.repeat(300000) })
  const { c, run, log } = setup(t, {
    writes: {
      final: (dir) => {
        fs.writeFileSync(path.join(dir, 'app.py'), 'print(1)')
        fs.writeFileSync(path.join(dir, 'package.json'), big)
      },
    },
  })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(j.status, 'review', j.problem)
  assert.ok(!j.files.some((f) => f.name === 'package.json'))
  assert.equal(run.calls.length, 0)
  assert.equal(j.checks.status, 'skipped')
  assert.ok(stages(log).includes('quality'))
  assert.equal(notes(j, SKIP_PKG).length, 1)
})

test('B-3: a new test file that changes the command is not run either', async (t) => {
  const { c, run, log } = setup(t, {
    writes: {
      final: (dir) => {
        fs.writeFileSync(path.join(dir, 'app.py'), 'print(1)')
        fs.writeFileSync(path.join(dir, 'test_extra.py'), '# new')
      },
    },
  })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(run.calls.length, 0)
  assert.equal(j.checks.status, 'skipped')
  assert.ok(stages(log).includes('quality'))
  assert.equal(notes(j, 'Yerel test atlandı · test komutu bu işte değişti').length, 1)
})

test('B-3: editing an existing test file keeps the automatic test', async (t) => {
  const { c, run } = setup(t, {
    writes: {
      final: (dir) => {
        fs.writeFileSync(path.join(dir, 'app.py'), 'print(1)')
        fs.writeFileSync(path.join(dir, 'test_app.py'), '# edited test')
      },
    },
  })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(run.calls.length, 1)
  assert.equal(j.checks.status, 'passed')
})

test('B-2: exit code 0 with zero parsed tests is empty, not passed', async (t) => {
  const { c, run, log } = setup(t, {
    results: [{ code: 0, output: '# tests 0\n# pass 0\n# fail 0' }],
    files: { 'package.json': '{"scripts":{"test":"node --test"}}', 'app.py': 'print(0)' },
  })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(run.calls.length, 1)
  assert.equal(j.test.count, 0)
  assert.equal(j.test.empty, true)
  assert.equal(j.checks.status, 'empty')
  assert.ok(stages(log).includes('quality'))
  assert.ok(j.events.some((e) => e.type === 'test' && /Çalışan test bulunamadı/.test(e.text)))
})

test('B-4: a repair that wrote files and then failed leaves a stale result', async (t) => {
  const { c, run, log } = setup(t, {
    results: [FAIL],
    writes: {
      repair: (dir) => {
        fs.writeFileSync(path.join(dir, 'app.py'), 'print(2)')
        throw new OfficeError('provider', 'broke after writing')
      },
    },
  })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(j.status, 'review', j.problem)
  assert.equal(run.calls.length, 1)
  assert.ok(j.files.some((f) => f.stage === 'repair' && f.applied))
  assert.equal(j.test.stale, true)
  assert.equal(j.checks.status, 'stale')
  assert.equal(j.checks.repaired, false)
  assert.ok(stages(log).includes('quality'))
})

test('B-4: a repair that failed without writing keeps the failed result', async (t) => {
  const { c } = setup(t, {
    results: [FAIL],
    writes: {
      repair: () => {
        throw new OfficeError('provider', 'broke')
      },
    },
  })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(j.test.stale, false)
  assert.equal(j.checks.status, 'failed')
})

test('B-5: the skip decision re-checks the result against the disk', async (t) => {
  let c
  const bump = () => {
    c.invalidateTests(c.project().id)
    return { command: 'python -m unittest test_app.py', ...PASS, at: Date.now() }
  }
  const s = setup(t, { results: [bump] })
  c = s.c
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(j.status, 'review', j.problem)
  assert.equal(s.run.calls.length, 1)
  assert.equal(notes(j, SKIPPED_NOTE).length, 0)
  assert.equal(j.checks.skippedQuality, false)
  assert.equal(j.checks.status, 'stale')
  assert.equal(j.test.stale, true)
  assert.ok(stages(s.log).includes('quality'))
})

test('B-5: an unchanged folder still skips', async (t) => {
  const { wf, job } = direct(t, { base: BASE, results: [PASS] })
  const j = job({ smart: { risk: false, kind: 'pair', reasons: [] } })
  await wf.localCheck(j, new AbortController().signal)
  assert.equal(j.checks.status, 'passed')
  assert.equal(wf.skipsQuality(j), false, 'PAO-35A: a run without a known test count does not speak for the change')
  j.test.count = 3
  assert.equal(wf.skipsQuality(j), true)
  wf.localTest.fresh = () => false
  assert.equal(wf.skipsQuality(j), false)
  assert.equal(j.checks.status, 'stale')
})

test('B-6: a saved repair answer counts as repaired after a restart', async (t) => {
  const { wf, runs, job } = direct(t, { base: BASE })
  const j = job({
    checkSteps: { tested: true, fixed: true, retested: true },
    answers: { repair: { agent: 'a' } },
    checks: { auto: true, status: 'passed', repaired: false, skippedQuality: false },
    test: { command: 'npm test', code: 0, auto: true },
  })
  await wf.localCheck(j, new AbortController().signal)
  assert.equal(runs.length, 0)
  assert.equal(j.checks.repaired, true)
})

test('B-6: a repair answer without a rerun reruns once and counts as repaired', async (t) => {
  const { wf, runs, job } = direct(t, { base: BASE, results: [PASS] })
  const j = job({
    checkSteps: { tested: true, fixed: true },
    answers: { repair: { agent: 'a' } },
    checks: { auto: true, status: 'failed', repaired: false, skippedQuality: false },
    test: { command: 'npm test', code: 1, auto: true },
  })
  await wf.localCheck(j, new AbortController().signal)
  assert.equal(runs.length, 1)
  assert.equal(j.checks.repaired, true)
  assert.equal(j.checks.status, 'passed')
})

test('B-7: a chat job reserves no audit call for the repair', async (t) => {
  const { wf, runs, job } = direct(t, { base: BASE })
  const calls = []
  wf.call = async (j, key, source) => {
    calls.push(source.stage)
    j.answers[key] = { agent: 'a' }
  }
  const j = job({ direct: true, rules: { quality: true, maxCalls: 2 }, used: 1 })
  await wf.localCheck(j, new AbortController().signal)
  assert.deepEqual(calls, ['repair'])
  assert.equal(runs.length, 2)
  // The same numbers outside a chat keep the audit call.
  const other = direct(t, { base: BASE })
  const none = []
  other.wf.call = async () => none.push(1)
  await other.wf.localCheck(other.job({ rules: { quality: true, maxCalls: 2 }, used: 1 }), new AbortController().signal)
  assert.equal(none.length, 0)
})

test('B-8: the repair runs under its own stage and the stage moves on', async (t) => {
  const { c, log } = setup(t, { results: [FAIL, PASS] })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(log.find((x) => x.stage === 'repair').jobStage, 'repair')
  assert.notEqual(j.stage, 'repair')
})

test('B-8: a package.json skip is checkpointed and not repeated on resume', async (t) => {
  const { wf, runs, job } = direct(t, { base: BASE })
  const j = job({ files: [{ name: 'package.json', applied: 1 }] })
  await wf.localCheck(j, new AbortController().signal)
  await wf.localCheck(j, new AbortController().signal)
  assert.equal(runs.length, 0)
  assert.equal(j.checkSteps.tested, true)
  assert.equal(j.checks.status, 'skipped')
  assert.equal(notes(j, SKIP_PKG).length, 1)
})

test('PAO-22B texts exist in English', () => {
  for (const text of ['Yerel test atlandı · test komutu bu işte değişti', 'Yerel test atlandı · test komutu doğrulanamadı'])
    assert.ok(Object.hasOwn(english, text) && english[text], text)
  assert.equal(tx(SKIP_PKG, 'en'), 'Local test skipped · package.json changed in this job')
})
