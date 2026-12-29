import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildSync } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fixture, office, finish, temp } from './helpers.mjs'
import { LANGUAGES, tx } from '../lib/i18n.mjs'
import { accountPicks, dropAll, leastMembers, pickAll, toggleAccount } from '../lib/team-pick.mjs'

// docs/karar-PAO-76A.md: the owner picks who works on a project.
const here = fileURLToPath(new URL('../', import.meta.url))
const rows = [
  { id: 'opus', pool: 'claude' },
  { id: 'fable', pool: 'claude' },
  { id: 'astra', pool: 'gpt' },
]

test('an account is added whole, then taken out, and the manager stays', () => {
  const [claude, gpt] = accountPicks(rows, ['opus'])
  assert.deepEqual([claude.state, claude.on, gpt.state], ['some', 1, 'none'])
  const all = toggleAccount(['opus'], claude, 'opus')
  assert.deepEqual(all, ['opus', 'fable'])
  const full = accountPicks(rows, all)[0]
  assert.equal(full.state, 'all')
  assert.deepEqual(toggleAccount(all, full, 'opus'), ['opus'])
  assert.deepEqual(toggleAccount(all, full, 'astra'), [])
})

test('bulk choices keep other members and never repeat one', () => {
  assert.deepEqual(pickAll(['neon', 'opus'], rows), ['neon', 'opus', 'fable', 'astra'])
  assert.deepEqual(dropAll(['neon', 'opus', 'astra'], rows, 'astra'), ['neon', 'astra'])
})

test('the smallest team follows the way of working', () => {
  const rules = { reviewers: 3 }
  assert.equal(leastMembers({ direct: true, rules }), 1)
  assert.equal(leastMembers({ smart: true, rules }), 2)
  assert.equal(leastMembers({ rules: { ...rules, pair: true } }), 2)
  assert.equal(leastMembers({ rules: { ...rules, discuss: true } }), 2)
  assert.equal(leastMembers({ rules }), 3)
  assert.equal(leastMembers({ rules: { reviewers: 1 } }), 2)
})

test('only the chosen members work, and other projects keep their own team', async (t) => {
  const called = new Set()
  const c = office(t, {
    turn: async (req) => {
      called.add(req.agent.id)
      return fixture(req)
    },
  })
  const first = c.project().id
  const before = [...c.project().members]
  const id = await c.dispatch('new', { name: 'Two people' })
  assert.notEqual(id, first)
  c.updateProject({ mode: 'live', smart: false, members: ['opus', 'grok'], boss: 'opus', rules: { pair: true } })
  assert.deepEqual([...c.project().members].sort(), ['grok', 'opus'])
  await finish(c, c.newRun({ request: 'Write a short note' }))
  assert.ok(called.size > 0)
  for (const agent of called) assert.ok(['opus', 'grok'].includes(agent), agent)
  assert.deepEqual(c.project(first).members, before)
})

test('the team window and the team size buttons are drawn in every language', async (t) => {
  const outfile = path.join(temp(t), 'views.cjs')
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
  const c = office(t, { turn: fixture })
  c.updateProject({ members: ['opus', 'grok'], boss: 'opus', direct: false, smart: false, rules: { reviewers: 3 } })
  const s = c.state()
  for (const [ui] of LANGUAGES) {
    const html = draw('team', s, { ui })
    for (const text of ['Listedekileri seç', 'Yalnız yönetici kalsın', 'Hesaba göre seç'])
      assert.ok(html.includes(tx(text, ui)), ui + ' ' + text)
    assert.ok(html.includes('teamshort'), ui)
    assert.match(html, /aria-pressed="mixed"/)
    assert.match(draw('office', s, { ui }), /<button[^>]*teamchip/)
  }
  c.updateProject({ smart: true })
  assert.ok(!draw('team', c.state()).includes('teamshort'))
})
