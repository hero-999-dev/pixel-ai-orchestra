// docs/karar-PAO-45A.md, "Düzeltme turu PAO-45A-2". Fake workers and a fake vibe
// program only: no real model and no real CLI is called.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { office, fixture, finish, temp, agent } from './helpers.mjs'
import { Workflow, roomForHeir, auditFits } from '../lib/workflow.mjs'
import { spentOf, ceilingFor } from '../lib/ceiling.mjs'
import { signals } from '../lib/performance.mjs'
import { realTurn } from '../lib/runner.mjs'
import { personLog } from '../lib/person.mjs'
import { OfficeError } from '../lib/capacity.mjs'
import { buildPrompt } from '../lib/protocol.mjs'

const BOTH = { tokens: true, time: true }
const here = fileURLToPath(new URL('../', import.meta.url))
const spent = (total) =>
  Object.assign(new OfficeError('budget', 'Token sınırı aşıldı'), {
    usage: { in: total - 5000, out: 5000, total, source: 'reported' },
  })

// The first ceilinged call is stopped unless the job is healthy.
function setup(t, o = {}) {
  const dir = temp(t),
    log = []
  let cuts = 0
  const c = office(t, {
    vibeFlags: BOTH,
    ...o.options,
    turn: async (req) => {
      const stage = req.call.stage
      const capped = !!req.bounds?.tokens
      log.push({ stage, id: req.agent.id, capped, prompt: req.prompt })
      if (o.turn) await o.turn(req, dir)
      if (capped && o.real) return realTurn(req, () => null)
      if (capped && !o.healthy && !cuts++) throw spent(405000)
      const usage = { in: 500, out: 200 }
      if (stage === 'quality')
        return { usage, text: JSON.stringify({ verdict: 'pass', answer: 'ok', checks: ['c'] }) }
      if (o.smart && stage === 'final')
        return { usage, text: JSON.stringify({ summary: 's', answer: 'a', files: [] }) }
      return fixture(req)
    },
  })
  c.add(dir)
  c.updateProject({
    mode: 'live',
    smart: !!o.smart,
    direct: false,
    members: o.members || ['vibeGlm', 'opus', 'neon'],
    boss: o.boss || 'opus',
    rules: { apiRouting: 'off', parts: 2, reviewers: 1, ...o.rules },
  })
  if (o.full) c.settings({ reachAll: 'full' })
  const start = () => c.newRun({ request: 'Yeni özellik ekle: sayaç' })
  return { c, dir, log, start, run: async () => finish(c, start()) }
}
const smartFull = { smart: true, full: true, members: ['vibeGlm', 'haiku'], boss: 'vibeGlm' }
const listed = (prompt) => JSON.parse(/"unfinishedFiles":\s*(\[[^\]]*\])/.exec(prompt)?.[1] || '[]')

// Asks the real rule about one call of a finished job, put back in flight.
async function judge(t) {
  const { c, run } = setup(t, { healthy: true, members: ['vibeGlm', 'opus', 'neon', 'haiku', 'googleOpus'] })
  const done = await run()
  assert.equal(done.status, 'review', done.problem)
  return ({ key, source, team, boss = 'opus', reviewers = 1, inflight = {}, reach, access: level = 'answer', lead }) => {
    const j = structuredClone(done)
    delete j.cut
    for (const k of Object.keys(j.answers)) if (k === key || k.startsWith('vote-')) delete j.answers[k]
    j.team = j.team.filter((a) => team.includes(a.id)).map((a) => ({ ...a, reach: reach?.[a.id] || 'answer' }))
    Object.assign(j, { boss, handoffs: {}, unavailable: {}, poolsOff: {}, lead })
    Object.assign(j.rules, { maxCalls: 96, reviewers })
    j.inflight = { [key]: { agent: 'vibeGlm', stage: source.stage, at: Date.now() }, ...inflight }
    const wf = new Workflow({
      context: () => ({ ...c.context(j.projectId), flags: BOTH }),
      save: () => {},
      root: c.project(j.projectId).dir,
    })
    const glm = j.team.find((a) => a.id === 'vibeGlm')
    const ctx = wf.ctx(j)
    const { call } = wf.choose(ctx, j, key, source, [])
    return wf.ceiling(ctx, j, key, source, call, glm, [], level).why
  }
}
const vote = { stage: 'vote', index: 0, group: 'vote-', choices: [{ id: 'a' }, { id: 'b' }] }

