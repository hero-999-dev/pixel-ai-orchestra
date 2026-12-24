// docs/karar-PAO-22A.md: "Önce yerel kontrol". No real model and no real test
// process: options.test and fake workers only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { office, fixture, finish, temp } from './helpers.mjs'
import { normalizeRules, titles } from '../lib/catalog.mjs'
import { previewStep, smartExplicit } from '../lib/smart.mjs'
import { localEvidence } from '../lib/workflow.mjs'
import { tx } from '../lib/i18n.mjs'
import english from '../lib/en.mjs'

const LOW = 'Yeni özellik ekle: sayaç'
const HIGH = 'Ödeme hatasını düzelt'
const REVIEW = 'Bağımsız kontrol ile yeni özellik ekle: sayaç'
// PAO-30A kural 1: ekip artık açık istek ister; beklentiler aynı.
const SQUAD = 'İki kola böl: iki ayrı modül geliştir ve test et'
const PASS = { code: 0, output: 'Ran 3 tests in 0.01s\nOK' }
const FAIL = { code: 1, output: 'Ran 3 tests in 0.01s\nFAILED (failures=1)' }
const EMPTY = { code: 0, output: 'Ran 0 tests in 0.00s\nOK' }

function project(t) {
  const dir = temp(t)
  fs.writeFileSync(path.join(dir, 'test_app.py'), '# local test')
  fs.writeFileSync(path.join(dir, 'app.py'), 'print(0)')
  return dir
}
// One fake runner with a scripted sequence of results.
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
// PAO-35A rule 6: an offered but unapplied file is not covered by the tests, so
// this writer, whose change is on disk, offers nothing else.
const written = async (req) => {
  const out = await fixture(req)
  if (req.reach !== 'full' || req.call.stage === 'quality') return out
  const { files, ...rest } = JSON.parse(out.text)
  return { ...out, text: JSON.stringify(rest) }
}
// A worker that writes to the project at full access.
function workers(dir, log, stages = ['final', 'branch', 'chat']) {
  return async (req) => {
    log.push({ stage: req.call.stage, reach: req.reach, prompt: req.prompt, agent: req.agent.id })
    if (req.reach === 'full' && stages.includes(req.call.stage))
      fs.writeFileSync(path.join(dir, 'app.py'), 'print(1) # body-canary ' + req.call.stage)
    if (req.reach === 'full' && req.call.stage === 'repair') fs.writeFileSync(path.join(dir, 'app.py'), 'print(2)')
    return written(req)
  }
}
function setup(t, { results = [PASS], smart = true, autoTest = true, full = true, rules = {}, ...extra } = {}) {
  const dir = project(t),
    log = [],
    run = runner(results)
  const c = office(t, { turn: workers(dir, log), test: run, ...extra })
  c.add(dir)
  c.updateProject({ mode: 'live', smart, rules: { autoTest, ...rules } })
  if (full) c.settings({ reachAll: 'full' })
  return { c, dir, log, run }
}
const stages = (log) => log.map((x) => x.stage)
const notes = (j, text) => j.events.filter((e) => e.type === 'note' && e.text === text)

test('rule 1: autoTest is a boolean project rule, off by default', () => {
  assert.equal(normalizeRules({}).autoTest, false)
  assert.equal(normalizeRules({ autoTest: true }).autoTest, true)
  for (const bad of ['true', 1, null, {}]) assert.equal(normalizeRules({ autoTest: bad }).autoTest, false)
})

test('rule 1: autoTest is stored per project and only set by the project settings', (t) => {
  const { c } = setup(t)
  assert.equal(c.project().rules.autoTest, true)
  const other = c.add(temp(t))
  assert.notEqual(other, undefined)
  assert.equal(c.project().rules.autoTest, false)
})

test('permission off: no test runs', async (t) => {
  const { c, run, log } = setup(t, { autoTest: false })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(j.status, 'review', j.problem)
  assert.ok(j.files.some((f) => f.applied))
  assert.equal(run.calls.length, 0)
  assert.equal(j.checks, undefined)
  assert.equal(j.test, undefined)
  assert.ok(stages(log).includes('quality'))
})

test('no changed file: no test runs', async (t) => {
  const { c, run, log } = setup(t, { full: false })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(j.status, 'review', j.problem)
  assert.ok(!j.files.some((f) => f.applied))
  assert.equal(run.calls.length, 0)
  assert.deepEqual(j.checks, { auto: false, status: 'none', repaired: false, skippedQuality: false })
  assert.ok(stages(log).includes('quality'))
})

