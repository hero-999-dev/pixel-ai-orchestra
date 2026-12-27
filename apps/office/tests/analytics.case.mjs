import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Repository } from '../lib/repository.mjs'
import {
  analytics,
  csvReport,
  rangeFor,
  monthKey,
  comparisonRange,
  subscriptionAmounts,
} from '../lib/analytics.mjs'
import { after, agent, windowOf, snap, temp, office, finish } from './helpers.mjs'
import { modelPool, quotaPool } from '../lib/catalog.mjs'
import { blankBook, settle } from '../lib/capacity.mjs'
const now = new Date(2026, 11, 20, 10, 20, 0).getTime()
const projects = [
  { id: 'p', name: 'Pomo' },
  { id: 'q', name: 'Pomo' },
  { id: 'chat', kind: 'chat' },
]
function make(t, folder) {
  const r = new Repository(folder)
  after(t, () => {
    if (r.db.isOpen) r.close()
  })
  return r
}
let seq = 0
function call(id, tokens, p = {}) {
  const a = agent(id),
    run = 'run-' + ++seq
  const t = {
    id: run + '-1',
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
    stage: 'branch',
    at: now - 6000,
    ...p,
  }
  settle({ now: t.at + 200 }, t, { in: Math.floor(tokens * 0.72), out: tokens - Math.floor(tokens * 0.72) })
  return t
}
const save = (r, calls) => r.saveBook({ ...blankBook(), calls })
const get = (r, query = {}) => analytics(r.ledger, projects, query, now)
const sample = (pct, observed, data = {}) => windowOf(pct, { observed, reset: now + 8640000, ...data })
test('drilling into a Vibe subscription lists both hosted models without duplicating usage', (t) => {
  const r = make(t)
  save(r, [call('mistral', 1200), call('vibeGlm', 3000), call('vibeGlm', 400), call('astra', 500)])
  const a = get(r, { split: 'pool' })
  assert.equal(a.childKey, 'model')
  const row = a.groups.pool.find((g) => g.id === 'mistral')
  assert.deepEqual(
    row.children.map((g) => [g.agent, g.pool, g.tokens]),
    [
      ['vibeGlm', 'mistral', 3400],
      ['mistral', 'mistral', 1200],
    ],
  )
  assert.equal(row.tokens, 4600)
  assert.equal(a.series[19].callSplit.mistral, 3)
  assert.equal(a.series[19].calls, 4)
  assert.equal(
    Object.values(a.series[19].split).reduce((a, v) => a + v, 0),
    5100,
  )
})
test('model rows show projects separately including General chat', (t) => {
  const r = make(t)
  save(r, [call('astra', 420), call('astra', 80, { project: 'chat' }), call('neon', 500)])
  const a = get(r)
  const row = a.groups.model.find((g) => g.agent === 'astra')
  assert.deepEqual(
    row.children.map((g) => [g.id, g.tokens]),
    [
      ['p', 420],
      ['chat', 80],
    ],
  )
  const b = get(r, { filter: { model: row.id, project: 'chat' }, split: 'stage' })
  assert.equal(b.total.tokens, 80)
  assert.equal(b.groups.stage[0].children.length, 1)
})
test('previous-month comparison uses the same local date and time and keeps model filters', (t) => {
  const r = make(t)
  const prev = new Date(2026, 10, 20, 10, 20).getTime()
  save(r, [
    call('astra', 200),
    call('astra', 98, { at: prev - 1 }),
    call('astra', 135, { at: prev + 1000 }),
    call('neon', 669, { at: prev - 1 }),
    call('astra', 995, { mode: 'demo', at: prev - 1 }),
  ])
  const a = get(r, { filter: { pool: 'codex' } })
  assert.equal(a.previous.range.id, '2026-11')
  assert.equal(a.previous.range.partial, true)
  assert.equal(a.previous.range.to, prev)
  assert.equal(a.previous.total.tokens, 98)
  assert.deepEqual(a.groups.model[0].previous, { calls: 1, tokens: 98, measured: 1 })
  assert.equal(get(r, { bucket: '2026-12-20' }).previous, null)
  assert.equal(get(r, { period: 'all' }).previous, null)
  assert.equal(get(r, { period: 'week' }).previous, null)
  assert.equal(get(r, { period: '2026-11' }).previous.range.partial, false)
  assert.equal(get(r, { period: '2026-11' }).previous.range.to, new Date(2026, 10, 1).getTime())
})
test('previous month never leaks into the following month after February', () => {
  for (const year of [2024, 2026]) {
    const time = new Date(year, 2, 31, 20, 17, 12, 122).getTime()
    const result = comparisonRange(rangeFor(null, 0, time), time)
    assert.equal(result.from, new Date(year, 1, 1).getTime())
    assert.equal(result.to, new Date(year, 2, 1).getTime())
  }
  const jan = new Date(2026, 0, 1, 0, 5).getTime()
  assert.equal(comparisonRange(rangeFor(null, 0, jan), jan).id, '2025-12')
})
test('monthly subscription values stay in currency and omit overlapping scoped or short windows', () => {
  const values = subscriptionAmounts({
    limits: {
      a: { period: 'month', scope: 'all', amount: 3, currency: 'EUR' },
      b: { period: 'week', scope: 'all', amount: 3, currency: 'EUR' },
      c: { period: 'month', scope: 'all', amount: 0.5, currency: 'EUR' },
      d: { period: 'month', scope: 'all', amount: 6, currency: 'USD' },
      e: { period: 'month', scope: 'fable', amount: 2, currency: 'USD' },
      f: { period: 'h5', scope: 'all', amount: 3, currency: 'USD' },
    },
  })
  assert.deepEqual(values, [
    { currency: 'EUR', amount: 3.5 },
    { currency: 'USD', amount: 6 },
  ])
})
test('one million token project, five distinct models, Mistral Vibe is shared with GLM', (t) => {
  const r = make(t)
  const rows = [
    call('astra', 280000),
    call('vibeGlm', 200000),
    call('opus', 220000),
    call('neon', 100000),
    call('mistral', 200000),
  ]
  save(r, rows)
  save(r, rows)
  const a = get(r)
  assert.equal(a.total.tokens, 1000000)
  assert.equal(a.total.calls, 5)
  assert.equal(a.total.reported, 1000000)
  assert.equal(a.total.estimated, 0)
  assert.equal(a.total.input, 720000)
  assert.equal(a.total.output, 280000)
  assert.equal(a.groups.model[0].tokens, 280000)
  assert.equal(a.groups.pool[0].id, 'mistral')
  assert.equal(a.groups.pool[0].tokens, 400000)
  assert.equal(a.groups.model.length, 5)
  assert.equal(a.groups.pool.length, 4)
  assert.equal(a.series[19].tokens, 1000000)
  assert.equal(
    a.groups.model.reduce((a, r) => a + r.tokens, 0),
    a.total.tokens,
  )
  const b = get(r, { filter: { pool: 'mistral', project: 'p' } })
  assert.equal(b.groups.model.length, 2)
  assert.equal(b.total.tokens, 400000)
  assert.equal(get(r, { filter: { model: 'mistral/glm-5-3' } }).total.tokens, 200000)
  assert.equal(get(r, { filter: { pool: 'glm' } }).total.calls, 0)
})
test('same folder labels do not collapse projects. Chat filters keep linked turns together', (t) => {
  const r = make(t)
  save(r, [
    call('sol', 90),
    call('sol', 40, { project: 'q' }),
    call('neon', 35, { project: 'chat', thread: 'conversation' }),
    call('fable', 75, { project: 'chat', thread: 'conversation' }),
    call('sol', 15, { project: 'chat', mode: 'demo' }),
  ])
  assert.equal(get(r).groups.project.length, 3)
  assert.equal(get(r).groups.thread.length, 3)
  assert.equal(get(r, { filter: { project: 'q' } }).total.tokens, 40)
  assert.equal(get(r, { filter: { thread: 'conversation' } }).total.tokens, 110)
  assert.equal(get(r, { mode: 'demo' }).total.tokens, 15)
})
test('one 2 point change is apportioned by reported tokens with no double counting on retries', (t) => {
  const r = make(t)
  const baseline = snap('mistral', sample(31, now - 9000, { money: { currency: 'USD', used: 3, cap: 25 } }))
  const next = snap('mistral', sample(33, now - 100, { money: { currency: 'USD', used: 3.5, cap: 25 } }))
  r.ledger.observe(baseline, now)
  save(r, [
    call('mistral', 300),
    call('vibeGlm', 100),
    call('vibeGlm', 400, { mode: 'demo' }),
    call('neon', 50),
  ])
  r.ledger.observe(next, now)
  r.ledger.observe(next, now)
  const totals = get(r).total.limits['mistral/h5/all/USD']
  assert.equal(totals.points, 2)
  assert.equal(totals.amount, 0.5)
  assert.equal(totals.shared, true)
  const glm = get(r, { filter: { model: 'mistral/glm-5-3' } })
  assert.equal(glm.total.limits['mistral/h5/all/USD'].points, 0.5)
  assert.equal(glm.total.limits['mistral/h5/all/USD'].amount, 0.125)
  assert.deepEqual(get(r, { mode: 'demo' }).total.limits, {})
  assert.deepEqual(get(r, { filter: { pool: 'google' } }).total.limits, {})
})
test('parallel windows stay distinct and scoped. No traffic leaks to other quota families', (t) => {
  const r = make(t)
  const windows = (v, at) =>
    snap(
      'google',
      sample(v, at, { scope: 'gemini' }),
      sample(v, at, { scope: 'external' }),
      sample(v, at, { scope: 'gemini', period: 'week' }),
    )
  r.ledger.observe(windows(35, now - 11000), now)
  save(r, [call('neon', 999), call('googleOpus', 1100)])
  r.ledger.observe(windows(37, now - 400), now)
  const a = get(r)
  const g = a.groups.model.find((v) => v.agent === 'neon')
  assert.deepEqual(Object.keys(g.limits).sort(), ['google/h5/gemini/', 'google/week/gemini/'])
  assert.deepEqual(Object.keys(a.groups.model.find((v) => v.agent === 'googleOpus').limits), [
    'google/h5/external/',
  ])
  assert.equal(g.limits['google/week/gemini/'].points, 2)
})
for (const [name, first, next] of [
  ['reset passed', sample(5, now - 15000, { reset: now - 14000 }), sample(9, now - 30)],
  ['neither reset known', sample(5, now - 15000, { reset: null }), sample(9, now - 30, { reset: null })],
  ['earlier reset unknown', sample(5, now - 15000, { reset: null }), sample(9, now - 30)],
  ['later reset unknown', sample(5, now - 15000), sample(9, now - 30, { reset: null })],
  ['negative value', sample(5, now - 15000), sample(1, now - 30)],
  ['different source', sample(5, now - 15000), sample(12, now - 30, { source: 'snapshot' })],
  ['manual', sample(5, now - 15000, { source: 'manual' }), sample(12, now - 30, { source: 'manual' })],
  ['old', sample(5, now - 2000000), sample(12, now - 30)],
  ['counter moved backwards', sample(5, now - 100), sample(12, now - 300)],
  ['no impact', sample(5, now - 8500), sample(5, now - 4000)],
  ['idle interval', sample(5, now - 8500), sample(6, now - 6500)],
])
  test('no allocation on ' + name, (t) => {
    const r = make(t)
    r.ledger.observe(snap('claude', first), now)
    save(r, [call('fable', 300)])
    r.ledger.observe(snap('claude', next), now)
    assert.deepEqual(get(r).total.limits, {})
  })
