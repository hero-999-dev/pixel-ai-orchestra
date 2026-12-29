import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import { after, agent, fixture, finish, office, program, temp } from './helpers.mjs'
import {
  ULTRACODE_PROBE,
  claudeStamp,
  claudeUltracode,
  cliCommand,
  cliResponse,
  cliTurn,
  reachCommand,
} from '../lib/runner.mjs'
import {
  ULTRA_BRIEF,
  ULTRA_ENV,
  ULTRA_LIMIT,
  ULTRA_READ_BRIEF,
  ULTRA_READ_LIMIT,
  ultraBlock,
  withUltracode,
} from '../lib/ultracode.mjs'
import { worktreeGuard } from '../lib/claude-hooks.mjs'
import { AUDIT_LIMIT } from '../lib/workflow.mjs'
import { levelsFor, withRoster } from '../lib/catalog.mjs'
import { effortLabel, EFFORTS } from '../lib/model-labels.mjs'
import { stageEffort } from '../lib/stage-effort.mjs'
import { captureMeter, runMeter } from '../lib/meter.mjs'
import { publicStream } from '../lib/visible.mjs'
import { LANGUAGES } from '../lib/i18n.mjs'

// docs/karar-PAO-70A.md: Ultracode is a level of the installed Claude CLI.
const can = withUltracode({}, true)
const opus = () => agent('opus')
const five = ['low', 'medium', 'high', 'xhigh', 'max']
const spec = { bin: 'claude-fake', baseArgs: ['shim.js'] }
const needsInput = 'Error: Input must be provided either through stdin or as a prompt argument when using --print'

test('the discovery asks without any prompt and reads three clear answers', async () => {
  const ask = async (reply) => {
    let seen
    const answer = await claudeUltracode(
      undefined,
      async (bin, args, options) => {
        seen = { bin, args, options }
        if (reply instanceof Error) throw reply
        return { code: 1, stdout: '', stderr: '', ...reply }
      },
      spec,
    )
    return { answer, seen }
  }
  const yes = await ask({ stderr: needsInput })
  assert.equal(yes.answer, 'yes')
  assert.equal(yes.seen.bin, 'claude-fake')
  assert.deepEqual(yes.seen.args, ['shim.js', ...ULTRACODE_PROBE])
  assert.equal(yes.seen.options.input, '')
  assert.equal(yes.seen.options.cwd, os.tmpdir())
  assert.ok(yes.seen.options.timeout <= 30000)
  const warning = "Warning: Unknown --effort value 'ultracode'"
  assert.equal((await ask({ stderr: warning + '\n' + needsInput })).answer, 'no')
  assert.equal((await ask({ stderr: 'Error: not logged in' })).answer, 'unknown')
  assert.equal((await ask({ code: 0, stdout: needsInput })).answer, 'unknown')
  assert.equal((await ask(new Error('timeout'))).answer, 'unknown')
  assert.equal(await claudeUltracode(undefined, () => assert.fail('nothing to ask'), null), 'unknown')
})

test('no argument of the discovery can be taken for a prompt', () => {
  // Every item is a switch or the value of the switch before it.
  const valued = ['--effort', '--setting-sources']
  ULTRACODE_PROBE.forEach((item, i) =>
    assert.ok(item.startsWith('-') || valued.includes(ULTRACODE_PROBE[i - 1]), 'stray argument ' + i),
  )
  assert.ok(!ULTRACODE_PROBE.includes('--model'))
  assert.throws(() => ULTRACODE_PROBE.push('hello'))
})

test('a real process receives an empty stdin that is closed', async (t) => {
  const dir = temp(t)
  const script = path.join(dir, 'fake.mjs')
  const dump = path.join(dir, 'dump.json')
  fs.writeFileSync(
    script,
    `import fs from 'node:fs'
const input = fs.readFileSync(0, 'utf8')
fs.writeFileSync(process.argv[2], JSON.stringify({ input, args: process.argv.slice(3) }))
console.error(${JSON.stringify(needsInput)})
process.exit(1)
`,
  )
  assert.equal(await claudeUltracode(undefined, undefined, { bin: process.execPath, baseArgs: [script, dump] }), 'yes')
  assert.deepEqual(JSON.parse(fs.readFileSync(dump, 'utf8')), { input: '', args: [...ULTRACODE_PROBE] })
  assert.ok(claudeStamp({ bin: script }))
  assert.equal(claudeStamp(null), '')
})

