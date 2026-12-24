import assert from 'node:assert/strict'
import { test } from 'node:test'
import { recentPerformance, sameRoute } from '../lib/efficiency.mjs'
import { pressureEstimate } from '../lib/capacity.mjs'
const agent = { id: 'opal', pool: 'google', model: 'claude-opus-5-5-high', effort: 'high' }
const row = {
  mode: 'live',
  agent: agent.id,
  model: agent.model,
  pool: agent.pool,
  outcome: 'ok',
  at: 10,
  finished: 1010,
  meter: { source: 'reported', total: 11, reasoning: 6 },
}
test('local history matches chosen model, effort and subscription, independent of seat and alias', () => {
  assert.ok(sameRoute(row, agent))
  assert.ok(sameRoute({ ...row, agent: 'other' }, agent))
  for (const change of [{ effort: 'low' }, { model: 'opus' }, { model: '' }, { pool: 'claude' }])
    assert.ok(!sameRoute({ ...row, ...change }, agent))
  const c = { model: 'gpt-6.3-astra', pool: 'codex', effort: 'max' }
  assert.equal(sameRoute(c, { ...c, effort: 'ultra' }), false)
  assert.equal(sameRoute({ ...c, effort: undefined }, c), false)
})
test('medians and last measurement use successful live calls only, incl. true zeros', () => {
  const rows = [
    row,
    { ...row, finished: 2000, meter: { source: 'reported', total: 0, reasoning: 0 } },
    { ...row, finished: 3010, meter: { source: 'estimated', total: 9000 } },
    { ...row, busy: true },
    { ...row, mode: 'demo' },
    { ...row, pool: 'claude' },
    { ...row, outcome: 'failed', finished: 8040 },
  ]
  assert.deepEqual(recentPerformance(rows, agent), {
    calls: 4,
    ok: 3,
    reported: 2,
    medianTokens: 5.5,
    medianMs: 1990,
    recent: 0,
    reasoning: 0,
  })
  const absent = recentPerformance([], agent)
  assert.equal(absent.calls, 0)
  assert.equal(absent.medianTokens, null)
  assert.equal(absent.medianMs, null)
})
test('moving an agent to a different model or level drops the size forecast, not the account quota', () => {
  const samples = Array.from({ length: 3 }, () => ({ at: 200, tokens: 22, points: 3 }))
  const w = { period: 'h5', scope: 'external', used: 30 }
  const book = { calls: [row, row, row], rates: { 'google/h5/external': samples } }
  assert.equal(pressureEstimate(book, agent, w, 'branch', 220).points, 1.5)
  for (const change of [{ effort: 'low' }, { model: 'new' }])
    assert.equal(pressureEstimate(book, { ...agent, ...change }, w, 'branch', 220), null)
  assert.equal(w.used, 30)
})
