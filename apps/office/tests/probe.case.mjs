// docs/karar-PAO-37A.md. Real child processes, no real model.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { Workflow } from '../lib/workflow.mjs'
import { office, fixture, finish, temp } from './helpers.mjs'
import { probeExamples, readExample, standalone, refuted } from '../lib/probe.mjs'
import { readReply, preparePrompt } from '../lib/protocol.mjs'
import { revisionText } from '../lib/quality.mjs'

const SRC = [
  'export function parse(s) {',
  "  if (typeof s !== 'string') throw new TypeError('text')",
  "  const m = /^(\\d+) h$/.exec(s)",
  '  return m ? m[1] * 3600 : null',
  '}',
  'export const list = (n) => ({ b: [n, -0], a: undefined })',
  'export function spin() { while (true) {} }',
  'export const later = () => Symbol.iterator',
  'export function reach() { return missing }',
  'const hidden = () => 1',
].join('\n')
const file = (content, name = 'm.mjs') => ({ id: name, name, content })
const ex = (input, expected, predicted = '"other"', path = 'm.mjs') => ({ path, input, expected, predicted })
const job = (examples, content = SRC) => ({ files: [file(content)], quality: { verdict: 'revise', examples } })
const kinds = async (examples, content) => (await probeExamples(job(examples, content))).map((r) => r.result)

