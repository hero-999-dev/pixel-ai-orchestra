// docs/karar-PAO-47A.md: a small job is audited by GLM or Mistral first. Fake
// workers only: no real model and no real CLI is called.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { agent, office, fixture, finish, temp, opts } from './helpers.mjs'
import { rules } from '../lib/catalog.mjs'
import { OfficeError, rank, reserve } from '../lib/capacity.mjs'
import { Workflow, smallAudit, SMALL_AUDIT } from '../lib/workflow.mjs'
import { auditSize } from '../lib/quality.mjs'
import { auditsSmall, tierReasons } from '../lib/tiers.mjs'
import { setLanguage } from '../lib/i18n.mjs'
import { localScope } from '../lib/smart.mjs'
import english from '../lib/en.mjs'

const REASON = 'Küçük iş · denetim destek modelde'
const TEAM = ['opus', 'carbon', 'vibeGlm', 'mistral']
const SMALL = ['vibeGlm', 'mistral']
const file = (content, extra = {}) => ({
  id: extra.name || 'f', name: 'app.py', from: 'opus', content, diff: '', ...extra,
})
// A finished delivery by Opus, waiting for its audit.
function job(extra = {}) {
  const author = extra.author || 'opus'
  const team = (extra.team || TEAM).map(agent)
  const { model, pool } = team.find((a) => a.id === author)
  return {
    id: 'small', projectId: 'p', projectName: 'p', mode: 'live', request: 'check', boss: 'opus', language: 'tr',
    attachments: [], context: [], parts: [], answers: {}, inflight: {}, handoffs: {}, unavailable: {}, poolsOff: {},
    events: [], used: 1,
    smart: { kind: 'pair', risk: false, reasons: [] },
    files: [file('x'.repeat(100))],
    final: { agent: author, answer: 'done', sourceModel: pool + '|' + model },
    ...extra,
    rules: { ...rules, strict: false, ...extra.rules },
    team,
  }
}
function audit(j, { ctx = opts(), manual, tried = [], key = 'quality' } = {}) {
  // Reserving books a call: every question gets its own ledger.
  ctx = { ...ctx, book: structuredClone(ctx.book) }
  const wf = new Workflow({ context: () => ctx, save: () => {} })
  const source = wf.auditSource(j, manual)
  const full = wf.ctx(j)
  const { call } = wf.choose(full, j, key, source, tried)
  const list = rank(full, j, call)
  return { source, call, list, pick: list.find((x) => x.q.ready)?.agent.id, ...reserve(full, structuredClone(j), call) }
}
const usual = (j, o) => audit({ ...j, cut: { key: 'x' } }, o)

test('rule 1: 8,000 characters are small, 8,001 are not', () => {
  assert.equal(SMALL_AUDIT, 8000)
  const at = (n) => job({ files: [file('x'.repeat(n - 4))] })
  assert.equal(auditSize(at(8000)), 8000)
  assert.ok(SMALL.includes(audit(at(8000)).pick))
  assert.equal(audit(at(8001)).source.small, false)
  assert.equal(audit(at(8001)).pick, 'carbon')
})

test('rule 1: the material is what the auditor is given, each text once', () => {
  assert.equal(auditSize(job({ files: [] })), 4)
  assert.equal(auditSize(job({ files: [file('done'), file('done', { name: 'b.py' })] })), 4)
  // Only the current version of a path is offered.
  assert.equal(auditSize(job({ files: [file('x'.repeat(9000)), file('yy', { id: 'g' })] })), 6)
  const fixed = { fix: { status: 'done' }, answers: { fix: { answer: 'note' } }, files: [] }
  assert.equal(auditSize(job(fixed)), 8)
  assert.equal(auditSize(job({ ...fixed, answers: { fix: { answer: 'done' } } })), 4)
})

