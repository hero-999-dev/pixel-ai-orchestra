// docs/karar-PAO-22D.md: "Verimlilik ölçümü". No real model and no real test
// process: options.test, fake workers and hand-made ledger rows only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import { office, fixture, finish, temp, agent, after, opts } from './helpers.mjs'
import { Repository } from '../lib/repository.mjs'
import { analytics, csvReport } from '../lib/analytics.mjs'
import { cleanChecks, localChecks } from '../lib/efficiency.mjs'
import {
  signals,
  buildProfiles,
  routeProfile,
  trackFor,
  firstTimeShare,
  acceptedTokens,
  PerformanceIndex,
} from '../lib/performance.mjs'
import { rank } from '../lib/capacity.mjs'
import { blankBook, settle } from '../lib/capacity.mjs'
import { modelPool, quotaPool, rules } from '../lib/catalog.mjs'
import { tx } from '../lib/i18n.mjs'
import english from '../lib/en.mjs'

const here = fileURLToPath(new URL('../', import.meta.url))
const now = new Date(2026, 11, 20, 10, 20, 0).getTime()
const projects = [{ id: 'p', name: 'Pomo' }]

// ---------- ledger fixtures ----------
function make(t) {
  const r = new Repository(temp(t))
  after(t, () => {
    if (r.db.isOpen) r.close()
  })
  return r
}
function call(id, run, tokens, p = {}) {
  const a = agent(id)
  const t = {
    id: run + '-' + Math.random().toString(36).slice(2),
    agent: id,
    run,
    thread: run,
    mode: 'live',
    project: 'p',
    pool: a.pool,
    model: a.model,
    scope: modelPool(a),
    quotaPool: quotaPool(a),
    label: a.name,
    look: a.look,
    stage: 'final',
    at: now - 6000,
    ...p,
  }
  settle({ now: t.at + 200 }, t, { in: Math.floor(tokens * 0.7), out: tokens - Math.floor(tokens * 0.7) })
  if (p.estimated) t.meter = { ...t.meter, source: 'estimated' }
  return t
}
// One live job row plus its performance index entry, as the app writes it.
function job(r, id, checks, extra = {}) {
  const j = {
    id,
    projectId: 'p',
    mode: 'live',
    created: now - 7000,
    request: 'REQUEST_CANARY ' + id,
    team: [],
    files: [],
    events: [],
    status: 'review',
    ...(checks === undefined ? {} : { checks }),
    ...extra,
  }
  r.db
    .prepare('INSERT INTO jobs(id, project, created, status, title, mode, steps, data) VALUES(?,?,?,?,?,?,?,?)')
    .run(id, 'p', j.created, j.status, 'Item', 'live', 2, JSON.stringify(j))
  r.performance.save(j)
  return j
}
const C = (status, o = {}) => ({ auto: true, status, repaired: false, skippedQuality: false, ...o })
function scenario(t) {
  const r = make(t)
  job(r, 'r1', C('passed', { skippedQuality: true }))
  job(r, 'r2', C('passed', { repaired: true }))
  job(r, 'r3', C('failed'))
  job(r, 'r4', C('skipped', { auto: false }))
  job(r, 'r5', C('stale', { repaired: true }))
  job(r, 'r6', C('none', { auto: false }))
  job(r, 'r7') // an older job, no j.checks
  job(r, 'r8', C('empty'))
  job(r, 'r9', C('error', { auto: false }))
  const calls = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8', 'r9'].map((run) => call('mistral', run, 100))
  return { r, calls }
}
const save = (r, calls) => r.saveBook({ ...blankBook(), calls })
const get = (r, q = {}) => analytics(r.ledger, projects, q, now)

