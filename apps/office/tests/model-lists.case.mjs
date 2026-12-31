import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs'
import path from 'node:path'
import { agent as seatOf, office, temp } from './helpers.mjs'
import { claudeModels, claudeRows, joinModels, renewVibe, vibeModels, vibeRows } from '../lib/model-lists.mjs'
import { cliCommand, reachCommand } from '../lib/runner.mjs'
import { floorBench } from '../lib/cues.mjs'
import { keepsUltracode, learnLevels, levelsFor, seatFor, withLevels, withRoster } from '../lib/catalog.mjs'
import { withUltracode } from '../lib/ultracode.mjs'
import { acceptedEfforts } from '../lib/stage-effort.mjs'

const agent = (id, own) => ({ ...seatOf(id), ...own })
const all = ['low', 'medium', 'high', 'xhigh', 'max']
const claude = (models, extra = {}) =>
  '{"type":"system"}\nnot json\n' +
  JSON.stringify({
    type: 'control_response',
    response: {
      subtype: 'success',
      response: {
        models,
        account: { email: 'someone@example.test' },
        ...extra,
      },
    },
  }) +
  '\n'
const entry = (at, ids, extra = {}) => ({
  stored_at_timestamp: at,
  payload: {
    models: ids.map((id) => ({
      id,
      aliases: [],
      requires: null,
      parameters: { reasoning: ['low', 'high'] },
      ...extra,
    })),
  },
})
const row = (id, levels = all, aliases = []) => ({ id, aliases, levels })

test('the Claude list keeps ids and levels, nothing about the account', async () => {
  const text = claude([
    {
      value: 'default',
      resolvedModel: 'claude-new-7',
      supportsEffort: true,
      supportedEffortLevels: [...all, 'later'],
    },
    {
      value: 'new',
      resolvedModel: 'claude-new-7',
      supportsEffort: true,
      supportedEffortLevels: all,
    },
    { value: 'old', resolvedModel: 'claude-old-4', supportsEffort: false },
    { value: 'x', resolvedModel: '--danger' },
    { value: 'y' },
  ])
  assert.deepEqual(claudeRows(text), [row('claude-new-7'), row('claude-old-4', [])])
  let call
  const rows = await claudeModels(
    null,
    async (bin, args, o) => ((call = { args, o }), { code: 0, stdout: text }),
    {
      bin: 'claude',
      baseArgs: [],
    },
  )
  assert.equal(rows.length, 2)
  assert.doesNotMatch(JSON.stringify(rows), /someone/)
  assert.equal(JSON.parse(call.o.input).request.subtype, 'initialize')
  assert.doesNotMatch(call.o.input, /"user"/, 'no turn is started')
  assert.ok(call.args.includes('--no-session-persistence'))
  const broken = async () => {
    throw new Error('x')
  }
  assert.deepEqual(await claudeModels(null, broken, { bin: 'claude', baseArgs: [] }), [])
  assert.deepEqual(await claudeModels(null, broken, null), [])
  assert.deepEqual(claudeRows(''), [])
})

test("Vibe's newest account entry counts; locked and foreign models are left out", (t) => {
  const file = path.join(temp(t), 'cache.json')
  const newest = entry(200, ['mistral-new', 'locked', 'foreign', 'mute', 'plain'])
  Object.assign(newest.payload.models[1], { requires: { plan: 'max' } })
  Object.assign(newest.payload.models[2], { provider: 'other' })
  Object.assign(newest.payload.models[3], {
    capabilities: { function_calling: false },
  })
  Object.assign(newest.payload.models[4], { parameters: {} })
  fs.writeFileSync(
    file,
    JSON.stringify({
      'secret-key': entry(100, ['mistral-old']),
      other: newest,
    }),
  )
  const list = vibeModels(file)
  assert.equal(list.at, 200000)
  assert.deepEqual(list.rows, [row('mistral-new', ['low', 'high']), row('plain', null)])
  assert.doesNotMatch(JSON.stringify(list), /secret/)
  for (const text of ['', '[]', 'null', '{"a":1}', '{"a":{"payload":{}}}'])
    assert.deepEqual(vibeRows(text), { at: 0, rows: [] })
  assert.deepEqual(vibeModels(file + '.none'), { at: 0, rows: [] })
})

test('a fresh Vibe list starts no program', async (t) => {
  const file = path.join(temp(t), 'cache.json')
  fs.writeFileSync(file, JSON.stringify({ a: entry(Date.now() / 1000 - 60, ['mistral-new']) }))
  assert.equal(
    await renewVibe(null, {
      spec: { bin: 'does-not-exist', baseArgs: [] },
      file,
    }),
    false,
  )
  assert.equal(await renewVibe(null, { spec: null, file }), false)
})