test('a vote is capped only when a model is left over for every vote still to come', async (t) => {
  const why = await judge(t)
  const ask = (o) => why({ key: 'vote-0', source: vote, ...o })
  assert.equal(ask({ team: ['vibeGlm', 'opus', 'neon'], reviewers: 2 }), '', 'this call is already in flight')
  assert.equal(ask({ team: ['vibeGlm', 'opus', 'neon'], reviewers: 3 }), 'heir')
  assert.equal(ask({ team: ['vibeGlm', 'opus', 'neon', 'haiku'], reviewers: 3 }), '')
  assert.equal(ask({ team: ['vibeGlm', 'opus', 'googleOpus'], reviewers: 2 }), 'heir', 'one model on two hosts')
  const begun = { 'vote-1': { agent: 'opus', stage: 'vote' } }
  assert.equal(ask({ team: ['vibeGlm', 'opus', 'neon'], reviewers: 2, inflight: begun }), '', 'the other vote has begun')
})

test('answers outside the plan pay for no planned stage', () => {
  const job = (answers, inflight, maxCalls = 9) => ({
    rules: { parts: 2, rounds: 0, reviewers: 1, quality: true, maxCalls },
    parts: [],
    used: 4,
    answers: Object.fromEntries(answers.map((k) => [k, {}])),
    inflight: Object.fromEntries(inflight.map((k) => [k, {}])),
  })
  // Six planned stages, three of them paid: three to come and one heir.
  const plan = ['plan', 'branch-0']
  assert.equal(roomForHeir(job(plan, ['branch-1'], 8)), true)
  assert.equal(roomForHeir(job(plan, ['branch-1'], 7)), false)
  for (const key of ['syntax', 'repair', 'fix', 'recheck']) {
    assert.equal(roomForHeir(job([...plan, key], ['branch-1'], 7)), false, key + ' finished')
    assert.equal(roomForHeir(job(plan, ['branch-1', key], 7)), false, key + ' in flight')
  }
  const all = ['plan', 'branch-0', 'branch-1', 'vote-0', 'final', 'quality', 'extra-1', 'extra-2']
  assert.equal(roomForHeir(job(all, [], 5)), true)
  assert.equal(roomForHeir(job(all, [], 4)), false, 'what is left never goes below zero')
})

test('full access is capped only when the first ready heir can really write', async (t) => {
  const why = await judge(t)
  const source = { stage: 'branch', index: 1 }
  const ask = (heir, level) =>
    why({ key: 'branch-1', source, team: ['vibeGlm', 'opus'], access: level, reach: { vibeGlm: 'full', opus: heir } })
  assert.equal(ask('full', 'full'), '')
  assert.equal(ask('read', 'full'), 'heir')
  assert.equal(ask('read', 'answer'), '', 'nothing half written to finish')
})

test('risky work is not cut when its only candidate is weak', async (t) => {
  const why = await judge(t)
  const lead = { status: 'done', load: 'risky', author: 'vibeGlm' }
  const ask = (team, more) => why({ key: 'final', source: { stage: 'final' }, team, boss: 'vibeGlm', lead, ...more })
  assert.equal(ask(['vibeGlm', 'haiku']), 'heir')
  assert.equal(ask(['vibeGlm', 'neon']), '')
  assert.equal(ask(['vibeGlm', 'haiku'], { boss: 'haiku' }), '', 'the manager may')
  assert.equal(ask(['vibeGlm', 'haiku'], { lead: undefined }), '', 'not risky')
})

test('files the change log could not keep are named to the heir, never quoted', async (t) => {
  const { c, log, run } = setup(t, {
    ...smartFull,
    turn: (req, dir) => {
      if (!req.bounds?.tokens) return
      fs.writeFileSync(path.join(dir, 'half.mjs'), 'export const half = 1\n')
      fs.writeFileSync(path.join(dir, 'lost.txt'), 'password = ornek-deger-77\n')
    },
  })
  const j = await run()
  assert.equal(j.status, 'review', j.problem)
  assert.deepEqual(j.cut.lost, { names: ['lost.txt'], unknown: false })
  const heir = log.find((x) => x.stage === 'final' && x.id === 'haiku')
  assert.deepEqual(listed(heir.prompt), ['half.mjs', 'lost.txt'])
  assert.doesNotMatch(heir.prompt, /not every file it touched/)
  for (const text of [JSON.stringify(j), JSON.stringify(c.book.calls), ...log.map((x) => x.prompt)])
    assert.ok(!text.includes('ornek-deger-77'))
  assert.ok(!JSON.stringify(c.book.calls).includes('lost.txt'), 'no file name in the ledger')
})

