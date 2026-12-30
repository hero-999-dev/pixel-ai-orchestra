import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { agent, finish, office, temp, testImage } from './helpers.mjs'
import { caps, contributorIdentity, estimateCalls, normalizeRules, rules } from '../lib/catalog.mjs'
import { OfficeError } from '../lib/capacity.mjs'
import { basePlan, carryPlan, latest, opinionKey, openDissent, planStamp, unseen, voicesOf, PLAN_BYTES } from '../lib/discuss.mjs'
import { buildPrompt, readReply } from '../lib/protocol.mjs'
import { createJob, extraNeeded } from '../lib/workflow.mjs'
import { displayModel } from '../lib/model-labels.mjs'
import { canTake } from '../lib/steer.mjs'
import { renderReport } from '../lib/workspace.mjs'
import { noticeFor } from '../lib/notice.mjs'
import { Repository } from '../lib/repository.mjs'
import { loadMemory } from '../lib/project-notes.mjs'
import { reachReasons } from '../lib/reach.mjs'

// docs/karar-PAO-69A.md. Four models on four different subscriptions.
const FOUR = ['astra', 'opus', 'mistral', 'grok']
const json = (o) => ({ text: JSON.stringify(o), usage: { in: 40, out: 20 } })
const say = (call, more = {}) => ({
  summary: 'S-' + call.voice + '-' + call.round,
  answer: 'POS-' + call.voice + '-R' + call.round,
  ...(call.round > 1 ? { stance: 'agree', objections: [] } : {}),
  risks: ['a risk'],
  questions: [],
  ...more,
})
const plan = (more = {}) => ({
  summary: 'The plan',
  decisions: [{ text: 'Use one table', why: 'fewer joins' }],
  steps: [
    { title: 'First step', brief: 'Create the table', who: 'opus' },
    { title: 'Second step', brief: 'Check it', who: 'nobody' },
  ],
  risks: ['Data could be lost'],
  disagreements: [],
  questions: ['Which name?'],
  ...more,
})
// `reply` may return a partial answer, a promise or throw; everything else is a normal answer.
const talk =
  (trace, reply = () => undefined) =>
  async (req) => {
    trace.push(req)
    const own = await reply(req)
    if (own?.text) return own
    if (req.call.stage === 'opinion') return json(say(req.call, own))
    if (req.call.stage === 'joint') return json(plan(own))
    if (req.call.stage === 'chat') return { text: 'Done', usage: { in: 4, out: 4 } }
    if (req.call.stage === 'quality') return json({ verdict: 'pass', answer: 'Fine', checks: ['ok'] })
    if (req.call.stage === 'vote') return json({ choice: req.call.choices[0].id, answer: 'This one' })
    if (req.call.stage === 'plan')
      return json({
        summary: 'Split',
        parts: Array.from({ length: req.job.rules.parts }, (_, i) => ({ title: 'P' + i, brief: 'B' + i })),
      })
    return json({ summary: 'ok', answer: 'ok', files: [] })
  }
function room(t, reply, { members = FOUR, boss = 'opus', over = {}, options = {} } = {}) {
  const trace = []
  const c = office(t, { turn: talk(trace, reply), ...options })
  c.updateProject({ mode: 'live', members, boss, rules: { discuss: true, ...over } })
  const start = (o = {}) => c.newRun({ request: 'Plan the storage change', callsOK: 9, ...o })
  return { c, trace, start }
}
const keys = (trace, round) =>
  trace
    .filter((r) => r.call.stage === 'opinion' && (!round || r.call.round === round))
    .map((r) => opinionKey(r.call.round, r.call.voice))
const seatOf = (j, voice) => j.discuss.voices.find((v) => v.id === voice).seats[0]
const tell = (c, job, text) => c.command({ id: job.id, op: 'steer', text })
const jobs = (c) => c.repo.db.prepare('SELECT count(*) AS n FROM jobs').get().n
const until = (ms = 3600000) => Date.now() + ms

const defaults = (t) => office(t).project().members
test('the default team is fourteen voices and 29 calls; seats of one model share a voice', (t) => {
  const team = defaults(t).map(agent)
  const voices = voicesOf(team)
  assert.equal(team.length, 15)
  assert.equal(voices.length, 14)
  assert.equal(voices.flatMap((v) => v.seats).length, 15)
  assert.equal(new Set(team.map(contributorIdentity)).size, 14)
  assert.equal(estimateCalls({ ...rules, discuss: true }, false, voices.length), 29)
  const twin = { ...agent('opus'), id: 'twin' }
  assert.deepEqual(voicesOf([agent('astra'), agent('opus'), twin]), [
    { id: 'V1', model: contributorIdentity(agent('astra')), seats: ['astra'] },
    { id: 'V2', model: contributorIdentity(twin), seats: ['opus', 'twin'] },
  ])
  assert.deepEqual(voicesOf([agent('astra'), { ...agent('opus'), enabled: false }]).map((v) => v.seats), [['astra']])
})

test('more calls than the project allows need consent to exactly that number', async (t) => {
  const n = 29
  const { c, trace } = room(t, undefined, { members: defaults(t) })
  const ask = (callsOK) => c.newRun({ request: 'Plan it', callsOK })
  const text = new RegExp('en fazla ' + n + ' çağrı yapar. Bu projenin sınırı 24')
  assert.throws(() => ask(undefined), text)
  assert.throws(() => ask(n - 1), text)
  assert.throws(() => ask(n + 1), text)
  assert.throws(() => ask(String(n)), text)
  assert.equal(jobs(c), 0)
  const j = await finish(c, ask(n))
  assert.equal(j.status, 'review')
  assert.equal(j.used, n)
  assert.equal(j.rules.maxCalls, n + 1)
  assert.equal(c.project().rules.maxCalls, 24)
  assert.equal(new Set(keys(trace)).size, n - 1)
})
test('a small discussion needs no consent, a huge one is refused, one model is not a discussion', async (t) => {
  const make = (team, over = {}, callsOK) =>
    createJob({
      project: { id: 'x', name: 'x', direct: false },
      mode: 'live',
      boss: team[0].id,
      team,
      request: 'Plan it',
      rules: { ...rules, discuss: true, ...over },
      callsOK,
    })
  const small = make(FOUR.map(agent))
  assert.equal(small.rules.maxCalls, 10)
  assert.equal(small.stage, 'opinion')
  assert.deepEqual(
    [small.rules.quality, small.rules.reviewPlan, small.rules.reviewAll, small.rules.leader, small.rules.pair],
    [false, false, false, false, false],
  )
  const many = Array.from({ length: 32 }, (_, i) => ({ ...agent('opus'), id: 's' + i, model: 'model-' + i }))
  assert.throws(() => make(many, { discussRounds: 3 }, 97), /çağrı sınırını aşıyor/)
  // 31 voices in three rounds: 94 calls and the spare one still fit.
  assert.equal(make(many.slice(0, 31), { discussRounds: 3 }, 94).rules.maxCalls, 95)
  assert.throws(() => make([agent('opus'), { ...agent('opus'), id: 'twin' }]), /Tartışma için en az iki farklı model seç/)
})

