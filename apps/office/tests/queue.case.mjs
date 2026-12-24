import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { office, fixture, finish, temp } from './helpers.mjs'
import { OfficeError } from '../lib/capacity.mjs'
import { publicJob } from '../lib/controller.mjs'
function pausedTurn(starts) {
  return async (request) => {
    const gate = Promise.withResolvers()
    starts.set(request.job.id, gate)
    request.signal.addEventListener('abort', () => gate.resolve(), { once: true })
    await gate.promise
    return fixture(request)
  }
}
async function waitFor(fn) {
  for (let i = 0; i < 200 && !fn(); i++) await delay(10)
  assert.ok(fn())
}
test('same-project tasks serialize and a fourth project remains visible in the queue', async (t) => {
  const starts = new Map()
  const c = office(t, { turn: pausedTurn(starts) })
  const add = (label) => {
    const project = c.add(null, label)
    c.updateProject({ mode: 'live', direct: true })
    return { project, job: c.newRun({ request: label + ' job' }) }
  }
  const a = add('a')
  const second = c.newRun({ request: 'second' })
  const b = add('b'),
    d = add('d'),
    e = add('e')
  await waitFor(() => starts.size === 3)
  assert.equal(starts.has(second), false)
  assert.equal(starts.has(e.job), false)
  const rows = c.state().work
  assert.deepEqual(
    rows.map((x) => x.bucket),
    ['active', 'active', 'active', 'queued', 'queued'],
  )
  assert.deepEqual(
    rows.slice(-2).map((x) => [x.position, x.id]),
    [
      [1, second],
      [2, e.job],
    ],
  )
  assert.ok(rows.slice(0, 3).every((x) => x.actors[0].id === 'astra' && x.stage === 'chat'))
  assert.ok(rows.every((x) => !('request' in x) && !('context' in x) && !('answer' in x) && !('agent' in x)))
  starts.get(b.job).resolve()
  await waitFor(() => starts.has(e.job))
  assert.equal(c.tasks.size, 3)
  assert.equal(starts.has(second), false)
  starts.get(a.job).resolve()
  await waitFor(() => starts.has(second))
  assert.equal(c.tasks.size, 3)
  for (const id of [second, d.job, e.job]) starts.get(id).resolve()
  await waitFor(() => !c.tasks.size)
  assert.equal(c.state().work.length, 0)
})
test('queued items can be selected across projects and paused without starting them', async (t) => {
  const starts = new Map()
  const c = office(t, { turn: pausedTurn(starts) })
  c.updateProject({ mode: 'live', direct: true })
  const project = c.current
  const running = c.newRun({ request: 'first job' })
  const queued = c.newRun({ request: 'next job' })
  const other = c.add(null, 'Elsewhere')
  await assert.rejects(c.dispatch('select', { project: other, job: queued }))
  assert.equal(c.current, other)
  await c.dispatch('select', { project, job: queued })
  assert.equal(c.state().job.id, queued)
  c.command({ op: 'pause', id: queued })
  assert.equal(c.state().work.at(-1).bucket, 'paused')
  starts.get(running).resolve()
  await waitFor(() => !c.tasks.size)
  assert.equal(starts.has(queued), false)
  c.command({ op: 'cancel', id: queued })
  assert.equal(c.state().work.length, 0)
})
test('sleeping work frees a project slot and is restored with the correct clock after restart', async (t) => {
  const folder = temp(t)
  const c = office(t, {
    folder,
    turn: async (req) => {
      if (req.job.mode === 'demo') return fixture(req)
      throw new OfficeError('quota', 'wait', Date.now() + 120000)
    },
  })
  c.updateProject({ mode: 'live', direct: true, rules: { autoHandoff: false }, members: ['astra'] })
  const j = await finish(c, c.newRun({ request: 'waiting for a quota' }))
  assert.equal(j.status, 'waiting')
  assert.equal(c.tasks.size, 0)
  assert.equal(c.state().work[0].wake, j.wake)
  assert.equal(c.state().work[0].bucket, 'sleep')
  c.updateProject({ mode: 'demo' })
  const rehearsal = await finish(
    c,
    c.newRun({ request: 'other work during the break', rehearseLimit: false }),
  )
  assert.equal(rehearsal.status, 'done')
  await c.close()
  const restored = office(t, { folder })
  assert.equal(restored.state().work[0].wake, j.wake)
  assert.equal(restored.state().work[0].mode, 'live')
  restored.command({ op: 'pause', id: j.id })
  assert.ok(!restored.state().work[0].wake)
})
test('workspace approvals live in the global queue only until accepted', async (t) => {
  const c = office(t)
  const project = c.current
  const j = await finish(c, c.newRun({ request: 'Prepare release notes', rehearseLimit: false }))
  const pending = c.state().work
  assert.equal(pending[0].bucket, 'decision')
  assert.equal(pending[0].status, 'review')
  await c.dispatch('select', { project: 'chat' })
  assert.equal(c.state().work[0].projectId, project)
  assert.equal(c.state().runs.length, 0)
  await c.dispatch('select', { project, job: j.id })
  c.command({ op: 'accept', id: j.id, acknowledge: true })
  assert.equal(c.state().work.length, 0)
  c.command({ op: 'reopen', id: j.id })
  assert.equal(c.state().work.length, 1)
})
test('file completeness reaches the revision picker, full files and checkpoints stay in main', () => {
  const item = publicJob({
    finished: 1,
    round: 2,
    accepted: 3,
    context: [{ name: 'a.txt', text: 'private' }],
    files: [
      {
        content: 'private',
        saved: 'private',
        key: 'branch-0',
        incomplete: true,
        diff: 'private',
        beforeHash: 'hash',
      },
    ],
  })
  assert.equal(item.files[0].key, 'branch-0')
  assert.equal(item.files[0].incomplete, true)
  assert.equal(item.files[0].size, 7)
  assert.equal(item.finished, 1)
  assert.equal(item.round, 2)
  assert.equal(item.accepted, 3)
  assert.ok(!JSON.stringify(item).includes('private'))
})