test('the level is last in the list, is named Ultracode and is never the default', () => {
  assert.equal(EFFORTS.at(-1), 'ultracode')
  assert.equal(effortLabel('ultracode'), 'Ultracode')
  assert.deepEqual(levelsFor('claude', opus().model), { options: five, default: 'medium' })
  assert.deepEqual(levelsFor('claude', opus().model, can), { options: [...five, 'ultracode'], default: 'medium' })
  assert.deepEqual(levelsFor('google', agent('gemini')?.model, can), levelsFor('google', agent('gemini')?.model))
  assert.ok(!levelsFor('cursor', 'claude-opus-5-6', can).options.includes('ultracode'))
  // Nobody is moved to it.
  for (const a of withRoster({}, [], can)) assert.notEqual(a.effort, 'ultracode', a.id)
})

test('the level survives a Codex refresh and a restart until the CLI denies it', async (t) => {
  const dir = temp(t)
  let answer = 'yes',
    asked = 0
  const options = {
    folder: dir,
    ultracode: async () => (asked++, answer),
  }
  const has = (c) => levelsFor('claude', opus().model, c.state().capabilities).options.includes('ultracode')
  const c = office(t, options)
  assert.equal(has(c), false)
  await c.readUltracode()
  assert.equal(has(c), true)
  await c.readUltracode()
  assert.equal(asked, 1, 'an answered program file is not asked again')
  c.useCodex({ models: [], capabilities: { 'gpt-test': { options: ['ultra'], default: 'ultra' } } })
  assert.equal(has(c), true)
  assert.deepEqual(levelsFor('codex', 'gpt-test', c.capabilities).options, ['ultra'])
  await c.close()

  answer = 'unknown'
  const again = office(t, options)
  assert.equal(has(again), true, 'remembered')
  for (let i = 0; i < 6; i++) await again.readUltracode()
  assert.equal(asked, 4, 'three tries, then only on request')
  await again.readUltracode(true)
  assert.equal(asked, 5)
  assert.equal(has(again), true, 'unknown is not a denial')
  answer = 'no'
  await again.readUltracode(true)
  assert.equal(has(again), false)
  await again.close()
  assert.equal(has(office(t, options)), false)
})

test('nothing is asked for a missing or switched-off Claude', async (t) => {
  let asked = 0
  const ultracode = async () => (asked++, 'yes')
  await office(t, { ultracode, connections: { claude: { ready: false } } }).readUltracode(true)
  const off = office(t, { ultracode })
  off.general.policies = { ...off.general.policies, claude: { off: true } }
  await off.readUltracode(true)
  await office(t, { ultracode, noLive: true }).readUltracode(true)
  assert.equal(asked, 0)
})

test('a chosen level stays with the seat on a CLI that lacks it', (t) => {
  const c = office(t)
  const set = (effort, extra = {}) => c.settings({ overrides: { opus: { effort, ...extra } } })
  const now = () => c.general.overrides.opus?.effort
  assert.throws(() => set('ultracode'))
  c.capabilities = can
  set('ultracode')
  assert.equal(now(), 'ultracode')
  c.capabilities = {}
  set('ultracode', { name: 'Opus' })
  assert.equal(now(), 'ultracode')
  assert.equal(withRoster({ opus: { effort: 'ultracode' } }).find((a) => a.id === 'opus').effort, 'ultracode')
  // Another connection never gets the level.
  assert.notEqual(withRoster({ astra: { effort: 'ultracode' } }).find((a) => a.id === 'astra').effort, 'ultracode')
})