test('an absent voice does not stop the others and is asked again in the next round', async (t) => {
  let failing
  const { c, trace, start } = room(t, ({ call }) => {
    if (call.voice === 'V2' && call.round === 1) {
      failing = true
      throw new OfficeError('timeout', 'Too slow')
    }
  })
  const j = await finish(c, start())
  assert.equal(failing, true)
  assert.equal(j.status, 'review')
  assert.deepEqual(j.discuss.absent.map(({ voice, round, reason }) => [voice, round, reason]), [['V2', 1, 'Too slow']])
  assert.deepEqual(keys(trace, 1).sort(), ['opinion-1-V1', 'opinion-1-V2', 'opinion-1-V3', 'opinion-1-V4'])
  assert.equal(keys(trace, 2).length, 4)
  assert.equal(new Set(keys(trace)).size, keys(trace).length)
  // Round 2: the voice sees the others and nothing marked as its own.
  const again = trace.find((r) => r.call.voice === 'V2' && r.call.round === 2)
  assert.match(again.prompt, /POS-V1-R1/)
  assert.doesNotMatch(again.prompt, /"yours":true/)
})

test('a second connection of the same model answers, a paid seat of another model never does', async (t) => {
  const { c, trace } = room(t, undefined, { members: ['astra', 'opus', 'mistral'] })
  const team = [agent('astra'), { ...agent('opus'), pool: 'claude' }, agent('mistral')]
  const twin = { ...team[1], id: 'grok', pool: 'cursor' }
  assert.equal(contributorIdentity(twin), contributorIdentity(team[1]))
  // The office keeps its cast, so the roster of this job is written here.
  const roster = c.roster.bind(c)
  c.roster = (p) => [...roster(p).filter((a) => ['astra', 'mistral'].includes(a.id)), { ...roster(p).find((a) => a.id === 'opus') }, twin]
  c.book.sleeps['live:' + team[1].pool] = { until: until(), reason: 'full' }
  c.updateProject({ boss: 'astra' })
  const j = await finish(c, c.newRun({ request: 'Plan it' }))
  const voice = j.discuss.voices.find((v) => v.seats.includes('opus'))
  assert.deepEqual([...voice.seats].sort(), ['grok', 'opus'])
  assert.equal(j.status, 'review')
  for (const r of trace.filter((x) => x.call.voice === voice.id)) assert.equal(r.agent.id, 'grok')
  assert.equal(j.discuss.absent.length, 0)
})
test('a voice whose own connections all rest stays absent instead of being replaced', async (t) => {
  const { c, trace, start } = room(t)
  c.book.sleeps['live:' + agent('mistral').pool] = { until: until(), reason: 'full' }
  const j = await finish(c, start())
  const v = j.discuss.voices.find((x) => x.seats.includes('mistral'))
  assert.equal(j.status, 'review')
  assert.deepEqual(j.discuss.absent.map((a) => [a.voice, a.round]), [[v.id, 1], [v.id, 2]])
  assert.ok(j.discuss.absent.every((a) => a.until > Date.now()))
  assert.ok(trace.every((r) => r.call.stage === 'joint' || r.agent.id === seatOf(j, r.call.voice)))
  // Nobody was called for it, so the calls stay free.
  assert.equal(j.used, 7)
  assert.match(j.final.answer, /## Katılmayanlar/)
})
test('a switched-off seat of the same model does not silence the voice', async (t) => {
  const { c, start } = room(t)
  const roster = c.roster.bind(c)
  c.roster = (p) => [...roster(p), { ...roster(p).find((a) => a.id === 'opus'), id: 'spare', enabled: false }]
  const id = start()
  const live = c.jobs?.get?.(id) || c.getJob(id)
  if (!live.team.some((a) => a.id === 'spare')) live.team.push({ ...agent('opus'), id: 'spare', enabled: false })
  const j = await finish(c, id)
  assert.equal(j.status, 'review')
  assert.equal(j.discuss.absent.length, 0)
})

test('one opinion is not a discussion: it waits for the earliest connection and asks only the missing voices', async (t) => {
  let open = false
  const early = until(1800000)
  const { c, trace, start } = room(t, ({ call }) => {
    if (open || call.voice === 'V1') return
    throw new OfficeError('quota', 'Full', call.voice === 'V3' ? early : until())
  })
  const id = start()
  const j = await finish(c, id)
  assert.equal(j.status, 'waiting')
  assert.ok(j.wake <= early + 60000, 'the earliest reset wakes it')
  assert.equal(trace.length, 4)
  assert.equal(extraNeeded(j), 2, 'three failed calls are owed again, the spare one covers one')
  open = true
  c.book.sleeps = {}
  // The owner agreed to the whole discussion; no extra number has to be typed.
  c.command({ id, op: 'resume' })
  const done = await finish(c, id)
  assert.equal(done.status, 'review')
  assert.deepEqual(keys(trace.slice(4), 1).sort(), ['opinion-1-V2', 'opinion-1-V3', 'opinion-1-V4'])
  assert.equal(done.discuss.absent.length, 0)
  assert.equal(extraNeeded(done), 0)
})
test('without any time to wait for the discussion is blocked with a clear text', async (t) => {
  const { c, start } = room(t, ({ call }) => {
    if (call.voice !== 'V1') throw new OfficeError('timeout', 'Too slow')
  })
  const j = await finish(c, start())
  assert.equal(j.status, 'blocked')
  assert.match(j.problem, /en az iki görüş gerekli. Bağlantıları denetle/)
})

for (const [name, reply, rounds, ended] of [
  ['everyone agrees', () => undefined, 2, 'agreed'],
  ['one voice agrees only partly', ({ call }) => (call.round === 2 && call.voice === 'V3' ? { stance: 'partly', objections: [{ to: 'V1', text: 'No backup' }] } : undefined), 3, 'agreed'],
  ['one voice agrees but objects', ({ call }) => (call.round === 2 && call.voice === 'V3' ? { objections: [{ to: 'V1', text: 'No backup' }] } : undefined), 3, 'agreed'],
  ['one voice is missing in round 2', ({ call }) => { if (call.round === 2 && call.voice === 'V3') throw new OfficeError('timeout', 'Too slow') }, 3, 'agreed'],
  ['someone always objects', ({ call }) => (call.round > 1 && call.voice === 'V3' ? { stance: 'disagree', objections: [{ to: 'V1', text: 'No' }] } : undefined), 3, 'rounds'],
])
  test('of three rounds ' + rounds + ' run when ' + name, async (t) => {
    const { c, trace, start } = room(t, reply, { over: { discussRounds: 3 } })
    const j = await finish(c, start({ callsOK: 13 }))
    assert.equal(j.status, 'review')
    assert.equal(j.discuss.ended, ended)
    assert.equal(Math.max(...trace.map((r) => r.call.round || 0)), rounds)
    assert.equal(trace.filter((r) => r.call.stage === 'joint').length, 1)
  })
test('a new instruction in round 2 keeps the discussion open for round 3', async (t) => {
  let sent = false
  const hold = { c: null }
  const { c, trace, start } = room(
    t,
    ({ call, job }) => {
      if (call.round !== 2 || sent) return
      sent = true
      tell(hold.c, job, 'Keep the old table')
    },
    { over: { discussRounds: 3 } },
  )
  hold.c = c
  const j = await finish(c, start({ callsOK: 13 }))
  assert.equal(sent, true)
  assert.equal(keys(trace, 3).length, 4)
  assert.equal(j.discuss.ended, 'agreed')
  assert.ok(trace.filter((r) => r.call.round === 3).every((r) => r.prompt.includes('Keep the old table')))
})

test('nobody sees an answer of the running round or the name of another model', async (t) => {
  const { c, trace, start } = room(t, async ({ call }) => {
    await new Promise((ok) => setTimeout(ok, call.voice === 'V1' ? 1 : 25))
  })
  const j = await finish(c, start())
  const second = trace.filter((r) => r.call.stage === 'opinion' && r.call.round === 2)
  assert.equal(second.length, 4)
  for (const r of trace.filter((x) => x.call.round === 1)) assert.doesNotMatch(r.prompt, /POS-|"opinions"/)
  for (const r of second) {
    assert.doesNotMatch(r.prompt, /POS-V\d-R2/)
    for (const id of ['V1', 'V2', 'V3', 'V4']) assert.match(r.prompt, new RegExp('POS-' + id + '-R1'))
    assert.equal(r.prompt.split('"yours":true').length, 2)
    for (const a of j.team.filter((x) => x.enabled && x.id !== r.agent.id)) {
      assert.ok(!r.prompt.includes(a.name), a.name)
      assert.ok(!r.prompt.includes(displayModel(a)), displayModel(a))
    }
  }
  const joint = trace.at(-1)
  assert.equal(joint.call.stage, 'joint')
  assert.equal(joint.agent.id, 'opus')
  assert.match(joint.prompt, /POS-V1-R2/)
  assert.doesNotMatch(joint.prompt, /POS-V1-R1/)
})

test('every open objection the manager left out is added once, in its own words', async (t) => {
  for (const [given, expected] of [
    [[], ['No backup exists', 'Nor a way back'].map((text) => ({ text, held: ['V3'], added: true }))],
    [[{ text: 'V3 wants a backup', held: ['V3', 'V9'] }], [{ text: 'V3 wants a backup', held: ['V3'] }]],
  ]) {
    const { c, start } = room(t, ({ call }) =>
      call.stage === 'joint'
        ? { disagreements: given }
        : call.round === 2 && call.voice === 'V3'
          ? { stance: 'disagree', objections: [{ to: 'V1', text: 'No backup exists' }, { to: 'V3', text: 'Nor a way back' }] }
          : undefined,
    )
    const j = await finish(c, start())
    assert.deepEqual(j.final.disagreements, expected)
    assert.equal(openDissent(j, j.final.disagreements).length, 0)
    assert.equal(j.final.answer.includes('uygulama ekledi'), !!expected[0].added)
    assert.ok(j.final.answer.includes(displayModel(j.team.find((a) => a.id === seatOf(j, 'V3')), { compact: true })))
  }
})

test('a paused second round goes on from its saved answers and asks nobody twice', async (t) => {
  const box = {}
  let held = true
  const { c, trace, start } = room(
    t,
    ({ call, job, signal }) => {
      if (!held || call.round !== 2 || call.voice === 'V1') return
      return new Promise((_, no) => {
        signal.addEventListener('abort', () => no(new OfficeError('cancelled', 'x')), { once: true })
        if (!box.sent) {
          box.sent = true
          setTimeout(() => box.c.command({ id: job.id, op: 'pause' }), 20)
        }
      })
    },
  )
  box.c = c
  const id = start()
  const j = await finish(c, id)
  assert.equal(j.status, 'paused')
  assert.ok(j.answers['opinion-2-V1'])
  assert.equal(j.discuss.absent.length, 0, 'a stop is not an absence')
  const before = trace.length
  held = false
  c.command({ id, op: 'resume' })
  const done = await finish(c, id)
  assert.equal(done.status, 'review')
  assert.deepEqual(keys(trace.slice(before)).sort(), ['opinion-2-V2', 'opinion-2-V3', 'opinion-2-V4'])
})
test('a cancelled discussion stays cancelled', async (t) => {
  const box = {}
  const { c, trace, start } = room(t, ({ call, job, signal }) => {
    if (call.round !== 2) return
    return new Promise((_, no) => {
      signal.addEventListener('abort', () => no(new OfficeError('cancelled', 'x')), { once: true })
      if (!box.sent) {
        box.sent = true
        setTimeout(() => box.c.command({ id: job.id, op: 'cancel' }), 20)
      }
    })
  })
  box.c = c
  const j = await finish(c, start())
  assert.equal(j.status, 'cancelled')
  assert.ok(trace.every((r) => r.call.stage === 'opinion'))
})
test('after a crash the saved discussion continues with the missing voices only', async (t) => {
  const folder = temp(t)
  const seen = []
  let stuck = true
  const turn = talk(seen, ({ call, signal }) => {
    if (!stuck || call.round !== 2 || call.voice === 'V1') return
    return new Promise((_, no) => signal.addEventListener('abort', () => no(new OfficeError('cancelled', 'x')), { once: true }))
  })
  const one = office(t, { turn, folder })
  one.updateProject({ mode: 'live', members: FOUR, boss: 'opus', rules: { discuss: true } })
  const id = one.newRun({ request: 'Plan it' })
  for (let i = 0; i < 200 && !one.getJob(id).answers['opinion-2-V1']; i++) await new Promise((ok) => setTimeout(ok, 10))
  // The bytes a stopped process would leave behind.
  const saved = structuredClone(one.getJob(id))
  assert.equal(saved.status, 'running')
  assert.equal(Object.keys(saved.answers).length, 5)
  await one.close()
  stuck = false
  seen.length = 0
  const disk = new Repository(folder)
  disk.checkpoint(saved, one.book)
  disk.close()
  const two = office(t, { turn, folder })
  assert.equal(two.getJob(id).status, 'paused')
  two.command({ id, op: 'resume' })
  const done = await finish(two, id)
  assert.equal(done.status, 'review')
  assert.deepEqual(keys(seen).sort(), ['opinion-2-V2', 'opinion-2-V3', 'opinion-2-V4'])
  assert.equal(done.answers['opinion-2-V1'].at, saved.answers['opinion-2-V1'].at)
})

test('an instruction in round 1 reaches round 2 and the plan; the plan call takes none', async (t) => {
  const box = {}
  const { c, trace, start } = room(t, ({ call, job }) => {
    if (call.round === 1 && call.voice === 'V1') tell(box.c, job, 'Use the green cable')
    if (call.stage === 'joint') {
      assert.equal(canTake(job), false)
      assert.throws(() => tell(box.c, job, 'Too late'))
    }
  })
  box.c = c
  const j = await finish(c, start())
  assert.equal(j.status, 'review')
  const later = trace.filter((r) => r.call.round === 2 || r.call.stage === 'joint')
  assert.equal(later.length, 5)
  for (const r of later) assert.match(r.prompt, /"ownerInstructions":\["Use the green cable"\]/)
  assert.equal(trace.length, 9, 'an instruction never adds a call')
})

test('seats with full access only read: no writer, no files, the access sentence stays exact', async (t) => {
  const dir = temp(t)
  fs.writeFileSync(path.join(dir, 'app.txt'), 'SOURCE-TEXT')
  const { c, trace } = room(t, ({ call }) =>
    call.stage === 'joint' ? { files: [{ path: 'x.txt', content: 'x' }] } : { files: [{ path: 'x.txt', content: 'x' }] },
  )
  c.addProject?.({ dir })
  const reach = Object.fromEntries(FOUR.map((id) => [id, { reach: 'full' }]))
  c.settings({ overrides: reach })
  c.project().dir = dir
  const j = await finish(c, c.newRun({ request: 'Plan it', names: ['app.txt'], callsOK: 9 }))
  assert.equal(j.status, 'review')
  assert.ok(trace.every((r) => r.reach !== 'full'))
  assert.ok(trace.some((r) => r.reach === 'read'))
  assert.equal(j.files.length, 0)
  assert.equal(c.state().writer ?? null, null)
  assert.ok(trace.filter((r) => r.call.round === 1).every((r) => r.prompt.includes('SOURCE-TEXT')))
  assert.ok(trace.filter((r) => r.call.round !== 1).every((r) => !r.prompt.includes('SOURCE-TEXT')))
  for (const r of trace) {
    const plain = buildPrompt({ ...j, answers: {}, final: null }, r.call, r.agent)
    assert.equal(plain.split('No shell, tools, network or file writes.').length, 2)
  }
  assert.ok(reachReasons.discuss)
})

// docs/karar-PAO-72A.md rule 5.
test('why a voice changed its mind reaches the next round, shortened', async (t) => {
  const { c, trace, start } = room(
    t,
    ({ call }) =>
    call.stage === 'opinion' && call.round === 2 && call.voice === 'V2'
      ? { stance: 'partly', changed: 'V1 showed the missing index. ' + 'x'.repeat(390), objections: [{ to: 'V1', text: 'Too slow' }] }
      : undefined,
    { over: { discussRounds: 3 } },
  )
  const j = await finish(c, start({ callsOK: 13 }))
  assert.equal(j.status, 'review')
  const third = trace.filter((r) => r.call.round === 3)
  assert.equal(third.length, 4)
  for (const r of trace) assert.equal(r.prompt.includes('V1 showed the missing index.'), third.includes(r), r.call.stage + r.call.round)
  assert.ok(third.every((r) => !r.prompt.includes('x'.repeat(200))))
})
// docs/karar-PAO-72A.md rule 3.
test('an opinion written without opening a file is marked for the owner, the others and the manager', async (t) => {
  const dir = temp(t)
  const { c, trace } = room(t, ({ call }) =>
    call.stage === 'opinion' ? { ...json(say(call)), looked: { V1: false, V2: true }[call.voice] } : undefined,
  )
  c.settings({ overrides: Object.fromEntries(FOUR.map((id) => [id, { reach: 'read' }])) })
  c.project().dir = dir
  const j = await finish(c, c.newRun({ request: 'Plan it', callsOK: 9 }))
  const marked = j.events.filter((m) => m.type === 'message' && m.unread)
  assert.ok(marked.length >= 2)
  assert.ok(marked.every((m) => m.voice === 'V1' && m.stage === 'opinion'))
  for (const r of trace.filter((x) => x.call.round === 2 || x.call.stage === 'joint'))
    assert.equal(r.prompt.split('"unread":true').length, 2, r.call.stage)
})
test('a voice that saw the files earlier or was given them is not marked', () => {
  const call = (round, omitted) => ({ round, voice: 'V1', omitted })
  const j = (context, answers = {}) => ({ context, answers })
  assert.equal(unseen(j([]), call(1)), true)
  assert.equal(unseen(j([{ name: 'a.js' }]), call(1)), false)
  // Selected, but too large to be sent.
  assert.equal(unseen(j([{ name: 'a.js' }]), call(1, ['a.js'])), true)
  assert.equal(unseen(j([], { 'opinion-1-V1': {} }), call(2)), false)
  assert.equal(unseen(j([], { 'opinion-1-V1': { unread: true } }), call(2)), true)
  assert.equal(unseen(j([], { 'opinion-1-V1': { unread: true }, 'opinion-2-V1': {} }), call(3)), false)
  // Another voice's reading says nothing about this one.
  assert.equal(unseen(j([], { 'opinion-1-V2': {} }), call(2)), true)
})
test('objections the app added are shortened before the steps are', () => {
  const brief = 'b'.repeat(300)
  const plan = (n) => ({
    id: 'j',
    title: 'T',
    steers: [],
    final: {
      at: 1,
      summary: 's',
      decisions: [],
      risks: [],
      questions: [],
      steps: Array.from({ length: 10 }, (_, i) => ({ title: 'T' + i, brief, who: '' })),
      disagreements: [
        { text: 'k'.repeat(300), held: ['V1'] },
        ...Array.from({ length: n }, () => ({ text: 'o'.repeat(400), held: ['V2'], added: true })),
      ],
    },
  })
  assert.doesNotMatch(basePlan(plan(2)).text, /shortened/)
  const { text } = basePlan(plan(60))
  assert.ok(Buffer.byteLength(text) <= PLAN_BYTES)
  assert.equal(text.split(brief).length, 11, 'every step keeps its brief')
  assert.ok(text.includes('k'.repeat(300)), 'an objection the manager named stays whole')
  assert.match(text, /plan shortened/)
})
test('a voice that may not open files is never blamed for it', async (t) => {
  const { c, trace, start } = room(t, ({ call }) =>
    call.stage === 'opinion' ? { ...json(say(call)), looked: false } : undefined,
  )
  const j = await finish(c, start())
  assert.ok(!j.events.some((m) => m.unread))
  assert.ok(trace.every((r) => !r.prompt.includes('"unread":true')))
})

test('another manager writes the plan when the first one fails, inside the agreed calls', async (t) => {
  const { c, trace, start } = room(t, ({ call, agent: a }) => {
    if (call.stage === 'joint' && a.id === 'opus') throw new OfficeError('timeout', 'Too slow')
  })
  const j = await finish(c, start())
  assert.equal(j.status, 'review')
  assert.notEqual(j.final.agent, 'opus')
  assert.equal(j.manager, j.final.agent)
  assert.equal(j.used, 10)
  assert.equal(j.rules.maxCalls, 10)
  assert.equal(trace.filter((r) => r.call.stage === 'joint').length, 2)
  assert.ok(j.events.some((e) => e.type === 'handoff'))
})
test('when every spare call is gone the owner can still get the plan', async (t) => {
  let broken = true
  const { c, trace, start } = room(t, ({ call }) => {
    if (call.stage === 'joint' && broken) throw new OfficeError('timeout', 'Too slow')
  })
  const id = start()
  const j = await finish(c, id)
  assert.equal(j.status, 'limit')
  assert.equal(extraNeeded(j), 1)
  broken = false
  const before = trace.length
  c.command({ id, op: 'resume' })
  const done = await finish(c, id)
  assert.equal(done.status, 'review')
  assert.equal(trace.length, before + 1)
  assert.equal(c.project().rules.maxCalls, 24)
})

const begin = async (t, more) => {
  const r = room(t, undefined, more)
  const j = await finish(r.c, r.start({ photos: [testImage] }))
  assert.equal(j.status, 'review')
  return { ...r, j, stamp: planStamp(j) }
}
for (const [mode, shape] of [
  ['smart', (j) => !!j.smart],
  ['solo', (j) => j.direct],
  ['pair', (j) => j.rules.pair && !j.direct && !j.smart],
  ['crew', (j) => !j.rules.pair && !j.direct && !j.smart && j.rules.parts > 1],
])
  test('the plan starts as ' + mode + ' and the project keeps its own way of working', async (t) => {
    const { c, trace, j, stamp } = await begin(t)
    const settings = structuredClone(c.project())
    trace.length = 0
    const id = c.startPlan({ id: j.id, stamp, mode, answers: 'Call it storage' })
    const work = await finish(c, id)
    assert.ok(shape(work), JSON.stringify(work.rules))
    assert.equal(work.discuss, undefined)
    assert.equal(work.rules.discuss, false)
    assert.equal(work.request, j.request)
    assert.equal(work.attachments.length, 1)
    assert.equal(c.repo.photos(id).length, 1)
    assert.equal(work.parent, j.id)
    assert.equal(work.thread, j.thread || j.id)
    assert.equal(work.basePlan.id, j.id)
    assert.equal(work.basePlan.steps.length, 2)
    // PAO-73A: work with an audit asks for one project note. "smart" gives this small request to one model.
    assert.equal(work.suggestNote, { pair: true, crew: true }[mode])
    for (const r of trace.filter((x) => x.call.stage === 'final')) assert.match(r.prompt, /projectNote/)
    assert.ok(trace.length)
    for (const r of trace.filter((x) => x.call.stage !== 'lead')) {
      assert.match(r.prompt, /approvedPlan was discussed by the team/, r.call.stage)
      assert.match(r.prompt, /Create the table/, r.call.stage)
      assert.match(r.prompt, /Call it storage/, r.call.stage)
    }
    assert.deepEqual({ ...c.project(), selected: 0 }, { ...settings, selected: 0 })
    const before = c.getJob(j.id)
    assert.equal(before.status, 'done')
    assert.equal(before.startedJob, id)
    assert.throws(() => c.startPlan({ id: j.id, stamp, mode }), /zaten başlatıldı/)
    assert.match(before.events.at(-1).text, /Planı onayladın/)
  })
test('a wrong stamp, way of working or answer starts nothing', async (t) => {
  const { c, j, stamp } = await begin(t)
  const count = jobs(c)
  assert.throws(() => c.startPlan({ id: j.id, stamp: '1', mode: 'solo' }), /İnceleme değişti/)
  assert.throws(() => c.startPlan({ id: j.id, stamp, mode: 'discuss' }), /Çalışma biçimi/)
  assert.throws(() => c.startPlan({ id: j.id, stamp, mode: 'solo', answers: 'x'.repeat(2001) }), /çok uzun/)
  assert.throws(
    () => c.startPlan({ id: j.id, stamp, mode: 'solo', answers: 'key sk-ant-api03-' + 'a1B2'.repeat(20) }),
    /gizli bilgi/,
  )
  // The new job cannot be made: the plan stays open for another try.
  const ready = c.options.noLive
  c.options.noLive = true
  assert.throws(() => c.startPlan({ id: j.id, stamp, mode: 'solo' }))
  c.options.noLive = ready
  assert.equal(jobs(c), count)
  assert.equal(c.getJob(j.id).status, 'review')
  assert.equal(c.getJob(j.id).startedJob, undefined)
  const id = await c.dispatch('startPlan', { id: j.id, stamp, mode: 'solo' })
  await finish(c, id)
  // A stop between the two saves: the new job itself says it exists.
  const old = c.getJob(j.id)
  delete old.startedJob
  assert.throws(() => c.startPlan({ id: j.id, stamp, mode: 'solo' }), /zaten başlatıldı/)
})
test('a discussion has no revision and no audit; the next message knows the plan', async (t) => {
  const { c, trace, j } = await begin(t)
  assert.throws(() => c.requestRevision({ id: j.id, request: 'x' }), /Tartışma için bu işlem yok/)
  assert.throws(() => c.command({ id: j.id, op: 'quality', agent: 'astra' }), /Tartışma için bu işlem yok/)
  trace.length = 0
  await finish(c, c.newRun({ request: 'And the backup?', parent: j.id }))
  assert.match(trace[0].prompt, /First step/)
})

test('single chat, smart, pair and discussion exclude each other', (t) => {
  assert.equal(normalizeRules({ discuss: true, pair: true }).discuss, false)
  assert.equal(normalizeRules({ discuss: true }).discuss, true)
  assert.equal(normalizeRules({ discuss: true, discussRounds: 9 }).discussRounds, 3)
  assert.equal(normalizeRules({}).discuss, false)
  assert.equal(normalizeRules({}).discussRounds, 2)
  const c = office(t)
  const now = () => [c.project().direct, c.project().smart, c.project().rules.pair, c.project().rules.discuss].map((x) => !!x)
  c.updateProject({ direct: true })
  c.updateProject({ rules: { discuss: true } })
  assert.deepEqual(now(), [false, false, false, true])
  c.updateProject({ smart: true, direct: false })
  assert.deepEqual(now(), [false, true, false, false])
  c.updateProject({ rules: { discuss: true } })
  assert.deepEqual(now(), [false, false, false, true])
  c.updateProject({ rules: { pair: true } })
  assert.deepEqual(now(), [false, false, true, false])
  c.updateProject({ rules: { discuss: true } })
  assert.deepEqual(now(), [false, false, false, true])
  c.updateProject({ rules: { discuss: false } })
  assert.deepEqual(now(), [false, false, false, false])
})
test('a revision in a discussion project is ordinary work', () => {
  const job = createJob({
    project: { id: 'x', name: 'x', direct: false },
    mode: 'live',
    boss: 'opus',
    team: FOUR.map(agent),
    request: 'Fix it',
    rules: { ...rules, discuss: true },
    revision: true,
  })
  assert.equal(job.discuss, undefined)
  assert.equal(job.rules.discuss, false)
  assert.equal(job.stage, 'plan')
  assert.equal(job.rules.maxCalls, 24)
})

test('the rehearsal finishes and shows one absent voice', async (t) => {
  const c = office(t)
  c.updateProject({ mode: 'demo', members: FOUR, boss: 'opus', rules: { discuss: true } })
  const j = await finish(c, c.newRun({ request: 'Plan it' }))
  assert.equal(j.status, 'review')
  assert.equal(j.discuss.absent.filter((a) => a.round === 1).length, 1)
  assert.ok(j.final.steps.length >= 3)
  assert.equal(j.final.questions.length, 1)
  const html = renderReport(j)
  assert.match(html, /Görüşler/)
  assert.match(html, /1\. tur/)
  assert.match(html, /Katılmadı/)
  assert.equal(noticeFor(j).title, 'Plan hazır, onayını bekliyor')
})
test('the forecast shows the same calls as the start and asks for consent', async (t) => {
  const { c } = room(t, undefined, { members: defaults(t) })
  const n = 29
  const f = await c.dispatch('forecast', {})
  assert.equal(f.expected, n)
  assert.equal(f.ceiling, n + 1)
  assert.equal(f.needsConsent, true)
  assert.equal(f.used, n)
  c.updateProject({ members: FOUR, boss: 'opus' })
  const small = await c.dispatch('forecast', {})
  assert.deepEqual([small.expected, small.ceiling, small.needsConsent, small.used], [9, 10, false, 9])
  c.updateProject({ rules: { discuss: false } })
  assert.equal((await c.dispatch('forecast', {})).needsConsent, undefined)
})

// The worst case the limits of readReply allow, in letters of two bytes.
function longJob(count) {
  const team = Array.from({ length: count }, (_, i) => ({ ...agent('opus'), id: 's' + i, model: 'model-' + i, name: 'N' + i }))
  const job = createJob({
    project: { id: 'x', name: 'x', direct: false },
    mode: 'live',
    boss: 's0',
    team,
    request: 'ş'.repeat(4900),
    rules: { ...rules, discuss: true },
    callsOK: count * 2 + 1,
  })
  job.previous = { request: 'ğ'.repeat(1400), result: 'ü'.repeat(9000), changed: [] }
  job.steers = Array.from({ length: 5 }, () => ({ at: 1, text: 'ı'.repeat(800) }))
  return job
}
test('long answers of fourteen voices fit the request with every voice and objection id kept', () => {
  const job = longJob(14)
  const words = (n) => 'çözüm önerisi '.repeat(Math.ceil(n / 14)).slice(0, n)
  for (const round of [1, 2])
    for (const v of job.discuss.voices) {
      const call = { stage: 'opinion', round, voice: v.id }
      const o = readReply(
        JSON.stringify({
          summary: words(900),
          answer: words(6000),
          stance: 'disagree',
          objections: Array.from({ length: 9 }, () => ({ to: v.id === 'V1' ? 'V2' : 'V1', text: words(900) })),
          risks: Array(9).fill(words(500)),
          questions: Array(9).fill(words(500)),
        }),
        call,
        job,
      )
      assert.ok(o.answer.length <= 4000 && o.objections.length <= 5)
      job.answers[opinionKey(round, v.id)] = { agent: v.seats[0], ...o }
    }
  job.discuss.round = 2
  for (const call of [{ stage: 'opinion', round: 2, voice: 'V3' }, { stage: 'joint' }]) {
    const text = buildPrompt(job, call, job.team[2])
    assert.ok(Buffer.byteLength(text) <= caps.input, call.stage + ' ' + Buffer.byteLength(text))
    for (const v of job.discuss.voices) assert.ok(text.includes('"id":"' + v.id + '"'), v.id)
    assert.ok(text.includes(job.request))
    assert.ok(text.includes(job.steers[4].text))
    // Every position still says something, not only its id.
    const shown = [...text.matchAll(/"answer":"([^"]*)"/g)].map((m) => m[1].length).filter((n) => n > 40)
    assert.ok(shown.length >= 14, 'answers left: ' + shown)
  }
  const joint = readReply(
    JSON.stringify({
      summary: '',
      steps: Array.from({ length: 20 }, (_, i) => ({ title: 'T' + i, brief: words(3000), who: 'zz' })),
      decisions: Array.from({ length: 20 }, () => ({ text: words(900), why: words(900) })),
      disagreements: [],
    }),
    { stage: 'joint' },
    job,
  )
  assert.equal(joint.steps.length, 12)
  assert.equal(joint.steps[0].who, '')
  const open = latest(job).filter((a) => a.stance !== 'agree')
  assert.equal(open.length, 14)
  assert.equal(joint.disagreements.length, open.reduce((n, a) => n + a.objections.length, 0))
  job.final = { ...joint, at: 5 }
  const base = basePlan(job, 'My own answer. '.repeat(100).trim())
  assert.match(base.text, /\(plan shortened[^)]*\)/)
  for (let i = 0; i < 12; i++) assert.ok(base.text.includes(`${i + 1}. T${i}: `))
  assert.ok(base.text.includes('My own answer. '.repeat(100).trim()), 'the owner is never cut')
  assert.ok(base.text.includes(job.steers[4].text))
  job.steers = []
  job.final = { ...joint, at: 5 }
  const cut = basePlan(job, 'Yes')
  for (const s of joint.steps) assert.ok(cut.text.includes(s.brief), 'no step is cut')
  assert.match(cut.text, /^Steps:\n1\. T0: /)
  assert.match(cut.text, /\(plan shortened[^)]*\)\nOwner's answers to the questions: Yes$/)
})
test('a plan without a usable step is refused, an unclear stance is not agreement', () => {
  const job = longJob(3)
  assert.throws(() => readReply(JSON.stringify({ steps: [{ title: 'x' }] }), { stage: 'joint' }, job), /uygulanabilir bir adım/)
  const read = (o, round = 2) => readReply(JSON.stringify(o), { stage: 'opinion', round, voice: 'V1' }, job)
  assert.throws(() => read({ summary: 'x' }), /yanıt alanı boş/)
  assert.equal(read({ answer: 'a' }).stance, 'partly')
  assert.equal(read({ answer: 'a', stance: 'yes' }).stance, 'partly')
  assert.equal(read({ answer: 'a', stance: 'agree' }).stance, 'agree')
  assert.equal(read({ answer: 'a', stance: 'agree', objections: [{ to: 'V1', text: 'me' }] }).stance, 'partly')
  assert.deepEqual(read({ answer: 'a', stance: 'disagree', objections: [{ to: 'V1', text: 'x' }, null, { to: 'V2' }] }).objections, [{ text: 'x' }])
  assert.equal(read({ answer: 'a', stance: 'agree' }, 1).stance, '')
  assert.equal(latest(job).length, 0)
})

