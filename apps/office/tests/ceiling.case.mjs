// docs/karar-PAO-45A.md. Fake workers only: no real model and no real vibe is called.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { office, fixture, finish, temp, agent, access } from './helpers.mjs'
import { ceilingFor, unusualCalls, canCap } from '../lib/ceiling.mjs'
import { boundArgs, cliResponse, probeVibe, vibeFlags } from '../lib/runner.mjs'
import { buildProfiles } from '../lib/performance.mjs'
import { normalizeRules } from '../lib/catalog.mjs'
import { OfficeError } from '../lib/capacity.mjs'

const glm = agent('vibeGlm')
const LOW = 'Yeni özellik ekle: sayaç'
const BOTH = { tokens: true, time: true }
let clock = 0
const row = (total, more = {}) => ({
  mode: 'live',
  outcome: 'ok',
  stage: 'branch',
  pool: glm.pool,
  model: glm.model,
  effort: glm.effort,
  at: Date.now() - 86400000 + ++clock,
  finished: Date.now() - 86400000 + ++clock,
  meter: { source: 'reported', total, in: total, out: 0, cached: 0 },
  ...more,
})
const rows = (...sizes) => sizes.map((n) => row(n))
const spent = (total) =>
  Object.assign(new OfficeError('budget', 'Token sınırı aşıldı'), {
    usage: { in: total - 5000, out: 5000, total, source: 'reported' },
  })

// The first ceilinged call is stopped; everything else answers at once.
function setup(t, o = {}) {
  const dir = temp(t),
    log = []
  let cuts = 0
  const c = office(t, {
    vibeFlags: BOTH,
    ...o.options,
    turn: async (req) => {
      const stage = req.call.stage
      log.push({ stage, id: req.agent.id, bounds: req.bounds, has: 'bounds' in req, prompt: req.prompt })
      const usage = { in: 500, out: 200 }
      if (o.turn) await o.turn(req, dir, c)
      if (req.bounds?.tokens && !o.healthy && !cuts++) throw spent(405000)
      if (stage === 'quality')
        return { usage, text: JSON.stringify({ verdict: 'pass', answer: 'ok', checks: ['c'] }) }
      if (o.smart && stage === 'final')
        return { usage, text: JSON.stringify({ summary: 's', answer: 'a', files: [] }) }
      return fixture(req)
    },
  })
  c.add(dir)
  c.updateProject({
    mode: o.mode || 'live',
    smart: !!o.smart,
    direct: !!o.direct,
    members: o.members || ['vibeGlm', 'opus', 'neon'],
    boss: o.boss || 'opus',
    rules: { apiRouting: 'off', parts: 2, reviewers: 1, ...o.rules },
  })
  if (o.full) c.settings({ reachAll: 'full' })
  if (o.calls) c.book.calls.push(...o.calls)
  const run = async (more = {}) => finish(c, c.newRun({ request: LOW, ...more }))
  return { c, dir, log, run }
}
const vibe = (c) => c.book.calls.filter((x) => x.pool === 'mistral' && x.at > Date.now() - 3600000)
const capped = (log) => log.filter((x) => x.bounds?.tokens)

