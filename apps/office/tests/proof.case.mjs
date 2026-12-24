// docs/karar-PAO-40A.md. Real child processes, no real model.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { Workflow } from '../lib/workflow.mjs'
import { temp } from './helpers.mjs'
import { runProcess } from '../lib/runner.mjs'
import { tryTests, readTest, pastedSource, faults } from '../lib/proof.mjs'

const SRC = [
  'export function clamp(value, min, max) {',
  "  if (![value, min, max].every(Number.isFinite)) throw new TypeError('finite')",
  "  if (min > max) throw new RangeError('order')",
  '  return Math.min(max, Math.max(min, value))',
  '}',
].join('\n')
const HEAD = "import { test, describe, it } from 'node:test'\nimport assert from 'node:assert/strict'\nimport { clamp } from './clamp.mjs'\n"
const GOOD =
  HEAD +
  [
    "describe('clamp', () => {",
    "  it('limits', () => { assert.equal(clamp(5, 0, 10), 5); assert.equal(clamp(-1, 0, 10), 0); assert.deepEqual([clamp(11, 0, 10)], [10]) })",
    "  it('equal bounds', () => assert.equal(clamp(3, 2, 2), 2))",
    '})',
    "test('errors', async (t) => {",
    "  await t.test('type', () => { for (const a of [[NaN, 0, 1], [0, NaN, 1], [0, 0, '1']]) assert.throws(() => clamp(...a), TypeError) })",
    "  await t.test('order', () => assert.throws(() => clamp(1, 3, 2), { name: 'RangeError' }))",
    '})',
  ].join('\n')
const WEAK = HEAD + "test('works', () => assert.equal(clamp(5, 0, 10), 5))"
const ASK = 'clamp için birim testleri yaz. Tek dosya: clamp.test.mjs.\n\n' + SRC
const file = (content, name = 'clamp.test.mjs', o = {}) => ({ id: name, name, content, ...o })
// Names the file in a condition, so only the sentence under test decides.
const sure = (x, name = 'clamp.mjs') => (x.includes(name) ? x : x + '. Fonksiyon ' + name + ' dosyasından export edilmiş sayılır.')
const job = (content, o = {}) => ({ request: ASK, files: [file(content)], ...o })

