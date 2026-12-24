import assert from 'node:assert/strict'
import { test } from 'node:test'
import { office, fixture, finish, temp } from './helpers.mjs'

function disk(c) {
  let mode = null
  const checkpoint = c.repo.checkpoint.bind(c.repo)
  c.repo.checkpoint = (j, ...args) => {
    if (mode?.(j)) throw Object.assign(Error('no space left'), { code: 'SQLITE_FULL' })
    return checkpoint(j, ...args)
  }
  return (fn) => {
    mode = fn
  }
}
test('a failed last booking checkpoint releases the paid reservation before contacting the provider', async (t) => {
  let turns = 0
  const c = office(t, {
    turn: async (r) => {
      turns++
      return fixture(r)
    },
  })
  c.settings({
    overrides: { apiOpen: { model: 'fixture' } },
    policies: { openaiApi: { useApi: true, budget: 1, inputRate: 1, outputRate: 2 } },
  })
  c.updateProject({ mode: 'live', direct: true, boss: 'apiOpen', members: ['apiOpen'] })
  const block = disk(c)
  block((j) => !!j.inflight.chat)
  const id = c.newRun({ request: 'Test metered delivery' })
  const j = await finish(c, id)
  assert.equal(turns, 0)
  assert.equal(j.status, 'blocked')
  assert.equal(j.used, 0)
  assert.deepEqual(j.inflight, {})
  assert.equal(c.book.calls.length, 0)
  assert.equal(c.state().limits.apiOpen.spent, 0)
  assert.equal(c.state().attempts.length, 0)
  assert.equal(c.state().unsaved, 0)
  assert.ok(!j.events.some((e) => e.type === 'route'))
  block(null)
  c.command({ id, op: 'resume' })
  const done = await finish(c, id)
  assert.equal(done.status, 'done')
  assert.equal(done.used, 1)
  assert.equal(turns, 1)
  assert.equal(c.state().attempts[0].cost, 0.0009)
})
test('unwritten answers stay visible and prevent repeated live calls, then commit exactly once', async (t) => {
  const folder = temp(t)
  let calls = 0
  const c = office(t, {
    folder,
    turn: async (r) => {
      calls++
      return fixture(r)
    },
  })
  const block = disk(c)
  c.updateProject({ mode: 'live', direct: true })
  block((j) => !!j.final)
  const id = c.newRun({ request: 'Keep my answer' })
  const failure = await finish(c, id)
  assert.equal(failure.status, 'blocked')
  assert.ok(failure.final.answer)
  assert.equal(c.state().unsaved, 1)
  assert.equal(c.state().job.final.answer, failure.final.answer)
  assert.equal(c.state().runs[0].status, 'blocked')
  assert.equal(c.state().work[0].bucket, 'decision')
  assert.equal(c.book.calls[0].busy, false)
  assert.equal(c.repo.load(id).status, 'running')
  assert.throws(() => c.command({ id, op: 'resume' }), { code: 'storage' })
  assert.throws(() => c.newRun({ request: 'Do not contact' }))
  await assert.rejects(c.close(), { code: 'storage' })
  assert.equal(c.stopping, false)
  assert.equal(calls, 1)
  block(null)
  await c.dispatch('retryWrites')
  assert.equal(c.state().unsaved, 0)
  assert.equal(c.state().usage.total.tokens, 700)
  await c.close()
  const reopened = office(t, {
    folder,
    turn: async (r) => {
      calls++
      return fixture(r)
    },
  })
  reopened.command({ id, op: 'resume' })
  const j = await finish(reopened, id)
  assert.equal(calls, 1)
  assert.equal(j.status, 'done')
  assert.equal(j.final.answer, failure.final.answer)
  assert.equal(reopened.state().attempts.length, 1)
  assert.equal(reopened.state().usage.total.tokens, 700)
})
test('no submitted call or stranded busy seat if attachments cannot be read', async (t) => {
  let count = 0
  const c = office(t, {
    turn: async (r) => {
      count++
      return fixture(r)
    },
  })
  c.updateProject({ mode: 'live', direct: true })
  c.repo.photos = () => {
    throw Error('offline')
  }
  const j = await finish(c, c.newRun({ request: 'Attachments' }))
  assert.equal(count, 0)
  assert.equal(j.used, 0)
  assert.equal(j.status, 'blocked')
  assert.equal(c.book.calls.length, 0)
  assert.equal(c.state().usage.total.calls, 0)
})
test('failed branch save leaves completed peers intact, without charging the failed dispatch', async (t) => {
  const seen = []
  const c = office(t, {
    turn: async (r) => {
      seen.push(r.call.stage + '-' + r.call.index)
      return fixture(r)
    },
  })
  c.updateProject({ mode: 'live' })
  const block = disk(c)
  block((j) => !!j.inflight['branch-1'])
  const id = c.newRun({ request: 'Parallel' })
  const paused = await finish(c, id)
  assert.equal(paused.status, 'blocked')
  assert.deepEqual(paused.inflight, {})
  assert.equal(paused.used, seen.length)
  assert.equal(paused.parts[1].status, 'queued')
  assert.ok(c.book.calls.every((c) => !c.busy))
  assert.ok(!seen.includes('branch-1'))
  block(null)
  c.command({ id, op: 'resume' })
  const done = await finish(c, id)
  assert.equal(done.status, 'review')
  assert.equal(done.used, 14)
  assert.equal(seen.length, 14)
  assert.equal(seen.filter((x) => x === 'branch-0').length, 1)
  assert.equal(seen.filter((x) => x === 'branch-1').length, 1)
})