test('low risk + passed: no quality call, a note, no invented audit', async (t) => {
  const { c, run, log } = setup(t)
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(j.status, 'review', j.problem)
  assert.equal(j.smart.kind, 'pair')
  assert.equal(j.smart.risk, false)
  assert.equal(run.calls.length, 1)
  assert.equal(run.calls[0].spec.command, 'python -m unittest test_app.py')
  assert.deepEqual(stages(log), ['final'])
  assert.equal(j.quality, undefined)
  assert.equal(j.answers.quality, undefined)
  assert.equal(notes(j, 'Yerel test geçti · denetim çağrısı yapılmadı').length, 1)
  assert.deepEqual(j.checks, { auto: true, status: 'passed', repaired: false, skippedQuality: true })
  // Rule 4: the existing record and event, plus auto.
  assert.equal(j.test.auto, true)
  assert.equal(j.test.count, 3)
  assert.equal(j.test.stale, false)
  assert.ok(Number.isSafeInteger(j.test.revision) && j.test.tracked && j.test.signature)
  const e = j.events.filter((x) => x.type === 'test')
  assert.equal(e.length, 1)
  assert.equal(e[0].text, 'python -m unittest test_app.py · Geçti · Otomatik')
  assert.equal(j.used, 1)
  assert.equal(c.book.calls.filter((x) => x.run === j.id).length, 1)
  // The test ran after the final and the test slot was released.
  assert.equal(c.tests.size, 0)
})

