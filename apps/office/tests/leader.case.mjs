// docs/karar-PAO-36A.md. Fake workers only: no real model is called.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { office, fixture, finish, temp } from './helpers.mjs'
import { OfficeError } from '../lib/capacity.mjs'
import { createJob, Workflow } from '../lib/workflow.mjs'
import { leaderDue, leaderSeats, applyLeader, auditAfterHandover } from '../lib/leader.mjs'
import { tierOf } from '../lib/tiers.mjs'
import { reachLevel } from '../lib/reach.mjs'
import { localScope } from '../lib/smart.mjs'
import { forecast } from '../lib/forecast.mjs'
import { rules, normalizeRules, isPaid } from '../lib/catalog.mjs'

const ASK = 'Sayaç bileşeni ekle'
const say = (x) => ({ usage: { in: 500, out: 100 }, text: JSON.stringify(x) })
function setup(t, { lead, set = {}, project = {} } = {}) {
  const log = []
  const c = office(t, {
    turn: async (req) => {
      const { stage } = req.call
      log.push({ stage, id: req.agent.id, tier: tierOf(req.agent), prompt: req.prompt, reach: req.reach, req })
      if (stage === 'lead') return lead(req)
      if (stage === 'quality') return say({ verdict: 'pass', answer: 'ok', checks: ['c'] })
      return fixture(req)
    },
  })
  c.add(temp(t))
  c.updateProject({ mode: 'live', smart: true, ...project, rules: { apiRouting: 'off', leader: true, autoHandoff: true, ...set } })
  return { c, log, run: (request = ASK) => finish(c, c.newRun({ request })) }
}
const pick = (req, ...tiers) => req.call.seats.find((s) => tiers.includes(s.strength) && s.id !== req.call.force).id
const reply = (x) => (req) => say({ load: 'normal', author: '', reviewer: '', brief: 'Kısa tut', why: 'neden', ...x(req) })

test('off by default, and a normal decision picks the author and keeps the audit', async (t) => {
  assert.equal(rules.leader, false)
  assert.equal(normalizeRules({ leader: 'x' }).leader, false)
  const off = setup(t, { set: { leader: false } })
  assert.equal((await off.run()).lead, undefined)
  assert.ok(!off.log.some((x) => x.stage === 'lead'))
  let author
  const s = setup(t, { lead: reply((q) => ({ author: (author = pick(q, 'support')) })) })
  const j = await s.run()
  assert.equal(j.status, 'review', JSON.stringify(j.problem))
  assert.deepEqual(s.log.map((x) => x.stage), ['lead', 'final', 'quality'])
  assert.equal(reachLevel('claude', 'full', { root: 'x', stage: 'lead' }).used, 'answer')
  assert.equal(s.log[1].id, author)
  assert.match(s.log[1].prompt, /Kısa tut/)
  assert.notEqual(s.log[2].id, author)
  assert.equal(j.lead.status, 'done')
  assert.ok(j.used <= j.rules.maxCalls)
  assert.ok(!s.log[0].prompt.includes('sourceNames'))
})

test('light never goes to a strong author and keeps the audit', async (t) => {
  const s = setup(t, { lead: reply((q) => ({ load: 'light', author: q.call.force })) })
  const j = await s.run()
  assert.equal(j.lead.author, '')
  assert.equal(j.smart.work, 'leader')
  assert.ok(['support', 'light'].includes(s.log[1].tier), s.log[1].tier)
  assert.equal(s.log[2].stage, 'quality')
})

test('risky goes to a strong author with an audit, whatever seat was named', async (t) => {
  const s = setup(t, { lead: reply((q) => ({ load: 'risky', author: pick(q, 'light', 'support') })) })
  const j = await s.run()
  assert.equal(j.smart.risk, true)
  assert.equal(s.log[1].tier, 'strong')
  assert.ok(s.log.some((x) => x.stage === 'quality'))
})

test('a failed, broken or unknown answer leaves the usual rules in charge', async (t) => {
  for (const lead of [
    () => { throw new OfficeError('timeout', 'x') },
    () => ({ usage: { in: 1, out: 1 }, text: 'hello' }),
    () => say({ load: 'easy' }),
  ]) {
    const s = setup(t, { lead })
    const j = await s.run()
    assert.equal(j.status, 'review', JSON.stringify(j.problem))
    assert.equal(j.lead.status, 'failed')
    assert.equal(s.log.filter((x) => x.stage === 'lead').length, 1)
    assert.equal(s.log[1].id, j.boss)
    assert.ok(j.used <= j.rules.maxCalls)
  }
  const s = setup(t, { lead: reply(() => ({ author: 'nobody', reviewer: 'nobody' })) })
  const j = await s.run()
  assert.equal(j.lead.author, j.boss)
  assert.equal(j.lead.reviewer, '')
})