// Voice of opus with a second connection of the same model on another subscription.
function twins(c, others = ['astra']) {
  const roster = c.roster.bind(c)
  c.roster = (p) => {
    const all = roster(p)
    const opus = { ...all.find((a) => a.id === 'opus'), enabled: true }
    return [...all.filter((a) => others.includes(a.id)), opus, { ...opus, id: 'grok', pool: 'cursor' }]
  }
}
for (const code of ['quota', 'auth', 'timeout', 'provider'])
  test('after ' + code + ' the second connection answers in the same round', async (t) => {
    const { c, trace } = room(
      t,
      ({ call, agent: a }) => {
        if (call.stage === 'opinion' && a.id === 'opus') throw new OfficeError(code, 'Own seat failed', until())
      },
      { members: ['astra', 'opus'], boss: 'astra' },
    )
    twins(c)
    const j = await finish(c, c.newRun({ request: 'Plan it' }))
    assert.equal(j.status, 'review')
    const first = trace.filter((r) => r.call.round === 1 && r.call.voice !== 'V1').map((r) => r.agent.id)
    assert.deepEqual(first, ['opus', 'grok'])
    assert.equal(j.discuss.absent.filter((a) => a.round === 1).length, 0)
    assert.ok(j.used <= j.rules.maxCalls)
    assert.equal(j.rules.maxCalls, 6, 'a backup never raises the agreed limit')
  })
