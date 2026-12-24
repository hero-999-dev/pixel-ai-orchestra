import { test } from 'node:test'
import assert from 'node:assert/strict'
import { office } from './helpers.mjs'
import {
  localScope,
  previewStep,
  quotaSummary,
  stepLabels,
  stepReasons,
  stepName,
  stepReasonName,
} from '../lib/smart.mjs'
import { steps, reasons } from '../lib/next-step.mjs'
import english from '../lib/en.mjs'
import { tx } from '../lib/i18n.mjs'

// PAO-21E: the smart preview shows nextStep's step and reason. No model call.
const plan = (m = {}) => ({ kind: 'pair', risk: false, reasons: ['feature'], ceiling: 3, plannedParts: 0, ...m })
const free = { quota: 'ok' }

test('Preview step starts with one production when nothing is delivered', () => {
  assert.deepEqual(previewStep(plan(), free), { step: 'produce', reason: 'start_single' })
  assert.deepEqual(previewStep(plan({ risk: true, kind: 'squad', plannedParts: 2 }), free), {
    step: 'produce',
    reason: 'start_single',
  })
  assert.equal(previewStep(null), null)
  assert.equal(previewStep(undefined, free), null)
})

test('Preview step keeps explicit team, vote and plan approval choices', () => {
  for (const smart of [
    plan({ kind: 'crew', reasons: ['full_team'] }),
    plan({ kind: 'squad', reasons: ['parallel_work'] }),
    plan({ kind: 'crew', requestedVoters: 3 }),
  ])
    assert.deepEqual(previewStep(smart, free), { step: 'keep', reason: 'user_choice' })
  assert.deepEqual(previewStep(plan(), { ...free, reviewPlan: true }), { step: 'keep', reason: 'user_choice' })
  // Only a literal true counts as a plan approval.
  assert.equal(previewStep(plan(), { ...free, reviewPlan: 'yes' }).step, 'produce')
})

test('Preview step applies the budget gate to the first call', () => {
  assert.deepEqual(previewStep(plan(), { quota: 'blocked' }), { step: 'wait', reason: 'quota' })
  assert.deepEqual(previewStep(plan(), { quota: 'unknown', strict: true }), { step: 'wait', reason: 'unmeasured' })
  assert.deepEqual(previewStep(plan(), { quota: 'unknown' }), { step: 'produce', reason: 'start_single' })
  assert.deepEqual(previewStep(plan({ ceiling: 0 }), free), { step: 'ask', reason: 'no_calls' })
  assert.deepEqual(previewStep(plan({ ceiling: undefined }), free), { step: 'ask', reason: 'no_calls' })
  assert.deepEqual(previewStep(plan(), { quota: 'low' }), { step: 'ask', reason: 'reserve' })
  // Missing quota information is never read as healthy.
  assert.deepEqual(previewStep(plan(), { strict: true }), { step: 'wait', reason: 'unmeasured' })
})

test('Preview step is pure and returns only fixed codes', () => {
  const smart = plan({ reasons: ['one_model', 'review_floor', 'secret text'], requestedParts: 'x' })
  const before = structuredClone(smart)
  const a = previewStep(smart, free)
  assert.deepEqual(smart, before)
  assert.deepEqual(a, previewStep(smart, free))
  assert.deepEqual(Object.keys(a), ['step', 'reason'])
  assert.ok(steps.includes(a.step) && reasons.includes(a.reason))
  assert.ok(!JSON.stringify(a).includes('secret'))
})

test('Quota summary is cautious about missing or stale readings', () => {
  assert.equal(quotaSummary([]), 'blocked')
  assert.equal(quotaSummary(null), 'blocked')
  assert.equal(quotaSummary([{ ready: false, known: true, rest: 90 }]), 'blocked')
  assert.equal(quotaSummary([{ ready: true, known: false, rest: 43 }]), 'unknown')
  assert.equal(quotaSummary([{ ready: true, known: true, rest: 10 }], 12), 'low')
  assert.equal(quotaSummary([{ ready: true, known: true, rest: 12 }], 12), 'low')
  assert.equal(
    quotaSummary([
      { ready: true, known: true, rest: 10 },
      { ready: true, known: true, rest: 70 },
    ]),
    'ok',
  )
  assert.equal(quotaSummary([{ ready: true, known: true, rest: NaN }]), 'unknown')
})

test('Every step and reason has a Turkish label and an English translation', () => {
  assert.deepEqual(Object.keys(stepLabels).sort(), [...steps].sort())
  assert.deepEqual(Object.keys(stepReasons).sort(), [...reasons].sort())
  for (const text of [...Object.values(stepLabels), ...Object.values(stepReasons), 'Sonraki adım']) {
    assert.ok(Object.hasOwn(english, text), text)
    assert.notEqual(tx(text, 'en'), text)
  }
  assert.equal(stepName('produce'), 'Tek model üretir')
  assert.equal(stepName('toString'), '')
  assert.equal(stepReasonName('__proto__'), '')
})

test('Smart forecast carries the next step without any model call', async (t) => {
  let calls = 0
  const c = office(t, {
    turn: async () => {
      calls++
      throw new Error('no model call in a preview')
    },
  })
  c.updateProject({ smart: true, mode: 'live', rules: { apiRouting: 'off' } })
  const book = JSON.stringify(c.context().book)
  for (const request of ['Ödeme hatasını düzelt', 'Tam ekip ile çalış, plan, tartışma ve oylama yap.']) {
    const f = await c.dispatch('forecast', { scope: localScope(request) })
    assert.ok(f.smart, request)
    assert.deepEqual(Object.keys(f.next), ['step', 'reason'])
    assert.ok(steps.includes(f.next.step) && reasons.includes(f.next.reason))
    if (f.smart.reasons.includes('full_team')) assert.deepEqual(f.next, { step: 'keep', reason: 'user_choice' })
    else {
      assert.notEqual(f.next.step, 'keep')
      assert.deepEqual(f.next, { step: 'produce', reason: 'start_single' })
    }
  }
  assert.equal(calls, 0)
  // The preview reserves nothing in the real ledger.
  assert.equal(JSON.stringify(c.context().book), book)
})

test('Forecast without smart mode has no next step', async (t) => {
  const c = office(t)
  c.updateProject({ smart: false, mode: 'live', rules: { apiRouting: 'off' } })
  const f = await c.dispatch('forecast', { scope: localScope('Ödeme hatasını düzelt') })
  assert.equal(f.smart, undefined)
  assert.equal(f.next, undefined)
})
