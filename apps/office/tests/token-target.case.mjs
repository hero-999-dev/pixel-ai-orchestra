// docs/karar-PAO-23A.md: "İş başına token hedefi". No real model: fake
// workers (fixture), hand-made ledger rows and server-side rendering only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import { office, finish, temp, agent, after } from './helpers.mjs'
import { Repository } from '../lib/repository.mjs'
import { analytics, runUsage } from '../lib/analytics.mjs'
import { blankBook, settle } from '../lib/capacity.mjs'
import { normalizeRules, rules, titles, cleanTarget, modelPool, quotaPool, cast } from '../lib/catalog.mjs'
import { decide } from '../lib/smart.mjs'
import { parseTask } from '../lib/inbox.mjs'
import { createJob } from '../lib/workflow.mjs'
import {
  STAGE_GROUPS,
  groupOf,
  jobTokens,
  markTargetCrossing,
  planTarget,
  targetOutcomes,
  classifyJob,
} from '../lib/token-target.mjs'
import { tx } from '../lib/i18n.mjs'
import english from '../lib/en.mjs'

const here = fileURLToPath(new URL('../', import.meta.url))
const now = new Date(2026, 11, 20, 10, 20, 0).getTime()
const projects = [{ id: 'p', name: 'Pomo' }]

// ---------- fixtures ----------
function make(t) {
  const r = new Repository(temp(t))
  after(t, () => {
    if (r.db.isOpen) r.close()
  })
  return r
}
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
function job(r, id, extra = {}) {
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
    ...extra,
  }
  r.db
    .prepare('INSERT INTO jobs(id, project, created, status, title, mode, steps, data) VALUES(?,?,?,?,?,?,?,?)')
    .run(id, 'p', j.created, j.status, 'Item', j.mode, 2, JSON.stringify(j))
  return j
}
const save = (r, calls) => r.saveBook({ ...blankBook(), calls })
function liveOffice(t, target, extra = {}) {
  const c = office(t, extra)
  c.add(temp(t))
  c.updateProject({ mode: 'live', rules: target === undefined ? {} : { tokenTarget: target } })
  return c
}
const OVER = /^Token hedefi aşıldı · [\d.]+ \/ [\d.]+$/
const targetNotes = (j) => j.events.filter((e) => e.type === 'note' && /Token hedefi aşıldı|Token target exceeded/.test(e.text))

// ---------- rule 1 ----------
test('rule 1: tokenTarget is empty by default and only a whole number from 1,000 to 5,000,000', () => {
  assert.equal(rules.tokenTarget, null)
  assert.equal(normalizeRules({}).tokenTarget, null)
  for (const ok of [1000, 25000, 5000000, '20000', ' 4000 ']) assert.equal(normalizeRules({ tokenTarget: ok }).tokenTarget, Number(ok))
  for (const bad of [999, 5000001, 1500.5, -1, 0, NaN, Infinity, '', '1e4', '12.000', 'abc', true, {}, [], null, undefined])
    assert.equal(normalizeRules({ tokenTarget: bad }).tokenTarget, null, String(bad))
  // Never clamped: an out-of-range value is empty, not the nearest bound.
  assert.equal(cleanTarget(9000000), null)
})