test('a stage ceiling lowers it like max and never raises to it', () => {
  for (const stage of ['plan', 'vote', 'review', 'final', 'work']) {
    const from = (effort) => stageEffort({ ...opus(), effort }, stage, 'balanced', can)
    const max = from('max'),
      ultra = from('ultracode')
    assert.equal(ultra.lowered, max.lowered, stage)
    assert.equal(ultra.effort, max.lowered ? max.effort : 'ultracode', stage)
    assert.notEqual(from('high').effort, 'ultracode')
  }
})

test('the call runs at Medium when it cannot read or a full one may not write', () => {
  assert.equal(ultraBlock({ used: 'full', readOnly: false, capabilities: can }), '')
  assert.equal(ultraBlock({ used: 'full', readOnly: true, capabilities: can }), 'request')
  assert.equal(ultraBlock({ used: 'answer', readOnly: false, capabilities: can }), 'reach')
  for (const readOnly of [true, false]) assert.equal(ultraBlock({ used: 'read', readOnly, guarded: true, capabilities: can }), '')
  assert.equal(ultraBlock({ used: 'read', capabilities: can }), 'hooks')
  assert.equal(ultraBlock({ used: 'full', readOnly: false, capabilities: {} }), 'cli')
  for (const used of ['read', 'full']) assert.equal(ultraBlock({ used, short: true, guarded: true, capabilities: can }), 'short')
  const a = { ...opus(), effort: 'ultracode' }
  const effort = ({ args }) => args[args.indexOf('--effort') + 1]
  assert.equal(effort(cliCommand(a, 'x', [], '.')), 'medium')
  const run = (reach, ultra) => reachCommand(a, 'x', [], '.', true, { reach, root: os.tmpdir(), stage: 'work', ultra })
  assert.equal(effort(run('full', true)), 'ultracode')
  assert.equal(effort(run('full')), 'medium')
  assert.equal(effort(run('read', true)), 'ultracode')
  assert.equal(effort(run('read')), 'medium')
})

test('the other levels keep their arguments', () => {
  for (const effort of five) {
    const a = { ...opus(), effort }
    const scope = { reach: 'full', root: os.tmpdir(), stage: 'work' }
    const plain = reachCommand(a, 'x', [], '.', true, scope)
    assert.deepEqual(reachCommand(a, 'x', [], '.', true, { ...scope, ultra: true }), plain)
    assert.equal(plain.args[plain.args.indexOf('--effort') + 1], effort)
  }
})

const init = (tools = ['Read', 'Workflow']) => ({ type: 'system', subtype: 'init', tools })
const say = (text) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } })
const tasks = (...list) => ({ type: 'system', subtype: 'background_tasks_changed', tasks: list })
const flow = { task_id: 'w1', task_type: 'local_workflow' }
const result = (text, usage, modelUsage) => ({
  type: 'result',
  subtype: 'success',
  is_error: false,
  result: text,
  stop_reason: 'end_turn',
  usage,
  modelUsage,
})
const row = (i, o, r, w) => ({
  inputTokens: i,
  outputTokens: o,
  cacheReadInputTokens: r,
  cacheCreationInputTokens: w,
})
const one = { input_tokens: 4, output_tokens: 187, cache_read_input_tokens: 25865, cache_creation_input_tokens: 26714 }
const two = { input_tokens: 4, output_tokens: 11, cache_read_input_tokens: 26714, cache_creation_input_tokens: 1006 }
const first = result('Waiting for the workflow to finish.', one, { a: row(4, 187, 25865, 26714) })
const last = result('{"answer":"5"}', two, { a: row(12, 300, 62713, 39908) })
// The recorded CLI wrote both results at the end; the other order is allowed too.
const together = [init(), say('Waiting'), tasks(flow), tasks(), init(), say('{"answer":"5"}'), first, last]
const between = [init(), say('Waiting'), tasks(flow), first, tasks(), init(), say('{"answer":"5"}'), last]
const lines = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n'
const reply = (rows, ultra = true) =>
  cliResponse({ ...opus(), effort: 'ultracode' }, { code: 0, stdout: lines(rows), stderr: '' }, '.', undefined, ultra)

