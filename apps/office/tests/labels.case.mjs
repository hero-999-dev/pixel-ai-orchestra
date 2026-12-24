import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agent, office, temp, finish, opts, windowOf } from './helpers.mjs'
import {
  withRoster,
  listing,
  modelPool,
  modelIdentity,
  applicable,
  previousMembers,
} from '../lib/catalog.mjs'
import { normalizeSnapshot, statusOf } from '../lib/capacity.mjs'
import { geminiModels, modelLabel, siblingEfforts, displayModel } from '../lib/model-labels.mjs'
import { cliCommand, codexCatalog, configuredLevel, activeCodexModels } from '../lib/runner.mjs'
import fs from 'node:fs'
import path from 'node:path'

test('all four live Gemini identities are together and enabled. Do not invent a generation for Helium', () => {
  const roster = listing(withRoster()).filter((a) => a.enabled)
  assert.deepEqual(
    roster.slice(2, 6).map((a) => a.model),
    geminiModels.map((a) => a.id),
  )
  assert.deepEqual(
    roster.slice(2, 6).map((a) => displayModel(a)),
    ['Gemini 4 Neon High', 'Gemini 4 Carbon High', 'Gemini Helium High', 'Gemini 4 Hydrogen High'],
  )
  assert.deepEqual(
    [
      modelLabel({ model: 'claude-opus-5-5-medium' }),
      modelLabel({ model: 'claude-opus-5-5', effort: 'medium' }),
    ],
    ['Opus 5.5 Medium', 'Opus 5.5 Medium'],
  )
  assert.equal(modelLabel('unknown'), 'Unknown')
  assert.equal(modelLabel(null), null)
  // Ultra and XHigh are alternative effort levels on this Codex route.
  assert.equal(modelLabel({ model: 'gpt-6-3-astra-ultra', effort: 'xhigh' }), 'GPT 6.3 Astra XHigh')
  assert.equal(modelLabel({ model: '---', effort: 'high' }), null)
  for (const value of [
    'high',
    'extra high',
    'extrahigh',
    'X-high',
    'ultra',
    'max',
    'medium',
    '42',
    null,
    false,
    {},
    [],
  ])
    assert.equal(modelLabel({ model: value, effort: 'high' }), null)
  assert.equal(modelLabel({ id: '42', model: 'claude-opus-5-5-medium' }), 'Opus 5.5 Medium')
  assert.equal(modelLabel({ model: 'gpt-6.3-astra', effort: 'ultra' }), 'GPT 6.3 Astra Ultra')
  assert.equal(modelLabel({ model: 'gpt-6.3-astra', effort: 'extra high' }), 'GPT 6.3 Astra XHigh')
  assert.deepEqual(
    geminiModels.map(modelLabel),
    geminiModels.map((a) => modelLabel(a.id)),
  )
  assert.equal(modelLabel('gemini-4-neon'), 'Gemini 4 Neon')
  assert.equal(modelLabel('abc-xhigh-fast'), 'Abc XHigh Fast')
})
test('default team migration respects customized projects, saved roles, past jobs and deleted seats', async (t) => {
  const folder = temp(t)
  const c = office(t, { folder })
  const original = c.current
  const j = await finish(c, c.newRun({ request: 'Test team', rehearseLimit: false }))
  c.add(null, 'Minimal')
  const rows = c.projects
  c.project(original).members = previousMembers.slice()
  c.project().members = ['astra', 'sol']
  for (const p of rows) delete p.rosterVersion
  c.repo.set('projects', rows)
  await c.close()
  const b = office(t, { folder })
  assert.deepEqual(b.project().members, ['astra', 'sol'])
  assert.equal(b.project(original).members.length, 15)
  assert.equal(b.getJob(j.id, original).team.length, j.team.length)
})
test('native model effort is validated, saved and actually passed to the executable', async (t) => {
  const dir = temp(t)
  fs.writeFileSync(
    path.join(dir, 'config.toml'),
    'model_reasoning_effort = "ultra"\n[other]\nmodel_reasoning_effort="low"',
  )
  assert.equal(configuredLevel(dir), 'ultra')
  const data = {
    models: [
      {
        slug: 'gpt-6.3-astra',
        supported_reasoning_levels: [{ effort: 'max' }, { effort: 'ultra' }, { effort: 'high' }],
        default_reasoning_level: 'high',
      },
      { slug: 'gpt-shadow', visibility: 'hide' },
    ],
  }
  const { models, capabilities } = codexCatalog(data, 'ultra')
  assert.deepEqual(models, ['gpt-6.3-astra'])
  const info = await activeCodexModels(
    undefined,
    async (_bin, args) => {
      assert.deepEqual(args, ['debug', 'models'])
      return { code: 0, stdout: JSON.stringify(data) }
    },
    { bin: 'codex', baseArgs: [] },
  )
  assert.deepEqual(info.models, models)
  const crew = withRoster({}, models, capabilities)
  const first = crew.find((a) => a.id === 'astra')
  assert.equal(displayModel(first), 'GPT 6.3 Astra Ultra')
  assert.ok(cliCommand(first, 'x', [], dir).args.includes('model_reasoning_effort="ultra"'))
  assert.ok(!cliCommand({ ...first, effort: 'invalid' }, 'x', [], dir).args.includes('-c'))
  const opus = crew.find((a) => a.id === 'opus')
  assert.equal(displayModel(opus), 'Opus 5.5 Medium')
  const opts = cliCommand(opus, 'x', [], dir)
  assert.equal(opts.args[opts.args.indexOf('--effort') + 1], 'medium')
  const c = office(t)
  c.capabilities = capabilities
  c.settings({ overrides: { astra: { effort: 'max' } } })
  assert.equal(c.roster(c.project()).find((a) => a.id === 'astra').effort, 'max')
  assert.throws(() => c.settings({ overrides: { astra: { effort: 'low' } } }))
})
test('alternative effort does not make a second vote or route to a nonexistent hosted model', () => {
  const variants = ['gemini-4-neon-medium', 'gemini-4-carbon-xhigh', 'gemini-4-neon-high']
  assert.deepEqual(siblingEfforts('gemini-4-neon-high', variants), [variants[0], variants[2]])
  assert.equal(modelIdentity(agent('neon')), modelIdentity({ ...agent('neon'), model: variants[0] }))
  assert.equal(modelIdentity(agent('opus')), modelIdentity({ ...agent('opus'), model: 'opus' }))
})
test('Cursor shared and scoped usage never doubles money and never blocks another scope by mistake', () => {
  const ctx = opts(),
    provider = {
      status: 'ok',
      windows: [
        windowOf(50, { period: 'month', scope: 'all', money: { used: 10, cap: 20, currency: 'USD' } }),
        windowOf(100, { period: 'month', scope: 'api' }),
        windowOf(20, { period: 'month', scope: 'auto' }),
      ],
    }
  ctx.snapshot = normalizeSnapshot({ schema: 1, at: ctx.now, providers: { cursor: provider } })
  const g = agent('grok'),
    a = agent('cursorAstra'),
    c = agent('composer')
  assert.deepEqual([modelPool(g), modelPool(a), modelPool(c)], ['all', 'api', 'auto'])
  assert.equal(statusOf(g, ctx).ready, true)
  assert.equal(statusOf(a, ctx).ready, false)
  assert.equal(statusOf(c, ctx).ready, true)
  assert.deepEqual(
    applicable(ctx.snapshot, a).map((w) => w.scope),
    ['all', 'api'],
  )
  assert.equal(applicable(ctx.snapshot, a).filter((w) => w.money).length, 1)
})
test('Claude shared limit rests every native seat while Google Opus stays dispatchable', () => {
  const ctx = opts()
  ctx.snapshot = normalizeSnapshot({
    schema: 1,
    at: ctx.now,
    providers: {
      claude: {
        status: 'ok',
        windows: [
          windowOf(0),
          windowOf(100, { period: 'week' }),
          windowOf(99, { period: 'week', scope: 'fable' }),
        ],
      },
      google: { status: 'ok', windows: [windowOf(45.697, { scope: 'external' })] },
    },
  })
  for (const id of ['fable', 'opus', 'haiku', 'sonnet']) {
    const q = statusOf(agent(id), ctx)
    assert.equal(q.ready, false)
    assert.ok(q.until > ctx.now)
  }
  assert.equal(statusOf(agent('googleOpus'), ctx).ready, true)
})