test('calendar range uses local time and half-open intervals including leap days', (t) => {
  const r = make(t)
  const dec = rangeFor('2026-12', 0, now),
    feb = rangeFor('2024-02', 0, now)
  assert.equal(new Date(feb.to - 1).getDate(), 29)
  assert.equal(new Date(dec.from).getHours(), 0)
  assert.equal(monthKey(new Date(dec.to)), '2027-01')
  save(r, [
    call('astra', 70, { at: dec.from - 1 }),
    call('astra', 40, { at: dec.from }),
    call('sol', 240, { at: dec.to - 1 }),
    call('sol', 99, { at: dec.to }),
  ])
  assert.equal(get(r).total.tokens, 280)
  assert.equal(get(r, { period: '2026-11' }).total.tokens, 70)
  assert.equal(get(r, { bucket: '2026-12-01' }).total.tokens, 40)
  assert.equal(get(r, { period: 'today' }).total.calls, 0)
  assert.equal(get(r, { period: 'week' }).series.length, 7)
  assert.equal(rangeFor('bad string', 0, now).id, '2026-12')
})
test('identity, display alias and effective model do not obscure a version change', (t) => {
  const r = make(t)
  const a = call('astra', 50),
    b = call('astra', 80)
  b.meter.effective = 'gpt-test-v2'
  save(r, [a, b])
  assert.equal(get(r).groups.model.length, 2)
  assert.equal(get(r).groups.pool.length, 1)
})
test('CSV follows the same selection, excludes text and protects spreadsheet cells', (t) => {
  const r = make(t)
  const ticket = call('mistral', 90)
  ticket.label = ' =inert'
  ticket.secret = 'not-exportable'
  save(r, [ticket, call('astra', 222)])
  const data = csvReport(r.ledger, [{ id: 'p', name: '+1,"quoted"' }], { filter: { pool: 'mistral' } }, now)
  assert.match(data, /"'\+1,""quoted"""/)
  assert.match(data, /"' =inert"/)
  assert.doesNotMatch(data, /not-exportable|astra/)
  assert.equal(data.trim().split('\r\n').length, 2)
  assert.equal(JSON.stringify(get(r).recent).includes('not-exportable'), false)
  assert.throws(() => csvReport(r.ledger, projects, { mode: 'demo' }, now))
})
test('committed ledger outlives a deleted job without retaining its prompt or image', async (t) => {
  const folder = temp(t)
  const c = office(t, { folder })
  const id = c.newRun({ request: 'Isolated test prompt fingerprint' })
  const j = await finish(c, id)
  assert.equal(j.status, 'review')
  await c.dispatch('forget', { id })
  await c.close()
  const fresh = office(t, { folder })
  const a = await fresh.dispatch('analytics', { mode: 'demo' })
  assert.equal(a.total.calls, j.used)
  assert.equal(fresh.repo.load(id), null)
  assert.ok(a.recent.every((r) => !r.title))
  assert.doesNotMatch(JSON.stringify(a), /fingerprint/)
  assert.equal(fresh.book.calls.length, j.used)
})
test('live call is visible before a response without counting held or invented tokens', async (t) => {
  let done
  const c = office(t, {
    turn: () =>
      new Promise((resolve) => {
        done = resolve
      }),
  })
  await c.dispatch('select', { project: 'chat' })
  c.updateProject({ mode: 'live' })
  const id = c.newRun({ request: 'No provider' })
  const before = await c.dispatch('analytics')
  assert.equal(before.total.active, 1)
  assert.equal(before.total.tokens, 0)
  assert.equal(before.total.unmeasured, 0)
  done({ text: 'ok', usage: { in: 200, out: 70 } })
  await finish(c, id)
  const after = await c.dispatch('analytics')
  assert.equal(after.total.tokens, 270)
  assert.equal(after.total.active, 0)
  assert.equal(after.total.calls, 1)
  assert.ok(after.revision > before.revision)
})
test('35 day old calls leave the routing cache but remain available in monthly analysis', (t) => {
  const r = make(t)
  save(r, [call('sol', 402, { at: Date.now() - 35 * 86400000 }), call('sol', 100, { at: Date.now() - 7200 })])
  assert.equal(r.ledger.loadBook(blankBook()).calls.length, 1)
  assert.equal(analytics(r.ledger, projects, { period: 'all' }).total.tokens, 502)
})

