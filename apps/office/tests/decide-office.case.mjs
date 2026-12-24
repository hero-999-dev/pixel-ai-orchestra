// docs/karar-PAO-51A.md: the owner's bulk decision, through the controller.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agent, office } from './helpers.mjs'
import { signals } from '../lib/performance.mjs'

const add = (c, id, over = {}) => {
  const j = {
    id,
    projectId: c.current,
    created: 1,
    title: id,
    mode: 'live',
    status: 'review',
    request: 'SECRET',
    used: 1,
    team: [agent('opus')],
    final: { agent: 'opus', answer: 'SECRET' },
    files: [],
    events: [],
    ...over,
  }
  c.repo.checkpoint(j, c.book)
  return j
}
const items = async (c, ids) =>
  (await c.dispatch('decideList')).rows
    .filter((r) => ids.includes(r.id))
    .map(({ id, projectId, stamp }) => ({ id, projectId, stamp }))

test('list: only team reviews, no private text', async (t) => {
  const c = office(t)
  add(c, 'a')
  add(c, 'b', { status: 'done' })
  add(c, 'c', { direct: true })
  const list = await c.dispatch('decideList')
  assert.deepEqual(
    list.rows.map((r) => r.id),
    ['a'],
  )
  assert.equal(list.total, 1)
  assert.ok(!JSON.stringify(list).includes('SECRET'))
})

test('accept leaves the same record as a single approval and refuses a warned one', async (t) => {
  const c = office(t)
  add(c, 'a')
  add(c, 'single')
  add(c, 'w', { quality: { verdict: 'revise', at: 1 } })
  const r = await c.dispatch('decide', { action: 'accept', items: await items(c, ['a', 'w']) })
  assert.deepEqual(r.done, ['a'])
  assert.deepEqual(
    r.failed.map((f) => f.id),
    ['w'],
  )
  assert.equal(c.getJob('w').status, 'review')
  await c.dispatch('control', { id: 'single', op: 'accept' })
  const shape = (id) => {
    const { status, accepted, events } = c.getJob(id)
    return [status, accepted > 0, events.map((e) => e.text)]
  }
  assert.deepEqual(shape('a'), shape('single'))
})

test('a changed review is skipped, the others go on', async (t) => {
  const c = office(t)
  add(c, 'a')
  add(c, 'b')
  const seen = await items(c, ['a', 'b'])
  add(c, 'a', { files: [{ id: 'f', name: 'x.js', from: 'opus', stage: 'final' }], quality: { verdict: 'pass', at: 5 } })
  const r = await c.dispatch('decide', { action: 'accept', items: seen })
  assert.deepEqual(r.done, ['b'])
  assert.equal(c.getJob('a').status, 'review')
})

test('closing is neutral for learning and can be undone without a rework mark', async (t) => {
  const c = office(t)
  add(c, 'a')
  add(c, 'plain', { status: 'cancelled' })
  const seen = await items(c, ['a'])
  assert.deepEqual((await c.dispatch('decide', { action: 'close', items: seen })).done, ['a'])
  const j = c.getJob('a')
  assert.equal(j.status, 'cancelled')
  assert.ok(j.closed > 0)
  for (const row of signals(j).rows) assert.equal(row.accepted + row.delivered + row.declined, 0)
  const back = await c.dispatch('decide', {
    action: 'reopen',
    items: ['a', 'plain'].map((id) => ({ id, projectId: c.current })),
  })
  assert.deepEqual(back.done, ['a'])
  assert.deepEqual(
    back.failed.map((f) => f.id),
    ['plain'],
  )
  assert.equal(c.getJob('a').status, 'review')
  assert.ok(!c.getJob('a').reopened && !c.getJob('a').closed)
})

test('the last closing survives in the list as one batch and can be undone later', async (t) => {
  const c = office(t)
  for (const id of ['a', 'b', 'k']) add(c, id)
  await c.dispatch('decide', { action: 'close', items: await items(c, ['a', 'b']) })
  await c.dispatch('decide', { action: 'accept', items: await items(c, ['k']) })
  const { closed } = await c.dispatch('decideList')
  assert.deepEqual(closed.map((r) => r.id).sort(), ['a', 'b'])
  const back = await c.dispatch('decide', {
    action: 'reopen',
    items: closed.map(({ id, projectId }) => ({ id, projectId })),
  })
  assert.equal(back.done.length, 2)
  assert.deepEqual((await c.dispatch('decideList')).closed, [])
})

test('a newer closing of a removed project does not hide the last one that can be undone', async (t) => {
  const c = office(t)
  add(c, 'a', { status: 'cancelled', closed: 5 })
  add(c, 'gone', { status: 'cancelled', closed: 9, projectId: 'removed' })
  add(c, 'old', { status: 'cancelled', closed: 2 })
  const { closed } = await c.dispatch('decideList')
  assert.deepEqual(
    closed.map((r) => r.id),
    ['a'],
  )
})

test('closing a reopened review keeps its recorded rework', async (t) => {
  const c = office(t)
  const team = [{ id: 'opus', pool: 'claude', model: 'claude-opus-5-6', name: 'Opus' }]
  add(c, 'r', { reopened: 1, team, final: { agent: 'opus', text: 'x' } })
  const count = () => signals(c.getJob('r')).rows.reduce((n, x) => n + x.delivered, 0)
  assert.equal(count(), 1)
  await c.dispatch('decide', { action: 'close', items: await items(c, ['r']) })
  assert.equal(count(), 1)
})

test('an applied file is counted: the app stores the time, not true', async (t) => {
  const c = office(t)
  add(c, 'a', {
    files: [
      { id: 'f', name: 'x.js', from: 'opus', stage: 'final', applied: 1700000000000 },
      { id: 'g', name: 'y.js', from: 'opus', stage: 'final' },
    ],
  })
  const [row] = (await c.dispatch('decideList')).rows
  assert.deepEqual([row.files, row.applied], [2, 1])
})

test('an invalid request changes nothing', async (t) => {
  const c = office(t)
  add(c, 'a')
  const [one] = await items(c, ['a'])
  for (const bad of [
    { action: 'accept', items: [] },
    { action: 'accept', items: [one, one] },
    { action: 'delete', items: [one] },
  ])
    await assert.rejects(async () => c.dispatch('decide', bad))
  assert.equal(c.getJob('a').status, 'review')
})