test('a backup is tried once, only inside the agreed calls and never for an unusable answer', async (t) => {
  // Both connections fail: one voice fewer, the first reason is kept.
  const both = room(
    t,
    ({ call, agent: a }) => {
      if (call.round === 1 && ['opus', 'grok'].includes(a.id)) throw new OfficeError('timeout', 'Slow ' + a.id)
    },
    { members: ['astra', 'mistral', 'opus'], boss: 'astra' },
  )
  twins(both.c, ['astra', 'mistral'])
  const j = await finish(both.c, both.c.newRun({ request: 'Plan it' }))
  assert.equal(j.status, 'review')
  assert.deepEqual(j.discuss.absent.map((a) => [a.round, a.reason]), [[1, 'Slow opus']])
  // The one spare call is gone after round 1, so round 2 has no second try.
  const late = room(
    t,
    ({ call, agent: a }) => {
      if (call.stage === 'opinion' && a.id === 'opus') throw new OfficeError('timeout', 'Slow')
    },
    { members: ['astra', 'mistral', 'opus'], boss: 'astra' },
  )
  twins(late.c, ['astra', 'mistral'])
  const k = await finish(late.c, late.c.newRun({ request: 'Plan it' }))
  assert.equal(k.status, 'review')
  assert.ok(k.used <= 8 && k.rules.maxCalls === 8)
  const bad = room(
    t,
    ({ call, agent: a }) => {
      if (call.round === 1 && a.id === 'opus') return { text: 'no JSON at all', usage: { in: 1, out: 1 } }
    },
    { members: ['astra', 'mistral', 'opus'], boss: 'astra' },
  )
  twins(bad.c, ['astra', 'mistral'])
  await finish(bad.c, bad.c.newRun({ request: 'Plan it' }))
  assert.ok(!bad.trace.some((r) => r.call.round === 1 && r.agent.id === 'grok'))
})