test('real results decide each example', async () => {
  const r = await probeExamples(
    job([
      ex("parse('2 h')", '7200'),
      ex("parse('x')", '0'),
      ex('parse(5)', 'TypeError'),
      ex('parse(5)', 'null'),
      ex("import('./m.mjs')", 'loads', 'SyntaxError: broken'),
      ex('list(1)', '{ a: undefined, b: [1, -0] }'),
      ex('list(1)', '{ a: undefined, b: [1, 0] }'),
      ex("parse('1 h')", 'throws RangeError'),
    ]),
  )
  assert.deepEqual(r.map((x) => x.result), ['matches', 'differs', 'matches', 'differs', 'matches', 'matches', 'differs', 'differs'])
  assert.equal(r[1].actual, 'null')
  assert.equal(r[3].actual, 'TypeError')
})
test('whatever cannot be known stays unknown, and an endless loop ends', async () => {
  const rows = ['spin()', 'later()', 'reach()', 'hidden()', 'parse(process.exit())', "parse('1 h').length", 'parse(list(1))', 'plain words'].map((i) => ex(i, '1'))
  assert.deepEqual(await kinds([...rows, ex("parse('1 h')", 'about an hour')]), Array(9).fill('unknown'))
})
test('a module that does not compile is a confirmed defect only where the parser agrees to try it', async () => {
  assert.deepEqual(await kinds([ex("import('./m.mjs')", 'loads', 'SyntaxError')], 'export const a = ;'), ['unknown'])
  assert.deepEqual(await kinds([ex("import('./other.mjs')", 'loads', 'SyntaxError')]), ['unknown'])
  assert.deepEqual(await kinds([ex("import('./m.mjs')", 'loads', 'returns null')]), ['unknown'])
})
test('claims one return value cannot settle stay unknown', async () => {
  const src = [
    'const R = /^\\d+$/g',
    'export const isNum = (s) => R.test(s)',
    'export class Bad extends Error {}',
    "export const bad = () => { throw new Bad('x') }",
    'export const groups = (s) => /(?<h>\\d)/.exec(s).groups',
    'export const hole = () => { const a = []; a.length = 1; a.total = 1; return a }',
    'class Sub extends Array {}',
    'export const sub = () => new Sub(1, 2)',
    "export const sym = () => ({ a: 1, [Symbol.for('x')]: 2 })",
  ].join('\n')
  const rows = [
    ex("isNum('1')", 'true', 'false on the second call'),
    ex("isNum('1')", 'true', ' true '),
    ex("import('./m.mjs')", 'exports parse', "SyntaxError: does not provide an export named 'parse'"),
    ex("import('./m.mjs')", 'TypeError', 'ReferenceError'),
    ex("import('./b/m.mjs')", 'loads', 'SyntaxError'),
    ex('bad()', 'Bad', 'null'),
    ex("groups('1')", "{ h: '1' }"),
    ex('hole()', '[undefined]'),
    ex('sym()', '{ a: 1 }'),
    ex('sub()', '[1, 2]'),
    ex("import('./m.mjs')", 'isNum(null) returns 0', 'TypeError'),
    ex("import('./m.mjs')", 'SyntaxError: x', 'TypeError'),
    ex("import('./m.mjs')", 'loads', 'TypeError when isNum(null) is called'),
    { ...ex("isNum('1')", 'true', 'false'), altered: true },
  ]
  assert.deepEqual(await kinds(rows, src), Array(rows.length).fill('unknown'))
  assert.deepEqual(await kinds([ex("isNum('1')", 'true', 'false')], src), ['matches'])
})
test('nothing but the parsed values of an example reaches the program', async () => {
  const forged = [
    '/* (); return "=999"; /* */ parse(1)',
    '// (); return "=999"; (\nparse(1)',
    'parse(/* ) */ 1 /* ; return "=999" */)',
  ]
  for (const input of forged) {
    assert.equal(readExample(ex(input, '999')), null)
    assert.deepEqual(await kinds([ex(input, '999')]), ['unknown'])
  }
  assert.equal(readExample(ex('(parse)({ "a b": [-1, `x`], 2: 3n })', '1')).args, '({"2":3n,"a b":[-1,"x"]})')
  assert.equal(readExample(ex('parse(1)', '7 /* )) + evil(( */')), null)
  assert.equal(readExample(ex('parse(1)', 'true', 'false // on the second call')), null)
  assert.equal(readExample(ex('parse(1)', '{ a: 1, b: 2 }', '{ b: 2, a: 1 }')), null)
})
test('a .js file runs only where Node reads it as a module', (t) => {
  const root = temp(t)
  const js = file(SRC, 'm.js')
  assert.equal(standalone(js, { root }), false)
  fs.writeFileSync(root + '/package.json', '{"type":"module"}')
  assert.equal(standalone(js, { root }), true)
  assert.equal(standalone(js, { root, files: [file('{}', 'package.json')] }), false)
  fs.writeFileSync(root + '/package.json', '{"type":"commonjs"}')
  assert.equal(standalone(js, { root }), false)
})
test('a changed character in an example is remembered', () => {
  const read = (input) =>
    readReply(JSON.stringify({ answer: 'a', checks: ['c'], verdict: 'revise', examples: [ex(input, '1', '2')] }), { stage: 'quality' }, { files: [file(SRC)] }).examples[0]
  assert.equal(read("parse('a" + String.fromCharCode(12) + "b')").altered, true)
  assert.equal(read("parse('a b')").altered, undefined)
})
test('a stale test or a file changed on disk keeps the fix', async (t) => {
  const root = temp(t)
  const src = 'export const f = () => 1'
  fs.writeFileSync(root + '/m.mjs', src)
  const make = (test) => ({
    id: 'j', events: [], team: [], answers: {}, rules: {}, smart: { kind: 'pair', risk: false, reasons: [] }, test,
    files: [{ ...file(src), applied: true }],
    quality: { verdict: 'revise', allShown: true, examples: [ex('f()', '1', '2')] },
  })
  const wf = new Workflow({ context: () => ({}), save: () => {}, root, localTest: { probe: () => true, fresh: () => false } })
  const signal = new AbortController().signal
  assert.equal(await wf.probeAudit(make(), signal), true)
  assert.equal(await wf.probeAudit(make({ code: 0, stale: false }), signal), false)
  fs.writeFileSync(root + '/m.mjs', 'export const f = () => 2')
  assert.equal(await wf.probeAudit(make(), signal), false)
})
test('only stand-alone modules run', () => {
  const ok = (s, name) => standalone(file(s, name))
  assert.ok(ok(SRC))
  assert.ok(ok('// uses no process, Date or import\nexport const a = 1'))
  for (const s of [
    "import fs from 'node:fs'\nexport const a = 1",
    "export { a } from './b.mjs'",
    "export const a = () => import('./b.mjs')",
    'export const a = import.meta.url',
    'export const a = () => Date.now()',
    "export const a = () => Math['random']()",
    'export const a = () => process.env',
    'export const a = (x) => x.toLocaleString()',
    'export const a = async () => 1',
    'export const a = () => Promise.resolve(1)',
    'export const a = () => Math[`random`]()',
    "export const a = () => typeof MessageEvent !== 'undefined'",
    'const a = 1',
  ])
    assert.equal(ok(s), false, s)
  assert.equal(ok(SRC, 'm.py'), false)
  assert.equal(standalone({ ...file(SRC), deleted: true }), false)
})
test('an example is one call with literal values', () => {
  assert.equal(readExample(ex('f({ __proto__: 1 })', '1')), null)
  assert.equal(readExample(ex('f(g())', '1')), null)
  assert.equal(readExample(ex('a.f(1)', '1')), null)
  assert.equal(readExample(ex('f(1); g()', '1')), null)
  assert.ok(readExample(ex('f([1, -2, { a: null }], undefined)', "'x'")))
})
test('the sandbox gives the module nothing of the machine', async () => {
  const src = "export const f = () => { try { return f.constructor('return typeof process')() } catch (e) { return e.name } }"
  assert.deepEqual(await probeExamples(job([ex('f()', "'EvalError'")], src)), [{ result: 'matches', actual: '"EvalError"' }])
})
test('no process without a runnable example, a broken child is unknown, a stop is a stop', async () => {
  let runs = 0
  const run = async () => (runs++, { stdout: 'junk' })
  assert.deepEqual(await probeExamples(job([ex('words', '1')]), undefined, { run }), [{ result: 'unknown' }])
  assert.equal(runs, 0)
  assert.deepEqual(await probeExamples(job([ex('parse(1)', '1')]), undefined, { run }), [{ result: 'unknown' }])
  const c = new AbortController()
  c.abort()
  await assert.rejects(probeExamples(job([ex('parse(1)', '1')]), c.signal, { run: async () => { throw new Error('stopped') } }))
})
test('allShown survives only when every offered example did', () => {
  const read = (examples, extra = {}) =>
    readReply(JSON.stringify({ answer: 'a', checks: ['c'], verdict: 'revise', examples, allShown: true, ...extra }), { stage: 'quality' }, { files: [file(SRC)] })
  assert.equal(read([ex('parse(1)', '1', '2')]).allShown, true)
  assert.equal(read([ex('parse(1)', '1', '2'), { input: 5 }]).allShown, undefined)
  assert.equal(read([ex('parse(1)', '1', '2')], { allShown: 'yes' }).allShown, undefined)
  assert.equal(read([]).allShown, undefined)
})
test('risk, a requested review, a failing test or an untested example keep the fix', () => {
  const base = () => ({
    files: [file(SRC)],
    rules: {},
    smart: { kind: 'pair', risk: false, reasons: [] },
    quality: { verdict: 'revise', allShown: true, examples: [{ ...ex('parse(1)', '1'), local: { result: 'matches' } }] },
  })
  assert.equal(refuted(base()), true)
  const no = (change) => { const j = base(); change(j); assert.equal(refuted(j), false) }
  no((j) => (j.smart.risk = true))
  no((j) => (j.test = { code: 1 }))
  no((j) => (j.test = { code: 0, stale: true }))
  no((j) => (j.unrecorded = true))
  no((j) => (j.quality.allShown = false))
  no((j) => (j.quality.versionMismatch = true))
  no((j) => (j.quality.examples[0].local.result = 'unknown'))
  no((j) => (j.quality.verdict = 'uncertain'))
  no((j) => (j.files = [file('export const a = ;')]))
})

