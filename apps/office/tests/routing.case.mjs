import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agent, finish, office, opts, snap, windowOf } from './helpers.mjs'
import { cast, rules, modelIdentity, contributorIdentity, distinctModels } from '../lib/catalog.mjs'
import { rank, reserve } from '../lib/capacity.mjs'
import { benchmark, fitEvidence } from '../lib/benchmarks.mjs'
import { forecast } from '../lib/forecast.mjs'
import { displayModel, routeSnapshot, deskLabels } from '../lib/model-labels.mjs'

const now = Date.UTC(2026, 11, 20, 11)
const H = 3600000
test('desks disambiguate duplicate hosts without overwriting model IDs or a custom name', () => {
  const team = [agent('opus'), agent('googleOpus'), agent('cursorOpus')]
  const original = structuredClone(team)
  assert.deepEqual(
    team.map((a) => deskLabels(a, team).name),
    ['Opus · Claude', 'Opus · Google', 'Opus · Cursor'],
  )
  assert.equal(new Set(team.map((a) => deskLabels(a, team).restName)).size, 3)
  assert.equal(deskLabels({ ...team[1], alias: 'Desk 4' }, team).name, 'Desk 4')
  assert.equal(deskLabels(team[0], [team[0]]).name, 'Opus')
  assert.deepEqual(team, original)
})
// docs/karar-PAO-73A.md
test('PAO-73A: a resting label is the first word unless somebody in the team shares it', () => {
  const rest = (team) => team.map((a) => deskLabels(a, team).restName)
  const usual = cast.filter((a) => a.enabled)
  const short = usual.filter((a) => a.name !== deskLabels(a, usual).restName && !/ (C|G)$/.test(deskLabels(a, usual).restName))
  assert.deepEqual(short.map((a) => [a.name, deskLabels(a, usual).restName]), [['Mistral 4', 'Mistral'], ['GLM 5.3', 'GLM']])
  // The desk keeps the whole name.
  assert.equal(deskLabels(agent('mistral'), usual).name, 'Mistral 4')
  assert.deepEqual(rest([agent('mistral'), agent('apiMist')]), ['Mistral 4', 'Mistral API'])
  assert.deepEqual(rest([agent('mistral'), { ...agent('opus'), alias: 'mistral two' }]), ['Mistral 4', 'mistral two'])
  assert.equal(deskLabels({ ...agent('mistral'), alias: 'Desk 4' }, usual).restName, 'Desk 4')
  // Somebody taken off the team does not count.
  assert.equal(deskLabels(agent('mistral'), [agent('mistral'), { ...agent('apiMist'), enabled: false }]).restName, 'Mistral')
  const distinct = (labels, who) => assert.equal(new Set(labels).size, labels.length, who.map((a) => a.id) + ': ' + labels)
  // The usual seats, and the same seats with Opus moved to another version.
  for (const model of [agent('opus').model, 'claude-opus-5-6']) {
    const people = cast.map((a) => ({ ...agent(a.id), ...(a.id === 'opus' && { model }) }))
    distinct(rest(people), people)
    for (const a of people)
      for (const b of people) {
        if (a.id === b.id) continue
        const alone = deskLabels(a, [a]).restName
        // b on the bench: a keeps its label and b is told apart from it.
        const drawn = [{ ...a, bench: false }, { ...b, bench: true }]
        distinct([alone, deskLabels(b, drawn).restName], [a, b])
        // b taken off the team during a job.
        const off = { ...b, enabled: false }
        assert.equal(deskLabels(a, [a, off]).restName, alone)
        distinct([alone, deskLabels(off, [a, off]).restName], [a, b])
        for (const c of people) if (c.id !== a.id) distinct(rest(b.id === c.id ? [a, b] : [a, b, c]), [a, b, c])
      }
  }
})
test('a stored route includes just display metadata, with the original effort after a change of seats', async (t) => {
  const original = { ...agent('opus'), effort: 'medium', secret: 'should never leave', dir: 'private' }
  const captured = routeSnapshot(original)
  original.model = 'replacement'
  assert.equal(displayModel(captured), 'Opus 5.5 Medium')
  assert.doesNotMatch(JSON.stringify(captured), /private|secret|replacement/)
  const c = office(t)
  c.updateProject({
    members: ['neon', 'astra'],
    boss: 'neon',
    mode: 'demo',
    rules: { parts: 1, reviewers: 1, pair: true },
  })
  const completed = await finish(c, c.newRun({ request: 'Check labels' }))
  assert.equal(completed.status, 'review')
  assert.equal(displayModel(completed.final.route), 'Gemini 4 Neon High')
  assert.equal(
    displayModel(completed.events.find((e) => e.type === 'message' && e.stage === 'final').route),
    'Gemini 4 Neon High',
  )
  assert.ok(completed.files.some((f) => displayModel(f.route) === 'Gemini 4 Neon High'))
  assert.match(c.preview({ id: completed.id, kind: 'report' }).text, /Gemini 4 Neon High/)
})
const reading = (period, used, left, scope = 'all') =>
  windowOf(used, { period, scope, reset: now + left * H, observed: now - 1000 })
