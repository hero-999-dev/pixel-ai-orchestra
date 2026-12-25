import { test } from 'node:test'
import assert from 'node:assert/strict'
import { office, fixture, finish, temp, snap, windowOf } from './helpers.mjs'
import { decide, localScope, safeScope } from '../lib/smart.mjs'
import { rules, estimateCalls, cast } from '../lib/catalog.mjs'
import { workflowOf } from '../lib/efficiency.mjs'
import { buildPrompt } from '../lib/protocol.mjs'
import { rank } from '../lib/capacity.mjs'
import { opts, agent } from './helpers.mjs'
const tasks = {
  solo: 'Bunu iki cümleyle özetle.',
  pair: 'Ödeme hatasını düzelt',
  // PAO-30A kural 1: ekip artık açık istek ister; beklentiler aynı.
  squad: 'İki kola böl: iki ayrı modül geliştir ve test et',
  crew: 'Tam ekip ile çalış, plan, tartışma ve oylama yap.',
}
for (const [kind, request] of Object.entries(tasks))
  test('Auto routes ' + kind + ' through preview and the actual queue', async (t) => {
    const calls = []
    const c = office(t, {
      turn: async (req) => {
        calls.push(req.call.stage)
        return fixture(req)
      },
    })
    c.updateProject({ smart: true, mode: 'live', rules: { apiRouting: 'off' } })
    const initial = structuredClone(c.project())
    const scope = localScope(request)
    const f = await c.dispatch('forecast', { scope, code: scope.code })
    assert.equal(f.smart?.kind, kind)
    assert.equal(f.status, 'ready', f.reason)
    assert.equal(f.used, f.smart.expected)
    assert.equal(calls.length, 0)
    const job = await finish(c, c.newRun({ request }))
    assert.equal(job.status, kind === 'solo' ? 'done' : 'review', job.problem)
    assert.equal(job.smart.kind, kind)
    assert.deepEqual(
      calls,
      f.steps.map((x) => x.stage),
    )
    assert.equal(job.used, job.smart.expected)
    assert.equal(job.used, { solo: 1, pair: 2, squad: 5, crew: 12 }[kind])
    assert.ok(job.used <= job.rules.maxCalls)
    assert.equal(job.rules.apiRouting, 'off')
    assert.equal(Boolean(job.tally), kind === 'crew')
    assert.equal(!!job.quality, kind !== 'solo')
    if (job.quality) assert.notEqual(job.quality.agent, job.final.agent)
    assert.equal(
      c.book.calls.every((t) => workflowOf(t) === kind),
      true,
    )
    assert.deepEqual(c.project().rules, initial.rules)
    assert.equal(c.state().job.smart.kind, kind)
  })
