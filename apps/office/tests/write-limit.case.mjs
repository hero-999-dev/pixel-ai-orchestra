// docs/karar-PAO-55A.md: coding with full access may run for 30 minutes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { office, fixture, finish, temp } from './helpers.mjs'
import { AUDIT_LIMIT, WRITE_LIMIT, callLimit, readOnlyRequest } from '../lib/workflow.mjs'

test('rule 1: only writing stages with full access get 30 minutes', () => {
  assert.equal(WRITE_LIMIT, 1800000)
  const j = { request: 'Sayaç ekle' }
  for (const stage of ['chat', 'branch', 'final', 'fix', 'repair', 'syntax'])
    assert.equal(callLimit(j, stage, 'full'), WRITE_LIMIT, stage)
  for (const stage of ['plan', 'review', 'vote', 'quality']) assert.equal(callLimit(j, stage, 'full'), undefined, stage)
  for (const used of ['read', 'answer', undefined]) assert.equal(callLimit(j, 'chat', used), undefined)
  assert.equal(callLimit({ ...j, smart: {} }, 'quality', 'read'), AUDIT_LIMIT)
})
test('rule 2: a request that changes no file keeps the general limit', () => {
  for (const text of [
    'Bağımsız denetim; hiçbir dosyayı değiştirme, komut yalnız okumak için',
    'Salt okunur denetim. HİÇBİR dosyayı değiştirme.',
    'Yalnız oku, hiçbir şeyi değiştirme, test çalıştırma',
    'Sen bağımsız denetçisin; dosya değiştirme, komut çalıştırma.',
    'Hiçbir\n dosyayı değiştirme',
    'Do not change any files. Review the code.',
    'Review the code and don’t change any files',
    'Kodu incele, hiçbir dosyayı değiştirmeyin.',
    'Hiçbir şeyi değiştirmeyiniz; yalnız rapor yaz',
    'Görev 7: salt okunur inceleme. Kod: lib/a.mjs',
    'Read-only review: lib/a.mjs',
  ]) {
    assert.equal(readOnlyRequest(text), true, text)
    assert.equal(callLimit({ request: text }, 'chat', 'full'), undefined, text)
  }
  for (const text of [
    'Sözleşmeyi uygula; test dosyalarını değiştirme',
    'Test dosya değiştirme kuralını uygula',
    'Hiçbir dosyayı değiştirmeden kaydetme özelliğini ekle',
    'Salt okunur mod ekle',
    'src/a.js dışında, hiçbir dosyayı değiştirme',
    'Sayaç ekle; apps/office hariç olmak üzere hiçbir dosyayı değiştirme',
    'Except for a.js, do not change any files.',
    'Dosya değiştirme butonu ekle',
    '1. dosya değiştirme özelliği ekle',
    'Do not change the tests; add a counter',
    'Kuralı uygula; apps/office dışında hiçbir dosyayı değiştirme',
    'Add a counter. Do not change any files outside apps/office',
    'Sayaç ekle; apps/office hariç hiçbir dosyayı değiştirme',
    'Sayaç ekle, diğer hiçbir dosyayı değiştirme',
    'Add a counter; do not change anything else',
    "Add a counter. Don't change any files in tests/",
    'Add a counter. Do not change any files unless needed',
    'Salt okunur denetim modu ekle',
    'Add a read-only review mode',
    '',
    undefined,
  ])
    assert.equal(readOnlyRequest(text), false, String(text))
})
for (const [text, limit] of [
  ['Sayaç özelliğini ekle', WRITE_LIMIT],
  ['Bağımsız inceleme: hiçbir dosyayı değiştirme', undefined],
])
  test('rule 3: the limit reaches a single-model call · ' + text, async (t) => {
    const log = []
    const c = office(t, {
      turn: async (req) => {
        log.push([req.call.stage, req.reach, req.limit])
        return fixture(req)
      },
    })
    c.add(temp(t))
    c.settings({ overrides: Object.fromEntries(c.state().roster.map((a) => [a.id, { reach: 'full' }])) })
    c.updateProject({ mode: 'live', direct: true, rules: { apiRouting: 'off' } })
    await finish(c, c.newRun({ request: text }))
    const chat = log.filter((x) => x[0] === 'chat')
    assert.deepEqual(chat, [['chat', 'full', limit]])
  })
test('PAO-58A: more ways to name the one file that may change', () => {
  for (const q of [
    'Aside from README.md, do not change any files.',
    'Excluding a.js, do not change any files.',
    'With the exception of a.js, do not change any files.',
    'README DIŞINDA hiçbir dosyayı değiştirme',
  ])
    assert.equal(readOnlyRequest(q), false, q)
  assert.equal(readOnlyRequest('HİÇBİR DOSYAYI DEĞİŞTİRME'), true)
})

test('a long list of exceptions is still coding work', () => {
  const list = 'README.md, CHANGELOG.md, docs/guide.md, docs/api.md, docs/faq.md and docs/intro.md'
  assert.equal(readOnlyRequest('Except for ' + list + ", don't change anything."), false)
  assert.equal(readOnlyRequest("Review the code. Don't change anything."), true)
})