// Pauses in round 2, changes the model of one seat and goes on with the new team.
async function changed(t, seat, model, members = FOUR) {
  const box = {}
  let held = true
  const { c, trace, start } = room(
    t,
    ({ call, job, signal }) => {
      if (!held || call.round !== 2) return
      return new Promise((_, no) => {
        signal.addEventListener('abort', () => no(new OfficeError('cancelled', 'x')), { once: true })
        if (!box.sent) {
          box.sent = true
          setTimeout(() => box.c.command({ id: job.id, op: 'pause' }), 20)
        }
      })
    },
    { members },
  )
  box.c = c
  const id = start()
  assert.equal((await finish(c, id)).status, 'paused')
  held = false
  trace.length = 0
  c.settings({ overrides: { [seat]: { model } } })
  return { c, id, trace }
}
test('after a change of model one model never speaks as two voices', async (t) => {
  const { c, id, trace } = await changed(t, 'sonnet', agent('opus').model, ['astra', 'opus', 'sonnet', 'grok'])
  c.command({ id, op: 'resume', updateTeam: true })
  const j = await finish(c, id)
  assert.equal(j.status, 'review')
  const gone = j.discuss.voices.find((v) => v.seats[0] === 'sonnet')
  const asked = trace.filter((r) => r.call.stage === 'opinion')
  assert.equal(asked.length, 3)
  assert.ok(!asked.some((r) => r.call.voice === gone.id))
  assert.equal(new Set(asked.map((r) => contributorIdentity(r.agent))).size, 3)
  for (const r of asked) assert.equal(r.agent.id, seatOf(j, r.call.voice))
  assert.deepEqual(j.discuss.absent.map((a) => [a.voice, a.round, a.reason]), [[gone.id, 2, 'modeli değişti ya da ekipten çıktı']])
  assert.equal(j.discuss.ended, 'rounds', 'an old position is not an agreement')
  // The plan names the model that gave the opinion, not the one on the seat now.
  assert.ok(j.final.answer.includes(displayModel({ model: gone.model }, { compact: true })))
})
test('a paused discussion does not go on with fewer than two of its models', async (t) => {
  const { c, id } = await changed(t, 'opus', 'claude-other-model', ['astra', 'opus'])
  assert.throws(() => c.command({ id, op: 'resume', updateTeam: true }), /Tartışma için en az iki farklı model seç/)
  assert.equal(c.getJob(id).status, 'paused')
})

