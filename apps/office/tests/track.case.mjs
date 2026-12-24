import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scoreTrack } from '../lib/track.mjs'
import { recallNotes } from '../lib/recall.mjs'

test('scoreTrack üç çağrıdan azsa nötr döner', () => {
  assert.deepEqual(scoreTrack({ calls: 2, ok: 2 }), { points: 0, confidence: 0 })
})

test('scoreTrack güçlü kanıtta pozitif, zayıf kanıtta negatif olur', () => {
  const good = scoreTrack({
    calls: 20,
    ok: 18,
    approved: 12,
    declined: 0,
    applied: 6,
    proposed: 1,
    passes: 9,
    fixes: 0,
    testsOk: 8,
    testsBad: 0,
    rewritten: 1,
    faster: 1.5,
    leaner: 1.4,
  })
  assert.ok(good.points > 0 && good.points <= 8)
  assert.ok(good.confidence > 0 && good.confidence <= 1)

  const bad = scoreTrack({
    calls: 20,
    ok: 2,
    approved: 0,
    declined: 12,
    applied: 0,
    proposed: 6,
    passes: 0,
    fixes: 9,
    testsOk: 0,
    testsBad: 7,
    rewritten: 12,
    faster: 0.6,
    leaner: 0.7,
  })
  assert.ok(bad.points < 0 && bad.points >= -8)
})

test('scoreTrack hız iyiliği kaliteyi telafi etmez', () => {
  const result = scoreTrack({
    calls: 20,
    ok: 4,
    approved: 0,
    declined: 10,
    applied: 0,
    proposed: 5,
    passes: 1,
    fixes: 9,
    testsOk: 1,
    testsBad: 8,
    rewritten: 10,
    faster: 2,
    leaner: 2,
  })
  assert.ok(result.points < 0)
})

test('recallNotes sorgu ve dosya yoksa sonuç vermez', () => {
  const notes = [
    {
      id: 'p',
      project: 'pixel',
      enabled: true,
      pinned: true,
      kind: 'note',
      text: 'herhangi bir not',
      updated: '2024-05-01T10:00:00Z',
    },
  ]
  assert.deepEqual(recallNotes(notes, { project: 'pixel', query: '', files: [] }), [])
})

test('recallNotes aynı projeden ilgili notları seçer', () => {
  const notes = [
    {
      id: 'a',
      project: 'pixel',
      enabled: true,
      pinned: true,
      kind: 'note',
      text: 'Oturum açma ve auth token yenileme akışı auth.ts dosyasında.',
      updated: '2024-05-02T10:00:00Z',
    },
    {
      id: 'b',
      project: 'pixel',
      enabled: true,
      pinned: false,
      kind: 'note',
      text: 'Login flow uses refresh tokens in auth.ts.',
      updated: '2024-05-01T10:00:00Z',
    },
    {
      id: 'c',
      project: 'other',
      enabled: true,
      pinned: true,
      kind: 'note',
      text: 'auth token',
      updated: '2024-05-03T10:00:00Z',
    },
    {
      id: 'd',
      project: 'pixel',
      enabled: false,
      pinned: false,
      kind: 'note',
      text: 'auth token',
      updated: '2024-05-03T10:00:00Z',
    },
    {
      id: 'e',
      project: 'pixel',
      enabled: true,
      pinned: false,
      kind: 'note',
      text: 'Fatura ve özet',
      updated: '2024-05-03T10:00:00Z',
    },
  ]
  const selected = recallNotes(notes, {
    project: 'pixel',
    query: 'auth token oturum',
    files: ['auth.ts'],
    maxChars: 1000,
  })
  assert.ok(selected.includes('a'))
  assert.ok(selected.includes('b'))
  assert.equal(selected.includes('c'), false)
  assert.equal(selected.includes('d'), false)
  assert.equal(selected.includes('e'), false)
})

test('recallNotes kopyaları ayıklar ve karakter sınırını aşmaz', () => {
  const notes = [
    {
      id: 'x',
      project: 'pixel',
      enabled: true,
      pinned: false,
      kind: 'note',
      text: 'auth token duplicate text',
      updated: '2024-05-01T10:00:00Z',
    },
    {
      id: 'y',
      project: 'pixel',
      enabled: true,
      pinned: false,
      kind: 'note',
      text: 'AUTH TOKEN duplicate text',
      updated: '2024-05-02T10:00:00Z',
    },
    {
      id: 'z',
      project: 'pixel',
      enabled: true,
      pinned: true,
      kind: 'note',
      text: 'auth token pinned note',
      updated: '2024-05-03T10:00:00Z',
    },
  ]
  const selected = recallNotes(notes, { project: 'pixel', query: 'auth token', files: [], maxChars: 100 })
  assert.equal(selected.length, 2)
  assert.equal(selected[0], 'z')
  assert.equal(selected.includes('x'), false)
  const totalChars = selected.reduce((sum, id) => sum + notes.find((note) => note.id === id).text.length, 0)
  assert.ok(totalChars <= 100)
})

test('recallNotes en fazla dört not döner', () => {
  const names = ['one', 'two', 'three', 'four', 'five', 'six']
  const notes = names.map((name, index) => ({
    id: 'n' + index,
    project: 'pixel',
    enabled: true,
    pinned: false,
    kind: 'note',
    text: 'auth token note ' + name,
    updated: '2024-05-0' + (index + 1) + 'T10:00:00Z',
  }))
  const selected = recallNotes(notes, { project: 'pixel', query: 'auth token', files: [], maxChars: 1000 })
  assert.equal(selected.length, 4)
})

test('Fable review: unrelated link words and file extensions never qualify', () => {
  const hit = (text, query, files = []) =>
    recallNotes([{ enabled: true, text, project: 'p', id: 'a' }], { project: 'p', query, files })
  assert.deepEqual(hit('Fatura ve özet', 'auth ve token'), [])
  assert.deepEqual(hit('Tree and summary', 'auth and token'), [])
  assert.deepEqual(hit('Yanıtlar json biçiminde', '', ['package.json']), [])
  assert.deepEqual(hit('server notları', '', ['server/auth.js']), [])
  assert.deepEqual(hit('payload.js içinde', '', ['load.js']), [])
  assert.deepEqual(hit('İşçi kuyruğu', 'isci'), ['a'])
  assert.deepEqual(hit('auth akışı', '', ['src/auth.js']), ['a'])
})
test('Fable review: absent evidence is neutral, fast responses cannot cancel explicit rejection', () => {
  assert.deepEqual(scoreTrack({ calls: 10 }), { points: 0, confidence: 0 })
  assert.ok(Math.abs(scoreTrack({ calls: 10, ok: 10 }).points) <= 3)
  assert.ok(scoreTrack({ calls: 8, ok: 8, declined: 7, faster: 2, leaner: 2 }).points < 0)
})
