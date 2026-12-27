import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeSnapshot, withCursorQuota } from '../lib/capacity.mjs'
import { rangeFor } from '../lib/analytics.mjs'
import { computerUse } from '../lib/computer-use.mjs'
import { office } from './helpers.mjs'
const now = new Date(2026, 11, 20, 10, 20).getTime()
const tokens = {
  at: now,
  since: '2026-01-01',
  days: {
    '2026-11-30': { codex: [1, 1, 1] },
    '2026-12-13': { claude: [5, 5, 5] },
    '2026-12-14': { claude: [10, 20, 30], mistral: [1, 0, 0] },
    '2026-12-20': { claude: [1, 2, 3], google: [4, 0, 0] },
  },
  before: {},
}
const read = (value) => normalizeSnapshot({ schema: 1, at: now, providers: {}, tokens: value }).tokens
const totals = (use) => Object.fromEntries(use.rows.map((row) => [row.pool, row.tokens]))

test('token totals of ClaWus keep valid numbers only', () => {
  assert.deepEqual(read(tokens), tokens)
  const dirty = {
    ...tokens,
    title: 'Private title',
    before: { claude: [1, 2], codex: [-1, 0, 0], other: [1, 1, 1] },
    days: {
      ...tokens.days,
      '2026-12-15': { claude: [1.5, 0, 0], codex: ['1', 0, 0], google: [0, 0, 0], cursor: [1e13, 0, 0] },
      '2026-02-30': { claude: [1, 1, 1] },
      '2025-12-31': { claude: [1, 1, 1] },
      secret: { claude: [1, 1, 1] },
    },
  }
  assert.deepEqual(read(dirty), tokens)
  for (const wrong of [null, 'x', { ...tokens, since: 'x' }, { ...tokens, days: [] }, { ...tokens, at: 0 }])
    assert.equal(read(wrong), undefined)
  assert.equal(normalizeSnapshot({ schema: 2, tokens }).tokens, undefined)
})
test('the totals follow the period of the analysis', () => {
  const use = (period) => computerUse(tokens, rangeFor(period, now, now))
  assert.deepEqual(totals(use('today')), { claude: 6, google: 4 })
  assert.deepEqual(totals(use('week')), { claude: 66, google: 4, mistral: 1 })
  assert.deepEqual(totals(use('2026-12')), { claude: 81, google: 4, mistral: 1 })
  assert.deepEqual(totals(use('2026-11')), { codex: 3 })
  // The office began this month. ClaWus knows older days.
  assert.deepEqual(totals(use('all')), { claude: 81, google: 4, codex: 3, mistral: 1 })
})
test('a sum of older days belongs to the whole time only', () => {
  const old = { ...tokens, before: { codex: [100, 0, 0] } }
  assert.equal(computerUse(old, rangeFor('2025-11', now, now)), null)
  assert.equal(totals(computerUse(old, rangeFor('all', now, now))).codex, 103)
  assert.deepEqual(computerUse(tokens, rangeFor('2025-11', now, now)).rows, [])
  assert.equal(computerUse(undefined, rangeFor('all', now, now)), null)
})
test('the part of the office stands beside the total and is never added', () => {
  const pools = [{ id: 'claude', reported: 25, tokens: 90 }]
  const use = computerUse(tokens, rangeFor('2026-12', now, now), pools)
  assert.equal(use.total, 86)
  assert.deepEqual(
    use.rows.map((row) => [row.pool, row.office]),
    [
      ['claude', 25],
      ['google', 0],
      ['mistral', 0],
    ],
  )
})
test('totals survive the Cursor reading and reach the screen', (t) => {
  const snapshot = normalizeSnapshot({ schema: 1, at: now, providers: {}, tokens })
  const share = { scope: 'all', period: 'month', used: 4, reset: now + 1e9, observed: now }
  assert.deepEqual(withCursorQuota(snapshot, share, now).tokens, tokens)
  const c = office(t)
  c.applyUsage(snapshot)
  assert.deepEqual(c.state().snapshot.tokens, tokens)
})