test('the last of two results is the answer and its meter counts once', () => {
  for (const rows of [together, between]) {
    const { text, usage } = reply(rows)
    assert.equal(text, '{"answer":"5"}')
    assert.equal(usage.in, 102633)
    assert.equal(usage.out, 300)
    assert.equal(usage.total, 102933)
    assert.equal(usage.workflows, true)
  }
  assert.equal(reply([init(['Read']), say('5'), last]).usage.workflows, false)
  // A single result of another level is still read from its own usage.
  const plain = reply([init(), say('5'), last], false).usage
  assert.equal(plain.out, 11)
  assert.equal('workflows' in plain, false)
})

test('several models are added up and a missing total is not invented', () => {
  const both = runMeter({ usage: two, modelUsage: { a: row(1, 2, 3, 4), b: row(10, 20, 30, 40) } })
  assert.deepEqual([both.in, both.out, both.total], [88, 22, 110])
  const alone = runMeter({ usage: two })
  assert.equal(alone.total, undefined)
  const ticket = { mode: 'live' }
  captureMeter(ticket, alone, 'prompt', 'answer')
  assert.notEqual(ticket.meter?.source, 'reported')
})

test('a run that stops before its workflow ends is not an answer', () => {
  assert.throws(() => reply([init(), say('Waiting'), tasks(flow), first]))
  assert.throws(() => reply([init(), say('Waiting'), tasks(flow), tasks(), first, init()]))
})

test('the screen shows only the text of the last turn', () => {
  for (const rows of [together, between]) {
    const stream = publicStream('claude', 'work')
    const answer = (text) => say(JSON.stringify({ answer: text }))
    const shown = rows.map((r) =>
      r.type !== 'assistant' ? r : answer(/Waiting/.test(JSON.stringify(r)) ? 'Interim note' : 'Real answer'),
    )
    stream.feed(lines(shown))
    const text = JSON.stringify(stream.view())
    assert.match(text, /Real answer/)
    assert.doesNotMatch(text, /Interim note/)
  }
})

test('text that arrives in pieces is also replaced by the last turn', () => {
  const piece = (text) => ({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } })
  const stream = publicStream('claude', 'chat')
  stream.feed(lines([init(), piece('Interim '), piece('note. '), tasks(flow), tasks(), init(), piece('Real '), piece('answer. ')]))
  const { answer } = stream.view()
  assert.match(answer, /^Real answer/)
})

const turn = (p, effort, scope = {}, signal = new AbortController().signal) =>
  cliTurn(
    { ...opus(), effort },
    'Do it',
    [],
    signal,
    undefined,
    undefined,
    { reach: 'full', root: p.root, stage: 'work', ...scope },
    p.spec,
  )

test('the program gets the level, the waiting time and the agent limit; others do not', async (t) => {
  const p = program(t, `note()\nprocess.stdout.write(${JSON.stringify(lines(together))})`)
  const out = await turn(p, 'ultracode', { ultra: true, limit: ULTRA_LIMIT })
  assert.equal(out.text, '{"answer":"5"}')
  assert.equal(out.usage.total, 102933)
  const ultra = p.seen()
  assert.equal(ultra.args[ultra.args.indexOf('--effort') + 1], 'ultracode')
  assert.ok(ultra.args.includes('stream-json'))
  for (const [name, value] of Object.entries(ULTRA_ENV)) assert.equal(ultra.env[name], value)
  assert.ok(ultra.input.includes('Do it'))
  // The CLI must give up waiting before the app stops it.
  assert.ok(Number(ULTRA_ENV.CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS) < ULTRA_LIMIT)
  for (const [effort, scope] of [
    ['max', { ultra: true }],
    ['ultracode', {}],
    ['ultracode', { ultra: true, reach: 'answer' }],
  ]) {
    await turn(p, effort, scope)
    const other = p.seen()
    assert.equal(other.args[other.args.indexOf('--effort') + 1], effort === 'max' ? 'max' : 'medium')
    for (const name of Object.keys(ULTRA_ENV)) assert.equal(name in other.env, false, effort + ' ' + name)
  }
})

