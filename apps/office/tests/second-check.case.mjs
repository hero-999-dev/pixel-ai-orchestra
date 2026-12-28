import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import path from 'node:path'
import { after, office, fixture, finish, temp, testImage } from './helpers.mjs'
import { OfficeError } from '../lib/capacity.mjs'
import { independentOfFinal } from '../lib/quality.mjs'
import { draftKey, keepDraft, transitionChatDraft } from '../lib/drafts.mjs'
import { LANGUAGES, setLanguage, tx, countLabel } from '../lib/i18n.mjs'

// docs/karar-PAO-74A.md: one message of a single-model project, checked by a second model.
const here = fileURLToPath(new URL('../', import.meta.url))
const solo = (t, options = {}, change = {}) => {
  const trace = []
  const c = office(t, {
    ...options,
    turn: async (req) => {
      trace.push({ stage: req.call.stage, agent: req.agent.id, photos: req.call.usePhotos })
      return (options.turn || fixture)(req)
    },
  })
  c.updateProject({ mode: 'live', direct: true, boss: 'astra', ...change })
  return { c, trace }
}
const saved = (c) => {
  const { direct, smart, rules, members, boss, mode } = c.project()
  return structuredClone({ direct, smart, rules, members, boss, mode })
}

test('rule 2: one message runs as a pair and the project keeps its settings', async (t) => {
  const { c, trace } = solo(t)
  const before = saved(c)
  const id = await c.dispatch('run', { request: 'Check this image', photos: [testImage], secondCheck: true })
  const j = await finish(c, id)
  assert.equal(j.status, 'review')
  assert.deepEqual(
    trace.map((x) => [x.stage, x.photos]),
    [
      ['final', true],
      ['quality', true],
    ],
  )
  assert.equal(trace[0].agent, 'astra')
  assert.ok(independentOfFinal(j, j.team.find((a) => a.id === trace[1].agent)))
  assert.equal(j.used, 2)
  assert.equal(j.rules.maxCalls, 2)
  assert.ok(!j.direct)
  assert.deepEqual(saved(c), before)

  // Rule 7: an ordinary chat message continues from it, before approval as well as after.
  const early = await finish(c, c.newRun({ request: 'Already?', parent: j.id }))
  assert.deepEqual([early.direct, early.used, early.parent, c.getJob(j.id).status], [true, 1, j.id, 'review'])
  c.approve(j)
  c.persist(j)
  const next = await finish(c, c.newRun({ request: 'And now?', parent: j.id }))
  assert.equal(next.status, 'done')
  assert.equal(next.direct, true)
  assert.equal(next.used, 1)
  assert.equal(next.parent, j.id)
  // A checked message can follow a chat message, also with the answer-only choice.
  const again = await finish(c, c.newRun({ request: 'Sure?', parent: next.id, secondCheck: true, answerOnly: true }))
  assert.equal(again.used, 2)
  assert.equal(again.answerDelivery, true)
  assert.equal(again.parent, next.id)
})

test('the general chat has a team, so it can be checked too', async (t) => {
  const { c } = solo(t)
  await c.dispatch('select', { project: 'chat' })
  c.updateProject({ mode: 'live' })
  assert.equal(c.project().kind, 'chat')
  const j = await finish(c, c.newRun({ request: 'Hello', secondCheck: true }))
  assert.equal(j.used, 2)
  assert.equal(c.project().direct, true)
})

test('rule 3: everything but a live single-model message ignores the flag', async (t) => {
  const { c } = solo(t)
  for (const secondCheck of [undefined, false, 1, 'true', {}]) {
    const j = await finish(c, c.newRun({ request: 'Hello', secondCheck }))
    assert.equal(j.direct, true)
    assert.equal(j.used, 1)
  }
  const inbox = { projectId: c.current, via: 'inbox', from: '' }
  assert.equal((await finish(c, c.newRun({ request: 'Hi', secondCheck: true }, null, null, inbox))).used, 1)
  assert.equal((await finish(c, c.inboxRun({ project: c.current, request: 'Hi', secondCheck: true }).job)).used, 1)
  const seat = c.roster(c.project()).find((a) => a.id === 'astra')
  const own = c.newRun(
    { projectId: c.current, mode: 'live', request: 'Hi', model: seat.model, effort: seat.effort, pool: seat.pool, secondCheck: true },
    null,
    seat.id,
  )
  const console_ = await finish(c, own)
  assert.equal(console_.direct, true)
  assert.equal(console_.used, 1)

  c.updateProject({ mode: 'demo' })
  assert.equal(c.getJob(c.newRun({ request: 'Try', secondCheck: true })).direct, true)
  c.updateProject({ mode: 'live', direct: false, smart: false, rules: { pair: false, discuss: false } })
  assert.ok(!c.getJob(c.newRun({ request: 'Team', secondCheck: true })).rules.pair)
})

