import test from 'node:test'
import assert from 'node:assert/strict'
import { DECIDE_MAX, decideState, decideRow, decideRequest, deliveryProof } from '../lib/decide.mjs'
import { reviewStamp } from '../lib/quality.mjs'

const job = (over = {}) => ({
  id: 'j1',
  projectId: 'p1',
  created: 5,
  title: 'Bir iş',
  mode: 'solo',
  files: [
    { id: 'f1', name: 'a.mjs', applied: true },
    { id: 'f2', name: 'b.mjs', applied: false },
  ],
  team: [{ id: 'a1', pool: 'x', model: 'm', name: 'GLM' }],
  final: { agent: 'a1', answer: 'gizli yanıt' },
  ...over,
})

test('DECIDE_MAX is 200', () => {
  assert.equal(DECIDE_MAX, 200)
})

test('decideState follows the audit and the local check', () => {
  assert.equal(decideState(job()), 'unchecked')
  assert.equal(decideState(job({ quality: { verdict: 'pass', at: 1 } })), 'pass')
  assert.equal(decideState(job({ quality: { verdict: 'revise', at: 1 } })), 'warn')
  assert.equal(decideState(job({ quality: { verdict: 'pass', stale: true, at: 1 } })), 'warn')
  assert.equal(decideState(job({ checks: { status: 'failed' } })), 'warn')
  assert.equal(decideState(job({ checks: { status: 'passed' } })), 'unchecked')
  assert.equal(decideState(job({ checks: { status: 'failed' }, quality: { verdict: 'pass', at: 1 } })), 'warn')
})

test('decideRow carries counts, author and stamp only', () => {
  const j = job({ quality: { verdict: 'pass', at: 3 } })
  const before = structuredClone(j)
  const row = decideRow(j)
  assert.deepEqual(Object.keys(row), [
    'id',
    'projectId',
    'created',
    'title',
    'mode',
    'state',
    'verdict',
    'files',
    'applied',
    'author',
    'stamp',
  ])
  assert.equal(row.id, 'j1')
  assert.equal(row.projectId, 'p1')
  assert.equal(row.created, 5)
  assert.equal(row.title, 'Bir iş')
  assert.equal(row.mode, 'solo')
  assert.equal(row.state, 'pass')
  assert.equal(row.verdict, 'pass')
  assert.equal(row.files, 2)
  assert.equal(row.applied, 1)
  assert.deepEqual(row.author, { id: 'a1', pool: 'x', model: 'm', name: 'GLM' })
  assert.equal(row.stamp, reviewStamp(j))
  assert.ok(!JSON.stringify(row).includes('gizli yanıt'))
  assert.deepEqual(j, before)
})

test('decideRow tolerates missing parts', () => {
  const row = decideRow({ id: 'j2', projectId: 'p2', files: undefined, team: [], final: null })
  assert.equal(row.files, 0)
  assert.equal(row.applied, 0)
  assert.equal(row.author, null)
  assert.equal(row.state, 'unchecked')
  assert.equal(row.verdict, null)
})

test('decideRow author fills absent fields with empty strings', () => {
  const row = decideRow(job({ team: [{ id: 'a1' }], final: { agent: 'a1' } }))
  assert.deepEqual(row.author, { id: 'a1', pool: '', model: '', name: '' })
})

const item = (id, over = {}) => ({ id, projectId: 'p' + id, stamp: 's', ...over })

test('decideRequest accepts a valid accept request', () => {
  assert.deepEqual(decideRequest({ action: 'accept', items: [item('a'), item('b')] }), {
    action: 'accept',
    items: [
      { id: 'a', projectId: 'pa', stamp: 's' },
      { id: 'b', projectId: 'pb', stamp: 's' },
    ],
  })
})

test('decideRequest reopens without a stamp', () => {
  assert.deepEqual(decideRequest({ action: 'reopen', items: [item('a', { stamp: null })] }), {
    action: 'reopen',
    items: [{ id: 'a', projectId: 'pa', stamp: '' }],
  })
})

test('decideRequest enforces the 1..200 length', () => {
  const many = (n) => Array.from({ length: n }, (_, i) => item('i' + i))
  assert.equal(decideRequest({ action: 'accept', items: [] }), null)
  assert.equal(decideRequest({ action: 'accept', items: many(DECIDE_MAX) }).items.length, DECIDE_MAX)
  assert.equal(decideRequest({ action: 'accept', items: many(DECIDE_MAX + 1) }), null)
})

