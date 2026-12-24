import assert from 'node:assert/strict'
import { test } from 'node:test'
import { opts, snap, windowOf, agent } from './helpers.mjs'
import { normalizeRules, rules, estimateCalls, modelPool, quotaPool, applicable } from '../lib/catalog.mjs'
import {
  normalizeSnapshot,
  monthStart,
  nextMonth,
  OfficeError,
  statusOf,
  rank,
  reserve,
  settle,
  costBound,
  pressureEstimate,
} from '../lib/capacity.mjs'
import { Repository } from '../lib/repository.mjs'
const now = new Date(2026, 11, 20, 19, 51).getTime(),
  H = 3600000
const ctx = () => opts(now)
const win = (pct, delta = {}) => windowOf(pct, { observed: now - 600000, reset: now + H, ...delta })
const job = (team = ['astra', 'sol', 'fable', 'neon', 'mistral']) => ({
  id: 'job',
  projectId: 'project',
  boss: 'astra',
  team: team.map(agent),
  used: 0,
  mode: 'live',
  rules: { ...rules },
  attachments: [],
})
const branch = { stage: 'branch' }
const apiConfig = { inputRate: 2, outputRate: 12, budget: 4, useApi: true }
test('normalization clamps parallel work, reviews, retries and protected quota', () => {
  const r = normalizeRules({
    parts: 80,
    reviewers: 0,
    parallel: 999,
    rounds: 8,
    reserve: -15,
    maxCalls: 1234,
  })
  assert.deepEqual([r.parts, r.reviewers, r.parallel, r.rounds, r.reserve, r.maxCalls], [5, 1, 5, 3, 0, 96])
  assert.equal(estimateCalls(rules), 14)
  assert.equal(estimateCalls({ ...rules, parts: 1, reviewers: 4, rounds: 3 }), 23)
})
test('untrusted snapshots reject invalid values and scopes. Money available only for measured pools', () => {
  const o = snap(
    'claude',
    win(99, { money: { currency: 'USD', used: 10, cap: 15 } }),
    win(NaN),
    win(-1),
    win(101),
    win(3, { period: 'decade' }),
    win(0, { scope: 'prototype' }),
    win(null),
    null,
  )
  assert.equal(o.providers.claude.windows.length, 1)
  assert.equal(o.providers.claude.windows[0].money, undefined)
  assert.deepEqual(normalizeSnapshot({ schema: 2, providers: o.providers }).providers, {})
})
test('same-provider subscriptions share a quota. Google has isolated external and Gemini pools', () => {
  assert.equal(quotaPool(agent('neon')), 'google')
  assert.equal(quotaPool(agent('googleOpus')), 'google.external')
  assert.equal(modelPool(agent('opus')), 'opus')
  assert.equal(quotaPool(agent('vibeGlm')), quotaPool(agent('mistral')))
  assert.notEqual(quotaPool(agent('glm')), quotaPool(agent('vibeGlm')))
})
test('only the newest applicable Neon group counts for this period', () => {
  const s = snap(
    'google',
    win(72, { scope: 'gemini' }),
    win(93, { scope: 'neon', observed: now - 20 }),
    win(65, { scope: 'gemini', period: 'week' }),
    win(8, { scope: 'external' }),
  )
  assert.deepEqual(
    applicable(s, agent('neon')).map((w) => w.used),
    [93, 65],
  )
  assert.deepEqual(
    applicable(s, agent('googleOpus')).map((w) => w.used),
    [8],
  )
})
test('a provider-specific weekly Fable limit does not put Sonnet to sleep', () => {
  const c = ctx()
  c.snapshot = snap('claude', win(13), win(97, { scope: 'fable', period: 'week', reset: now + 48 * H }))
  assert.equal(statusOf(agent('fable'), c).until, now + 48 * H)
  assert.equal(statusOf(agent('sonnet'), c).ready, true)
})
test('hard remaining threshold includes in-flight reservations across projects', () => {
  const c = ctx()
  c.snapshot = snap('codex', win(87))
  const a = job(['astra', 'sol'])
  const b = { ...job(['sol']), id: 'other', projectId: 'elsewhere' }
  const { ticket } = reserve(c, a, { ...branch, force: 'astra' })
  assert.equal(statusOf(agent('sol'), c).ready, false)
  assert.throws(
    () => reserve(c, b, branch),
    (e) => e.code === 'waiting' && e.until === now + H,
  )
  assert.equal(b.used, 0)
  c.snapshot = snap('codex', win(87, { observed: now + 500 }))
  c.now = now + 1000
  assert.equal(statusOf(agent('sol'), c).ready, false)
  settle(c, ticket, { in: 20, out: 30 })
  assert.equal(statusOf(agent('sol'), c).ready, false)
  c.snapshot = snap('codex', win(85, { observed: now + 1001 }))
  assert.equal(statusOf(agent('sol'), c).ready, true)
})
test('local call limit reopens exactly at the start of the next five-hour window', () => {
  const c = ctx(),
    j = job(['vibeGlm'])
  c.policies.mistral = { h5: 1 }
  const { ticket } = reserve(c, j, branch)
  settle(c, ticket)
  assert.equal(statusOf(agent('mistral'), c).until, now + 5 * H)
  c.now = now + 5 * H
  assert.equal(statusOf(agent('mistral'), c).ready, true)
})
test('local weekly and monthly budgets honor the later applicable reset time', () => {
  const c = ctx(),
    j = job(['neon'])
  c.policies.google = { week: 1, month: 1 }
  const { ticket } = reserve(c, j, branch)
  settle(c, ticket)
  assert.equal(statusOf(agent('neon'), c).until, nextMonth(now))
  c.now = nextMonth(now)
  assert.equal(statusOf(agent('neon'), c).ready, true)
  assert.equal(monthStart(c.now), c.now)
})
test('manual cutoffs include every model in a subscription even for separate provider windows', () => {
  const c = ctx()
  c.policies.google = { h5: 1 }
  reserve(c, job(['googleOpus']), branch)
  assert.equal(statusOf(agent('neon'), c).ready, false)
  assert.equal(statusOf(agent('sonnet'), c).ready, true)
})
test('one current short window does not erase an unconfirmed weekly renewal in strict mode', () => {
  const c = ctx()
  const a = agent('fable')
  c.rules.strict = true
  const week = win(100, { period: 'week', reset: now, source: 'service' })
  c.snapshot = snap('claude', win(0), week)
  let state = statusOf(a, c)
  assert.equal(state.ready, false)
  assert.equal(state.rechecking, true)
  assert.equal(state.known, false)
  assert.equal(state.until, now + 60000)
  assert.match(state.reason, /ölçüm/)
  const j = job(['fable'])
  j.rules.strict = true
  assert.throws(() => reserve(c, j, branch), { code: 'waiting', until: now + 60000 })
  assert.equal(c.book.calls.length, 0)
  assert.equal(j.used, 0)
  state = statusOf(a, { ...c, now: now + 600001 })
  assert.equal(state.ready, false)
  assert.equal(state.until, 0, 'no indefinite automatic checks')
  assert.equal(statusOf(a, { ...c, rules: { strict: false } }).ready, true)
  c.snapshot = snap('claude', win(0), { ...week, source: 'manual' })
  assert.equal(statusOf(a, c).until, 0, 'manual readings require a manual update')
  c.snapshot = snap('claude', win(0), { ...week, reset: now + H, observed: now, used: 0 })
  state = statusOf(a, c)
  assert.equal(state.rechecking, false)
  assert.equal(state.known, true)
  assert.equal(state.ready, true)
})
test('a stale model-specific window affects only the matching model under strict limits', () => {
  const c = ctx()
  c.rules.strict = true
  c.snapshot = snap('claude', win(20), win(3, { scope: 'fable', period: 'week', observed: now - 15 * H }))
  assert.equal(statusOf(agent('fable'), c).ready, false)
  assert.equal(statusOf(agent('opus'), c).ready, true)
})
test('strict mode disallows stale or reset windows while the accessible Cursor CLI can operate with local rules', () => {
  const c = ctx()
  c.rules.strict = true
  c.snapshot = snap('codex', win(0, { reset: now - 10 }), win(10, { period: 'week', observed: now - 14 * H }))
  assert.equal(statusOf(agent('astra'), c).ready, false)
  c.snapshot.providers.cursor = { windows: [], status: 'signed_out' }
  c.connections.cursor.access = 'catalogue'
  assert.equal(statusOf(agent('grok'), c).ready, false)
  c.rules.strict = false
  assert.equal(statusOf(agent('grok'), c).ready, true)
  c.connections.cursor.access = 'unknown'
  assert.equal(statusOf(agent('grok'), c).ready, true)
  assert.equal(statusOf(agent('grok'), c).known, false)
  c.connections.cursor.ready = false
  assert.equal(statusOf(agent('grok'), c).ready, false)
  c.connections.cursor.ready = true
  c.connections.cursor.access = 'signed_out'
  assert.equal(statusOf(agent('grok'), c).ready, false)
})
test('an image job can fail over to a vision-capable seat only', () => {
  const c = ctx(),
    j = job(['astra', 'neon', 'googleOpus', 'opus'])
  c.connections.codex.ready = false
  j.attachments = [{}]
  assert.equal(reserve(c, j, { stage: 'plan', usePhotos: true }).agent.id, 'opus')
  c.connections.claude.ready = false
  assert.throws(
    () => reserve(c, j, { stage: 'plan', usePhotos: true }),
    (e) => e.code === 'blocked',
  )
})
test('a rejected turn spends one attempt and creates a shared cooldown, isolated by mode', () => {
  const c = ctx(),
    j = job(['vibeGlm'])
  const { ticket } = reserve(c, j, branch)
  settle(c, ticket, null, new OfficeError('quota', 'wait', now + 200000))
  assert.equal(statusOf(agent('mistral'), c).until, now + 200000)
  assert.equal(statusOf(agent('mistral'), { ...c, mode: 'demo' }).ready, true)
  assert.equal(statusOf(agent('glm'), c).ready, true)
  assert.equal(j.used, 1)
  assert.equal(ticket.meter.source, 'unknown')
})
test('temporary cooldown without an exact reset is marked as an estimate', () => {
  const c = ctx()
  const { ticket } = reserve(c, job(['neon']), branch)
  settle(c, ticket, null, new OfficeError('quota', 'wait'))
  assert.equal(c.book.sleeps['live:google'].estimated, true)
  assert.equal(c.book.sleeps['live:google'].until, now + 900000)
  assert.ok(statusOf(agent('googleOpus'), c).ready)
})
test('a rehearsal ignores credentials and does not reserve paid API money', () => {
  const c = ctx(),
    j = job(['apiGem'])
  j.mode = 'demo'
  c.connections = {}
  const a = reserve(c, j, branch)
  assert.equal(a.ticket.cost, 0)
  assert.equal(a.ticket.hold, undefined)
})
test('API use is opt-in. The reserve captures the original rates across an in-flight settings change', () => {
  const c = ctx(),
    j = job(['apiOpen'])
  j.team[0].model = 'any'
  const a = j.team[0]
  assert.equal(statusOf(a, c).ready, false)
  const base = costBound(apiConfig)
  c.policies.openaiApi = { ...apiConfig, budget: base }
  const { ticket } = reserve(c, j, branch)
  assert.equal(ticket.cost, base)
  assert.equal(ticket.hold, true)
  assert.throws(
    () => reserve(c, j, branch),
    (e) => e.code === 'waiting',
  )
  c.policies.openaiApi = { ...apiConfig, inputRate: 50, outputRate: 99 }
  settle(c, ticket, { in: 100000, out: 1000 })
  assert.equal(ticket.hold, false)
  assert.equal(ticket.cost, 0.212)
  assert.equal(statusOf(a, c).spent, 0.212)
  c.now = nextMonth(now)
  assert.equal(statusOf(a, c).spent, 0)
})
test('unknown API usage remains reserved but is not called a measured charge', () => {
  const c = ctx(),
    j = job(['apiMist'])
  j.team[0].model = 'example'
  c.policies.mistralApi = apiConfig
  const { ticket } = reserve(c, j, branch)
  settle(c, ticket, null, new OfficeError('network', 'offline'))
  assert.equal(ticket.hold, true)
  assert.equal(ticket.cost, costBound(apiConfig))
})
test('a budget too small for even a single call is blocked, not automatically retried every month', () => {
  const c = ctx(),
    j = job(['apiMist'])
  j.team[0].model = 'mistral'
  c.policies.mistralApi = { ...apiConfig, budget: 0.000001 }
  assert.throws(
    () => reserve(c, j, branch),
    (e) => e.code === 'blocked',
  )
})
test('billing remains distinct for subscriptions and APIs', () => {
  const c = ctx()
  c.policies.glmApi = { ...apiConfig, useApi: false }
  assert.ok(statusOf(agent('glm'), c).ready)
  assert.ok(!statusOf({ ...agent('apiGLM'), model: 'glm-5' }, c).ready)
})
test('scheduling prefers measured healthy balances and distinct seats under pressure', () => {
  const c = ctx(),
    j = job()
  c.snapshot = snap('codex', win(9))
  Object.assign(c.snapshot.providers, snap('google', win(1)).providers, snap('claude', win(17)).providers)
  const x = reserve(c, j, branch)
  const y = reserve(c, j, { ...branch, already: [quotaPool(x.agent)], usedIds: [x.agent.id] })
  assert.notEqual(x.ticket.quotaPool, y.ticket.quotaPool)
  assert.notEqual(x.agent.id, y.agent.id)
  const off = rank(c, j, { ...branch, exclude: [x.agent.id, y.agent.id] })
  assert.ok(!off.some((i) => i.agent.id === x.agent.id))
})
test('minimum of 3 samples, history by stage, safety floor, manual override and age limits', () => {
  const c = ctx(),
    j = job(['mistral'])
  const r = new Repository()
  try {
    const at = now - 3000000
    const event = (n, t) => snap('mistral', win(n, { observed: t, reset: now + H }))
    r.ledger.observe(event(5, at), now, c.book)
    for (let i = 0; i < 3; i++) {
      c.now = at + 300000 * i + 30000
      const { ticket } = reserve(c, j, branch)
      settle(c, ticket, { in: 600, out: 400 })
      r.saveBook(c.book)
      r.ledger.observe(event(5 + 3 * (i + 1), at + 300000 * (i + 1)), now, c.book)
      if (i < 2) assert.equal(pressureEstimate(c.book, j.team[0], win(14), 'branch', now), null)
    }
    c.now = now
    c.snapshot = event(14, now - 30)
    assert.equal(statusOf(j.team[0], c).windows[0].reserveUnits, 3)
    assert.equal(statusOf(agent('vibeGlm'), c).windows[0].reserveUnits, 1)
    c.policies.mistral = { perCall: 0.5 }
    assert.equal(statusOf(j.team[0], c).windows[0].reserveUnits, 0.5)
    assert.equal(pressureEstimate(c.book, j.team[0], win(14), 'branch', now + 30 * 86400000), null)
  } finally {
    r.close()
  }
})
test('an attempt limit takes precedence even if every service is offline', () => {
  const c = ctx(),
    j = job(['sol'])
  c.connections = {}
  j.used = j.rules.maxCalls
  assert.throws(
    () => reserve(c, j, branch),
    (e) => e.code === 'limit',
  )
  assert.equal(c.book.calls.length, 0)
})