test('a quota error at the leader never stops the job', async (t) => {
  const s = setup(t, { lead: () => { throw new OfficeError('quota', 'x') } })
  const j = await s.run()
  assert.equal(j.lead.status, 'failed')
  assert.equal(j.status, 'review', JSON.stringify(j.problem))
})

test('cancelling during the decision stops the job', async (t) => {
  let c
  const s = setup(t, {
    lead: (req) => new Promise((_, no) => {
      req.signal.addEventListener('abort', () => no(req.signal.reason || new Error('aborted')))
      setImmediate(() => c.command({ op: 'cancel', id: c.tasks.keys().next().value }))
    }),
  })
  c = s.c
  const j = await s.run()
  assert.notEqual(j.status, 'review')
  assert.ok(!s.log.some((x) => x.stage === 'final'))
})

test('rule 3: when the leader is not asked', (t) => {
  const s = setup(t, {})
  const p = { ...s.c.project(), team: s.c.roster(s.c.project()) }
  const make = (request = ASK, set = {}, more = {}) =>
    createJob({ project: p, mode: 'live', boss: p.boss, team: p.team, request, rules: { ...p.rules, ...set }, ...more })
  assert.equal(make().lead?.status, 'due')
  assert.equal(make().lead.cap, p.rules.maxCalls)
  for (const [name, j] of Object.entries({
    light: make('README dosyasını güncelle'),
    risk: make('Ödeme sistemini değiştir'),
    handoff: make(ASK, { autoHandoff: false }),
    benchmarks: make(ASK, { benchmarks: false }),
    plan: make(ASK, { reviewPlan: true }),
    cap: make(ASK, { maxCalls: 4 }),
    demo: make(ASK, {}, { mode: 'demo' }),
    revision: make(ASK, {}, { revision: true }),
    forecast: make(ASK, {}, { askLeader: false }),
    classic: make(ASK, {}, { project: { ...p, smart: false } }),
  }))
    assert.equal(j.lead, undefined, name)
  assert.equal(leaderDue({ ...make(), boss: 'haiku' }, 10), false)
})

test('seats: ready, unpaid, and full access when the manager has it', () => {
  const row = (id, model, q = {}, pool = 'claude') => ({ agent: { id, model, pool, enabled: true }, q: { ready: true, known: true, rest: 41.6, ...q } })
  const list = [row('a', 'claude-opus-5-6'), row('b', 'glm-5.3', {}, 'vibeGlm'), row('c', 'claude-haiku-5-5', { ready: false }), row('d', 'claude-sonnet-5-5', { known: false })]
  assert.deepEqual(leaderSeats(list, 'a', () => false).map((x) => [x.id, x.quotaLeft]), [['a', 42], ['b', 42], ['d', null]])
  assert.deepEqual(leaderSeats(list, 'a', (a) => a.id !== 'b').map((x) => x.id), ['a', 'd'])
  assert.deepEqual(leaderSeats([...list, row('p', 'claude-opus-5-6', {}, 'anthropicApi')], 'a', () => false).map((x) => x.id), ['a', 'b', 'd'])
  assert.equal(isPaid('anthropicApi'), true)
  assert.deepEqual(leaderSeats(list, 'c', () => false), [])
  assert.deepEqual(leaderSeats(list, 'a', (a) => a.id === 'a'), [])
})

test('the preview says a leader comes first and sends nothing', async (t) => {
  const s = setup(t, {})
  const p = s.c.project()
  const f = await forecast(p, s.c.roster(p), s.c.context(s.c.current), { scope: localScope(ASK) })
  assert.equal(f.asksLeader, true)
  assert.equal(f.status, 'ready')
  assert.equal(s.log.length, 0)
})