test("Vibe's server is asked for its configuration only and is stopped afterwards", async (t) => {
  const dir = temp(t),
    file = path.join(dir, 'cache.json'),
    log = path.join(dir, 'log.txt'),
    server = path.join(dir, 'server.mjs')
  fs.writeFileSync(file, JSON.stringify({ a: entry(1, ['mistral-old']) }))
  fs.writeFileSync(
    server,
    `import fs from 'node:fs'; import rl from 'node:readline'
let reads = 0
rl.createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line); fs.appendFileSync(${JSON.stringify(log)}, m.method + '\\n')
  if (m.method === 'initialize') console.log(JSON.stringify({ id: 1, result: {} }))
  if (m.method === 'config/read' && ++reads === 1) console.log(JSON.stringify({ method: 'config/changed', params: {} }))
  if (reads === 2) fs.writeFileSync(${JSON.stringify(file)}, ${JSON.stringify(JSON.stringify({ a: entry(2, ['mistral-new']) }))})
})
setInterval(() => {}, 1000)`,
  )
  assert.equal(
    await renewVibe(null, {
      spec: { bin: process.execPath, baseArgs: [server] },
      file,
      timeout: 20000,
    }),
    true,
  )
  assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n'), [
    'initialize',
    'initialized',
    'config/subscribe',
    'config/read',
    'config/read',
  ])
  assert.equal(vibeModels(file).rows[0].id, 'mistral-new')
})

test('a seat keeps its id when the account lists the model under another one', () => {
  const { models, levels } = joinModels(
    ['large-4-0-3', 'glm-5-3', 'gone'],
    [row('large-4-0', ['low']), row('zai-glm-5-3', ['max'], ['glm-5-3']), row('fresh', null)],
    (id) => id.replace('4-0-3', '4-0'),
  )
  assert.deepEqual(models, ['large-4-0-3', 'glm-5-3', 'fresh', 'gone'])
  assert.deepEqual(levels['large-4-0-3'], ['low'])
  assert.deepEqual(levels['glm-5-3'], ['max'])
  assert.equal(levels.fresh, undefined)
})

test('listed levels decide; unlisted models keep the measured ones', (t) => {
  t.after(() => learnLevels({}))
  const caps = withLevels(withUltracode({}, true), {
    'claude|claude-new-7': all,
    'claude|claude-old-4': [],
    'claude|claude-mid-4': ['low', 'medium', 'high', 'max'],
    'mistral|deepseek-x': ['none', 'low', 'high', 'max'],
  })
  assert.deepEqual(levelsFor('claude', 'claude-new-7', caps), {
    options: [...all, 'ultracode'],
    default: 'medium',
  })
  assert.deepEqual(levelsFor('claude', 'claude-old-4', caps), {
    options: [],
    default: '',
  })
  assert.ok(!levelsFor('claude', 'claude-mid-4', caps).options.includes('ultracode'))
  assert.equal(keepsUltracode('claude', 'claude-new-7', 'ultracode', caps), true)
  assert.deepEqual(levelsFor('claude', 'claude-new-7'), { options: [], default: '' }, 'unknown until listed')
  assert.ok(levelsFor('claude', 'claude-sonnet-5-6').options.includes('xhigh'))
  assert.deepEqual(levelsFor('mistral', 'mistral-medium-latest').options, ['none', 'high'])
  const deep = agent('mistral', { model: 'deepseek-x', effort: 'max' })
  assert.deepEqual(acceptedEfforts(deep), [])
  assert.deepEqual(acceptedEfforts(deep, caps), ['low', 'high', 'max'])
})

test('the command line carries a listed level, and none as off', (t) => {
  t.after(() => learnLevels({}))
  const flag = (args, name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null)
  const command = (a) => cliCommand(a, 'p', [], temp(t)).args
  const fresh = agent('opus', { model: 'claude-new-7', effort: 'high' })
  assert.equal(flag(command(fresh), '--effort'), null)
  learnLevels({
    'claude|claude-new-7': all,
    'mistral|deepseek-x': ['none', 'max'],
  })
  assert.equal(flag(command(fresh), '--effort'), 'high')
  for (const [effort, sent] of [
    ['none', 'off'],
    ['max', 'max'],
    ['low', null],
  ]) {
    const a = agent('mistral', { model: 'deepseek-x', effort })
    assert.equal(flag(command(a), '--thinking'), sent)
    const scope = { reach: 'read', root: temp(t) }
    assert.equal(flag(reachCommand(a, 'p', [], temp(t), false, scope).args, '--thinking'), sent)
  }
})

