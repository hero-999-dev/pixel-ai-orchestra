// docs/karar-PAO-58A.md: stop and ask at the token target; no approval past a missing test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { office, fixture, finish, temp } from './helpers.mjs'
import { normalizeRules } from '../lib/catalog.mjs'
import { targetPause } from '../lib/token-target.mjs'
import { decideState, testWarning } from '../lib/decide.mjs'

const run = async (t, rules) => {
  const stages = []
  const c = office(t, {
    turn: async (r) => {
      stages.push(r.call.stage)
      return { ...(await fixture(r)), usage: { in: 1500, out: 100 } }
    },
  })
  c.add(temp(t))
  c.updateProject({ mode: 'live', rules })
  const id = c.newRun({ request: 'Sayaç ekle' })
  return { c, id, stages, j: await finish(c, id) }
}
test('the switch is off by default and only takes a boolean', () => {
  assert.equal(normalizeRules({}).tokenStop, false)
  assert.equal(normalizeRules({ tokenStop: 'yes' }).tokenStop, false)
  assert.equal(normalizeRules({ tokenStop: true }).tokenStop, true)
})
test('switched off, a passed target stops nothing', async (t) => {
  const { j } = await run(t, { tokenTarget: 1000 })
  assert.equal(j.status, 'review', j.problem)
})
test('switched on, the job asks before each further target and then finishes', async (t) => {
  const plain = await run(t, { tokenTarget: 1000 })
  const { c, id, stages, j } = await run(t, { tokenTarget: 5000, tokenStop: true })
  assert.equal(j.status, 'limit', j.problem)
  assert.match(j.problem, /Token hedefi aşıldı|Token target exceeded/)
  assert.ok(j.tokenStop.used > 5000)
  let now = j,
    asked = 0
  while (now.status === 'limit' && asked < 20) {
    asked++
    const before = stages.length
    c.command({ id, op: 'resume' })
    now = await finish(c, id)
    assert.ok(stages.length > before, 'every consent buys at least one call')
  }
  assert.equal(now.status, 'review', now.problem)
  assert.equal(now.quality?.verdict === 'unavailable', false)
  assert.ok(asked >= 2)
  // No finished step was repeated.
  assert.deepEqual([...stages].sort(), [...plain.stages].sort())
})
test('only settled, measured live calls count; an owner request is never held back', () => {
  const calls = [
    { mode: 'live', stage: 'plan', meter: { source: 'reported', total: 900 } },
    { mode: 'live', stage: 'branch', busy: true, meter: { source: 'reported', total: 900 } },
    { mode: 'live', stage: 'branch', meter: { source: 'estimated', total: 900 } },
  ]
  const j = { mode: 'live', rules: { tokenTarget: 1000, tokenStop: true } }
  assert.equal(targetPause(j, calls), null)
  calls.push({ mode: 'live', stage: 'final', meter: { source: 'reported', total: 200 } })
  assert.deepEqual(targetPause(j, calls), { used: 1100, target: 1000, atLeast: true })
  assert.equal(targetPause({ ...j, tokenAllow: 1100 }, calls), null)
  assert.equal(targetPause({ ...j, qualityPending: {} }, calls), null)
  assert.equal(targetPause({ ...j, mode: 'demo' }, calls), null)
  assert.equal(targetPause({ ...j, rules: { tokenTarget: null, tokenStop: true } }, calls), null)
})
test('a pass verdict does not hide a test that failed or gave no result', () => {
  const quality = { verdict: 'pass', at: 1 }
  for (const status of ['skipped', 'stale', 'empty', 'error']) {
    assert.equal(testWarning({ checks: { status } }), 'missing', status)
    assert.equal(decideState({ quality, files: [], checks: { status } }), 'warn', status)
  }
  assert.equal(testWarning({ checks: { status: 'failed' } }), 'failed')
  assert.equal(testWarning({ test: { at: 1, code: 1 } }), 'failed')
  for (const j of [{}, { checks: { status: 'none' } }, { checks: { status: 'passed' } }]) assert.equal(testWarning(j), null)
  assert.equal(testWarning({ direct: true, checks: { status: 'failed' } }), 'failed')
  // The owner ran the test again and it passed.
  assert.equal(testWarning({ checks: { status: 'failed' }, test: { at: 2, code: 0 } }), null)
})