const seatList = [
  { id: 'opus', strength: 'strong', quotaLeft: 50 },
  { id: 'neon', strength: 'strong', quotaLeft: 50 },
  { id: 'carbon', strength: 'mid', quotaLeft: 50 },
  { id: 'glm', strength: 'support', quotaLeft: 50 },
]
const blank = (kind, cap = 5) => ({
  boss: 'opus',
  lead: { status: 'running', cap, seats: seatList },
  smart: { kind, expected: kind === 'solo' ? 2 : 3, ceiling: 4, reasons: [], risk: false },
  rules: { pair: true, quality: kind === 'pair', maxCalls: 3 },
  answers: {},
})
test('rules 6-8: a solo job gains an audit, none is removed, and the owner ceiling holds', () => {
  for (const cap of [5, 4, 3])
    for (const [load, author, audit] of [
      ['light', 'glm', false], ['light', '', false], ['normal', 'opus', false], ['normal', '', false],
      ['normal', 'glm', true], ['risky', 'neon', true], ['risky', 'glm', true],
    ]) {
      const j = blank('solo', cap)
      applyLeader(j, { load, author, reviewer: '', brief: '', why: '' }, seatList)
      assert.equal(j.rules.quality, audit, load + author)
      assert.ok(j.rules.maxCalls <= cap && j.smart.ceiling <= Math.max(cap, 4))
      const p = blank('pair', cap)
      applyLeader(p, { load, author, reviewer: 'opus', brief: '', why: '' }, seatList)
      assert.equal(p.rules.quality, true)
      if (load !== 'risky') assert.equal(p.lead.reviewer, '')
    }
})
test('rule 12: after a restart the saved decision is used, a lost one is not asked again', async () => {
  for (const saved of [true, false]) {
    const j = blank('pair')
    if (saved) j.answers.lead = { agent: 'opus', load: 'light', author: 'glm', reviewer: '', brief: '', why: '' }
    const wf = { save() {}, mark() {}, call() { throw new Error('asked again') } }
    await Workflow.prototype.askLeader.call(wf, Object.assign(j, { team: [] }), new AbortController().signal)
    assert.equal(j.lead.status, saved ? 'done' : 'interrupted')
    assert.equal(j.lead.author, saved ? 'glm' : undefined)
    assert.equal(j.smart.expected, saved ? 3 : 2)
  }
})

test('a setup or model error at the leader does not switch the manager off', async (t) => {
  for (const code of ['setup', 'model']) {
    const s = setup(t, { lead: () => { throw new OfficeError(code, 'x') } })
    const j = await s.run()
    assert.equal(j.status, 'review', JSON.stringify(j.problem))
    assert.deepEqual([j.poolsOff, j.unavailable], [{}, {}])
    assert.equal(s.log[1].id, j.boss)
  }
})
test('risky work handed over after a failure goes to another strong seat', async (t) => {
  let failed = 0
  const s = setup(t, { lead: reply((q) => ({ load: 'risky', author: pick(q, 'strong') })) })
  const old = s.c.options.turn
  s.c.options.turn = async (req) => {
    if (req.call.stage === 'final' && !failed++) {
      s.log.push({ stage: 'final', id: req.agent.id, tier: tierOf(req.agent) })
      throw new OfficeError('timeout', 'x')
    }
    return old(req)
  }
  await s.run()
  const finals = s.log.filter((x) => x.stage === 'final')
  assert.equal(finals.length, 2)
  assert.notEqual(finals[0].id, finals[1].id)
  assert.equal(finals[1].tier, 'strong')
})
test('a late audit keeps the calls the owner granted', () => {
  const j = { ...blank('solo'), team: [{ id: 'glm', model: 'glm-5.3' }], final: { agent: 'glm' } }
  Object.assign(j.lead, { status: 'done', load: 'normal' })
  j.rules.maxCalls = j.smart.ceiling = 7
  auditAfterHandover(j)
  assert.deepEqual([j.rules.maxCalls, j.smart.ceiling], [7, 7])
})
test('a replaced strong author: normal work gains an audit', () => {
  const team = [{ id: 'opus', model: 'claude-opus-5-6' }, { id: 'glm', model: 'glm-5.3' }]
  for (const [agent, load, audit] of [['glm', 'normal', true], ['opus', 'normal', false], ['glm', 'light', false]]) {
    const j = { ...blank('solo'), team, final: { agent } }
    Object.assign(j.lead, { status: 'done', load })
    auditAfterHandover(j)
    auditAfterHandover(j)
    assert.equal(j.rules.quality, audit)
    assert.equal(j.rules.maxCalls, audit ? 4 : 3)
  }
})
