// PAO-22E: fixes for the independent review of PAO-22D (docs/karar-PAO-22D.md).
// No real model and no real test process: options.test, fake workers and
// hand-made ledger rows only. Each case failed before its fix.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { office, fixture, finish, temp, agent, after, opts } from './helpers.mjs'
import { Repository } from '../lib/repository.mjs'
import { localChecks } from '../lib/efficiency.mjs'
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
import { OfficeError } from '../lib/capacity.mjs'
import { rules } from '../lib/catalog.mjs'
import { tx } from '../lib/i18n.mjs'
import english from '../lib/en.mjs'

const here = fileURLToPath(new URL('../', import.meta.url))
const DAY = 86400000
const now = new Date(2026, 11, 20, 10, 20, 0).getTime()
const C = (status, o = {}) => ({ auto: true, status, repaired: false, skippedQuality: false, ...o })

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
const record = (id, patch = {}) => ({ job: id, ...signals({ ...delivered, id, ...patch }) })
const routeCall = (run, stage, meter = { total: 1000, source: 'reported' }, o = {}) => ({
  project: 'p',
  mode: 'live',
  run,
  stage,
  pool: author.pool,
  model: author.model,
  effort: author.effort,
  at: now - DAY,
  finished: now - DAY + 500,
  outcome: 'ok',
  ...(meter ? { meter } : {}),
  ...o,
})
function profiles(records, extra = []) {
  return buildProfiles([...records.map(({ job }) => routeCall(job, 'final')), ...extra], records, 'p', now)
}

// ---------- 4.1 ----------
test('4.1: a branch draft merged by the manager final is not rework', () => {
  const merged = {
    ...delivered,
    files: [file(1, checker, { stage: 'branch' }), file(2, author, { applied: true })],
    quality: { ...delivered.quality, checkedIds: [2] },
  }
  assert.deepEqual([firstOf(merged).delivered, firstOf(merged).firstTime], [1, 1])
  // Another model's version applied instead, even when it came first.
  const earlier = { ...delivered, files: [file(1, checker, { stage: 'branch', applied: true }), file(2, author)] }
  assert.equal(firstOf(earlier).firstTime, 0)
  // The owner edits the deliverer's own version.
  const edited = {
    ...delivered,
    files: [file(1), { id: 2, name: 'plan.js', from: 'owner', editedFrom: 1, applied: true }],
  }
  assert.equal(firstOf(edited).firstTime, 0)
  // The owner edits a branch file the deliverer never wrote: not its rework.
  const other = {
    ...merged,
    files: [
      ...merged.files,
      { id: 3, name: 'notes.md', from: checker.id, stage: 'branch', route: checker },
      { id: 4, name: 'notes.md', from: 'owner', editedFrom: 3, applied: true },
    ],
  }
  assert.equal(firstOf(other).firstTime, 1)
})

// ---------- 4.2 ----------
test('4.2: a recorded repair call or a failed local test is no first-time success', () => {
  const failedRepair = routeCall('b', 'repair', null, { outcome: 'provider' })
  const p = profiles([record('a'), record('b'), record('c')], [failedRepair])
  assert.deepEqual(firstTimeShare(routeProfile(p, author)), { ok: 2, total: 3, rate: (100 * 2) / 3 })
  assert.equal(firstOf({ ...delivered, checks: C('failed') }).firstTime, 0)
  // An index row written with an older rule still loses the first-time mark.
  const old = { ...record('d'), checks: C('failed') }
  const q = profiles([record('a'), old])
  assert.deepEqual(firstTimeShare(routeProfile(q, author)), { ok: 1, total: 2, rate: null })
})

const LOW = 'Yeni özellik ekle: sayaç'
const FAIL = { code: 1, output: 'Ran 3 tests in 0.01s\nFAILED (failures=1)' }
function liveOffice(t, turnFor) {
  const dir = temp(t)
  fs.writeFileSync(path.join(dir, 'test_app.py'), '# local test')
  fs.writeFileSync(path.join(dir, 'app.py'), 'print(0)')
  const run = async (d, spec) => ({ command: spec.command, at: Date.now(), ...FAIL })
  const c = office(t, {
    turn: async (req) => {
      if (req.reach === 'full' && req.call.stage === 'final') fs.writeFileSync(path.join(dir, 'app.py'), 'print(1)')
      if (req.reach === 'full' && turnFor?.[req.call.stage]) await turnFor[req.call.stage](dir)
      return fixture(req)
    },
    test: run,
  })
  c.add(dir)
  c.updateProject({ mode: 'live', smart: true, rules: { autoTest: true } })
  c.settings({ reachAll: 'full' })
  return c
}
test('4.2: the full flow: a repair call that failed after writing is no first-time success', async (t) => {
  const c = liveOffice(t, {
    repair: (dir) => {
      fs.writeFileSync(path.join(dir, 'app.py'), 'print(2)')
      throw new OfficeError('provider', 'broke after writing')
    },
  })
  const id = c.newRun({ request: LOW })
  const j = await finish(c, id)
  assert.equal(j.status, 'review', j.problem)
  assert.equal(j.checks.repaired, false)
  assert.notEqual(j.checks.status, 'failed')
  assert.ok(c.book.calls.some((x) => x.run === id && x.stage === 'repair' && x.outcome !== 'ok'))
  c.command({ op: 'accept', id, acknowledge: true })
  const route = [...c.profiles(c.current).routes.values()].find((r) => r.delivered > 0)
  assert.deepEqual(firstTimeShare(route), { ok: 0, total: 1, rate: null })
})