test('the ceiling: floor below five samples, then three times the trimmed largest', () => {
  assert.deepEqual(ceilingFor([], glm, 'branch'), { tokens: 400000, samples: 0, tripped: false })
  assert.deepEqual(ceilingFor(rows(9e5, 9e5, 9e5, 9e5), glm, 'branch'), {
    tokens: 400000,
    samples: 4,
    tripped: false,
  })
  // ceil(5 / 10) = 1 dropped.
  assert.equal(ceilingFor(rows(1, 2, 3, 200001, 5e6), glm, 'branch').tokens, 601000)
  // ceil(16 / 10) = 2 dropped.
  const sixteen = rows(...Array(13).fill(1000), 200000, 3e6, 4e6)
  assert.deepEqual(ceilingFor(sixteen, glm, 'branch'), { tokens: 600000, samples: 16, tripped: false })
  assert.equal(ceilingFor(rows(100, 100, 100, 100, 1e9), glm, 'branch').tokens, 400000, 'one giant is dropped')
  const stops = [...rows(1000, 1000, 1000, 1000), row(500000, { outcome: 'budget' }), row(700000)]
  assert.equal(ceilingFor(stops, glm, 'branch').tokens, 1500000, 'a stopped call is a sample')
  assert.equal(ceilingFor(rows(...Array(9).fill(9e6), ...Array(40).fill(1000)), glm, 'branch').samples, 40)
  for (const other of [
    { stage: 'final' },
    { mode: 'demo' },
    { outcome: 'timeout' },
    { model: 'x' },
    { meter: { source: 'estimated', total: 9e5 } },
  ])
    assert.equal(ceilingFor([...Array(6)].map(() => row(9e5, other)), glm, 'branch').samples, 0)
})
test('two stops in the last ten finished calls suspend the ceiling', () => {
  const stop = () => row(4e5, { outcome: 'budget' })
  assert.equal(ceilingFor([stop(), ...rows(1, 2, 3)], glm, 'branch').tripped, false)
  assert.equal(ceilingFor([stop(), stop(), ...rows(1, 2, 3)], glm, 'branch').tripped, true)
  assert.equal(ceilingFor([stop(), stop(), ...rows(1, 2, 3, 4, 5, 6, 7, 8, 9)], glm, 'branch').tripped, false)
})
test('only a team step of the Vibe pool can be stopped', () => {
  for (const stage of ['plan', 'branch', 'review', 'reply', 'vote', 'final', 'quality'])
    assert.equal(canCap(glm, { stage }, stage), true)
  for (const stage of ['chat', 'lead', 'fix', 'syntax', 'repair', 'recheck'])
    assert.equal(canCap(glm, { stage }, stage), false)
  assert.equal(canCap(glm, { stage: 'quality' }, 'recheck'), false)
  assert.equal(canCap(glm, { stage: 'final', single: true }, 'final'), false)
  assert.equal(canCap(glm, { stage: 'final', noRetry: true }, 'final'), false)
  assert.equal(canCap(agent('opus'), { stage: 'final' }, 'final'), false)
})
test('the project rule is on by default and can be switched off', () => {
  assert.equal(normalizeRules({}).callCeiling, true)
  assert.equal(normalizeRules({ callCeiling: false }).callCeiling, false)
})
test('arguments: each limit apart, time ends 20 seconds early and never below 30', () => {
  assert.deepEqual(boundArgs(undefined, 1000), [])
  assert.deepEqual(boundArgs({}, 1000), [])
  assert.deepEqual(boundArgs({ tokens: 400000 }), ['--max-tokens', '400000'])
  assert.deepEqual(boundArgs({ time: true }, 600999), ['--time-limit', '580'])
  assert.deepEqual(boundArgs({ time: true }), ['--time-limit', '880'])
  assert.deepEqual(boundArgs({ time: true }, 20000), ['--time-limit', '30'])
})
test('the probe reads --help once per file, each flag apart, and a broken one changes nothing', async (t) => {
  const dir = temp(t),
    spec = (name) => {
      const bin = path.join(dir, name)
      fs.writeFileSync(bin, name)
      return { bin, baseArgs: [] }
    }
  let asked = 0
  const says = (stdout, code = 0) => async (bin, args, o) => {
    asked++
    assert.deepEqual(args, ['--help'])
    assert.equal(o.timeout, 10000)
    return { code, stdout, stderr: '' }
  }
  const both = spec('both')
  assert.equal(vibeFlags(both), null)
  await probeVibe(says('--max-tokens N\n --time-limit S'), both)
  await probeVibe(says(''), both)
  assert.deepEqual(vibeFlags(both), BOTH)
  assert.equal(asked, 1)
  fs.writeFileSync(both.bin, 'another version')
  assert.equal(vibeFlags(both), null, 'a new program file is asked again')
  const one = spec('one')
  await probeVibe(says('--max-tokens-per-turn --time-limit'), one)
  assert.deepEqual(vibeFlags(one), { tokens: false, time: true })
  const bad = spec('bad')
  await probeVibe(says('--max-tokens', 2), bad)
  await probeVibe(async () => {
    throw new Error('timeout')
  }, bad)
  assert.equal(vibeFlags(bad), null)
  await probeVibe(says(''), null)
  assert.equal(vibeFlags(null), null)
})
test('an exported limit is read before the error and keeps its usage, steps and sub-agents', (t) => {
  const dir = temp(t)
  fs.mkdirSync(path.join(dir, 'meter'))
  const read = (data, bounds, code = 3) => {
    fs.writeFileSync(
      path.join(dir, 'meter', 'export.json'),
      JSON.stringify({
        usage: { input_tokens: 400000, output_tokens: 5000, cached_input_tokens: 390000, total_tokens: 405000 },
        steps: 12,
        subagents: [{ usage: { input_tokens: 70, output_tokens: 30, total_tokens: 100 } }],
        ...data,
      }),
    )
    return cliResponse(glm, { stdout: 'half', stderr: '', code }, dir, bounds)
  }
  const error = { message: 'rate limit 429 out of credits' }
  const all = { tokens: 400000, time: true }
  assert.throws(
    () => read({ outcome: 'token_limit', error }, all),
    (e) =>
      e.code === 'budget' &&
      e.usage.total === 405000 &&
      e.usage.steps === 12 &&
      e.usage.sub.total === 100 &&
      !e.reset,
  )
  assert.throws(() => read({ outcome: 'deadline', error }, all), (e) => e.code === 'timeout' && e.usage.total === 405000)
  assert.throws(() => read({ outcome: 'turn_limit' }, all), (e) => e.code === 'invalid')
  assert.throws(() => read({ outcome: 'token_limit' }), (e) => e.code === 'invalid', 'not a limit of this app')
  assert.equal(read({ outcome: 'finished' }, all, 0).text, 'half', 'past the ceiling but finished is a success')
})
test('a stopped branch is handed over once; the ticket, the job and the screen say what it spent', async (t) => {
  const { c, log, run } = setup(t)
  const j = await run()
  assert.equal(j.status, 'review', j.problem)
  assert.equal(capped(log).length, 1)
  assert.deepEqual(capped(log)[0].bounds, { tokens: 400000, time: true })
  const cut = c.book.calls.find((x) => x.outcome === 'budget')
  assert.equal(cut.meter.total, 405000)
  assert.equal(cut.reach, 'answer')
  assert.deepEqual(cut.ceiling, { tokens: 400000, samples: 0, enforced: true, why: '' })
  const { at, ...saved } = j.cut
  assert.ok(at)
  assert.deepEqual(saved, {
    key: 'branch-1',
    agent: 'vibeGlm',
    model: saved.model,
    ticket: cut.id,
    spent: 405000,
    ceiling: 400000,
  })
  assert.deepEqual(c.book.sleeps, {}, 'the pool stays open')
  assert.equal(j.poolsOff.mistral, undefined)
  assert.notEqual(j.answers['branch-1'].agent, 'vibeGlm')
  assert.ok(vibe(c).some((x) => x.id !== cut.id && x.ceiling?.why === 'cut'), 'the rest runs without a ceiling')
  assert.equal(j.rules.maxCalls, 24)
  const texts = j.events.map((e) => [e.type, e.text])
  const i = texts.findIndex(([type]) => type === 'warning')
  assert.deepEqual(texts[i], ['warning', 'Token sınırı aşıldı · en az 405.000 / 400.000'])
  assert.equal(texts.filter(([type]) => type === 'warning').length, 1)
  assert.equal(texts.slice(i + 1).find(([type]) => type !== 'warning')[0], 'handoff')
  assert.ok(j.events.some((e) => e.type === 'route' && e.why?.includes('Token sınırı 400.000')))
})
test('one ceiling at a time while three branches run together', async (t) => {
  const { c, log, run } = setup(t, {
    healthy: true,
    members: ['vibeGlm', 'mistral', 'opus'],
    rules: { parts: 3, parallel: 3 },
  })
  const j = await run()
  assert.equal(j.status, 'review', j.problem)
  const branches = c.book.calls.filter((x) => x.stage === 'branch' && x.ceiling)
  assert.equal(branches.length, 2)
  assert.deepEqual(branches.map((x) => x.ceiling.why).sort(), ['', 'active'])
  assert.equal(capped(log.filter((x) => x.stage === 'branch')).length, 1)
})
for (const [name, why, o] of [
  ['automatic handover is off', 'handoff', { rules: { autoHandoff: false } }],
  ['this vibe has no such flag', 'flag', { options: { vibeFlags: { tokens: false, time: true } } }],
  ['this vibe was never probed', 'flag', { options: { vibeFlags: null } }],
  ['two recent calls were stopped', 'history', { calls: [1, 2].map(() => row(4e5, { outcome: 'budget' })) }],
  ['there is no call left for an heir', 'calls', { rules: { maxCalls: 8 } }],
  ['full access has no audit after it', 'audit', { full: true, rules: { quality: false, parallel: 1, parts: 1 } }],
  ['only a paid API could take over', 'heir', { members: ['vibeGlm', 'apiClaude'], boss: 'vibeGlm', rules: { apiRouting: 'auto', apiLimit: 5 } }],
])
  test('no ceiling when ' + name, async (t) => {
    const { c, log, run } = setup(t, { healthy: true, ...o })
    await run()
    const seen = vibe(c).filter((x) => x.ceiling)
    assert.ok(seen.length, 'vibe worked')
    assert.ok(
      seen.some((x) => x.ceiling.why === why && !x.ceiling.enforced),
      JSON.stringify(seen.map((x) => [x.stage, x.reach, x.ceiling])),
    )
    if (!['audit', 'history'].includes(why)) assert.equal(capped(log).length, 0)
  })