test('rule 1: every other condition, one at a time', () => {
  assert.equal(audit(job()).source.small, true)
  assert.equal(audit(job({ smart: { kind: 'solo', risk: false, reasons: [] } })).source.small, true)
  for (const [name, extra] of Object.entries({
    demo: { mode: 'demo' },
    'not smart': { smart: undefined },
    'benchmarks off': { rules: { benchmarks: false } },
    risk: { smart: { kind: 'pair', risk: true, reasons: [] } },
    'risky load': { lead: { status: 'done', load: 'risky' } },
    squad: { smart: { kind: 'squad', risk: false, reasons: [] } },
    crew: { smart: { kind: 'crew', risk: false, reasons: [] } },
    image: { attachments: [{ name: 'a.png' }] },
    cut: { cut: { key: 'final', agent: 'opus' } },
    'lost names': { cut: { key: 'final', agent: 'opus', lost: { names: ['a.py'] } } },
    unrecorded: { unrecorded: true },
    interrupted: { files: [file('x', { interrupted: true })] },
    incomplete: { files: [file('x', { incomplete: true })] },
    'incomplete beside a complete one': { files: [file('x', { incomplete: true }), file('y', { id: 'g' })] },
    'unknown content': { files: [file(undefined)] },
    'deleted file': { files: [file('', { deleted: true, applied: 1 })] },
    'rejected file': { rejected: true },
    'built from an excerpt': { files: [file('x', { partialContext: true })] },
    'full access twice in one step': { reaches: [1, 2].map(() => ({ key: 'final', used: 'full' })) },
    'no support auditor': { team: ['opus', 'carbon'] },
    'no answer text': { final: { agent: 'opus', sourceModel: 'claude|claude-opus-5-6' } },
    'sources that push the file out': {
      context: [1, 2].map((n) => ({ name: n + '.txt', text: String(n).repeat(27000) })),
      files: [file('x'.repeat(7000))],
    },
  }))
    assert.equal(smallAudit(job(extra), { stage: 'quality' }), false, name)
})

test('rule 1: a version on disk that moved on is not small, a matching one is', () => {
  const source = (ok) => ({ stage: 'quality', appliedMatches: { f: ok } })
  assert.equal(smallAudit(job(), source(true)), true)
  assert.equal(smallAudit(job(), source(false)), false)
  assert.equal(smallAudit(job({ reaches: [{ key: 'final', used: 'full' }, { key: 'fix', used: 'full' }] }), source(true)), true)
})

test('rule 1: the fit is measured with the auditors, not with the first of the team', () => {
  const at = (n, role) => {
    const j = job({ context: [1, 2].map((k) => ({ name: k + '.txt', text: String(k).repeat(n) })), files: [file('x'.repeat(7000))] })
    for (const a of j.team) if (auditsSmall(a)) a.role = role
    return smallAudit(j, { stage: 'quality', to: 'opus', role: 'review' })
  }
  const role = 'r'.repeat(3000)
  const sizes = Array.from({ length: 28 }, (_, i) => i * 1000)
  assert.ok(sizes.some((n) => at(n, 'r') && !at(n, role)))
})

test('rule 2: only the three families, and today\'s score decides between them', () => {
  for (const model of ['glm-5-3', 'mistral-large-4', 'mistral-large-4-0-3']) assert.equal(auditsSmall({ model }), true)
  for (const model of ['claude-sonnet-5-5', 'glm-5', '', undefined]) assert.equal(auditsSmall({ model }), false)
  const now = Date.now(), ctx = opts(now)
  const small = audit(job(), { ctx }).list, today = usual(job(), { ctx }).list
  const ids = (list) => list.map((x) => x.agent.id)
  assert.deepEqual(ids(small).slice(0, 2).sort(), [...SMALL].sort())
  assert.deepEqual(ids(small).slice(0, 2), ids(today).filter((id) => SMALL.includes(id)))
  // An order, not points: no score moved.
  const scores = (list) => Object.fromEntries(list.map((x) => [x.agent.id, x.score]))
  assert.deepEqual(scores(small), scores(today))
})

test('rule 3: the order beats the leader\'s suggestion', () => {
  const lead = { status: 'done', load: 'normal', reviewer: 'carbon' }
  const got = audit(job({ lead }))
  assert.equal(got.call.prefer, 'carbon')
  assert.ok(SMALL.includes(got.pick))
})