test('decideRequest validates ids, projects and duplicates', () => {
  const ask = (items) => decideRequest({ action: 'accept', items })
  assert.equal(ask([item('')]), null)
  assert.equal(ask([item('a'.repeat(101))]), null)
  assert.equal(ask([item('a', { projectId: '' })]), null)
  assert.equal(ask([item('a', { projectId: 'p'.repeat(101) })]), null)
  assert.equal(ask([item('a'), item('a')]), null)
  assert.equal(decideRequest({ action: 'accept', items: [item('a'.repeat(100), { projectId: 'p'.repeat(100) })] }).items.length, 1)
})

test('decideRequest validates the stamp per action', () => {
  const big = 'x'.repeat(20000)
  const ask = (action, stamp) => decideRequest({ action, items: [item('a', { stamp })] })
  assert.equal(ask('accept', ''), null)
  assert.equal(ask('accept', 'x'.repeat(20001)), null)
  assert.equal(ask('accept', big).items[0].stamp, big)
  assert.equal(ask('close', big).items[0].stamp, big)
  assert.equal(ask('close', undefined), null)
  assert.deepEqual(ask('reopen', undefined).items, [{ id: 'a', projectId: 'pa', stamp: '' }])
})

test('decideRequest rejects bad shapes without throwing', () => {
  assert.equal(decideRequest(null), null)
  assert.equal(decideRequest(5), null)
  assert.equal(decideRequest('x'), null)
  assert.equal(decideRequest([]), null)
  assert.equal(decideRequest({}), null)
  assert.equal(decideRequest({ action: 'open', items: [item('a')] }), null)
  assert.equal(decideRequest({ action: 'accept', items: 'a' }), null)
  assert.equal(decideRequest({ action: 'accept', items: [null, 5, []] }), null)
  assert.equal(decideRequest({ action: 'accept', items: [item('a', { extra: 1 })] }).items[0].extra, undefined)
})

test('a model review, a local test and the owner decision are three separate facts', () => {
  const read = (over) => deliveryProof(job({ files: [], ...over })).map((x) => x.tone + ':' + x.text)
  const pass = { quality: { verdict: 'pass', at: 1 } }
  // The reported fault: "Passed" stood alone although no test had run.
  assert.deepEqual(read(pass), ['good:Uygun bulundu', 'none:Çalıştırılmadı', 'wait:Bekleniyor'])
  assert.equal(read({})[0].split(':')[0], 'none')
  const tests = [
    [{ code: 0, at: 1 }, 'good:Geçti'],
    [{ code: 1, at: 1 }, 'bad:Geçmedi'],
    [{ code: 0, at: 1, stale: true }, 'wait:Güncel değil'],
    [{ code: 0, at: 1, empty: true }, 'wait:Sonuç vermedi'],
  ]
  for (const [test, text] of tests) assert.equal(read({ ...pass, test })[1], text)
  // Green only when the tested folder really held the delivery.
  const file = (over) => ({ id: 'f', name: 'a.mjs', content: 'x', ...over })
  const green = { ...pass, test: { code: 0, at: 1 } }
  assert.equal(read({ ...green, files: [file({ applied: true })] })[1], 'good:Geçti')
  for (const files of [[file()], [file({ applied: true }), file({ id: 'g' })]])
    assert.equal(read({ ...green, files })[1], 'wait:Geçti, uygulanmayan dosyalar denenmedi')
  // Stopped or never started is not a failed test.
  assert.equal(read({ ...pass, test: { code: -1, at: 1 } })[1], 'wait:Sonuç vermedi')
  const own = (proof) => read({ checks: { status: 'none', proof } })[1]
  assert.equal(own({ ran: true, tests: 2, caught: 2, total: 2 }), 'wait:Yalnız teslim edilen testler geçti')
  assert.equal(own({ ran: false, failing: ['a'] }), 'bad:Teslim edilen testler geçmedi')
  assert.equal(read({ ...pass, status: 'done', accepted: true })[2], 'good:Onaylandı')
  assert.equal(read({ ...pass, status: 'done' })[2], 'wait:Bekleniyor')
})