test('the last call always belongs to the plan', async (t) => {
  let open = false
  const { c, trace, start } = room(t, ({ call }) => {
    if (!open && call.voice !== 'V1') throw new OfficeError('quota', 'Full', until())
  })
  const id = start()
  assert.equal((await finish(c, id)).status, 'waiting')
  open = true
  c.book.sleeps = {}
  // It wakes by itself: nobody raises the limit.
  const j = c.getJob(id)
  c.waiting.delete(id)
  c.enqueue(j)
  const done = await finish(c, id)
  assert.equal(done.status, 'review')
  assert.equal(done.used, 10)
  assert.equal(done.rules.maxCalls, 10)
  assert.equal(trace.at(-1).call.stage, 'joint')
  assert.equal(keys(trace, 2).length, 2)
  assert.deepEqual(done.discuss.absent.map((a) => [a.round, a.reason]), [
    [2, 'çağrı hakkı kalmadı'],
    [2, 'çağrı hakkı kalmadı'],
  ])
})
test('with one opinion and no call left it stops at the limit and the owner can go on', async (t) => {
  let open = false
  const { c, start } = room(t, ({ call }) => {
    if (!open && call.voice !== 'V1') throw new OfficeError('quota', 'Full', until())
  })
  const id = start()
  for (let n = 0; n < 4 && (await finish(c, id)).status === 'waiting'; n++) {
    c.book.sleeps = {}
    const j = c.getJob(id)
    c.waiting.delete(id)
    c.enqueue(j)
  }
  const j = await finish(c, id)
  assert.equal(j.status, 'limit')
  assert.ok(j.used < j.rules.maxCalls)
  open = true
  c.book.sleeps = {}
  c.command({ id, op: 'resume' })
  assert.equal((await finish(c, id)).status, 'review')
})