test('rule 4: one model is refused, and an absent checker ends as in a pair', async (t) => {
  const alone = solo(t, {}, { members: ['astra'] }).c
  assert.throws(() => alone.newRun({ request: 'Hello', secondCheck: true }), /İncelemeler ve bağımsız oylar için/)
  assert.equal((await finish(alone, alone.newRun({ request: 'Hello' }))).used, 1)
  const { c, trace } = solo(t, {
    turn: async (req) => {
      if (req.call.stage === 'quality') throw new OfficeError('provider', 'offline')
      return fixture(req)
    },
  })
  const j = await finish(c, c.newRun({ request: 'Hello', secondCheck: true }))
  assert.equal(j.status, 'review')
  assert.equal(j.quality.verdict, 'unavailable')
  assert.equal(trace.length, 2)
})

test('rule 8: a checked message can be corrected with two named models only', async (t) => {
  const { c } = solo(t)
  const j = await finish(c, c.newRun({ request: 'Hello', secondCheck: true }))
  const checker = j.team.find((a) => a.enabled && independentOfFinal(j, a)).id
  assert.throws(() => c.requestRevision({ id: j.id, request: 'Shorter' }), /aynı çalışma modunu/)
  assert.throws(() => c.requestRevision({ id: j.id, request: 'Shorter', secondCheck: true }), /aynı çalışma modunu/)
  const fixed = await finish(c, c.requestRevision({ id: j.id, request: 'Shorter', pair: { author: 'astra', checker } }))
  assert.equal(fixed.used, 2)
  assert.equal(c.project().direct, true)
})

test('rule 6: the preview counts two calls and saves nothing', async (t) => {
  const { c } = solo(t)
  const before = saved(c)
  const plain = await c.dispatch('forecast', { request: 'Hello' })
  const checked = await c.dispatch('forecast', { request: 'Hello', secondCheck: true })
  assert.equal(plain.expected, 1)
  assert.equal(checked.expected, 2)
  assert.equal(checked.ceiling, 2)
  assert.deepEqual(saved(c), before)
})

test('rule 5: the choice stays with its unsent draft', () => {
  const drafts = new Map()
  const draft = { text: 'yaz', photos: [], names: [], linked: true, skipNotes: false, secondCheck: true }
  assert.equal(transitionChatDraft(drafts, 'a', 'b', draft, { via: 'inbox' }).secondCheck, true)
  assert.equal(drafts.get('b').secondCheck, true)
  assert.ok(!transitionChatDraft(drafts, 'b', 'c', draft, null).secondCheck)
  assert.equal(transitionChatDraft(drafts, 'c', 'b', { ...draft, secondCheck: false, text: '' }, null).secondCheck, true)
  // The choice alone is a draft too.
  keepDraft(drafts, 'd', { ...draft, text: '' })
  assert.equal(drafts.get('d').secondCheck, true)
  keepDraft(drafts, 'd', { ...draft, text: '', secondCheck: false })
  assert.ok(!drafts.has('d'))
})

