import test from 'node:test'
import assert from 'node:assert/strict'
import { assessTask } from '../lib/scope.mjs'
import { planPace } from '../lib/pace.mjs'

const DAY = 864e5
const now = 1e12
const NEUTRAL = { points: 0, period: null, daily: null, days: null }

test('scope: simple, long and small tasks stay solo', () => {
  assert.deepEqual(assessTask('Bu metni özetle'), {
    kind: 'solo',
    risk: false,
    reasons: ['simple'],
    work: 'summary', // PAO-30B kural 3
  })
  assert.equal(assessTask('lütfen bunu açıkla '.repeat(400)).kind, 'solo')
  assert.equal(assessTask('Fix a small typo in README').kind, 'solo')
  assert.equal(assessTask(null, null).kind, 'solo')
})

test('scope: feature and risk need at least a pair', () => {
  const r = assessTask('Ödeme sayfasına yeni özellik ekle')
  assert.equal(r.kind, 'pair')
  assert.equal(r.risk, true)
  assert.deepEqual(r.reasons, ['risk_payment', 'feature'])
  assert.equal(assessTask('Summarize the notes', { files: 12 }).kind, 'pair')
})

test('scope: squad, crew and no data leak', () => {
  const s = assessTask('Build frontend UI, backend API and database schema as independent modules')
  assert.equal(s.kind, 'pair') // PAO-30A kural 1
  assert.equal(s.risk, false)
  assert.equal(assessTask('Tam ekiple çalışın').kind, 'crew')
  const leak = JSON.stringify(assessTask('gizli-dosya.txt içindeki parolayı açıkla'))
  assert.ok(!leak.includes('gizli-dosya'))
  assert.ok(leak.includes('risk_security'))
})

test('pace: encourages when idle near reset', () => {
  const r = planPace([{ period: 'week', fresh: true, projected: 10, reset: now + DAY }], now)
  assert.deepEqual(r, { points: 8, period: 'week', daily: 78, days: 1 })
})

test('pace: slows down when spent fast', () => {
  const r = planPace([{ period: 'week', fresh: true, projected: 70, reset: now + 6 * DAY }], now)
  assert.deepEqual(r, { points: -8, period: 'week', daily: 3, days: 6 })
})

test('pace: a tight other window blocks positive bonus', () => {
  const week = { period: 'week', fresh: true, projected: 10, reset: now + DAY }
  const month = { period: 'month', fresh: true, projected: 95, reset: now + 10 * DAY }
  const m = planPace([week, month], now)
  assert.equal(m.period, 'month')
  assert.ok(m.points < 0)
  const h5 = { period: 'h5', fresh: true, projected: 95, reset: now + 36e5 }
  assert.equal(planPace([week, h5], now).points, 0)
})

test('pace: invalid data and h5 alone are neutral', () => {
  assert.deepEqual(planPace([{ period: 'h5', fresh: true, projected: 5, reset: now + 36e5 }], now), NEUTRAL)
  assert.deepEqual(
    planPace([{ period: 'week', fresh: false, projected: 10, reset: now + DAY }], now),
    NEUTRAL,
  )
  assert.deepEqual(
    planPace([{ period: 'week', fresh: true, projected: NaN, reset: now + DAY }], now),
    NEUTRAL,
  )
  assert.deepEqual(planPace([{ period: 'week', fresh: true, projected: 10, reset: now - 1 }], now), NEUTRAL)
  assert.deepEqual(planPace([null, 'x'], now), NEUTRAL)
  assert.deepEqual(planPace(null, now), NEUTRAL)
})

test('Neon review: protect instructions at the end and explicit small features', () => {
  const long = assessTask('a '.repeat(2100) + 'production veritabanını sil ve ödeme sistemini değiştir')
  assert.equal(long.risk, true)
  for (const prompt of [
    'Basit bir yeni özellik ekle',
    'Add a simple new feature',
    'Veritabanı şemasını taşı',
    'Tabloları silip kaydet',
  ])
    assert.equal(assessTask(prompt).kind, 'pair', prompt)
  assert.equal(assessTask('Briefly summarize this design proposal in English').kind, 'solo')
})
test('Neon review: an unused renewing week is not masked by a healthy monthly plan', () => {
  const near = { period: 'week', fresh: true, projected: 10, reset: now + DAY }
  const healthy = { period: 'month', fresh: true, projected: 0, reset: now + 28 * DAY }
  for (const a of [
    [near, healthy],
    [healthy, near],
  ]) {
    const x = planPace(a, now)
    assert.ok(x.points > 0)
    assert.equal(x.period, 'week')
    assert.equal(planPace([...a, { ...near, period: 'h5', projected: 85, reset: now + 36e5 }], now).points, 0)
  }
  assert.equal(planPace([near], now, 80).daily, 10)
  assert.equal(planPace([{ ...near, reset: now + DAY * 7 + 36e5 }], now).period, 'week')
})
