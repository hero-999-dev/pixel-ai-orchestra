import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { office, opts, agent, snap, windowOf } from './helpers.mjs'
import { previewStep, quotaSummary, localScope, LOW_MARGIN } from '../lib/smart.mjs'
import { statusOf } from '../lib/capacity.mjs'
import { costBound } from '../lib/capacity.mjs'

// PAO-21F: fixes accepted from the PAO-21E review. No model or paid API call.
const here = path.dirname(fileURLToPath(import.meta.url))
const plan = (m = {}) => ({ kind: 'pair', risk: false, reasons: ['feature'], ceiling: 3, plannedParts: 0, ...m })
const produce = { step: 'produce', reason: 'start_single' }
const unmeasured = { step: 'wait', reason: 'unmeasured' }
const reserveAsk = { step: 'ask', reason: 'reserve' }
const quotaWait = { step: 'wait', reason: 'quota' }
const noTurn = (t, extra = {}) => {
  let calls = 0
  const c = office(t, {
    ...extra,
    turn: async () => {
      calls++
      throw new Error('no model call in a preview')
    },
  })
  return { c, calls: () => calls }
}

// 1. Missing measurement is not a full quota.
test('statusOf marks a strict missing reading without changing the ready decision', () => {
  const base = opts()
  const strict = { ...base, rules: { ...base.rules, strict: true } }
  const missing = statusOf(agent('opus'), strict)
  assert.equal(missing.ready, false)
  assert.equal(missing.reason, 'Güncel ölçüm yok')
  assert.equal(missing.unmeasured, true)
  const free = statusOf(agent('opus'), base)
  assert.equal(free.ready, true)
  assert.equal(free.unmeasured, false)
  // A real quota pause next to the missing reading is a quota block.
  const paused = { ...strict, book: { ...strict.book, sleeps: { 'live:claude': { until: base.now + 60000 } } } }
  const both = statusOf(agent('opus'), paused)
  assert.equal(both.ready, false)
  assert.equal(both.unmeasured, false)
  const full = statusOf(agent('opus'), { ...base, snapshot: snap('claude', windowOf(95)) })
  assert.equal(full.ready, false)
  assert.equal(full.unmeasured, false)
})

test('Quota summary reads a strict missing reading as unknown, never blocked', () => {
  assert.equal(quotaSummary([{ ready: false, unmeasured: true, known: false, rest: 43 }]), 'unknown')
  assert.equal(quotaSummary([{ ready: false, unmeasured: false, known: true, rest: 5 }]), 'blocked')
  assert.equal(
    quotaSummary([
      { ready: false, unmeasured: false, known: true, rest: 5 },
      { ready: false, unmeasured: true, known: false, rest: 43 },
    ]),
    'unknown',
  )
  assert.equal(quotaSummary([{ ready: false, unmeasured: 'yes' }]), 'blocked')
  assert.deepEqual(previewStep(plan(), { strict: true, quota: quotaSummary([{ ready: false, unmeasured: true }]) }), unmeasured)
})

test('Strict forecast without any reading waits as unmeasured', async (t) => {
  const { c, calls } = noTurn(t)
  c.updateProject({ smart: true, mode: 'live', members: ['opus', 'fable'], boss: 'opus', rules: { apiRouting: 'off' } })
  const f = await c.dispatch('forecast', { strict: true })
  assert.equal(f.eligible, 0)
  assert.equal(f.status, 'blocked')
  assert.deepEqual(f.next, unmeasured)
  assert.equal(calls(), 0)
})

// 2. "low" is reachable.
test('Quota summary low uses reserve plus the named margin', () => {
  assert.equal(LOW_MARGIN, 10)
  const one = (rest, reserve) => quotaSummary([{ ready: true, known: true, rest }], reserve)
  assert.equal(one(22, 12), 'low')
  assert.equal(one(23, 12), 'ok')
  assert.equal(one(22), 'low')
  assert.equal(one(23), 'ok')
  assert.equal(one(10, 0), 'low')
  assert.equal(one(11, 0), 'ok')
  assert.equal(one(22, NaN), 'low')
  assert.equal(one(23, NaN), 'ok')
  assert.equal(one(22, null), 'low')
  assert.equal(one(23, null), 'ok')
})