test('rule 1: only the owner sets it in project settings; inbox and smart mode cannot', (t) => {
  const c = office(t)
  c.add(temp(t))
  c.updateProject({ mode: 'live', rules: { tokenTarget: 20000 } })
  assert.equal(c.project().rules.tokenTarget, 20000)
  c.updateProject({ rules: { parts: 3 } })
  assert.equal(c.project().rules.tokenTarget, 20000, 'other settings keep the target')
  c.updateProject({ smart: true })
  assert.equal(c.project().rules.tokenTarget, 20000, 'switching on smart mode keeps it')
  c.updateProject({ rules: { tokenTarget: null } })
  assert.equal(c.project().rules.tokenTarget, null)
  // The inbox file format has no such field: it is rejected, never applied.
  const parsed = parseTask(JSON.stringify({ project: 'x', request: 'y', tokenTarget: 1000 }))
  assert.equal(parsed.ok, false)
  // Smart mode carries the owner's value unchanged and never invents one.
  const team = cast.slice(0, 6).map((a) => ({ ...a, enabled: true }))
  const p = { id: 'p', smart: true, direct: false }
  for (const value of [null, 1000, 300000]) {
    const d = decide(p, { ...rules, tokenTarget: value }, team, undefined, 6)
    assert.equal(d.rules.tokenTarget, value)
  }
  const j = createJob({ project: p, mode: 'live', boss: team[0].id, team, rules: { ...rules, tokenTarget: 7000 }, request: 'Yeni özellik ekle' })
  assert.equal(j.rules.tokenTarget, 7000)
  const none = createJob({ project: p, mode: 'live', boss: team[0].id, team, rules: { ...rules }, request: 'Yeni özellik ekle' })
  assert.equal(none.rules.tokenTarget, null)
})

// ---------- rules 2 and 3 ----------
test('rule 2: four stage groups cover every stage; only a reported meter is measured', () => {
  assert.deepEqual(STAGE_GROUPS, {
    plan: ['lead', 'plan', 'vote', 'opinion', 'joint', 'options', 'ballot'], // PAO-69A, PAO-75A
    build: ['branch', 'reply', 'final', 'chat'],
    review: ['review', 'quality'],
    repair: ['repair', 'fix'], // PAO-30A kural 10
  })
  for (const stage of Object.keys(titles)) assert.ok(groupOf(stage), stage)
  const rows = [
    call('a', 1000, { stage: 'plan' }),
    call('a', 500, { stage: 'vote' }),
    call('a', 2000, { stage: 'branch' }),
    call('a', 700, { stage: 'final', source: 'estimated' }),
    call('a', 300, { stage: 'review', source: 'partial' }),
    call('a', 400, { stage: 'quality' }),
    call('a', null, { stage: 'repair' }),
  ]
  const b = jobTokens(rows, 4000)
  assert.equal(b.used, 3900)
  assert.equal(b.calls, 7)
  assert.deepEqual(b.groups, {
    plan: { used: 1500, calls: 2, unmeasured: 0 },
    build: { used: 2000, calls: 2, unmeasured: 1 },
    review: { used: 400, calls: 2, unmeasured: 1 },
    repair: { used: 0, calls: 1, unmeasured: 1 },
  })
  // A running call has no meter yet.
  assert.equal(jobTokens([{ mode: 'live', stage: 'plan', busy: true }]).unmeasured, 1)
})

test('rule 3: unknown is not zero: a lower bound with the count of unmeasured calls', () => {
  const all = jobTokens([call('a', 900), call('a', 800)], 1000)
  assert.deepEqual([all.used, all.atLeast, all.unmeasured, all.over], [1700, false, 0, true])
  const some = jobTokens([call('a', 600), call('a', 800, { source: 'estimated' }), call('a', null)], 1000)
  assert.deepEqual([some.used, some.atLeast, some.unmeasured, some.over], [600, true, 2, false])
})

