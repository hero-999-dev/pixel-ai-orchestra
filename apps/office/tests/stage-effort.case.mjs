// docs/karar-PAO-25A.md: effort per stage. No real model: fake workers
// (fixture), pure command builders and source checks only (rule 10).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { office, finish, temp, fixture, agent } from './helpers.mjs'
import { normalizeRules, rules, cast } from '../lib/catalog.mjs'
import { cliCommand } from '../lib/runner.mjs'
import {
  stageEffort,
  stageCeiling,
  stageEffortNote,
  ownEffort,
  VERIFIED_LOWER,
  EFFORT_ORDER,
} from '../lib/stage-effort.mjs'
import english from '../lib/en.mjs'
import { hostedVariant } from '../lib/model-labels.mjs'
// The level written in a hosted id, '' when there is none on the scale.
const hostedEffort = (m) => (EFFORT_ORDER.includes(hostedVariant(m).effort) ? hostedVariant(m).effort : '')

const STAGES = ['chat', 'plan', 'branch', 'review', 'reply', 'vote', 'final', 'quality', 'repair']
const seat = (pool, model, effort) => ({ id: 'x', name: 'X', pool, model, effort, enabled: true })
const claude = (effort = 'high') => seat('claude', 'claude-opus-5-5', effort)
const args = (a) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'px-office-test-se-'))
  try {
    return cliCommand(a, 'p', [], dir).args
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

function liveOffice(t, stageEffort, turns) {
  const c = office(t, {
    turn: async (r) => {
      turns.push({ stage: r.call.stage, agent: r.agent, seat: r.job.team.find((a) => a.id === r.agent.id), prompt: r.prompt })
      return fixture(r)
    },
  })
  c.add(temp(t))
  c.updateProject({ mode: 'live', rules: stageEffort === undefined ? {} : { stageEffort } })
  return c
}
const run = async (t, mode) => {
  const turns = []
  const c = liveOffice(t, mode, turns)
  const j = await finish(c, c.newRun({ request: 'Sayaç ekle' }))
  return { c, j, turns }
}
const notes = (j) => j.events.filter((e) => e.type === 'note' && e.effortStage)

// ---------- rule 1 ----------
test('rule 1: the level is the lower of the worker level and the stage ceiling, never above the worker', () => {
  assert.equal(stageEffort(claude('high'), 'plan', 'balanced').effort, 'low')
  assert.equal(stageEffort(claude('max'), 'final', 'balanced').effort, 'medium')
  for (const own of EFFORT_ORDER)
    for (const stage of STAGES) {
      const r = stageEffort(claude(own), stage, 'lean')
      assert.ok(EFFORT_ORDER.indexOf(r.effort) <= EFFORT_ORDER.indexOf(own), own + '/' + stage)
    }
  // A worker already below the ceiling keeps its own level and its own object.
  const low = claude('low')
  assert.equal(stageEffort(low, 'final', 'balanced').agent, low)
  assert.equal(stageEffort(low, 'final', 'balanced').lowered, false)
  // '' is the CLI's own setting: unknown and untouched, except a known pool default.
  const vibe = seat('mistral', 'mistral-large-4-0-3', '')
  assert.equal(stageEffort(vibe, 'plan', 'balanced').agent, vibe)
  assert.equal(ownEffort(claude('')), 'medium')
  assert.equal(stageEffort(claude(''), 'plan', 'balanced').effort, 'low')
  // Levels outside the ordered scale are never guessed.
  for (const odd of ['none', 'minimal', 'ultra'])
    assert.equal(stageEffort(seat('codex', 'm', odd), 'plan', 'balanced', { m: { options: ['low', odd], default: 'low' } }).lowered, false)
})

// ---------- rule 2 ----------
test('rule 2: stageEffort is off | balanced | lean, balanced by default, with the stage table', () => {
  assert.equal(rules.stageEffort, 'balanced')
  assert.equal(normalizeRules({}).stageEffort, 'balanced')
  for (const ok of ['off', 'balanced', 'lean']) assert.equal(normalizeRules({ stageEffort: ok }).stageEffort, ok)
  for (const bad of ['', 'Lean', 'high', 1, true, null, {}]) assert.equal(normalizeRules({ stageEffort: bad }).stageEffort, 'balanced')
  const table = (mode) => Object.fromEntries(STAGES.map((s) => [s, stageCeiling(mode, s)]))
  const balanced = { chat: '', plan: 'low', branch: '', review: 'medium', reply: 'medium', vote: 'low', final: 'medium', quality: 'medium', repair: '' } // PAO-30A kural 5
  assert.deepEqual(table('balanced'), balanced)
  assert.deepEqual(table('lean'), { ...balanced, quality: 'medium' })
  assert.deepEqual(table('off'), Object.fromEntries(STAGES.map((s) => [s, ''])))
  assert.deepEqual(table(undefined), balanced)
  // off: the same seat object reaches the process, so the command line is unchanged.
  for (const a of [claude('max'), seat('mistral', 'glm-5-3', 'max'), seat('google', 'gemini-4-neon-high', 'high')])
    for (const stage of STAGES) {
      const r = stageEffort(a, stage, 'off')
      assert.equal(r.agent, a)
      assert.deepEqual(args(r.agent), args(a))
    }
  assert.ok(args(stageEffort(claude('high'), 'plan', 'balanced').agent).join(' ').includes('--effort low'))
  assert.ok(args(stageEffort(claude('high'), 'branch', 'balanced').agent).join(' ').includes('--effort high'))
})
test('rule 2: off runs every stage at the worker level; balanced lowers plan and vote in a real job', async (t) => {
  const off = await run(t, 'off')
  assert.ok(off.turns.every((x) => x.agent === x.seat || (x.agent.effort === x.seat.effort && x.agent.model === x.seat.model)))
  assert.equal(notes(off.j).length, 0)
  const bal = await run(t, undefined)
  assert.equal(bal.j.rules.stageEffort, 'balanced')
  const plan = bal.turns.find((x) => x.stage === 'plan')
  const expected = stageEffort(plan.seat, 'plan', 'balanced')
  assert.equal(plan.agent.effort, expected.effort)
  assert.equal(plan.agent.model, expected.agent.model)
  // Some plan or vote turn of the default team is really lowered.
  assert.ok(bal.turns.some((x) => ['plan', 'vote'].includes(x.stage) && x.agent !== x.seat && x.agent.effort === 'low'))
  for (const x of bal.turns) {
    const cap = stageCeiling('balanced', x.stage)
    const own = ownEffort(x.seat)
    if (!cap || EFFORT_ORDER.indexOf(own) <= EFFORT_ORDER.indexOf(cap)) assert.equal(x.agent, x.seat, x.stage)
  }
})

// ---------- rule 3 ----------
test('rule 3: the independent quality check keeps its level in risky work, balanced and lean cap it at medium', () => {
  for (const a of [claude('max'), seat('google', 'gemini-4-neon-xhigh', 'xhigh'), seat('mistral', 'glm-5-3', 'max')]) {
    // PAO-30A kural 5: yalnız riskli işte düşürülmez.
    assert.equal(stageEffort(a, 'quality', 'balanced', {}, { risk: true }).agent, a)
    assert.equal(stageEffort(a, 'quality', 'off').agent, a)
  }
  assert.equal(stageEffort(claude('max'), 'quality', 'lean').effort, 'medium')
  assert.equal(stageEffort(claude('max'), 'quality', 'balanced').effort, 'medium') // PAO-30A kural 5
})

// ---------- rule 4 ----------
test('rule 4: only an accepted level; else the nearest accepted level below; else the worker level', () => {
  // GLM has no medium: a medium ceiling becomes low.
  const glm = stageEffort(seat('mistral', 'glm-5-3', 'high'), 'final', 'balanced')
  assert.deepEqual([glm.effort, glm.lowered], ['low', true])
  assert.ok(args(glm.agent).join(' ').includes('--thinking low'))
  assert.equal(stageEffort(seat('mistral', 'mistral-large-4-0-3', 'high'), 'final', 'balanced').effort, 'medium')
  // Codex: only the levels its model cache reports; without them nothing is sent.
  const codex = seat('codex', 'gpt-x', 'high')
  assert.equal(stageEffort(codex, 'final', 'balanced', { 'gpt-x': { options: ['low', 'high'], default: 'high' } }).effort, 'low')
  assert.equal(stageEffort(codex, 'final', 'balanced', {}).agent, codex)
  assert.equal(stageEffort(codex, 'final', 'balanced', { 'gpt-x': { options: ['high', 'xhigh'], default: 'high' } }).agent, codex)
  // A Claude model outside the native list accepts no known level.
  const custom = seat('claude', 'claude-custom', 'high')
  assert.equal(stageEffort(custom, 'plan', 'balanced').agent, custom)
  // API pools take no level.
  const api = seat('anthropicApi', 'claude-opus-5-5', 'high')
  assert.equal(stageEffort(api, 'plan', 'balanced').agent, api)
})

// ---------- rule 5 ----------
test('rule 5: Google lowers only to ids verified with the real CLI; Cursor, Grok and fast variants stay as they are and the record says so', () => {
  assert.deepEqual(Object.keys(VERIFIED_LOWER).sort(), ['cursor', 'google', 'grok'])
  assert.deepEqual(VERIFIED_LOWER.cursor, {})
  assert.deepEqual(VERIFIED_LOWER.grok, {})
  for (const levels of Object.values(VERIFIED_LOWER.google)) assert.deepEqual([...levels], ['low', 'medium'])
  // Verified: the process gets the lower id, the seat itself is not changed.
  const neon = seat('google', 'gemini-4-neon-high', 'high')
  const plan = stageEffort(neon, 'plan', 'balanced')
  assert.deepEqual([plan.agent.model, plan.effort, plan.from, plan.lowered, plan.unverified], ['gemini-4-neon-low', 'low', 'high', true, false])
  assert.equal(neon.model, 'gemini-4-neon-high')
  assert.equal(stageEffort(neon, 'final', 'balanced').agent.model, 'gemini-4-neon-medium')
  assert.equal(stageEffort(neon, 'quality', 'balanced').agent.model, 'gemini-4-neon-medium') // PAO-30A kural 5
  assert.equal(stageEffort(neon, 'quality', 'lean').agent.model, 'gemini-4-neon-medium')
  assert.equal(stageEffort(neon, 'plan', 'off').agent, neon)
  assert.equal(stageEffort(seat('google', 'claude-opus-5-5-high', 'high'), 'review', 'balanced').agent.model, 'claude-opus-5-5-medium')
  // Never raised: a medium seat is not moved by a medium cap.
  const mid = seat('google', 'gemini-4-neon-medium', 'medium')
  assert.equal(stageEffort(mid, 'final', 'balanced').agent, mid)
  const highs = cast.filter((x) => x.pool === 'google' && hostedEffort(x.model) === 'high' && !/-fast$/.test(x.model))
  assert.ok(highs.length > 0)
  for (const a of highs) assert.equal(stageEffort(a, 'plan', 'balanced').lowered, true, a.model)
  for (const a of [
    seat('google', 'gemini-4-neon-high-fast', 'high'),
    seat('google', 'gemini-9-unknown-high', 'high'),
    seat('cursor', 'claude-opus-5-5-xhigh', 'xhigh'),
    seat('cursor', 'grok-4.7-medium', 'medium'),
  ]) {
    const r = stageEffort(a, 'plan', 'balanced')
    assert.equal(r.agent, a)
    assert.equal(r.effort, r.from)
    assert.equal(r.unverified, true)
    assert.deepEqual(args(r.agent), args(a))
    assert.match(stageEffortNote('plan', r, 'X'), /doğrulanmış daha düşük düzey yok/)
  }
  // Grok CLI has no level in its id: unknown, untouched, nothing to report.
  const grok = seat('grok', '', '')
  assert.deepEqual([stageEffort(grok, 'plan', 'balanced').agent, stageEffort(grok, 'plan', 'balanced').unverified], [grok, false])
})

// ---------- rule 6 ----------
test('rule 6: the used level is written to the call record', async (t) => {
  const { c, j, turns } = await run(t, undefined)
  const attempts = c.ledger.attempts(j.id)
  assert.equal(attempts.length, turns.length)
  const lowered = turns.filter((x) => x.agent !== x.seat)
  assert.ok(lowered.length > 0)
  for (const a of attempts) {
    const x = turns.find((y) => y.stage === a.stage && y.agent.id === a.agent)
    assert.equal(a.effort || '', x.agent.effort || '', a.stage)
  }
  // The stored route keeps the seat (display metadata), not the capped copy.
  if (j.final?.route) assert.equal(j.final.route.model, j.team.find((a) => a.id === j.final.agent)?.model)
})

// ---------- rule 7 ----------
test('rule 7: one note line per stage, only when the level was lowered', async (t) => {
  const { j, turns } = await run(t, undefined)
  const lowered = new Set(turns.filter((x) => x.agent !== x.seat).map((x) => x.stage))
  const n = notes(j)
  assert.ok(lowered.size > 0)
  // PAO-25C item 5: exactly one line per stage.
  assert.equal(new Set(n.map((e) => e.effortStage)).size, n.length)
  for (const s of lowered) assert.ok(n.some((e) => e.effortStage === s && e.effortWorkers.some((w) => w.lowered)), s)
  for (const e of n) {
    assert.match(e.text, /^Aşamaya göre düşünme · /)
    assert.equal(new Set(e.effortWorkers.map((w) => w.id)).size, e.effortWorkers.length)
    if (e.effortWorkers.length === 1 && e.effortWorkers[0].lowered) assert.match(e.text, /^Aşamaya göre düşünme · .+ · \w+ → \w+$/)
  }
  assert.equal(stageEffortNote('plan', stageEffort(claude('low'), 'plan', 'balanced')), '')
})

// ---------- rule 8 ----------
test('rule 8: routing, call count, prompts and voting do not change', async (t) => {
  const off = await run(t, 'off')
  const bal = await run(t, 'lean')
  const route = (r) => r.turns.map((x) => x.stage + '/' + x.seat.id).sort()
  assert.deepEqual(route(bal), route(off))
  // Each run has its own temporary folder name and clock; nothing else may differ.
  const text = (r) => r.turns.map((x) => x.stage + '/' + x.seat.id + '/' + x.prompt.replace(/px-office-test-\w+/g, 'P').replace(/"at":\d+/g, '"at":0')).sort()
  assert.deepEqual(text(bal), text(off))
  for (const k of ['status', 'used']) assert.deepEqual(bal.j[k], off.j[k], k)
  assert.equal(bal.j.ballots.length, off.j.ballots.length)
  assert.deepEqual({ ...bal.j.rules, stageEffort: 'off' }, off.j.rules)
  // next-step.mjs knows nothing of this rule.
  assert.ok(!fs.readFileSync(new URL('../lib/next-step.mjs', import.meta.url), 'utf8').includes('stageEffort'))
})

// ---------- rule 9 ----------
test('rule 9: one project setting with three choices, Turkish and English', () => {
  const ui = fs.readFileSync(new URL('../renderer/team.jsx', import.meta.url), 'utf8')
  assert.match(ui, /patch\('stageEffort', e\.target\.value\)/)
  for (const v of ['off', 'balanced', 'lean']) assert.ok(ui.includes(`<option value="${v}">`), v)
  assert.equal(english['Aşamaya göre düşünme'], 'Effort by stage')
  assert.equal(english['Kapalı'], 'Off')
  assert.equal(english['Dengeli'], 'Balanced')
  assert.equal(english['Tutumlu'], 'Lean')
})

// ---------- rule 10 ----------
test('rule 10: the default seats run through fake workers only', async (t) => {
  const { turns } = await run(t, undefined)
  assert.ok(turns.length > 0)
  assert.ok(agent('opus').pool === 'claude')
})

// ---------- PAO-25C: every key stays on the seat ----------
const NOW = 1_800_000_000_000
const neonSeat = { id: 'neon', name: 'Neon', pool: 'google', model: 'gemini-4-neon-high', effort: 'high' }
const lowCall = (over = {}) => ({
  id: 't1', run: 'r1', project: 'p', mode: 'live', stage: 'final', agent: 'neon', pool: 'google',
  model: 'gemini-4-neon-high', effort: 'low', seatEffort: 'high', at: NOW - 60000, finished: NOW - 1000,
  outcome: 'ok', allocations: [], meter: { source: 'reported', total: 100, effective: 'gemini-4-neon-low' }, ...over,
})

test('PAO-25C 1: a lowered final call still matches its delivery signals', async () => {
  const { buildProfiles, routeProfile } = await import('../lib/performance.mjs')
  const id = JSON.stringify(['google', 'gemini-4-neon-high', 'high'])
  const record = { job: 'r1', domain: 'code', rows: [{ id, stage: 'final', approved: 1, accepted: 1 }] }
  const p = buildProfiles([lowCall()], [record], 'p', NOW)
  const r = routeProfile(p, neonSeat)
  assert.ok(r)
  assert.equal(r.calls, 1)
  assert.equal(r.approved, 1)
  assert.equal(r.accepted, 1)
  assert.equal(p.routes.size, 1)
})

test('PAO-25C 2: the forecast reads the seat and passes the model levels', () => {
  const src = fs.readFileSync(new URL('../lib/forecast.mjs', import.meta.url), 'utf8')
  assert.match(src, /capabilities: source\.capabilities/)
  assert.match(src, /const agent = req\.job\.team\.find\(\(a\) => a\.id === req\.agent\.id\) \|\| req\.agent/)
})

test('PAO-25C 3: analysis and recent performance keep one row per seat', async () => {
  const { runUsage, csvReport } = await import('../lib/analytics.mjs')
  const { sameRoute } = await import('../lib/efficiency.mjs')
  const normal = lowCall({ id: 't2', stage: 'branch', effort: 'high', seatEffort: undefined, meter: { source: 'reported', total: 50, effective: 'gemini-4-neon-high' } })
  const calls = [lowCall(), normal]
  const ledger = { rows: () => calls, bounds: () => ({ first: NOW - 60000, last: NOW - 1000 }), checks: undefined }
  const usage = runUsage(ledger, { id: 'r1', mode: 'live', rules: {} })
  assert.equal(usage.models.length, 1)
  assert.equal(usage.models[0].model, 'gemini-4-neon-high')
  assert.equal(usage.models[0].effort, 'high')
  assert.ok(sameRoute(lowCall(), neonSeat))
  assert.ok(sameRoute(normal, neonSeat))
  const csv = csvReport(ledger, [{ id: 'p', name: 'P' }], { run: 'r1', period: 'all' }, NOW)
  const text = typeof csv === 'string' ? csv : csv.text || csv.body || JSON.stringify(csv)
  const cells = (l) => l.replace(/^\uFEFF/, '').split(',').map((c) => c.replace(/^"|"$/g, ''))
  const lines = text.trim().split(/\r?\n/)
  const head = cells(lines[0])
  const row = lines.map(cells).find((r) => r[head.indexOf('stage')] === 'final')
  assert.ok(row, text)
  assert.equal(row[head.indexOf('effort')], 'low')
  assert.equal(row[head.indexOf('model')], 'gemini-4-neon-high')
})

test('PAO-25C 4: an unknown or empty Vibe model id accepts no guessed level', async () => {
  const { acceptedEfforts } = await import('../lib/stage-effort.mjs')
  const { levelsFor, MISTRAL_LEVELS } = await import('../lib/catalog.mjs')
  for (const model of ['', 'devstral-x', undefined]) {
    const a = seat('mistral', model, 'high')
    assert.deepEqual(acceptedEfforts(a), [])
    assert.equal(stageEffort(a, 'plan', 'balanced').agent, a)
  }
  assert.deepEqual(acceptedEfforts(seat('mistral', 'glm-5-3', 'high')), ['low', 'high', 'max'])
  // The settings screen keeps its own answer.
  assert.deepEqual(levelsFor('mistral', 'devstral-x').options, [...MISTRAL_LEVELS.other])
  for (const id of ['mistral-5-0-flash', 'mistral-5', 'mistral-large-5-0'])
    assert.deepEqual(levelsFor('mistral', id).options, ['low', 'high', 'max'], id)
})

test('PAO-25C 5: several workers of one stage share one note line', async () => {
  const { noteStageEffort } = await import('../lib/workflow.mjs')
  const j = { events: [] }
  noteStageEffort(j, 'plan', 'neon', 'k1', { lowered: true, unverified: false, from: 'high', effort: 'low' }, 'Neon')
  noteStageEffort(j, 'plan', 'opus', 'k2', { lowered: true, unverified: false, from: 'high', effort: 'medium' }, 'Opus')
  noteStageEffort(j, 'plan', 'grok', 'k3', { lowered: false, unverified: true, from: 'medium', effort: 'medium' }, 'Grok')
  noteStageEffort(j, 'plan', 'neon', 'k4', { lowered: true, unverified: false, from: 'high', effort: 'low' }, 'Neon')
  noteStageEffort(j, 'plan', 'x', 'k5', { lowered: false, unverified: false, from: 'low', effort: 'low' }, 'X')
  assert.equal(j.events.length, 1)
  assert.match(j.events[0].text, /^Aşamaya göre düşünme · .+ · Neon \S+ → \S+, Opus \S+ → \S+; Grok kendi düzeyinde kaldı/)
})
