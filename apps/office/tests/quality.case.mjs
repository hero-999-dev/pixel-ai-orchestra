import { test } from 'node:test'
import assert from 'node:assert/strict'
import { office, finish, fixture, agent, opts, snap, windowOf } from './helpers.mjs'
import { qualityVerdict, independentOfFinal, auditFiles } from '../lib/quality.mjs'
import { modelIdentity, estimateCalls, rules } from '../lib/catalog.mjs'
import { benchmark, taskDomain, fitEvidence } from '../lib/benchmarks.mjs'
import { OfficeError, rank } from '../lib/capacity.mjs'
import { readReply } from '../lib/protocol.mjs'
const grade = (verdict = 'pass') => ({
  text: JSON.stringify({ answer: 'Checked A and B.', verdict, checks: ['A', 'B'] }),
  usage: { in: 43, out: 25 },
})
const result = (job, overrides = {}) => readReply(grade().text, { stage: 'quality', ...overrides }, job)

test('a different provider or effort for the same underlying author is not an independent auditor', () => {
  for (const [a, b] of [
    ['opus', 'googleOpus'],
    ['googleOpus', 'cursorOpus'],
    ['astra', 'cursorAstra'],
    ['fable', 'cursorFable'],
  ]) {
    const job = { team: [agent(a), agent(b)], final: { agent: a, sourceModel: modelIdentity(agent(a)) } }
    assert.equal(independentOfFinal(job, agent(b)), false)
    assert.equal(independentOfFinal(job, agent(a)), false)
    assert.equal(independentOfFinal(job, agent('carbon')), true)
  }
})
test('new defaults budget one quality call, normal direct chat and previous rules are unchanged', () => {
  assert.equal(estimateCalls(rules), 14)
  assert.equal(estimateCalls({ ...rules, quality: false }), 13)
  assert.equal(estimateCalls(rules, true), 1)
})
test('final author cannot approve their own work, request and delivered proposals reach QA, no raw test logs', async (t) => {
  const seen = []
  const c = office(t, {
    turn: async (req) => {
      if (req.call.stage !== 'quality') return fixture(req)
      seen.push(req)
      return grade('revise')
    },
  })
  c.updateProject({ mode: 'live' })
  const j = await finish(c, c.newRun({ request: 'Confirm acceptance examples' }))
  assert.equal(j.status, 'review')
  assert.equal(j.quality.verdict, 'revise')
  assert.equal(seen.length, 1)
  assert.notEqual(j.quality.agent, j.final.agent)
  assert.equal(j.quality.to, j.final.agent)
  assert.equal(j.exchange.length, 4)
  assert.deepEqual(
    j.quality.checkedIds,
    auditFiles(j).map((f) => f.id),
  )
  assert.match(seen[0].prompt, /Confirm acceptance examples/)
  assert.match(seen[0].prompt, /PROPOSAL /)
  assert.match(seen[0].prompt, /"delivery":/)
  assert.match(c.preview({ id: j.id, kind: 'report' }).text, /Checked A and B/)
  assert.throws(() => c.command({ op: 'accept', id: j.id }), /kalite/)
  assert.throws(() => c.command({ op: 'quality', id: j.id, agent: j.final.agent }))
  c.command({ op: 'accept', id: j.id, acknowledge: true })
  assert.equal(c.getJob(j.id).status, 'done')
})
test('audit checks approved versions first and flags incomplete evidence, version changes and stale tests', () => {
  const a = { name: 'A.js', id: '1', applied: true },
    b = { name: 'a.js', id: '2' },
    other = { name: 'B.js', id: '3' }
  const j = { files: [a, b, other] }
  assert.deepEqual(auditFiles(j), [a, other])
  j.quality = result(j)
  assert.equal(qualityVerdict(j), 'pass')
  for (const flags of [{ shortened: true }, { omitted: ['p'] }, { partial: ['p'] }])
    assert.equal(result(j, flags).verdict, 'uncertain')
  for (const test of [{ code: 7 }, { code: 0, stale: true }, { code: 0, empty: true }]) {
    j.test = test
    assert.equal(result(j).verdict, 'uncertain')
    assert.equal(qualityVerdict(j), 'stale')
  }
  j.test = null
  a.applied = false
  assert.equal(qualityVerdict(j), 'stale')
  assert.throws(() => readReply('{"verdict":"pass","answer":"fine","checks":[]}', { stage: 'quality' }, j))
})
test('no surprise call if delivery consumed the limit. One requested check can resume without rerunning steps', async (t) => {
  const trace = []
  const c = office(t, {
    turn: async (req) => {
      trace.push(req.call.stage)
      return req.call.stage === 'quality' ? grade() : fixture(req)
    },
  })
  c.updateProject({ mode: 'live', rules: { maxCalls: 13 } })
  const j = await finish(c, c.newRun({ request: 'Release note' }))
  assert.equal(j.used, 13)
  assert.equal(j.status, 'review')
  assert.equal(j.quality.verdict, 'unavailable')
  assert.ok(j.final)
  assert.equal(trace.includes('quality'), false)
  const before = structuredClone(j.final)
  c.command({ op: 'quality', id: j.id, agent: 'carbon' })
  const checked = await finish(c, j.id)
  assert.equal(trace.length, 14)
  assert.equal(checked.used, 14)
  assert.equal(checked.quality.verdict, 'pass')
  assert.equal(checked.quality.agent, 'carbon')
  assert.equal(checked.qualityPending, undefined)
  assert.deepEqual(checked.final, before)
  assert.equal(c.ledger.attempts(j.id).at(-1).stage, 'quality')
  c.command({ op: 'accept', id: j.id })
})
test('manual audit never silently fails over, automatic audit uses at most two attempts', async (t) => {
  let seen = 0
  const c = office(t, {
    turn: async (req) => {
      if (req.call.stage === 'quality') {
        seen++
        throw new OfficeError('provider', 'offline')
      }
      return fixture(req)
    },
  })
  c.updateProject({ mode: 'live' })
  const j = await finish(c, c.newRun({ request: 'Review our test' }))
  assert.equal(j.status, 'review')
  assert.equal(j.quality.verdict, 'unavailable')
  assert.equal(seen, 2)
  c.command({ op: 'quality', id: j.id, agent: 'hydrogen' })
  assert.equal((await finish(c, j.id)).quality.verdict, 'unavailable')
  assert.equal(seen, 3)
})
test('code benchmarks use the exact effort. Unknown levels and models do not inherit invented numbers', () => {
  assert.equal(benchmark({ ...agent('astra'), effort: 'max' }).cursor, 67.7)
  assert.equal(benchmark({ ...agent('astra'), effort: 'ultra' }).cursor, undefined)
  assert.equal(benchmark(agent('neon')).cursor, 63.7)
  assert.equal(benchmark(agent('googleOpus')).cursor, 54.5)
  assert.equal(benchmark({ ...agent('googleOpus'), model: 'claude-opus-5-5-high-fast' }).cursor, undefined)
  assert.equal(benchmark(agent('mistral')).family, true)
  assert.equal(fitEvidence({ model: 'other' }, 'code').points, 0)
  assert.equal(taskDomain({ request: 'Bir hata düzelt' }, { stage: 'quality' }), 'code')
  assert.equal(taskDomain({ request: 'Write a poem' }, { stage: 'quality' }), 'reasoning')
  assert.equal(
    taskDomain({ request: 'Deniz şiiri okudu. Aynı üslubu uygula.' }, { stage: 'quality' }),
    'reasoning',
  )
  assert.equal(taskDomain({ request: 'HTML çıktısındaki hatayı incele.' }, { stage: 'branch' }), 'code')
  assert.equal(taskDomain({ request: 'Kodu düzelt.' }, { stage: 'branch' }), 'code')
  assert.equal(taskDomain({ request: 'Uygulamadaki sorun.' }, { stage: 'branch' }), 'code')
  assert.equal(taskDomain({ request: 'KODUNU güncelle.' }, { stage: 'branch' }), 'code')
  assert.equal(taskDomain({ request: 'Hikâyeyi geliştir.' }, { stage: 'branch' }), 'overall')
})
test('high benchmarks cannot override fresh exhausted quotas or disabled connections', () => {
  const ctx = opts()
  ctx.snapshot = snap('codex', windowOf(100))
  const job = { request: 'code', team: [agent('astra'), agent('mistral')], rules: ctx.rules, mode: 'live' }
  const list = rank(ctx, job, { stage: 'quality' })
  assert.equal(list.find((x) => x.agent.id === 'astra').q.ready, false)
  assert.equal(list.find((x) => x.q.ready).agent.id, 'mistral')
  job.rules.benchmarks = false
  const off = rank(ctx, job, { stage: 'quality' })
  assert.ok(off.every((x) => !x.evidence))
})