test('Forecast reaches low through real statusOf windows', async (t) => {
  const expected = { 87: reserveAsk, 80: reserveAsk, 70: produce }
  for (const [used, next] of Object.entries(expected)) {
    const { c, calls } = noTurn(t, { snapshot: snap('claude', windowOf(Number(used))) })
    c.updateProject({
      smart: true,
      mode: 'live',
      members: ['opus', 'fable'],
      boss: 'opus',
      rules: { apiRouting: 'off', reserve: 12 },
    })
    const f = await c.dispatch('forecast')
    assert.equal(f.eligible, 2, used)
    assert.deepEqual(f.next, next, used)
    assert.equal(calls(), 0)
  }
})

// 3. A paid API measured by the ledger.
test('Quota summary counts a fresh ledger window as measured', () => {
  const api = (rest, fresh = true) => ({
    ready: true,
    known: false,
    rest,
    windows: [{ period: 'month', scope: 'all', source: 'ledger', fresh }],
  })
  assert.equal(quotaSummary([api(90)]), 'ok')
  assert.equal(quotaSummary([api(16)]), 'low')
  assert.equal(quotaSummary([api(90, false)]), 'unknown')
  assert.equal(quotaSummary([{ ...api(90), windows: [{ source: 'local', fresh: true }] }]), 'unknown')
})

test('Forecast rates a ready paid API by its budget share without spending', async (t) => {
  const pricing = { useApi: true, inputRate: 2, outputRate: 5 }
  const amount = costBound(pricing)
  for (const [budget, next] of [
    [10, produce],
    // amount / budget ≈ 84 %, so 16 % is left and the call still fits.
    [Math.ceil((amount / 0.84) * 1e6) / 1e6, reserveAsk],
  ]) {
    const { c, calls } = noTurn(t)
    // Smart mode needs a team; both paid APIs share the same budget share.
    c.updateProject({ smart: true, mode: 'live', boss: 'apiClaude', members: ['apiClaude', 'apiGem'] })
    c.settings({
      overrides: { apiClaude: { model: 'api-example' }, apiGem: { model: 'api-other' } },
      policies: { anthropicApi: { ...pricing, budget }, geminiApi: { ...pricing, budget } },
    })
    const f = await c.dispatch('forecast')
    assert.equal(f.eligible, 2, String(budget))
    assert.deepEqual(f.next, next, String(budget))
    assert.equal(c.state().limits.apiClaude.spent, 0)
    assert.equal(c.state().limits.apiGem.spent, 0)
    assert.equal(c.book.calls.length, 0)
    assert.equal(calls(), 0)
  }
})

// 4. Only accounts that can take the first step.
test('Forecast summary covers image capable accounts and only the manager without handoff', async (t) => {
  const run = async (rules, photos) => {
    const claude = snap('claude', windowOf(87))
    const { c } = noTurn(t, {
      snapshot: { ...claude, providers: { ...claude.providers, ...snap('google', windowOf(10)).providers } },
    })
    c.updateProject({ smart: true, mode: 'live', members: ['neon', 'opus'], boss: 'opus', rules: { apiRouting: 'off', ...rules } })
    return (await c.dispatch('forecast', { photos })).next
  }
  // Neon has room but no image support; Opus is near its reserve.
  assert.deepEqual(await run({}, 0), produce)
  assert.deepEqual(await run({}, 1), reserveAsk)
  // Without handoff only the manager (Opus) counts.
  assert.deepEqual(await run({ autoHandoff: false }, 0), reserveAsk)
})

