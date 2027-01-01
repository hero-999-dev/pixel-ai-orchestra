import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  accountModels,
  catalogIds,
  cursorQuota,
  reachCommand,
  separateCursor,
  unifiedCursorAsk,
  unifiedRuntime,
  withEffortIds,
} from '../lib/runner.mjs'
import { reachArgs } from '../lib/reach.mjs'
import { cursorReadDue, normalizeSnapshot, withCursorQuota } from '../lib/capacity.mjs'
import { temp } from './helpers.mjs'

const spec = { bin: 'grok', baseArgs: [], unified: true }
test('one CLI serves Cursor only when the unified marker sits beside it', (t) => {
  const root = temp(t)
  const put = (name, files) => {
    const dir = path.join(root, name)
    fs.mkdirSync(dir)
    for (const f of files) fs.writeFileSync(path.join(dir, f), '')
    return dir
  }
  const plain = put('public', ['grok.exe', 'agent.exe'])
  const one = put('one', ['grok.exe', 'agent.exe', 'agent-host.exe'])
  const lone = put('lone', ['agent-host.exe'])
  assert.equal(unifiedRuntime([plain, lone, 'one', ''], true), null)
  assert.deepEqual(unifiedRuntime([plain, '"' + one + '"'], true), {
    bin: path.join(one, 'grok.exe'),
    baseArgs: [],
    unified: true,
  })
})
test('a separate Cursor CLI needs its own name beside it on every platform', (t) => {
  const root = temp(t)
  const put = (name, files) => {
    const dir = path.join(root, name)
    fs.mkdirSync(dir)
    for (const f of files) fs.writeFileSync(path.join(dir, f), '')
    return dir
  }
  const grok = put('grok', ['grok', 'agent', 'grok.exe', 'agent.exe'])
  const own = put('own', ['cursor-agent', 'cursor-agent.exe', 'agent.exe'])
  const shared = put('shared', ['cursor-agent', 'agent', 'grok', 'agent-host'])
  assert.equal(separateCursor([grok, shared, 'own'], false), null)
  assert.equal(separateCursor([grok], true), null)
  assert.equal(separateCursor([grok, own], false).bin, path.join(own, 'cursor-agent'))
  assert.equal(separateCursor([grok, own], true).bin, path.join(own, 'agent.exe'))
  assert.equal(unifiedRuntime([grok, shared], false).bin, path.join(shared, 'grok'))
})
test('answer turns offer no file tool, keep the text out of the arguments and never bypass permissions', (t) => {
  const dir = temp(t),
    text = 'PRIVATE-TEXT'
  const { args, input } = unifiedCursorAsk({ pool: 'cursor', model: 'composer-2.5' }, text, dir, true)
  assert.equal(input, '')
  assert.equal(fs.readFileSync(path.join(dir, 'brief.md'), 'utf8'), text)
  assert.ok(!args.join(' ').includes(text))
  assert.equal(args[args.indexOf('--tools') + 1], 'todo_write')
  assert.equal(args[args.indexOf('--permission-mode') + 1], 'plan')
  assert.equal(args[args.indexOf('--model') + 1], 'composer-2.5')
  assert.equal(args[args.indexOf('--output-format') + 1], 'stream-json')
  assert.ok(args.includes('--include-partial-messages'))
  assert.throws(() => unifiedCursorAsk({ pool: 'cursor' }, text, dir))
})
test('read stays in plan mode with read-only tools; only full edits; the old Cursor table is unchanged', (t) => {
  const o = { root: '/p', staging: '/s', unified: true }
  const read = reachArgs({ pool: 'cursor', model: 'm' }, 'read', o).args
  const full = reachArgs({ pool: 'cursor', model: 'm' }, 'full', { ...o, incremental: true }).args
  assert.equal(read[read.indexOf('--permission-mode') + 1], 'plan')
  assert.equal(read[read.indexOf('--tools') + 1], 'Read,Grep,Glob')
  assert.equal(full[full.indexOf('--permission-mode') + 1], 'bypassPermissions')
  assert.ok(!full.includes('--tools') && full.includes('stream-json'))
  for (const a of [read, full]) assert.equal(a[a.indexOf('--cwd') + 1], '/p')
  assert.ok(reachArgs({ pool: 'cursor' }, 'read', { ...o, unified: false }).args.includes('--workspace'))
  const work = temp(t)
  const plan = reachCommand({ pool: 'cursor', model: 'm' }, 'SECRET', [], work, false, { reach: 'read', root: temp(t) }, true)
  assert.ok(!plan.args.join(' ').includes('SECRET') && plan.input === '')
  assert.equal(fs.readFileSync(path.join(work, 'brief.md'), 'utf8'), 'SECRET')
})
const list = [
  'You are logged in with cursor.com.',
  '',
  'Default model: grok-4.7',
  'Available models:',
  '  - default',
  '  * grok-4.7 (default)',
  '  - composer-2.5',
].join('\n')
const cache = JSON.stringify({
  identity: 'someone@example.com',
  models: {
    '0000': {
      name: 'grok-4.7',
      legacySlugs: ['grok-4.7', 'grok-4.7-low'],
      variants: [{ legacySlug: 'grok-4.7-xhigh' }, { legacySlug: 'someone@example.com' }, {}],
    },
    '0001': { name: 'gpt-9', legacySlugs: ['gpt-9-high'] },
  },
})
test('the bulleted list and exact effort ids are read, nothing else from the cache', async () => {
  assert.deepEqual(catalogIds(list), ['grok-4.7', 'composer-2.5'])
  const all = ['grok-4.7', 'composer-2.5', 'grok-4.7-low', 'grok-4.7-xhigh']
  assert.deepEqual(withEffortIds(['grok-4.7', 'composer-2.5'], cache), all)
  for (const bad of ['', 'no json', '{"models":3}', '{"models":{"a":null}}'])
    assert.deepEqual(withEffortIds(['grok-4.7'], bad), ['grok-4.7'])
  const probe = async () => ({ code: 0, stdout: list, stderr: '' })
  assert.deepEqual((await accountModels('cursor', null, probe, spec, () => cache)).models, all)
  assert.deepEqual((await accountModels('grok', null, probe, spec, () => cache)).models, all.slice(0, 2))
})
test('a Grok account login does not count as a Cursor sign-in', async () => {
  const probe = async () => ({ code: 0, stdout: list.replace('cursor.com', 'grok.com'), stderr: '' })
  assert.equal((await accountModels('cursor', null, probe, spec, () => '')).access, 'signed_out')
  assert.equal((await accountModels('grok', null, probe, spec, () => '')).access, 'catalogue')
  const silent = async () => ({ code: 0, stdout: list.split('\n').slice(2).join('\n'), stderr: '' })
  assert.equal((await accountModels('cursor', null, silent, spec, () => '')).access, 'unknown')
  assert.equal((await accountModels('cursor', null, silent, { bin: 'agent', baseArgs: [] })).access, 'catalogue')
})
test('an old or expired ClaWus row gives way to a current CLI reading and comes back without it', () => {
  const now = Date.now(), day = 86400000
  const w = { scope: 'all', period: 'month', used: 2, reset: now + 9 * day, observed: now }
  const snap = (x, status = 'ok') => ({ at: now, providers: { cursor: { status, windows: [{ ...w, ...x }] } } })
  for (const s of [snap({ observed: now - 3 * day }), snap({ observed: now - 3 * day }, 'unavailable'), snap({ observed: now - 1000, reset: now - 500 })]) {
    const out = withCursorQuota(s, w, now)
    assert.equal(out.providers.cursor.windows[0], w)
    assert.deepEqual(withCursorQuota(out, null, now), s)
  }
  const old = { ...w, observed: now - 2 * day }
  const newer = snap({ observed: now - 1.5 * day })
  assert.equal(withCursorQuota(newer, old, now), newer)
  assert.equal(withCursorQuota(snap({ observed: now - 3 * day }), old, now).providers.cursor.status, 'unavailable')
  assert.deepEqual(withCursorQuota(withCursorQuota({ at: 0, providers: {} }, w, now), null, now), { at: 0, providers: {} })
})
test('the CLI reading is repeated soon after a reset or a failure, but not forever', () => {
  const now = Date.now(), min = 60000
  const due = (ago, more) => cursorReadDue({ checked: now - ago * min, ...more }, now)
  assert.ok(due(16) && cursorReadDue({}, now))
  assert.ok(!due(5) && !due(1, { misses: 1 }) && !due(5, { misses: 4 }))
  assert.ok(due(3, { misses: 1 }) && due(3, { share: { reset: now - min } }))
  assert.ok(!due(3, { share: { reset: now + min } }) && !due(3, { share: { reset: now - 40 * min } }))
})
test('the monthly share comes from the official usage command and never replaces a valid ClaWus row', async () => {
  const data = { status: 'ok', plan: 'Pro', period: 'monthly', usedPercent: 10, resetsAt: new Date(Date.now() + 864e5).toISOString(), partialFailure: null }
  const ask = (d, code = 0) =>
    cursorQuota(null, async () => ({ code, stdout: 'waiting\n' + JSON.stringify(d), stderr: '' }), spec)
  const w = await ask(data)
  assert.equal(w.used, 10)
  assert.equal(w.reset, Date.parse(data.resetsAt))
  assert.ok(!JSON.stringify(w).includes('Pro'))
  for (const d of [{ status: 'error' }, { ...data, usedPercent: null }, { ...data, usedPercent: -1 }, { ...data, period: 'weekly' }, { ...data, partialFailure: 'x' }])
    assert.equal(await ask(d), null)
  assert.equal(await ask(data, 1), null)
  assert.equal(await cursorQuota(null, () => assert.fail(), { bin: 'agent', baseArgs: [] }), null)
  const empty = normalizeSnapshot(null)
  const filled = withCursorQuota(empty, w)
  assert.equal(filled.providers.cursor.status, 'ok')
  assert.deepEqual(empty.providers, {})
  const later = { ...w, used: 2 }
  assert.equal(withCursorQuota(filled, later).providers.cursor.windows[0].used, 2)
  for (const row of [{ status: 'ok', windows: [w] }, { status: 'disabled', windows: [] }, { status: 'missing', manual: true, windows: [] }]) {
    const snap = { ...empty, providers: { cursor: row } }
    assert.equal(withCursorQuota(snap, later), snap)
  }
  const locked = { ...empty, providers: { cursor: { status: 'managed_login', windows: [] } } }
  assert.equal(withCursorQuota(locked, w).providers.cursor.windows.length, 1)
  assert.equal(withCursorQuota(locked, null), locked)
})
