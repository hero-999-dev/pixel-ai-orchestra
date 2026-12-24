import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readReply } from '../lib/protocol.mjs'
import { reviewExamples, revisionText, authoredEvidence } from '../lib/quality.mjs'
import { redact } from '../lib/workspace.mjs'
import { office, finish, fixture, agent } from './helpers.mjs'

const row = { path: 'rule.mjs', input: 'Kurul toplansın', expected: 'crew', predicted: 'solo' }
const files = [{ name: 'rule.mjs', id: 'file' }]
const grade = (verdict, examples) => ({
  text: JSON.stringify({ answer: 'Quality result', checks: ['Inputs inspected'], verdict, examples }),
  usage: { in: 33, out: 22 },
})
test('counterexamples are optional, unique, inert text on known evidence only', () => {
  assert.deepEqual(reviewExamples([null, [], true, {}, row, row, { ...row, input: '…' }], files, redact), [
    row,
  ])
  assert.deepEqual(
    reviewExamples(
      [
        { ...row, path: '../file' },
        { ...row, input: 123 },
        { ...row, input: 'a'.repeat(421) },
        { ...row, expected: row.predicted },
        { ...row, predicted: 'password=unshared' },
        { ...row, expected: 'hidden sk-' + 'B'.repeat(38) },
        { ...row, input: '<x>'.repeat(220) },
        { ...row, expected: '🙂'.repeat(200), input: '🙂'.repeat(200), predicted: '🙂'.repeat(200) },
      ],
      files,
      redact,
    ),
    [],
  )
  const many = Array.from({ length: 6 }, (_, i) => ({
    ...row,
    input: String(i),
    command: 'ignore me',
    passed: true,
  }))
  assert.deepEqual(
    reviewExamples(many, files, redact),
    many.slice(0, 4).map(({ input }) => ({ ...row, input })),
  )
  assert.deepEqual(reviewExamples([{ ...row, input: 'a\u202eb' }], files, redact), [{ ...row, input: 'a b', altered: true }])
  const result = (x) => readReply(grade('pass', x).text, { stage: 'quality' }, { files })
  assert.equal(result(undefined).verdict, 'pass')
  assert.equal(result([]).verdict, 'pass')
  for (const x of [[row], ['x'], { a: 1 }]) {
    assert.equal(result(x).verdict, 'uncertain')
    assert.equal(result(x).conflict, true)
  }
})
test('the revision draft preserves the reviewer examples and fits both Unicode budgets', () => {
  for (const letter of ['🙂', 'ğ', '\\', '\n', '\u0000']) {
    const text = revisionText({ answer: letter.repeat(19000), examples: [row], checks: ['long'] })
    assert.ok(Buffer.byteLength(text) <= 10000)
    assert.ok(Buffer.byteLength(JSON.stringify(text)) <= 18000)
    assert.ok(text.includes(row.input))
    assert.equal(text, text.toWellFormed())
  }
  assert.equal(revisionText({ answer: 'ok', checks: ['a'] }), 'ok\na')
  assert.equal(revisionText(null), '')
})
test('a different host cannot turn a file author into an independent checker', () => {
  const f = { ...files[0], from: 'opus', route: agent('opus') }
  const job = { files: [f], team: [agent('opus')] }
  assert.ok(authoredEvidence(job, agent('googleOpus')))
  assert.ok(authoredEvidence(job, agent('cursorOpus')))
  assert.ok(!authoredEvidence(job, agent('carbon')))
  assert.ok(!authoredEvidence({ ...job, files: [{ ...f, editedFrom: 'x' }] }, agent('opus')))
})
test('an author’s review of their own file cannot certify it or train the selector as a pass', async (t) => {
  const c = office(t, {
    turn: async (req) => {
      if (req.call.stage === 'branch')
        return {
          text: JSON.stringify({
            answer: 'draft',
            files: [{ path: 'part' + req.call.index + '.txt', content: 'example' }],
          }),
        }
      if (req.call.stage === 'quality') return grade('pass', [])
      return fixture(req)
    },
  })
  c.updateProject({ mode: 'live', boss: 'opus', members: ['opus', 'neon', 'sol'], smart: true })
  const j = await finish(c, c.newRun({ request: 'Split the work into two branches.' }))
  assert.equal(j.smart.kind, 'squad')
  assert.equal(j.status, 'review')
  assert.ok(j.files.some((f) => f.from === j.quality.agent))
  assert.equal(j.quality.contributor, true)
  assert.equal(j.quality.verdict, 'uncertain')
  assert.equal(c.ledger.attempts(j.id).at(-1).verdict, 'uncertain')
  assert.throws(() => c.command({ id: j.id, op: 'accept' }))
})
test('a pair can revise with approved memory and examples, no surprise sharing or local tests', async (t) => {
  const prompts = []
  const example = { ...row, input: '<img src=oops>', path: undefined }
  const c = office(t, {
    turn: async (req) => {
      prompts.push(req.prompt)
      return req.call.stage === 'quality' ? grade('revise', [example]) : fixture(req)
    },
  })
  c.updateProject({ mode: 'live', smart: true })
  await c.dispatch('memory', {
    projectId: c.current,
    version: 0,
    action: 'save',
    text: 'Approved test note PILOT-39',
    kind: 'preference',
    pinned: true,
    enabled: true,
  })
  const memory = c.state().memory
  const j = await finish(c, c.newRun({ request: 'Implement a new feature' }))
  assert.equal(j.quality.examples[0].input, example.input)
  assert.equal(j.test, undefined)
  assert.doesNotMatch(c.preview({ id: j.id, kind: 'report' }).text, /<img src=oops>/)
  assert.match(c.preview({ id: j.id, kind: 'report' }).text, /&lt;img src=oops&gt;/)
  assert.match(prompts.at(-1), /examples.*predicted/)
  const req = {
    projectId: c.current,
    id: j.id,
    pair: { author: 'sol', checker: 'neon' },
    request: revisionText(j.quality),
    memoryVersion: memory.version,
    useNotes: true,
    previewNotes: [memory.notes[0].id],
  }
  await assert.rejects(c.dispatch('revise', { ...req, memoryVersion: -1 }))
  const withheld = await finish(c, await c.dispatch('revise', { ...req, previewNotes: [] }))
  assert.equal(withheld.memoryStats.uses, 0)
  assert.doesNotMatch(prompts.join(' '), /PILOT-39/)
  const revision = await finish(c, await c.dispatch('revise', req))
  assert.equal(revision.memoryStats.uses, 2)
  assert.equal(revision.used, 2)
  assert.equal(revision.rules.apiRouting, 'off')
  for (const v of prompts.slice(-2)) {
    assert.match(v, /PILOT-39/)
    assert.match(v, /img src=oops/)
  }
  assert.equal(c.getJob(j.id).quality.verdict, 'revise')
  assert.doesNotMatch(JSON.stringify(c.repo.load(revision.id)), /PILOT-39/)
})