// The production page as a static render. `seen` keeps every button's props and every state
// setter's calls, so a test can press a button without a window.
async function page(t) {
  const outfile = path.join(temp(t), 'views.cjs')
  const require = createRequire(import.meta.url)
  const seen = (globalThis.__secondCheckSeen = { buttons: [], sets: [], states: 0 })
  after(t, () => delete globalThis.__secondCheckSeen)
  const real = (id) => JSON.stringify(require.resolve(id))
  const shims = {
    react: `const R = require(${real('react')})
      module.exports = { ...R, useState: (first) => {
        const seen = globalThis.__secondCheckSeen, slot = seen.states++, [value, set] = R.useState(first)
        return [value, (next) => { seen.sets.push([slot, next]); set(next) }]
      } }`,
    'react/jsx-runtime': `const J = require(${real('react/jsx-runtime')})
      const keep = (make) => (type, props, key) => {
        if (type === 'button') globalThis.__secondCheckSeen.buttons.push(props)
        return make(type, props, key)
      }
      module.exports = { ...J, jsx: keep(J.jsx), jsxs: keep(J.jsxs) }`,
  }
  await build({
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
    plugins: [
      {
        name: 'watch-react',
        setup(b) {
          b.onResolve({ filter: /^react(\/jsx-runtime)?$/ }, (a) =>
            /[\\/](renderer|tests)$/.test(a.resolveDir) ? { path: a.path, namespace: 'watched' } : undefined,
          )
          b.onLoad({ filter: /.*/, namespace: 'watched' }, (a) => ({ contents: shims[a.path], resolveDir: here }))
        },
      },
    ],
  })
  const { draw } = require(outfile)
  return { seen, draw }
}

test('the composer sends the choice, resets it only after success and hands it to the preview', async (t) => {
  const { draw, seen } = await page(t)
  const { c } = solo(t)
  const open = []
  let refuse = false
  const press = async (s, drafts, find) => {
    Object.assign(seen, { buttons: [], sets: [], states: 0 })
    const calls = []
    const context = {
      open: (name, props) => open.push([name, props]),
      api: async (op, o) => {
        calls.push([op, o])
        if (refuse) throw Error('refused')
        return c.dispatch(op, o)
      },
      safe: async (fn) => fn().catch(() => null),
    }
    const html = draw('office', s, { drafts, context })
    const button = seen.buttons.find(find)
    assert.ok(button, 'button')
    await button.onClick()
    return { calls, html, sets: [...seen.sets] }
  }
  const check = (b) => b['aria-label']?.startsWith('İkinci model denetlesin')
  const send = (b) => b.title?.startsWith('Mesajı gönder')
  const preview = (b) => b.className === 'livehint'
  const draft = (s, secondCheck) =>
    new Map([
      [draftKey(s.current, s.job?.id), { text: 'important', photos: [], names: [], linked: true, secondCheck }],
    ])
  const s = c.state()
  // Which state holds the choice: the one its own button switches.
  const [[slot, off]] = (await press(s, draft(s, true), check)).sets
  assert.equal(off, false)
  assert.deepEqual((await press(s, draft(s, false), check)).sets, [[slot, true]])

  await press(s, draft(s, true), preview)
  await press(s, draft(s, false), preview)
  assert.deepEqual(
    open.map(([name, o]) => [name, o.secondCheck]),
    [
      ['forecast', true],
      ['forecast', false],
    ],
  )

  refuse = true
  const kept = draft(s, true)
  const no = await press(s, kept, send)
  assert.equal(no.calls[0][1].secondCheck, true)
  assert.equal(kept.size, 1)
  assert.ok(!no.sets.some(([n]) => n === slot), 'a refused message keeps the choice')

  refuse = false
  const plain = await press(s, draft(s, false), send)
  assert.equal(plain.calls[0][1].secondCheck, false)
  assert.equal((await finish(c, c.state().job.id)).used, 1)
  const gone = draft(s, true)
  const yes = await press(s, gone, send)
  assert.deepEqual([yes.calls[0][0], yes.calls[0][1].secondCheck], ['run', true])
  assert.equal(gone.size, 0)
  assert.ok(yes.sets.some(([n, v]) => n === slot && v === false), 'a sent message resets it')
  assert.equal((await finish(c, c.state().job.id)).used, 2)

  // An inbox job for one CLI member opens its conversation under the draft.
  const before = { text: 'important', photos: [], names: [], linked: true, secondCheck: true }
  const { job } = c.inboxRun({ project: c.current, request: 'Hi', seat: 'astra' })
  await finish(c, job)
  const cli = c.state()
  assert.equal(cli.job.consoleSeat, 'astra')
  const carried = new Map()
  transitionChatDraft(carried, draftKey(s.current, null), draftKey(cli.current, job), before, cli.job)
  const still = await press(cli, carried, send)
  assert.match(still.html, /İkinci model denetlesin/)
  assert.match(still.html, /Üret ve denetle · 2 çağrı/)
  assert.equal(still.calls[0][1].secondCheck, true)
  assert.equal((await finish(c, c.state().job.id)).used, 2)
  // Without the choice such a conversation has no button.
  assert.doesNotMatch(draw('office', cli), /İkinci model denetlesin/)
})