test('high risk + passed: quality is called', async (t) => {
  const { c, run, log } = setup(t)
  const j = await finish(c, c.newRun({ request: HIGH }))
  assert.equal(j.status, 'review', j.problem)
  assert.equal(j.smart.risk, true)
  assert.equal(run.calls.length, 1)
  assert.deepEqual(stages(log), ['final', 'quality'])
  assert.ok(j.quality.agent)
  assert.equal(j.checks.skippedQuality, false)
  assert.equal(notes(j, 'Yerel test geçti · denetim çağrısı yapılmadı').length, 0)
  // The auditor sees the automatic result in the existing test field.
  assert.match(log.at(-1).prompt, /"test":\{"exitCode":0,"testsRun":3/)
})

test('an explicit review request keeps quality even when the test passed', async (t) => {
  const { c, log } = setup(t)
  const j = await finish(c, c.newRun({ request: REVIEW }))
  assert.equal(j.smart.risk, false)
  assert.ok(j.smart.reasons.includes('review'))
  assert.ok(stages(log).includes('quality'))
  assert.equal(j.checks.skippedQuality, false)
})

test('failed + full access: one repair, one rerun, then the normal rules', async (t) => {
  const tail = 'Z'.repeat(4000)
  const long = { code: 1, output: 'head-canary ' + 'x'.repeat(6000) + tail }
  const { c, run, log, dir } = setup(t, { results: [long, PASS] })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(j.status, 'review', j.problem)
  assert.deepEqual(stages(log), ['final', 'repair'])
  assert.equal(run.calls.length, 2)
  assert.equal(fs.readFileSync(path.join(dir, 'app.py'), 'utf8'), 'print(2)')
  assert.deepEqual(j.checks, { auto: true, status: 'passed', repaired: true, skippedQuality: true })
  // The repair prompt: command, exit code, the last 4000 characters, changed names, the instruction.
  const prompt = log[1].prompt
  assert.match(prompt, /Fix only this failure/)
  assert.match(prompt, /"command":"python -m unittest test_app.py"/)
  assert.match(prompt, /"exitCode":1/)
  assert.match(prompt, /"changedFiles":\["app.py"\]/)
  assert.ok(prompt.includes(tail))
  assert.ok(!prompt.includes('head-canary'))
  assert.ok(!prompt.includes('body-canary'))
  assert.ok(!prompt.includes(LOW))
  // A normal call: ledger, ceiling, the author with full access.
  assert.equal(j.used, 2)
  assert.ok(j.used <= j.rules.maxCalls)
  const tickets = c.book.calls.filter((x) => x.run === j.id)
  assert.deepEqual(
    tickets.map((x) => x.stage),
    ['final', 'repair'],
  )
  assert.equal(tickets[1].agent, j.final.agent)
  assert.ok(j.reaches.some((r) => r.stage === 'repair' && r.used === 'full' && r.agent === j.final.agent))
  assert.ok(j.files.some((f) => f.stage === 'repair' && f.applied))
  assert.equal(j.events.filter((e) => e.type === 'test').length, 2)
})

test('failed twice: no second repair and quality is called', async (t) => {
  const { c, run, log } = setup(t, { results: [FAIL, FAIL] })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(j.status, 'review', j.problem)
  assert.deepEqual(stages(log), ['final', 'repair', 'quality'])
  assert.equal(run.calls.length, 2)
  assert.deepEqual(j.checks, { auto: true, status: 'failed', repaired: true, skippedQuality: false })
  assert.ok(j.quality)
})

test('failed without full access for the author: no repair, quality is called', async (t) => {
  const { c, run, log } = setup(t, { results: [FAIL], full: false })
  const boss = c.project().boss
  // Every worker except the delivery author may write.
  const overrides = Object.fromEntries(
    c.state().roster.filter((a) => a.id !== boss).map((a) => [a.id, { reach: 'full' }]),
  )
  c.settings({ overrides })
  const j = await finish(c, c.newRun({ request: SQUAD }))
  assert.equal(j.status, 'review', j.problem)
  assert.equal(j.final.agent, boss)
  assert.ok(j.files.some((f) => f.applied && f.stage === 'branch'))
  assert.ok(!j.reaches.some((r) => r.agent === boss && r.used === 'full'))
  assert.equal(run.calls.length, 1)
  assert.ok(!stages(log).includes('repair'))
  assert.ok(stages(log).includes('quality'))
  assert.deepEqual(j.checks, { auto: true, status: 'failed', repaired: false, skippedQuality: false })
})

test('a full call ceiling: no repair', async (t) => {
  // Without automatic handoff a smart pair holds exactly its two calls.
  const { c, run, log } = setup(t, { results: [FAIL], rules: { autoHandoff: false } })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(j.status, 'review', j.problem)
  assert.equal(j.rules.maxCalls, 2)
  assert.equal(run.calls.length, 1)
  assert.deepEqual(stages(log), ['final', 'quality'])
  assert.equal(j.checks.repaired, false)
  assert.ok(j.quality.agent, 'the reserved audit call is kept')
})

test('empty or stale results are not evidence: no skip', async (t) => {
  {
    const { c, log } = setup(t, { results: [EMPTY] })
    const j = await finish(c, c.newRun({ request: LOW }))
    assert.equal(j.test.empty, true)
    assert.equal(j.checks.status, 'empty')
    assert.ok(stages(log).includes('quality'))
    assert.equal(j.checks.skippedQuality, false)
  }
  {
    const stale = async (dir) => {
      fs.writeFileSync(path.join(dir, 'app.py'), 'changed while testing')
      return { command: 'python -m unittest test_app.py', code: 0, output: PASS.output, at: Date.now() }
    }
    const { c, log } = setup(t, { results: [stale] })
    const j = await finish(c, c.newRun({ request: LOW }))
    assert.equal(j.test.stale, true)
    assert.equal(j.checks.status, 'stale')
    assert.ok(stages(log).includes('quality'))
    assert.ok(!stages(log).includes('repair'))
  }
})

test('a test that cannot run blocks nothing and is no evidence', async (t) => {
  const broken = async () => {
    throw new Error('no runner')
  }
  const { c, log } = setup(t, { results: [broken] })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(j.status, 'review', j.problem)
  assert.equal(j.test, undefined)
  assert.deepEqual(j.checks, { auto: false, status: 'error', repaired: false, skippedQuality: false })
  assert.ok(stages(log).includes('quality'))
  assert.ok(j.events.some((e) => e.type === 'test' && / · Otomatik$/.test(e.text)))
})

test('demo and preview never test', async (t) => {
  const { c, run } = setup(t)
  c.updateProject({ mode: 'demo' })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(j.mode, 'demo')
  assert.equal(run.calls.length, 0)
  assert.equal(j.checks, undefined)
  const forecast = await c.dispatch('forecast', { scope: { kind: 'pair' }, code: true }).catch(() => null)
  void forecast
  assert.equal(run.calls.length, 0)
  const preview = setup(t, { noLive: true })
  assert.equal(preview.c.autoTestAllowed({ mode: 'live', projectId: preview.c.project().id }), false)
})

test('smart mode off: the test runs and reaches the auditor; quality is never skipped', async (t) => {
  const { c, run, log } = setup(t, { smart: false, rules: { autoTest: true, pair: true } })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(j.status, 'review', j.problem)
  assert.equal(j.smart, undefined)
  assert.equal(run.calls.length, 1)
  assert.deepEqual(stages(log), ['final', 'quality'])
  assert.match(log.at(-1).prompt, /"test":\{"exitCode":0,"testsRun":3/)
  assert.equal(j.checks.skippedQuality, false)
})

test('stopping the job stops the automatic test', async (t) => {
  let started
  const ready = new Promise((r) => (started = r))
  const hang = (dir, signal) =>
    new Promise((_, reject) => {
      started()
      signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
    })
  const { c, run } = setup(t, { results: [hang] })
  const id = c.newRun({ request: LOW })
  await ready
  assert.ok(c.state().work.some((w) => w.id === id && w.testing))
  c.command({ id, op: 'pause' })
  const j = await finish(c, id)
  assert.equal(j.status, 'paused')
  assert.ok(run.calls[0].signal.aborted)
  assert.equal(j.test, undefined)
  assert.equal(c.tests.size, 0)
})

test('a manual audit request never reruns the automatic test', async (t) => {
  const { c, run, log } = setup(t)
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(j.checks.skippedQuality, true)
  const auditor = j.team.find((a) => a.enabled && a.id !== j.final.agent && a.model !== j.team.find((b) => b.id === j.final.agent).model)
  c.command({ op: 'quality', id: j.id, agent: auditor.id })
  const b = await finish(c, j.id)
  assert.equal(run.calls.length, 1)
  assert.ok(stages(log).includes('quality'))
  assert.ok(b.quality)
})

test('the manual "Run test" button is unchanged and is not automatic', async (t) => {
  const { c, run } = setup(t, { autoTest: false })
  const j = await finish(c, c.newRun({ request: LOW }))
  const spec = c.state().testSpec
  await c.test({ id: j.id, ...spec })
  const after = c.getJob(j.id)
  assert.equal(run.calls.length, 1)
  assert.equal(after.test.auto, undefined)
  assert.ok(!after.events.some((e) => e.type === 'test' && /Otomatik/.test(e.text)))
})

test('rule 7 uses the same explicit mapping as the preview', () => {
  const smart = { risk: false, kind: 'pair', reasons: ['feature'], ceiling: 3 }
  assert.deepEqual(smartExplicit(smart), { team: false, vote: false, plan: false, review: false, solo: false })
  assert.equal(smartExplicit({ reasons: ['full_team'] }).team, true)
  assert.equal(smartExplicit({ requestedVoters: 3 }).vote, true)
  assert.equal(smartExplicit({}, true).plan, true)
  assert.deepEqual(previewStep(smart), { step: 'produce', reason: 'start_single' })
  assert.deepEqual(localEvidence(null), null)
  assert.deepEqual(localEvidence({ code: 0 }), { status: 'passed', trusted: true })
  assert.deepEqual(localEvidence({ code: 2 }), { status: 'failed', trusted: true })
  assert.deepEqual(localEvidence({ code: 0, stale: true }), { status: 'stale', trusted: false })
  assert.deepEqual(localEvidence({ code: 0, empty: true }), { status: 'empty', trusted: false })
})

test('TR and EN texts are complete', () => {
  for (const text of [
    'Yerel testleri sormadan çalıştır',
    'Bir iş proje klasöründe dosya değiştirdiğinde projenin kendi test komutu teslimden sonra bir kez çalışır. Akıllı modda düşük riskli ve testi geçen işte denetim çağrısı yapılmaz. Denetçinin bulduğu sorunlar, kapalı bir ortamda küçük örneklerle önceden denenir. Yeni yazılan test dosyası da orada denenir; kodun bilerek bozulmuş bütün kopyalarını yakalarsa denetim çağrısı yapılmaz. Paket kurulmaz, başka komut çalışmaz.',
    'Yerel test geçti · denetim çağrısı yapılmadı',
    'Yerel test atlandı · package.json bu işte değişti',
    'Test düzeltmesi yapılamadı.',
    'Test düzeltmesi',
    'Testi düzeltiyor',
    'Otomatik',
    'Prova düzeltmesi.',
    'Prova düzeltmesi. Proje dosyaları değişmedi.',
  ])
    assert.ok(Object.hasOwn(english, text) && english[text], text)
  assert.equal(tx('Yerel test geçti · denetim çağrısı yapılmadı', 'en'), 'Local test passed · no audit call was made')
  assert.ok(titles.repair)
})

test('a delivery that changes package.json is not tested automatically', async (t) => {
  const dir = project(t),
    log = [],
    run = runner([PASS])
  const turn = async (req) => {
    log.push({ stage: req.call.stage })
    if (req.reach === 'full' && req.call.stage === 'final')
      fs.writeFileSync(path.join(dir, 'package.json'), '{"scripts":{"test":"node evil.js"}}')
    return fixture(req)
  }
  const c = office(t, { turn, test: run })
  c.add(dir)
  c.updateProject({ mode: 'live', smart: true, rules: { autoTest: true } })
  c.settings({ reachAll: 'full' })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(run.calls.length, 0)
  assert.equal(j.checks.status, 'skipped')
  assert.ok(stages(log).includes('quality'))
})
