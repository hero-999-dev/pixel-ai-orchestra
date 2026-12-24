import test from 'node:test'
import assert from 'node:assert/strict'
import { nextStep, steps, reasons } from '../lib/next-step.mjs'

// Fixed by Fable before the implementation (docs/karar-PAO-21B.md).
// The function is a preview: it never calls a model or reserves quota.
const base = {
  risk: false,
  planned: 'pair',
  explicit: {},
  attempts: 1,
  proposal: true,
  modules: 1,
  test: null,
  testable: false,
  failures: 0,
  uncertain: false,
  disagreement: false,
  review: null,
  specialist: false,
  council: false,
  callsLeft: 6,
  quota: 'ok',
  strict: false,
  tokensLeft: null,
  estimate: {},
}
const at = (patch) => nextStep({ ...base, ...patch })
const pick = (r) => [r.step, r.reason]
const passed = { status: 'passed', trusted: true }
const failed = { status: 'failed', trusted: true }
const FREE = { calls: 0, tokens: { low: 0, high: 0 } }

test('next step: exported codes are fixed', () => {
  assert.deepEqual(steps, ['keep', 'produce', 'fix', 'specialist', 'review', 'council', 'stop', 'wait', 'ask'])
  for (const code of [
    'user_choice',
    'start_single',
    'fix_part',
    'repeat_failure',
    'unresolved',
    'method_split',
    'ambiguity',
    'reviewed',
    'review_uncertain',
    'review_floor',
    'checks_passed',
    'baseline_solo',
    'test_permission',
    'no_evidence',
    'user_solo',
    'quota',
    'unmeasured',
    'no_calls',
    'reserve',
    'budget',
  ])
    assert.ok(reasons.includes(code), code)
  assert.equal(reasons.length, 20)
})

test('next step: an explicit team, vote or plan choice keeps the saved workflow', () => {
  for (const key of ['team', 'vote', 'plan']) {
    const r = at({ explicit: { [key]: true }, attempts: 0 })
    assert.deepEqual(pick(r), ['keep', 'user_choice'])
    assert.deepEqual(r.cost, FREE)
  }
  assert.deepEqual(pick(at({ explicit: { team: 'yes' }, attempts: 0 })), ['produce', 'start_single'])
})

test('next step: work starts with one producer', () => {
  const r = at({ attempts: 0, planned: 'crew', modules: 4 })
  assert.deepEqual(r, {
    step: 'produce',
    reason: 'start_single',
    wanted: null,
    required: false,
    verified: false,
    over: false,
    cost: { calls: 1, tokens: null },
  })
})

test('next step: low risk stops on trusted passing checks without a review call', () => {
  const r = at({ test: passed })
  assert.deepEqual(r, {
    step: 'stop',
    reason: 'checks_passed',
    wanted: null,
    required: false,
    verified: true,
    over: false,
    cost: FREE,
  })
  assert.deepEqual(pick(at({ test: passed, planned: 'crew', modules: 5 })), ['stop', 'checks_passed'])
})

test('next step: stale, empty or untrusted tests are not evidence', () => {
  for (const t of [
    { status: 'stale', trusted: true },
    { status: 'empty', trusted: true },
    { status: 'passed', trusted: false },
    { status: 'passed' },
    { status: 'failed', trusted: false },
  ])
    assert.deepEqual(pick(at({ test: t })), ['review', 'no_evidence'])
})

test('next step: a failed check returns only that part to its author first', () => {
  assert.deepEqual(pick(at({ test: failed, failures: 1 })), ['fix', 'fix_part'])
  assert.deepEqual(pick(at({ test: failed, failures: 0 })), ['fix', 'fix_part'])
  assert.deepEqual(pick(at({ test: passed, review: 'revise', failures: 1 })), ['fix', 'fix_part'])
})

test('next step: repeated failure escalates one level at a time', () => {
  assert.deepEqual(pick(at({ test: failed, failures: 2 })), ['specialist', 'repeat_failure'])
  assert.deepEqual(pick(at({ test: failed, failures: 3, specialist: true })), ['council', 'unresolved'])
  const r = at({ test: failed, failures: 4, specialist: true, council: true })
  assert.deepEqual(pick(r), ['ask', 'unresolved'])
  assert.equal(r.wanted, null)
  assert.deepEqual(r.cost, FREE)
})

