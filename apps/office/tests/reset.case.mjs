import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resetHint, retryAt } from '../lib/reset.mjs'
import { cliResponse, providerFailure } from '../lib/runner.mjs'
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
test('a weekly limit names the day, and near New Year also the year', () => {
  const at = Date.UTC(2026, 11, 30, 16)
  assert.equal(parse("You've hit your weekly limit · resets Dec 30, 5pm (Europe/Warsaw)"), at)
  assert.equal(parse('It resets Dec 30 at 5:00 PM (Europe/Warsaw).'), at)
  assert.equal(parse('resets December 30, 17:00 Europe/Warsaw'), at)
  assert.equal(parse('resets Dec 30, 5pm (America/New_York)'), Date.UTC(2026, 11, 30, 22))
  assert.equal(parse('resets Dec 21, 8am (Asia/Tokyo)'), Date.UTC(2026, 11, 20, 23))
  assert.equal(parse('resets Jan 2, 9:30am (Europe/Warsaw)'), Date.UTC(2027, 0, 2, 8, 30))
  assert.equal(parse('resets Jan 2, 2027, 9:30am (Europe/Warsaw)'), Date.UTC(2027, 0, 2, 8, 30))
  // Clocks go forward between now and the reset.
  const march = Date.UTC(2026, 2, 27, 12)
  assert.equal(resetHint('resets Mar 30, 5pm (Europe/Warsaw)', null, march), Date.UTC(2026, 2, 30, 15))
  for (const s of [
    'resets Dec 30',
    'resets Dec 30, 5',
    'resets Dec 30, 14pm (UTC)',
    'resets Dec 40, 5pm (UTC)',
    'resets Dec 30, 5pm (Earth/Unknown)',
    'resets Dec 19, 5pm (UTC)',
    'resets Dec 30, 2025, 5pm (UTC)',
    'resets Mar 30, 5pm (UTC)',
  ])
    assert.equal(parse(s), null, s)
  assert.equal(resetHint('resets Feb 30, 5pm (UTC)', null, Date.UTC(2026, 1, 20)), null)
})
test('a text with two limits is read by the first one', () => {
  const five = '5-hour limit reached, resets 5pm (UTC).'
  const week = 'Weekly limit resets Dec 30, 5pm (UTC).'
  const next = Date.UTC(2026, 11, 21, 17)
  const later = Date.UTC(2026, 11, 30, 17)
  assert.equal(parse(five + ' ' + week), next)
  assert.equal(parse(week + ' ' + five), later)
  // A number without a clock is not a time.
  assert.equal(parse('resets 5 more. ' + week), later)
})
test('other limits are not read as a used-up account', () => {
  for (const s of [
    'The model has reached its context window limit.',
    'input length and `max_tokens` exceed context limit: 190000 + 32000 > 200000',
    "Claude's response exceeded the 32000 output token maximum.",
    'Reached maximum number of turns (40)',
    'Maximum concurrent sessions reached',
    'Fast mode is not available right now',
    "You've hit your monthly spend limit",
  ])
    assert.notEqual(providerFailure(1, s).code, 'quota', s)
  // Known and left as it was: one word before "limit" is enough for today's pattern.
  for (const s of ["You've hit your context limit", "You've hit your fast limit"])
    assert.equal(providerFailure(1, s).code, 'quota', s)
})
const SOON = Math.floor(Date.now() / 1000) + 3 * 86400
const limitEvent = (info) => ({ type: 'rate_limit_event', rate_limit_info: info })
const rejected = (m = {}) => limitEvent({ status: 'rejected', resetsAt: SOON, rateLimitType: 'seven_day', ...m })
const reply = (rows, code = 1, seat = 'opus') =>
  cliResponse(agent(seat), { code, stderr: '', stdout: rows.map((r) => JSON.stringify(r)).join('\n') }, '.')
const failure = (...args) => {
  try {
    reply(...args)
  } catch (e) {
    return { code: e.code, until: e.until }
  }
  assert.fail('no error')
}
const failed = (result, m = {}) => ({ type: 'result', is_error: true, result, ...m })
test('a failed Claude call is read from its limit event or its 429', () => {
  const quota = { code: 'quota', until: SOON * 1000 }
  assert.deepEqual(failure([rejected()]), quota)
  assert.deepEqual(failure([rejected(), failed('Stopped')], 0), quota)
  assert.deepEqual(failure([rejected(), failed('Stopped', { api_error_status: 429 })]), quota)
  assert.deepEqual(failure([failed('Stopped', { api_error_status: 429 })]), { code: 'quota', until: null })
  // A stamp that makes no sense leaves the time to the text, then to the 15 minutes.
  for (const resetsAt of [undefined, null, 'soon', 0, 5, SOON * 5]) {
    assert.deepEqual(failure([rejected({ resetsAt })]), { code: 'quota', until: null }, String(resetsAt))
    const told = failure([rejected({ resetsAt }), failed('Stopped · resets in 2 hours')])
    assert.ok(Math.abs(told.until - Date.now() - 7200000) < 5000)
  }
})
test('the limit of one model gives only a short rest, not days for the account', () => {
  const short = { code: 'quota', until: null }
  assert.deepEqual(failure([rejected({ rateLimitType: 'seven_day_opus' })]), short)
  assert.deepEqual(failure([rejected({ rateLimitType: 'seven_day_sonnet' }), failed('Stopped · resets Dec 30, 5pm (UTC)')]), short)
  for (const s of ["You've hit your Opus limit · resets in 3 days", "You've hit your limit. Opus weekly limit resets in 3 days"])
    assert.deepEqual(failure([failed(s)]), short, s)
  // A limit of the whole account keeps its own time, also when a model is named elsewhere.
  assert.deepEqual(failure([rejected(), failed("You've hit your weekly limit. Opus and Sonnet stop.")]), {
    code: 'quota',
    until: SOON * 1000,
  })
})
test('an event that did not stop the call, or that is not understood, changes nothing', () => {
  const plain = { code: 'provider', until: null }
  for (const rows of [
    [failed('Stopped')],
    [limitEvent({ status: 'allowed_warning', resetsAt: SOON })],
    [rejected(), limitEvent({ status: 'allowed', resetsAt: SOON })],
    [rejected({ overageStatus: 'allowed' })],
    [rejected({ rateLimitType: 'overage' })],
    [rejected(), failed('Overloaded', { api_error_status: 529 })],
    [{ type: 'rate_limit_event' }],
    [{ type: 'rate_limit_event', rate_limit_info: 'rejected' }],
    [limitEvent({ status: 1 })],
    [{ type: 'user', message: { content: JSON.stringify(rejected()) } }],
  ])
    assert.deepEqual(failure(rows), plain, JSON.stringify(rows))
  assert.deepEqual(failure([rejected()], 1, 'neon'), plain, 'only the Claude CLI')
  assert.deepEqual(failure([failed('Not logged in')]), { code: 'auth', until: null })
})
test('a rejected event in a successful call is only an event', () => {
  assert.equal(reply([rejected(), { type: 'result', result: 'Done' }], 0).text, 'Done')
})
test('a spend limit is not turned into a quota by the event or the 429', () => {
  const text = "You've hit your monthly spend limit"
  const today = providerFailure(1, text)
  assert.deepEqual(failure([rejected(), failed(text, { api_error_status: 429 })]), {
    code: today.code,
    until: today.until,
  })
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
