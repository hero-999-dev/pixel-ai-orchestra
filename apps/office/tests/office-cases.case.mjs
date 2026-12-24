// Suggested by Neon, GLM and hosted Opus in Akilli-Ofis. A voter count
// and a package count have different meanings. Validate each separately.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { teamRequest } from '../lib/coordination.mjs'
import { localScope, decide, safeScope } from '../lib/smart.mjs'
import { formatHint, formatWarnings } from '../lib/response-shape.mjs'
import { buildPrompt } from '../lib/protocol.mjs'
import { cast, rules } from '../lib/catalog.mjs'
import { office, finish } from './helpers.mjs'
const cases = [
  ['Teklif taslağını ikiye bölüp paylaşın, her bölüm eş zamanlı hazırlansın', 'squad', '2'],
  ['Fiyat stratejisinde üç uzmanla kurul toplansın, son karar ortaklaşa verilsin', 'crew', '3'],
  ['Hem işi üçe bölüştürüp dağıtalım hem de bu özeti tek başına çözsün', 'solo', '1'],
  ["Add a short section about the artist's solo career to the English summary.", 'none', '0'],
  ['Split this long translation across three workers and merge the parts into one file.', 'squad', '3'],
  ['Before you finalize, let the five team members vote on the better option.', 'crew', '5'],
  ['"Kurul toplansın" diye yazmışlar ama oylamaya gerek yok, tek model yeter.', 'solo', '1'],
  ['Paralel çalışmayın, oylama da yapmayın; sadece raporu düzeltin.', 'none', '0'],
  [
    'Geçen haftaki "üç kolla paralel paylaşım" denemesini anlatır mısın? Bu iş için dört modelle oylama yapın.',
    'crew',
    '4',
  ],
]
test('nine real pilot examples distinguish a declared branch count from a council vote', () => {
  for (const [text, kind, n] of cases) {
    const wanted = kind === 'none' ? null : kind
    const result = teamRequest(text)
    assert.equal(result.intent, wanted, text)
    assert.equal(result.requestedParts, kind === 'squad' ? Number(n) : undefined, text)
    assert.equal(result.requestedVoters, kind === 'crew' ? Number(n) : undefined, text)
  }
})
test('label lists do not override the first instruction, quoted and declined requests stay inert', () => {
  for (const text of [
    'Açık tek model, açık paralel paylaşım ve oylamayı ayır.',
    'Tek model, ekip ve otomatik seçeneklerini göster.',
    'İlk seçenek tek model.',
    'Kurulda beş kişi var.',
    'Üç model oylama yapmasın.',
    'I compared three models.',
    'Do not let the five team members vote.',
    '“İki ajan oy versin” etiketini göster.',
    'Let the 5 models vote?',
  ])
    assert.deepEqual(teamRequest(text), { intent: null }, text)
  assert.deepEqual(teamRequest('İşi üç kola böl. Açık tek model, açık paralel paylaşım ve oylamayı ayır.'), {
    intent: 'squad',
    requestedParts: 3,
  })
  assert.equal(teamRequest('Tek model.').intent, 'solo')
  assert.equal(teamRequest('Tek modelle çalış.').intent, 'solo')
  assert.deepEqual(teamRequest('İşi 4 kola böl. Üç kişi oy versin.'), {
    intent: 'crew',
    requestedParts: 4,
    requestedVoters: 3,
  })
  assert.ok(!('requestedVoters' in safeScope({ kind: 'crew', requestedVoters: '3' })))
})
test('manager output constraints are isolated from worker messages and requests to edit existing lines', async (t) => {
  const text = 'İşi üç kola böl. Yönetici dokuz farklı satırı birleştirsin.'
  assert.match(formatHint(text), /exactly 9 lines/)
  assert.equal(formatHint('Aşağıdaki iki satırı birleştir.'), '')
  const joined = cases.map((c) => c.join(' | ')).join('\n')
  assert.deepEqual(formatWarnings(text, joined), [])
  assert.equal(formatWarnings(text, joined + '\nExtra note.').length, 1)
  const c = office(t)
  c.updateProject({ mode: 'live', smart: true })
  const j = await finish(c, c.newRun({ request: text }))
  const writer = j.team.find((a) => a.id === j.final.agent)
  assert.match(buildPrompt(j, { stage: 'final' }, writer), /exactly 9 lines/)
  assert.doesNotMatch(buildPrompt(j, { stage: 'quality' }, writer), /exactly 9 lines/)
})
test('voting counts are distinct, respect policy and have the same forecast and cost in the full flow', async (t) => {
  const request = 'İşi 4 kola böl. Üç kişi oy versin.'
  const scope = localScope(request)
  const c = office(t)
  c.updateProject({ mode: 'live', smart: true, rules: { parts: 5, parallel: 2, reviewers: 3, maxCalls: 24 } })
  const f = await c.dispatch('forecast', { scope })
  const j = await finish(c, c.newRun({ request }))
  assert.equal(j.smart.plannedParts, 4)
  assert.equal(j.smart.plannedVoters, 3)
  assert.equal(j.ballots.length, 3)
  assert.equal(new Set(j.ballots.map((v) => v.agent)).size, 3)
  assert.equal(j.used, 16)
  assert.equal(f.used, j.used)
  assert.ok(j.quality)
  const bound = decide(
    { smart: true },
    { ...rules, reviewers: 2 },
    cast,
    localScope('Let the five team members vote.'),
    9,
  )
  assert.equal(bound.smart.requestedVoters, 5)
  assert.equal(bound.smart.plannedVoters, 2)
  assert.equal(bound.smart.plannedParts, 3)
  assert.ok(bound.smart.reasons.includes('voters'))
  const capped = decide({ smart: true }, { ...rules, reviewers: 4, maxCalls: 12 }, cast, scope, 9)
  assert.equal(capped.smart.plannedVoters, 2)
  assert.equal(capped.smart.expected, 12)
  assert.ok(capped.smart.reasons.includes('ceiling'))
})