test('one task receipt is isolated from other turns, modes and CSV exports', (t) => {
  const r = make(t)
  const rows = [
    call('astra', 55, { thread: 'a', run: 'task-a' }),
    call('vibeGlm', 11, { thread: 'a', run: 'task-b' }),
    call('mistral', 300, { thread: 'a', run: 'task-a', mode: 'demo' }),
  ]
  save(r, rows)
  const focus = { run: 'task-a', period: 'all' }
  const result = get(r, focus)
  assert.equal(result.range.unit, 'hour')
  assert.equal(result.total.tokens, 55)
  assert.equal(result.groups.thread[0].tokens, 55)
  assert.equal(result.groups.pool.length, 1)
  assert.equal(get(r, { ...focus, mode: 'demo' }).total.tokens, 300)
  assert.equal(get(r, { ...focus, run: 'missing' }).total.calls, 0)
  assert.throws(() => get(r, { run: ['malformed'] }))
  const bucket = result.series.find((c) => c.tokens === 55).id
  const csv = csvReport(r.ledger, projects, { ...focus, bucket }, now)
  assert.equal(csv.trim().split('\n').length, 2)
  assert.ok(csv.includes('task-a') && !csv.includes('task-b'))
})
test('receipt keeps the shared Mistral budget in its original currency', async (t) => {
  const r = make(t)
  const { runUsage } = await import('../lib/analytics.mjs')
  save(r, [call('vibeGlm', 300, { run: 'q1' }), call('mistral', 700, { run: 'q2' })])
  const reading = (used, at) =>
    snap(
      'mistral',
      sample(used, at, { period: 'month', money: { used: used / 4, cap: 25, currency: 'EUR' } }),
    )
  r.ledger.observe(reading(20, now - 9000), now)
  r.ledger.observe(reading(24, now), now)
  const digest = runUsage(r.ledger, { mode: 'live', id: 'q1' })
  const allocation = Object.values(digest.total.limits)[0]
  assert.equal(allocation.amount, 0.3)
  assert.equal(allocation.points, 1.2)
  assert.equal(allocation.currency, 'EUR')
  assert.equal(digest.models[0].pool, 'mistral')
  assert.equal(digest.models[0].title, 'GLM 5.3')
})
test('direct message report hides team-only sections, includes one invoice and never leaks other turns', async (t) => {
  const c = office(t)
  c.settings({ ui: 'en' })
  await c.dispatch('select', { project: 'chat' })
  const a = await finish(c, c.newRun({ request: 'Private earlier message' }))
  const b = await finish(c, c.newRun({ parent: a.id, request: 'Later question' }))
  const html = c.report(b)
  assert.equal(c.state().usage.total.calls, 1)
  assert.equal((await c.dispatch('analytics', { mode: b.mode, run: b.id })).total.calls, 1)
  assert.equal((await c.dispatch('analytics', { mode: b.mode, filter: { thread: a.id } })).total.calls, 2)
  assert.match(html, /Model and plan/)
  assert.match(html, /Later question/)
  assert.doesNotMatch(html, /Private earlier message|Work breakdown|Verification|No vote|İş bölümü/)
  assert.equal(c.preview({ kind: 'report', id: b.id }).text, html)
})
test('empty or invalidated test results are clearly labelled in a printed report', async (t) => {
  const c = office(t)
  c.settings({ ui: 'en' })
  const j = await finish(c, c.newRun({ request: 'A report check' }))
  j.test = { code: 0, empty: true, command: 'test', output: 'Ran 0 tests' }
  const html = c.report(j)
  assert.doesNotMatch(html, /Passed|Geçti/)
  assert.match(html, /0 tests/)
  j.test = { ...j.test, empty: false, stale: true }
  assert.doesNotMatch(c.report(j), /Passed|Geçti/)
  assert.match(c.report(j), /Content-Security-Policy/)
})

