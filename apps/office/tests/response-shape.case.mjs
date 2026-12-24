import test from 'node:test'
import assert from 'node:assert/strict'
import { formatHint, formatRules, formatWarnings, visibleEvents } from '../lib/response-shape.mjs'
import { reopenCLI, terminalKey, sameEndpoint } from '../lib/drafts.mjs'
import { personLog } from '../lib/person.mjs'
const request = 'İş bölümü kuralındaki «Kurul toplansın» ifadesini bir cümleyle açıkla.'
const answer =
  '«Kurul toplansın» ifadesi bir oylama talebidir: modeller arasında karar oylamayla verilsin anlamına gelir. Çelişen olumlu taleplerde bu talep, tek model talebinden sonra ve paralel çalışmadan önce gelir.'
test('a live quote interpretation got the right single call but two sentences instead of one', () => {
  assert.deepEqual(formatRules(request), [{ unit: 'sentences', op: 'eq', limit: 1 }])
  assert.match(formatHint(request), /exactly 1 sentence/)
  assert.deepEqual(formatWarnings(request, answer), [{ unit: 'sentences', op: 'eq', limit: 1, actual: 2 }])
  assert.deepEqual(formatWarnings(request, 'Bu bir oylama talebidir.'), [])
  assert.deepEqual(formatWarnings(request, 'Dr. Deniz bunu 5.5 sürümünde yaptı.'), [])
  assert.deepEqual(formatWarnings('Summarize in a single sentence.', '[Docs](https://a.b/ok).'), [])
  assert.deepEqual(
    formatWarnings('Summarize in one sentence.', 'Yes. No?').map((r) => r.actual),
    [2],
  )
  assert.deepEqual(formatWarnings('Explain in one sentence.', '~~~js\ncode. code\n~~~'), [])
})
test('length constraints understand Turkish and English without checking prose lists or code', () => {
  const rows = [
    ['Yalnız iki kısa satır, araç kullanma.', 'a\n\nb\nc', 'lines', 'eq', 2, 3],
    ['En fazla dört kelime kullan.', 'bir iki üç dört beş', 'words', 'max', 4, 5],
    ['Tam üç madde yaz.', '- İlk\n- Son', 'items', 'eq', 3, 2],
    ['Use at least two sentences.', 'One', 'sentences', 'min', 2, 1],
    ['Write exactly 3 bullet points.', '1. First\n2. Last', 'items', 'eq', 3, 2],
    ['Answer in no more than 5 words.', 'This is a very long response.', 'words', 'max', 5, 6],
    ['Özetle, tek cümle olsun.', 'A. Son.', 'sentences', 'eq', 1, 2],
    ['Only two lines', 'a', 'lines', 'eq', 2, 1],
    ['İki cümlede açıkla.', 'Kısa.', 'sentences', 'eq', 2, 1],
    ['Write a summary in three sentences.', 'A short one.', 'sentences', 'eq', 3, 1],
  ]
  for (const [req, a, unit, op, limit, actual] of rows)
    assert.deepEqual(formatWarnings(req, a), [{ unit, op, limit, actual }], req)
  for (const req of [
    'Yalnız iki satır yaz.',
    'En çok 3 kelime kullan.',
    'En az bir cümle.',
    'Use at least two lines.',
    'No more than 2 words.',
    'Return 2 items.',
  ])
    assert.deepEqual(formatWarnings(req, 'a\nb'), [], req)
})
test('quoted, contradictory and unrelated mentions do not become output requirements', () => {
  for (const req of [
    null,
    '',
    '> Write in 2 lines',
    '“İki cümle yaz” ne demek?',
    'Read the first 10 lines.',
    'Yalnız bir cümle yazma.',
    'Use two or three lines.',
    'Write around 100 words.',
    'I have 3 cats.',
    'Use 2 sentences. Use 3 sentences.',
    '3-4 satır yaz.',
    'Örneğin tek cümlede anlat.',
    'Count 4 lines.',
    'Explain the term «one sentence».',
    'What does "Write 3 sentences" mean?',
    '~~~\nEn çok 5 satır.\n~~~',
    'Summarize each section in 3 sentences.',
    'Read 3 lines of input.',
    'Output at most 5 lines per file.',
    'One sentence is enough information for him.',
    'İlk 3 satırı getir.',
    'Bu iki satır neden var?',
    'He wrote it in one sentence.',
  ])
    assert.equal(formatHint(req), '', req)
})
test('a repeated CLI failure is shown once in chat, full history remains intact', () => {
  const ev = [
    { type: 'user', text: 'Hi' },
    { type: 'warning', text: 'X' },
    { type: 'note', text: 'X' },
  ]
  const j = { problem: 'X', status: 'blocked', events: ev }
  assert.deepEqual(visibleEvents(j), [ev[0]])
  assert.equal(ev.length, 3)
  for (const opts of [{ wake: 99 }, { problem: 'different' }, { status: 'done' }])
    assert.equal(visibleEvents({ ...j, ...opts }), ev)
})
test('retry is a draft on the exact endpoint, never a new call or a silent edit', () => {
  const a = { id: 'grok', model: 'grok-X', pool: 'cursor', effort: 'medium', enabled: true }
  const p = { id: 'project', mode: 'live' }
  const j = {
    id: 'job',
    consoleSeat: a.id,
    team: [a],
    projectId: p.id,
    mode: p.mode,
    used: 1,
    rules: { maxCalls: 1 },
    status: 'blocked',
    request,
    events: [],
    inflight: {},
  }
  const drafts = new Map(),
    key = terminalKey(p, a)
  assert.equal(reopenCLI(drafts, p, j, a), 'ready')
  assert.equal(drafts.size, 0)
  for (const patch of [
    { enabled: false },
    { model: 'other' },
    { pool: 'grok' },
    { id: 'other' },
    { effort: 'high' },
  ]) {
    assert.equal(reopenCLI(drafts, p, j, { ...a, ...patch }, true), null)
    if (patch.enabled !== false) assert.notEqual(terminalKey(p, { ...a, ...patch }), key)
  }
  for (const change of [
    { mode: 'demo' },
    { projectId: 'other' },
    { consoleSeat: null },
    { used: 0 },
    { final: {} },
    { status: 'queued' },
    { request: '' },
  ])
    assert.equal(reopenCLI(drafts, p, { ...j, ...change }, a, true), null)
  assert.equal(drafts.size, 0)
  assert.equal(reopenCLI(drafts, p, j, a, true), 'ready')
  assert.equal(drafts.get(key), request)
  assert.equal(drafts.get('skip|' + key), true)
  assert.equal(drafts.get('fresh|' + key), true)
  drafts.set(key, 'Unsent')
  assert.equal(reopenCLI(drafts, p, j, a, true), 'existing')
  assert.equal(drafts.get(key), 'Unsent')
  assert.equal(j.used, 1)
  assert.equal(sameEndpoint(a, { ...a, effort: 'high' }), false)
  assert.equal(sameEndpoint(a, { ...a, pool: 'grok' }), false)
  const event = { id: 'e', type: 'message', actor: a.id, stage: 'chat', text: answer }
  const log = personLog({ ...j, status: 'done', events: [event] }, a.id, [])
  assert.equal(log.rows.at(-1).checkRequest, request)
  assert.equal(
    personLog({ ...j, mode: 'demo', events: [event] }, a.id, []).rows.at(-1).checkRequest,
    undefined,
  )
})