test('a thorough test file catches every broken copy, a weak one does not', async () => {
  const good = await tryTests(job(GOOD))
  assert.deepEqual([good.ran, good.tests, good.missed], [true, 5, []])
  assert.equal(good.caught, good.total)
  const weak = await tryTests(job(WEAK))
  assert.equal(weak.ran, true)
  assert.ok(weak.caught < weak.total && weak.missed.some((m) => m.kind === 'throw'))
})
test('a test that fails on the untouched source proves nothing', async () => {
  const wrong = GOOD.replace('clamp(5, 0, 10), 5', 'clamp(5, 0, 10), 6')
  assert.deepEqual(await tryTests(job(wrong)), { ran: false, tests: 0, caught: 0, total: 0, missed: [], failing: ['limits'] })
  assert.equal((await tryTests(job(HEAD + "test('empty', () => {})"))).ran, false)
  for (const body of ["test('late', async (t) => { t.test('x', () => assert.equal(clamp(1, 0, 2), 1)) })", "test('skip', { skip: true }, () => assert.ok(clamp(1, 0, 2)))"])
    assert.equal(await tryTests(job(HEAD + body)), null, body)
})
test('whatever the closed runner cannot answer is not tried', () => {
  const ok = (body, head = HEAD) => readTest(file(head + body))
  assert.ok(ok(GOOD.slice(HEAD.length)))
  for (const body of ['process.exit(0)', 'await import("./x.mjs")', 'Date.now()', 'Array.prototype.every = () => true', 'globalThis.x = 1', 'export const a = 1'])
    assert.equal(ok(body), null, body)
  assert.equal(ok('', HEAD.replace('describe', 'mock')), null)
  assert.equal(ok('', HEAD + "import { b } from './b.mjs'\n"), null)
  assert.equal(ok('', HEAD + "import fs from 'node:fs'\n"), null)
  assert.equal(readTest(file(GOOD, 'clamp.mjs')), null)
})
test('the source comes from the project or the request, never from a guess', async (t) => {
  const root = fs.realpathSync(temp(t))
  assert.equal(await tryTests({ request: 'clamp için test yaz', files: [file(GOOD)] }, undefined, { root }), null)
  fs.writeFileSync(root + '/clamp.mjs', SRC)
  const r = await tryTests({ request: 'clamp.mjs için test yaz', files: [file(GOOD)] }, undefined, { root })
  assert.equal(r.caught, r.total)
  fs.writeFileSync(root + '/clamp.mjs', SRC.replace('min > max', 'min >= max'))
  assert.equal(await tryTests(job(GOOD), undefined, { root }), null, 'the request shows another version')
  assert.equal(pastedSource('no code here'), null)
  assert.equal(pastedSource('```js\n' + SRC + '\n```\n```js\nexport const b = 1\n```'), false)
})
test('an edited test, a second file or another name stays with the auditor', async (t) => {
  const root = fs.realpathSync(temp(t))
  assert.equal(await tryTests(job(GOOD, { files: [file(GOOD, 'other.test.mjs')] })), null)
  assert.equal(await tryTests(job(GOOD, { files: [file(GOOD), file('x', 'README.md')] })), null)
  assert.equal(await tryTests(job(GOOD, { files: [file(GOOD, 'clamp.test.mjs', { applied: true, saved: 'old' })] })), null)
  assert.equal(await tryTests(job(GOOD, { context: [{ name: 'clamp.test.mjs', text: 'old' }] })), null)
  fs.writeFileSync(root + '/clamp.test.mjs', 'old')
  assert.equal(await tryTests(job(GOOD), undefined, { root }), null)
})
test('an export the request names and the tests ignore blocks the proof', () => {
  const two = SRC + '\nexport const twice = (n) => n * 2'
  assert.equal(faults(two, ['clamp'], 'clamp ve twice için test yaz'), null)
  const some = faults(two, ['clamp'], 'clamp için test yaz')
  assert.ok(some.length && some.every((f) => f.line <= 5))
  assert.ok(faults(two, ['clamp'], 'bu modüle test yaz').some((f) => f.line === 6))
})
test('what real Node refuses gets no proof', async () => {
  const add = (body, head = HEAD) => tryTests(job(head + GOOD.slice(HEAD.length) + '\n' + body))
  assert.equal((await add('')).ran, true)
  for (const body of [
    "test('late', () => { (async () => { await null; assert.equal(clamp(5, 0, 10), 99) })() })",
    "async function later() { await null; assert.equal(clamp(5, 0, 10), 99) }\ntest('late', () => { later() })",
    "Promise.resolve(1).then((v) => assert.equal(v, 2))",
    "test('msg', () => assert.throws(() => clamp(NaN, 0, 1), 'finite'))",
    "test('both', async (t) => { await Promise.all([t.test('a', () => {}), t.test('b', () => {})]) })",
    "let v = 0; await test('a', () => { v = 1 }); assert.equal(v, 0)",
    "test('cause', () => assert.deepEqual(new Error('a', { cause: 1 }), new Error('a')))",
    "test('mock', (t) => assert.equal(t.mock, undefined))",
    "describe('ctx', (s) => { assert.equal(s, undefined) })",
    "test('state', () => assert.equal(typeof __proofState, 'object'))",
    "test('own', () => assert.throws(() => assert.equal(1, 2), { message: 'assertion' }))",
  ])
    assert.ok(!(await add(body))?.ran, body)
  assert.equal(await tryTests(job(GOOD.replace("'./clamp.mjs'", "'./clamp.mjs' with { type: 'json' }"))), null)
  assert.equal(await tryTests(job(HEAD + "test('text', () => assert.equal(String(clamp), 'x'))")), null)
})
test('an awaited async helper is fine', async () => {
  const body = "\nasync function same(t, a, b) { await t.test('s', () => assert.equal(a, b)) }\ntest('helper', async (t) => { await same(t, clamp(1, 0, 2), 1) })"
  const r = await tryTests(job(GOOD + body))
  assert.deepEqual([r.ran, r.tests, r.missed], [true, 7, []])
  const handed = await tryTests(job(GOOD + body.replace('async (t) => { await same(t, clamp(1, 0, 2), 1) }', '(t) => same(t, clamp(1, 0, 2), 1)')))
  assert.deepEqual([handed.ran, handed.tests, handed.missed], [true, 7, []])
})
test('names in the request are taken literally', async (t) => {
  const root = fs.realpathSync(temp(t))
  const ask = (request, name = 'clamp.test.mjs', content = GOOD) => tryTests({ request: request + '\n\n' + SRC, files: [file(content, name)] }, undefined, { root })
  assert.ok((await ask('clamp için test yaz')).ran)
  assert.equal(await ask('clamp için test yaz', 'clamp.test.mjs', GOOD.replace('./clamp.mjs', './clmap.mjs')), null)
  assert.equal(await ask('src/clamp.mjs için test yaz: tests/clamp.test.mjs', 'tests/clamp.test.mjs', GOOD), null)
  assert.ok((await ask('src/clamp.mjs için test yaz: tests/clamp.test.mjs', 'tests/clamp.test.mjs', GOOD.replace('./clamp.mjs', '../src/clamp.mjs'))).ran)
  assert.equal(await ask('clamp için test yaz: tests/clamp.test.mjs'), null)
  assert.equal(await ask('clamp için test yaz: clamp.test.ts'), null)
  const two = SRC + '\nexport const shout = (s) => s.trim()'
  const missed = await tryTests({ request: 'clamp ve shout için test yaz\n\n' + two, files: [file(GOOD.replace('{ clamp }', '{ clamp, shout }'))] })
  assert.ok(missed.missed.length > 0)
  assert.equal(faults(SRC + '\nexport default function all(a) { return a }', ['clamp'], 'clamp ve all için'), null)
  fs.writeFileSync(root + '/clamp.mjs', SRC + '\nexport const twice = (n) => n * 2\n')
  const every = await tryTests({ request: 'clamp.mjs içindeki bütün fonksiyonlar için test yaz', files: [file(GOOD)] }, undefined, { root })
  assert.ok(every.missed.length > 0)
})
test('narrow ways around the rules are closed', async (t) => {
  const root = fs.realpathSync(temp(t))
  const box = "\ntest('late', async () => { const box = { test(fn) { fn() } }; await box.test(async () => { await null; throw new Error('late') }); assert.equal(clamp(5, 0, 10), 5) })"
  assert.equal(readTest(file(GOOD + box)), null)
  fs.writeFileSync(root + '/clamp.mjs', SRC)
  const ask = (request) => tryTests({ request, files: [file(GOOD)] }, undefined, { root })
  assert.ok((await ask('clamp.mjs için test yaz')).ran)
  assert.equal(await ask('clamp için test yaz. Tek dosya: tests/test.mjs.'), null)
  assert.equal(await ask('src/other.mjs için test yaz'), null)
  const split = 'function all(x) { return x > 0 ? x : 0 }\nexport default all\n' + SRC
  assert.equal(faults(split, ['clamp'], 'clamp ve all için test yaz'), null)
  assert.ok(faults(split, ['clamp'], 'clamp için test yaz').length)
  assert.equal(faults("export const f = (a) => a + 1, TAG = 'v1'", ['f', 'TAG'], 'f ve TAG'), null)
  assert.equal(faults('export const { a } = { a: 1 }', ['a'], 'a'), null)
})
test('a request that is not clearly about this one module keeps the audit', async (t) => {
  const root = fs.realpathSync(temp(t))
  const put = (name, text) => { fs.mkdirSync(root + '/' + name.split('/').slice(0, -1).join('/'), { recursive: true }); fs.writeFileSync(root + '/' + name, text) }
  put('clamp.mjs', SRC)
  put('twice.mjs', 'export const twice = (n) => n * 2\n')
  const ask = (request, name, content = GOOD) => tryTests({ request, files: [file(content, name)] }, undefined, { root })
  for (const x of ['clamp.mjs için birim testleri yaz', sure('clamp için birim testleri yaz'), "clamp.mjs'deki clamp fonksiyonuna test ekle", 'Write unit tests for clamp.mjs using the Node.js test runner'.replace(' test runner', '')])
    assert.equal((await ask(x))?.missed.length, 0, x)
  for (const x of [
    'clamp.mjs ile twice.mjs için birim testleri yaz', 'clamp ile twice için birim testleri yaz', 'Write unit tests for twice',
    'src/new/clamp için test yaz', 'src/new klasöründeki clamp.mjs için test yaz', 'ölçü.mjs için test yaz',
    'clamp.mjs için birim testleri yaz. Tek dosya: tests/test-clamp.mjs.',
  ]) assert.equal(await ask(sure(x)), null, x)
  assert.equal(await ask('Birim testleri yaz'), null)
  put('clamp.mjs', SRC + '\nexport const twice = (n) => n * 2\n')
  for (const x of ['clamp.mjs içindeki clamp dahil bütün fonksiyonlar için test yaz', 'Write unit tests for all functions in clamp.mjs', 'clamp modülü için test yaz'])
    assert.notEqual((await ask(sure(x)))?.missed.length, 0, x)
  for (const x of ['clamp dosyasındaki fonksiyonlar için birim test yaz', 'Please add unit tests for clamp.mjs', 'clamp.mjs için birim testleri yaz'])
    assert.notEqual((await ask(sure(x)))?.missed.length, 0, x)
  // Module and function share a name: the wider reading counts.
  assert.notEqual((await ask('clamp.mjs içindeki clamp fonksiyonu için birim testleri yaz'))?.missed.length, 0)
  put('clamp.mjs', SRC)
  for (const x of [
    'clamp.mjs için birim testleri yaz. Vitest kullan.', 'Write unit tests for clamp.mjs. Use jest.',
    'clamp.mjs içindeki fonksiyon ile edge fonksiyonu için birim test yaz', 'clamp.mjs için de edge fonksiyonu için de birim test yaz',
    'clamp ile edge için birim test yaz', 'edge ve clamp için test yaz', 'clamp fonksiyonu ile edge fonksiyonu için test yaz', 'clamp, normal için test yaz',
    'clamp.mjs ile node.js için birim test yaz', "clamp.mjs içindeki clamp ile 'twice' için birim test yaz", 'clamp.mjs ile ‘utils’ için test yaz', 'clamp.mjs ile `twice` için test yaz',
    'clamp.mjs ile aşağıdaki fonksiyon için birim test yaz:\n```js\nfunction twice(x) {\n  return x * 2\n}\n```',
    'clamp.mjs ile aşağıdaki fonksiyon için birim test yaz:\n\n  export function twice(x) {\n    return x * 2\n  }',
  ]) assert.equal(await ask(sure(x)), null, x)
  // The module exists in another folder: the import points at nothing.
  fs.rmSync(root + '/clamp.mjs')
  put('src/clamp.mjs', SRC)
  assert.equal(await tryTests(job(GOOD), undefined, { root }), null)
})
test('joined, capitalised and twice existing names keep the audit', async (t) => {
  const root = fs.realpathSync(temp(t))
  const put = (name, text) => { fs.mkdirSync((root + '/' + name).replace(/\/[^/]*$/, ''), { recursive: true }); fs.writeFileSync(root + '/' + name, text) }
  const body = (from) => GOOD.replace('./clamp.mjs', from)
  const ask = (request, name = 'math.test.mjs', content = body('./math.mjs')) => tryTests({ request, files: [file(content, name)] }, undefined, { root })
  put('math.mjs', SRC + '\nexport const twice = (n) => n * 2\n')
  for (const x of [sure('clamp için birim testleri yaz', 'math.mjs'), 'math.mjs içindeki clamp fonksiyonunun testlerini yaz', 'Could you write some unit tests for clamp in math.mjs'])
    assert.equal((await ask(x))?.missed.length, 0, x)
  for (const x of [
    'math.mjs ile clamp için test yaz', 'Write unit tests for math.mjs with clamp', 'clamp dosyası için birim testleri yaz', 'Write unit tests for the clamp file',
    'Twice ile clamp için birim testleri yaz', 'clamp ile Twice için birim testleri yaz', 'math.mjs için test yaz. clamp için de test yaz.',
  ]) assert.notEqual((await ask(sure(x, 'math.mjs')))?.missed.length, 0, x)
  assert.equal(await ask(sure('clamp modülü için birim test yaz', 'math.mjs')), null)
  put('lib/clamp.mjs', SRC)
  put('clamp.mjs', SRC)
  for (const x of ['clamp.mjs için test yaz', 'her clamp.mjs için test yaz']) assert.equal(await ask(x, 'clamp.test.mjs', GOOD), null, x)
  assert.equal((await ask('./clamp.mjs için test yaz', 'clamp.test.mjs', GOOD))?.missed.length, 0)
  // The file, joined to one of its functions, is still the whole file.
  fs.rmSync(root + '/lib/clamp.mjs')
  fs.rmSync(root + '/math.mjs')
  put('clamp.mjs', SRC + '\nexport const twice = (n) => n * 2\nexport const half = (n) => n / 2\n')
  const two = GOOD.replace('{ clamp }', '{ clamp, twice }') + "\ntest('twice', () => assert.equal(twice(3), 6))"
  assert.equal(await ask(sure('clamp dosyası ile twice fonksiyonu için birim test yaz'), 'clamp.test.mjs', two), null)
  assert.equal((await ask(sure('clamp ve twice fonksiyonları için birim test yaz'), 'clamp.test.mjs', two))?.ran, true)
  for (const x of ['clamp dosyası için de twice fonksiyonu için de birim test yaz', 'clamp dosyasına da twice fonksiyonuna da test yaz']) assert.equal(await ask(sure(x), 'clamp.test.mjs', two), null, x)
  put('add.mjs', 'export function add(a, b) {\n  if (typeof a !== "number") throw new TypeError("n")\n  return a + b\n}\n')
  const add = "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { add } from './add.mjs'\ntest('a', () => { assert.equal(add(2, 3), 5); assert.throws(() => add('1', 1), TypeError) })"
  for (const x of ['Add unit tests for every module', 'Add unit tests for all functions', 'Please add unit tests']) assert.equal(await ask(x, 'add.test.mjs', add), null, x)
  assert.equal((await ask('Add unit tests for add.mjs', 'add.test.mjs', add))?.missed.length, 0)
})
test('without pasted code the request must name the file with its extension', async (t) => {
  const root = fs.realpathSync(temp(t))
  fs.mkdirSync(root + '/src')
  fs.writeFileSync(root + '/src/clamp.mjs', SRC)
  const ask = (request) => tryTests({ request, files: [file(GOOD, 'src/clamp.test.mjs')] }, undefined, { root })
  for (const x of ['clamp fonksiyonu için birim testleri yaz', 'src/clamp için birim testleri yaz', 'clamp modülü için birim testleri yaz', 'Write unit tests for the clamp function', 'Write unit tests for clamp']) assert.equal(await ask(x), null, x)
  for (const x of ['src/clamp.mjs için birim testleri yaz', 'clamp.mjs içindeki clamp fonksiyonu için birim testleri yaz', 'Write unit tests for the clamp function in clamp.mjs']) assert.equal((await ask(x))?.missed.length, 0, x)
  for (const x of ['Fonksiyon src/color.py dosyasında duruyor.', 'The function is in src/Color.vue.', 'Tek dosya: test_clamp.py.']) assert.equal(await ask('clamp.mjs için birim testleri yaz. ' + x), null, x)
  // A named file is not mistaken for a folder or for another language.
  fs.writeFileSync(root + '/src/clamp.py', '')
  fs.mkdirSync(root + '/clamp')
  assert.equal((await ask('clamp.mjs için birim testleri yaz'))?.missed.length, 0)
})
test('a wish the trial cannot see fulfilled keeps the audit', async () => {
  const ask = (x, content = GOOD) => tryTests({ request: 'clamp için birim testleri yaz. ' + x + '\n\n' + SRC, files: [file(content)] })
  for (const x of ['En az 20 test olsun.', 'At least 20 tests.', 'En fazla 3 test.', 'Yeni dosya oluşturma.', 'Do not create files.', 'Cover null and undefined inputs.', 'Boş ve hatalı girdileri de kapsa.',
    'Dosya oluşturma.', 'Hiçbir dosya oluşturma.', 'Dosya ekleme.', 'Dosya oluşturma veya değiştirme.', 'Yeni dosya oluşturma lütfen.', 'Do not create or modify files.', 'Do not create or modify any files.', 'clamp.test.mjs dosyasını oluşturma.',
    'Geçersiz girdileri de kapsa.', 'Cover invalid inputs.', 'Cover null and empty inputs.', 'En fazla 3 satır olsun.', 'Keep it under 3 lines.', 'At most 3 lines.', 'Türkçe olsun.', 'Write it in Turkish.', 'Kısa ve net olsun.', 'Mevcut test düzenine uy.', 'No imports.',
  ]) assert.equal(await ask(x), null, x)
  for (const x of ['clamp için tek bir test yaz', 'clamp için sadece bir test yaz', 'clamp için yalnızca tek test yaz', 'clamp için bir birim testi yaz', 'Write a unit test for clamp', 'clamp için geçersiz girdi testleri yaz', 'clamp için boş girdi testleri yaz', 'clamp için kapsamlı testler yaz', 'Write simple unit tests for clamp', 'clamp için test yaz, dosya oluşturma'])
    assert.equal(await tryTests({ request: x + '\n\n' + SRC, files: [file(GOOD)] }), null, x)
  const more = GOOD + "\ntest('empty', () => { for (const x of [null, undefined, '']) assert.throws(() => clamp(x, 0, 1), TypeError) })"
  // Not even when such a value occurs in the tests: it may stand there for something else.
  for (const x of ['Cover null and undefined inputs.', 'Boş ve hatalı girdileri de kapsa.']) assert.equal(await ask(x, more), null, x)
  for (const x of [
    'clamp.mjs dosyasını oluşturma veya değiştirme.', 'Kaynak kodu değiştirme.', 'Mevcut dosyalara dokunma.', 'Do not change clamp.mjs.', 'Do not modify the source code.', 'Do not change existing files.',
    'Yeni bağımlılık ekleme.', 'No new dependencies.', 'Tek dosya: `clamp.test.mjs`.', 'Only file: clamp.test.mjs.', 'Yalnız node:test kullan.', 'Use node:test and node:assert/strict.',
    "Node'un yerleşik test aracını (node:test, node:assert/strict) kullan.", 'The function is exported from clamp.mjs.', 'Fonksiyon clamp.mjs dosyasından export edilmiş sayılır.',
  ]) assert.equal((await ask(x))?.missed.length, 0, x)
})
test('one file per function, a file already there, callers and other imports keep the audit', async (t) => {
  const root = temp(t)
  fs.writeFileSync(root + '/clamp.mjs', SRC)
  const go = (request, content = GOOD) => tryTests({ request, files: [file(content)] }, undefined, { root })
  for (const x of [
    'Create a test file for each function in clamp.mjs', 'clamp.mjs içindeki her fonksiyon için yeni bir test dosyası oluştur', 'Create a test suite for each function in clamp.mjs',
    'Add tests for clamp.mjs to this test file', 'Add unit tests for clamp.mjs to the given test file', 'clamp.mjs için bu test dosyasına test ekle', 'clamp.mjs için verilen test dosyasına testler ekle',
    'Write unit tests for the functions using clamp.mjs', 'Write unit tests for the module using clamp.mjs', 'Write unit tests for clamp.mjs in tests',
    'Write unit tests for clamp.mjs. Use node:test/reporters.', 'Write unit tests for clamp.mjs.\nUse node:test with Turkish descriptions.', 'clamp.mjs için birim test yaz.\nFonksiyon clamp.mjs dosyasında en az 10 farklı girdiyle doğrulansın.',
    "clamp.mjs için birim testleri yaz. Node'un test aracını (node:test, Türkçe açıklamalarla) kullan.", 'clamp.mjs için yeni bir fonksiyon ve testlerini yaz.', 'clamp.mjs için testler ve yeni bir fonksiyon yaz', 'Write a new function and tests for clamp.mjs', 'clamp.mjs içindeki her fonksiyon için birim testi dosyası oluştur.',
  ]) assert.equal(await go(x), null, x)
  assert.equal(await go('clamp.mjs için birim testleri yaz. node:assert/strict kullan.', GOOD.replace('node:assert/strict', 'node:assert')), null)
  for (const x of [
    'clamp.mjs için birim testleri yazabilir misin?', 'clamp.mjs için birim testleri oluşturur musun?', 'clamp.mjs içindeki tüm fonksiyonlara test yaz', 'Write unit tests for clamp from clamp.mjs', 'Write unit tests covering clamp.mjs',
    'Create a test file for clamp.mjs', 'clamp.mjs için bir test dosyası oluştur', 'Write unit tests for clamp.mjs using node:test and node:assert/strict', 'Write unit tests for clamp.mjs in clamp.test.mjs',
  ]) assert.equal((await go(x))?.missed.length, 0, x)
})
test('a copy held up while it loads is tried again, not counted as caught', async () => {
  const src = "export function add(a, b) {\n  if (typeof a !== 'number') throw new TypeError('n')\n  return a + b\n}"
  const weak = "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { add } from './add.mjs'\ntest('a', () => assert.equal(add(2, 3), 5))"
  const j = { request: 'add için birim testleri yaz. Tek dosya: add.test.mjs.\n\n' + src, files: [file(weak, 'add.test.mjs')] }
  const slow = (bin, args, o) => {
    const input = o.input.replace('await one(source)', () => "await one(turn || !out.length ? source : 'for (const end = Date.now() + 1300; Date.now() < end; ) {}\\n' + source)")
    assert.notEqual(input, o.input)
    return runProcess(bin, args, { ...o, input })
  }
  const plain = await tryTests(j)
  assert.ok(plain.missed.length)
  assert.deepEqual(await tryTests(j, undefined, { run: slow }), plain)
})
test('code that reads error positions is not tried', async () => {
  for (const line of ['Error.stackTraceLimit = 0', "const lines = new Error('x').stack"]) assert.equal(await tryTests({ request: 'clamp için birim testleri yaz\n\n' + SRC + '\nexport function info() {\n  ' + line + '\n  return 1\n}', files: [file(GOOD)] }), null, line)
  assert.equal(readTest(file(GOOD + "\ntest('limit', () => { Error.stackTraceLimit = 5 })")), null)
})
test('error positions and function texts give nothing away', async () => {
  const spot = GOOD + "\ntest('spot', () => { const e = new Error('p'); assert.equal(e['st' + 'ack'], 'Error: p') })"
  assert.equal((await tryTests(job(spot)))?.missed.length, 0)
  const text = GOOD + "\ntest('text', () => { const p = 'proto' + 'type'; Function[p].toString = () => 'x'; assert.equal(String(clamp), 'x') })"
  assert.equal(await tryTests(job(text)), null)
})
test('a title may be any word, a computed name may not', () => {
  for (const w of ['constructor', 'stack', 'process']) assert.ok(readTest(file(GOOD + "\ntest('" + w + "', () => assert.equal(clamp(1, 0, 2), 1))")), w)
  // A method the closed runner lacks says nothing about the tests.
  assert.equal(readTest(file(GOOD.replace("import { test, describe, it } from 'node:test'\n", ''))), null)
  for (const body of ["test('x', async () => { const g = Object.fromEntries([['test', (k) => k]]); const c = await g.test('constructor', () => {}); clamp[c] })", "test('constructor', (t) => { clamp[t.name] })", "test('x', () => { clamp['constructor'] })", "test('constructor', function () { clamp[arguments[0].name] })"])
    assert.equal(readTest(file(GOOD + '\n' + body)), null, body)
})
test('an assertion without an answer here is not a failed test', async () => {
  assert.equal(await tryTests(job(GOOD + "\ntest('none', () => assert.ifError(null))")), null)
})
test('the auditor hears of failing tests and cannot pass them', async () => {
  const { preparePrompt, readReply } = await import('../lib/protocol.mjs')
  const agent = { id: 'b', role: 'r', name: 'B' }
  const make = (checks) => ({ ...job(GOOD), mode: 'live', projectName: 'p', language: 'tr', boss: 'a', context: [], parts: [], team: [agent], rules: {}, answers: {}, attachments: [], events: [], final: { agent: 'a', answer: 'ok' }, checks })
  const call = { stage: 'quality' }
  const reply = JSON.stringify({ verdict: 'pass', answer: 'Fine.', checks: ['read'] })
  const bad = make({ proof: { ran: false, failing: ['limits'] } })
  assert.match(JSON.stringify(preparePrompt(bad, { ...call }, agent)), /localTrial/)
  assert.equal(readReply(reply, { ...call }, bad).verdict, 'uncertain')
  assert.doesNotMatch(JSON.stringify(preparePrompt(make(), { ...call }, agent)), /localTrial/)
  assert.equal(readReply(reply, { ...call }, make()).verdict, 'pass')
})
test('code pasted above the first export is kept', async () => {
  const src = "const UNITS = { s: 1, m: 60 }\nexport function secs(n, unit) {\n  if (!(unit in UNITS)) throw new RangeError('unit')\n  return n > 0 ? n * UNITS[unit] : -1\n}"
  const body = "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { secs } from './secs.mjs'\ntest('ok', () => { assert.equal(secs(2, 'm'), 120); assert.equal(secs(1, 's'), 1); assert.equal(secs(0, 'm'), -1); assert.throws(() => secs(1, 'x'), RangeError) })"
  const r = await tryTests({ request: 'secs için test yaz\n\n' + src, files: [file(body, 'secs.test.mjs')] })
  assert.deepEqual([r.ran, r.missed], [true, []])
})
test('a runaway copy and a loose comparison do not blame the tests', async () => {
  const src = "export function chunk(list, size) {\n  if (!Number.isInteger(size) || size < 1) throw new RangeError('size')\n  const out = []\n  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))\n  return out\n}"
  const body = "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { chunk } from './chunk.mjs'\ntest('splits', () => { assert.deepEqual(chunk([1, 2, 3], 2), [[1, 2], [3]]); assert.deepEqual(chunk([1, 2], 1), [[1], [2]]); assert.deepEqual(chunk([], 3), []) })\ntest('bad', () => { for (const s of [0, -1, 1.5, '2']) assert.throws(() => chunk([1], s), RangeError) })"
  const r = await tryTests({ request: 'chunk için test yaz\n\n' + src, files: [file(body, 'chunk.test.mjs')] })
  assert.deepEqual([r?.ran, r?.missed], [true, []])
  assert.equal(await tryTests(job(GOOD.replace('node:assert/strict', 'node:assert'))), null)
})
test('aliases, shadows and unseen chains of the runner are not tried', () => {
  for (const body of [
    "test('late', () => { const it = (fn) => { fn() }; it(async () => { await null; clamp(NaN, 0, 1) }) })",
    "function group(name, it) { it('inner', async () => { await null }) }",
    "const f = () => {}; test('late', async (t) => { t.test('a', f).then(() => { clamp(NaN, 0, 1) }) })",
    "assert.equal(test('a', () => {}), undefined)",
    "test('d', () => { try { clamp(NaN, 0, 1) } catch (e) { assert.doesNotMatch(e.stack, /x/) } })",
    "test('this', function () { assert.equal(typeof this.fn, 'function') })",
  ]) assert.equal(readTest(file(GOOD + '\n' + body)), null, body)
})
test('a skipped audit is counted without a project test', async () => {
  const { localChecks } = await import('../lib/efficiency.mjs')
  const seen = localChecks()
  seen.record({ run: 'r' })
  const out = seen.result(() => new Map([['r', { auto: false, status: 'none', repaired: false, skippedQuality: true }]]))
  assert.deepEqual([out.jobs, out.skippedQuality], [0, 1])
})
test('only low-risk test work with permission skips the audit', async (t) => {
  const root = fs.realpathSync(temp(t))
  const make = (o = {}) => ({
    id: 'j', mode: 'live', request: ASK, events: [], team: [], answers: {}, rules: {}, final: { agent: 'a' }, files: [file(GOOD)],
    smart: { kind: 'pair', risk: false, work: 'tests', reasons: ['simple'] }, ...o,
  })
  const wf = (probe = true) => new Workflow({ context: () => ({}), save: () => {}, root, localTest: { probe: () => probe, fresh: () => true } })
  const go = (j, probe) => wf(probe).provesTests(j, new AbortController().signal)
  const j = make()
  assert.equal(await go(j), true)
  assert.equal(j.checks.proof.caught, j.checks.proof.total)
  assert.match(j.events[0].text, /12\/12/)
  assert.equal(await go(j), true)
  assert.equal(j.events.length, 1, 'said once')
  assert.equal(await go(make({ smart: { ...j.smart, work: 'leader' } })), false)
  const weak = make({ files: [file(WEAK)] })
  assert.equal(await go(weak), false)
  assert.equal(weak.events.length, 1)
  assert.equal(await go(make(), false), false)
  // The auditor hears which tests failed, and cannot pass them.
  const wrong = make({ files: [file(GOOD.replace('clamp(5, 0, 10), 5', 'clamp(5, 0, 10), 6'))] })
  assert.equal(await go(wrong), false)
  assert.deepEqual(wrong.checks.proof.failing, ['limits'])
  wrong.fix = { wrote: true }
  wf().supersede(wrong)
  assert.equal(wrong.checks.proof, undefined)
  // Whatever changed since, the old result goes; a manual audit gets a new one.
  const stale = { auto: false, proof: { ran: false, failing: ['limits'] } }
  const manual = make({ qualityPending: { id: 'b' }, checks: structuredClone(stale) })
  assert.equal(await go(manual), false)
  assert.equal(manual.checks.proof.failing, undefined)
  assert.equal(manual.checks.proof.ran, true)
  assert.doesNotMatch(manual.events[0].text, /yapılmadı/)
  const still = make({ qualityPending: { id: 'b' }, files: wrong.files })
  await go(still)
  assert.deepEqual(still.checks.proof.failing, ['limits'])
  const gone = make({ files: [file(GOOD + "\ntest('none', () => assert.ifError(null))")], checks: structuredClone(stale) })
  assert.equal(await go(gone), false)
  assert.equal(gone.checks.proof, undefined)
  for (const o of [
    { smart: { ...j.smart, risk: true } },
    { smart: { ...j.smart, work: undefined } },
    { smart: { ...j.smart, reasons: ['review'] } },
    { rules: { reviewPlan: true } },
    { qualityPending: { id: 'b' } },
    { unrecorded: true },
    { mode: 'demo' },
    { test: { code: 1, at: 1 } },
    { test: { code: 0, stale: true, at: 1 } },
    { files: [file(GOOD, 'clamp.test.mjs', { applied: true, saved: null })] },
  ])
    assert.equal(await go(make(o)), false, JSON.stringify(o).slice(0, 80))
})