import { chartMeasure, chartSelection, chartOrder } from '../lib/trends.mjs'
import { percent, setLanguage } from '../lib/i18n.mjs'
test('quota charts preserve scopes and projects without stacking percentages or currencies', (t) => {
  const r = make(t)
  save(r, [
    call('vibeGlm', 280000),
    call('mistral', 120000, { project: 'chat' }),
    call('grok', 40000, { project: 'q' }),
  ])
  for (const [pool, currency] of [
    ['mistral', 'EUR'],
    ['cursor', 'USD'],
  ]) {
    for (const n of [0, 1]) {
      const at = now - (1 - n) * 12000
      r.ledger.observe(
        snap(
          pool,
          sample(10 + n * 4, at, { period: 'month', money: { used: 1 + n * 2, cap: 50, currency } }),
          sample(20 + n * 2, at, { period: 'week' }),
        ),
        now,
      )
    }
  }
  const a = get(r, { split: 'project' })
  const selected = chartSelection(a.trends, 'tokens')
  assert.equal(selected.quotas.length, 4)
  assert.equal(selected.amounts.length, 2)
  assert.equal(selected.active, undefined)
  const week = a.trends.find((x) => x.pool === 'mistral' && x.period === 'week')
  const s = chartSelection(a.trends, week.id)
  assert.equal(s.tab, 'quota')
  const cell = chartMeasure(a.series[19], s)
  assert.equal(cell.value, 2)
  assert.equal(cell.tokens, 400000)
  assert.equal(cell.calls, 2)
  assert.equal(a.series[19].tokens, 440000)
  assert.equal(cell.split.p, 1.4)
  assert.equal(cell.split.chat, 0.6)
  assert.equal(cell.split.q, undefined)
  assert.equal(chartMeasure(a.series[20], s).value, null)
  assert.deepEqual(
    chartOrder(a.groups.project, a.series, s).map((x) => x.id),
    ['p', 'chat'],
  )
  const eur = chartSelection(a.trends, selected.amounts.find((m) => m.currency === 'EUR').id)
  const usd = chartSelection(a.trends, selected.amounts.find((m) => m.currency === 'USD').id)
  assert.equal(eur.tab, 'amounts')
  assert.equal(chartMeasure(a.series[19], eur).split.p, 1.4)
  assert.equal(chartMeasure(a.series[19], usd).split.q, 2)
  assert.equal(chartMeasure(a.series[19], usd).split.p, undefined)
  assert.equal(chartMeasure(a.series[19], usd).tokens, 40000)
  assert.equal(chartMeasure(a.series[19], usd).calls, 1)
  const b = get(r, { split: 'model', filter: { project: 'chat' } })
  assert.equal(b.trends.length, 3)
  assert.equal(chartMeasure(b.series[19], eur).value, 0.6)
  assert.equal(chartSelection(b.trends, usd.active.id).tab, 'tokens')
})
test('API cost charts show captured estimates, holdouts stay outside spending and reference prices stay independent', (t) => {
  const r = make(t)
  const api = call('apiOpen', 10000),
    held = call('apiMist', 999999)
  Object.assign(api, { pricing: { budget: 10 }, cost: 0.05, hold: false })
  Object.assign(held, { pricing: { budget: 20 }, cost: 3.22, hold: true })
  const ref = call('opus', 4000)
  ref.meter.referenceUsd = 0.4
  save(r, [api, held, ref])
  const a = get(r, { split: 'pool' })
  assert.equal(a.trends.length, 2)
  const sl = chartSelection(a.trends, a.trends.find((x) => x.kind === 'api').id)
  assert.equal(chartMeasure(a.series[19], sl).value, 0.05)
  assert.deepEqual(
    chartOrder(a.groups.pool, a.series, sl).map((x) => x.id),
    ['openaiApi'],
  )
  assert.equal(a.total.held, 3.22)
  assert.equal(a.total.api, 0.05)
  const price = chartSelection(a.trends, a.trends.find((x) => x.kind === 'reference').id)
  assert.equal(chartMeasure(a.series[19], price).value, 0.4)
})
test('a chart has no quota tab without deltas and never gets one from a rehearsal', (t) => {
  const r = make(t)
  const v = call('sol', 40, { mode: 'demo' })
  v.meter.referenceUsd = 2.3
  save(r, [v, call('astra', 500)])
  for (const a of [get(r), get(r, { mode: 'demo' })]) {
    assert.equal(a.trends.length, 0)
    assert.equal(chartSelection(a.trends, 'points|claude|week|all|').tab, 'tokens')
    const s = chartSelection(a.trends, 'calls')
    assert.equal(chartMeasure(a.series[19], s).value, 1)
  }
})
test('very small nonzero consumption is never rounded to zero or full remaining', () => {
  try {
    setLanguage('en')
    assert.equal(percent(0.0002, 1), '<0.1%')
    assert.equal(percent(99.9998, 1), '>99.9%')
    assert.equal(percent(0, 1), '0.0%')
    assert.equal(percent(100, 1), '100.0%')
    assert.equal(percent(0.91), '1%')
    assert.equal(percent(0.23), '<1%')
    assert.equal(percent(130, 1), '130.0%')
    setLanguage('tr')
    assert.equal(percent(0.001, 1), '<%0,1')
  } finally {
    setLanguage('tr')
  }
})