const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const until = async (ready) => {
  for (let i = 0; i < 200 && !ready(); i++) await new Promise((r) => setTimeout(r, 50))
  return ready()
}
test('cancelling stops the program and what it started', async (t) => {
  const p = program(
    t,
    `const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
note({ pids: [process.pid, child.pid] })
setInterval(() => {}, 1000)`,
  )
  const stop = new AbortController()
  const run = turn(p, 'ultracode', { ultra: true, limit: ULTRA_LIMIT }, stop.signal)
  const failed = assert.rejects(run)
  assert.ok(await until(p.started))
  const { pids } = p.seen()
  after(t, () => pids.filter(alive).forEach((pid) => process.kill(pid)))
  assert.ok(pids.every(alive))
  stop.abort()
  await failed
  assert.ok(await until(() => !pids.some(alive)), 'a process is still running')
})

// docs/karar-PAO-73A.md section 4. The program writes a file, starts a child and works on.
for (const op of ['cancel', 'pause'])
  test('a job stopped with ' + op + ' ends the whole tree, counts the call once and keeps the file undoable', async (t) => {
    const dir = temp(t),
      log = []
    const p = program(
      t,
      `const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
fs.writeFileSync('half.mjs', 'export const half = 1\\n')
note({ pids: [process.pid, child.pid] })
setInterval(() => {}, 1000)`,
    )
    const c = office(t, {
      capabilities: can,
      turn: (req) => {
        log.push(req.agent.id)
        const scope = { reach: req.reach, root: req.root, stage: req.call.stage, limit: req.limit, ultra: req.ultra }
        return cliTurn(req.agent, req.prompt, req.photos, req.signal, req.progress, req.reader, scope, p.spec)
      },
    })
    c.add(dir)
    c.settings({ overrides: { opus: { effort: 'ultracode', reach: 'full' } } })
    c.updateProject({ mode: 'live', direct: true, members: ['opus', 'sol'], boss: 'opus', rules: { apiRouting: 'off', autoHandoff: true } })
    const id = c.newRun({ request: 'Sayaç ekle' })
    assert.ok(await until(p.started))
    const { pids, args } = p.seen()
    after(t, () => pids.filter(alive).forEach((pid) => process.kill(pid)))
    assert.equal(args[args.indexOf('--effort') + 1], 'ultracode')
    assert.ok(pids.every(alive))
    c.command({ id, op })
    const j = await finish(c, id)
    assert.ok(await until(() => !pids.some(alive)), 'a process is still running')
    assert.equal(j.status, op === 'cancel' ? 'cancelled' : 'paused')
    assert.deepEqual(log, ['opus'], 'no other seat starts')
    assert.equal(j.used, 1)
    const calls = c.book.calls.filter((x) => x.run === id)
    assert.deepEqual(calls.map((x) => x.outcome), ['cancelled'])
    assert.equal(calls[0].meter.source, 'unknown')
    const [file] = j.files
    assert.equal(j.files.length, 1)
    assert.deepEqual([file.name, file.interrupted, !!file.applied], ['half.mjs', true, true])
    assert.deepEqual(j.halts.chat.names, ['half.mjs'])
    // A paused job goes on or is cancelled first; then its files can go back.
    if (op === 'pause') c.command({ id, op: 'cancel' })
    const { files } = c.undoList({ id })
    assert.deepEqual(files, [{ name: 'half.mjs', act: 'delete' }])
    c.undoJob({ id, names: ['half.mjs'] })
    assert.equal(fs.existsSync(path.join(dir, 'half.mjs')), false)
  })