// ---------- rule 1 ----------
test('rule 1: the local check card counts jobs once per period and filter', (t) => {
  const { r, calls } = scenario(t)
  // A second call of the same job does not count it twice.
  calls.push(call('mistral', 'r1', 50, { stage: 'quality' }))
  // Outside the period: a job from last year.
  job(r, 'old', C('passed'))
  calls.push(call('mistral', 'old', 50, { at: now - 400 * 86400000 }))
  // Another subscription, filtered out below.
  job(r, 'other', C('failed'))
  calls.push(call('astra', 'other', 80))
  save(r, calls)
  const c = get(r).localChecks
  assert.deepEqual(
    [c.jobs, c.ran, c.firstPass, c.repairedPass, c.failed, c.noEvidence, c.skippedQuality],
    [8, 6, 1, 1, 2, 4, 1],
  )
  const only = get(r, { filter: { pool: 'mistral' } }).localChecks
  assert.deepEqual([only.jobs, only.failed], [7, 1])
  assert.equal(get(r, { period: 'all' }).localChecks.jobs, 9)
})

test('rule 1: four no-evidence codes collapse into a single count', () => {
  const lc = localChecks()
  const codes = ['stale', 'empty', 'error', 'skipped']
  codes.forEach((s) => lc.record({ run: s }))
  const out = lc.result(() => new Map(codes.map((s) => [s, C(s)])))
  assert.equal(out.noEvidence, 4)
  assert.equal(out.firstPass + out.repairedPass + out.failed, 0)
  assert.equal(Object.keys(out).some((k) => codes.includes(k)), false)
})

// ---------- rule 2 ----------
test('rule 2: only fixed codes and booleans survive from j.checks', () => {
  assert.deepEqual(cleanChecks({ auto: 'yes', status: 'passed', repaired: 1, skippedQuality: true, output: 'x' }), {
    auto: false,
    status: 'passed',
    repaired: false,
    skippedQuality: true,
  })
  for (const bad of [null, undefined, 'passed', {}, { status: 'OK; rm -rf' }, { status: 'Passed' }])
    assert.equal(cleanChecks(bad), null)
  const s = signals({
    id: 'x',
    request: 'REQUEST_CANARY',
    team: [],
    files: [],
    checks: { ...C('failed'), output: 'OUTPUT_CANARY', command: 'npm test', files: ['app.py'] },
  })
  assert.deepEqual(s.checks, C('failed'))
  assert.doesNotMatch(JSON.stringify(s), /CANARY|npm test|app\.py/)
})