import { sampleLedger } from './usage-sample.mjs'
test('a million-token project separates hosted GLM, general chat, prior month, API and quota history', async (t) => {
  const c = office(t)
  const id = sampleLedger(c, now)
  const a = analytics(c.ledger, c.projects, { split: 'pool', filter: { project: id } }, now)
  assert.equal(a.total.tokens, 1000000)
  assert.equal(a.previous.total.tokens, 560000)
  const counts = Object.fromEntries(a.groups.model.map((x) => [x.agent, x.tokens]))
  assert.deepEqual(counts, {
    astra: 280000,
    vibeGlm: 200000,
    opus: 220000,
    neon: 100000,
    mistral: 120000,
    grok: 80000,
  })
  const v = a.groups.pool.find((x) => x.id === 'mistral')
  assert.equal(v.tokens, 320000)
  assert.ok(Math.abs(v.amounts[0].amount - 4) < 0.00001)
  assert.ok(Math.abs(v.children[0].limits['mistral/month/all/EUR'].amount - 2.5) < 0.0001)
  assert.ok(Math.abs(a.total.limits['codex/week/all/'].points - 2) < 0.00001)
  assert.equal(a.total.api, 0)
  const b = analytics(c.ledger, c.projects, { split: 'project' }, now)
  assert.equal(b.total.tokens, 1092000)
  assert.equal(b.total.amounts.length, 2)
  assert.ok(Math.abs(b.total.api - 0.068) < 1e-8)
  assert.deepEqual(
    b.groups.project.map((r) => r.tokens),
    [1000000, 58000, 34000],
  )
  assert.equal(b.trends.filter((x) => x.kind === 'points').length, 6)
  assert.equal(b.trends.filter((x) => x.kind === 'amount').length, 2)
  assert.equal(b.trends.filter((x) => x.kind === 'api').length, 1)
  assert.equal(b.trends.filter((x) => x.kind === 'reference').length, 1)
  assert.throws(() => sampleLedger(c, now))
  const disk = office(t, { folder: temp(t) })
  assert.throws(() => sampleLedger(disk, now))
})