// ---------- 4.3 ----------
const finalRow = (c, id) =>
  JSON.parse(c.repo.db.prepare('SELECT data FROM workSignals WHERE job=?').get(id).data).rows.find(
    (r) => r.stage === 'final',
  )
test('4.3: an undecided delivery is out of the denominator; the reopen command counts it as rework', async (t) => {
  const c = office(t)
  c.updateProject({ mode: 'live' })
  const id = c.newRun({ request: 'Prepare release notes', rehearseLimit: false })
  const j = await finish(c, id)
  assert.equal(j.status, 'review', j.problem)
  assert.equal(j.mode, 'live')
  assert.ok(j.final && !j.direct)
  assert.equal(finalRow(c, id).delivered, 0)
  c.command({ op: 'accept', id, acknowledge: true })
  assert.equal(finalRow(c, id).delivered, 1)
  c.command({ op: 'reopen', id })
  assert.equal(c.getJob(id).status, 'review')
  assert.deepEqual([finalRow(c, id).delivered, finalRow(c, id).firstTime], [1, 0])
  assert.equal(firstOf({ ...delivered, status: 'review', accepted: undefined }).delivered, 0)
})

// ---------- 5.1 ----------
test('5.1: repair tokens count per accepted task; routing scores stay the same', () => {
  const records = [record('a'), record('b')]
  const measured = profiles(records, [routeCall('a', 'repair', { total: 600, source: 'reported' })])
  assert.deepEqual(acceptedTokens(routeProfile(measured, author)), { tokens: 1300, atLeast: false })
  const unmeasured = profiles(records, [routeCall('a', 'repair', null)])
  assert.deepEqual(acceptedTokens(routeProfile(unmeasured, author)), { tokens: 1000, atLeast: true })
  const estimated = profiles(records, [routeCall('a', 'repair', { total: 600, source: 'estimated' })])
  assert.deepEqual(acceptedTokens(routeProfile(estimated, author)), { tokens: 1000, atLeast: true })
  // A running repair call is not a receipt yet.
  const busy = profiles(records, [routeCall('a', 'repair', null, { busy: true, outcome: undefined })])
  assert.deepEqual(acceptedTokens(routeProfile(busy, author)), { tokens: 1000, atLeast: false })
  // Routing: the same scores, calls and tokens with or without repair calls.
  const many = ['a', 'b', 'c', 'd'].map((id) => record(id))
  const extra = many.map(({ job }) => routeCall(job, 'repair', { total: 5000, source: 'reported' }))
  const plain = profiles(many),
    repaired = profiles(many, extra)
  const a = trackFor(plain, 'p', author, 'code please', 'final'),
    b = trackFor(repaired, 'p', author, 'code please', 'final')
  assert.deepEqual([a.points, a.confidence], [b.points, b.confidence])
  for (const k of ['calls', 'reported', 'tokens', 'unmetered'])
    assert.equal(routeProfile(repaired, author)[k], routeProfile(plain, author)[k], k)
  const x = { projectId: 'p', request: 'code please', id: 'w', team: [author, checker], rules: { ...rules, benchmarks: false }, mode: 'live' }
  const order = (p) => rank({ ...opts(now), profiles: p }, x, { stage: 'final' }).map((r) => [r.agent.id, r.learned?.points])
  assert.deepEqual(order(repaired), order(plain))
})

// ---------- 5.2 ----------
test('5.2: a delivery with a later revision task is not accepted; its tokens stay', () => {
  const revision = { job: 'rev', domain: 'code', rows: [], checks: null, revisionOf: 'c' }
  const p = profiles([record('a'), record('b'), record('c'), revision])
  // Four measured calls (the revision task's own call included) over two accepted tasks.
  assert.deepEqual(acceptedTokens(routeProfile(p, author)), { tokens: 2000, atLeast: false })
  assert.equal(routeProfile(p, author).accepted, 3)
  const only = profiles([record('c'), revision])
  assert.equal(acceptedTokens(routeProfile(only, author)), null)
})