test('rule 3: an author never audits itself, and a contributor comes after others', () => {
  const own = audit(job({ author: 'vibeGlm' }))
  assert.equal(own.pick, 'mistral')
  assert.ok(own.call.exclude.includes('vibeGlm'))
  const helped = job({ files: [file('x', { from: 'mistral' })], team: ['opus', 'carbon', 'mistral'] })
  assert.equal(audit(helped).source.small, true)
  assert.equal(audit(helped).pick, 'carbon')
})

test('rule 3: neither ready means today\'s choice and today\'s reason', () => {
  const ctx = opts()
  ctx.connections.mistral.ready = false
  const got = audit(job(), { ctx })
  assert.equal(got.pick, 'carbon')
  assert.equal(got.why, usual(job(), { ctx }).why)
  assert.ok(!got.why.includes(REASON))
})

test('rule 3: a paid API gains nothing, and subscriptions still come first', () => {
  const ctx = opts()
  ctx.policies = { glmApi: { useApi: true, budget: 100, inputRate: 0.01, outputRate: 0.01 } }
  for (const apiRouting of ['fallback', 'balanced']) {
    const j = job({ team: ['opus', 'carbon', 'apiGLM'], rules: { apiRouting } })
    j.team.at(-1).model = 'glm-5-3'
    const got = audit(j, { ctx })
    assert.equal(got.list.find((x) => x.agent.id === 'apiGLM').q.ready, true, apiRouting)
    assert.deepEqual(got.list.map((x) => x.agent.id), usual(j, { ctx }).list.map((x) => x.agent.id), apiRouting)
    assert.ok(!got.why.includes(REASON))
  }
})

test('rules 3 and 8: an auditor the owner picked stays', () => {
  const got = audit(job(), { manual: { id: 'carbon' } })
  assert.equal(got.source.small, false)
  assert.equal(got.agent.id, 'carbon')
  assert.ok(!got.why.includes(REASON))
  assert.equal(audit(job({ revisionPair: { checker: 'carbon' } })).agent.id, 'carbon')
})

test('rule 4: a second try does not use the order, also after a restart', () => {
  const second = audit(job(), { tried: ['vibeGlm'] })
  assert.equal(second.call.small, false)
  assert.equal(second.pick, 'carbon')
  assert.equal(audit(job({ handoffs: { quality: { from: 'vibeGlm', reason: 'x', finished: [] } } })).pick, 'carbon')
})

test('rule 5: risky work keeps the risk row', () => {
  const j = job({ team: ['opus', 'neon', 'vibeGlm', 'mistral'], smart: { kind: 'pair', risk: true, reasons: [] } })
  const got = audit(j)
  assert.equal(got.pick, 'neon')
  assert.ok(got.why.endsWith(' · ' + tierReasons.risk))
})

test('rule 6: the reason appears only when the order changed the choice, in both languages', () => {
  const got = audit(job())
  assert.ok(got.why.endsWith(' · ' + REASON))
  assert.ok(!got.why.includes(tierReasons.audit))
  const alone = job({ team: ['opus', 'mistral'] })
  assert.equal(audit(alone).source.small, true)
  assert.ok(!audit(alone).why.includes(REASON), 'it was first anyway')
  assert.equal(tierReasons.small, REASON)
  assert.ok(english[REASON])
  try {
    setLanguage('en')
    assert.ok(audit(job()).why.endsWith(' · ' + english[REASON]))
  } finally {
    setLanguage('tr')
  }
})

test('rule 8: other stages ignore the order', () => {
  for (const stage of ['review', 'vote', 'final', 'branch', 'fix']) {
    const now = Date.now()
    const ids = (small) => rank(opts(now), job(), { stage, small }).map((x) => x.agent.id)
    assert.deepEqual(ids(true), ids(false), stage)
  }
})

