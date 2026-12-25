// docs/karar-PAO-43A.md. Fake workers only: no real model, no real test process.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { office, fixture, finish, temp } from './helpers.mjs'
import { parseTask } from '../lib/inbox.mjs'
import { reachLevel, reachReasons } from '../lib/reach.mjs'
import { attachLanguage, setLanguage, tx } from '../lib/i18n.mjs'
import english from '../lib/en.mjs'
import { Workflow } from '../lib/workflow.mjs'
import { auditFiles } from '../lib/quality.mjs'
import { keepDraft, transitionChatDraft } from '../lib/drafts.mjs'

const ASK = 'Yeni özellik ekle: sayac.mjs adında bir sayaç modülü yaz. Dosyayı tam ver.'
const GOOD = 'export const sayac = 1\n'
const BAD = "export const sayac = 'it's'\n"
const say = (x) => ({ usage: { in: 500, out: 200 }, text: JSON.stringify(x) })

function setup(t, { boss = 'vibeGlm', bodies = [GOOD], verdicts = ['pass'], direct = false, rules = {}, reach = 'full', dir = temp(t), hold, ...extra } = {}) {
  const log = [],
    tests = []
  let written = 0,
    audits = 0
  const c = office(t, {
    test: async (_, spec) => {
      tests.push(spec)
      return { command: spec.command, at: Date.now(), code: 0, output: 'Ran 3 tests in 0.01s\nOK' }
    },
    turn: async (req) => {
      const { stage } = req.call
      log.push({ stage, id: req.agent.id, pool: req.agent.pool, reach: req.reach ?? 'answer', prompt: req.prompt })
      if (hold) await hold(req, log)
      if (stage === 'quality') return say({ verdict: verdicts[Math.min(audits++, verdicts.length - 1)], answer: 'bulgu', checks: ['c'] })
      if (!['final', 'fix'].includes(stage)) return fixture(req)
      const content = bodies[Math.min(written++, bodies.length - 1)]
      if (req.reach !== 'full') return say({ summary: 's', answer: stage, files: [{ path: 'sayac.mjs', content }] })
      fs.writeFileSync(path.join(dir, 'sayac.mjs'), content)
      return say({ summary: 's', answer: stage, files: [] })
    },
    ...extra,
  })
  c.add(dir)
  c.updateProject({ mode: 'live', smart: !direct, direct, boss, rules: { apiRouting: 'off', autoHandoff: true, ...rules } })
  c.settings({ reachAll: reach })
  return { c, dir, log, tests, run: (answerOnly = true, request = ASK) => finish(c, c.newRun({ request, answerOnly })) }
}
const by = (log, stage) => log.filter((x) => x.stage === stage)

test('rules 2 and 4: nobody writes, mistral has no tools, and nothing is ever raised', () => {
  const at = (pool, seat, stage, ...given) =>
    reachLevel(pool, seat, { root: 'C:/p', stage, delivery: given.length ? given[0] : true })
  for (const stage of ['plan', 'branch', 'review', 'reply', 'vote', 'final', 'fix', 'repair', 'quality'])
    for (const seat of ['full', 'read']) assert.deepEqual(at('mistral', seat, stage), { requested: seat, used: 'answer', why: 'delivery' })
  assert.deepEqual(at('mistral', 'answer', 'final'), { requested: 'answer', used: 'answer', why: '' })
  const rank = ['answer', 'read', 'full']
  for (const pool of ['codex', 'claude', 'google', 'cursor', 'grok', 'openai'])
    for (const seat of rank)
      for (const stage of ['branch', 'final', 'fix', 'repair', 'quality']) {
        const on = at(pool, seat, stage),
          off = at(pool, seat, stage, undefined)
        assert.notEqual(on.used, 'full')
        assert.ok(rank.indexOf(on.used) <= rank.indexOf(off.used))
        if (off.used !== 'full') assert.deepEqual(on, off)
        else assert.deepEqual([on.used, on.why], ['read', 'delivery'])
        assert.deepEqual(at(pool, seat, stage, false), off)
        assert.deepEqual(at(pool, seat, stage, 'evet'), off)
      }
  assert.equal(at('mistral', 'full', 'final', false).used, 'full')
})