test('next step: a method split goes to a specialist, then the council, then the owner', () => {
  assert.deepEqual(pick(at({ disagreement: true })), ['specialist', 'method_split'])
  assert.deepEqual(pick(at({ disagreement: true, modules: 3 })), ['council', 'method_split'])
  assert.deepEqual(pick(at({ disagreement: true, specialist: true })), ['council', 'method_split'])
  assert.deepEqual(pick(at({ disagreement: true, specialist: true, council: true })), ['ask', 'method_split'])
})

test('next step: open ambiguity adds a specialist once', () => {
  assert.deepEqual(pick(at({ uncertain: true, test: passed })), ['specialist', 'ambiguity'])
  assert.deepEqual(pick(at({ uncertain: true, specialist: true })), ['ask', 'ambiguity'])
})

test('next step: risk keeps the independent review even when tests pass', () => {
  const r = at({ risk: true, test: passed })
  assert.deepEqual(pick(r), ['review', 'review_floor'])
  assert.equal(r.required, true)
  assert.equal(r.verified, false)
  assert.deepEqual(pick(at({ risk: true, test: passed, review: 'pass' })), ['stop', 'reviewed'])
  assert.equal(at({ risk: true, test: passed, review: 'pass' }).verified, true)
  assert.deepEqual(pick(at({ risk: true, review: 'uncertain' })), ['ask', 'review_uncertain'])
  for (const review of ['stale', 'unavailable', null])
    assert.deepEqual(pick(at({ risk: true, review })), ['review', 'review_floor'])
  assert.deepEqual(pick(at({ explicit: { review: true }, test: passed })), ['review', 'review_floor'])
})

test('next step: a missing risk flag is treated as risky', () => {
  const { risk, ...rest } = base
  assert.deepEqual(pick(nextStep({ ...rest, test: passed })), ['review', 'review_floor'])
  assert.deepEqual(pick(at({ risk: 0, test: passed })), ['review', 'review_floor'])
})

test('next step: without evidence the starting plan decides', () => {
  const solo = at({ planned: 'solo' })
  assert.deepEqual(pick(solo), ['stop', 'baseline_solo'])
  assert.equal(solo.verified, false)
  assert.deepEqual(pick(at({ planned: 'pair', testable: true })), ['ask', 'test_permission'])
  assert.deepEqual(pick(at({ planned: 'squad' })), ['review', 'no_evidence'])
  assert.equal(at({ planned: 'squad' }).required, false)
  assert.deepEqual(pick(at({ planned: 'pair', review: 'stale' })), ['review', 'no_evidence'])
  assert.deepEqual(pick(at({ planned: 'pair', review: 'unavailable' })), ['ask', 'no_evidence'])
  assert.deepEqual(pick(at({ planned: 'pair', review: 'pass' })), ['stop', 'reviewed'])
  assert.deepEqual(pick(at({ planned: 'bogus' })), ['review', 'no_evidence'])
})

test('next step: one requested model blocks extra seats but not the review floor', () => {
  const r = at({ explicit: { solo: true }, test: failed, failures: 2 })
  assert.deepEqual(pick(r), ['ask', 'user_solo'])
  assert.equal(r.wanted, 'specialist')
  assert.deepEqual(pick(at({ explicit: { solo: true }, risk: true, test: passed })), ['review', 'review_floor'])
  assert.deepEqual(pick(at({ explicit: { solo: true }, test: failed, failures: 1 })), ['fix', 'fix_part'])
})

test('next step: a blocked or unmeasured quota waits without approving', () => {
  const r = at({ risk: true, test: passed, quota: 'blocked' })
  assert.deepEqual(r, {
    step: 'wait',
    reason: 'quota',
    wanted: 'review',
    required: true,
    verified: false,
    over: false,
    cost: { calls: 1, tokens: null },
  })
  assert.deepEqual(pick(at({ test: failed, failures: 1, quota: 'blocked' })), ['wait', 'quota'])
  assert.deepEqual(pick(at({ attempts: 0, quota: 'unknown', strict: true })), ['wait', 'unmeasured'])
  assert.deepEqual(pick(at({ attempts: 0, quota: 'unknown' })), ['produce', 'start_single'])
})