// ---------- whole jobs ----------
const LOW = 'Yeni özellik ekle: sayaç'
function setup(t, { extraFile, size = 100, verdicts = ['pass'], fail, smart = true, mode = 'live' } = {}) {
  const dir = temp(t), log = []
  fs.writeFileSync(path.join(dir, 'app.py'), 'print(0)\n')
  let audits = 0
  const c = office(t, {
    turn: async (req) => {
      const { stage } = req.call
      log.push({ stage, id: req.agent.id })
      const usage = { in: 500, out: 200 }
      if (stage === 'quality') {
        const n = audits++
        if (n === 0 && fail) throw new OfficeError(fail, 'down')
        const verdict = verdicts[Math.min(n, verdicts.length - 1)]
        return { usage, text: JSON.stringify({ verdict, answer: 'finding', checks: ['c'] }) }
      }
      if (stage === 'final' || stage === 'fix') {
        const files = [{ path: 'app.py', content: '# ' + stage + 'x'.repeat(size) }, ...(extraFile ? [extraFile] : [])]
        return { usage, text: JSON.stringify({ summary: 's', answer: stage, files }) }
      }
      return fixture(req)
    },
  })
  c.add(dir)
  c.updateProject({ mode, smart, members: TEAM, boss: 'opus', rules: { apiRouting: 'off', ...(smart ? {} : { pair: true }) } })
  const run = async (request = LOW) => {
    const j = await finish(c, c.newRun({ request }))
    assert.equal(j.status, 'review', j.problem)
    return j
  }
  return { c, log, run, audits: () => log.filter((x) => x.stage === 'quality').map((x) => x.id) }
}
const auditRoutes = (j) => j.events.filter((e) => e.type === 'route' && e.stage === 'quality')

test('a whole small job goes to a support auditor, a large one does not', async (t) => {
  const small = setup(t)
  const j = await small.run()
  assert.ok(SMALL.includes(small.audits()[0]))
  assert.ok(auditRoutes(j)[0].why.endsWith(REASON))
  const large = setup(t, { size: 9000 })
  assert.ok(!auditRoutes(await large.run())[0].why.includes(REASON))
  assert.equal(large.audits()[0], 'carbon')
})

test('rule 1: a whole job that lost a rejected file keeps today\'s auditor', async (t) => {
  const s = setup(t, { extraFile: { path: 'Dockerfile', content: 'y'.repeat(20000) } })
  const j = await s.run()
  assert.equal(j.rejected, true)
  assert.equal(s.audits()[0], 'carbon')
})

test('rule 4: a failed first auditor is followed by today\'s choice', async (t) => {
  for (const fail of ['timeout', 'quota', 'provider']) {
    const s = setup(t, { fail })
    const j = await s.run()
    const [first, second] = s.audits()
    assert.ok(SMALL.includes(first), fail)
    assert.equal(second, 'carbon', fail)
    assert.ok(!auditRoutes(j)[1].why.includes(REASON), fail)
    assert.equal(j.quality.verdict, 'pass', fail)
  }
})

test('rule 2: the recheck after a fix uses the order too', async (t) => {
  const s = setup(t, { verdicts: ['revise', 'pass'] })
  const j = await s.run('Bağımsız kontrol ile yeni özellik ekle: sayaç')
  assert.equal(j.smart.risk, false)
  assert.equal(j.fix.recheck, 'done')
  assert.equal(s.audits().length, 2)
  assert.ok(s.audits().every((id) => SMALL.includes(id)), s.audits().join())
})

test('rule 7: the forecast is unchanged and never names the new order', async (t) => {
  const { c } = setup(t)
  const plan = await c.dispatch('forecast', { scope: localScope(LOW) })
  const step = plan.steps.find((x) => x.stage === 'quality')
  assert.equal(step.id, 'carbon')
  assert.ok(plan.steps.every((x) => !x.why.includes(REASON)))
})

test('rule 8: a project that is not smart, or a demo, keeps its auditor', async (t) => {
  for (const options of [{ smart: false }, { mode: 'demo' }]) {
    const j = await setup(t, options).run()
    assert.ok(auditRoutes(j).length)
    assert.ok(auditRoutes(j).every((e) => !e.why.includes(REASON)))
  }
})
