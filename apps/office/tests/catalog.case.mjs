import { test } from 'node:test'
import assert from 'node:assert/strict'
import { catalogIds, accountModels } from '../lib/runner.mjs'
import { quotaPool, modelPool } from '../lib/catalog.mjs'
import { office, finish, temp } from './helpers.mjs'

test('model list reads new CLI formats without storing account identifiers or incidental text', () => {
  const text = [
    'Someone signed in as gpt-5.0@example.com',
    'gpt-hello@example.test',
    'Log notice about grok-4.1',
    'auto - Auto (default)',
    '\u001b[33mcomposer-2.5\u001b[0m - Composer 2.5',
    'gemini-4-neon-high\tGemini Neon',
    'muse-1 - Muse',
    'glm-5.3 - GLM',
    'cursor-grok-4.6-medium - Grok',
    'glm-5.3 - duplicate',
    'other-invalid-model - Other',
  ].join('\r\n')
  assert.deepEqual(catalogIds(text), [
    'auto',
    'composer-2.5',
    'gemini-4-neon-high',
    'muse-1',
    'glm-5.3',
    'cursor-grok-4.6-medium',
  ])
  const many = Array.from({ length: 745 }, (_, i) => 'gpt-' + i + ' - Name').join('\n')
  assert.equal(catalogIds(many).length, 600)
  assert.ok(catalogIds(many).includes('gpt-386'))
})
test('only allowlisted listing commands run, outside the project and with no prompt', async () => {
  let count = 0
  const probe = async (_bin, args, options) => {
    count++
    assert.deepEqual(args, ['index.js', 'models'])
    assert.ok(options.cwd && options.cwd !== process.cwd())
    assert.equal(options.input, undefined)
    return { code: 0, stdout: 'grok-4.7-medium - Grok', stderr: 'contact@example.com' }
  }
  for (const name of ['cursor', 'google', 'grok', 'mistral', 'openaiApi', 'claude', 'other']) {
    const result = await accountModels(name, null, probe, { bin: 'local', baseArgs: ['index.js'] })
    assert.equal(result.access, ['cursor', 'google', 'grok'].includes(name) ? 'catalogue' : 'unsupported')
    assert.ok(!JSON.stringify(result).includes('@'))
  }
  assert.equal(count, 3)
  assert.deepEqual(await accountModels('cursor', null, probe, null), { access: 'missing' })
})
test('Cadre names and model selection persist independently and preserve prior teams and hosting pools', async (t) => {
  const folder = temp(t)
  const c = office(t, { folder, noLive: true })
  const initial = c.state()
  assert.equal(initial.roster.filter((x) => x.enabled).length, 15)
  const original = await finish(c, c.newRun({ request: 'Test', rehearseLimit: false }))
  c.settings({
    overrides: { grok: { name: 'Director', model: 'gpt-6.3-astra-high' }, vibeGlm: { name: '<Test>\u202e' } },
  })
  const row = c.state().roster.find((a) => a.id === 'grok')
  assert.equal(row.name, 'Director')
  assert.equal(row.model, 'gpt-6.3-astra-high')
  assert.equal(quotaPool(row), 'cursor')
  assert.equal(c.getJob(original.id).team.find((a) => a.id === 'grok').name, 'Grok')
  assert.equal(c.state().roster.find((a) => a.id === 'vibeGlm').name, 'Test')
  assert.equal(quotaPool(c.state().roster.find((a) => a.id === 'vibeGlm')), 'mistral')
  await c.close()
  const b = office(t, { folder, noLive: true })
  assert.equal(b.state().roster.find((a) => a.id === 'grok').name, 'Director')
  b.settings({ overrides: { grok: { name: '' } } })
  assert.equal(b.state().roster.find((a) => a.id === 'grok').name, 'Grok')
  assert.equal(b.state().roster.find((a) => a.id === 'grok').model, 'gpt-6.3-astra-high')
})
test('catalogue fallback preserves the dedicated Vibe connection and offers distinct optional managers', async (t) => {
  const c = office(t, { models: ['gpt-6.3-astra'], noLive: true })
  const list = (pool) => c.dispatch('modelList', { pool, refresh: true })
  assert.deepEqual(await list('codex'), { access: 'local', models: ['gpt-6.3-astra'] })
  assert.deepEqual(await list('mistral'), { access: 'presets', models: ['mistral-large-4-0-3', 'glm-5-3', 'mistral-5-0-flash', 'mistral-5-0-nano'] })
  const { withRoster } = await import('../lib/catalog.mjs')
  const named = (o) => withRoster({ mistral: o }).find((a) => a.id === 'mistral').name
  assert.deepEqual([named({}), named({ model: 'mistral-5-0-flash' }), named({ model: 'mistral-5-0-flash', name: 'Mavi' })], ['Mistral 4', 'Mistral 5.0 Flash', 'Mavi'])
  await assert.rejects(list('constructor'))
  const cursor = await list('cursor')
  assert.equal(cursor.access, 'presets')
  const s = c.state()
  for (const id of ['cursorOpus', 'cursorFable', 'cursorAstra']) {
    const seat = s.roster.find((a) => a.id === id)
    assert.equal(seat.enabled, false)
    assert.ok(cursor.models.includes(seat.model))
    assert.equal(quotaPool(seat), 'cursor')
  }
  const opts = s.roster.filter((a) => a.enabled).map((a) => a.id)
  c.updateProject({ members: [...opts, 'cursorFable'], boss: 'cursorFable' })
  const result = await finish(c, c.newRun({ request: 'Fable on Cursor', rehearseLimit: false }))
  assert.equal(result.manager, 'cursorFable')
  assert.equal(c.ledger.attempts(result.id)[0].pool, 'cursor')
  assert.equal(c.ledger.attempts(result.id)[0].model, 'claude-fable-5-2-high')
  assert.equal(modelPool({ pool: 'google', model: 'claude-opus-5-5-high' }), 'external')
})
