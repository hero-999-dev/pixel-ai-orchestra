import { test } from 'node:test'
import assert from 'node:assert/strict'
import { finish, office } from './helpers.mjs'
import { estimateCalls, normalizeRules, rules } from '../lib/catalog.mjs'
import { OfficeError } from '../lib/capacity.mjs'
import { planStamp } from '../lib/discuss.mjs'
import { turned } from '../lib/protocol.mjs'
import { renderReport } from '../lib/workspace.mjs'
import { noticeFor } from '../lib/notice.mjs'

// docs/karar-PAO-75A.md. Four models on four different subscriptions; opus manages.
const FOUR = ['astra', 'opus', 'mistral', 'grok']
const json = (o) => ({ text: JSON.stringify(o), usage: { in: 40, out: 20 } })
const option = (name) => ({
  title: name,
  summary: 'About ' + name,
  steps: [{ title: name + ' step', brief: 'Do ' + name, who: 'opus' }],
  risks: [name + ' risk'],
})
const objects = { stance: 'object', objections: [{ to: 'V1', text: 'no' }] }
// `votes`: voice → id, or an Error to throw. `own` may replace any other answer.
function room(t, { votes = {}, own = () => undefined, over = {} } = {}) {
  const trace = []
  const turn = async (req) => {
    trace.push(req)
    const { stage, voice, round } = req.call
    const given = await own(req)
    if (given) return json(given)
    if (stage === 'opinion')
      return json({ summary: 's', answer: 'POS-' + voice, risks: [], questions: [], ...(round > 1 ? objects : {}) })
    if (stage === 'options')
      return json({ summary: 'Two ways', options: [option('Alpha'), option('Beta'), option('Gamma')], disagreements: [], questions: ['Which name?'] })
    if (stage === 'ballot') {
      const v = votes[voice] ?? 'O1'
      if (v instanceof Error) throw v
      return json({ choice: v, answer: 'WHY-' + voice })
    }
    if (stage === 'joint')
      return json({ summary: 'Plan', decisions: [], steps: [{ title: 'Only step', brief: 'b', who: '' }], risks: [], disagreements: [], questions: [] })
    return json({ summary: 'ok', answer: 'ok', files: [] })
  }
  const c = office(t, { turn })
  c.updateProject({ mode: 'live', members: FOUR, boss: 'opus', rules: { discuss: true, discussEnd: 'vote', ...over } })
  const start = (o = {}) => c.newRun({ request: 'Plan the storage change', callsOK: 14, ...o })
  return { c, trace, start }
}
const stages = (trace, stage) => trace.filter((r) => r.call.stage === stage)

test('the setting: planning is the default, anything unknown is planning, a vote costs one call per voice', () => {
  assert.equal(rules.discussEnd, 'plan')
  assert.equal(normalizeRules({ ...rules, discussEnd: 'vote' }).discussEnd, 'vote')
  assert.equal(normalizeRules({ ...rules, discussEnd: 'x' }).discussEnd, 'plan')
  const calls = (discussEnd) => estimateCalls({ ...rules, discuss: true, discussRounds: 2, discussEnd }, false, 4)
  assert.deepEqual([calls('plan'), calls('vote')], [9, 13])
})

test('planning still makes no options and no ballots', async (t) => {
  const { trace, c, start } = room(t, { over: { discussEnd: 'plan' } })
  const j = await finish(c, start({ callsOK: 9 }))
  assert.equal(j.status, 'review')
  assert.equal(j.final.vote, undefined)
  assert.equal(j.discuss.vote, undefined)
  assert.equal(stages(trace, 'joint').length, 1)
  assert.equal(stages(trace, 'options').length + stages(trace, 'ballot').length, 0)
})

test('the manager writes the options, every voice votes once, the app counts', async (t) => {
  const { trace, c, start } = room(t, { votes: { V1: 'O2', V2: 'o2', V3: 'O1', V4: 'none' } })
  const j = await finish(c, start())
  assert.equal(j.status, 'review')
  assert.equal(j.used, 13)
  assert.deepEqual(stages(trace, 'options').map((r) => r.agent.id), ['opus'])
  assert.equal(stages(trace, 'joint').length, 0)
  const ballots = stages(trace, 'ballot')
  assert.deepEqual(ballots.map((r) => r.call.voice).sort(), ['V1', 'V2', 'V3', 'V4'])
  // Secret: no ballot is in the prompt of another one.
  for (const r of ballots) assert.doesNotMatch(r.prompt, /WHY-/)
  // Rule 4: the first option is not the same for everybody.
  const first = ballots.map((r) => ['Alpha', 'Beta', 'Gamma'].sort((a, b) => r.prompt.indexOf('About ' + a) - r.prompt.indexOf('About ' + b))[0])
  assert.ok(new Set(first).size > 1, first.join())
  const { vote } = j.final
  assert.deepEqual(vote.counts, [{ id: 'O1', votes: 1 }, { id: 'O2', votes: 2 }, { id: 'O3', votes: 0 }])
  assert.equal(vote.winner, 'O2')
  assert.equal(vote.ballots.find((b) => b.voice === 'V4').choice, '')
  assert.equal(j.final.steps[0].title, 'Beta step')
  assert.deepEqual(j.final.questions, ['Which name?'])
  assert.match(j.final.answer, /Beta/)
  const chips = c.getJob(j.id).events.filter((e) => e.type === 'message' && e.stage === 'ballot')
  assert.deepEqual(Object.fromEntries(chips.map((e) => [e.voice, e.chosen])), { V1: 'Beta', V2: 'Beta', V3: 'Alpha', V4: '' })
  const html = renderReport(j)
  for (const part of ['WHY-V1', 'Alpha step', 'Gamma step']) assert.ok(html.includes(part), part)
})