test('Auto preserves project proposals even for a one-call edit', async (t) => {
  const c = office(t)
  c.add(temp(t), 'Example')
  // PAO-49A rules 5 and 8: with the setting on, this job gains an audit.
  c.updateProject({ smart: true, mode: 'live', rules: { smallWriter: false } })
  const req = 'style.css içinde sadece buton rengini mavi yap.'
  const job = await finish(c, c.newRun({ request: req }))
  assert.equal(job.smart.kind, 'solo')
  assert.equal(job.direct, false)
  assert.equal(job.used, 1)
  assert.equal(job.files.length, 1)
  assert.equal(job.status, 'review')
  assert.ok(!job.quality)
  assert.ok(!buildPrompt(job, { stage: 'final' }, job.team[0]).includes('A different model will check'))
  const f = await c.dispatch('forecast', { scope: localScope(req), code: true })
  assert.equal(f.steps[0].stage, 'final')
})
test('Auto protects ceilings, independent review and plan approval even under scarcity', async (t) => {
  for (const [kind, text] of Object.entries(tasks)) {
    for (const maxCalls of [2, 3, 4, 5, 8, 11, 14, 24, 90])
      for (const available of [0, 1, 2, 3, 6, 12]) {
        const d = decide({ smart: true }, { ...rules, maxCalls }, cast, localScope(text), available)
        assert.ok(d.smart.expected <= maxCalls)
        assert.ok(d.smart.ceiling <= maxCalls)
        if (kind !== 'solo') assert.ok(d.rules.quality && !d.direct)
        assert.equal(d.smart.kind === 'solo', kind === 'solo')
        if (d.smart.kind === 'crew') assert.equal(d.smart.expected, estimateCalls(d.rules))
      }
  }
  const c = office(t)
  c.updateProject({ smart: true, mode: 'live', rules: { reviewPlan: true, maxCalls: 3 } })
  assert.throws(() => c.newRun({ request: tasks.pair }), /Plan|approval/)
  assert.equal(c.book.calls.length, 0)
  c.updateProject({ rules: { maxCalls: 7 } })
  const job = await finish(c, c.newRun({ request: tasks.pair }))
  assert.equal(job.status, 'planReview')
  assert.equal(job.used, 1)
  assert.equal(job.smart.kind, 'squad')
  c.command({ op: 'resume', id: job.id })
  const done = await finish(c, job.id)
  assert.equal(done.status, 'review')
  assert.equal(done.used, 5)
})
test('Manual modes and direct CLI ignore smart hints, preview has no text', async (t) => {
  const c = office(t)
  c.updateProject({ smart: true, mode: 'live' })
  const f = await c.dispatch('forecast', {
    scope: { kind: 'pair', reasons: ['feature', 'PRIVATE'], request: 'PRIVATE' },
    request: 'PRIVATE',
  })
  assert.doesNotMatch(JSON.stringify(f), /PRIVATE/)
  assert.deepEqual(safeScope({ risk: true, kind: 'private', reasons: ['bad', 'toString'] }).reasons, [])
  const who = c.roster(c.project())[0]
  const single = await finish(
    c,
    await c.dispatch('cliSend', {
      projectId: c.project().id,
      mode: 'live',
      seat: who.id,
      model: who.model,
      effort: who.effort,
      request: tasks.crew,
    }),
  )
  assert.equal(single.used, 1)
  assert.ok(!single.smart)
  c.updateProject({ direct: true })
  const j = await finish(c, c.newRun({ request: tasks.crew }))
  assert.ok(!j.smart && j.direct && j.used === 1)
  c.updateProject({ direct: false, rules: { pair: true } })
  const pair = await finish(c, c.newRun({ request: tasks.crew }))
  assert.ok(!pair.smart && pair.rules.pair && pair.used === 2)
})
test('Calendar bias never bypasses a used-up quota, a direct choice or a disabled policy', () => {
  const now = 1800000000000
  const person = agent('astra')
  const job = {
    id: 'x',
    mode: 'live',
    boss: 'a',
    rules: { ...rules, strict: true },
    team: [person],
    request: 'code',
  }
  const ctx = {
    ...opts(now),
    snapshot: snap('codex', windowOf(100, { period: 'week', reset: now + 86400000, observed: now })),
  }
  assert.equal(rank(ctx, job, { stage: 'branch' })[0].q.ready, false)
  ctx.snapshot = snap('codex', windowOf(12, { period: 'week', reset: now + 86400000, observed: now }))
  const before = rank(ctx, job, { stage: 'branch', force: 'astra' })[0]
  assert.ok(before.q.pace.points > 0)
  job.rules.pacing = false
  const after = rank(ctx, job, { stage: 'branch', force: 'astra' })[0]
  assert.equal(before.score, after.score)
  assert.equal(after.q.pace, null)
})

