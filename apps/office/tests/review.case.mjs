import assert from 'node:assert/strict'
import { test } from 'node:test'
import { office, fixture, finish } from './helpers.mjs'
import { OfficeError } from '../lib/capacity.mjs'
import { estimateCalls, normalizeRules, reviewTargets, rules } from '../lib/catalog.mjs'
test('full review is optional, priced before a task starts and independent from vote count', () => {
  assert.equal(estimateCalls(rules), 14)
  assert.equal(estimateCalls({ ...rules, reviewAll: true }), 20)
  assert.equal(estimateCalls({ ...rules, reviewAll: true, rounds: 3 }, true), 1)
  assert.equal(estimateCalls({ ...rules, reviewAll: true, rounds: 3, reviewers: 4 }), 42)
  assert.deepEqual(reviewTargets(rules, 3), [4, 0])
  assert.deepEqual(reviewTargets({ ...rules, reviewAll: true }, 2), [0, 1, 2, 3, 4])
  assert.deepEqual(reviewTargets({ ...rules, reviewAll: true, parts: 1 }, 2), [0, 0])
  assert.equal(normalizeRules({ reviewAll: 'yes' }).reviewAll, false)
})
test('every branch gets an independent critique and author response on every round', async (t) => {
  const c = office(t)
  c.updateProject({ mode: 'live', rules: { reviewAll: true, maxCalls: 40, rounds: 2 } })
  const j = await finish(c, c.newRun({ request: 'Test all five contributions' }))
  assert.equal(j.status, 'review')
  assert.equal(j.used, estimateCalls(j.rules))
  assert.equal(j.exchange.length, 20)
  for (const round of [1, 2])
    for (const branch of [0, 1, 2, 3, 4]) {
      const [review, reply] = j.exchange.filter((x) => x.branch === branch && x.round === round)
      assert.equal(review.stage, 'review')
      assert.notEqual(review.agent, review.to)
      assert.equal(reply.stage, 'reply')
      assert.equal(reply.agent, review.to)
      assert.equal(reply.to, review.agent)
      assert.ok(j.parts[branch].revised)
    }
  assert.equal(j.ballots.length, 2)
  assert.equal(new Set(j.ballots.map((x) => x.agent)).size, 2)
})
test('the call ceiling pauses a full round and resume uses durable review keys', async (t) => {
  const c = office(t)
  c.updateProject({ mode: 'live', rules: { reviewAll: true, maxCalls: 9 } })
  const id = c.newRun({ request: 'Review under a cap' })
  const halted = await finish(c, id)
  assert.equal(halted.status, 'limit')
  assert.equal(halted.exchange.length, 3)
  assert.equal(halted.used, 9)
  const stamps = halted.exchange.map((r) => r.at)
  c.command({ op: 'resume', id, extra: 11 })
  const done = await finish(c, id)
  assert.equal(done.status, 'review')
  assert.deepEqual(
    done.exchange.slice(0, 3).map((r) => r.at),
    stamps,
  )
  assert.equal(done.exchange.length, 10)
  assert.equal(done.used, 20)
})
test('a revised contribution is reviewed by someone other than the person who took it over', async (t) => {
  let failed = false
  const c = office(t, {
    turn: async (req) => {
      if (req.call.stage === 'reply' && !failed) {
        failed = true
        throw new OfficeError('model', 'unavailable')
      }
      return fixture(req)
    },
  })
  c.updateProject({ mode: 'live', rules: { parts: 1, reviewers: 1, reviewAll: true, rounds: 2 } })
  const j = await finish(c, c.newRun({ request: 'Let another author take over' }))
  assert.equal(j.status, 'review')
  const [first, author, second, reply] = j.exchange
  assert.notEqual(first.to, author.agent)
  assert.notEqual(author.agent, second.agent)
  assert.equal(second.to, author.agent)
  assert.equal(reply.agent, author.agent)
})

test('two seats for the same model cannot pass the independent voter check even after renaming', async (t) => {
  const c = office(t)
  c.settings({ overrides: { sol: { name: 'Second director', model: 'GPT-6.3-ASTRA' } } })
  c.updateProject({ members: ['astra', 'sol'], boss: 'astra', mode: 'demo' })
  assert.throws(() => c.newRun({ request: 'No self-review' }), { code: 'setup' })
  c.updateProject({ direct: true })
  const direct = await finish(c, c.newRun({ request: 'A single response is allowed' }))
  assert.equal(direct.status, 'done')
  assert.equal(direct.used, 1)
})
test('concurrent votes and critiques distinguish the model behind each role, including shared Vibe seats', async (t) => {
  const c = office(t)
  c.settings({ overrides: { sol: { name: 'Other seat', model: 'gpt-6.3-astra' } } })
  const members = ['astra', 'sol', 'vibeGlm', 'mistral']
  c.updateProject({
    members,
    boss: 'astra',
    mode: 'demo',
    rules: { parallel: 4, parts: 4, reviewAll: true, reviewers: 3, rounds: 2, maxCalls: 32 },
  })
  const job = await finish(c, c.newRun({ request: 'Independent reviews and votes', rehearseLimit: false }))
  assert.equal(job.status, 'review')
  assert.deepEqual(
    new Set(job.ballots.map((v) => v.sourceModel)),
    new Set(['codex|gpt-6.3-astra', 'mistral|glm-5-3', 'mistral|mistral-large-4-0-3']),
  )
  for (const item of job.exchange.filter((v) => v.stage === 'review')) {
    const author = item.round === 1 ? job.parts[item.branch].output : job.answers['reply-1-' + item.branch]
    const reply = job.answers['reply-' + item.round + '-' + item.branch]
    assert.notEqual(author.sourceModel, item.sourceModel)
    assert.notEqual(reply.sourceModel, item.sourceModel)
  }
})
test('updating the team cannot use a renamed author as its own reviewer after a saved checkpoint', async (t) => {
  const c = office(t)
  c.updateProject({
    members: ['astra', 'sol', 'terra'],
    boss: 'astra',
    mode: 'demo',
    rules: { parts: 1, reviewers: 1, rounds: 1, maxCalls: 2 },
  })
  const job = await finish(c, c.newRun({ request: 'Checkpoint', rehearseLimit: false }))
  assert.equal(job.status, 'limit')
  const author = job.parts[0].output
  const original = job.team.find((a) => a.id === author.agent)
  const copy = job.team.find((a) => a.id !== author.agent && a.pool === original.pool)
  assert.ok(copy)
  c.settings({
    overrides: { [author.agent]: { model: 'changed-model' }, [copy.id]: { model: original.model } },
  })
  c.command({ op: 'resume', id: job.id, extra: 10, updateTeam: true })
  const done = await finish(c, job.id)
  assert.equal(done.status, 'review')
  const critic = done.exchange.find((item) => item.stage === 'review')
  assert.notEqual(critic.agent, author.agent)
  assert.notEqual(critic.sourceModel, author.sourceModel)
})