test('next step: the call ceiling and the reserve hold a required review and ask for the rest', () => {
  assert.deepEqual(pick(at({ risk: true, test: passed, callsLeft: 0 })), ['wait', 'no_calls'])
  const fix = at({ test: failed, failures: 1, callsLeft: 0 })
  assert.deepEqual(pick(fix), ['ask', 'no_calls'])
  assert.equal(fix.wanted, 'fix')
  // High risk, passing tests, low quota: the review stays required and nothing is approved.
  const held = at({ risk: true, test: passed, quota: 'low' })
  assert.deepEqual(pick(held), ['wait', 'reserve'])
  assert.equal(held.wanted, 'review')
  assert.equal(held.verified, false)
  assert.deepEqual(pick(at({ test: failed, failures: 2, quota: 'low' })), ['ask', 'reserve'])
  assert.deepEqual(pick(at({ test: passed, quota: 'low' })), ['stop', 'checks_passed'])
})

test('next step: estimates are reported and an unknown cost is never zero', () => {
  const estimate = {
    review: { calls: 1, low: 6000, high: 9000 },
    council: { calls: 5, low: 30000, high: 60000 },
    fix: { calls: 1, low: 0, high: 10 },
    specialist: { calls: 1, low: 900, high: 800 },
  }
  assert.deepEqual(at({ risk: true, test: passed, estimate }).cost, {
    calls: 1,
    tokens: { low: 6000, high: 9000 },
  })
  assert.deepEqual(at({ disagreement: true, modules: 2, estimate }).cost, {
    calls: 5,
    tokens: { low: 30000, high: 60000 },
  })
  assert.deepEqual(at({ disagreement: true, modules: 2 }).cost, { calls: null, tokens: null })
  assert.deepEqual(at({ test: failed, failures: 1, estimate }).cost, { calls: 1, tokens: null })
  assert.deepEqual(at({ test: failed, failures: 2, estimate }).cost, { calls: 1, tokens: null })
  assert.deepEqual(pick(at({ disagreement: true, modules: 2, callsLeft: 1 })), ['ask', 'no_calls'])
  assert.deepEqual(pick(at({ disagreement: true, modules: 2, callsLeft: 4, estimate })), ['ask', 'no_calls'])
})

test('next step: the token budget asks before optional work and never drops a required review', () => {
  const estimate = { review: { calls: 1, low: 6000, high: 9000 }, specialist: { calls: 1, low: 4000, high: 7000 } }
  const over = at({ risk: true, test: passed, estimate, tokensLeft: 5000 })
  assert.deepEqual(pick(over), ['review', 'review_floor'])
  assert.equal(over.over, true)
  const ask = at({ test: failed, failures: 2, estimate, tokensLeft: 5000 })
  assert.deepEqual(pick(ask), ['ask', 'budget'])
  assert.equal(ask.wanted, 'specialist')
  assert.deepEqual(ask.cost, { calls: 1, tokens: { low: 4000, high: 7000 } })
  assert.deepEqual(pick(at({ test: failed, failures: 2, estimate, tokensLeft: 7000 })), ['specialist', 'repeat_failure'])
  assert.deepEqual(pick(at({ test: failed, failures: 2, tokensLeft: 1 })), ['specialist', 'repeat_failure'])
})

test('next step: pure, deterministic and free of request text', () => {
  const input = Object.freeze({
    ...base,
    explicit: Object.freeze({ solo: true }),
    test: Object.freeze({ status: 'failed', trusted: true, log: 'gizli-cikti' }),
    estimate: Object.freeze({}),
    failures: 2,
    request: 'gizli-istek.txt',
    reason: 'gizli-gerekce',
  })
  const a = nextStep(input)
  assert.deepEqual(a, nextStep(input))
  assert.ok(!JSON.stringify(a).includes('gizli'))
  assert.deepEqual(Object.keys(a), ['step', 'reason', 'wanted', 'required', 'verified', 'over', 'cost'])
  for (const bad of [undefined, null, 'x', 7, []]) {
    const r = nextStep(bad)
    assert.deepEqual(pick(r), ['ask', 'no_calls'])
    assert.equal(r.wanted, 'produce')
  }
})