function setup(t, examples, { set = {}, reply = {} } = {}) {
  const log = []
  const say = (x) => ({ usage: { in: 500, out: 100 }, text: JSON.stringify(x) })
  const c = office(t, {
    turn: async (req) => {
      log.push({ stage: req.call.stage, prompt: req.prompt })
      if (req.call.stage === 'final') return say({ answer: 'done', files: [{ path: 'm.mjs', content: SRC }] })
      if (req.call.stage === 'fix') return say({ answer: 'fixed', files: [{ path: 'm.mjs', content: SRC + '\n' }] })
      if (req.call.stage === 'quality') return say({ verdict: 'revise', answer: 'bug', checks: ['c'], examples, allShown: true, ...reply })
      return fixture(req)
    },
  })
  c.add(temp(t))
  c.updateProject({ mode: 'live', smart: true, rules: { apiRouting: 'off', autoTest: true, ...set } })
  return { log, run: () => finish(c, c.newRun({ request: 'Sayaç bileşeni ekle' })) }
}
const stages = (s) => s.log.map((x) => x.stage)
test('a false finding costs no fix call and is never called a pass', async (t) => {
  const s = setup(t, [ex("parse('2 h')", '7200')])
  const j = await s.run()
  assert.ok(stages(s).includes('quality'), stages(s).join())
  assert.ok(!stages(s).includes('fix'))
  assert.equal(j.quality.verdict, 'revise')
  assert.equal(j.quality.refuted, true)
  assert.equal(j.fix, undefined)
  assert.equal(j.status, 'review')
})
test('a confirmed finding goes to the author with the real result', async (t) => {
  const s = setup(t, [ex("parse('x')", '0', 'null'), ex("parse('2 h')", '7200')])
  const j = await s.run()
  const fix = s.log.find((x) => x.stage === 'fix')
  assert.ok(fix, stages(s).join())
  assert.match(fix.prompt, /"result":"differs","actual":"null"/)
  assert.match(fix.prompt, /do not change code for that example/)
  assert.equal(j.fix.status, 'done')
  assert.match(revisionText(j.quality), /yerelde denendi/)
  // PAO-62A rules 1 and 6: one second audit, its examples are tried, no second fix.
  assert.deepEqual(stages(s), ['final', 'quality', 'fix', 'quality'])
  assert.equal(j.quality.probed, true)
  assert.equal(j.auditHistory.length, 1)
})
test('without the owner permission, or with a finding that has no example, nothing changes', async (t) => {
  const off = setup(t, [ex("parse('2 h')", '7200')], { set: { autoTest: false } })
  const j = await off.run()
  assert.ok(stages(off).includes('fix'))
  assert.equal(j.quality.probed, undefined)
  const partial = setup(t, [ex("parse('2 h')", '7200')], { reply: { allShown: false } })
  await partial.run()
  assert.ok(stages(partial).includes('fix'))
})