test('beside another choice a short window shows the button without its name', () => {
  const css = fs.readFileSync(path.join(here, 'renderer/base.css'), 'utf8').replaceAll('\r\n', '\n')
  const short = css.slice(css.indexOf('@media (max-height: 720px)'))
  assert.match(css, /\.choices \{\n {2}display: flex;\n {2}flex-wrap: wrap;/)
  assert.match(short, /\.parent \+ \.check \.checkname,\n {2}\.parent \+ \.check \.checkprice \{\n {4}display: none;/)
  assert.match(short, /\.parent \+ \.check \.checkshort \{\n {4}display: inline;/)
})

test('the composer shows the button, its price and its reason in every language', async (t) => {
  const { draw } = await page(t)
  const { c } = solo(t)
  const s = c.state()
  const drafts = new Map([
    [draftKey(s.current, null), { text: 'x', photos: [], names: [], linked: true, secondCheck: true }],
  ])
  const unescape = (x) => x.replaceAll('&#x27;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&')
  const button = (html, label) =>
    (unescape(html).match(/<button[^>]*class="parent[^"]*"[\s\S]*?<\/button>/g) || []).find((b) => b.includes(label))
  t.after(() => setLanguage('tr'))
  for (const ui of LANGUAGES.map((l) => l.id || l[0] || l)) {
    setLanguage(ui)
    const label = tx('İkinci model denetlesin')
    const why = tx('İkinci denetim için ekibe farklı bir model ekle.')
    const price = countLabel(2, 'çağrı', 'call')
    const both = tx('Üret ve denetle · 2 çağrı')
    const off = draw('office', s, { ui })
    assert.match(button(off, label), /aria-pressed="false"/, ui)
    assert.doesNotMatch(button(off, label), /disabled/)
    assert.ok(!button(off, label).includes(price), ui)
    const on = draw('office', s, { ui, drafts })
    assert.match(button(on, label), /aria-pressed="true"/, ui)
    assert.ok(button(on, label).includes(price), ui)
    assert.ok(unescape(on).includes(tx('Mesajı gönder') + ' · ' + both), ui)
    assert.ok(unescape(on).split(both).length > unescape(off).split(both).length + 2, ui)
    const one = structuredClone(s)
    one.projects.find((p) => p.id === one.current).members = ['astra']
    const blocked = button(draw('office', one, { ui }), label)
    assert.match(blocked, /disabled/)
    assert.ok(blocked.includes(why), ui)
    // Already on: it can still be switched off, never silently dropped.
    const kept = button(draw('office', one, { ui, drafts }), label)
    assert.match(kept, /aria-pressed="true"/)
    assert.doesNotMatch(kept, /disabled/)
  }
  setLanguage('tr')
  for (const change of [
    { mode: 'demo' },
    { direct: false, smart: true },
    { direct: false, rules: { ...c.project().rules, pair: true } },
    { direct: false },
    { direct: false, rules: { ...c.project().rules, discuss: true } },
  ]) {
    const other = structuredClone(s)
    Object.assign(other.projects.find((p) => p.id === other.current), change)
    assert.ok(!draw('office', other, { drafts }).includes('İkinci model denetlesin'), JSON.stringify(change).slice(0, 60))
  }
  // A finished checked message in a single-model project can be corrected.
  const j = await finish(c, c.newRun({ request: 'Hello', secondCheck: true }))
  assert.equal(j.status, 'review')
  assert.match(draw('office', c.state()), /İkinci model denetlesin/)
  const dialog = draw('revision', c.state())
  assert.match(dialog, /Düzelten model/)
  assert.doesNotMatch(dialog, /aynı çalışma modunu/)
})