test('a smart job gets the stopped call back; a half file is named, kept and audited', async (t) => {
  const { c, dir, log, run } = setup(t, {
    smart: true,
    full: true,
    // PAO-49A rule 7: GLM wrote the only file, so somebody else has to audit it.
    members: ['vibeGlm', 'haiku', 'sonnet'],
    boss: 'vibeGlm',
    turn: (req, dir) => {
      if (req.bounds?.tokens) fs.writeFileSync(path.join(dir, 'half.mjs'), 'export const half = 1\n')
    },
  })
  const id = c.newRun({ request: LOW })
  const before = c.getJob(id).rules.maxCalls
  const j = await finish(c, id)
  assert.equal(j.status, 'review', j.problem)
  assert.equal(j.cut?.key, 'final', JSON.stringify([log.map((x) => [x.stage, x.id]), c.book.calls.map((x) => x.ceiling)]))
  assert.equal(j.rules.maxCalls, before + 1)
  assert.equal(fs.readFileSync(path.join(dir, 'half.mjs'), 'utf8'), 'export const half = 1\n', 'not reverted')
  assert.deepEqual(j.files.map((f) => [f.name, f.interrupted]), [['half.mjs', true]])
  const [heir] = log.filter((x) => x.stage === 'final' && x.id !== 'vibeGlm')
  assert.match(heir.prompt, /unfinishedFiles/)
  assert.match(heir.prompt, /half\.mjs/)
  assert.match(heir.prompt, /is NOT valid/)
  const audit = log.find((x) => x.stage === 'quality')
  assert.ok(audit, 'the audit is not skipped')
  assert.match(audit.prompt, /half\.mjs/)
  assert.ok(audit.prompt.includes('export const half = 1'), 'the auditor reads it')
  assert.match(audit.prompt, /unfinishedFiles/)
  assert.ok(!JSON.stringify(c.book.calls.map((x) => x.ceiling)).includes('half'), 'no file name in the ledger')
})
test('without an heir the step waits, and a restart neither repeats the model nor caps again', async (t) => {
  const folder = temp(t)
  const only = () => Object.fromEntries(Object.keys(access()).map((k) => [k, { ready: k === 'mistral' }]))
  const { c, log, run } = setup(t, {
    options: { vibeFlags: BOTH, folder },
    turn: (req, dir, c) => {
      if (req.bounds?.tokens) c.connections = only()
    },
  })
  const j = await run()
  assert.ok(['waiting', 'blocked', 'paused'].includes(j.status), j.status)
  assert.equal(j.cut.key, 'branch-1')
  const last = log.at(-1)
  assert.ok(log.filter((x) => x.id === 'vibeGlm' && x.stage === 'branch').length === 1, last.stage)
  await c.close()
  const again = []
  const d = office(t, {
    folder,
    vibeFlags: BOTH,
    turn: async (req) => {
      again.push({ stage: req.call.stage, id: req.agent.id, bounds: req.bounds })
      return fixture(req)
    },
  })
  assert.deepEqual(d.getJob(j.id).cut, j.cut)
  if (!d.tasks.get(j.id)) d.command({ id: j.id, op: 'resume' })
  const done = await finish(d, j.id)
  assert.equal(done.status, 'review', done.problem)
  assert.notEqual(done.answers['branch-1'].agent, 'vibeGlm')
  assert.equal(capped(again).length, 0)
})
test('switched off, in an old job, in a rehearsal and in a chat nothing changes', async (t) => {
  const off = setup(t, { rules: { callCeiling: false } })
  await off.run()
  const old = setup(t, {
    turn: (req) => {
      if (req.call.stage === 'plan') delete old.c.getJob(req.job.id).rules.callCeiling
    },
  })
  await old.run()
  const demo = setup(t, { mode: 'demo' })
  await demo.run()
  const chat = setup(t, { direct: true, members: ['vibeGlm'], boss: 'vibeGlm' })
  await chat.run()
  for (const x of [off, old, demo, chat]) {
    assert.ok(x === demo || x.log.some((l) => l.id === 'vibeGlm'), 'vibe worked')
    assert.equal(x.c.book.calls.some((k) => k.ceiling), false)
    assert.equal(capped(x.log).length, 0)
  }
  for (const x of [off, old]) assert.equal(x.log.some((l) => l.has), false, 'exactly the old request')
  assert.ok(chat.log.every((l) => l.stage === 'chat'))
})
test('calls far above the usual are counted for any pool, without cached input', () => {
  const opus = agent('opus')
  const of = (n, meter, more) =>
    row(n, { pool: opus.pool, model: opus.model, effort: opus.effort, ...(meter ? { meter } : {}), ...more })
  const usual = Array.from({ length: 10 }, () => of(30000))
  const big = (more) => ({ source: 'reported', total: 200000, in: 190000, out: 10000, cached: 0, ...more })
  assert.equal(unusualCalls([...usual, of(0, big())], opus), 1)
  assert.equal(unusualCalls([...usual, of(0, big({ cached: 150000 }))], opus), 0, 'mostly cached')
  assert.equal(unusualCalls([...usual, of(0, big({ cached: undefined }))], opus), 0, 'a field is missing')
  assert.equal(unusualCalls([...usual, of(0, big({ cached: 190001 }))], opus), 0, 'impossible record')
  assert.equal(unusualCalls([of(100), of(100), of(100), of(0, big())], opus), 0, 'fewer than five')
  const small = Array.from({ length: 10 }, () => of(1000))
  assert.equal(unusualCalls([...small, of(59000)], opus), 0, 'below 60.000')
  assert.equal(unusualCalls([...small, of(61000)], opus), 1)
})
test('a stopped call does not lower the routing score', () => {
  const calls = (n, outcome) => [...Array(n)].map((_, i) => row(1000, { run: outcome + i, project: 'p', outcome }))
  const records = (list) => list.map((x) => ({ job: x.run, domain: 'code', rows: [] }))
  const base = calls(6, 'ok')
  const seen = (more) => {
    const all = [...base, ...more]
    return [...buildProfiles(all, records(all), 'p').routes.values()][0]
  }
  const track = (r) => Object.values(r.categories).map(({ eligible, points, faster, leaner }) => ({ eligible, points, faster, leaner }))
  const plain = track(seen([]))
  assert.equal(plain[0].eligible, 6)
  assert.deepEqual(track(seen(calls(6, 'budget'))), plain)
  assert.notDeepEqual(track(seen(calls(6, 'invalid'))), plain)
})
