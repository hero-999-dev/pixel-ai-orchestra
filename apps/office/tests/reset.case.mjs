import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resetHint, retryAt } from '../lib/reset.mjs'
import { providerFailure } from '../lib/runner.mjs'
import { OfficeError, reserve, settle, statusOf } from '../lib/capacity.mjs'
import { rules } from '../lib/catalog.mjs'
import { opts, agent } from './helpers.mjs'
const now = Date.UTC(2026, 11, 20, 20, 36)
const parse = (s, h = null) => resetHint(s, h, now)
test('Retry-After takes precedence over localized stdout, including an HTTP date', () => {
  assert.equal(parse('retry in 1 hour', '120'), now + 120000)
  assert.equal(parse('retry in 1 hour', new Date(now + 72000).toUTCString()), now + 72000)
  assert.equal(parse('retry in 1 hour', '0'), now + 3600000)
  assert.equal(parse('retry in 1 hour', '-1'), now + 3600000)
  for (const s of [
    '0',
    '00',
    '-200',
    '99999999',
    '10:24',
    '1 day',
    '2026',
    '1.2.3',
    '1e2',
    'Infinity',
    '9000000',
  ]) {
    if (s === '2026') assert.equal(retryAt(s, now), now + 2026000)
    else assert.equal(retryAt(s, now), null)
  }
})
test('streamed structured errors carry seconds, timestamps or ISO 8601', () => {
  assert.equal(parse('{"retryDelay":"25.2s"}'), now + 25200)
  assert.equal(parse('{"retry_after": 15}'), now + 15000)
  assert.equal(parse('Retry-After: 500ms'), now + 500)
  assert.equal(parse('{"reset_at":' + (now / 1000 + 120) + '}'), now + 120000)
  assert.equal(parse('{"resetsAt":"' + (now + 126000) + '"}'), now + 126000)
  assert.equal(parse('{"reset_time":"2026-12-20T23:59:55+01:00"}'), Date.UTC(2026, 11, 20, 22, 59, 55))
  assert.equal(parse('Resets at 2026-12-21T23:17:45Z'), Date.UTC(2026, 11, 21, 23, 17, 45))
})
test('CLI human durations support compound and fractional delays', () => {
  assert.equal(parse('Your quota will reset after 1h45m6s'), now + 6306000)
  assert.equal(parse('retry in 1 day, 3 hours and 20 minutes'), now + 98400000)
  assert.equal(parse('Please try again in 1.228s'), now + 1228)
  assert.equal(parse('Resets in 850ms'), now + 850)
  assert.equal(parse('retry after 3.5 hrs.'), now + 12600000)
  assert.equal(parse('resets in 1h 2m 3s 500ms'), now + 3723500)
  assert.equal(parse('Quota exceeded · try again in 5 minutes. foo 99 days'), now + 300000)
})
test('CLI clock only hints use the next matching wall time across midnight', () => {
  assert.equal(parse('Resets 10pm (Europe/Warsaw)'), Date.UTC(2026, 11, 20, 21))
  assert.equal(parse('Resets 9:15pm (Europe/Warsaw)'), Date.UTC(2026, 11, 21, 20, 15))
  assert.equal(parse('Retry at 12am (UTC)'), Date.UTC(2026, 11, 21, 0))
  assert.equal(parse('Try again at 12:45 PM (America/New_York)'), Date.UTC(2026, 11, 21, 17, 45))
  assert.equal(parse('resets at 21:00 UTC'), Date.UTC(2026, 11, 20, 21))
  assert.equal(parse('resets at 18:34 Asia/Tokyo'), Date.UTC(2026, 11, 21, 9, 34))
  assert.equal(providerFailure(1, "You've hit your limit · resets 11pm (Europe/Warsaw)").code, 'quota')
})
test('ambiguous and out-of-range dates are left without a clock', () => {
  for (const s of [
    'reset in 999999days',
    'retry in 0s',
    'retry in 2 apples',
    'resets at 26:76',
    'retry again later',
    'quota exhausted',
    'resets in the future',
    'resets at 95pm',
    'resets 22:00 (Earth/Unknown)',
    'retry in NaN s',
    'retry in -54s',
    'credits 2026-12-21T15:52:00Z',
    'resets at 2026-10-20T22:00:00Z',
  ])
    assert.equal(parse(s), null, s)
  assert.equal(resetHint('resets at 02:45 (Europe/Warsaw)', null, Date.UTC(2026, 2, 28, 21, 23)), null)
})
test('the latest confirmed quota time wins a race in a single shared Vibe pool', () => {
  for (const order of [
    [100000, null],
    [null, 100000],
    [100000, 50000],
    [50000, 100000],
  ]) {
    const c = opts(now)
    const tickets = ['vibeGlm', 'mistral'].map(
      (who, i) =>
        reserve(
          c,
          {
            id: 'j' + i,
            projectId: 'p' + i,
            mode: 'live',
            team: [agent(who)],
            used: 0,
            rules,
            attachments: [],
          },
          { stage: 'branch' },
        ).ticket,
    )
    tickets.forEach((v, i) =>
      settle(c, v, null, new OfficeError('quota', 'wait', order[i] ? now + order[i] : null)),
    )
    const q = statusOf(agent('vibeGlm'), c)
    assert.equal(q.until, now + 100000, order.join(','))
    assert.equal(q.estimated, false)
    assert.equal(q.until, statusOf(agent('mistral'), c).until)
    assert.equal(statusOf(agent('glm'), c).ready, true)
  }
})