test('rules 2 and 7: writing, the syntax fix and the audit fix stay out of the project', async (t) => {
  const { c, dir, log, tests, run } = setup(t, { bodies: [BAD, GOOD, GOOD + '// 2\n'], verdicts: ['revise'], rules: { autoTest: true } })
  fs.writeFileSync(path.join(dir, 'test_app.py'), '# local test')
  const j = await run()
  assert.equal(j.status, 'review', j.problem)
  assert.equal(j.answerDelivery, true)
  // PAO-62A rule 5: the syntax fix no longer uses up the second audit.
  assert.deepEqual(log.map((x) => x.stage), ['final', 'fix', 'quality', 'fix', 'quality'])
  for (const x of log.filter((x) => x.stage !== 'quality')) {
    assert.equal(x.id, 'vibeGlm')
    assert.equal(x.reach, 'answer', x.stage)
    assert.doesNotMatch(x.prompt, /ACCESS /)
  }
  // The free syntax check read the proposal; the auditor's own pool is unchanged.
  assert.equal(j.syntax.status, 'done')
  assert.ok(!j.reaches.some((r) => r.stage === 'quality' && r.why === 'delivery'))
  assert.ok(!fs.existsSync(path.join(dir, 'sayac.mjs')))
  assert.ok(j.files.length && j.files.every((f) => !f.applied))
  assert.equal(tests.length, 0)
  assert.equal(j.checks.status, 'none')
  assert.equal(j.checks.auto, false)
  assert.equal(c.state().general.overrides.vibeGlm.reach, 'full')
})

test('rules 1 and 2: with the choice no pool writes, without it all is as before, whatever the text says', async (t) => {
  // PAO-49A rule 8: off, so that Opus and not GLM writes this small job.
  const other = setup(t, { boss: 'opus', rules: { smallWriter: false } })
  const j = await other.run()
  assert.equal(j.answerDelivery, true)
  assert.equal(by(other.log, 'final')[0].reach, 'read')
  assert.ok(!fs.existsSync(path.join(other.dir, 'sayac.mjs')))
  assert.ok(j.files.some((f) => f.name === 'sayac.mjs' && !f.applied))
  for (const v of [undefined, false, 'true', 1]) {
    const plain = setup(t)
    const p = await plain.run(v === undefined ? null : v)
    assert.equal(p.answerDelivery, undefined)
    assert.equal(by(plain.log, 'final')[0].reach, 'full')
  }
})

test('rule 1: the choice belongs to one job; a correction keeps it, a later job does not', async (t) => {
  const s = setup(t, { rules: { includeContext: true } })
  const j = await s.run()
  assert.equal(s.c.state().job.answerDelivery, true)
  const fixed = await finish(s.c, s.c.requestRevision({ id: j.id, request: 'Adı düzelt.', ids: [j.files.at(-1).id] }))
  assert.equal(fixed.answerDelivery, true)
  assert.equal((await s.run(false)).answerDelivery, undefined)
})

test('rule 1: the inbox takes the choice as true or false only', async (t) => {
  const s = setup(t)
  const parse = (answerOnly, more) => parseTask(JSON.stringify({ project: 'p', request: 'x', answerOnly, ...more }))
  assert.equal(parse(true).task.answerOnly, true)
  assert.ok(!('answerOnly' in parse(false).task))
  for (const v of ['true', 1, null, {}]) assert.match(parse(v).problem ?? parse(v).error ?? JSON.stringify(parse(v)), /answerOnly/)
  const project = s.c.projects.find((x) => x.dir).id
  for (const seat of [undefined, 'vibeGlm']) {
    const { job } = s.c.inboxRun({ project, request: ASK, answerOnly: true, ...(seat ? { seat } : {}) })
    const j = await finish(s.c, job)
    assert.equal(j.answerDelivery, true)
    assert.equal(s.log.at(-1).reach === 'full', false)
  }
  const { job } = s.c.inboxRun({ project, request: ASK })
  assert.equal((await finish(s.c, job)).answerDelivery, undefined)
})

test('rule 3: the record names the asked and the used level, in both languages', async (t) => {
  const s = setup(t)
  const j = await s.run()
  const line = j.events.find((e) => e.reach && e.stage === 'final')
  assert.equal(line.text, 'Erişim · istenen Tam erişim · kullanılan Yalnız yanıt (yanıtta teslim istendi)')
  assert.deepEqual(line.reach, { requested: 'full', used: 'answer' })
  assert.ok(english['yanıtta teslim istendi'])
  assert.equal(tx('yanıtta teslim istendi', 'en'), english['yanıtta teslim istendi'])
  attachLanguage(() => 'en')
  try {
    assert.equal(reachReasons.delivery, 'delivery in the answer was requested')
  } finally {
    attachLanguage(() => undefined)
    setLanguage('tr')
  }
})

