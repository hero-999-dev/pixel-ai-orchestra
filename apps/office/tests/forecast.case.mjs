import { test } from 'node:test'
import assert from 'node:assert/strict'
import { office, snap, windowOf, finish, fixture } from './helpers.mjs'
import { estimateCalls } from '../lib/catalog.mjs'
import { costBound } from '../lib/capacity.mjs'
test('a live routing forecast never starts providers, persists reservations or reads the draft', async (t) => {
  let executions = 0
  const c = office(t, {
    turn: () => {
      executions++
      throw Error('must never be used')
    },
  })
  const before = structuredClone(c.book),
    project = structuredClone(c.project())
  const revision = c.ledger.revision
  const runCount = c.repo.db.prepare('select count(*) n from jobs').get().n
  const plan = await c.dispatch('forecast', { request: 'private hello', photos: 2, reviewAll: true })
  assert.equal(plan.status, 'ready')
  assert.equal(plan.used, 20)
  assert.equal(plan.steps.length, 20)
  assert.equal(plan.steps[0].id, 'astra')
  assert.equal(plan.steps.at(-2).id, 'astra')
  assert.equal(plan.steps.at(-1).stage, 'quality')
  assert.notEqual(plan.steps.at(-1).id, 'astra')
  assert.equal(
    plan.groups.reduce((n, g) => n + g.calls, 0),
    20,
  )
  assert.equal(executions, 0)
  assert.ok(!JSON.stringify(plan).includes('private hello'))
  assert.deepEqual(c.book, before)
  assert.deepEqual(c.project(), project)
  assert.equal(c.ledger.revision, revision)
  assert.equal(c.repo.db.prepare('select count(*) n from jobs').get().n, runCount)
  assert.equal(c.state().work.length, 0)
  assert.equal(c.ledger.bounds('live').first, null)
})
test('a boolean local code hint matches coding benchmarks without reading the draft or charging', async (t) => {
  const c = office(t)
  c.updateProject({ members: ['astra', 'neon'], boss: 'astra', rules: { pair: true, benchmarks: true } })
  const input = {
    code: true,
    get request() {
      throw Error('draft read')
    },
  }
  const plan = await c.dispatch('forecast', input)
  assert.equal(plan.status, 'ready')
  assert.equal(plan.code, true)
  assert.equal(plan.steps.length, 2)
  assert.equal(plan.steps[0].domain, undefined, 'fixed author is not chosen by scoring')
  assert.equal(plan.steps[1].domain, 'code')
  assert.match(plan.steps[1].why, /CursorBench/)
  const normal = await c.dispatch('forecast', { code: 'true' })
  assert.equal(normal.code, false)
  assert.equal(normal.steps[1].domain, 'reasoning')
  assert.doesNotMatch(normal.steps[1].why, /CursorBench/)
  c.updateProject({ rules: { benchmarks: false } })
  const off = await c.dispatch('forecast', input)
  assert.equal(off.steps[1].domain, undefined)
  assert.doesNotMatch(off.steps[1].why, /BenchLM|CursorBench/)
  assert.equal(c.book.calls.length, 0)
  assert.equal(c.state().work.length, 0)
})
test('unassigned branches have a working default and match planning on an unchanged account', async (t) => {
  const c = office(t, {
    turn: async (req) => {
      if (req.call.stage === 'plan')
        return {
          text: JSON.stringify({
            summary: 'go',
            parts: Array.from({ length: 5 }, (_, i) => ({
              title: 'p' + i,
              brief: 'do work',
              prefer: i === 1 ? 'unknown' : i === 2 ? null : '',
            })),
          }),
        }
      return fixture(req)
    },
  })
  c.updateProject({ mode: 'live' })
  const plan = await c.dispatch('forecast')
  const j = await finish(c, c.newRun({ request: 'Let the office assign the work' }))
  assert.equal(j.status, 'review')
  assert.equal(j.used, estimateCalls(j.rules))
  assert.equal(c.book.calls.filter((x) => x.busy).length, 0)
  assert.deepEqual(
    c.book.calls.map((x) => x.agent),
    plan.steps.map((v) => v.id),
  )
  assert.equal(c.state().work.length, 1)
})
test('shared Vibe allowance is reduced once for GLM and Mistral and never reaches Z.ai', async (t) => {
  const c = office(t, { snapshot: snap('mistral', windowOf(80)) })
  c.updateProject({
    members: ['mistral', 'vibeGlm'],
    boss: 'vibeGlm',
    rules: { parts: 1, reviewers: 1, strict: true },
  })
  const plan = await c.dispatch('forecast')
  assert.equal(plan.status, 'ready')
  assert.equal(plan.groups.length, 1)
  const [g] = plan.groups
  assert.equal(g.calls, 7)
  assert.equal(g.windows[0].start, 80)
  assert.equal(g.windows[0].projected, 87)
  assert.equal(g.agents.length, 2)
  assert.equal(g.unmetered, false)
  assert.equal(g.pool, 'mistral')
  assert.ok(c.book.calls.length === 0)
})
test('an image handoff, a measured-only policy and a call ceiling have distinct forecast outcomes', async (t) => {
  const c = office(t)
  c.updateProject({ members: ['vibeGlm', 'astra'], boss: 'vibeGlm', direct: true })
  const plan = await c.dispatch('forecast', { photos: 1 })
  assert.equal(plan.steps[0].from, 'vibeGlm')
  assert.equal(plan.steps[0].id, 'astra')
  c.updateProject({ rules: { autoHandoff: false } })
  const blocked = await c.dispatch('forecast', { photos: 1 })
  assert.equal(blocked.status, 'blocked')
  assert.equal(blocked.used, 0)
  const strict = await c.dispatch('forecast', { strict: true })
  assert.equal(strict.eligible, 0)
  assert.equal(strict.used, 0)
  c.updateProject({ direct: false, rules: { maxCalls: 4, autoHandoff: true } })
  const short = await c.dispatch('forecast')
  assert.equal(short.status, 'limit')
  assert.equal(short.used, 4)
  assert.equal(short.expected, 14)
  assert.equal(short.ceiling, 4)
})
test('a full quota shows its actual reset, a fallback starts immediately on another plan', async (t) => {
  const reset = Date.now() + 3 * 3600000
  const c = office(t, { snapshot: snap('codex', windowOf(100, { reset })) })
  c.updateProject({ members: ['sol', 'astra'], boss: 'astra', direct: true })
  const wait = await c.dispatch('forecast')
  assert.equal(wait.status, 'waiting')
  assert.equal(wait.wake, reset)
  assert.equal(wait.steps.length, 0)
  c.updateProject({ members: ['sol', 'astra', 'neon'] })
  const ready = await c.dispatch('forecast')
  assert.equal(ready.status, 'ready')
  assert.equal(ready.steps[0].id, 'neon')
  assert.equal(ready.steps[0].from, 'astra')
  assert.deepEqual(
    ready.unavailable.map((x) => x.until),
    [reset, reset],
  )
})
test('paid previews show held units for the chosen image count while real spending stays zero', async (t) => {
  const c = office(t)
  c.updateProject({ direct: true, boss: 'apiOpen', members: ['apiOpen'] })
  const pricing = { useApi: true, budget: 10, inputRate: 2, outputRate: 5 }
  c.settings({ overrides: { apiOpen: { model: 'api-example' } }, policies: { openaiApi: pricing } })
  const a = await c.dispatch('forecast', { photos: 2 })
  assert.equal(a.status, 'ready')
  assert.equal(a.reserve, costBound(pricing, undefined, 2))
  assert.equal(a.reserve, a.groups[0].reserve)
  assert.ok(a.groups[0].windows[0].projected > 0)
  assert.equal(c.state().limits.apiOpen.spent, 0)
  c.settings({ policies: { openaiApi: { ...pricing, useApi: false } } })
  const b = await c.dispatch('forecast')
  assert.equal(b.status, 'blocked')
  assert.equal(b.reserve, 0)
})