test('a long plan keeps every step title, the decisions, the open points and the questions', () => {
  const job = longJob(3)
  job.steers = []
  job.final = {
    at: 5,
    steps: Array.from({ length: 8 }, (_, i) => ({ title: 'STEP-' + i, brief: 'b'.repeat(825), who: '' })),
    decisions: [{ text: 'DECISION-1', why: 'w'.repeat(5000) }],
    risks: ['RISK-1'],
    disagreements: [{ text: 'OPEN-1', held: [] }],
    questions: ['QUESTION-1'],
  }
  const said = 'a'.repeat(2000)
  const { text } = basePlan(job, said)
  assert.ok(Buffer.byteLength(text) <= PLAN_BYTES)
  for (const s of [...job.final.steps.map((x) => x.title), 'DECISION-1', 'RISK-1', 'OPEN-1', 'QUESTION-1', said])
    assert.ok(text.includes(s), s.slice(0, 20))
  assert.equal(text.split('b'.repeat(825)).length, 9, 'every step keeps its brief')
  assert.match(text, /Reason: w+…/)
  assert.match(text, /\(plan shortened: the steps above are complete\)/)
  // A plan that fits goes on word for word.
  job.final.decisions[0].why = 'w'
  assert.doesNotMatch(basePlan(job, said).text, /shortened|…/)
  // Too much for any shortening: what is missing is said, and every step still stays.
  const many = (name, n) => Array.from({ length: n }, (_, i) => name + i + ' ' + 'ş'.repeat(390))
  Object.assign(job.final, {
    steps: Array.from({ length: 12 }, (_, i) => ({ title: 'STEP-' + i + ' ' + 'ş'.repeat(100), brief: 'ş'.repeat(1200), who: 's1' })),
    decisions: many('D', 12).map((x) => ({ text: x, why: x })),
    risks: many('R', 10),
    disagreements: many('O', 40).map((x) => ({ text: x, held: [] })),
    questions: many('Q', 8),
  })
  job.steers = Array.from({ length: 5 }, () => ({ at: 1, text: 'ı'.repeat(800) }))
  const huge = carryPlan(job, said)
  assert.equal(huge.tooLong, true)
  for (const s of job.final.steps) assert.ok(huge.base.text.includes(s.title + ': ' + s.brief), 'no step is cut')
  // The same side notes beside steps that fit: steps whole, what is missing named.
  job.final.steps = job.final.steps.map((s) => ({ ...s, brief: 'ş'.repeat(400) }))
  const wide = carryPlan(job, said)
  assert.equal(wide.tooLong, false)
  assert.equal(wide.shortened, true)
  for (const s of job.final.steps) assert.ok(wide.base.text.includes(s.title + ': ' + s.brief))
  assert.ok(wide.base.text.includes(said) && wide.base.text.includes(job.steers[4].text))
  const extra = wide.base.text.slice(wide.base.text.indexOf('\nDecisions:'), wide.base.text.indexOf("\nOwner's answers"))
  assert.ok(Buffer.byteLength(extra) <= 3001, String(Buffer.byteLength(extra)))
  assert.match(extra, /\(plan shortened: the steps above are complete; left out: [^)]*Open disagreements \d+[^)]*\)$/)
  for (const title of ['Decisions', 'Risks', 'Open disagreements', 'Questions to the owner']) assert.ok(extra.includes('\n' + title + ':\n- '), title)
})