function openAttempt(id, patch = {}) {
  return { ...call(id, 1, patch), busy: true, finished: undefined, outcome: undefined, meter: undefined }
}
const reading = (used, at) =>
  snap('mistral', sample(used, at, { period: 'month', money: { currency: 'EUR', used: used / 2, cap: 50 } }))
test('a live ClaWus increase that arrives before both CLI replies is allocated exactly once when both settle', (t) => {
  const r = make(t)
  r.ledger.observe(reading(20, now - 9000), now)
  const a = openAttempt('mistral'),
    b = openAttempt('vibeGlm', { project: 'q' })
  const skipped = openAttempt('mistral', { mode: 'demo' })
  const later = openAttempt('mistral', { at: now - 50 })
  save(r, [a, b, skipped, later])
  const cut = reading(24, now - 5000)
  r.ledger.observe(cut, now)
  r.ledger.observe(cut, now)
  assert.deepEqual(get(r).total.limits, {})
  const pending = r.get('meter-pending', [])
  assert.equal(pending.length, 1)
  assert.deepEqual(new Set(pending[0].ids), new Set([a.id, b.id]))
  assert.ok(!JSON.stringify(pending).includes('project'))
  settle({ now: now - 4000 }, a, { in: 20, out: 280 })
  save(r, [a, b])
  assert.deepEqual(get(r).total.limits, {})
  settle({ now: now - 3000 }, b, { in: 10, out: 90 })
  save(r, [a, b])
  r.ledger.observe(cut, now)
  const key = 'mistral/month/all/EUR'
  assert.equal(get(r).total.limits[key].points, 4)
  assert.equal(get(r, { filter: { project: 'q' } }).total.limits[key].amount, 0.5)
  assert.equal(get(r, { filter: { project: 'p' } }).total.limits[key].amount, 1.5)
  assert.deepEqual(r.get('meter-pending', []), [])
  assert.equal(r.db.prepare('select count(*) n from allocations').get().n, 2)
})
test('overlapping account snapshots remain attributable across a delayed relay delivery and a reopened database', (t) => {
  const dir = temp(t)
  const r = make(t, dir)
  const a = openAttempt('mistral'),
    b = call('vibeGlm', 100)
  r.ledger.observe(reading(10, now - 9000), now)
  save(r, [a, b])
  r.ledger.observe(reading(12, now - 5000), now)
  r.close()
  const restored = make(t, dir)
  const book = restored.ledger.loadBook(blankBook())
  const ticket = book.calls.find((c) => c.id === a.id)
  assert.ok(ticket.busy)
  settle({ now: now - 500 }, ticket, { in: 60, out: 40 })
  restored.saveBook(book)
  // Reading measured before the answer, delivered after it.
  restored.ledger.observe(reading(14, now - 1900), now, book)
  restored.ledger.observe(reading(14, now - 1900), now, book)
  const key = 'mistral/month/all/EUR'
  assert.equal(get(restored).total.limits[key].points, 4)
  const glm = get(restored, { filter: { model: 'mistral/glm-5-3' } })
  assert.equal(glm.total.limits[key].points, 1)
  assert.deepEqual(book.rates, {})
  assert.deepEqual(restored.get('meter-pending'), [])
})
test('an interrupted call with no token counts cannot charge a neighbour for its share', (t) => {
  const r = make(t)
  const a = openAttempt('mistral'),
    b = call('vibeGlm', 100)
  r.ledger.observe(reading(10, now - 9000), now)
  save(r, [a, b])
  r.ledger.observe(reading(12, now - 5000), now)
  Object.assign(a, { busy: false, finished: now - 3000, outcome: 'interrupted' })
  save(r, [a, b])
  assert.deepEqual(r.get('meter-pending'), [])
  assert.deepEqual(get(r).total.limits, {})
})

