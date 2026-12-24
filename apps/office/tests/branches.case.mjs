import { test } from 'node:test'
import assert from 'node:assert/strict'
import { office, fixture, finish } from './helpers.mjs'
import { cast, rules } from '../lib/catalog.mjs'
import { teamRequest, teamIntent } from '../lib/coordination.mjs'
import { safeScope, localScope, decide } from '../lib/smart.mjs'

test('worded, spoken and numeric requests select an explicit number of branches', () => {
  for (const [text, desired] of [
    ['İşi 5 kola böl.', 5],
    ['Bunu beş farklı modele dağıt.', 5],
    ['Üç modele dağıt', 3],
    ['İşi iki ayrı iş koluna ayır.', 2],
    ['Dört model paralel çalışsın.', 4],
    ['Görevi 3 ayrı iş paketine bölün.', 3],
    ['İşi beşe böl', 5],
    ["İşi 5'e böl.", 5],
    ['Bunu dörde ayır.', 4],
    ['İki iş kolu istiyorum', 2],
    ['11 kola böl', 11],
    ['Use three agents.', 3],
    ['Assign the work to four models.', 4],
    ['Split this into 3 parts.', 3],
    ['Divide the work into five independent branches.', 5],
    ['Split this project into four parallel tracks.', 4],
    ['Work with 5 agents.', 5],
    ['Let three workers collaborate.', 3],
    ['Use five models to write 12 tests.', 5],
  ]) {
    assert.deepEqual(teamRequest(text), { intent: 'squad', requestedParts: desired }, text)
    assert.equal(localScope(text).requestedParts, desired, text)
  }
  for (const text of [
    'Modellerin oylamasını istiyorum.',
    'Ajanların tartışmalarını istiyorum.',
    'I want the team to vote.',
    'Oylama ile karar verin.',
  ])
    assert.equal(teamIntent(text), 'crew', text)
  for (const text of [
    'Paralel iş bölümü istiyorum.',
    'İş bölümü yapılsın.',
    'Paralel çalışmanızı istiyorum.',
  ])
    assert.equal(teamIntent(text), 'squad', text)
})
test('output size, quotes, refusals, descriptions and questions do not allocate more workers', () => {
  for (const text of [
    'Bana 5 örnek yaz.',
    'Yalnız 4 alternatif istiyorum.',
    '5 model neden çalışmıyor?',
    'Bir oylama ekranı yap.',
    'Modellerin oylamasını istemiyorum.',
    'Paralel iş bölümü istemiyorum.',
    'Örnek: İşi beş kola böl.',
    '“İşi 5 kola böl” ifadesini açıkla.',
    'İşi 5 kola bölme.',
    'Lütfen dört ajan kullanmayın.',
    'Görevi 3 farklı modele dağıtmak ne demek?',
    'Can you split the work, using 3 agents?',
    '5 agents are standing in a room.',
    'Create three independent modules.',
    'Do not use four workers.',
    'A command like "Use three workers" is shown here.',
    'Describe how to split this into 5 parts.',
    'What if I say split the work into three branches?',
    'Avoid using five agents.',
    'Let three workers collaborate?',
    '> Use five agents.',
    'I need three examples of split screens.',
  ])
    assert.deepEqual(teamRequest(text), { intent: null }, text)
  assert.deepEqual(teamRequest('Üç modele dağıt. Kurul toplansın.'), { intent: 'crew', requestedParts: 3 })
  assert.deepEqual(teamRequest('İşi 4 kola böl. Sadece tek model kullan.'), { intent: 'solo' })
  assert.deepEqual(teamRequest('İşi 4 kola böl, iki kola ayır.'), {
    intent: 'squad',
    requestedParts: 2,
    conflict: true,
  })
  for (const requestedParts of ['4', 1, 0, 1.5, NaN, true, 'PRIVATE', 100])
    assert.ok(!safeScope({ kind: 'crew', requestedParts }).requestedParts)
  assert.ok(!safeScope({ kind: 'pair', requestedParts: 5 }).requestedParts)
})
test('explicit branches respect the saved cap, review capacity, handover budget and protected reserves', () => {
  const project = { smart: true }
  const split = (settings = {}, available = 12, request = 'İşi beş kola böl.') =>
    decide(project, { ...rules, ...settings }, cast, localScope(request), available)
  for (const [settings, available, want, expected, why] of [
    [{}, 12, 5, 8],
    [{ parts: 3 }, 12, 3, 6, 'branches'],
    [{ maxCalls: 7 }, 12, 4, 7, 'ceiling'],
    [{ maxCalls: 5 }, 12, 2, 5, 'ceiling'],
    [{ maxCalls: 4 }, 12, 0, 2, 'ceiling'],
    [{}, 4, 3, 6, 'availability'],
    [{}, 2, 0, 2, 'availability'],
  ]) {
    const r = split(settings, available)
    assert.equal(r.smart.requestedParts, 5)
    assert.equal(r.smart.plannedParts, want)
    assert.equal(r.smart.expected, expected)
    assert.equal(r.smart.parallel, Math.min(want, rules.parallel))
    assert.equal(r.rules.quality, true)
    assert.equal(r.rules.reserve, rules.reserve)
    if (why) assert.ok(r.smart.reasons.includes(why))
  }
  assert.equal(split({ autoHandoff: false }).smart.ceiling, 8)
  assert.equal(split({}).smart.ceiling, 10)
  assert.equal(split({}, 12, 'İşi 11 kola böl.').smart.plannedParts, 5)
  const crew = split({ maxCalls: 12 }, 12, 'İşi 5 kola böl. Kurul toplansın.')
  assert.equal(crew.smart.kind, 'crew')
  assert.equal(crew.smart.plannedParts, 3)
  assert.ok(crew.smart.reasons.includes('ceiling'))
  const small = split({ maxCalls: 8 }, 12, 'İşi 5 kola böl. Kurul toplansın.')
  assert.equal(small.smart.plannedParts, 5)
  assert.ok(small.smart.reasons.includes('no_vote'))
})
test('the preview and execution agree for 3, 4 and 5 branches, with and without a vote', async (t) => {
  for (const [request, parts, vote, calls] of [
    ['Üç modele dağıt.', 3, false, 6],
    ['İşi dört kola böl.', 4, false, 7],
    ['Split the work into five branches.', 5, false, 8],
    ['İşi beş kola böl. Modeller oylasın.', 5, true, 14],
    ['İki modele dağıt. Kurul toplansın.', 2, true, 11],
  ]) {
    const stages = []
    const c = office(t, {
      turn: async (req) => {
        stages.push(req.call.stage)
        return fixture(req)
      },
    })
    c.updateProject({
      mode: 'live',
      smart: true,
      rules: { parts: 5, parallel: 2, maxCalls: 24, apiRouting: 'off' },
    })
    const initial = structuredClone(c.project().rules)
    const f = await c.dispatch('forecast', { scope: localScope(request) })
    assert.equal(stages.length, 0)
    assert.equal(f.smart.plannedParts, parts, request)
    assert.equal(f.smart.parallel, 2)
    const j = await finish(c, c.newRun({ request }))
    assert.equal(j.status, 'review', request + ' ' + j.problem)
    assert.equal(j.parts.length, parts)
    assert.equal(j.used, calls)
    assert.equal(f.used, j.used)
    assert.equal(j.rules.parallel, 2)
    assert.equal(j.rules.apiRouting, 'off')
    assert.equal(new Set(j.parts.map((p) => p.agent)).size, parts)
    assert.equal(!!j.tally, vote)
    assert.notEqual(j.quality.agent, j.final.agent)
    assert.equal(stages.at(-1), 'quality')
    assert.deepEqual(c.project().rules, initial)
  }
})