// The settings of whoever runs the tests must not decide them.
function config(t, value) {
  const home = temp(t)
  const old = process.env.CLAUDE_CONFIG_DIR
  process.env.CLAUDE_CONFIG_DIR = home
  t.after(() => (old === undefined ? delete process.env.CLAUDE_CONFIG_DIR : (process.env.CLAUDE_CONFIG_DIR = old)))
  if (value) fs.writeFileSync(path.join(home, 'settings.json'), JSON.stringify(value))
  return home
}
// One Claude seat at Ultracode answers a request on its own.
async function solo(t, { request = 'Sayaç ekle', reach = 'full', capabilities = can, usage = {}, mode = 'live', hooks } = {}) {
  const home = config(t, hooks)
  assert.equal(process.env.CLAUDE_CONFIG_DIR, home)
  const log = []
  const c = office(t, {
    capabilities: can,
    turn: async (req) => {
      log.push(req)
      const out = await fixture(req)
      return { ...out, usage: { ...out.usage, ...(req.ultra ? { workflows: true } : {}), ...usage } }
    },
  })
  c.add(temp(t))
  c.settings({ overrides: { opus: { effort: 'ultracode', reach } } })
  c.capabilities = capabilities
  c.updateProject({ mode, direct: true, members: ['opus'], boss: 'opus', rules: { apiRouting: 'off' } })
  const job = await finish(c, c.newRun({ request }))
  assert.ok(['done', 'review'].includes(job.status), job.error)
  const entry = c.book.calls.find((x) => x.run === job.id && x.stage === 'chat')
  return { c, job, req: log.find((r) => r.call.stage === 'chat'), entry, notes: job.events.filter((e) => e.ultracode) }
}
const message = (job) => job.events.find((e) => e.type === 'message')

test('a writing job with full access runs at Ultracode', async (t) => {
  const { req, entry, notes, job } = await solo(t)
  assert.equal(req.agent.effort, 'ultracode')
  assert.equal(req.ultra, true)
  assert.equal(req.limit, ULTRA_LIMIT)
  assert.ok(req.prompt.endsWith(ULTRA_BRIEF))
  assert.equal(entry.effort, 'ultracode')
  assert.equal(entry.workflows, true)
  assert.deepEqual(notes, [])
  assert.equal(message(job).route.effort, 'ultracode')
})

for (const [name, options, reason] of [
  ['no reading access', { reach: 'answer' }, /okunamıyor/],
  ['a reading request', { request: 'Kodu incele, hiçbir dosyayı değiştirme' }, /dosya değiştirmiyor/],
  ['hooks switched off', { reach: 'read', hooks: { disableAllHooks: true } }, /kanca ayarları/],
  ['an older CLI', { capabilities: {} }, /Ultracode yok/],
])
  test('Medium runs and is recorded with ' + name, async (t) => {
    const { req, entry, notes, job } = await solo(t, options)
    assert.equal(req.agent.effort, 'medium')
    assert.equal('ultra' in req, false)
    assert.notEqual(req.limit, ULTRA_LIMIT)
    assert.ok(!req.prompt.includes(ULTRA_BRIEF))
    assert.equal(entry.effort, 'medium')
    assert.equal(entry.seatEffort, 'ultracode')
    assert.equal(notes.length, 1)
    assert.match(notes[0].text, /Ultracode → Medium/)
    assert.match(notes[0].text, reason)
    assert.equal(message(job).route.effort, 'medium')
  })

test('a reading call runs at Ultracode with its own brief and limit', async (t) => {
  const { req, entry, notes } = await solo(t, { reach: 'read' })
  assert.deepEqual([req.reach, req.ultra, req.limit], ['read', true, ULTRA_READ_LIMIT])
  assert.ok(req.prompt.endsWith(ULTRA_READ_BRIEF))
  assert.equal(entry.effort, 'ultracode')
  assert.deepEqual(notes, [])
})

test('the worktree guard needs hooks that are on and nobody else making worktrees', (t) => {
  const root = temp(t), home = temp(t)
  const put = (dir, name, value) => {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, name), typeof value === 'string' ? value : JSON.stringify(value))
  }
  const own = path.join(root, '.claude')
  const ok = () => worktreeGuard(root, home)
  assert.equal(ok(), true)
  assert.equal(worktreeGuard('', home), false)
  put(home, 'settings.json', '\uFEFF' + JSON.stringify({ disableAllHooks: true, hooks: { Stop: [] } }))
  assert.equal(ok(), false)
  // The project outranks the user and the local file outranks both.
  put(own, 'settings.json', { disableAllHooks: false })
  assert.equal(ok(), true)
  put(own, 'settings.local.json', { disableAllHooks: true })
  assert.equal(ok(), false)
  put(own, 'settings.local.json', { hooks: { WorktreeCreate: [{ hooks: [] }] } })
  assert.equal(ok(), false)
  put(own, 'settings.local.json', '{ broken')
  assert.equal(ok(), false)
  put(own, 'settings.local.json', {})
  assert.equal(ok(), true)
})