test('audit and failure shares respect filters, missing receipts, estimates and overlap', (t) => {
  const r = make(t)
  const ok = call('astra', 300, { stage: 'final' })
  const check = call('neon', 100, { stage: 'quality', verdict: 'revise' })
  const redo = call('carbon', 20, { stage: 'quality' })
  const failed = call('grok', 1, { stage: 'final' })
  const active = call('carbon', 10, { stage: 'quality' })
  check.meter.source = 'reported'
  redo.meter.source = 'estimate'
  redo.outcome = 'invalid'
  failed.outcome = 'provider'
  failed.meter = null
  active.busy = true
  save(r, [ok, check, redo, failed, active])
  const data = get(r),
    w = data.performance
  assert.equal(data.total.tokens, 420)
  assert.deepEqual(w.auditCost, { calls: 2, missing: 0, tokens: 120, estimated: 1 })
  assert.deepEqual(w.failedCost, { calls: 2, missing: 1, tokens: 20, estimated: 1 })
  assert.equal(w.failedTokens, 20)
  const a = get(r, { filter: { pool: 'codex' } }).performance
  assert.equal(a.auditCost.calls + a.failedCost.calls, 0)
  const b = get(r, { filter: { stage: 'quality' } }).performance
  assert.equal(b.failedCost.missing, 0)
  assert.equal(b.failedCost.calls, 1)
})
test('workflow efficiency separates duration, active time, delivery and verdict under filters', (t) => {
  const r = make(t)
  const a = call('astra', 200, { stage: 'final', effort: 'max' })
  const b = call('neon', 100, { stage: 'quality', verdict: 'revise', at: a.at + 100 })
  const d = call('astra', 300, { stage: 'chat', effort: 'ultra', at: a.at + 1200 })
  save(r, [a, b, d])
  const data = get(r),
    w = data.performance
  assert.deepEqual([w.processMs, w.activeMs, w.medianMs], [600, 500, 200])
  assert.equal(w.crew.results, 1)
  assert.equal(w.solo.results, 1)
  assert.equal(w.audit.revise, 1)
  assert.equal(w.coordination, 100)
  assert.equal(get(r, { filter: { pool: 'codex' } }).performance.coordination, 0)
  assert.equal(get(r, { filter: { pool: 'codex' } }).groups.model.length, 2)
  assert.match(data.groups.model[0].title, /Ultra/)
  assert.match(data.groups.model[1].title, /Max/)
  const csv = csvReport(r.ledger, projects, {}, now)
  assert.ok(csv.includes('quality_verdict'))
  assert.match(csv, /revise/)
  assert.match(csv, /ultra/)
})
test('paired attempts keep a separate count and timeline alongside older group and direct attempts', (t) => {
  const r = make(t)
  const a = call('carbon', 120, { stage: 'final', workflow: 'pair' })
  const b = call('astra', 92, { stage: 'quality', workflow: 'pair', at: a.at + 250, run: a.run })
  const d = call('sol', 61, { stage: 'chat', at: a.at + 20 })
  const e = call('mistral', 107, { stage: 'final', at: a.at + 20 })
  save(r, [a, b, d, e])
  const w = get(r).performance
  assert.equal(w.activeMs, 420)
  assert.deepEqual([w.solo.activeMs, w.pair.activeMs, w.crew.activeMs], [200, 400, 200])
  assert.deepEqual([w.solo.tokens, w.pair.tokens, w.crew.tokens], [61, 212, 107])
  assert.deepEqual([w.pair.runs, w.pair.calls, w.pair.results], [1, 2, 1])
  assert.match(csvReport(r.ledger, projects, {}, now), /pair/)
})
test('a job that changed its workflow counts once, in the last one', (t) => {
  const r = make(t)
  const a = call('astra', 92, { stage: 'chat' })
  const b = call('carbon', 120, { stage: 'final', workflow: 'pair', at: a.at + 500, run: a.run })
  const c = call('sol', 61, { stage: 'chat', at: a.at + 20 })
  save(r, [b, a, c])
  const w = get(r).performance
  assert.equal(w.runs, 2)
  assert.equal(w.moved, 1)
  assert.deepEqual([w.solo.runs, w.pair.runs], [1, 1])
  assert.deepEqual([w.solo.calls, w.solo.tokens, w.pair.tokens], [2, 153, 120])
  assert.equal(w.solo.runs + w.pair.runs + w.squad.runs + w.crew.runs + w.discuss.runs, w.runs)
})
test('unpriced zero references are not presented as a free bill, metered zero is preserved', (t) => {
  const r = make(t)
  const a = call('mistral', 0)
  a.meter.referenceUsd = 0
  save(r, [a])
  const data = get(r)
  assert.equal(data.total.referenceCount, 0)
  assert.ok(!data.trends.some((v) => v.kind === 'reference'))
  assert.equal(data.total.reportedCalls, 1)
  assert.equal(data.total.reported, 0)
})