import { OfficeError } from '../lib/capacity.mjs'
for (const [kind, failing] of [
  ['solo', 'chat'],
  ['pair', 'final'],
  ['pair', 'quality'],
  ['squad', 'branch'],
  ['crew', 'vote'],
]) {
  test(
    'Auto retains independent checks and reassigns only the failed ' + kind + ' ' + failing + ' call',
    async (t) => {
      let dropped
      const c = office(t, {
        turn: async (req) => {
          if (req.call.stage === failing && !dropped) {
            dropped = req.agent.id
            throw new OfficeError('quota', 'window', Date.now() + 3600000)
          }
          return fixture(req)
        },
      })
      c.updateProject({ mode: 'live', smart: true })
      const j = await finish(c, c.newRun({ request: tasks[kind] }))
      assert.ok(dropped)
      assert.equal(j.status, kind === 'solo' ? 'done' : 'review', j.problem)
      assert.equal(j.used, j.smart.expected + 1)
      assert.equal(
        new Set(j.events.filter((e) => e.type === 'message').map((e) => e.key)).size,
        j.smart.expected,
      )
      assert.ok(j.events.some((e) => e.type === 'handoff' && e.from === dropped && e.actor !== dropped))
      if (kind !== 'solo') {
        assert.ok(j.quality.agent)
        assert.notEqual(j.quality.agent, j.final.agent)
      }
      if (kind === 'crew') {
        assert.deepEqual(
          j.events.filter((e) => e.type === 'message' && e.stage === 'vote').map((e) => e.progress.done),
          [1, 2],
        )
        assert.deepEqual(j.events.find((e) => e.type === 'meeting').progress, { done: 3, total: 3 })
      }
    },
  )
}
test('Auto cannot consume the reserved quality call on more failed drafts', async (t) => {
  let n = 0
  const c = office(t, {
    turn: async (req) => {
      if (req.call.stage === 'final' && ++n <= 2)
        throw new OfficeError('provider', 'broken')
      return fixture(req)
    },
  })
  c.updateProject({ mode: 'live', smart: true })
  const j = await finish(c, c.newRun({ request: tasks.pair }))
  assert.equal(j.status, 'limit')
  assert.equal(j.used, 2)
  assert.equal(c.state().job.extraNeeded, 1)
  assert.throws(() => c.command({ id: j.id, op: 'resume' }), /Ek|extra/i)
  c.command({ id: j.id, op: 'resume', extra: 1 })
  const fixed = await finish(c, j.id)
  assert.equal(fixed.status, 'review', fixed.problem)
  assert.equal(fixed.used, 4)
  assert.ok(fixed.quality.agent)
})
// PAO-59A rule 3: a refused call costs nothing, so the third seat writes and the audit still runs.
test('Auto passes refused drafts on without a question and keeps the quality call', async (t) => {
  let n = 0
  const c = office(t, {
    turn: async (req) => {
      if (req.call.stage === 'final' && ++n <= 2)
        throw new OfficeError('quota', 'window', Date.now() + 3600000)
      return fixture(req)
    },
  })
  c.updateProject({ mode: 'live', smart: true })
  const j = await finish(c, c.newRun({ request: tasks.pair }))
  assert.equal(j.status, 'review', j.problem)
  assert.equal(j.used, 4)
  assert.ok(j.quality.agent)
  assert.notEqual(j.quality.agent, j.final.agent)
})
test('Auto records a revision handback only for a recorded revise verdict', async (t) => {
  const c = office(t, {
    turn: async (req) => {
      const r = await fixture(req)
      if (req.call.stage === 'quality') r.text = JSON.stringify({ ...JSON.parse(r.text), verdict: 'revise' })
      return r
    },
  })
  c.updateProject({ mode: 'live', smart: true })
  const j = await finish(c, c.newRun({ request: tasks.pair }))
  const e = j.events.find((e) => e.type === 'message' && e.stage === 'quality')
  assert.equal(e.feedback, 'revise')
  assert.equal(e.action, 'paper')
  assert.equal(e.to, j.final.agent)
  // PAO-30A kural 6 ve 8: riskli işte bir düzeltme ve ikinci denetim eklenir.
  assert.equal(e.actor, j.auditHistory[0].agent)
  assert.equal(j.used, 4)
  assert.ok(j.files.every((f) => !f.applied))
})
test('Auto is a default only for new interactive projects and can be switched off', async (t) => {
  const c = office(t)
  const old = c.current
  const id = await c.dispatch('new', { name: 'My project' })
  assert.equal(c.project().id, id)
  assert.equal(c.project().smart, true)
  assert.equal(c.project().mode, 'demo')
  c.updateProject({ smart: false })
  assert.equal(c.project().smart, false)
  assert.ok(!c.projects.find((p) => p.id === old).smart)
})