test('rule 4: the leader sees the same seats and may still choose GLM', async (t) => {
  const seats = []
  const chosen = async (answerOnly) => {
    const s = setup(t, {
      boss: 'opus',
      rules: { leader: true },
      turn: async (req) => {
        const { stage } = req.call
        if (stage === 'lead') {
          seats.push(req.call.seats.map((x) => x.id))
          return say({ load: 'normal', author: 'vibeGlm', reviewer: '', brief: 'Kısa tut', why: 'neden' })
        }
        if (stage === 'quality') return say({ verdict: 'pass', answer: 'ok', checks: ['c'] })
        return fixture(req)
      },
    })
    return s.run(answerOnly)
  }
  const asked = await chosen(true),
    plain = await chosen(false)
  assert.equal(seats.length, 2)
  assert.ok(seats[0].includes('vibeGlm'))
  assert.deepEqual([...seats[0]].sort(), [...seats[1]].sort())
  assert.equal(asked.final.agent, 'vibeGlm')
  assert.equal(plain.final.agent, 'vibeGlm')
  assert.equal(asked.reaches.find((r) => r.stage === 'final').used, 'answer')
  assert.equal(plain.reaches.find((r) => r.stage === 'final').used, 'full')
})

test('rule 5: a direct chat keeps its level unless the choice is on', async (t) => {
  for (const [on, reach] of [[false, 'full'], [true, 'answer']]) {
    const s = setup(t, { direct: true })
    const j = await s.run(on)
    assert.equal(j.status, 'done', j.problem)
    assert.equal(by(s.log, 'chat')[0].reach, reach)
  }
})

test('rule 6: the decision survives a restart and files that appear meanwhile', async (t) => {
  const folder = temp(t),
    dir = temp(t)
  let s
  s = setup(t, {
    dir,
    folder,
    hold: (req) =>
      new Promise((_, no) => {
        req.signal.addEventListener('abort', () => no(new Error('aborted')))
        setImmediate(() => s.c.command({ op: 'pause', id: [...s.c.tasks.keys()][0] }))
      }),
  })
  const id = s.c.newRun({ request: ASK, answerOnly: true })
  assert.equal((await finish(s.c, id)).status, 'paused')
  await s.c.close()
  fs.writeFileSync(path.join(dir, 'sayac.mjs'), GOOD)
  const seen = []
  const c = office(t, {
    folder,
    turn: async (req) => {
      seen.push([req.call.stage, req.reach ?? 'answer', req.agent.id])
      return fixture(req)
    },
  })
  assert.equal(c.getJob(id).answerDelivery, true)
  c.command({ id, op: 'resume' })
  const j = await finish(c, id)
  assert.equal(j.answerDelivery, true)
  assert.deepEqual(seen[0], ['final', 'answer', 'vibeGlm'])
})

test('rule 7: a fix that goes back to an earlier version is the version that is audited', async (t) => {
  const { log, run } = setup(t, { bodies: [BAD, GOOD, BAD], verdicts: ['revise', 'pass'] })
  const j = await run()
  assert.deepEqual(log.slice(0, 4).map((x) => x.stage), ['final', 'fix', 'quality', 'fix'])
  assert.equal(auditFiles(j)[0].content, BAD)
})
test('rule 7: repeated drafts never use up the room of the delivery', () => {
  const wf = new Workflow({ root: '', context: () => ({}), save() {} })
  const job = { files: [], parts: [{}], answers: {}, handoffs: {}, exchange: [], ballots: [], events: [], context: [], participants: [] }
  const agent = { id: 'opus', pool: 'claude', model: 'claude-opus-5-6' }
  const give = (stage, i, content) =>
    wf.receive(job, { stage, index: i }, stage + i, agent, { answer: 'x', files: [{ path: 'a.mjs', content }] })
  for (let i = 0; i < 60; i++) give('branch', 0, 'export const a = ' + (i % 5) + '\n')
  assert.equal(job.files.length, 5)
  give('final', 0, 'export const a = 2\n')
  assert.equal(auditFiles(job)[0].content, 'export const a = 2\n')
  give('final', 1, 'export const a = 2\n')
  assert.equal(job.files.length, 6)
  // The current version is the applied one, also when a later draft exists.
  job.files[0].applied = 1
  give('fix', 0, job.files[0].content)
  assert.equal(job.files.length, 6)
})
test('rule 1: the choice stays with its unsent draft', () => {
  const drafts = new Map()
  const draft = { text: 'yaz', photos: [], names: [], linked: true, skipNotes: false, answerOnly: true }
  assert.equal(transitionChatDraft(drafts, 'a', 'b', draft, { via: 'inbox' }).answerOnly, true)
  assert.equal(drafts.get('b').answerOnly, true)
  assert.ok(!transitionChatDraft(drafts, 'b', 'c', draft, null).answerOnly)
  assert.equal(transitionChatDraft(drafts, 'c', 'b', { ...draft, answerOnly: false, text: '' }, null).answerOnly, true)
  keepDraft(drafts, 'b', { ...draft, text: '', answerOnly: false })
  assert.ok(!drafts.has('b'))
})
