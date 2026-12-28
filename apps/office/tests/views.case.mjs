import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildSync } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import path from 'node:path'
import { access, finish, office, temp } from './helpers.mjs'
import { analytics } from '../lib/analytics.mjs'
import { sampleLedger } from './usage-sample.mjs'
const here = fileURLToPath(new URL('../', import.meta.url))
const engine = path.join(here, 'engine/scene.js')
test('Pixel AI Orchestra React views', async (t) => {
  const outfile = path.join(temp(t), 'views.cjs')
  buildSync({
    entryPoints: [path.join(here, 'tests/views.jsx')],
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
  const { draw } = createRequire(import.meta.url)(outfile)
  const c = office(t)
  const now = new Date(2026, 11, 20, 16).getTime()
  const main = sampleLedger(c, now)
  const s = c.state()
  await t.test('PAO-73A: the quota line names one account and keeps it when the readings change order', () => {
    const ask = (pool, left, scope = 'all') => ({ key: pool + '/week/' + scope, pool, period: 'week', scope, left, until: 0, reset: now })
    const line = (asks, ui) => draw('restAsk', { ...s, asks }, { ui })
    const first = line([ask('claude', 4), ask('mistral', 2)], 'tr')
    assert.match(first, /Mistral · Vibe · Hafta/)
    assert.doesNotMatch(first, /Claude Code/)
    assert.match(first, /Molaya alalım mı/)
    // What is left comes before the question, so a narrow window cuts only the renewal.
    assert.match(first, /<b>[^<]*<\/b> <small>%2,0 kaldı<\/small> Kota .*Molaya alalım mı\? <small>Yenileme/)
    assert.match(first, /1\/(<!-- -->)?2/)
    assert.equal(first.match(/<button/g).length, 3)
    assert.match(line([ask('claude', 1), ask('mistral', 2)], 'en'), /Mistral · Vibe · Week/)
    const last = line([ask('claude', 1, 'sonnet')], 'en')
    assert.match(last, /Claude Code · Week · sonnet/)
    assert.doesNotMatch(last, /1\//)
    assert.equal(line([], 'tr'), '')
  })
  await t.test('PAO-73A: a stopped chat shows its text as unfinished, or says that none was kept', async (t) => {
    const o = office(t, { connections: access(), turn: async () => ({ text: 'Ready', usage: { in: 1, out: 1 } }) })
    o.updateProject({ mode: 'live', direct: true, members: ['opus'], boss: 'opus', rules: { apiRouting: 'off' } })
    await finish(o, o.newRun({ request: 'Hello' }))
    const state = o.state()
    const job = { ...state.job, final: null, status: 'cancelled' }
    const show = (more, ui) => draw('office', { ...state, job: { ...job, ...more } }, { ui })
    const kept = { text: 'Half of <b>this</b>', agent: 'opus', at: now, why: 'cancelled' }
    for (const [ui, label, none] of [
      ['tr', /Tamamlanmadı/, /Yarım kalan yanıttan metin saklanamadı/],
      ['en', /Not finished/, /No partial text could be kept/],
      ['de', /Nicht abgeschlossen/, /konnte kein Text aufbewahrt werden/],
    ]) {
      const body = show({ unfinished: kept }, ui)
      assert.match(body, label)
      assert.match(body, /class="message unfinished"/)
      assert.match(body, /Half of <code>&lt;b&gt;/)
      assert.doesNotMatch(body, none)
      assert.match(show({ unfinished: { ...kept, text: '' } }, ui), none)
      assert.doesNotMatch(show({ unfinished: kept, status: 'running' }, ui), /Half of/)
    }
    assert.doesNotMatch(show({}, 'en'), /No partial text/)
  })
  await t.test('reviewer predictions stay distinct from actual tests in both locales', async (t) => {
    const c = office(t)
    c.updateProject({ mode: 'live', smart: true })
    await finish(c, c.newRun({ request: 'Review a new feature.' }))
    const s = c.state()
    s.job.quality.examples = [{ input: '<script>unsafe</script>', expected: 'z', predicted: 'k' }]
    s.job.quality.conflict = true
    for (const ui of ['tr', 'en']) {
      const body = draw('audit', s, { ui })
      assert.match(body, ui === 'tr' ? /Öngörülen/ : /Predicted/)
      assert.match(body, ui === 'tr' ? /çalıştırılmadı/ : /run automatically/)
      assert.doesNotMatch(body, /<script>/)
      assert.match(body, /&lt;script&gt;/)
    }
  })
  await t.test(
    'Auto, project notes, performance and calendar show scoped evidence in both languages',
    async (t) => {
      const c = office(t)
      c.updateProject({ mode: 'live', smart: true })
      await c.dispatch('memory', {
        projectId: c.current,
        version: 0,
        action: 'save',
        kind: 'lesson',
        text: 'Echo <img src=oops>',
        enabled: false,
      })
      const j = await finish(c, c.newRun({ request: 'Add an independent check.' }))
      const s = c.state()
      const mem = draw('memory', s, { ui: 'en' })
      assert.match(mem, /Shared memory/)
      assert.match(mem, /Lesson/)
      assert.match(mem, /&lt;img src=oops&gt;/)
      assert.doesNotMatch(mem, /<img /)
      assert.match(draw('memory', s, { ui: 'tr' }), /Ortak hafıza/)
      assert.match(draw('memory', s, { ui: 'en', fromDelivery: true }), /Allow sharing this note/)
      assert.match(draw('performance', s, { ui: 'en', id: j.final.agent }), /Median tokens/)
      assert.match(draw('performance', s, { ui: 'tr', section: 'pace' }), /Yenileme takvimi/)
      assert.match(draw('decision', s, { ui: 'en', choice: j.smart }), /Independent review requested/)
      assert.match(draw('office', s, { ui: 'en' }), /Helpful/)
      assert.match(draw('office', s, { ui: 'tr' }), /İyileştirilmeli/)
      assert.match(draw('rules', s, { ui: 'en' }), /Learn from project results/)
    },
  )
  await t.test('the box for a proposed note starts unticked only for a job from the inbox', async (t) => {
    const c = office(t)
    c.updateProject({ mode: 'live', smart: true })
    const j = await finish(c, c.newRun({ request: 'Add an independent check.' }))
    const s = c.state()
    Object.assign(s.job, { status: 'review', suggestNote: true })
    s.job.quality.verdict = 'pass'
    s.job.final.projectNote = 'Thresholds are kept in seconds.'
    const box = (view, via, skipDecision) => {
      s.job.via = via
      const html = draw(view, s, { ui: 'en', skipDecision })
      assert.match(html, /Thresholds are kept in seconds/)
      const ticked = /remember-decision"><label><input type="checkbox"[^>]*checked/.test(html)
      assert.equal(/Approve &amp; save/.test(html), ticked, 'the button says what the box says')
      return ticked
    }
    for (const view of ['office', 'delivery']) {
      assert.equal(box(view, undefined), true)
      assert.equal(box(view, 'inbox'), false)
      // The owner's own choice wins either way.
      assert.equal(box(view, undefined, { [j.id]: true }), false)
      assert.equal(box(view, 'inbox', { [j.id]: false }), true)
    }
  })
  await t.test(
    'model card presents chat, safely escaped visible drafts, direction, role and receipts in both locales',
    () => {
      const agent = s.roster.find((a) => a.id === 'opus')
      const at = Date.now() - 2450
      const props = {
        agent,
        run: { agent },
        row: {
          actor: agent.id,
          type: 'message',
          stage: 'quality',
          at,
          text: '<img src=oops> **OK**',
          feedback: 'pass',
        },
      }
      const html = draw('activity', s, { ...props, ui: 'en' })
      assert.match(html, /&lt;img src=oops&gt;/)
      assert.doesNotMatch(html, /<img /)
      assert.match(html, /<strong>OK/)
      const route = draw('activity', s, {
        ...props,
        ui: 'tr',
        row: {
          type: 'route',
          actor: agent.id,
          at,
          stage: 'branch',
          text: 'Job',
          attempt: { total: 431, notes: 2, finished: at + 1000 },
        },
      })
      assert.match(route, /431 token/)
      assert.match(route, /Ortak hafıza/)
      const pulse = { preview: { answer: '<script>invalid', summary: 'Public' }, at, bytes: 320 }
      const live = draw('reply', s, { agent, pulse, ui: 'tr' })
      assert.match(live, /Canlı taslak/)
      assert.match(live, /Yanıt yazılıyor/)
      assert.match(live, /&lt;script&gt;/)
      assert.match(draw('reply', s, { agent, pulse, ui: 'en' }), /Live draft/)
      const locked = draw('messageBox', s, { seat: agent.id, ui: 'tr' })
      assert.match(locked, /CLI mesajı/)
      assert.doesNotMatch(locked, /<select/)
    },
  )
  await t.test('employee picker exposes host-specific choices and a separate display name', () => {
    for (const id of ['astra', 'mistral', 'vibeGlm', 'cursorAstra', 'cursorFable', 'cursorOpus', 'neon']) {
      const en = draw('person', s, { id, ui: 'en' })
      assert.match(en, /work-feed/)
      assert.match(en, /Activity feed/)
      assert.ok(en.includes('Office name') && en.includes('Choose from list'))
      assert.ok(en.includes(s.roster.find((a) => a.id === id).model))
      const tr = draw('person', s, { id, ui: 'tr' })
      assert.ok(tr.includes('Ofisteki ad') && tr.includes('Listeden seç'))
    }
  })
  await t.test(
    'chat formats lists, tables and code without activating remote links, images or markup',
    () => {
      const text =
        '## Office\n\n- **Daily**\n- Weekly\n\n| Model | Total |\n|---|---|\n| GLM | 1200 |\n\n~~~js\nhello()\n~~~\n\n' +
        '[Example](https://example.com) ![signal](https://example.com/pic.png)\n\n<script>1</script>'
      const html = draw('answer', s, { text, ui: 'en' })
      assert.match(html, /<strong>Daily<\/strong>/)
      assert.match(html, /<table>/)
      assert.match(html, /Copy code/)
      assert.match(html, /Copy link/)
      assert.match(html, /&lt;script&gt;/)
      assert.doesNotMatch(html, /<(?:a |img|iframe|script|form|object|link)\b/i)
    },
  )
  await t.test(
    'both a full allocation and a missing-meter plan render without any real providers',
    async () => {
      const plan = await c.dispatch('forecast')
      const result = draw('forecast', s, { plan, ui: 'en' })
      assert.ok(result.includes('By subscription'))
      assert.ok(result.includes('incomplete quota data') && result.includes('estimate-bar unknown'))
      const blocked = await c.dispatch('forecast', { strict: true })
      assert.ok(draw('forecast', s, { plan: blocked, ui: 'tr' }).includes('Planı kontrol et'))
    },
  )
  await t.test('single chat labels do not imply approval and use singular calls', () => {
    const state = structuredClone(s)
    state.projects.find((p) => p.id === state.current).direct = true
    const row = {
      id: 'message',
      title: 'Final title',
      firstTitle: 'First title',
      direct: true,
      status: 'done',
      mode: 'live',
      calls: 2,
      turns: 2,
      created: now,
    }
    const html = draw('history', state, { row, ui: 'en' })
    assert.match(html, /Completed/)
    assert.doesNotMatch(html, /Approved/)
    assert.ok(
      html.includes('First title') &&
        html.includes('Final title') &&
        html.includes('View usage for this conversation'),
    )
    const rules = draw('rules', state, { ui: 'en' })
    assert.match(rules, /1 call ·/)
    assert.doesNotMatch(rules, /1 calls/)
  })
  await t.test('both languages cover the office, F1, settings and workflow controls', () => {
    for (const ui of ['tr', 'en']) {
      assert.ok(draw('office', s, { ui }).includes('Pixel AI Orchestra'))
      assert.ok(draw('guide', s, { ui }).includes(ui === 'tr' ? 'İlk görev' : 'First task'))
      assert.ok(draw('settings', s, { ui }).includes('Whisper'))
      assert.ok(
        draw('rules', s, { ui }).includes(ui === 'tr' ? 'Her iş kolunu incele' : 'Review every branch'),
      )
    }
  })
  await t.test('a very small nonzero subscription charge retains its currency and bounded percent', () => {
    const q = {
      windows: [
        {
          scope: 'all',
          period: 'month',
          source: 'service',
          observed: now,
          reset: now + 8640000,
          fresh: true,
          used: 0.00016,
          projected: 0.00016,
          money: { used: 0.0002, cap: 127.5, currency: 'EUR' },
        },
      ],
    }
    const html = draw('quotas', s, { q, ui: 'en' })
    assert.ok(html.includes('0.0002') && html.includes('127.5') && html.includes('EUR'))
    assert.ok(html.includes('&lt;0.1%') && html.includes('&gt;99.9%'))
  })
  await t.test('efficiency shares distinguish absent receipts and estimates in both languages', () => {
    const data = analytics(c.ledger, c.projects, { split: 'model' }, now)
    Object.assign(data.total, { finished: 4, tokens: 100, estimatedCalls: 1 })
    Object.assign(data.performance, {
      auditCost: { calls: 2, missing: 1, tokens: 25, estimated: 1 },
      failedCost: { calls: 1, missing: 1, tokens: 0, estimated: 0 },
    })
    const en = draw('efficiency', s, { data, ui: 'en' })
    assert.match(en, /Review share/)
    assert.match(en, /≈ 25.*%/)
    assert.match(en, /No reading/)
    assert.match(en, /Metered calls 0\/1/)
    const tr = draw('efficiency', s, { data, ui: 'tr' })
    assert.match(tr, /Denetim payı/)
    assert.match(tr, /Başarısız çağrı payı/)
    assert.doesNotMatch(tr, /Infinity|NaN|undefined/)
  })
  await t.test('every metric produces pixel bars, including disjoint point and cost series', () => {
    const data = analytics(c.ledger, c.projects, { split: 'model' }, now)
    for (const metric of ['tokens', 'calls', ...data.trends.map((t) => t.id)]) {
      const html = draw('chart', s, { data, metric, ui: 'en' })
      assert.ok(html.includes('class="pxbar"'))
      assert.ok(html.includes('--paint:'), metric)
      if (!['tokens', 'calls'].includes(metric)) assert.ok(html.includes('Period total'), metric)
      if (metric.startsWith('points')) assert.ok(html.includes('Percentage points'))
      if (metric.endsWith('EUR')) assert.ok(html.includes('EUR') && html.includes('€'))
    }
  })
  await t.test('five table views and shared models agree with the numerical ledger', () => {
    for (const split of ['model', 'pool', 'project', 'thread', 'stage']) {
      const data = analytics(c.ledger, c.projects, { split, filter: { project: main } }, now)
      const html = draw('breakdown', s, { data, ui: 'en' })
      assert.ok(html.includes('Token share'))
      if (split === 'pool') {
        assert.ok(html.includes('320,000'))
        const row = data.groups.pool.find((g) => g.id === 'mistral')
        const detail = draw('nested', s, { row, kind: data.childKey, ui: 'en' })
        assert.ok(detail.includes('GLM 5.3') && detail.includes('200,000') && detail.includes('120,000'))
      }
    }
  })
  await t.test('the use of the whole computer shows the office part beside the ClaWus total', () => {
    const data = analytics(c.ledger, c.projects, { split: 'pool' }, now)
    const day = new Date(data.range.from)
    const id = [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
    const own = data.groups.pool.find((g) => g.id === 'mistral').reported
    const tokens = { at: now, since: id, days: { [id]: { mistral: [900000, 90000, 9000], codex: [1, 0, 0] } }, before: {} }
    const html = draw('computer', s, { data, tokens, ui: 'en' })
    assert.ok(html.includes('All use on this computer') && html.includes('999,000'))
    assert.ok(own > 0 && html.includes('<strong>' + own.toLocaleString('en') + '</strong>'))
    assert.ok(html.indexOf('Mistral') < html.indexOf('Codex'))
    assert.equal(draw('computer', s, { data, ui: 'en' }), '')
  })
  await t.test('a queued approval escaped into the office list remains plain text', async () => {
    await finish(c, c.newRun({ request: 'Test & check <strong>sample</strong>', rehearseLimit: false }))
    const html = draw('queue', c.state(), { ui: 'en' })
    assert.ok(html.includes('Needs you'))
    assert.ok(!html.includes('<strong>sample</strong>'))
    assert.ok(html.includes('Test &amp; check'))
  })
})