function context(used = 22) {
  const c = opts(now)
  c.snapshot = snap('google', reading('h5', used, 2, 'gemini'), reading('week', 6, 165, 'gemini'))
  Object.assign(c.snapshot.providers, snap('cursor', reading('month', 0, 360)).providers)
  return c
}
const sample = (ids = ['grok', 'neon']) => ({
  id: 'routing',
  projectId: 'site',
  boss: 'boss',
  direct: false,
  team: ids.map(agent),
  mode: 'live',
  rules: { ...rules, strict: true },
  attachments: [],
  request: 'Debug code',
  used: 0,
})
const work = { stage: 'branch' }
test('a healthy shorter allowance can take the main coding branch over an empty monthly plan', () => {
  const c = context()
  const j = sample()
  const ordered = rank(c, j, work)
  assert.equal(ordered[0].agent.id, 'neon')
  assert.equal(fitEvidence(agent('grok'), 'code').domain, 'code')
  assert.ok(benchmark(ordered[0].agent).cursor > benchmark(ordered[1].agent).cursor)
  assert.equal(rank(c, j, { ...work, force: 'grok' })[0].agent.id, 'grok')
  assert.equal(rank(c, sample(['neon', 'grok']), work)[0].agent.id, 'neon')
  j.rules.benchmarks = false
  assert.equal(rank(c, j, work)[0].agent.id, 'grok')
  assert.equal(c.book.calls.length, 0)
})
test('low remaining capacity, busy workers and a used-up quota take precedence over a stronger score', () => {
  const c = context(65),
    j = sample()
  assert.equal(rank(c, j, work)[0].agent.id, 'grok')
  const fresh = context()
  assert.equal(reserve(fresh, j, work).agent.id, 'neon')
  assert.equal(reserve(fresh, j, work).agent.id, 'grok')
  const exhausted = context(100)
  assert.equal(rank(exhausted, j, work).find((x) => x.agent.id === 'neon').q.ready, false)
  assert.throws(() => reserve(exhausted, j, { ...work, force: 'neon' }), { code: 'waiting' })
  assert.equal(exhausted.book.calls.length, 0)
})
test('remaining quota is monotonic for fixed time and score. Unknown benchmarks keep previous ranking', () => {
  const j = sample()
  let prev = Infinity
  for (let used = 0; used <= 100; used++) {
    const c = context(used)
    const row = rank(c, j, work).find((x) => x.agent.id === 'neon')
    assert.ok(row.score <= prev + 0.00001)
    assert.equal(row.q.ready, used < 100)
    prev = row.score
  }
  for (const a of j.team) a.model = 'unknown-' + a.id
  const c = context()
  const before = rank(c, j, work).map((x) => x.score)
  j.rules.benchmarks = false
  assert.deepEqual(
    rank(c, j, work).map((x) => x.score),
    before,
  )
})
test('provider and effort changes preserve voting identity without merging separate billing routes', () => {
  for (const [a, b] of [
    ['opus', 'googleOpus'],
    ['opus', 'cursorOpus'],
    ['astra', 'cursorAstra'],
    ['fable', 'cursorFable'],
  ]) {
    assert.notEqual(modelIdentity(agent(a)), modelIdentity(agent(b)))
    assert.equal(contributorIdentity(agent(a)), contributorIdentity(modelIdentity(agent(b))))
    assert.equal(distinctModels([agent(a), agent(b)]), 1)
  }
  assert.equal(distinctModels([agent('vibeGlm'), agent('mistral')]), 2)
  assert.equal(distinctModels([agent('vibeGlm'), { ...agent('glm'), model: 'glm-5.3' }]), 1)
  assert.equal(distinctModels([agent('astra'), { ...agent('cursorAstra'), model: 'gpt-6.2-astra-high' }]), 2)
})
test('a quota handoff can use an alternate host but that route cannot supply a second independent vote', async (t) => {
  const c = office(t, { snapshot: snap('claude', windowOf(100)) })
  c.updateProject({ members: ['opus', 'googleOpus'], boss: 'opus', mode: 'live', direct: false })
  assert.throws(() => c.newRun({ request: 'Review and vote' }), { code: 'setup' })
  c.updateProject({ direct: true })
  const j = await finish(c, c.newRun({ request: 'Use eligible host' }))
  assert.equal(j.status, 'done')
  assert.equal(j.final.agent, 'googleOpus')
  assert.ok(j.events.some((e) => e.type === 'handoff' && e.from === 'opus' && e.actor === 'googleOpus'))
  assert.deepEqual(
    c.book.calls.map((a) => a.pool),
    ['google'],
  )
})
test('concurrent reviewers cannot review a branch or cast two votes through sibling hosts', async (t) => {
  const c = office(t)
  c.updateProject({
    members: ['opus', 'googleOpus', 'cursorOpus', 'neon', 'astra'],
    boss: 'opus',
    mode: 'demo',
    rules: { parts: 3, reviewers: 3, parallel: 3, reviewAll: true, quality: true, maxCalls: 32 },
  })
  const j = await finish(c, c.newRun({ request: 'Audit each workstream', rehearseLimit: false }))
  assert.equal(j.status, 'review')
  assert.equal(j.ballots.length, 3)
  assert.equal(new Set(j.ballots.map((v) => contributorIdentity(v.sourceModel))).size, 3)
  for (const r of j.exchange.filter((x) => x.stage === 'review')) {
    assert.notEqual(
      contributorIdentity(r.sourceModel),
      contributorIdentity(j.team.find((a) => a.id === r.to)),
    )
  }
})
test('the automatic auditor avoids the workstream writers when a separate model is available', async () => {
  const c = context()
  Object.assign(
    c.snapshot.providers,
    snap('mistral', reading('month', 0, 240)).providers,
    snap('codex', reading('week', 18, 96)).providers,
  )
  const j = sample(['grok', 'neon', 'carbon', 'mistral', 'vibeGlm', 'sol', 'astra'])
  j.rules = { ...j.rules, parts: 2 }
  j.boss = 'sol'
  const plan = await forecast(j, j.team, c, { code: true }, now)
  assert.equal(plan.status, 'ready')
  const authors = plan.steps.filter((s) => ['branch', 'reply', 'final'].includes(s.stage)).map((s) => s.id)
  const reviewer = plan.steps.find((s) => s.stage === 'quality')
  assert.ok(reviewer)
  assert.ok(!authors.includes(reviewer.id))
  assert.ok(plan.groups.length >= 3)
  assert.equal(c.book.calls.length, 0)
})
