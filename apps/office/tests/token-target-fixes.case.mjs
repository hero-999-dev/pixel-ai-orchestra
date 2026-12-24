// PAO-23B: fixes for the review of PAO-23A (docs/karar-PAO-23A.md). No real
// model: fake workers (fixture), hand-made ledger rows and server-side rendering.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import { office, finish, temp, agent, fixture, after } from './helpers.mjs'
import { Repository } from '../lib/repository.mjs'
import { analytics } from '../lib/analytics.mjs'
import { blankBook, settle } from '../lib/capacity.mjs'
import { modelPool, quotaPool } from '../lib/catalog.mjs'
import { jobTokens, jobCalls, markTargetCrossing, classifyJob, planTarget } from '../lib/token-target.mjs'
import { setLanguage } from '../lib/i18n.mjs'

const here = fileURLToPath(new URL('../', import.meta.url))
const DAY = 86400000
const now = new Date(2026, 11, 20, 10, 20, 0).getTime()
const projects = [{ id: 'p', name: 'Pomo' }]

let serial = 0
function call(run, tokens, p = {}) {
  const a = agent('mistral')
  const t = {
    id: run + '-' + ++serial,
    agent: 'mistral',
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
  settle({ now: t.at + 200 }, t, tokens == null ? undefined : { in: tokens - 100, out: 100 }, null, '', 'ok')
  if (p.source) t.meter = { ...t.meter, source: p.source }
  return t
}
function make(t) {
  const r = new Repository(temp(t))
  after(t, () => {
    if (r.db.isOpen) r.close()
  })
  return r
}
function job(r, id, extra = {}) {
  const j = { id, projectId: 'p', mode: 'live', created: now - 7000, request: 'x', team: [], files: [], events: [], status: 'review', ...extra }
  r.db
    .prepare('INSERT INTO jobs(id, project, created, status, title, mode, steps, data) VALUES(?,?,?,?,?,?,?,?)')
    .run(id, 'p', j.created, j.status, 'Item', j.mode, 2, JSON.stringify(j))
}
const targetNotes = (j) => j.events.filter((e) => e.type === 'note' && /Token hedefi aşıldı|Token target exceeded/.test(e.text))
function liveOffice(t, target, extra = {}) {
  const c = office(t, extra)
  c.add(temp(t))
  c.updateProject({ mode: 'live', rules: target === undefined ? {} : { tokenTarget: target } })
  return c
}
function renderer(t) {
  const dir = temp(t)
  const stub = path.join(dir, 'stage-stub.mjs')
  fs.writeFileSync(
    stub,
    'export const tones = Array.from({ length: 12 }, () => "#64d5af"); export function paintPortrait() {} export function paintTerminal() {} export function pixelStack() { return [] } export class PixelStage { dispose() {} }\n',
  )
  const source = `import { renderToStaticMarkup } from 'react-dom/server'
import { TokenTarget } from './renderer/token-target.jsx'
import { PlanTarget } from './renderer/forecast.jsx'
import { setLanguage } from './lib/i18n.mjs'
export function line(b, ui) { setLanguage(ui); return renderToStaticMarkup(<TokenTarget b={b} />) }
export function plan(v, ui) { setLanguage(ui); return renderToStaticMarkup(<PlanTarget value={v} />) }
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
const strip = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

// ---------- item 1 ----------
test('item 1: the note uses every stored attempt of the job, not the 34-day book', () => {
  const j = { id: 'r', mode: 'live', rules: { tokenTarget: 1000 } }
  const old = [call('r', 600, { at: now - 40 * DAY }), call('r', 300, { at: now - 39 * DAY })]
  const fresh = call('r', 200)
  // The in-memory book alone (old calls outside its window) stays under the target.
  assert.equal(markTargetCrossing({ ...j }, [fresh]), null)
  // All attempts: 1.100 > 1.000.
  assert.equal(markTargetCrossing(j, jobCalls(old, [fresh], 'r')), 'Token hedefi aşıldı · 1.100 / 1.000')
  // The in-memory row wins over its stored copy (a call that has just settled).
  const busy = { ...fresh, busy: true, meter: undefined }
  assert.deepEqual(jobCalls([busy, call('x', 50)], [fresh], 'r'), [fresh])
})

test('item 1: a resumed job counts its calls that fell outside the book window', async (t) => {
  const folder = temp(t)
  const dir = temp(t)
  let n = 0,
    c
  // One large first call (2.900), then a pause; every later call is 100.
  const turn = async (r) => {
    const k = ++n
    if (k === 2 && c) c.command({ id: r.job.id, op: 'pause' })
    const out = await fixture(r)
    return { ...out, usage: k === 1 ? { in: 2800, out: 100 } : { in: 50, out: 50 } }
  }
  c = office(t, { folder, turn })
  c.add(dir)
  c.updateProject({ mode: 'live', rules: { tokenTarget: 3000 } })
  const id = c.newRun({ request: 'Sayaç ekle' })
  const first = await finish(c, id)
  assert.equal(first.status, 'paused', first.problem)
  assert.equal(targetNotes(first).length, 0)
  const before = c.ledger.attempts(id).filter((a) => a.meter?.source === 'reported')
  const old = before.reduce((s, a) => s + a.meter.total, 0)
  assert.ok(old >= 2900 && old <= 3000, String(old))
  await c.close()
  // Age the stored attempts past the 34-day window of the in-memory book.
  const repo = new Repository(folder)
  for (const row of repo.db.prepare('SELECT id, data FROM attempts WHERE run=?').all(id)) {
    const d = JSON.parse(row.data)
    const shift = (v) => (Number.isFinite(v) ? v - 40 * DAY : v)
    Object.assign(d, { at: shift(d.at), finished: shift(d.finished) })
    repo.db.prepare('UPDATE attempts SET at=?, ended=?, data=? WHERE id=?').run(d.at, d.finished ?? null, JSON.stringify(d), row.id)
  }
  repo.close()
  c = office(t, { folder, turn })
  assert.equal(c.book.calls.filter((x) => x.run === id).length, 0, 'the old calls are outside the book')
  c.command({ id, op: 'resume' })
  const j = await finish(c, id)
  const notes = targetNotes(j)
  assert.equal(notes.length, 1)
  assert.equal(j.status, 'review', j.problem)
  assert.equal(j.tokenTargetNoted.target, 3000)
  assert.ok(j.tokenTargetNoted.used > 3000)
  // The new calls alone stay under the target: only the old ones make it pass.
  const newOnly = c.ledger.attempts(id).filter((a) => a.at > Date.now() - DAY && a.meter?.source === 'reported')
  assert.ok(newOnly.length > 0)
  assert.ok(newOnly.reduce((s, a) => s + a.meter.total, 0) <= 3000)
})

// ---------- item 2 ----------
test('item 2: only review and done are finished; every other status is one "not finished" item', (t) => {
  const finished = { target: 10, over: false, unmeasured: 0 }
  assert.equal(classifyJob(finished, 'review'), 'within')
  assert.equal(classifyJob(finished, 'done'), 'within')
  for (const status of ['cancelled', 'paused', 'blocked', 'limit', 'waiting', 'planReview', 'running', 'queued', 'stopping'])
    assert.equal(classifyJob(finished, status), 'running', status)
  // Not finished wins over unmeasured; over wins over every status.
  assert.equal(classifyJob({ ...finished, unmeasured: 2 }, 'cancelled'), 'running')
  for (const status of ['cancelled', 'paused', 'blocked', 'limit', 'running', 'done'])
    assert.equal(classifyJob({ ...finished, over: true }, status), 'over', status)
  const r = make(t)
  for (const status of ['cancelled', 'paused', 'blocked', 'limit', 'waiting', 'planReview'])
    job(r, status, { status, rules: { tokenTarget: 5000 } })
  job(r, 'cancelledOver', { status: 'cancelled', rules: { tokenTarget: 1000 } })
  job(r, 'done', { status: 'done', rules: { tokenTarget: 5000 } })
  r.saveBook({
    ...blankBook(),
    calls: [
      ...['cancelled', 'paused', 'blocked', 'limit', 'waiting', 'planReview', 'done'].map((s) => call(s, 900)),
      call('cancelledOver', 1200),
    ],
  })
  assert.deepEqual(analytics(r.ledger, projects, {}, now).tokenTargets, { jobs: 8, within: 1, over: 1, unmeasured: 0, running: 6 })
})

// ---------- item 3 ----------
test('item 3: with an unmeasured or estimated call the note reads "at least"', () => {
  const j = { id: 'r', mode: 'live', rules: { tokenTarget: 1000 } }
  const text = markTargetCrossing(j, [call('r', 900), call('r', 200), call('r', 5000, { source: 'estimated' }), call('r', null)])
  assert.equal(text, 'Token hedefi aşıldı · en az 1.100 / 1.000')
  assert.deepEqual(j.tokenTargetNoted, { used: 1100, target: 1000, unmeasured: 2 })
  // Numbers only.
  for (const v of Object.values(j.tokenTargetNoted)) assert.equal(typeof v, 'number')
  const all = { id: 'r', mode: 'live', rules: { tokenTarget: 1000 } }
  assert.equal(markTargetCrossing(all, [call('r', 1100)]), 'Token hedefi aşıldı · 1.100 / 1.000')
  assert.deepEqual(all.tokenTargetNoted, { used: 1100, target: 1000 })
})

test('item 3 and 6: the note in English', async (t) => {
  try {
    setLanguage('en')
    const j = { id: 'r', mode: 'live', rules: { tokenTarget: 1000 } }
    assert.equal(markTargetCrossing(j, [call('r', 1100), call('r', null)]), 'Token target exceeded · at least 1,100 / 1,000')
  } finally {
    setLanguage('tr')
  }
  const c = liveOffice(t, 1000)
  c.settings({ ui: 'en' })
  try {
    const j = await finish(c, c.newRun({ request: 'Add a counter' }))
    const notes = targetNotes(j)
    assert.equal(notes.length, 1)
    assert.equal(notes[0].text, 'Token target exceeded · 1,400 / 1,000')
  } finally {
    setLanguage('tr')
  }
})

// ---------- item 4 ----------
test('item 4: a job with no measured call reads "unmeasured", the target stays next to it', (t) => {
  const { line } = renderer(t)
  const none = jobTokens([call('a', null, { stage: 'plan' }), call('a', 400, { stage: 'final', source: 'estimated' })], 1000)
  assert.match(strip(line(none, 'tr')), /^Token · Ölçülmedi \/ 1\.000 2 çağrı ölçülmedi Planlama Ölçülmedi 1 çağrı/)
  assert.doesNotMatch(strip(line(none, 'tr')), /en az 0/)
  assert.match(strip(line(none, 'en')), /^Tokens · Unmeasured \/ 1,000 2 unmeasured calls/)
  assert.match(strip(line(jobTokens([call('a', null)], null), 'tr')), /^Token · Ölçülmedi 1 çağrı ölçülmedi/)
  // Some measured: still the lower bound.
  assert.match(strip(line(jobTokens([call('a', 300), call('a', null)], 1000), 'tr')), /^Token · en az 300 \/ 1\.000/)
})

// ---------- item 5 ----------
test('item 5: a forecast whose job cannot be created still carries the target check', async (t) => {
  const c = liveOffice(t, 5000)
  c.project().boss = 'no-such-worker'
  const plan = await c.dispatch('forecast', {})
  assert.equal(plan.status, 'blocked')
  assert.deepEqual(plan.targetCheck, { target: 5000, typical: null, none: true, over: false })
  const { plan: show } = renderer(t)
  assert.match(strip(show(plan.targetCheck, 'tr')), /Tahmin yok$/)
  const plain = liveOffice(t, undefined)
  plain.project().boss = 'no-such-worker'
  assert.equal((await plain.dispatch('forecast', {})).targetCheck, null)
})

// ---------- item 6 ----------
test('item 6: no routing module reads tokensLeft, smart mode included', () => {
  for (const file of ['lib/smart.mjs', 'lib/workflow.mjs', 'lib/token-target.mjs', 'lib/forecast.mjs', 'lib/controller.mjs'])
    assert.doesNotMatch(fs.readFileSync(path.join(here, file), 'utf8'), /tokensLeft/, file)
})

test('item 6: a job reopened from disk does not repeat the note', async (t) => {
  const folder = temp(t)
  let n = 0,
    paused = false,
    c
  // 700 tokens a call: the first call after the note pauses the job.
  const turn = async (r) => {
    n++
    if (r.job.tokenTargetNoted && !paused && c) {
      paused = true
      c.command({ id: r.job.id, op: 'pause' })
    }
    return fixture(r)
  }
  c = office(t, { folder, turn })
  c.add(temp(t))
  c.updateProject({ mode: 'live', rules: { tokenTarget: 1000 } })
  const id = c.newRun({ request: 'Sayaç ekle' })
  const first = await finish(c, id)
  assert.equal(first.status, 'paused', first.problem)
  assert.equal(targetNotes(first).length, 1)
  await c.close()
  c = office(t, { folder, turn })
  const reopened = c.getJob(id)
  assert.deepEqual(reopened.tokenTargetNoted, first.tokenTargetNoted)
  assert.equal(targetNotes(reopened).length, 1)
  assert.equal(markTargetCrossing(reopened, c.ledger.attempts(id)), null)
  // The resumed job makes more calls past the target but adds no second note.
  const calls = n
  c.command({ id, op: 'resume' })
  const again = await finish(c, id)
  assert.equal(again.status, 'review', again.problem)
  assert.ok(n > calls)
  assert.equal(targetNotes(again).length, 1)
  assert.deepEqual(again.tokenTargetNoted, first.tokenTargetNoted)
})

test('item 6: a plan reference from 3+ past measurements over the target warns end to end', async (t) => {
  let sent = 0
  const c = office(t, {
    turn: async () => {
      sent++
      return { text: 'ok', usage: { in: 1500, out: 100 } }
    },
  })
  c.updateProject({ mode: 'live', direct: true, boss: 'astra', smart: false, rules: { tokenTarget: 1000 } })
  for (let i = 0; i < 3; i++) assert.equal((await finish(c, c.newRun({ request: 'Test metni ' + i }))).status, 'done')
  const plan = await c.dispatch('forecast', { code: true })
  assert.equal(plan.reference.complete, true)
  assert.equal(plan.reference.typical, 1600)
  assert.deepEqual(plan.targetCheck, { target: 1000, typical: 1600, none: false, over: true })
  assert.deepEqual(plan.targetCheck, planTarget(plan.reference, 1000))
  const { plan: show } = renderer(t)
  assert.match(strip(show(plan.targetCheck, 'tr')), /Plan referansı · ≈ 1\.600 token · Bu plan hedefi aşabilir$/)
  assert.equal(sent, 3)
})

test('item 6: the PAO-22A local check, audit skip and vote tally are the same with and without a target', async (t) => {
  const PASS = { code: 0, output: 'Ran 3 tests in 0.01s\nOK' }
  const run = async (target) => {
    const dir = temp(t)
    fs.writeFileSync(path.join(dir, 'test_app.py'), '# local test')
    fs.writeFileSync(path.join(dir, 'app.py'), 'print(0)')
    const stages = []
    const turn = async (req) => {
      stages.push(req.call.stage)
      if (req.reach === 'full' && req.call.stage === 'final') fs.writeFileSync(path.join(dir, 'app.py'), 'print(1)')
      return fixture(req)
    }
    const test = async (d, spec) => ({ command: spec.command, at: Date.now(), ...PASS })
    const c = office(t, { turn, test })
    c.add(dir)
    c.updateProject({ mode: 'live', smart: true, rules: { autoTest: true, ...(target ? { tokenTarget: target } : {}) } })
    c.settings({ reachAll: 'full' })
    return { j: await finish(c, c.newRun({ request: 'Yeni özellik ekle: sayaç' })), stages }
  }
  const a = await run(null)
  const b = await run(1000)
  assert.equal(b.j.rules.tokenTarget, 1000)
  assert.equal(targetNotes(a.j).length, 0)
  assert.equal(a.j.checks?.status, 'passed', 'the local check ran')
  const checks = (j) => {
    const { at, ...rest } = j.checks
    return rest
  }
  assert.deepEqual(checks(b.j), checks(a.j))
  assert.equal(b.j.checks.skippedQuality, a.j.checks.skippedQuality)
  assert.deepEqual(b.stages, a.stages)
  assert.deepEqual(b.j.tally, a.j.tally)
  // A group job with a vote: the same tally with a target far below one call.
  const vote = async (target) => {
    const c = liveOffice(t, target)
    return finish(c, c.newRun({ request: 'Sayaç ekle' }))
  }
  const v0 = await vote(undefined)
  const v1 = await vote(1000)
  assert.ok(v0.tally, 'the group job voted')
  assert.equal(targetNotes(v1).length, 1)
  assert.deepEqual(v1.tally, v0.tally)
  const ballots = (j) => j.ballots.map(({ at, ...rest }) => rest)
  assert.deepEqual(ballots(v1), ballots(v0))
})