test('in a discussion the opinions and the plan run at Ultracode and a vote at Medium', async (t) => {
  config(t)
  for (const discussEnd of ['plan', 'vote']) {
    const log = []
    const option = (title) => ({ title, summary: title, steps: [{ title, brief: title, who: 'opus' }], risks: [] })
    const answers = {
      opinion: { summary: 's', answer: 'a', risks: [], questions: [], stance: 'object', objections: [{ to: 'V1', text: 'no' }] },
      options: { summary: 'o', options: [option('Alpha'), option('Beta')], disagreements: [], questions: [] },
      ballot: { choice: 'O1', answer: 'why' },
      joint: { summary: 'p', decisions: [], steps: [{ title: 's', brief: 'b', who: '' }], risks: [], disagreements: [], questions: [] },
    }
    const c = office(t, {
      capabilities: can,
      turn: async (req) => {
        log.push(req)
        const usage = { in: 40, out: 20, ...(req.ultra ? { workflows: true } : {}) }
        return { text: JSON.stringify(answers[req.call.stage] || { summary: 'ok', answer: 'ok', files: [] }), usage }
      },
    })
    c.add(temp(t))
    c.settings({ overrides: { opus: { effort: 'ultracode', reach: 'read' }, mistral: { reach: 'read' } } })
    c.capabilities = can
    c.updateProject({
      mode: 'live',
      members: ['opus', 'mistral'],
      boss: 'opus',
      rules: { discuss: true, discussEnd, stageEffort: 'off', apiRouting: 'off' },
    })
    const job = await finish(c, c.newRun({ request: 'Plan the storage change', callsOK: 14 }))
    assert.equal(job.status, 'review', job.error)
    const seen = (stage) =>
      log.filter((r) => r.call.stage === stage && r.agent.id === 'opus').map((r) => [r.agent.effort, r.ultra === true, r.limit])
    const long = ['ultracode', true, ULTRA_READ_LIMIT]
    assert.ok(seen('opinion').length)
    for (const x of seen('opinion')) assert.deepEqual(x, long)
    if (discussEnd === 'plan') assert.deepEqual(seen('joint'), [long])
    else {
      assert.deepEqual(seen('options'), [long])
      assert.deepEqual(seen('ballot'), [['medium', false, AUDIT_LIMIT]])
    }
    assert.ok(log.filter((r) => r.agent.id !== 'opus').every((r) => !r.ultra))
  }
})

// docs/karar-PAO-77A.md: measured with the installed CLI, kept here as arguments.
test('a reading call offers no tool that writes and refuses worktrees', async (t) => {
  const p = program(t, `note()\nprocess.stdout.write(${JSON.stringify(lines(together))})`)
  const out = await turn(p, 'ultracode', { ultra: true, reach: 'read', limit: ULTRA_READ_LIMIT })
  const { args, env } = p.seen()
  const value = (name) => args[args.indexOf(name) + 1]
  assert.equal(value('--effort'), 'ultracode')
  assert.equal(value('--tools'), 'Read,Grep,Glob,Workflow')
  assert.equal(value('--allowedTools'), 'Workflow')
  assert.match(args[args.indexOf('--allowedTools') + 2], /^--/)
  assert.equal(args.includes('--permission-mode'), false)
  const { hooks, ...rest } = JSON.parse(value('--settings'))
  // Hooks that the owner switched off stay off.
  assert.deepEqual(rest, {})
  assert.equal(hooks.WorktreeCreate[0].hooks[0].command, 'exit 1')
  assert.equal(ULTRA_READ_LIMIT, 20 * 60 * 1000)
  assert.equal(env.CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS, String(15 * 60 * 1000))
  assert.equal(env.CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS, '4')
  // The last result counts one turn, but the agents did look into the project.
  assert.equal(out.looked, true)
  // Without the level the reading call keeps its old arguments.
  await turn(p, 'xhigh', { reach: 'read' })
  const plain = p.seen().args
  assert.equal(plain[plain.indexOf('--tools') + 1], 'Read,Grep,Glob')
  assert.equal(plain.includes('--settings') || plain.includes('--allowedTools'), false)
})

