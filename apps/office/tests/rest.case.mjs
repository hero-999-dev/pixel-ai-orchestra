import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import { agent, finish, fixture, office, opts, snap, windowOf } from './helpers.mjs'
import { rules } from '../lib/catalog.mjs'
import { statusOf } from '../lib/capacity.mjs'
import { pickAsk, restAsks, singleClick, tidyRests } from '../lib/rest.mjs'
import { restNotice } from '../lib/notice.mjs'

// docs/karar-PAO-65A.md: nobody rests without the owner, and only under 5% is there a question.
const HOUR = 36e5
const KEY = 'claude/week/all'
const week = (used, m = {}) => snap('claude', windowOf(used, { period: 'week', reset: Date.now() + 48 * HOUR, ...m }))
const limit = (c, id = 'opus') => c.state().limits[id]
const live = (t, used, options = {}) => {
  const c = office(t, { snapshot: week(used), ...options })
  c.updateProject({ mode: 'live', members: ['opus', 'fable', 'neon'], boss: 'opus' })
  return c
}

test('an account works and asks nothing down to exactly 5% left', () => {
  for (const [used, low] of [[88, false], [95, false], [95.1, true], [99.9, true]]) {
    const c = opts()
    c.snapshot = week(used)
    const q = statusOf(agent('opus'), c)
    assert.equal(q.ready, true, String(used))
    assert.equal(q.windows[0].low, low, String(used))
    assert.equal(restAsks([[agent('opus'), q]]).length, low ? 1 : 0)
  }
})
test('a reading that is out of date and has no renewal time asks nothing', () => {
  const c = opts()
  c.snapshot = week(99, { reset: null, observed: Date.now() - 20 * HOUR })
  assert.equal(statusOf(agent('opus'), c).windows[0].low, false)
  c.snapshot = week(99, { reset: Date.now() - 1000, observed: Date.now() - HOUR })
  assert.equal(statusOf(agent('opus'), c).windows[0].low, false)
})
test('one question for each account window, answered either way and changeable', async (t) => {
  const c = live(t, 97)
  assert.deepEqual(c.state().asks.map((x) => x.key), [KEY])
  assert.equal(limit(c).ready, true)
  await c.dispatch('rest', { key: KEY, answer: 'rest' })
  assert.equal(c.state().asks.length, 0)
  assert.equal(limit(c).ready, false)
  assert.equal(limit(c, 'fable').ready, false)
  assert.equal(limit(c, 'neon').ready, true)
  assert.equal(limit(c).until, c.snapshot.providers.claude.windows[0].reset)
  await c.dispatch('rest', { key: KEY, answer: 'use' })
  assert.equal(limit(c).ready, true)
  assert.equal(c.state().asks.length, 0)
  assert.equal(c.repo.get('book').rests[KEY].answer, 'use')
})
// docs/karar-PAO-71A.md
test('PAO-71A: a used-up quota rests whatever the answer was, and nothing can be answered then', async (t) => {
  for (const answer of ['', 'use', 'rest']) {
    const c = live(t, 97)
    if (answer) await c.dispatch('rest', { key: KEY, answer })
    c.applyUsage(week(100))
    const q = limit(c)
    assert.equal(q.ready, false, answer)
    assert.equal(q.until, c.snapshot.providers.claude.windows[0].reset, answer)
    assert.match(q.reason, /kotası bitti/)
    assert.equal(c.state().asks.length, 0)
    await assert.rejects(async () => c.dispatch('rest', { key: KEY, answer: 'use' }), /Kota bitti/)
    assert.equal(limit(c).ready, false)
    // The renewal opens the account by itself.
    c.applyUsage(week(2, { reset: Date.now() + 160 * HOUR }))
    assert.equal(limit(c).ready, true, answer)
  }
})
test('PAO-71A: keep using still holds down to the last measured bit', async (t) => {
  const c = live(t, 97)
  await c.dispatch('rest', { key: KEY, answer: 'use' })
  c.applyUsage(week(99.9))
  assert.equal(limit(c).ready, true)
  assert.equal(c.state().asks.length, 0)
})
test('PAO-71A: a new job goes on without the used-up director, although the answer was keep using', async (t) => {
  const seen = []
  const c = live(t, 97, { turn: async (r) => (seen.push(r.agent.pool), fixture(r)) })
  c.updateProject({ members: ['opus', 'neon', 'grok'] })
  await c.dispatch('rest', { key: KEY, answer: 'use' })
  c.applyUsage(week(100))
  const id = c.newRun({ request: 'Kısa bir plan yaz.' })
  const j = await finish(c, id)
  assert.ok(seen.length > 0, j.status)
  assert.ok(!seen.includes('claude'))
  assert.notEqual(j.manager || j.final?.agent, 'opus')
})
test('answers for a healthy or unknown window and unknown answers are refused', async (t) => {
  const c = live(t, 50)
  for (const o of [
    { key: KEY, answer: 'rest' },
    { key: '__proto__/week/all', answer: 'rest' },
    { key: 'codex/week/all', answer: 'rest' },
    { key: KEY, answer: '' },
    {},
  ])
    await assert.rejects(async () => c.dispatch('rest', o))
  assert.deepEqual(c.book.rests, {})
})
test('an answer ends with the renewal, and the next low week asks again', (t) => {
  const c = live(t, 97)
  c.rest({ key: KEY, answer: 'rest' })
  c.applyUsage(week(3, { reset: Date.now() + 160 * HOUR }))
  assert.deepEqual(c.book.rests, {})
  assert.equal(limit(c).ready, true)
  c.applyUsage(week(98))
  assert.equal(c.state().asks.length, 1)
})
test('an answer follows a renewal time that moves, and survives a missing reading', () => {
  const now = Date.now()
  const saved = { [KEY]: { answer: 'rest', until: now + HOUR, at: now } }
  assert.equal(tidyRests(saved, week(97, { reset: now + 2 * HOUR }), now)[KEY].until, now + 2 * HOUR)
  assert.equal(tidyRests(saved, { providers: {} }, now), saved)
  assert.deepEqual(tidyRests(saved, { providers: {} }, now + 2 * HOUR), {})
})
test('one notice for each window until it renews', (t) => {
  const seen = []
  const c = live(t, 50, { asked: (x) => seen.push(x.map((y) => y.key)) })
  c.applyUsage(week(96))
  c.applyUsage(week(97))
  c.applyUsage(week(98))
  assert.deepEqual(seen, [[KEY]])
})
test('waking an account wakes the task that waited for it', (t) => {
  const c = live(t, 97)
  c.rest({ key: KEY, answer: 'rest' })
  const far = Date.now() + 40 * HOUR
  const j = { id: 'w', mode: 'live', wake: far, rules: { ...rules }, team: [agent('opus')] }
  c.waiting.set('w', j)
  c.rest({ key: KEY, answer: 'use' })
  assert.ok(j.wake < Date.now() + 1000)
  c.waiting.delete('w')
  clearTimeout(c.alarm)
})
const asleep = (c, wake = Date.now() + 40 * HOUR) => {
  const j = { id: 'w', mode: 'live', wake, rules: { ...rules }, team: [agent('opus')] }
  c.waiting.set('w', j)
  return j
}
const calm = (c) => {
  c.waiting.delete('w')
  clearTimeout(c.alarm)
}
test('a wait restored from an earlier run is judged by the first reading', (t) => {
  const c = live(t, 90)
  const j = asleep(c)
  c.restored.add('w')
  c.applyUsage(week(90))
  assert.ok(j.wake < Date.now() + 1000)
  assert.equal(c.restored.size, 0)
  calm(c)
})
test('a restored wait stays while the account is still used up', (t) => {
  const c = live(t, 100)
  const wake = Date.now() + 40 * HOUR
  const j = asleep(c, wake)
  c.restored.add('w')
  c.applyUsage(week(100))
  assert.equal(j.wake, wake)
  calm(c)
})
test('keep using during a cooldown waits for the cooldown, not for the renewal', (t) => {
  const c = live(t, 97)
  c.rest({ key: KEY, answer: 'rest' })
  const until = Date.now() + HOUR
  c.book.sleeps['live:claude'] = { until, reason: 'x' }
  const j = asleep(c, c.snapshot.providers.claude.windows[0].reset)
  c.rest({ key: KEY, answer: 'use' })
  assert.equal(limit(c).ready, false)
  assert.equal(j.wake, until)
  calm(c)
})
test('only a keep-using answer marks the runs that are still going', (t) => {
  const c = live(t, 97)
  c.rest({ key: KEY, answer: 'rest' })
  assert.equal(c.restTurn, 0)
  c.rest({ key: KEY, answer: 'use' })
  assert.equal(c.restTurn, 1)
  const j = asleep(c)
  assert.equal(c.recheck(j, Date.now()), true)
  assert.equal(c.recheck(j, Date.now()), false)
  calm(c)
})
test('the notice mark is saved, ends with an early renewal and follows a window without one', (t) => {
  const seen = []
  const c = live(t, 97, { asked: (x) => seen.push(x.length) })
  c.applyUsage(week(97))
  assert.ok(c.repo.get('book').asked[KEY].until > Date.now())
  c.applyUsage(week(1, { reset: Date.now() + 160 * HOUR }))
  c.applyUsage(week(98, { reset: Date.now() + 160 * HOUR }))
  assert.equal(seen.length, 2)
  const now = Date.now()
  const open = (at) => week(97, { reset: null, observed: at })
  const mark = tidyRests({ [KEY]: { until: now + HOUR } }, open(now), now)
  assert.equal(mark[KEY].until, now + 12 * HOUR)
})
test('an account that is switched off or signed out is not asked about', (t) => {
  const c = live(t, 97)
  c.settings({ policies: { claude: { off: true } } })
  assert.equal(c.state().asks.length, 0)
})
test('the notice names the account and never a task', () => {
  const asks = [{ key: KEY, pool: 'claude' }, { key: 'claude/h5/all', pool: 'claude' }]
  const n = restNotice(asks)
  assert.equal(n.title.match(/Claude/g).length, 1)
  assert.equal(restNotice(asks, { focused: true }), null)
  assert.equal(restNotice(asks, { enabled: false }), null)
  assert.equal(restNotice([]), null)
})
// docs/karar-PAO-73A.md
test('PAO-73A: one account at a time, lowest first, and new readings never swap the one on screen', () => {
  const asks = [['a', 3], ['b', 1], ['c', 2]].map(([key, left]) => ({ key, left }))
  const closed = new Set()
  assert.deepEqual(pickAsk(asks, closed, ''), { ask: asks[1], count: 3 })
  const reordered = [{ key: 'c', left: 0.5 }, { key: 'a', left: 0.2 }, { key: 'b', left: 1 }]
  assert.equal(pickAsk(reordered, closed, 'b').ask.key, 'b')
  // Closing hides only that account; the others still wait.
  closed.add('b')
  assert.deepEqual(pickAsk(reordered, closed, 'b'), { ask: reordered[1], count: 2 })
  assert.equal(pickAsk([reordered[0]], closed, 'a').ask.key, 'c')
  assert.deepEqual(pickAsk([], closed, 'a'), { ask: null, count: 0 })
  assert.deepEqual(asks.map((x) => x.key), ['a', 'b', 'c'])
})
test('PAO-73A: a double click answers one account', () => {
  const answered = []
  const waiting = ['a', 'b']
  const click = singleClick(() => answered.push(waiting.shift()))
  for (const detail of [1, 2, 3]) click({ detail })
  assert.deepEqual(answered, ['a'])
  // The keyboard reports no click count.
  click({ detail: 0 })
  assert.deepEqual(answered, ['a', 'b'])
})
test('PAO-73A: after the last answer the rest of a double click reaches nothing on the page', () => {
  const page = new EventTarget()
  const seen = []
  const types = ['mousedown', 'mouseup', 'click', 'dblclick']
  const send = (type, detail) => page.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { detail }))
  let answers = 0
  const click = singleClick(() => answers++, page)
  click({ detail: 1 })
  // What stands under the pointer after the line has gone.
  for (const type of types) page.addEventListener(type, (e) => seen.push([type, e.detail]))
  for (const type of types) assert.equal(send(type, 2), false)
  send('click', 3)
  assert.deepEqual(seen, [])
  // The next click of its own works, and so does a double click after it.
  for (const [type, detail] of [['mousedown', 1], ['click', 1], ['click', 2]]) send(type, detail)
  assert.deepEqual(seen, [['mousedown', 1], ['click', 1], ['click', 2]])
  click({ detail: 1 })
  seen.length = 0
  send('click', 0)
  assert.deepEqual(seen, [['click', 0]], 'the keyboard is never held back')
  click({ detail: 0 })
  assert.equal(answers, 3)
})
test('PAO-73A: the question is a row of its own in every window size, dialogs or not', () => {
  const read = (file) => fs.readFileSync(new URL('../renderer/' + file, import.meta.url), 'utf8')
  assert.match(read('main.jsx'), /<Top \/>\s+\{!s\.unsaved && <RestAsk \/>\}\s+<div className="body">/)
  const css = read('base.css')
  const rows = css.match(/grid-template-rows: \d+px [^;]*minmax\(0, 1fr\);/g)
  assert.deepEqual(rows, ['60px', '52px', '55px'].map((bar) => `grid-template-rows: ${bar} auto minmax(0, 1fr);`))
  assert.match(css, /\n\.body \{\s+grid-row: 3;/)
})
test('PAO-71A: the strict reading rule never hides the end of a known rest', (t) => {
  const now = Date.now()
  const at = (used, age, reset) => ({ period: 'h5', scope: 'all', used, reset: now + reset * HOUR, observed: now - age * HOUR, source: 'service' })
  const until = (windows) => {
    const c = live(t, 10)
    c.updateProject({ rules: { ...c.project().rules, strict: true } })
    c.applyUsage({ schema: 1, at: Date.now(), providers: { claude: { status: 'ok', windows } } })
    return limit(c)
  }
  const spent = until([at(100, 1.5, 2)])
  assert.equal(spent.ready, false)
  assert.equal(spent.until, now + 2 * HOUR)
  const both = until([at(20, 1.5, 2), { ...at(100, 0, 50), period: 'week' }])
  assert.equal(both.until, now + 50 * HOUR)
  // Without a rest the strict rule still waits for a reading.
  assert.match(until([at(20, 1.5, 2)]).reason, /Güncel ölçüm bekleniyor/)
})
test('a run from the source never shares the Windows app ID of the installed program', () => {
  const main = fs.readFileSync(new URL('../main.cjs', import.meta.url), 'utf8')
  assert.match(main, /setAppUserModelId\('local\.orchestra\.test\.pixeloffice' \+ \(app\.isPackaged \? '' : '\.dev'\)\)/)
})