// ---------- rule 4 ----------
function renderer(t) {
  const dir = temp(t)
  const stub = path.join(dir, 'stage-stub.mjs')
  fs.writeFileSync(
    stub,
    'export const tones = Array.from({ length: 12 }, () => "#64d5af"); export function paintPortrait() {} export function paintTerminal() {} export function pixelStack() { return [] } export class PixelStage { dispose() {} }\n',
  )
  const source = `import { renderToStaticMarkup } from 'react-dom/server'
import { TargetOutcomes } from './renderer/analytics.jsx'
import { TokenTarget } from './renderer/token-target.jsx'
import { PlanTarget } from './renderer/forecast.jsx'
import { setLanguage } from './lib/i18n.mjs'
export function line(b, ui) { setLanguage(ui); return renderToStaticMarkup(<TokenTarget b={b} />) }
export function card(c, ui) { setLanguage(ui); return renderToStaticMarkup(<TargetOutcomes c={c} />) }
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

test('rule 4: one token line with used / target, four groups when opened, warning colour when over', (t) => {
  const { line } = renderer(t)
  const b = jobTokens([call('a', 1200, { stage: 'plan' }), call('a', 300, { stage: 'final', source: 'estimated' })], 1000)
  const tr = line(b, 'tr')
  assert.match(tr, /^<details class="token-target over">/)
  assert.match(strip(tr), /^Token · en az 1\.200 \/ 1\.000 1 çağrı ölçülmedi Planlama 1\.200 1 çağrı Geliştirme Ölçülmedi 1 çağrı İnceleme — 0 çağrı Düzeltme — 0 çağrı$/)
  const en = strip(line(b, 'en'))
  assert.match(en, /^Tokens · at least 1,200 \/ 1,000 1 unmeasured call Planning 1,200 1 call Development Unmeasured 1 call Review — 0 calls Fix — 0 calls$/)
  // No target: only what was used, no warning colour.
  const plain = line(jobTokens([call('a', 900)], null), 'tr')
  assert.match(plain, /^<details class="token-target">/)
  assert.match(strip(plain), /^Token · 900 Planlama/)
  assert.doesNotMatch(strip(plain), /\//)
  assert.equal(line(jobTokens([], null), 'tr'), '')
  assert.equal(line(null, 'tr'), '')
})

test('rule 4: the job view state carries the line for a live job, and the renderer places it', async (t) => {
  const c = liveOffice(t, 50000)
  const j = await finish(c, c.newRun({ request: 'Sayaç ekle' }))
  const b = c.state().usage.budget
  assert.equal(b.target, 50000)
  assert.equal(b.calls, j.used)
  assert.equal(b.unmeasured, 0)
  assert.equal(b.used, 700 * j.used)
  const chat = fs.readFileSync(path.join(here, 'renderer/chat.jsx'), 'utf8')
  assert.match(chat, /<JobTokens \/>\s*<RunActions \/>/)
})

// ---------- rule 5 ----------
test('rule 5: a single note when the measured total first passes the target; the job runs to the end', async (t) => {
  const c = liveOffice(t, 1000)
  const j = await finish(c, c.newRun({ request: 'Sayaç ekle' }))
  const notes = targetNotes(j)
  assert.equal(notes.length, 1)
  assert.match(notes[0].text, OVER)
  assert.equal(notes[0].text, 'Token hedefi aşıldı · 1.400 / 1.000')
  assert.deepEqual(j.tokenTargetNoted, { used: 1400, target: 1000 })
  assert.equal(j.status, 'review', j.problem)
  assert.ok(j.final)
  // Exactly once, even when asked again with a higher total.
  assert.equal(markTargetCrossing(j, c.ledger.attempts(j.id)), null)
  // Not reached: no note.
  const d = liveOffice(t, 5000000)
  const k = await finish(d, d.newRun({ request: 'Sayaç ekle' }))
  assert.equal(targetNotes(k).length, 0)
  assert.equal(k.tokenTargetNoted, undefined)
})

test('rule 5: estimates never trigger the note; only the measured total counts', () => {
  const j = { id: 'r', mode: 'live', rules: { tokenTarget: 1000 } }
  assert.equal(markTargetCrossing(j, [call('r', 900), call('r', 5000, { source: 'estimated' }), call('r', null)]), null)
  assert.equal(markTargetCrossing(j, [call('r', 1000)]), null, 'equal is not over')
  assert.match(markTargetCrossing(j, [call('r', 900), call('r', 200), call('other', 9000)]), /1\.100 \/ 1\.000$/)
})

// ---------- rule 6 ----------
test('rule 6: the forecast shows the target next to a complete plan reference, or "no estimate"', async (t) => {
  assert.equal(planTarget({ total: 4, typical: 9000 }, null), null)
  assert.deepEqual(planTarget({ total: 4, complete: true, typical: 9000 }, 5000), { target: 5000, typical: 9000, none: false, over: true })
  assert.deepEqual(planTarget({ total: 4, complete: true, typical: 4000 }, 5000), { target: 5000, typical: 4000, none: false, over: false })
  // A partial subtotal is not compared.
  assert.deepEqual(planTarget({ total: 4, complete: false, subtotal: 9000 }, 5000), { target: 5000, typical: null, none: true, over: false })
  const c = liveOffice(t, 5000)
  const plan = await c.dispatch('forecast', {})
  assert.equal(plan.tokenTarget, 5000)
  assert.deepEqual(plan.targetCheck, { target: 5000, typical: null, none: true, over: false })
  const { plan: show } = renderer(t)
  assert.match(strip(show(planTarget({ typical: 9000 }, 5000), 'tr')), /^Token hedefi 5\.000 token Plan referansı · ≈ 9\.000 token · Bu plan hedefi aşabilir$/)
  assert.match(strip(show(planTarget({ typical: 4000 }, 5000), 'en')), /^Token target 5,000 token Plan reference · ≈ 4,000 token$/)
  assert.match(strip(show(planTarget({}, 5000), 'tr')), /Tahmin yok$/)
  assert.equal(show(null, 'tr'), '')
})

// ---------- rule 7 ----------
test('rule 7: within, over and unmeasurable jobs for the selected period', (t) => {
  const r = make(t)
  job(r, 'within', { rules: { tokenTarget: 2000 } })
  job(r, 'over', { rules: { tokenTarget: 1000 } })
  job(r, 'overUnmeasured', { rules: { tokenTarget: 1000 } })
  job(r, 'unmeasured', { rules: { tokenTarget: 5000 } })
  job(r, 'running', { rules: { tokenTarget: 5000 }, status: 'running' })
  job(r, 'none', { rules: { tokenTarget: null } })
  job(r, 'legacy') // an older job without the rule
  job(r, 'lastYear', { rules: { tokenTarget: 1000 } })
  job(r, 'straddle', { rules: { tokenTarget: 1500 } })
  save(r, [
    call('within', 900),
    call('within', 900, { stage: 'review' }),
    call('over', 1200),
    call('overUnmeasured', 1100),
    call('overUnmeasured', null),
    call('unmeasured', 900),
    call('unmeasured', 300, { source: 'estimated' }),
    call('running', 100),
    call('none', 9000),
    call('legacy', 9000),
    call('lastYear', 9000, { at: now - 400 * 86400000 }),
    // Same job, one call in an earlier month: its whole total is compared.
    call('straddle', 1000),
    call('straddle', 1000, { at: now - 40 * 86400000 }),
  ])
  const c = analytics(r.ledger, projects, {}, now).tokenTargets
  assert.deepEqual(c, { jobs: 6, within: 1, over: 3, unmeasured: 1, running: 1 })
  assert.equal(analytics(r.ledger, projects, { period: 'all' }, now).tokenTargets.jobs, 7)
  assert.equal(classifyJob({ target: 10, over: false, unmeasured: 1 }, 'review'), 'unmeasured')
  assert.equal(classifyJob({ target: 10, over: false, unmeasured: 0 }, 'done'), 'within')
  assert.equal(classifyJob({ target: null }, 'done'), null)
})

test('rule 7: the analysis card renders in both languages', (t) => {
  const { card } = renderer(t)
  const c = { jobs: 5, within: 2, over: 1, unmeasured: 1, running: 1 }
  assert.match(strip(card(c, 'tr')), /^Token hedefi 5 işte hedef var Hedef içinde biten · 2 Hedefi aşan · 1 Ölçülemeyen · 1 Tamamlanmadı · 1$/)
  assert.match(strip(card({ ...c, running: 0 }, 'en')), /^Token target 5 jobs with a target Finished within target · 2 Over target · 1 Not measurable · 1$/)
  assert.match(strip(card({ jobs: 0 }, 'en')), /No job with a token target yet\./)
  assert.equal(card(null, 'tr'), '')
  const view = fs.readFileSync(path.join(here, 'renderer/analytics.jsx'), 'utf8')
  assert.match(view, /<LocalChecks c=\{data\.localChecks\} \/>\s*<TargetOutcomes c=\{data\.tokenTargets\} \/>/)
})

// ---------- rule 8 ----------
test('rule 8: the target changes no call, stage, vote, approval or status', async (t) => {
  const steps = (c, j) => c.ledger.attempts(j.id).map((a) => [a.stage, a.agent, a.outcome].join('/')).sort()
  const types = (j) => j.events.filter((e) => !(e.type === 'note' && OVER.test(e.text))).map((e) => e.type)
  const run = async (target) => {
    const c = liveOffice(t, target)
    const j = await finish(c, c.newRun({ request: 'Sayaç ekle' }))
    return { c, j }
  }
  const a = await run(undefined)
  const b = await run(1000)
  assert.equal(targetNotes(b.j).length, 1)
  assert.deepEqual(steps(b.c, b.j), steps(a.c, a.j))
  assert.deepEqual(types(b.j), types(a.j))
  for (const k of ['status', 'stage', 'used', 'direct'])
    assert.deepEqual(b.j[k], a.j[k], k)
  assert.deepEqual(b.j.ballots.length, a.j.ballots.length)
  assert.deepEqual({ ...b.j.rules, tokenTarget: null }, a.j.rules)
  // Smart mode with a target far below one call: same next steps.
  const smart = async (target) => {
    const c = office(t)
    c.add(temp(t))
    c.updateProject({ mode: 'live', smart: true, rules: target ? { tokenTarget: target } : {} })
    const j = await finish(c, c.newRun({ request: 'Yeni özellik ekle: sayaç' }))
    return { c, j }
  }
  const s0 = await smart(null)
  const s1 = await smart(1000)
  assert.deepEqual(steps(s1.c, s1.j), steps(s0.c, s0.j))
  assert.deepEqual(s1.j.smart, s0.j.smart)
  // nextStep never receives tokensLeft, and next-step.mjs is not imported here.
  for (const file of ['lib/workflow.mjs', 'lib/token-target.mjs', 'lib/forecast.mjs', 'lib/controller.mjs'])
    assert.doesNotMatch(fs.readFileSync(path.join(here, file), 'utf8'), /tokensLeft/, file)
  assert.doesNotMatch(fs.readFileSync(path.join(here, 'lib/token-target.mjs'), 'utf8'), /next-step|capacity/)
  // The planned call count and ceiling do not depend on it.
  const plain = await liveOffice(t, undefined).dispatch('forecast', {})
  const goal = await liveOffice(t, 1000).dispatch('forecast', {})
  for (const k of ['expected', 'ceiling', 'used', 'status']) assert.deepEqual(goal[k], plain[k], k)
})

// ---------- rule 9 ----------
test('rule 9: rehearsals stay separate and no new record holds request text, file names or output', async (t) => {
  const c = office(t)
  c.add(temp(t))
  c.updateProject({ mode: 'demo', rules: { tokenTarget: 1000 } })
  const demo = await finish(c, c.newRun({ request: 'REQUEST_CANARY demo' }))
  assert.equal(targetNotes(demo).length, 0)
  assert.equal(demo.tokenTargetNoted, undefined)
  assert.equal(c.state().usage.budget, null)
  const names = c.projects.map((p) => ({ id: p.id, name: p.name, kind: p.kind }))
  assert.equal(analytics(c.ledger, names, { mode: 'demo' }, Date.now()).tokenTargets, null)
  // Live: the new note and job field carry numbers only.
  c.updateProject({ mode: 'live' })
  const live = await finish(c, c.newRun({ request: 'REQUEST_CANARY live' }))
  const added = JSON.stringify([targetNotes(live), live.tokenTargetNoted])
  assert.doesNotMatch(added, /REQUEST_CANARY|\.py|\.mjs|answer/i)
  assert.deepEqual(Object.keys(live.tokenTargetNoted).sort(), ['target', 'used'])
  for (const row of c.ledger.attempts(live.id)) assert.equal(Object.hasOwn(row, 'tokenTarget'), false)
  const stats = analytics(c.ledger, names, {}, Date.now())
  assert.equal(stats.tokenTargets.jobs, 1)
  assert.doesNotMatch(JSON.stringify(stats.tokenTargets), /REQUEST_CANARY/)
})

// ---------- rule 10 ----------
test('rule 10: every new text has Turkish and English', () => {
  const texts = [
    'Token hedefi aşıldı',
    'Token',
    'Planlama',
    'Geliştirme',
    'İnceleme',
    'Düzeltme',
    'Ölçülmedi',
    'en az',
    'Token hedefi',
    'Henüz token hedefi olan iş yok.',
    'Hedef içinde biten',
    'Hedefi aşan',
    'Ölçülemeyen',
    'Tamamlanmadı',
    'Tahmin yok',
    'Plan referansı',
    'Bu plan hedefi aşabilir',
    'İş başına token hedefi',
    'Hedef yok',
    '1.000 ile 5.000.000 arasında bir tam sayı gir ya da boş bırak.',
    'Hedef kendi başına yalnız ölçüm ve gösterim içindir. İşi durdurmasını istersen aşağıdaki seçeneği aç. Boş bırakılırsa hedef yok.',
  ]
  for (const text of texts) {
    assert.ok(Object.hasOwn(english, text) && english[text] && english[text] !== text, text)
    assert.equal(tx(text, 'en'), english[text])
  }
  const sources = ['renderer/analytics.jsx', 'renderer/token-target.jsx', 'renderer/forecast.jsx', 'renderer/team.jsx', 'lib/token-target.mjs']
    .map((f) => fs.readFileSync(path.join(here, f), 'utf8'))
    .join('\n')
  for (const text of texts) assert.ok(sources.includes("'" + text + "'"), text)
  // No new image asset.
  assert.doesNotMatch(sources, /\.(png|gif|svg|webp)['"]/)
})

// ---------- rule 11 ----------
test('rule 11: jobs without a target and older jobs never fail', (t) => {
  const r = make(t)
  job(r, 'old')
  save(r, [call('old', 500)])
  const digest = runUsage(r.ledger, { mode: 'live', id: 'old' })
  assert.equal(digest.budget.target, null)
  assert.equal(digest.budget.used, 500)
  assert.equal(digest.budget.over, false)
  assert.equal(runUsage(r.ledger, { mode: 'live', id: 'old', rules: {} }).budget.target, null)
  assert.equal(runUsage(r.ledger, { mode: 'demo', id: 'old' }).budget, null)
  assert.equal(runUsage(r.ledger, null), null)
  assert.deepEqual(analytics(r.ledger, projects, {}, now).tokenTargets, { jobs: 0, within: 0, over: 0, unmeasured: 0, running: 0 })
  assert.deepEqual(jobTokens(undefined).groups.plan, { used: 0, calls: 0, unmeasured: 0 })
  assert.equal(markTargetCrossing({ id: 'old', mode: 'live', rules: {} }, []), null)
  assert.equal(markTargetCrossing(null, []), null)
  assert.equal(markTargetCrossing({ id: 'old', mode: 'live' }, null), null)
  assert.deepEqual(targetOutcomes(new Set(['missing']), r.ledger), { jobs: 0, within: 0, over: 0, unmeasured: 0, running: 0 })
  assert.deepEqual(targetOutcomes(new Set(['x']), {}), { jobs: 0, within: 0, over: 0, unmeasured: 0, running: 0 })
  // A database row written before the rule existed normalizes to empty.
  assert.equal(normalizeRules({ parts: 3, maxCalls: 24 }).tokenTarget, null)
})