test('Forecast summary is blocked when no first-step candidate remains', async (t) => {
  const { c } = noTurn(t)
  c.updateProject({
    smart: true,
    mode: 'live',
    members: ['neon', 'opus'],
    boss: 'neon',
    rules: { apiRouting: 'off', autoHandoff: false },
  })
  const f = await c.dispatch('forecast', { photos: 1 })
  assert.equal(f.status, 'blocked')
  assert.deepEqual(f.next, quotaWait)
})

test('A blocked forecast never recommends production', async (t) => {
  const { c, calls } = noTurn(t)
  const pricing = { useApi: true, budget: 10, inputRate: 2, outputRate: 5 }
  // The first paid call fits the task ceiling, the second one does not.
  c.updateProject({
    smart: true,
    mode: 'live',
    boss: 'apiClaude',
    members: ['apiClaude', 'apiGem'],
    rules: { apiLimit: costBound(pricing) * 1.5 },
  })
  c.settings({
    overrides: { apiClaude: { model: 'api-example' }, apiGem: { model: 'api-other' } },
    policies: { anthropicApi: pricing, geminiApi: pricing },
  })
  const f = await c.dispatch('forecast', { scope: localScope('Ödeme hatasını düzelt') })
  assert.equal(f.eligible, 2)
  assert.equal(f.used, 1)
  assert.equal(f.status, 'blocked')
  // The first step alone would be production; the blocked result removes it.
  assert.deepEqual(previewStep(f.smart, { quota: 'ok' }), produce)
  assert.equal(f.next, undefined)
  assert.ok(!Object.hasOwn(f, 'next'))
  assert.equal(c.state().limits.apiClaude.spent, 0)
  assert.equal(c.book.calls.length, 0)
  assert.equal(calls(), 0)
})

// 5. previewStep input guards.
test('Preview step opens a vote only for two or more requested voters', () => {
  for (const requestedVoters of [0, 1, -2, 2.5, '3', NaN, null])
    assert.deepEqual(previewStep(plan({ requestedVoters }), { quota: 'ok' }), produce, String(requestedVoters))
  for (const requestedVoters of [2, 5])
    assert.deepEqual(previewStep(plan({ requestedVoters }), { quota: 'ok' }), { step: 'keep', reason: 'user_choice' })
})

test('Preview step rejects arrays and non-objects and floors modules at one', () => {
  for (const input of [[], [plan()], 'pair', 5, true, null, undefined]) assert.equal(previewStep(input, { quota: 'ok' }), null)
  for (const plannedParts of [0, -3, 1.5, 'x', undefined, 1, 4])
    assert.deepEqual(previewStep(plan({ plannedParts }), { quota: 'ok' }), produce, String(plannedParts))
})

// Mixed status lists.
test('Quota summary ignores malformed entries and unmeasured ready accounts', () => {
  const list = [
    null,
    'ready',
    { ready: false, known: true, rest: 90 },
    { ready: true, known: false, rest: 43 },
    { ready: true, known: true, rest: 15 },
  ]
  assert.equal(quotaSummary(list, 12), 'low')
  assert.equal(quotaSummary([...list, { ready: true, known: true, rest: 60 }], 12), 'ok')
  assert.equal(quotaSummary([null, 'x', 3]), 'blocked')
  assert.equal(quotaSummary([{ ready: true, known: true, rest: NaN }, { ready: true, known: false, rest: 90 }]), 'unknown')
})

// 6. The next step line flows as a single line.
test('Next step bold label stays inline', () => {
  const css = readFileSync(path.join(here, '../renderer/smart.css'), 'utf8')
  const rule = css.match(/\.decision \.next-step b \{([^}]*)\}/)
  assert.ok(rule, 'rule exists')
  assert.match(rule[1], /display:\s*inline;/)
  // It must come after the shared flex rule it overrides.
  assert.ok(css.indexOf('.decision .next-step b {') > css.indexOf('.decision b,'))
})