test('the office offers new models, remembers them and asks rarely', async (t) => {
  t.after(() => learnLevels({}))
  const folder = temp(t)
  const asked = { claude: 0, mistral: 0, renew: 0 }
  let rows = [row('claude-new-7')],
    vibe = { at: Date.now(), rows: [row('mistral-new', ['low'])] }
  const modelLists = {
    claude: async () => (asked.claude++, rows),
    mistral: () => (asked.mistral++, vibe),
    renew: async () => (
      asked.renew++,
      (vibe = { at: Date.now(), rows: [row('mistral-newer', ['max'])] }),
      true
    ),
  }
  const c = office(t, { folder, modelLists })
  const list = (pool, refresh = false) => c.dispatch('modelList', { pool, refresh })
  let answer = await list('claude')
  assert.equal(answer.access, 'catalogue')
  assert.equal(answer.models[0], 'claude-new-7')
  assert.ok(answer.models.includes('claude-opus-5-5'), 'the seats keep their own ids')
  await list('claude')
  assert.equal(asked.claude, 1)
  assert.ok((await list('mistral')).models.includes('mistral-new'))
  assert.equal(asked.renew, 0, 'a new file needs no renewal')
  answer = await list('mistral', true)
  assert.equal(asked.renew, 1)
  assert.ok(answer.models.includes('mistral-newer') && !answer.models.includes('mistral-new'))
  assert.deepEqual(c.state().modelLists.mistral, answer.models)

  await c.dispatch('settings', {
    overrides: { opus: { model: 'claude-new-7', effort: 'max' } },
  })
  c.useCodex({ models: [], capabilities: {} })
  const seat = (o) => withRoster(o.general.overrides, [], o.capabilities).find((a) => a.id === 'opus')
  assert.equal(seat(c).effort, 'max', 'a new Codex list keeps the levels')

  rows = []
  answer = await list('claude', true)
  assert.equal(answer.access, 'unknown')
  assert.equal(answer.models[0], 'claude-new-7', 'a failed reading loses nothing')
  await c.close()
  learnLevels({})
  const again = office(t, { folder, noLive: true })
  assert.equal(seat(again).effort, 'max', 'known before the first reading')
  assert.equal(again.state().modelLists.claude[0], 'claude-new-7')
})

test('a missing or switched-off CLI is not asked', async (t) => {
  t.after(() => learnLevels({}))
  let asked = 0
  const modelLists = {
    claude: async () => (asked++, []),
    mistral: () => (asked++, { at: 0, rows: [] }),
    renew: async () => (asked++, false),
  }
  const c = office(t, { modelLists })
  c.general.policies.claude = { off: true }
  c.connections.mistral = { ready: false }
  for (const pool of ['claude', 'mistral']) {
    const answer = await c.dispatch('modelList', { pool, refresh: true })
    assert.equal(answer.access, 'presets')
    assert.ok(answer.models.includes(pool === 'claude' ? 'claude-sonnet-5-6' : 'mistral-5-0-nano'))
  }
  assert.equal(asked, 0)
})

test('a listed model nobody uses can join a project team', async (t) => {
  t.after(() => learnLevels({}))
  const folder = temp(t)
  let rows = [row('claude-new-7'), row('claude-opus-5-5')]
  const modelLists = {
    claude: async () => rows,
    mistral: () => ({ at: Date.now(), rows: [row('mistral-new', ['low', 'high'])] }),
    renew: async () => false,
  }
  const c = office(t, { folder, modelLists })
  const seat = (o, id) => o.state().roster.find((a) => a.id === id)
  await c.dispatch('modelList', { pool: 'claude', refresh: true })
  await c.dispatch('modelList', { pool: 'mistral', refresh: true })
  const id = 'x-claude-claude-new-7'
  assert.equal(seat(c, id).enabled, false, 'it never joins by itself')
  assert.equal(seat(c, id).model, 'claude-new-7')
  assert.ok(seat(c, 'x-mistral-mistral-new'))
  assert.equal(seat(c, 'x-claude-claude-opus-5-5'), undefined, 'Opus already uses it')
  assert.ok(!floorBench(c.state()).some((a) => a.listed), 'not a person on the floor')
  const members = [...c.project().members, id]
  await c.dispatch('project', { members, boss: id })
  assert.ok(c.project().members.includes(id) && c.project().boss === id && seat(c, id).enabled)
  await c.dispatch('settings', { overrides: { [id]: { model: 'claude-other', effort: 'max' } } })
  assert.deepEqual([seat(c, id).model, seat(c, id).effort], ['claude-new-7', 'max'])
  await c.dispatch('settings', { overrides: { opus: { model: 'claude-opus-5-6' } } })
  assert.ok(seat(c, 'x-claude-claude-opus-5-5'), 'the model Opus left is offered')
  assert.equal(seat(c, 'x-claude-claude-opus-5-6'), undefined)
  await c.close()
  const again = office(t, { folder, noLive: true })
  assert.ok(seat(again, id).enabled, 'the team survives a restart')
  assert.equal(seatFor('x-other-model'), null)
})
