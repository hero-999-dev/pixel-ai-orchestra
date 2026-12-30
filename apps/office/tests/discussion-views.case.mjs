import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildSync } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fixture, office, finish, temp } from './helpers.mjs'
import { OfficeError } from '../lib/capacity.mjs'
import { LANGUAGES } from '../lib/i18n.mjs'
import { renderReport } from '../lib/workspace.mjs'
import { planStamp } from '../lib/discuss.mjs'

// docs/karar-PAO-69A.md: what the owner sees of a team discussion.
const here = fileURLToPath(new URL('../', import.meta.url))
const FOUR = ['astra', 'opus', 'mistral', 'grok']
const count = (html, part) => html.split(part).length - 1
const said = (round, voice) => ({ type: 'message', stage: 'opinion', round, voice })

test('team discussion views', async (t) => {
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
  const { draw, discussionRows, discussionProgress, enterKey } = createRequire(import.meta.url)(outfile)
  // Mistral cannot answer the first round.
  const turn = async (req) => {
    if (req.call.stage === 'opinion' && req.call.round === 1 && req.agent.id === 'mistral')
      throw new OfficeError('timeout', 'No answer')
    return fixture(req)
  }
  const c = office(t, { turn })
  c.updateProject({ mode: 'live', members: FOUR, boss: 'opus', rules: { discuss: true } })
  const idle = c.state()
  const j = await finish(c, c.newRun({ request: 'Plan the next release' }))
  const s = c.state()

  await t.test('rounds and silent voices are placed around the answers', () => {
    const j = {
      discuss: {
        round: 2,
        voices: ['V1', 'V2', 'V3'].map((id) => ({ id, seats: [id] })),
        absent: [
          { voice: 'V3', round: 1, reason: 'x' },
          { voice: 'V1', round: 2, reason: 'y' },
        ],
      },
      events: [],
    }
    const note = { type: 'note' }
    const joint = { type: 'message', stage: 'joint' }
    const a = said(1, 'V1')
    const b = said(1, 'V2')
    const d = said(2, 'V2')
    j.events = [note, a, b, d, joint]
    const [gone1, gone2] = j.discuss.absent
    assert.deepEqual(discussionRows(j.events, j), [
      { event: note },
      { round: 1 },
      { event: a },
      { event: b },
      { absent: [gone1] },
      { round: 2 },
      { event: d },
      { absent: [gone2] },
      { event: joint },
    ])
    assert.equal(discussionProgress(j), '1/3 ses · 2. tur')
    // A round in which nobody answered still shows who was asked.
    j.discuss.absent = [gone2]
    j.events = [a, joint]
    assert.deepEqual(discussionRows(j.events, j), [
      { round: 1 },
      { event: a },
      { round: 2 },
      { absent: [gone2] },
      { event: joint },
    ])
    // Every other job keeps its rows as they are.
    assert.deepEqual(discussionRows([note, a], {}), [{ event: note }, { event: a }])
  })

  await t.test('the chat shows who said what, who agrees, what stayed open and one start button', () => {
    const html = draw('office', s)
    assert.equal(j.status, 'review')
    assert.equal(count(html, 'class="roundline"'), 2)
    const opinions = j.events.filter((m) => m.type === 'message' && m.stage === 'opinion')
    assert.equal(count(html, 'class="opinion-head"'), opinions.length)
    assert.match(html, /bağımsız görüşler/)
    assert.match(html, /karşılıklı eleştiri/)
    assert.match(html, /class="note absent"/)
    assert.match(html, /class="standing"/)
    assert.match(html, /class="stance agree">Katılıyor/)
    assert.match(html, /Sorulara yanıtın/)
    assert.ok(html.includes(j.final.questions[0]))
    assert.equal(count(html, 'Bu planla işe başla'), 1)
    assert.match(html, /Onayla/)
    // A plan is not a delivery: nothing to rate or revise.
    assert.doesNotMatch(html, /İyileştirilmeli/)
  })

  await t.test('opinions stay one line until opened and objections name the model', () => {
    const m = s.job.events.find((x) => x.stage === 'opinion' && x.objections?.length)
    assert.ok(m)
    const html = draw('opinion', s, { m: { ...m, summary: '<b>short</b>' } })
    assert.match(html, /aria-expanded="false"/)
    assert.match(html, /&lt;b&gt;short/)
    assert.doesNotMatch(html, /class="opinion-body"/)
  })

  await t.test('five modes are offered and more calls than the limit need the exact number', () => {
    const html = draw('office', idle)
    const list = html.slice(html.indexOf('class="modepick"'))
    assert.equal(count(list.slice(0, list.indexOf('</select>')), '<option'), 5)
    assert.match(html, /4 ses · 2 tur · en fazla 9 çağrı · dosya değişmez/)
    assert.doesNotMatch(html, /çağrıyla başlat/)
    const low = structuredClone(idle)
    low.projects.find((p) => p.id === low.current).rules.maxCalls = 8
    assert.match(draw('office', low), /9 çağrıyla başlat/)
  })

  await t.test('rules, details and delivery speak about a plan', () => {
    assert.match(draw('rules', s), /4 ses/)
    assert.match(draw('details', s), /Ortak planı aç/)
    const html = draw('delivery', s)
    assert.match(html, /class="standing"/)
    assert.match(html, /Kalan görüş ayrılıkları/)
    assert.doesNotMatch(html, /Düzeltme iste/)
  })

  await t.test('the report prints the plan with headings, not with Markdown marks', () => {
    const html = renderReport({ ...j, final: { ...j.final, answer: '## A <i>\n1. **Step** do\n- risk' } })
    assert.match(html, /<b>A &lt;i&gt;<\/b>\n1\. <b>Step<\/b> do\n• risk/)
    const plain = renderReport({ ...j, discuss: undefined, final: { ...j.final, answer: '## A' } })
    assert.match(plain, /class="reply">## A</)
  })

  // docs/karar-PAO-75A.md
  await t.test('a vote: the count, the ballots, the option to start and every language', async (t) => {
    const voted = async (choices) => {
      const c = office(t, {
        turn: async (req) => {
          const out = await fixture(req)
          if (req.call.stage !== 'ballot') return out
          return { ...out, text: JSON.stringify({ choice: choices[req.call.voice], answer: 'Because ' + req.call.voice }) }
        },
      })
      c.updateProject({ mode: 'live', members: FOUR, boss: 'opus', rules: { discuss: true, discussEnd: 'vote' } })
      const idle = c.state()
      const j = await finish(c, c.newRun({ request: 'Plan the next release', callsOK: 13 }))
      assert.equal(j.status, 'review', j.problem)
      return { idle, j, s: c.state() }
    }
    const won = await voted({ V1: 'O1', V2: 'O1', V3: 'O2', V4: 'none' })
    assert.match(draw('office', won.idle), /4 ses · 2 tur · sonunda oylama · en fazla 13 çağrı · dosya değişmez/)
    assert.match(draw('rules', won.s), /Tartışmanın sonu/)
    const html = draw('office', won.s)
    assert.equal(count(html, 'class="roundline"'), 3)
    assert.equal(count(html, 'class="opinion-head"'), 12)
    assert.equal(count(html, 'class="stance chosen"'), 3)
    assert.match(html, /class="stance none">Çekimser/)
    assert.equal(count(html, 'class="voteboard"'), 1)
    assert.equal(count(html, 'class="voterow won"'), 1)
    assert.match(html, /<option value="O1" selected="">/)
    assert.match(html, /Bu seçenekle işe başla/)
    assert.match(draw('details', won.s), /Oylama sonucunu aç/)
    assert.match(draw('delivery', won.s), /class="voteboard"/)
    const tie = await voted({ V1: 'O1', V2: 'O1', V3: 'O2', V4: 'O2' })
    const open = draw('office', tie.s)
    assert.doesNotMatch(open, /voterow won/)
    assert.match(open, /Seçeneği seç/)
    assert.match(open, /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Bu seçenekle işe başla/)
    const other = structuredClone(won.s)
    other.job.events = other.job.events.filter((m) => m.type === 'message')
    other.job.final.answer = 'saved in the language of the job'
    for (const ui of LANGUAGES.map(([id]) => id).filter((id) => id !== 'tr'))
      for (const part of ['office', 'rules', 'details', 'delivery', 'queue']) {
        const text = draw(part, other, { ui })
        assert.doesNotMatch(text, /undefined|\{[nkrt]|\{title\}/, ui + ' ' + part)
        assert.deepEqual(text.match(/.{60}(Oylama|Çekimser|Seçene|seçenek|Tartışmanın).{20}/g), null, ui + ' ' + part)
      }
  })

  await t.test('all languages show the discussion without Turkish leftovers', () => {
    // Saved event texts stay in the language the job ran in.
    const other = structuredClone(s)
    other.job.events = other.job.events.filter((m) => m.type === 'message')
    other.job.final.answer = 'saved in the language of the job'
    for (const ui of LANGUAGES.map(([id]) => id)) {
      for (const part of ['office', 'rules', 'details', 'delivery', 'queue']) {
        const html = draw(part, other, { ui })
        assert.doesNotMatch(html, /undefined|\{[nkr]\}/, ui + ' ' + part)
        if (ui !== 'tr')
          assert.doesNotMatch(
            html,
            /Bu planla işe başla|Sorulara yanıtın|bağımsız görüşler|Katılıyor|Tartış|açık görüş ayrılığı|dosya değişmez/,
            ui + ' ' + part,
          )
      }
    }
  })

  await t.test('a started plan opens its job and the job names the plan', async () => {
    const id = await c.dispatch('startPlan', { id: j.id, stamp: planStamp(j), mode: 'solo', answers: 'The team' })
    await finish(c, id)
    const work = draw('office', c.state())
    assert.match(work, /Ekibin ortak planından başladı/)
    assert.doesNotMatch(work, /class="roundline"|class="planstart"|class="standing"/)
    await c.dispatch('select', { job: j.id })
    const back = draw('office', c.state())
    assert.match(back, /Başlayan işi aç/)
    assert.doesNotMatch(back, /Bu planla işe başla/)
  })

  await t.test('a failed opinion is told once, by the line that names the model', () => {
    const raw = j.events.filter((e) => e.stage === 'opinion' && e.type === 'warning')
    assert.equal(raw.length, 1)
    assert.ok(!discussionRows(j.events, j).some((row) => row.event === raw[0]))
    // Failures of the plan call and of every other job stay.
    const late = { type: 'warning', stage: 'joint' }
    assert.ok(discussionRows([late], j).some((row) => row.event === late))
    assert.deepEqual(discussionRows(raw, {}), [{ event: raw[0] }])
    assert.equal(count(draw('office', s), 'No answer'), 1)
  })

  await t.test('an older position names its round and a voice without one is listed', () => {
    const old = structuredClone(s)
    const [a, b, d] = old.job.discuss.voices.map((v) => v.id)
    old.job.events = old.job.events.filter(
      (m) => m.stage !== 'opinion' || (m.voice !== d && !(m.voice === b && m.round === 2)),
    )
    old.job.discuss.round = 3
    for (const m of old.job.events.filter((x) => x.voice === a && x.round === 2)) m.round = 3
    const html = draw('delivery', old)
    const box = html.slice(html.indexOf('class="standing"'), html.indexOf('görüş ayrılığı', html.indexOf('class="standing"')))
    const text = box.replace(/<[^>]+>/g, '|')
    assert.match(text, /\(2\. tur\)/)
    assert.doesNotMatch(text, /\(3\. tur\)/)
    const none = text.slice(text.indexOf('Tavır bildirmedi'))
    assert.match(none, /^Tavır bildirmedi\|+2\|/)
    assert.match(none, /\(1\. tur\)/)
    assert.equal(count(none, 'tur)'), 1)
    // Everybody answered the last round: no round and no extra line.
    assert.doesNotMatch(draw('delivery', s), /Tavır bildirmedi/)
  })

  await t.test('two seats of one model are no discussion: the hint says so and sending is off', () => {
    const one = structuredClone(idle)
    const opus = one.roster.find((a) => a.id === 'opus')
    for (const a of one.roster) Object.assign(a, { model: opus.model })
    for (const ui of LANGUAGES.map(([id]) => id)) {
      const html = draw('office', one, { ui })
      const hint = html.match(/<button class="discusshint short"[^>]*>([^<]*)</)
      assert.ok(hint, ui)
      assert.match(hint[1], /^\D{20,}$/, ui)
      if (ui !== 'tr') assert.doesNotMatch(hint[1], /Tartışma/)
    }
    assert.match(draw('office', one), /disabled="" title="Tartışma için en az iki farklı model seç\."|title="Tartışma için en az iki farklı model seç\."[^>]* disabled=""/)
    assert.doesNotMatch(draw('office', idle), /discusshint short/)
  })

  await t.test('Enter sends, but never agrees to a number above the limit', () => {
    const key = (more = {}) => ({ key: 'Enter', nativeEvent: {}, ...more })
    assert.equal(enterKey(key(), null), 'send')
    assert.equal(enterKey(key(), { consent: false }), 'send')
    assert.equal(enterKey(key(), { consent: true }), 'button')
    assert.equal(enterKey(key({ shiftKey: true }), { consent: true }), null)
    assert.equal(enterKey(key({ nativeEvent: { isComposing: true } }), null), null)
    assert.equal(enterKey(key({ key: 'a' }), null), null)
  })

  await t.test('the running line of a discussion keeps its buttons together, other jobs keep theirs', () => {
    const run = structuredClone(s)
    Object.assign(run.job, { status: 'running', stage: 'opinion', final: null })
    const html = draw('office', run)
    assert.match(html, /class="runline talk"/)
    const buttons = html.slice(html.indexOf('class="runbuttons"'))
    assert.match(buttons.slice(0, 900), /Duraklat[^]*İptal et/)
    const { discuss: _, ...plain } = run.job
    assert.match(draw('office', { ...run, job: { ...plain, stage: 'branch' } }), /class="runline"/)
  })

  await t.test('without its discussion a started job names the plan but offers no dead link', async () => {
    const work = c.getJob(j.id).startedJob
    await c.dispatch('select', { job: work })
    assert.match(draw('office', c.state()), /<button class="note revision"/)
    await c.dispatch('forget', { id: j.id })
    const gone = draw('office', c.state())
    assert.equal(c.state().job.id, work)
    assert.match(gone, /<div class="note">[^]*Ekibin ortak planından başladı/)
    assert.doesNotMatch(gone, /<button class="note revision"|Önceki teslim/)
  })

  await t.test('other modes show nothing of a discussion', async (t) => {
    for (const rules of [{ pair: true }, { pair: false }]) {
      const c = office(t)
      c.updateProject({ mode: 'live', members: FOUR, boss: 'opus', rules })
      await finish(c, c.newRun({ request: 'Build it' }))
      const html = draw('office', c.state())
      assert.doesNotMatch(html, /class="(roundline|opinion|standing|planstart)|dosya değişmez/)
      assert.match(html, /İyileştirilmeli/)
    }
  })
})