test('an incomplete record warns the heir in general, with at most 20 names', async (t) => {
  const { c, dir, run } = setup(t, { healthy: true })
  const done = await run()
  const wf = new Workflow({
    context: () => ({ ...c.context(done.projectId), flags: BOTH }),
    save: () => {},
    root: dir,
  })
  const source = { stage: 'final', force: 'opus' }
  const glm = done.team.find((a) => a.id === 'vibeGlm')
  const heir = (before, prepare) => {
    const j = structuredClone(done)
    delete j.answers.final
    j.files = []
    const lost = {}
    if (prepare) prepare(j, lost)
    else assert.equal(wf.wrote(j, glm, source, 'final', before, lost), true)
    wf.cutCall(j, 'final', glm, { id: 't', meter: { total: 9 }, ceiling: { tokens: 5 } }, lost)
    const { call } = wf.choose(wf.ctx(j), j, 'final', source, [])
    return { j, call, prompt: buildPrompt(j, call, j.team.find((a) => a.id === 'opus')) }
  }
  for (const [name, before] of [['truncated', { files: new Map(), truncated: true }], ['failed', null]]) {
    const { j, prompt } = heir(before)
    assert.equal(j.cut.lost.unknown, true, name)
    assert.match(prompt, /not every file it touched could be recorded/, name)
  }
  const names = (n, from = 'l') => Array.from({ length: n }, (_, i) => from + i + '.bin')
  const many = heir(null, (j, lost) => (lost.names = names(25)))
  assert.deepEqual(many.j.cut.lost, { names: names(20), unknown: true })
  assert.match(many.prompt, /not every file it touched/)
  // The two lists share the 20 places.
  const mixed = heir(null, (j, lost) => {
    j.files = names(15, 'h').map((name) => ({ id: name, name, content: 'x', interrupted: true, applied: 1, from: 'vibeGlm' }))
    lost.names = names(10)
  })
  assert.deepEqual(listed(mixed.prompt), [...names(15, 'h'), ...names(5)])
  assert.match(mixed.prompt, /not every file it touched/)
  const none = heir(null, () => {})
  assert.equal('lost' in none.j.cut, false)
  assert.doesNotMatch(none.prompt, /not every file it touched/)
})

test('a half file scores nobody; the heir gets the applied file and its test', () => {
  const glm = agent('vibeGlm'),
    opus = agent('opus')
  const file = (a, more) => ({ name: 'a.mjs', from: a.id, route: a, stage: 'final', applied: 1, ...more })
  const seen = (files) =>
    signals({
      request: 'Yeni özellik ekle',
      team: [glm, opus],
      final: { agent: 'opus', route: opus },
      files,
      test: { code: 0, at: 1 },
    })
  const sum = (out, a) =>
    out.rows
      .filter((r) => r.id.includes(a.model))
      .reduce((n, r) => [n[0] + r.proposed, n[1] + r.applied, n[2] + r.testsOk, n[3] + r.replaced], [0, 0, 0, 0])
  const out = seen([file(glm, { interrupted: true }), file(opus)])
  assert.deepEqual(sum(out, opus), [1, 1, 1, 0])
  assert.deepEqual(sum(out, glm), [0, 0, 0, 0])
  assert.deepEqual(sum(seen([file(glm, { interrupted: true })]), glm), [0, 0, 0, 0])
  assert.deepEqual(sum(seen([file(glm)]), glm), [1, 1, 1, 0], 'a finished file still counts')
})

