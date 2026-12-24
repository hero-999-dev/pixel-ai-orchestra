import { test } from 'node:test'
import assert from 'node:assert/strict'
import { office, finish, fixture, agent } from './helpers.mjs'
import {
  auditVersions,
  auditFiles,
  qualityVerdict,
  auditorRoute,
  reviewStamp,
  testEvidence,
} from '../lib/quality.mjs'
import { publicJob } from '../lib/controller.mjs'
import { modelIdentity } from '../lib/catalog.mjs'

test('review compares immutable per-path versions, even after reordering writes and undo', () => {
  const a = { id: 'a', name: 'A.py' },
    b = { id: 'b', name: 'b.py' },
    c = { id: 'c', name: 'a.PY' },
    d = { id: 'd', name: 'b.py', incomplete: true }
  const j = { files: [a, b, c, d], quality: { checkedIds: ['a', 'b'], verdict: 'revise', at: 10 } }
  assert.deepEqual(auditVersions(j), [
    { name: 'a.PY', previous: 1, current: 2, changed: true },
    { name: 'b.py', previous: 1, current: 1, changed: false },
  ])
  const stamp = reviewStamp(j)
  assert.equal(qualityVerdict(j), 'stale')
  a.applied = true
  assert.equal(auditVersions(j)[0].changed, false)
  assert.notEqual(stamp, reviewStamp(j))
  assert.equal(qualityVerdict(j), 'revise')
  delete a.applied
  assert.equal(stamp, reviewStamp(j))
  j.test = { at: 22, code: 0 }
  assert.notEqual(stamp, reviewStamp(j))
})
test('test summary exposes only bounded metadata, treating invalidated tests separately', () => {
  assert.equal(testEvidence(null), null)
  const evidence = { count: 17, at: 1, code: 0, output: 'PRIVATE' }
  assert.deepEqual(testEvidence(evidence), { at: 1, count: 17, status: 'passed' })
  assert.equal(testEvidence({ ...evidence, code: -1 }).status, 'failed')
  assert.equal(testEvidence({ ...evidence, empty: true }).status, 'empty')
  assert.equal(testEvidence({ ...evidence, stale: true }).status, 'stale')
  assert.equal(testEvidence({ ...evidence, count: -1 }).count, null)
})
test('history uses the frozen route even if the same seat now uses another model', () => {
  const a = agent('astra')
  const j = { team: [a] }
  const old = { agent: a.id, sourceModel: modelIdentity(a) }
  const q = { ...old, route: { pool: a.pool, model: a.model, effort: 'max' } }
  assert.equal(auditorRoute(j, q).effort, 'max')
  j.team = [{ ...a, model: 'other', effort: 'low' }]
  assert.equal(auditorRoute(j, q).model, a.model)
  assert.equal(auditorRoute(j, old).model, a.model)
  assert.equal(auditorRoute(j, old).effort, undefined)
})
const validate = (j, text) => ({
  op: 'validationNote',
  id: j.id,
  stamp: reviewStamp(j),
  previous: j.validationNote?.at || 0,
  text,
})
const live = async (t) => {
  const sent = []
  const c = office(t, {
    turn: async (req) => {
      sent.push(req.prompt)
      if (req.call.stage !== 'quality') return fixture(req)
      return {
        text: JSON.stringify({
          answer: 'Review result ' + sent.length,
          checks: ['Check <version>'],
          verdict: 'revise',
        }),
        usage: { in: 125, out: 50 },
      }
    },
  })
  c.updateProject({ mode: 'live' })
  const id = c.newRun({ request: 'Check numbers safely' })
  const j = await finish(c, id)
  return { c, j, sent }
}
test('verification note stays local, leaves the verdict untouched and becomes stale on re-review', async (t) => {
  const { c, j, sent } = await live(t)
  const tag = 'INTERNAL-VALIDATION-TEST-ONLY'
  const first = structuredClone(j.quality)
  const code = validate(j, tag)
  const n = sent.length
  c.command(code)
  const updated = c.getJob(j.id)
  assert.equal(sent.length, n)
  assert.equal(updated.validationNote.text, tag)
  assert.equal(updated.validationNote.stale, false)
  assert.equal(updated.quality.verdict, 'revise')
  assert.equal(publicJob(updated).validationNote.text, tag)
  assert.throws(() => c.command({ ...code, text: 'stale write' }))
  assert.throws(() => c.command({ id: j.id, op: 'accept' }))
  assert.ok(!JSON.stringify(updated.events).includes(tag))
  assert.ok(!c.preview({ id: j.id, kind: 'report' }).text.includes(tag))
  c.command({ op: 'quality', id: j.id, agent: 'carbon' })
  await finish(c, j.id)
  const reviewed = c.getJob(j.id)
  assert.equal(reviewed.validationNote.stale, true)
  assert.equal(sent.length, n + 1)
  assert.ok(!sent.at(-1).includes(tag))
  assert.equal(reviewed.auditHistory.length, 1)
  assert.equal(publicJob(reviewed).auditHistory[0].answer, first.answer)
  assert.equal(reviewed.quality.route.model, agent('carbon').model)
  const doc = c.preview({ id: j.id, kind: 'report' }).text
  assert.ok(!doc.includes(tag))
  assert.ok(doc.includes(first.answer))
  assert.ok(doc.includes(reviewed.quality.answer))
  assert.ok(doc.includes('&lt;version&gt;'))
  assert.ok(!doc.includes('Check <version>'))
  assert.deepEqual(
    reviewed.quality.checkedIds,
    auditFiles(reviewed).map((x) => x.id),
  )
  c.command(validate(reviewed, ''))
  assert.equal(c.getJob(j.id).validationNote, undefined)
})
test('reject obsolete or unsafe annotations and editing outside live delivery', async (t) => {
  const { c, j } = await live(t)
  assert.throws(() => c.command({ ...validate(j, 'note'), stamp: 'obsolete' }))
  assert.throws(() => c.command(validate(j, 'x'.repeat(2001))))
  assert.throws(() => c.command(validate(j, {})))
  c.command({ op: 'accept', id: j.id, acknowledge: true })
  assert.throws(() => c.command(validate(j, 'after close')))
})
