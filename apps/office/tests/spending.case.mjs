import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agent, opts, snap, windowOf, office, finish, temp, fixture } from './helpers.mjs'
import { rules, normalizeRules, isPaid } from '../lib/catalog.mjs'
import { costBound, reserve, settle, rank } from '../lib/capacity.mjs'
import { createJob } from '../lib/workflow.mjs'
const config = { useApi: true, budget: 20, inputRate: 1, outputRate: 1 }
const paid = (id) => ({ ...agent(id), model: 'fixture' })
const job = (team, delta = {}) => ({
  id: 'job',
  projectId: 'p',
  team,
  mode: 'live',
  used: 0,
  boss: team[0].id,
  attachments: [],
  rules: { ...rules, ...delta },
})
const context = () => ({ ...opts(), policies: { openaiApi: config, mistralApi: config } })
const call = { stage: 'branch' }
const upper = costBound(config)

test('subscriptions first preserves explicit director choices and treats the GLM plan as a subscription', () => {
  const ctx = context(),
    j = job([paid('apiOpen'), agent('glm'), agent('astra')])
  ctx.snapshot = snap('codex', windowOf(80))
  const automated = reserve(ctx, j, { ...call, prefer: 'apiOpen' })
  assert.equal(isPaid(automated.agent.pool), false)
  const forced = reserve(ctx, j, { stage: 'plan', force: 'apiOpen' })
  assert.equal(forced.agent.pool, 'openaiApi')
  assert.equal(forced.ticket.cost, upper)
  assert.equal(reserve(ctx, j, { ...call, exclude: ['glm', 'astra'] }).agent.id, 'apiOpen')
  j.rules.apiRouting = 'off'
  assert.throws(() => reserve(ctx, j, { stage: 'final', force: 'apiOpen' }), { code: 'blocked' })
  j.mode = 'demo'
  assert.equal(reserve(ctx, j, { stage: 'plan', force: 'apiOpen' }).ticket.cost, 0)
})
test('concurrent tickets across two paid providers cannot exceed one per-task allowance', () => {
  const ctx = context(),
    j = job([paid('apiOpen'), paid('apiMist')], { apiLimit: upper * 2 })
  const a = reserve(ctx, j, { ...call, force: 'apiOpen' })
  const b = reserve(ctx, j, { ...call, force: 'apiMist' })
  assert.equal(ctx.book.calls.length, 2)
  assert.throws(() => reserve(ctx, j, call), { code: 'blocked' })
  assert.ok(rank(ctx, j, call).every((item) => item.q.reason.includes('tavan')))
  assert.equal(j.used, 2)
  settle(ctx, a.ticket, { in: 20, out: 20 }, null)
  assert.throws(() => reserve(ctx, j, call), { code: 'blocked' })
  settle(ctx, b.ticket, { in: 100, out: 200 }, null)
  assert.equal(reserve(ctx, j, call).ticket.cost, upper)
  assert.equal(reserve(ctx, { ...j, id: 'new', used: 0 }, call).ticket.cost, upper)
})
test('unknown paid spend stays reserved even if a provider times out or retries', () => {
  const ctx = context(),
    j = job([paid('apiMist'), paid('apiOpen')], { apiLimit: upper })
  const charge = reserve(ctx, j, { ...call, force: 'apiMist' })
  settle(ctx, charge.ticket, null, { code: 'timeout' })
  assert.equal(charge.ticket.hold, true)
  assert.equal(charge.ticket.busy, false)
  assert.throws(() => reserve(ctx, j, call), { code: 'blocked' })
  assert.equal(normalizeRules({ apiLimit: 0.0000001 }).apiLimit, 0.000001)
})
test('the preview flags a budget shortage with zero charges and observes the project opt-out', async (t) => {
  const c = office(t)
  c.settings({
    overrides: { apiOpen: { model: 'o' }, apiMist: { model: 'm' } },
    policies: { openaiApi: config, mistralApi: config },
  })
  c.updateProject({ members: ['apiOpen', 'apiMist'], boss: 'apiOpen', rules: { apiLimit: upper * 2 } })
  const plan = await c.dispatch('forecast')
  assert.equal(plan.status, 'blocked')
  assert.equal(plan.used, 2)
  assert.equal(plan.reserve, upper * 2)
  assert.equal(plan.apiLimit, upper * 2)
  assert.equal(c.book.calls.length, 0)
  c.updateProject({ rules: { apiRouting: 'off' } })
  const closed = await c.dispatch('forecast')
  assert.equal(closed.used, 0)
  assert.equal(closed.reserve, 0)
})
test('resuming a task after the routing window still includes its historic API holds', async (t) => {
  const folder = temp(t)
  const c = office(t, { folder })
  c.settings({ overrides: { apiOpen: { model: 'o' } }, policies: { openaiApi: config } })
  c.updateProject({
    mode: 'live',
    members: ['apiOpen'],
    boss: 'apiOpen',
    direct: true,
    rules: { apiLimit: 0.1 },
  })
  const p = c.project()
  const j = createJob({
    project: p,
    mode: 'live',
    team: [paid('apiOpen')],
    boss: p.boss,
    rules: p.rules,
    request: 'A long-running job',
  })
  const at = Date.now() - 50 * 86400000
  j.created = at
  j.status = 'paused'
  j.used = 1
  c.book.calls.push({
    id: j.id + '-1',
    run: j.id,
    project: p.id,
    thread: j.id,
    mode: 'live',
    pool: 'openaiApi',
    agent: 'apiOpen',
    stage: 'chat',
    at,
    finished: at + 1500,
    busy: false,
    hold: true,
    pricing: config,
    cost: 0.05,
  })
  c.repo.checkpoint(j, c.book)
  await c.close()
  let calls = 0
  const next = office(t, {
    folder,
    turn: async (req) => {
      calls++
      return fixture(req)
    },
  })
  assert.equal(next.book.calls.length, 0)
  next.command({ op: 'resume', id: j.id })
  const stopped = await finish(next, j.id)
  assert.equal(stopped.status, 'blocked')
  assert.equal(calls, 0)
  next.updateProject({ rules: { apiLimit: 0.2 } })
  next.command({ op: 'resume', id: j.id, updateTeam: true })
  const done = await finish(next, j.id)
  assert.equal(done.status, 'done')
  assert.equal(calls, 1)
  assert.equal(next.ledger.attempts(j.id).length, 2)
})