test('a call that was not offered the workflow tool is not recorded as Ultracode', async (t) => {
  const { req, entry, notes, job } = await solo(t, { usage: { workflows: false } })
  assert.equal(req.ultra, true)
  assert.equal(entry.effort, 'xhigh')
  assert.equal(entry.seatEffort, 'ultracode')
  assert.equal(entry.workflows, false)
  assert.equal(notes.length, 1)
  // The CLI was asked for Ultracode, so XHigh is what really ran (PAO-78A).
  assert.match(notes[0].text, /Ultracode → XHigh/)
  assert.equal(message(job).route.effort, 'xhigh')
})

test('the level may run again in the same job and no other seat gets it', async (t) => {
  const log = []
  const c = office(t, {
    capabilities: can,
    turn: async (req) => {
      log.push(req)
      return fixture(req)
    },
  })
  c.add(temp(t))
  const roster = c.state().roster
  c.settings({
    overrides: Object.fromEntries(roster.map((a) => [a.id, { reach: 'full', ...(a.id === 'opus' ? { effort: 'ultracode' } : {}) }])),
  })
  c.updateProject({ mode: 'live', members: ['opus', 'astra'], boss: 'opus', rules: { parts: 3, apiRouting: 'off', smart: false, stageEffort: 'off' } })
  const job = await finish(c, c.newRun({ request: 'Sayaç ekle' }))
  assert.ok(['done', 'review'].includes(job.status), job.error)
  const ultra = log.filter((r) => r.ultra)
  assert.ok(ultra.length > 1, 'only ' + ultra.length)
  assert.ok(ultra.every((r) => r.agent.id === 'opus' && r.reach !== 'answer'))
  assert.ok(log.filter((r) => r.agent.id !== 'opus').every((r) => r.agent.effort !== 'ultracode'))
})

test('the person room lists the level and explains it in every language', (t) => {
  const outfile = path.join(temp(t), 'views.cjs')
  const here = fileURLToPath(new URL('../', import.meta.url))
  buildSync({
    entryPoints: [path.join(here, 'tests/views.jsx')],
    format: 'cjs',
    platform: 'node',
    bundle: true,
    target: 'node24',
    outfile,
    alias: { 'pomo-stage': path.join(here, 'engine/scene.js') },
    loader: { '.css': 'empty' },
    jsx: 'automatic',
    external: ['./pdf.min.mjs'],
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const { draw } = createRequire(import.meta.url)(outfile)
  const c = office(t)
  const room = (ui = 'tr') => draw('person', c.state(), { id: 'opus', ui })
  const text = /alt ajanlarına böler/
  assert.doesNotMatch(room(), /value="ultracode"/)
  c.capabilities = can
  // Offered, last in the list, without any further control or explanation.
  assert.match(room(), /value="max"[^>]*>[^<]*<\/option><option value="ultracode"[^>]*>Ultracode<\/option><\/select>/)
  assert.doesNotMatch(room(), text)
  c.settings({ overrides: { opus: { effort: 'ultracode' } } })
  assert.match(room(), text)
  const all = LANGUAGES.map(([ui]) => room(ui).match(/<p class="accountnote">([^<]*Medium[^<]*)<\/p>/)?.[1])
  assert.ok(all.every(Boolean))
  assert.equal(new Set(all).size, LANGUAGES.length)
  // The installed program lost it: the choice stays and the room says what runs.
  c.capabilities = {}
  assert.match(room(), /<option value="ultracode"/)
  assert.match(room(), /Ultracode yok\. Bu kişi Medium ile çalışır\./)
  assert.doesNotMatch(room(), text)
})