function testProject(t) {
  const dir = temp(t)
  fs.writeFileSync(path.join(dir, 'test_app.py'), '# local test')
  fs.writeFileSync(path.join(dir, 'app.py'), 'print(0)')
  return dir
}
function runner(results) {
  const calls = []
  const run = async (dir, spec) => {
    const r = results[Math.min(calls.length, results.length - 1)]
    calls.push({ dir, spec })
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
function liveOffice(t, results, request) {
  const dir = testProject(t)
  const c = office(t, {
    turn: async (req) => {
      if (req.reach === 'full' && ['final', 'branch', 'chat', 'repair'].includes(req.call.stage))
        fs.writeFileSync(path.join(dir, 'app.py'), 'print(1) # BODY_CANARY ' + req.call.stage)
      return written(req)
    },
    test: runner(results),
  })
  c.add(dir)
  c.updateProject({ mode: 'live', smart: true, rules: { autoTest: true } })
  c.settings({ reachAll: 'full' })
  return { c, id: c.newRun({ request }) }
}
const OUTPUT = 'Ran 3 tests in 0.01s\nOUTPUT_CANARY\nOK'

test('rule 2: analytics and CSV of a real auto-tested job carry no output, command, file or request', async (t) => {
  const { c, id } = liveOffice(t, [{ code: 0, output: OUTPUT }], 'Yeni özellik ekle: sayaç REQUEST_CANARY')
  const j = await finish(c, id)
  assert.equal(j.checks.auto, true, j.problem)
  assert.equal(j.checks.skippedQuality, true)
  const names = c.projects.map((p) => ({ id: p.id, name: p.name, kind: p.kind }))
  const view = analytics(c.ledger, names, {}, Date.now())
  assert.equal(view.localChecks.ran, 1)
  assert.equal(view.localChecks.jobs, 1)
  const csv = csvReport(c.ledger, names, {}, Date.now())
  assert.ok(csv.includes('"local_check","local_check_auto","local_check_repaired","quality_skipped"'))
  assert.match(csv, new RegExp('"' + j.checks.status + '","true","false","' + j.checks.skippedQuality + '"'))
  const signalsRow = c.repo.db.prepare('SELECT data FROM workSignals WHERE job=?').get(id).data
  for (const text of [JSON.stringify(view.localChecks), csv, signalsRow]) {
    assert.doesNotMatch(text, /OUTPUT_CANARY|BODY_CANARY|REQUEST_CANARY|app\.py|test_app|unittest|pytest/)
    assert.equal(text.includes(j.test.command), false)
  }
})

// ---------- rule 3 ----------
test('rule 3: a skipped audit is a count; tokens only from 3+ measured audits in the same selection', (t) => {
  const { r, calls } = scenario(t)
  calls.push(call('astra', 'r2', 100, { stage: 'quality' }), call('astra', 'r3', 300, { stage: 'quality' }))
  calls.push(call('astra', 'r4', 9000, { stage: 'quality', estimated: true }))
  save(r, calls)
  let c = get(r).localChecks
  assert.equal(c.skippedQuality, 1)
  assert.equal(c.auditSamples, 2)
  assert.equal(c.estimate, null)
  save(r, [...calls, call('astra', 'r5', 200, { stage: 'quality' })])
  c = get(r).localChecks
  assert.equal(c.auditSamples, 3)
  assert.equal(c.estimate, 200)
  // The same filter: without quality calls there is no measurement.
  assert.equal(get(r, { filter: { stage: 'final' } }).localChecks.estimate, null)
  assert.equal(get(r, { filter: { pool: 'mistral' } }).localChecks.estimate, null)
  // No skipped audit: no token value at all.
  const lc = localChecks()
  for (const n of [10, 20, 30]) lc.record({ run: 'a', stage: 'quality', meter: { source: 'reported', total: n } })
  assert.equal(lc.result(() => new Map([['a', C('passed')]])).estimate, null)
})

// ---------- rules 4 and 5 ----------
const author = { ...agent('opus'), effort: 'medium' }
const checker = agent('vibeGlm')
const file = (id, route = author, o = {}) => ({ id, name: 'plan.js', from: route.id, stage: 'final', route, ...o })
const delivered = {
  id: 'j',
  team: [author, checker],
  request: 'code please',
  final: { agent: author.id, route: author },
  files: [file(1, author, { applied: true })],
  accepted: 32,
  status: 'done',
  quality: { agent: checker.id, checkedIds: [1], verdict: 'pass' },
}
const firstOf = (j) => signals(j).rows.find((r) => r.stage === 'final')

test('rule 4: first-time success excludes repair calls, rework and any revise verdict', () => {
  assert.deepEqual([firstOf(delivered).delivered, firstOf(delivered).firstTime], [1, 1])
  const cases = {
    repaired: { checks: C('passed', { repaired: true }) },
    revise: { quality: { ...delivered.quality, verdict: 'revise' } },
    earlierRevise: { auditHistory: [{ agent: checker.id, verdict: 'revise', stale: true }] },
    reopened: { reopened: 1 },
    ownerEdit: { files: [file(1), { id: 2, name: 'plan.js', from: 'owner', editedFrom: 1, applied: true }] },
    replaced: { files: [file(1), file(2, checker, { applied: true })] },
    notAccepted: { status: 'review', accepted: undefined, reopened: 1 },
  }
  for (const [name, patch] of Object.entries(cases)) {
    const row = firstOf({ ...delivered, ...patch })
    assert.equal(row.delivered, 1, name)
    assert.equal(row.firstTime, 0, name)
  }
  assert.equal(signals({ ...delivered, direct: true }).rows[0].delivered, 0)
  assert.equal(firstOf({ ...delivered, status: 'blocked' }).delivered, 0)
})

const DAY = 86400000
function profiles(records, extraCalls = []) {
  const at = now - DAY
  const calls = records.map(({ job }) => ({
    project: 'p',
    mode: 'live',
    run: job,
    stage: 'final',
    pool: author.pool,
    model: author.model,
    effort: author.effort,
    at,
    finished: at + 500,
    outcome: 'ok',
    meter: { total: 1000, source: 'reported' },
  }))
  return buildProfiles([...calls, ...extraCalls], records, 'p', now)
}
const record = (id, patch = {}) => ({ job: id, ...signals({ ...delivered, id, ...patch }) })

test('rule 4: a later revision task is rework; below 3 deliveries only counts are shown', () => {
  const two = profiles([record('a'), record('b', { status: 'review', accepted: undefined, reopened: 1 })])
  assert.deepEqual(firstTimeShare(routeProfile(two, author)), { ok: 1, total: 2, rate: null })
  const three = profiles([record('a'), record('b'), record('c')])
  assert.deepEqual(firstTimeShare(routeProfile(three, author)), { ok: 3, total: 3, rate: 100 })
  const revision = { job: 'rev', domain: 'code', rows: [], checks: null, revisionOf: 'b' }
  const revised = profiles([record('a'), record('b'), record('c'), revision])
  assert.deepEqual(firstTimeShare(routeProfile(revised, author)), { ok: 2, total: 3, rate: (100 * 2) / 3 })
  assert.equal(firstTimeShare({ delivered: 0 }), null)
  assert.equal(firstTimeShare(null), null)
})

test('rule 5: tokens per accepted delivery, "at least" with unmeasured calls, nothing without acceptance', () => {
  const p = profiles([record('a'), record('b'), record('c', { status: 'review', accepted: undefined })])
  assert.deepEqual(acceptedTokens(routeProfile(p, author)), { tokens: 1500, atLeast: false })
  const unmeasured = {
    project: 'p',
    mode: 'live',
    run: 'a',
    stage: 'final',
    pool: author.pool,
    model: author.model,
    effort: author.effort,
    at: now - DAY,
    outcome: 'ok',
  }
  const partial = profiles([record('a'), record('b')], [unmeasured])
  assert.deepEqual(acceptedTokens(routeProfile(partial, author)), { tokens: 1000, atLeast: true })
  assert.equal(acceptedTokens(routeProfile(profiles([record('x', { status: 'review', accepted: undefined })]), author)), null)
  // Unknown usage is not zero: accepted work without a single measured call.
  assert.deepEqual(acceptedTokens({ accepted: 2, reported: 0, tokens: 0, unmetered: 4 }), { tokens: null, atLeast: false })
})

// ---------- rule 6 ----------
test('rule 6: rehearsal analytics never show live check numbers', (t) => {
  const { r, calls } = scenario(t)
  save(r, [...calls, ...calls.map((x) => ({ ...x, id: x.id + '-demo', mode: 'demo' }))])
  assert.equal(get(r).localChecks.jobs, 7)
  const demo = get(r, { mode: 'demo' }).localChecks
  assert.equal(demo.jobs, 0)
  assert.doesNotMatch(csvReport(r.ledger, projects, { mode: 'demo' }, now), /"passed"|"failed"/)
  // Demo jobs are never indexed at all.
  r.performance.save({ id: 'd', projectId: 'p', mode: 'demo', created: now, checks: C('passed') })
  assert.equal(r.db.prepare("SELECT count(*) n FROM workSignals WHERE job='d'").get().n, 0)
})

// ---------- rule 7 ----------
test('rule 7: the new tallies change no routing score', () => {
  const records = ['a', 'b', 'c', 'd'].map((id, i) => record(id, i % 2 ? { reopened: 1 } : {}))
  const stripped = records.map((x) => ({
    ...x,
    checks: undefined,
    rows: x.rows.map(({ delivered, firstTime, ...rest }) => rest),
  }))
  const a = trackFor(profiles(records), 'p', author, 'code please', 'final')
  const b = trackFor(profiles(stripped), 'p', author, 'code please', 'final')
  assert.equal(a.points, b.points)
  assert.equal(a.confidence, b.confidence)
  const x = { projectId: 'p', request: 'code please', id: 'w', team: [author, checker], rules: { ...rules, benchmarks: false }, mode: 'live' }
  const order = (p) => rank({ ...opts(now), profiles: p }, x, { stage: 'final' }).map((r) => [r.agent.id, r.learned?.points])
  assert.deepEqual(order(profiles(records)), order(profiles(stripped)))
})

// ---------- rule 8 ----------
test('rule 8: existing card numbers stay the same with or without check codes', (t) => {
  const r = make(t)
  const calls = ['s1', 's2', 's3'].map((run, i) => call('mistral', run, 100 * (i + 1), { stage: i ? 'quality' : 'final' }))
  save(r, calls)
  const before = get(r)
  job(r, 's1', C('passed', { skippedQuality: true }))
  job(r, 's2', C('failed'))
  const later = get(r)
  assert.deepEqual(later.performance, before.performance)
  assert.deepEqual(later.total, before.total)
  assert.equal(later.localChecks.jobs, 2)
})

// ---------- rule 9 ----------
const texts = [
  'Yerel kontrol',
  'Henüz yerel kontrol kaydı yok.',
  'İlk koşuda geçti',
  'Düzeltmeyle geçti',
  'Test kaldı',
  'Kanıt yok',
  'Denetim çağrısı atlandı',
  'Yerel kontrol: bayat, boş, çalıştırılamayan ya da atlanan test kanıt sayılmaz. Atlanan denetimin token karşılığı, aynı seçimde ölçülmüş en az üç denetim çağrısının ortancasıyla tahmin edilir.',
  'İlk seferde kabul',
  'Kabul edilen iş başına token',
  'en az',
  'İlk seferde kabul: test düzeltmesi, yeniden çalışma ve "Düzeltme gerekiyor" kararı olmadan onaylanan teslimler. Üçten az teslimde oran yerine sayılar gösterilir. Kabul başına token yalnız bildirilen tokenları kullanır; ölçümsüz çağrı varsa "en az" yazılır. Bu sayılar model seçimini etkilemez.',
]
test('rule 9: every new text exists in Turkish source and English', () => {
  for (const text of texts) {
    assert.ok(Object.hasOwn(english, text) && english[text] && english[text] !== text, text)
    assert.notEqual(tx(text, 'en'), text)
  }
  const sources = ['renderer/analytics.jsx', 'renderer/smart.jsx'].map((f) => fs.readFileSync(path.join(here, f), 'utf8')).join('\n')
  for (const text of texts) assert.ok(sources.includes(text), text)
})

function renderer(t) {
  const dir = temp(t)
  const stub = path.join(dir, 'stage-stub.mjs')
  fs.writeFileSync(
    stub,
    'export const tones = Array.from({ length: 12 }, () => "#64d5af"); export function paintPortrait() {} export function paintTerminal() {} export function pixelStack() { return [] } export class PixelStage { dispose() {} }\n',
  )
  const source = `import { renderToStaticMarkup } from 'react-dom/server'
import { LocalChecks } from './renderer/analytics.jsx'
import { performanceRows } from './renderer/smart.jsx'
import { setLanguage } from './lib/i18n.mjs'
export function card(c, ui) { setLanguage(ui); return renderToStaticMarkup(<LocalChecks c={c} />) }
export function rows(data, ui) { setLanguage(ui); return performanceRows(data) }
`
  const outfile = path.join(dir, 'render.cjs')
  buildSync({
    stdin: { contents: source, resolveDir: here, loader: 'jsx' },
    format: 'cjs',
    platform: 'node',
    bundle: true,
    target: 'node24',
    outfile,
    alias: { 'pomo-stage': stub },
    loader: { '.css': 'empty' },
    jsx: 'automatic',
    external: ['./pdf.min.mjs'],
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  return createRequire(import.meta.url)(outfile)
}
test('rule 9: the card and the performance rows render in both languages with existing components', (t) => {
  const { card, rows } = renderer(t)
  const c = { jobs: 4, ran: 3, firstPass: 1, repairedPass: 1, failed: 1, noEvidence: 1, skippedQuality: 2, estimate: null }
  const tr = card(c, 'tr')
  assert.match(tr, /class="effgroup audit"/)
  assert.match(tr, /Yerel kontrol.*İlk koşuda geçti · 1.*Düzeltmeyle geçti · 1.*Test kaldı · 1.*Kanıt yok · 1.*Denetim çağrısı atlandı · 2.*Ölçüm yok/)
  assert.match(card({ ...c, estimate: 4000 }, 'tr'), /tahmini/)
  const en = card({ ...c, estimate: 4000 }, 'en')
  assert.match(en, /Local check.*Passed on the first run · 1.*Passed after a repair · 1.*Test failed · 1.*No evidence · 1.*Audit call skipped · 2.*4,000 tokens · estimated/)
  assert.doesNotMatch(card({ ...c, skippedQuality: 0 }, 'en'), /estimated|No reading/)
  const two = { delivered: 2, firstTime: 1, accepted: 1, reported: 2, tokens: 900, unmetered: 1 }
  assert.deepEqual(rows(two, 'tr'), [['İlk seferde kabul', '1 / 2'], ['Kabul edilen iş başına token', 'en az 900']])
  assert.deepEqual(rows({ ...two, delivered: 4, unmetered: 0 }, 'en'), [
    ['Accepted first time', '25% · 1 / 4'],
    ['Tokens per accepted task', '900'],
  ])
  assert.deepEqual(rows({ ...two, accepted: 0 }, 'en').map((r) => r[0]), ['Accepted first time'])
  assert.deepEqual(rows(null, 'tr'), [])
})

// ---------- rule 10 ----------
test('rule 10: older records without j.checks show the empty card and no error', (t) => {
  const { card } = renderer(t)
  const r = make(t)
  job(r, 'legacy') // no checks field
  // A signals row written by an earlier version has no "checks" key at all.
  r.db.prepare('UPDATE workSignals SET data=? WHERE job=?').run(JSON.stringify({ domain: 'code', rows: [] }), 'legacy')
  save(r, [call('mistral', 'legacy', 100)])
  const c = get(r).localChecks
  assert.equal(c.jobs, 0)
  assert.match(card(c, 'tr'), /Henüz yerel kontrol kaydı yok\./)
  assert.match(card(c, 'en'), /No local check records yet\./)
  assert.match(card(undefined, 'en'), /No local check records yet\./)
  assert.doesNotThrow(() => csvReport(r.ledger, projects, {}, now))
  // A reader without the performance index, as an old database would be.
  const bare = Object.create(r.ledger)
  bare.checks = undefined
  assert.equal(analytics(bare, projects, {}, now).localChecks.jobs, 0)
  r.db.exec('DROP TABLE workSignals')
  const fresh = Object.create(Object.getPrototypeOf(r.ledger))
  Object.assign(fresh, { db: r.db, findTitle: r.ledger.findTitle, revision: 0 })
  assert.equal(fresh.checks(['legacy']).size, 0)
})

test('rule 10: an older index row is rebuilt once with the check codes on restart', (t) => {
  const r = make(t)
  job(r, 'k', C('passed', { repaired: true }))
  r.db.prepare('UPDATE workSignals SET data=? WHERE job=?').run(JSON.stringify({ domain: 'code', rows: [] }), 'k')
  r.db.prepare('UPDATE jobs SET created=? WHERE id=?').run(Date.now(), 'k')
  new PerformanceIndex(r.db)
  const data = JSON.parse(r.db.prepare('SELECT data FROM workSignals WHERE job=?').get('k').data)
  assert.deepEqual(data.checks, C('passed', { repaired: true }))
})

test('rule 10: the full flow records a repaired pass and the card reads it', async (t) => {
  const FAIL = { code: 1, output: 'Ran 3 tests in 0.01s\nFAILED (failures=1)' }
  const { c, id } = liveOffice(t, [FAIL, { code: 0, output: OUTPUT }], 'Yeni özellik ekle: sayaç')
  const j = await finish(c, id)
  assert.equal(j.checks.repaired, true, j.problem)
  const names = c.projects.map((p) => ({ id: p.id, name: p.name, kind: p.kind }))
  const view = analytics(c.ledger, names, {}, Date.now()).localChecks
  assert.equal(view.jobs, 1)
  assert.equal(view.ran, 1)
  assert.equal(j.checks.status, "passed")
  assert.equal(view.repairedPass, 1)
  assert.equal(view.firstPass + view.failed + view.noEvidence, 0)
})
