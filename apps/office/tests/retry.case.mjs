import { test } from 'node:test'
import assert from 'node:assert/strict'
import { office, finish } from './helpers.mjs'
import { OfficeError } from '../lib/capacity.mjs'
import { floorCast, floorActivity } from '../lib/cues.mjs'
import { terminalKey, reopenCLI, retryOrigin } from '../lib/drafts.mjs'

function message(c, seat = 'sol', more = {}) {
  const { model, pool, effort } = c.roster(c.project()).find((a) => a.id === seat)
  return c.dispatch('cliSend', {
    projectId: c.current,
    mode: c.project().mode,
    seat,
    model,
    pool,
    effort,
    request: 'test call',
    ...more,
  })
}
const fail = () => {
  throw new OfficeError('provider', 'offline')
}

test('only an explicit retry follows the selected CLI, preserving history, draft, notes and usage boundaries', async (t) => {
  let calls = 0
  const c = office(t, {
    turn: async () => (++calls === 1 ? fail() : { text: 'OK', usage: { in: 17, out: 2 } }),
  })
  c.updateProject({ mode: 'live' })
  const source = await finish(c, await message(c))
  const id = source.id
  assert.equal(source.status, 'blocked')
  assert.equal(c.state().job, null)
  await assert.rejects(message(c, 'sol', { retryOf: id }))
  await c.dispatch('select', { job: id })
  const state = c.state()
  assert.ok(state.work.some((r) => r.id === id))
  const seat = state.roster.find((a) => a.id === 'sol')
  const drafts = new Map(),
    p = c.project(),
    key = terminalKey(p, seat)
  assert.equal(reopenCLI(drafts, p, state.job, seat, true), 'ready')
  assert.equal(retryOrigin(drafts, key, id, id, null), id)
  assert.equal(retryOrigin(drafts, key, id, 'other', null), undefined)
  assert.equal(retryOrigin(drafts, key, undefined, id, null), undefined)
  assert.equal(retryOrigin(drafts, key, id, id, { job: 'other' }), undefined)
  const existing = new Map([[key, 'unrelated']])
  assert.equal(reopenCLI(existing, p, state.job, seat, true), 'existing')
  assert.equal(retryOrigin(existing, key, id, id, null), undefined)
  await assert.rejects(message(c, 'neon', { retryOf: id }))
  await assert.rejects(message(c, 'sol', { retryOf: id, pool: 'other' }))
  const independent = await finish(c, await message(c, 'sol'))
  assert.equal(c.state().job.id, id)
  assert.equal(c.state().cliReplacement, undefined)
  await assert.rejects(message(c, 'sol', { retryOf: id, parent: independent.id }))
  const child = await finish(c, await message(c, 'sol', { retryOf: id, request: 'edited request' }))
  assert.equal(child.status, 'done')
  assert.equal(child.used, 1)
  assert.equal(child.request, 'edited request')
  assert.equal(child.thread, child.id)
  assert.equal(child.rules.apiRouting, 'off')
  assert.equal(child.rules.autoHandoff, false)
  assert.ok(!child.noteRefs?.length)
  assert.equal(c.state().job.id, child.id)
  assert.equal(
    c.state().work.some((r) => r.id === id),
    false,
  )
  assert.equal(c.getJob(id).status, 'blocked')
  assert.equal(c.ledger.attempts(id).length, 1)
  assert.equal(c.ledger.attempts(child.id)[0].meter.total, 19)
  await c.dispatch('select', { job: id })
  assert.equal(c.state().cliReplacement, child.id)
  await assert.rejects(message(c, 'sol', { retryOf: id }))
  assert.equal(calls, 3)
  await c.dispatch('forget', { id: child.id })
  assert.equal(c.state().cliReplacement, undefined)
  assert.equal(
    c.state().work.some((r) => r.id === id),
    true,
  )
  assert.deepEqual(c.repo.db.prepare('PRAGMA foreign_key_check').all(), [])
})
test('a succession of failed re-sends needs only one action and never empties the office', async (t) => {
  const c = office(t, { turn: async () => fail() })
  c.updateProject({ mode: 'live' })
  const boss = c.project().boss
  const seat = boss === 'sol' ? 'neon' : 'sol'
  const a = await finish(c, await message(c, seat))
  await c.dispatch('select', { job: a.id })
  const b = await finish(c, await message(c, seat, { retryOf: a.id }))
  const d = await finish(c, await message(c, seat, { retryOf: b.id }))
  const s = c.state()
  assert.deepEqual(
    s.work.map((x) => x.id),
    [d.id],
  )
  assert.equal(s.runs.length, 3)
  assert.equal(d.team.length, 1)
  for (const replay of [false, true]) {
    const r = floorCast(s, c.project(), d, true, replay)
    assert.equal(r.boss, boss)
    assert.equal(r.roster.length, s.roster.filter((a) => a.enabled).length)
    assert.ok(r.roster.length > 1)
    assert.equal(r.roster.filter((a) => a.id === seat).length, 1)
  }
  const n = s.job.events.length
  assert.equal(floorActivity(s.job).filter((e) => e.text === d.problem).length, 1)
  assert.equal(s.job.events.length, n)
})
test('the replay of a retired CLI restores its historical speaker only for that replay', () => {
  const old = { id: 'a', model: 'old' }
  const s = {
    roster: [
      { id: 'p', enabled: true },
      { id: 'a', enabled: false },
    ],
  }
  const p = { boss: 'p' }
  const j = { boss: 'a', team: [old], consoleSeat: 'a', events: [], participants: [] }
  assert.deepEqual(floorCast(s, p, j, false, true).roster, [s.roster[0], old])
  assert.deepEqual(floorCast(s, p, j, true, false).roster, [s.roster[0]])
  assert.equal(floorCast(s, p, { ...j, consoleSeat: null }, true, false).boss, 'a')
  assert.equal(s.roster.length, 2)
  assert.deepEqual(floorActivity(null), [])
})
