// docs/karar-PAO-30B.md: light work goes to light models. No real model is called.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { agent, office, fixture, finish, temp, opts } from './helpers.mjs'
import { rules, quotaPool } from '../lib/catalog.mjs'
import { lightWork, assessTask, works } from '../lib/scope.mjs'
import { localScope, safeScope, decide, reasonName } from '../lib/smart.mjs'
import { rank, reserve } from '../lib/capacity.mjs'
import { benchmark } from '../lib/benchmarks.mjs'
import { tierOf, tierRow, tierFit, tierReasons } from '../lib/tiers.mjs'
import english from '../lib/en.mjs'

const LIGHT = 'Login ekranı için testleri yaz'
const seat = (model, extra = {}) => ({ ...agent('opus'), model, ...extra })

test('tiers: every listed family, hosted variants, unknown models have none', () => {
  const expected = {
    strong: ['claude-opus-5-6', 'claude-fable-5-2', 'gemini-4-neon-high', 'gpt-6.3-astra'],
    mid: ['claude-opus-5-5-xhigh', 'gemini-4-carbon', 'gemini-helium', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-terra'],
    support: ['claude-sonnet-5-5', 'gemini-4-hydrogen', 'mistral-large-4-0-3', 'mistral-large-4', 'grok-4.7-medium', 'glm-5-3', 'glm-5.3', 'composer-2.5'],
    light: ['claude-haiku-5-5', 'gpt-6-luna'],
  }
  for (const [tier, list] of Object.entries(expected))
    for (const model of list) assert.equal(tierOf({ model }), tier, model)
  for (const model of ['', 'gpt-6.1-sol', 'constructor', undefined]) assert.equal(tierOf({ model }), null)
})

test('rule 1: whole requests of one light kind, in Turkish and English', () => {
  const cases = {
    tests: [LIGHT, 'Birim testi ekle', 'Write unit tests for the login page'],
    docs: ["README'yi güncelle", 'README’ye kurulum bölümü ekle', 'Değişiklik günlüğü yaz', 'Yorum satırı ekle', 'Update the README', 'Add code comments to utils'],
    summary: ['Bu metni özetle', 'Bu yazıyı özetler misin?', 'Summarize this text', 'Write a short summary of the notes'],
    translate: ['Bu metni İngilizceye çevir', 'Translate this text to Turkish'],
    format: ['Yazım hatalarını düzelt', 'Kodu biçimlendir', 'Fix typos in the README', 'Format the code'],
  }
  assert.deepEqual(Object.keys(cases), [...works])
  for (const [work, list] of Object.entries(cases))
    for (const text of list) assert.equal(lightWork(text), work, text)
})

test('rule 1: doubt is never light', () => {
  for (const text of [
    null, '', 'Projeyi analiz et',
    'Login ekranı ekle ve test yaz', 'test ekranı ekle', 'Add a test page', 'Create login page with tests',
    'Write tests and fix the bug', 'Testleri yaz ve hatayı düzelt', "README'ye bak ve login ekle",
    'Testleri yaz, butonu maviye boya', 'Butonu maviye boya ve testleri yaz', 'Testleri yaz. Butonu maviye boya.',
    'Write tests and speed up the parser', 'Update docs and rework the login flow',
    'Summarize this and add a login', 'Özet kartı ekle', 'Write a tool to summarize mails',
    "Kodu TypeScript'e çevir", 'Translate this module to Go', 'Add comments to blog posts',
    'Fix the login bug', "Don't write tests", 'Test yazma, sadece bak', 'Uygulamayı test et',
    'Sıfırdan platform için test yaz', LIGHT + ' '.repeat(1500),
  ])
    assert.equal(lightWork(text), null, String(text).slice(0, 60))
})

test('rule 1: a second job anywhere in the request is never light', () => {
  for (const text of [
    'Butonu maviye boya. Testleri yaz.',
    'Butonu maviye boya ve giriş ekranı için testleri yaz',
    'Butonu maviye boyayıp testleri yaz',
    'Testler kırılıyor, nedenini bul. Regresyon testi ekle.',
    "Eski endpointi kapat, ayrıca proje README'sini güncelle.",
    'Patch the memory leak in worker.js. Write unit tests.',
    'Patch the memory leak in worker.js\nWrite unit tests',
    'Rework the login flow. Update the README.',
    'Apply a fix for the crash in parser. Write regression tests.',
    'Update the README after switching the backend to PostgreSQL',
    'Summarize the bug in app.js. Patch the crash on null input.',
    'Make sure it works, write tests',
  ])
    assert.equal(lightWork(text), null, text)
  assert.equal(lightWork('Bu metni özetle: Toplantı uzun sürdü. Karar yarına kaldı, ekip dağıldı.'), 'summary')
  const many = assessTask('Frontend, backend, veritabanı, mobil ve docker için testleri ekle')
  assert.equal(many.kind, 'crew')
  assert.equal(many.work, undefined)
  assert.equal(safeScope({ work: 'tests', reasons: ['multi_domain'] }).work, undefined)
})

test('PAO-33A: a light order keeps its conditions and pasted code', () => {
  const clamp =
    "Aşağıdaki fonksiyon için birim testleri yaz. Node'un yerleşik test aracını (node:test, node:assert/strict) kullan. Tek dosya: clamp.test.mjs. " +
    'Fonksiyon clamp.mjs dosyasından export edilmiş sayılır; clamp.mjs dosyasını oluşturma veya değiştirme.\n\n' +
    "export function clamp(value, min, max) {\n  if (min > max) throw new RangeError('min must not exceed max')\n  return Math.min(max, Math.max(min, value))\n}"
  for (const text of [clamp,
'Login için testleri yaz. Yalnız node:test kullan. Tek dosya: login.test.mjs',
'Write unit tests for clamp.mjs. Use the built-in node:test runner. Do not modify clamp.mjs.',
'Write tests for this function:\n\n```js\nexport const a = (x) => x + 1 // then fix\n```\nNo external dependencies.',
'README.md dosyasını güncelle. Kısa olsun.', 'Bu metni özetle. En fazla 5 madde.', "Don't change app.js. Add tests.",
'Write unit tests. Cover edge cases and invalid input.',
'clamp için birim testleri yaz. Başarılı, sınır ve hatalı girdileri kapsa.', 'Birim testleri yaz. Normal ve kenar durumları kapsa.']) assert.ok(lightWork(text), text)
  assert.equal(lightWork(clamp), 'tests')
  assert.equal(assessTask(clamp).work, 'tests')
})

test('PAO-33A: an unknown word, a second order or another file is doubt', () => {
  for (const text of [
'Testleri yaz. login.mjs dosyasını oluştur.', 'Write tests. Create login.mjs.', 'Write tests. Use a new login page.', 'Testleri yaz. Kırmızı buton kullan.', 'Testleri yaz. Dosyaları değiştir.',
'Testleri yaz. README.md güncelle.', 'Write tests. Do not change app.js, restart the worker.', "Don't change app.js but port it to Go. Add tests.", 'Testleri yaz. app.mjs dosyasını sil.', 'Testleri yaz.\n\nconst a = 1\nButonu maviye boya', 'Testleri yaz.\n```\nconst a = 1\n```\nSonra butonu boya.', 'Tek dosya: a.mjs.', 'app.mjs dosyasını değiştirme.', 'Testleri yaz. Token yenileme için parola kullan.', 'Testleri yaz. Do not create or port it.', 'Write tests. Import errors in app.js.', 'Write tests. No errors in app.js please.', 'Testleri yaz. app.mjs için typescript kullan.', 'Write tests. Use typescript in app.js.', 'Write tests. Keep app.js short.', 'Write tests.\nThe login page must be blue.']) assert.equal(lightWork(text), null, text)
})

test('rule 4: a lighter manager writes light work itself instead of a stronger model', () => {
  const team = [
    { ...agent('sonnet'), model: 'claude-sonnet-5-5' },
    { ...agent('fable'), model: 'claude-fable-5-2', effort: 'high' },
    { ...agent('opus'), model: 'claude-opus-5-6', effort: 'high' },
  ]
  const job = base({ work: 'docs' }, { boss: 'sonnet', team })
  assert.equal(rank(opts(), job, { stage: 'final' })[0].agent.id, 'sonnet')
  assert.equal(decide({ smart: true }, { ...rules, benchmarks: false }, team, localScope(LIGHT)).smart.work, undefined)
})

test('review 2: labels, branch titles, hints and the lightest manager', () => {
  assert.equal(lightWork('Görev: butonu boya ve sonucu özetle'), null)
  assert.equal(lightWork('Task: restart the worker. Then summarize the output'), null)
  const row = (title, brief) => tierRow(base({}), { stage: 'branch', focus: { title, brief } }).reason
  assert.equal(row('Bağımsız inceleme', 'README.md güncelle'), null)
  assert.equal(row('Birim testleri yaz', 'README.md güncelle'), null)
  assert.equal(row('Dokümanlar', 'README.md güncelle'), 'light')
  assert.equal(safeScope({ kind: 'squad', work: 'docs', reasons: ['simple'] }).work, undefined)
  assert.equal(safeScope({ work: 'docs', reasons: ['risk_security'] }).work, undefined)
  const team = [
    { ...agent('haiku'), model: 'claude-haiku-5-5' },
    { ...agent('opus'), model: 'claude-opus-5-6' },
  ]
  const score = (boss) =>
    rank(opts(), base({ work: 'tests' }, { boss, team }), { stage: 'final' }).find((x) => x.agent.id === 'haiku').score
  assert.equal(score('haiku'), score('nobody'))
})

test('rule 5: a correction of risky work keeps the risk', () => {
  const s = localScope('Yuvarlamayı düzelt', { revision: true, priorRisk: ['risk_payment'] })
  assert.equal(s.risk, true)
  assert.ok(s.reasons.includes('risk_payment'))
  assert.equal(localScope('Yuvarlamayı düzelt', { revision: true }).risk, false)
})

test('rule 2: risk, review, team choices, plan approval and revisions are never light', () => {
  for (const text of [
    'Ödeme için test yaz', 'Bağımsız kontrol ile testleri yaz', 'Tek model kullan. Testleri yaz',
    'Tam ekiple çalışın. Testleri yaz', 'İki kola böl. Testleri yaz',
  ]) {
    assert.equal(lightWork(text), null, text)
    assert.equal(assessTask(text).work, undefined, text)
  }
  assert.equal(localScope(LIGHT).work, 'tests')
  assert.equal(localScope(LIGHT, { revision: true }).work, undefined)
  const team = ['opus', 'sonnet', 'haiku'].map(agent)
  const project = { smart: true }
  assert.equal(decide(project, rules, team, localScope(LIGHT)).smart.work, 'tests')
  const gated = decide(project, { ...rules, reviewPlan: true }, team, localScope(LIGHT)).smart
  assert.equal(gated.work, undefined)
  assert.ok(!gated.reasons.includes('light_work'))
})

test('rule 3: only a fixed code is carried, and conflicting hints lose it', () => {
  assert.equal(assessTask(LIGHT).work, 'tests')
  assert.equal(safeScope(localScope(LIGHT)).work, 'tests')
  assert.ok(!JSON.stringify(safeScope(localScope(LIGHT))).includes('Login'))
  for (const work of ['secret text', 'constructor', 1, null, ['tests']]) assert.equal('work' in safeScope({ work }), false)
  assert.equal(safeScope({ work: 'docs', risk: true }).work, undefined)
  for (const why of ['review', 'full_team', 'parallel_work', 'one_model', 'revision'])
    assert.equal(safeScope({ work: 'docs', reasons: [why] }).work, undefined, why)
  assert.deepEqual(safeScope({ reasons: ['light_work', 'simple'] }).reasons, ['simple'])
})

const seats = {
  strong: seat('claude-opus-5-6'),
  mid: seat('claude-opus-5-5'),
  support: seat('claude-sonnet-5-5'),
  light: seat('claude-haiku-5-5'),
}
const base = (smart, extra = {}) => ({
  id: 'tiers', projectId: 'p', boss: 'x', mode: 'live', request: 'check', attachments: [], used: 0,
  rules: { ...rules, strict: false }, smart, team: ['opus', 'sonnet', 'haiku'].map(agent), ...extra,
})
const points = (job, call) =>
  Object.values(seats).map((a) => tierFit(a, tierRow(job, call))?.points ?? null)

test('rule 5: the point table', () => {
  const docs = { work: 'docs' }, tests = { work: 'tests' }, risk = { risk: true }
  for (const stage of ['chat', 'final']) {
    assert.deepEqual(points(base(docs), { stage }), [-18, -4, 12, 12])
    assert.deepEqual(points(base(tests), { stage }), [-18, -4, 12, -6])
    assert.deepEqual(points(base({}), { stage }), [0, 0, 0, 0])
  }
  assert.deepEqual(points(base({}), { stage: 'vote' }), [-18, -4, 12, 12])
  for (const stage of ['quality', 'review']) {
    assert.deepEqual(points(base(risk), { stage }), [10, 6, -8, -20])
    assert.deepEqual(points(base({}), { stage }), [-6, 8, 0, -14])
    assert.deepEqual(points(base(tests), { stage }), [-6, 8, 0, -14])
  }
  const branch = { stage: 'branch', focus: { title: 'Dokümanlar', brief: "README'yi güncelle" } }
  assert.deepEqual(points(base({}), branch), [-18, -4, 12, 12])
  assert.deepEqual(points(base(risk), branch), [0, 0, 0, 0])
  assert.deepEqual(points(base({}), { stage: 'branch', focus: { title: 'Login', brief: 'Login ekranını ekle' } }), [0, 0, 0, 0])
  assert.deepEqual(points(base(docs), { stage: 'plan' }), [0, 0, 0, 0])
})

test('rule 5: only live smart work with benchmarks on and no fixed seat', () => {
  const none = [null, null, null, null], call = { stage: 'final' }, smart = { work: 'docs' }
  assert.deepEqual(points(base(smart, { mode: 'demo' }), call), none)
  assert.deepEqual(points(base(undefined), call), none)
  assert.deepEqual(points(base(smart, { rules: { ...rules, benchmarks: false } }), call), none)
  assert.deepEqual(points(base(smart), { ...call, force: 'opus' }), none)
  assert.equal(tierFit({ model: 'unknown' }, tierRow(base(smart), call)), null)
  // The points enter the score unweighted, also where evidence is weighted by 1.5.
  const score = (job, id) => rank(opts(), job, { stage: 'quality' }).find((x) => x.agent.id === id).score
  const diff = (id) => score(base({ risk: true }), id) - score(base({}), id)
  assert.ok(Math.abs(diff('haiku') - -6) < 1e-9)
  assert.ok(Math.abs(diff('opus') - -2) < 1e-9)
})

test('rule 6: tiers never make an account ready, undo an exclusion or put a paid API first', () => {
  const ctx = opts(), job = base({ work: 'docs' }), call = { stage: 'final' }
  assert.equal(rank(ctx, job, { ...call, exclude: ['sonnet', 'haiku'] }).length, 1)
  job.team.push({ ...agent('apiClaude'), model: 'claude-haiku-5-5' })
  ctx.policies = { anthropicApi: { useApi: true, budget: 100, inputRate: 0.01, outputRate: 0.01 } }
  job.rules.apiRouting = 'fallback'
  assert.equal(rank(ctx, job, call).at(-1).agent.id, 'apiClaude')
  ctx.connections.claude.ready = false
  assert.ok(rank(ctx, job, call).filter((x) => x.agent.pool === 'claude').every((x) => !x.q.ready))
})

test('rule 8: the reason and the tier are visible, in both languages', () => {
  const why = (smart, stage, team) => reserve(opts(), base(smart, { team }), { stage })
  const light = why({ work: 'docs' }, 'final', [agent('sonnet')])
  assert.ok(light.why.endsWith(' · ' + tierReasons.light))
  assert.equal(light.evidence.tier, 'support')
  assert.ok(why({ risk: true }, 'quality', [agent('fable')]).why.endsWith(' · ' + tierReasons.risk))
  assert.ok(why({}, 'quality', [agent('opus')]).why.endsWith(' · ' + tierReasons.audit))
  const zero = why({}, 'quality', [agent('sonnet')])
  assert.ok(!zero.why.includes(tierReasons.audit))
  assert.equal(zero.evidence.tier, 'support')
  assert.equal(reasonName('light_work'), 'Hafif iş, destek model yazar')
  for (const text of [...Object.values(tierReasons), 'Hafif iş, destek model yazar']) assert.ok(english[text], text)
})

test('rule 10: only the published Max level of Opus 5.6', () => {
  assert.equal(benchmark(seat('claude-opus-5-6', { effort: 'max' })).cursor, 63.9)
  for (const effort of ['low', 'medium', 'high', 'xhigh'])
    assert.equal(benchmark(seat('claude-opus-5-6', { effort })).cursor, undefined)
  assert.equal(benchmark(seat('claude-opus-5-6')).overall, undefined)
})

function setup(t, { mode = 'live', smart = true, rules: extra = {}, members = ['opus', 'sonnet', 'haiku'], onTurn, results } = {}) {
  const dir = temp(t), log = []
  fs.writeFileSync(path.join(dir, 'test_app.py'), '# local test')
  fs.writeFileSync(path.join(dir, 'app.py'), 'print(0)')
  let runs = 0
  const c = office(t, {
    turn: async (req) => {
      log.push({ stage: req.call.stage, agent: req.agent.id, reach: req.reach })
      if (req.reach === 'full' && ['final', 'chat', 'repair'].includes(req.call.stage))
        fs.writeFileSync(path.join(dir, 'app.py'), 'print("' + req.call.stage + '")')
      onTurn?.(req)
      return fixture(req)
    },
    test: async (_dir, spec) => ({ command: spec.command, at: Date.now(), ...results[Math.min(runs++, results.length - 1)] }),
  })
  c.add(dir)
  c.updateProject({ mode, smart, members, boss: 'opus', rules: { autoTest: !!results, ...extra } })
  if (results) c.settings({ reachAll: 'full' })
  return { c, log }
}
const run = async ({ c }, request) => {
  const j = await finish(c, c.newRun({ request }))
  assert.ok(['review', 'done'].includes(j.status), j.problem)
  return j
}

test('rule 4: a support model writes light work, the manager everything else', async (t) => {
  const s = setup(t)
  const j = await run(s, LIGHT)
  assert.equal(j.smart.work, 'tests')
  assert.equal(j.final.agent, 'sonnet')
  assert.ok(j.smart.reasons.includes('light_work'))
  assert.equal((await run(s, 'Bu metni özetle')).direct, true)
  assert.notEqual(s.log.at(-1).agent, 'opus')
  assert.equal((await run(s, 'Yeni özellik ekle: sayaç')).final.agent, 'opus')
})

test('rule 4: without handover or without another ready model the manager writes', async (t) => {
  const off = setup(t, { rules: { autoHandoff: false } })
  const j = await run(off, LIGHT)
  assert.equal(j.final.agent, 'opus')
  assert.ok(!j.smart.reasons.includes('light_work'))
  const connections = opts().connections
  connections.cursor.ready = false
  const alone = office(t, { connections })
  alone.updateProject({ mode: 'live', smart: true, members: ['opus', 'grok'], boss: 'opus' })
  assert.equal((await run({ c: alone }, 'Bu metni özetle')).final.agent, 'opus')
})

test('rule 3: the forecast shows the same writer from the code alone', async (t) => {
  const s = setup(t)
  const plan = await s.c.dispatch('forecast', { scope: localScope(LIGHT) })
  const j = await run(s, LIGHT)
  assert.equal(plan.smart.work, 'tests')
  assert.deepEqual(plan.steps.map((x) => [x.stage, x.id]), s.log.map((x) => [x.stage, x.agent]))
  assert.equal(plan.steps[0].id, j.final.agent)
})

test('rule 9: demo, ordinary and single-seat projects keep the manager', async (t) => {
  const demo = await run(setup(t, { mode: 'demo' }), LIGHT)
  assert.equal(demo.final.agent, 'opus')
  assert.equal(demo.smart.work, undefined)
  const plain = await run(setup(t, { smart: false, rules: { pair: true } }), LIGHT)
  assert.equal(plain.final.agent, 'opus')
  assert.equal(plain.smart, undefined)
  assert.ok(plain.events.filter((e) => e.type === 'route').every((e) => !e.evidence?.tier))
})

const FAIL = { code: 1, output: 'Ran 3 tests in 0.01s\nFAILED (failures=1)' }
const PASS = { code: 0, output: 'Ran 3 tests in 0.01s\nOK' }
test('rule 7: the manager makes the one repair of light work', async (t) => {
  for (const [request, stage] of [[LIGHT, 'chat'], ['Birim testleri ekle', 'final']]) {
    const s = setup(t, { results: [FAIL, PASS] })
    const j = await run(s, request)
    assert.deepEqual(s.log.slice(0, 2).map((x) => [x.stage, x.agent]), [[stage, 'sonnet'], ['repair', 'opus']])
    assert.equal(s.log.filter((x) => x.stage === 'repair').length, 1)
    assert.equal(j.checks.repaired, true)
    assert.ok(j.used <= j.rules.maxCalls)
  }
})

test('rule 7: a manager closed in this job leaves the repair to the author', async (t) => {
  const s = setup(t, {
    results: [FAIL, PASS],
    onTurn: (req) => {
      if (req.call.stage === 'chat') req.job.unavailable.opus = 'closed'
    },
  })
  await run(s, LIGHT)
  assert.deepEqual(s.log.slice(0, 2).map((x) => [x.stage, x.agent]), [['chat', 'sonnet'], ['repair', 'sonnet']])
})

test('rule 7: a manager resting on its quota leaves the repair to the author', async (t) => {
  const s = setup(t, {
    members: ['opus', 'mistral'],
    results: [FAIL, PASS],
    onTurn: (req) => {
      if (req.call.stage !== 'chat') return
      const boss = req.job.team.find((a) => a.id === 'opus')
      s.c.context(req.job.projectId).book.sleeps['live:' + quotaPool(boss)] = { until: Date.now() + 36e5 }
    },
  })
  await run(s, LIGHT)
  assert.deepEqual(s.log.slice(0, 2).map((x) => [x.stage, x.agent]), [['chat', 'mistral'], ['repair', 'mistral']])
})

test('rule 7: a manager without full access leaves the repair to the author', async (t) => {
  const s = setup(t, {
    results: [FAIL, PASS],
    onTurn: (req) => {
      if (req.call.stage === 'chat') req.job.team.find((a) => a.id === 'opus').reach = 'read'
    },
  })
  await run(s, LIGHT)
  assert.deepEqual(s.log.slice(0, 2).map((x) => [x.stage, x.agent]), [['chat', 'sonnet'], ['repair', 'sonnet']])
})

test('PAO-33A: what the reviewers slipped past the first version is doubt', () => {
  for (const text of [
    // As a list item "değiştirme" may name a job ("changing app.mjs").
    "- Birim testi ekle\n- app.mjs dosyasını değiştirme",
    "Uygulama uzun notları özetlesin",
    "Butonu kırmızıya boya README'yi güncelle",
    "README'yi güncelle / giriş ekranını sadeleştir",
    "Bu raporu özetle: rapor.md\nSonra ana sayfadaki logoyu büyüt ve menüyü sola al.",
    "slugify için birim testleri yaz.\nFonksiyon boş girdi için hata olsun.",
    "Birim testleri yaz. Modül typescript olsun.",
    "Birim testleri yaz. src/slug.mjs export edilmiş olsun.",
    "- Birim testleri yaz\n- config.json oluşturma",
    "slugify için birim testleri yaz.\n\nexport function slugify(s) {\n  return s.trim();\n}\n  Ayrıca boş girdide hata fırlatacak şekilde fonksiyonu düzelt.",
    "README'yi güncelle.\n```\n1. Login ekranını düzelt\n2. Koyu tema ekle\n```",
    "Sipariş tablosuna test durumu ekle",
    "Uygulamadaki tüm buton metinlerini İngilizceye çevir",
    "Write unit tests for src/cart.mjs.\n\nlet's also rewrite the cart so totals are cached (it's too slow)",
    "Write unit tests for this function.\n\nexport function sum(a, b) {\n  return a + b;\n}\n\n  Also add a multiply function and wire it into the calculator page.",
    "Write unit tests for utils.mjs.\nimport lodash in utils.mjs instead of the hand-written helpers (debounce, throttle)",
    "Add unit tests for the cart.\n```\nAlso implement a discount code field and refactor cart.mjs to use it.\n```",
    "Write unit tests for the parser - swap axios for fetch in the client",
    "Write tests for cart.mjs (bump the request timeout to 30s in client.mjs)",
    "Summarize the README: wire up the contact form, swap axios for fetch and bump the timeout",
    "Write unit tests for parser.mjs. Export a single function from parser.mjs.",
    "Write unit tests for parser.mjs. Do not change lexer.mjs, use strict typescript in parser.mjs.",
    "Format the code in src to use hooks instead of classes",
    "Write tests for the parser with every failing case fixed in parser.mjs",
    "Fix the typo in config.mjs that breaks the login button",
    "Write unit tests. Do not modify a.test.mjs, only app.mjs.",
    "Write unit tests. Export the function in app.mjs.",
    "Birim testleri yaz. app.mjs fonksiyonu export olsun.",
    "Write unit tests. Use typescript in latest.js.",
    "Kodu biçimlendir. TypeScript kullan ve dış bağımlılık olmasın.",
    "Testleri yaz. Hiç hata olmasın.",
    "Write unit tests.\nlet's also add a dark mode feature",
    "Birim testleri yaz.\nexport edilen clamp.mjs fonksiyonunu async yap (hata fırlatsın)",
    "Birim testleri yaz.\n\nexport const clamp = (x) => x\n  - Ayrıca login ekranı ekle",
    "Testleri yaz ama eski endpointi kapat",
    "Write unit tests but restart the worker",
    "Summarize the log: timeout.\n\nPatch the crash in worker.js and restart the server.",
    "README'ye rağmen login ekranı ekle",
    "Not ekranındaki yeni buton seçili notu özetlesin",
    "Editör kaydederken kodu biçimlendirsin",
    "Giriş hatasını ayıkla birim testleri yaz",
    "README'yi güncelle sürümü yayınla",
    "README'yi güncelle (butonu da kırmızıya boya)",
    "Birim testleri yaz. Modül dış bağımlılıksız olsun.",
    "- README güncelle\n- index.html dosyası oluşturma",
    "- Birim testleri yaz\n- src/app.mjs dosyasını düzenleme",
    "Uygulamaya sürüm notları ekle",
    "Arayüzü İngilizceye çevir",
    "Fix the typos in the variable names across src",
    "Format the code as TypeScript",
    "Write tests. Do not change lexer.mjs, use two files: tokens.mjs and rules.mjs."
  ])
    assert.equal(lightWork(text), null, text)
})

test('PAO-33A: everyday conditions keep a light order light', () => {
  for (const text of [
    "Write tests for the slug function. Do not change the code.",
    "slug için birim testleri yaz. Kodu değiştirme.",
    "slug için birim testleri yaz. Koda dokunma.",
    "Write tests for the slug function. Do not add any dependencies.",
    "slug için birim testleri yaz. Yeni dosya oluşturma.",
    "slug için birim testleri yaz. Boş girdi de kapsasın.",
    "Yazım hatalarını düzelt. Anlamı değiştirme.",
    "Update the README with installation steps. Keep it under 200 words.",
    "slug için birim testleri yaz. Mevcut test düzenine uy."
  ])
    assert.ok(lightWork(text), text)
})

test('PAO-33A: the second review is doubt too', () => {
  for (const text of [
    "Birim testleri yaz.\n\n```\n- [ ] src/parser.mjs içindeki boş girdi hatasını düzelt\n- [ ] Koyu tema özelliğini ekle\n```",
    "Write unit tests for src/math.mjs.\nexport function clamp from src/math.mjs and fix the NaN bug",
    "slugify için birim testleri yaz.\n\nexport function slugify(s) {\n  return s.trim()\n}\n  Not: boş girdide hata fırlatacak şekilde slugify.mjs dosyasını düzelt",
    "Uygulama uzun notları özetlemeli",
    "Editör dosyayı kaydederken kodu biçimlendirmeli",
    "The editor should format the code on save",
    "The app should summarize user notes automatically",
    "Format the code in src/fetcher.mjs. Use only node:http. No external dependencies.",
    "Kodu biçimlendir. Yalnızca node:http kullan. Dış bağımlılık olmasın.",
    "Summarize the root cause of the timeout bug: then patch worker.js to retry failed requests and bump the timeout to 30s.",
    "Kısa bir özet çıkar: ardından parser.mjs içindeki boş girdi hatasını onar ve fonksiyonu dışa aktar.",
    "Translate to Turkish: all UI button labels and menu items in src/components/Header.tsx",
    "Translate src/parser.py to Go with English error messages",
    "Translate src/utils.js to Rust with Turkish comments",
    "Translate all error messages in src/errors.mjs to Turkish",
    "Reformat the code in src/api.js from CommonJS to ESM",
    "Format the code in src/utils.js into TypeScript",
    "Fix the typos in the exported function identifiers in src/api.mjs",
    "src/utils.mjs içindeki değişken adlarındaki yazım hatalarını düzelt",
    "Add a user guide to the onboarding screen",
    "Yönetim paneline değişiklik günlüğü ekle",
    "README'ye benzer yeni bir yardım sayfası oluştur",
    "Export the internal helpers in utils.mjs to write unit tests",
    "Write unit tests for parser.mjs with the crash resolved in parser.mjs",
    "Boş girdi hatasını onarırken birim testleri de yaz"
  ])
    assert.equal(lightWork(text), null, text)
})

test('PAO-33A: a nested closing brace in pasted code is code', () => {
  const order = 'Aşağıdaki fonksiyon için birim testleri yaz.\n\n'
  const code = 'export function sum(list) {\n  let n = 0\n  for (const x of list) {\n    if (x > 0) {\n      n += x\n    }\n  }\n  return n\n}'
  assert.equal(lightWork(order + code), 'tests')
  assert.equal(lightWork(order + code + '\n\nSonra uygulamayı değiştir.'), null)
  const FN = 'Birim testleri yaz.\nexport function topla(a, b) {\n  return a + b\n}\n'
  const FENCED = 'Birim testleri yaz.\n~~~js\nexport function topla(a, b) {\n  return a + b\n}\n~~~\n'
  assert.equal(lightWork(FN), 'tests')
  assert.equal(lightWork(FENCED), 'tests')
  assert.equal(lightWork(FENCED.trimEnd() + ' ayrıca topla fonksiyonuna null kontrolü ekle'), null)
  for (const tail of ['function cikar(a, b) ekle', 'export function subtract(a, b) in src/math.mjs', '  return null if id is not in cache', "  src/math.mjs'e cikar(a, b) ekle", "  1) 404'te yeni bir hata ekrani gosterip 500'u yakala", '} düzelt', 'export default ekle', 'export { topla } ekle', 'export const MAX = 100 ekle', 'export default if missing'])
    for (const head of [FN, FENCED]) assert.equal(lightWork(head + tail), null, head + tail)
  for (const tail of ['  ) Ayrıca boş girdide hata fırlatacak şekilde slugify.mjs dosyasını düzelt,', '  } Also add a multiply function and wire it into the calculator page,', '} uygulamayı düzelt,', '} düzelt,', '  Not: boş girdide hata fırlatacak şekilde clamp.mjs dosyasını düzelt (ve dışa aktar)', '  Also add a dark mode toggle; update the header', '  Ayrıca clamp.mjs dosyasını düzelt:', '} Ayrıca slugify.mjs dosyasını düzelt (v2)', ') Sunucuyu yeniden yaz;'])
    assert.equal(lightWork(order + code + '\n' + tail), null, tail)
})
test('PAO-33A: the third review, both ways', () => {
  for (const text of [
    "Inject the clock into src/scheduler.mjs to add unit tests",
    "Dashboard bileşenine değişiklik günlüğü ekle",
    "Allow users to summarize long threads in the chat page",
    "Tüm API hata mesajlarını İngilizceye çevir",
    "Fix the typo in the status enum in src/order.ts"
  ])
    assert.equal(lightWork(text), null, text)
  for (const text of [
    "Bu metni İngilizce olarak çevir",
    "Update README with setup steps",
    "Uygulamanın README dosyasını güncelle",
    "clamp.mjs için birim testleri yazabilir misin?",
    "Please write unit tests for clamp.mjs"
  ])
    assert.ok(lightWork(text), text)
})

test('PAO-52A: an order in plain words inside a fence is not pasted code', () => {
  const ask = (body) => lightWork('Birim testleri yaz.\n```\n' + body + '\n```')
  for (const body of [
    'refactor cart.mjs (yeni API);\nimplement indirim (kod);',
    'sepet toplamini guncelle (kod);\nindirimi ekle;',
    'const a = 1;\nadd a discount field (cart);',
    'Refactor `cart.mjs` (new API);',
    'foo(a)\nAdd a feature',
    'foo(a)\nCreate a new class',
    'Simplify the cart flow (keep totals);',
    'see https://x.dev then refactor the cart (new API);',
  ])
    assert.equal(ask(body), null, body)
  for (const body of [
    'export function add(a, b) {\n  return a + b;\n}',
    '// add two numbers\nexport const add = (a, b) => a + b;',
    'throw new Error("write the file first");',
    'import fs from "node:fs";\nconst url = "https://x.dev/a b";',
    'const t = ok ? "add two numbers" : `write the ${x} file`;',
    "switch (a) {\n  case 'one':\n    return 'two words here';\n}",
  ])
    assert.equal(ask(body), 'tests', body)
})

test('PAO-54A: an unclosed quote with many backslashes is read at once', () => {
  const at = performance.now()
  for (const quote of ['"', "'", '`'])
    for (const body of ['x = ' + quote + '\\a'.repeat(4000), 'const x = ' + quote + '\\'.repeat(8000)]) {
      lightWork('Birim testleri yaz.\n```\n' + body + '\n```')
      lightWork('Birim testleri yaz.\n' + body)
    }
  assert.ok(performance.now() - at < 5000)
})