test('options are turned, never lost', () => {
  const list = ['a', 'b', 'c']
  assert.deepEqual([0, 1, 2, 3].map((n) => turned(list, n).join('')), ['abc', 'bca', 'cab', 'abc'])
})

for (const [name, votes] of [
  ['a tie', { V1: 'O1', V2: 'O2', V3: 'O1', V4: 'O2' }],
  ['only abstentions', { V1: 'none', V2: 'none', V3: 'none', V4: 'none' }],
])
  test(name + ' has no winner; the owner has to name the option', async (t) => {
    const { trace, c, start } = room(t, { votes })
    const j = await finish(c, start())
    assert.equal(j.status, 'review')
    assert.equal(j.final.vote.winner, '')
    assert.deepEqual(j.final.steps, [])
    for (const o of ['Alpha', 'Beta', 'Gamma']) assert.match(j.final.answer, new RegExp(o + ' step'))
    const go = (more) => c.startPlan({ id: j.id, stamp: planStamp(j), mode: 'solo', ...more })
    assert.throws(() => go(), /Başlatılacak seçeneği seç/)
    assert.throws(() => go({ option: 'O9' }), /Başlatılacak seçeneği seç/)
    assert.equal(c.getJob(j.id).status, 'review')
    trace.length = 0
    const work = await finish(c, go({ option: 'O3' }))
    assert.equal(work.discuss, undefined)
    assert.match(trace[0].prompt, /Gamma step/)
    assert.match(trace[0].prompt, /Team vote/)
    assert.doesNotMatch(trace[0].prompt, /Alpha step/)
  })

test('the owner may start another option than the winner', async (t) => {
  const { trace, c, start } = room(t)
  const j = await finish(c, start())
  assert.equal(j.final.vote.winner, 'O1')
  assert.throws(() => c.startPlan({ id: j.id, stamp: planStamp(j), mode: 'solo' }), /Başlatılacak seçeneği seç/)
  trace.length = 0
  await finish(c, c.startPlan({ id: j.id, stamp: planStamp(j), mode: 'solo', option: 'O2' }))
  assert.match(trace[0].prompt, /Beta step/)
  assert.doesNotMatch(trace[0].prompt, /Alpha step/)
})

test('everybody agrees early: one shared plan, no vote', async (t) => {
  const { trace, c, start } = room(t, {
    over: { discussRounds: 3 },
    own: ({ call }) =>
      call.stage === 'opinion' && call.round > 1 && { summary: 's', answer: 'same', stance: 'agree', objections: [], risks: [], questions: [] },
  })
  const j = await finish(c, start({ callsOK: 17 }))
  assert.equal(j.status, 'review')
  assert.equal(j.final.vote, undefined)
  assert.equal(stages(trace, 'joint').length, 1)
  assert.equal(stages(trace, 'ballot').length, 0)
  assert.ok(c.getJob(j.id).events.some((e) => /Oylamaya gerek kalmadı/.test(e.text || '')))
})

test('an absent voter is named and does not stop the vote; one ballot is not a vote', async (t) => {
  const gone = () => new OfficeError('timeout', 'Too slow')
  const some = room(t, { votes: { V3: gone(), V4: 'O2' } })
  const j = await finish(some.c, some.start())
  assert.equal(j.status, 'review')
  assert.equal(j.final.vote.ballots.length, 3)
  assert.equal(j.final.vote.winner, 'O1')
  assert.match(j.final.answer, /Oy vermeyenler[\s\S]*Too slow/)
  const votes = { V1: gone(), V3: gone(), V4: gone() }
  const few = room(t, { votes })
  const id = few.start()
  const stopped = await finish(few.c, id)
  assert.equal(stopped.status, 'blocked')
  assert.match(stopped.problem, /en az iki oy gerekli/)
  assert.ok(stopped.answers.options)
})

test('one option, two with one name and an unknown choice are not accepted', async (t) => {
  for (const options of [[option('Alpha')], [option('Alpha'), option('ALPHA')]]) {
    const { c, start } = room(t, { own: ({ call }) => call.stage === 'options' && { summary: 's', options } })
    const j = await finish(c, start())
    assert.notEqual(j.status, 'review')
    assert.equal(j.answers.options, undefined)
  }
  const { c, start } = room(t, { votes: { V1: 'O7' } })
  const j = await finish(c, start())
  assert.equal(j.final.vote.ballots.some((b) => b.voice === 'V1'), false)
})

test('the notice says what the vote gave', async (t) => {
  const { c, start } = room(t, { votes: { V1: 'O1', V2: 'O2', V3: 'O1', V4: 'O2' } })
  const j = await finish(c, start())
  assert.match(JSON.stringify(noticeFor(j)), /kazanan çıkmadı|seçim senin/)
})