test('calls far above the usual are counted over the whole ledger, once per change', async (t) => {
  const { buildSync } = await import('esbuild')
  const c = office(t),
    opus = c.roster(c.project()).find((a) => a.id === 'opus')
  let n = 0
  const add = (total, more) =>
    c.book.calls.push({
      id: 'call-' + ++n,
      run: 'r' + n,
      thread: 'r' + n,
      project: c.current,
      agent: opus.id,
      pool: opus.pool,
      model: opus.model,
      effort: opus.effort,
      stage: 'branch',
      mode: 'live',
      outcome: 'ok',
      busy: false,
      at: Date.now() - 9e6 + n * 1000,
      finished: Date.now() - 9e6 + n * 1000 + 500,
      meter: { source: 'reported', in: total, out: 0, cached: 0, total },
      ...more,
    })
  const store = () => c.ledger.committed(c.ledger.persist(c.book))
  add(500000)
  for (let i = 0; i < 200; i++) add(1000)
  store()
  const s = c.state()
  assert.ok(!JSON.stringify(s.book).includes('"call-1"'), 'the screen does not get the old call')
  assert.equal(s.unusual.opus, 1)
  const find = c.ledger.findRoute
  let reads = 0
  c.ledger.findRoute = { all: (...a) => (reads++, find.all(...a)) }
  c.state()
  assert.equal(reads, 0, 'counted once')
  add(600000)
  store()
  assert.equal(c.state().unusual.opus, 2, 'a new call is seen')
  assert.ok(reads > 0)

  const outfile = path.join(temp(t), 'unusual.cjs')
  const engine = path.resolve(
    process.env.PIXEL_POMO_ROOT || path.join(here, '../../../..', 'Pixel Pomo'),
    'Engine/app/web/office/scene.js',
  )
  buildSync({
    stdin: {
      contents: `import { renderToStaticMarkup } from 'react-dom/server'
        import { AppContext } from './renderer/common.jsx'
        import { Unusual } from './renderer/forecast.jsx'
        export { draw } from './tests/views.jsx'
        export const line = (s, agent) =>
          renderToStaticMarkup(<AppContext.Provider value={{ s }}><Unusual agent={agent} /></AppContext.Provider>)`,
      resolveDir: here,
      loader: 'jsx',
    },
    format: 'cjs',
    platform: 'node',
    bundle: true,
    target: 'node24',
    outfile,
    alias: { 'pomo-stage': engine },
    loader: { '.css': 'empty' },
    jsx: 'automatic',
    external: ['./pdf.min.mjs'],
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const { draw, line: drawn } = createRequire(import.meta.url)(outfile)
  c.updateProject({ members: ['opus', 'neon'], boss: 'opus' })
  const now = c.state()
  const plan = await c.dispatch('forecast')
  for (const [ui, line] of [
    ['tr', /Alışılmışın çok üstünde · 2 çağrı · tüm canlı kayıtlar/],
    ['en', /2 calls · all live records/],
  ]) {
    assert.match(draw('person', now, { id: 'opus', ui }), line)
    assert.match(draw('forecast', now, { plan, ui }), line)
  }
  // The seat editor passes a model or level that is only being picked.
  assert.match(drawn(now, opus), /unusual-usage/)
  assert.equal(drawn(now, { ...opus, model: 'claude-haiku-5-5' }), '')
  assert.equal(drawn(now, { ...opus, effort: 'baska' }), '')
})

// A small program named vibe. It keeps its arguments and ends like a stopped run.
const EXPORT = JSON.stringify({
  outcome: 'token_limit',
  steps: 7,
  usage: { input_tokens: 400000, output_tokens: 5000, cached_input_tokens: 100, total_tokens: 405000 },
  subagents: [{ usage: { input_tokens: 70, output_tokens: 30, total_tokens: 100 } }],
})
function fakeVibe(dir) {
  if (process.platform !== 'win32') {
    const bin = path.join(dir, 'vibe')
    fs.writeFileSync(
      bin,
      `#!${process.execPath}\nconst fs = require('node:fs'), a = process.argv.slice(2)\n` +
        `fs.writeFileSync(${JSON.stringify(path.join(dir, 'args.txt'))}, a.join('\\n'))\n` +
        `const out = a[a.indexOf('--output-dir') + 1]\nfs.mkdirSync(out, { recursive: true })\n` +
        `fs.writeFileSync(out + '/export.json', ${JSON.stringify(EXPORT)})\nconsole.log('half')\nprocess.exitCode = 3\n`,
      { mode: 0o755 },
    )
    return true
  }
  const csc = path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
  if (!fs.existsSync(csc)) return false
  const source = path.join(dir, 'vibe.cs')
  fs.writeFileSync(
    source,
    `using System; using System.IO;
class Vibe { static int Main(string[] a) {
  File.WriteAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "args.txt"), string.Join("\\n", a));
  string dir = a[Array.IndexOf(a, "--output-dir") + 1];
  Directory.CreateDirectory(dir);
  File.WriteAllText(Path.Combine(dir, "export.json"), @"${EXPORT.replaceAll('"', '""')}");
  Console.WriteLine("half"); return 3; } }`,
  )
  execFileSync(csc, ['/nologo', '/out:' + path.join(dir, 'vibe.exe'), source], { stdio: 'pipe' })
  return true
}
test('a real process gets the limits as flags; what it used survives a restart', async (t) => {
  const bin = temp(t)
  if (!fakeVibe(bin)) return t.skip('no C# compiler to build the fake vibe.exe')
  const folder = temp(t),
    old = process.env.PATH
  const { c, run } = setup(t, { real: true, options: { vibeFlags: BOTH, folder } })
  let j
  try {
    // Only the fake can be found while the job runs.
    process.env.PATH = bin
    j = await run()
  } finally {
    process.env.PATH = old
  }
  assert.equal(j.status, 'review', j.problem)
  const args = fs.readFileSync(path.join(bin, 'args.txt'), 'utf8').split('\n')
  assert.equal(args[args.indexOf('--max-tokens') + 1], '400000')
  assert.equal(args[args.indexOf('--time-limit') + 1], '880')
  const cut = c.book.calls.find((x) => x.outcome === 'budget')
  assert.ok(cut, 'token_limit is the budget error')
  assert.equal(cut.meter.total, 405000)
  assert.equal(cut.steps, 7)
  assert.equal(cut.sub.total, 100)
  assert.equal(j.cut.spent, 405100, 'sub-agents included')
  await c.close()
  const d = office(t, { folder })
  const stored = d.book.calls.find((x) => x.id === cut.id)
  const sub = { in: 70, out: 30, total: 100 }
  assert.deepEqual([stored.steps, stored.sub, stored.ceiling], [7, sub, cut.ceiling])
  const [row] = d.ledger.attempts(j.id).filter((x) => x.id === cut.id)
  assert.deepEqual([row.steps, row.sub.total], [7, 100])
  // The activity row of the stopped worker names the ceiling.
  const seat = personLog(d.getJob(j.id), 'vibeGlm', d.ledger.attempts(j.id))
  assert.equal(seat.rows.find((x) => x.ticket === cut.id && x.attempt).attempt.ceiling, 400000)
  const free = seat.rows.filter((x) => x.attempt && x.ticket !== cut.id)
  assert.ok(free.every((x) => !('ceiling' in x.attempt)))
})

test('sub-agent tokens count as spent and lift the ceiling', () => {
  assert.equal(spentOf({ meter: { total: 1000 }, sub: { total: 250 } }), 1250)
  assert.equal(spentOf({ meter: { total: 1000 } }), 1000)
  assert.equal(spentOf({ sub: { total: 250 } }), null)
  const glm = agent('vibeGlm')
  const calls = [1, 2, 3, 4, 5].map((at) => ({
    ...{ mode: 'live', outcome: 'ok', stage: 'branch', pool: glm.pool, model: glm.model, effort: glm.effort },
    at,
    finished: at,
    meter: { source: 'reported', total: 100000 },
    sub: { total: 100000 },
  }))
  assert.equal(ceilingFor(calls, glm, 'branch').tokens, 600000)
})

test('a cut gives a smart job one more call in both limits', async (t) => {
  const { c, start } = setup(t, smartFull)
  const id = start()
  const { rules, smart } = structuredClone(c.getJob(id))
  assert.ok(Number.isInteger(smart.ceiling))
  const j = await finish(c, id)
  assert.equal(j.cut?.key, 'final')
  assert.equal(j.smart.ceiling, smart.ceiling + 1)
  assert.equal(j.rules.maxCalls, rules.maxCalls + 1)
})

// The same delivery as in proof.case.mjs: these tests may replace the audit.
const SRC = [
  'export function clamp(value, min, max) {',
  "  if (![value, min, max].every(Number.isFinite)) throw new TypeError('finite')",
  "  if (min > max) throw new RangeError('order')",
  '  return Math.min(max, Math.max(min, value))',
  '}',
].join('\n')
const HEAD = "import { test, describe, it } from 'node:test'\nimport assert from 'node:assert/strict'\nimport { clamp } from './clamp.mjs'\n"
const GOOD =
  HEAD +
  [
    "describe('clamp', () => {",
    "  it('limits', () => { assert.equal(clamp(5, 0, 10), 5); assert.equal(clamp(-1, 0, 10), 0); assert.deepEqual([clamp(11, 0, 10)], [10]) })",
    "  it('equal bounds', () => assert.equal(clamp(3, 2, 2), 2))",
    '})',
    "test('errors', async (t) => {",
    "  await t.test('type', () => { for (const a of [[NaN, 0, 1], [0, NaN, 1], [0, 0, '1']]) assert.throws(() => clamp(...a), TypeError) })",
    "  await t.test('order', () => assert.throws(() => clamp(1, 3, 2), { name: 'RangeError' }))",
    '})',
  ].join('\n')
test('a half file or an incomplete record never lets tests replace the audit', async (t) => {
  const root = temp(t)
  const wf = new Workflow({
    context: () => ({}),
    save: () => {},
    root,
    localTest: { probe: () => true, fresh: () => true },
  })
  const code = (more) => ({ id: 1, name: 'a.mjs', content: 'export const a = 1\n', applied: 1, from: 'a', ...more })
  const job = (files, more) => ({
    id: 'j',
    mode: 'live',
    request: 'x',
    events: [],
    team: [],
    answers: {},
    rules: {},
    final: { agent: 'a' },
    smart: { kind: 'pair', risk: false, reasons: ['simple'] },
    checks: { auto: true, status: 'passed' },
    test: { auto: true, code: 0, at: 1, count: 3 },
    files,
    ...more,
  })
  assert.equal(wf.skipsQuality(job([code()])), true)
  assert.equal(wf.skipsQuality(job([code({ interrupted: true })])), false)
  assert.equal(wf.skipsQuality(job([code()], { unrecorded: true })), false)

  const proof = (file, more) =>
    wf.provesTests(
      job([{ id: 1, name: 'clamp.test.mjs', content: GOOD, ...file }], {
        request: 'clamp için birim testleri yaz. Tek dosya: clamp.test.mjs.\n\n' + SRC,
        smart: { kind: 'pair', risk: false, work: 'tests', reasons: ['simple'] },
        checks: undefined,
        test: undefined,
        ...more,
      }),
      new AbortController().signal,
    )
  assert.equal(await proof(), true)
  assert.equal(await proof({ interrupted: true }), false)
  assert.equal(await proof({}, { unrecorded: true }), false)
})

test('a file of an earlier call is not half finished', async (t) => {
  const { log, run } = setup(t, {
    full: true,
    rules: { parallel: 1 },
    turn: (req, dir) => {
      if (req.call.stage !== 'branch') return
      if (req.bounds?.tokens) fs.writeFileSync(path.join(dir, 'half.mjs'), 'export const half = 1\n')
      else if (req.call.index === 0) fs.writeFileSync(path.join(dir, 'early.mjs'), 'export const early = 1\n')
    },
  })
  const j = await run()
  assert.equal(j.status, 'review', j.problem)
  assert.equal(j.cut?.key, 'branch-1')
  const marks = Object.fromEntries(j.files.filter((f) => f.reach === 'full').map((f) => [f.name, !!f.interrupted]))
  assert.deepEqual(marks, { 'early.mjs': false, 'half.mjs': true })
  const i = log.findIndex((x) => x.capped)
  const heir = log.slice(i + 1).find((x) => x.stage === 'branch')
  assert.deepEqual(listed(heir.prompt), ['half.mjs'])
})

test('an audit of a stopped worker\'s file keeps its access to the disk', () => {
  const prepared = { partial: [], omitted: [], shortened: false }
  const job = (more) => ({
    files: [{ name: 'a.mjs', text: 'export const a = 1\n', by: 'vibeGlm', applied: 1, ...more }],
  })
  assert.equal(auditFits(job({}), prepared), true)
  assert.equal(auditFits(job({ interrupted: true }), prepared), false)
})