test('a plan too long for one job is refused before anything starts', async (t) => {
  const { c, trace, j, stamp } = await begin(t)
  const saved = c.getJob(j.id)
  const steps = saved.final.steps
  saved.final.steps = Array.from({ length: 12 }, (_, i) => ({ title: 'S' + i, brief: 'ş'.repeat(1200), who: '' }))
  c.persist(saved)
  trace.length = 0
  assert.throws(() => c.startPlan({ id: j.id, stamp, mode: 'smart' }), /sığmıyor/)
  assert.equal(c.getJob(j.id).startedJob, undefined)
  assert.equal(c.repo.startedFrom(j.projectId, j.id), null)
  assert.equal(trace.length, 0)
  saved.final.steps = steps
  c.persist(saved)
  assert.ok(c.startPlan({ id: j.id, stamp, mode: 'smart' }))
})
test('a revision of work started from a plan keeps the plan and the answers', async (t) => {
  const { c, trace, j, stamp } = await begin(t)
  const id = c.startPlan({ id: j.id, stamp, mode: 'pair', answers: 'Call it storage' })
  const work = await finish(c, id)
  assert.equal(work.status, 'review')
  c.updateProject({ rules: { pair: true } })
  trace.length = 0
  const next = await c.dispatch('revise', { id, request: 'Shorten the names' })
  const again = await finish(c, next)
  assert.equal(again.revisionOf.id, id)
  assert.equal(again.basePlan.inherited, true)
  assert.ok(trace.length >= 2)
  for (const r of trace) {
    assert.match(r.prompt, /Call it storage/, r.call.stage)
    assert.match(r.prompt, /the request wins/, r.call.stage)
  }
  // Only the started job counts as the start of the plan.
  assert.equal(c.repo.startedFrom(j.projectId, j.id), id)
  c.command({ id, op: 'accept' })
  await c.dispatch('forget', { id })
  assert.equal(c.repo.startedFrom(j.projectId, j.id), null)
})
test('after the started job is deleted the plan can be started again', async (t) => {
  const { c, j, stamp } = await begin(t)
  const id = await c.dispatch('startPlan', { id: j.id, stamp, mode: 'solo' })
  await finish(c, id)
  await c.dispatch('select', { job: j.id })
  assert.equal(c.state().job.startedJob, id)
  // Deleting other work leaves the link alone.
  c.updateProject({ direct: true })
  const other = c.newRun({ request: 'Something else' })
  await finish(c, other)
  await c.dispatch('forget', { id: other })
  assert.equal(c.getJob(j.id).startedJob, id)
  await c.dispatch('forget', { id })
  await c.dispatch('select', { job: j.id })
  assert.equal(c.state().job.startedJob, undefined)
  assert.equal(c.getJob(j.id).status, 'done')
  const next = await c.dispatch('startPlan', { id: j.id, stamp, mode: 'solo' })
  assert.equal((await finish(c, next)).status, 'done')
  assert.equal(c.getJob(j.id).startedJob, next)
})
test('the started job keeps the answer-only choice and the notes the owner approved', async (t) => {
  const { c, trace } = room(t)
  const write = (text) => {
    const m = loadMemory(c.repo, c.project().id)
    return c.dispatch('memory', {
      projectId: c.project().id,
      version: m.version,
      action: 'save',
      kind: 'preference',
      pinned: true,
      enabled: true,
      text,
    })
  }
  await write('Tables are named in English')
  const m = c.state().memory
  assert.equal(m.notes.length, 1)
  const j = await finish(
    c,
    c.newRun({
      request: 'Plan the storage change',
      projectId: c.project().id,
      useNotes: true,
      memoryVersion: m.version,
      previewNotes: m.notes.map((n) => n.id),
      answerOnly: true,
    }),
  )
  assert.equal(j.noteRefs.length, 1)
  // A later note was never shown with this request.
  await write('A later note')
  trace.length = 0
  const work = await finish(c, c.startPlan({ id: j.id, stamp: planStamp(j), mode: 'solo' }))
  assert.equal(work.answerDelivery, true)
  assert.deepEqual(work.noteRefs, j.noteRefs)
  assert.match(trace[0].prompt, /Tables are named in English/)
  assert.doesNotMatch(trace[0].prompt, /A later note/)
})