// ---------- 3.1 and 1.2 ----------
const audit = (run, total, o = {}) => ({ run, stage: 'quality', outcome: 'ok', meter: { source: 'reported', total }, ...o })
test('3.1: failed and zero-token audit calls are no estimate basis; skipped ≥ 2 multiplies', () => {
  const lc = localChecks()
  for (const [i, n] of [100, 200, 300].entries()) lc.record(audit('q' + i, n))
  lc.record(audit('f1', 9000, { outcome: 'provider' }))
  lc.record(audit('f2', 9000, { outcome: 'network' }))
  lc.record({ run: 's1' })
  lc.record({ run: 's2' })
  const skip = C('passed', { skippedQuality: true })
  const out = lc.result(() => new Map([['s1', skip], ['s2', skip]]))
  assert.equal(out.skippedQuality, 2)
  assert.equal(out.auditSamples, 3)
  assert.equal(out.estimate, 400)
  const zero = localChecks()
  for (const run of ['z1', 'z2', 'z3']) zero.record(audit(run, 0))
  zero.record({ run: 's1' })
  const none = zero.result(() => new Map([['s1', skip]]))
  assert.equal(none.auditSamples, 0)
  assert.equal(none.estimate, null)
})
test('1.2: a running call does not count its job', () => {
  const lc = localChecks()
  lc.record({ run: 'b', busy: true })
  lc.record(audit('b', 500, { busy: true }))
  const out = lc.result(() => new Map([['b', C('passed')]]))
  assert.deepEqual([out.jobs, out.firstPass, out.auditSamples], [0, 0, 0])
})

// ---------- 1.1 / 10.1 ----------
function make(t) {
  const r = new Repository(temp(t))
  after(t, () => {
    if (r.db.isOpen) r.close()
  })
  return r
}
function job(r, id, extra = {}, created = Date.now() - 7000) {
  const j = {
    id,
    projectId: 'p',
    mode: 'live',
    created,
    request: 'x',
    team: [],
    files: [],
    events: [],
    status: 'review',
    checks: C('passed', { repaired: true }),
    ...extra,
  }
  r.db
    .prepare('INSERT INTO jobs(id, project, created, status, title, mode, steps, data) VALUES(?,?,?,?,?,?,?,?)')
    .run(id, 'p', created, j.status, 'Item', 'live', 2, JSON.stringify(j))
  r.performance.save(j)
  // As an earlier version wrote it: no "checks" key.
  r.db.prepare('UPDATE workSignals SET data=? WHERE job=?').run(JSON.stringify({ domain: 'code', rows: [] }), id)
  return j
}
const indexed = (r, id) => 'checks' in JSON.parse(r.db.prepare('SELECT data FROM workSignals WHERE job=?').get(id).data)
const oldRow = (r, id) =>
  r.db.prepare('UPDATE workSignals SET data=? WHERE job=?').run(JSON.stringify({ domain: 'code', rows: [] }), id)

test('10.1: the rebuild runs once; a second start neither rescans nor rewrites, a broken row is read once', (t) => {
  const r = make(t)
  job(r, 'k')
  r.db
    .prepare('INSERT INTO jobs(id, project, created, status, title, mode, steps, data) VALUES(?,?,?,?,?,?,?,?)')
    .run('broken', 'p', Date.now(), 'review', 'Item', 'live', 2, '{not json')
  assert.doesNotThrow(() => new PerformanceIndex(r.db))
  assert.equal(indexed(r, 'k'), true)
  const top = r.db.prepare('SELECT max(rowid) n FROM jobs').get().n
  assert.equal(r.db.prepare("SELECT value FROM workSignalsMeta WHERE key='checks'").get().value, top)
  oldRow(r, 'k')
  new PerformanceIndex(r.db)
  assert.equal(indexed(r, 'k'), false)
})
test('10.1: the rebuild is bounded per start and continues on the next one', (t) => {
  const r = make(t)
  const ids = ['a', 'b', 'c', 'd', 'e']
  ids.forEach((id) => job(r, id))
  const count = () => ids.filter((id) => indexed(r, id)).length
  new PerformanceIndex(r.db, { backfill: 2 })
  assert.equal(count(), 2)
  new PerformanceIndex(r.db, { backfill: 2 })
  assert.equal(count(), 4)
  new PerformanceIndex(r.db, { backfill: 2 })
  assert.equal(count(), 5)
})
test('10.1: the 31-day window is created or finished', (t) => {
  const r = make(t)
  const old = Date.now() - 40 * DAY
  job(r, 'finishedLately', { finished: Date.now() - 2 * DAY }, old)
  job(r, 'stillOld', {}, old)
  new PerformanceIndex(r.db)
  assert.equal(indexed(r, 'finishedLately'), true)
  assert.equal(indexed(r, 'stillOld'), false)
})
test('10.1: the analysis text names the 31-day limit in Turkish and English', () => {
  const text = 'Bu ölçümden önceki işlerden yalnız son 31 günde açılan ya da biten işler kartta görünür.'
  assert.ok(Object.hasOwn(english, text) && english[text] !== text)
  assert.notEqual(tx(text, 'en'), text)
  assert.ok(fs.readFileSync(path.join(here, 'renderer/analytics.jsx'), 'utf8').includes(text))
})
