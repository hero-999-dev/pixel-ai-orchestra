import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs'
import path from 'node:path'
import { temp, office, finish, testImage } from './helpers.mjs'
import {
  normalizeName,
  inventory,
  capture,
  proposal,
  commitChanges,
  undoChanges,
  changeJournal,
  reconcileChanges,
  decodePhoto,
  imageSize,
  redact,
  under,
  renderReport,
  testSpec,
} from '../lib/workspace.mjs'
import { projectTest } from '../lib/services.mjs'
const write = (folder, name, str) => {
  fs.writeFileSync(path.join(folder, name), str)
}
const read = (folder, name) => fs.readFileSync(path.join(folder, name), 'utf8')
function fileSet(t) {
  const dir = temp(t)
  write(dir, 'note.txt', '\uFEFFHello\r\nWorld\r\n')
  const sources = capture(dir, ['note.txt'])
  const changes = [
    proposal(dir, { path: 'note.txt', content: 'Goodbye\nWorld\n' }, sources, 'astra'),
    proposal(dir, { path: 'ui/card.html', content: '<h1>Hi</h1>' }, sources, 'sol'),
  ]
  return { dir, changes, sources }
}
test('source inventory, explicit attachment, exact diff, BOM and CRLF, apply and undo', (t) => {
  const { dir, sources, changes } = fileSet(t)
  assert.equal(inventory(dir).length, 1)
  assert.match(changes[0].diff, /Goodbye/)
  assert.equal(read(dir, 'note.txt'), sources[0].text)
  commitChanges(dir, changes)
  assert.equal(read(dir, 'note.txt'), '\uFEFFGoodbye\r\nWorld\r\n')
  assert.equal(read(dir, 'ui/card.html'), changes[1].content)
  assert.equal(inventory(dir).length, 2)
  assert.throws(() => commitChanges(dir, changes))
  undoChanges(dir, changes)
  assert.equal(read(dir, 'note.txt'), sources[0].text)
  assert.ok(!fs.existsSync(path.join(dir, 'ui/card.html')))
  assert.ok(!changes[0].applied)
})
test('content drift is detected before any member of a group is written', (t) => {
  const { dir, changes } = fileSet(t)
  write(dir, 'note.txt', 'User changed this')
  assert.throws(() => commitChanges(dir, changes.reverse()))
  assert.equal(read(dir, 'note.txt'), 'User changed this')
  assert.ok(!fs.existsSync(path.join(dir, 'ui/card.html')))
})
test('undo does not overwrite manual edits or remove unrelated files', (t) => {
  const { dir, changes } = fileSet(t)
  commitChanges(dir, changes)
  write(dir, 'note.txt', 'A later change')
  assert.throws(() => undoChanges(dir, changes.reverse()))
  assert.equal(read(dir, 'note.txt'), 'A later change')
  assert.equal(read(dir, 'ui/card.html'), '<h1>Hi</h1>')
})
test('nested creation failure restores prior contents', (t) => {
  const { dir, changes } = fileSet(t)
  write(dir, 'ui', 'already a file')
  assert.throws(() => commitChanges(dir, changes))
  assert.equal(read(dir, 'note.txt'), '\uFEFFHello\r\nWorld\r\n')
  assert.equal(read(dir, 'ui'), 'already a file')
})
test('a duplicate filename and a hidden or unselected source cannot be silently replaced', (t) => {
  const { dir, changes } = fileSet(t)
  assert.throws(() => commitChanges(dir, [changes[0], changes[0]]))
  const item = proposal(dir, { path: 'note.txt', content: 'replace' }, [], 'test')
  assert.ok(item.restricted)
  assert.throws(() => commitChanges(dir, [item]))
  write(dir, 'secret.key', 'token')
  assert.throws(() => capture(dir, ['secret.key']))
  for (const name of [
    '../test.txt',
    'C:\\temp\\file.txt',
    '.env',
    'key.pem',
    'x/CON.js',
    'doc/secret.txt',
    '/etc/passwd',
    'build/test.js',
    'auth.json',
    'settings.json',
    'file.txt:stream',
    'thing /note.txt',
    'file.exe',
    'script.cmd',
    'node_modules/a.js',
    'x/./test.js',
    'x/../y.js',
  ]) {
    assert.throws(() => normalizeName(name), name)
  }
  assert.equal(
    inventory(dir).some((f) => f.name === 'secret.key'),
    false,
  )
})
test('linked files and junctions are excluded', (t) => {
  const dir = temp(t),
    dest = temp(t)
  write(dest, 'target.txt', 'sensitive')
  fs.symlinkSync(dest, path.join(dir, 'link'), process.platform === 'win32' ? 'junction' : 'dir')
  assert.throws(() => under(dir, 'link/target.txt'))
  fs.linkSync(path.join(dest, 'target.txt'), path.join(dir, 'hard.txt'))
  assert.throws(() => under(dir, 'hard.txt'))
  assert.deepEqual(inventory(dir), [])
})
test('explicit context masks credentials and refuses masked edits', (t) => {
  const root = temp(t)
  const value = 'private-example-not-an-actual-secret'
  write(root, 'readme.md', 'api_key = ' + value + '\nOrdinary text')
  const context = capture(root, ['readme.md'])
  assert.ok(context[0].masked)
  assert.equal(context[0].text.includes(value), false)
  assert.throws(() => proposal(root, { path: 'readme.md', content: 'edit' }, context, 'agent'))
  assert.ok(!redact('Bearer 123456789xyz000').includes('123456789'))
})
test('the 30 KB limit counts bytes and refuses malformed UTF-8', (t) => {
  const root = temp(t)
  write(root, 'large.txt', 'ç'.repeat(15000))
  assert.equal(capture(root, ['large.txt', 'large.txt']).length, 1)
  write(root, 'extra.txt', 'a')
  assert.throws(() => capture(root, ['large.txt', 'extra.txt']))
  write(root, 'bytes.txt', Buffer.from([195, 0, 124]))
  assert.throws(() => capture(root, ['bytes.txt']))
})
test('invalid images and off-scale dimensions are rejected before use', () => {
  const { bytes } = decodePhoto(testImage)
  assert.deepEqual(imageSize(bytes, 'png'), [1, 1])
  assert.throws(() => decodePhoto({ data: 'data:image/jpeg;base64,' + bytes.toString('base64') }))
  const big = Buffer.from(bytes)
  big.writeUInt32BE(50000, 16)
  assert.throws(() => decodePhoto({ data: 'data:image/png;base64,' + big.toString('base64') }))
  assert.throws(() => decodePhoto({ data: 'data:image/svg+xml;base64,QQ==' }))
  assert.deepEqual(imageSize(Buffer.from('ffd8ffc0000b080009001102010000ffd9', 'hex'), 'jpeg'), [17, 9])
})
test('discovery ignores malformed packages, non-folders and missing projects', (t) => {
  const dir = temp(t)
  write(dir, 'tests', 'file')
  write(dir, 'package.json', '{bad}')
  assert.equal(testSpec(dir), null)
  assert.equal(testSpec(path.join(dir, 'none')), null)
  write(dir, 'package.json', JSON.stringify({ scripts: { test: 'node --test' } }))
  assert.equal(testSpec(dir).command, 'npm test')
})
test('interrupted change journal recognizes applied bytes and never rewrites a changed document', (t) => {
  const { dir, changes } = fileSet(t)
  const job = { id: 'a', projectId: 'p', files: changes }
  const record = changeJournal(dir, job, changes)
  const before = structuredClone(job)
  commitChanges(dir, changes)
  write(dir, 'ui/card.html', 'later content')
  const seen = reconcileChanges(dir, before, record)
  assert.deepEqual(seen, { matched: ['note.txt'], conflicts: ['ui/card.html'] })
  assert.equal(read(dir, 'ui/card.html'), 'later content')
  assert.ok(before.files[0].applied)
  assert.ok(!before.files[1].applied)
  const record2 = changeJournal(dir, before, [before.files[0]], true)
  const saved = structuredClone(before)
  undoChanges(dir, [before.files[0]])
  assert.deepEqual(reconcileChanges(dir, saved, record2), { matched: ['note.txt'], conflicts: [] })
  assert.ok(!saved.files[0].applied)
})
test('a desktop interruption between disk write and SQLite checkpoint preserves undo', async (t) => {
  const folder = temp(t),
    dir = temp(t)
  const o = office(t, { folder })
  o.add(dir)
  o.updateProject({ mode: 'live' })
  const j = await finish(o, o.newRun({ request: 'Produce a file' }))
  const changes = [j.files[0]]
  o.repo.set('pendingWrite', changeJournal(dir, j, changes))
  commitChanges(dir, changes)
  await o.close()
  const fresh = office(t, { folder })
  assert.ok(fresh.getJob(j.id).files[0].applied)
  assert.equal(fresh.repo.get('pendingWrite', true), null)
  fresh.modify({ id: j.id, ids: [changes[0].id] }, true)
  assert.ok(!fs.existsSync(path.join(dir, changes[0].name)))
})
test('rehearsal file writes are impossible, even through the controller', async (t) => {
  const dir = temp(t),
    o = office(t)
  o.add(dir)
  const j = await finish(o, o.newRun({ request: 'Demo' }))
  assert.throws(() => o.modify({ id: j.id, ids: [j.files[0].id] }))
  assert.deepEqual(fs.readdirSync(dir), [])
})
test('the user must explicitly run the exact test entry point, results are invalidated on change', async (t) => {
  const dir = temp(t),
    o = office(t)
  write(dir, 'package.json', JSON.stringify({ scripts: { test: 'node check.cjs' } }))
  write(dir, 'check.cjs', 'console.log("one check ran")')
  o.add(dir)
  o.updateProject({ mode: 'live' })
  const j = await finish(o, o.newRun({ request: 'check' }))
  const spec = o.state().testSpec
  assert.ok(!j.test)
  await assert.rejects(o.test({ id: j.id, command: 'echo anything' }))
  await assert.rejects(o.test({ id: j.id, command: spec.command, signature: 'wrong' }))
  await o.test({ id: j.id, ...spec })
  const result = o.getJob(j.id).test
  assert.equal(result.code, 0, result.output)
  assert.ok(!result.stale)
  o.modify({ id: j.id, ids: [j.files[0].id] })
  assert.equal(o.getJob(j.id).test.stale, true)
  await o.test({ id: j.id, ...spec })
  assert.equal(o.getJob(j.id).test.stale, false)
  write(dir, j.files[0].name, 'changed by hand')
  assert.equal(o.getJob(j.id).test.stale, true)
})
test('real Python unit test runner distinguishes empty, passing and failed discovery', async (t) => {
  const dir = temp(t)
  fs.mkdirSync(path.join(dir, 'tests'))
  const run = async (text) => {
    write(dir, 'tests/test_sample.py', text)
    const spec = testSpec(dir)
    assert.equal(spec.kind, 'python')
    return projectTest(dir, spec, new AbortController().signal)
  }
  const empty = await run('# empty')
  assert.match(empty.output, /Ran 0 tests/)
  const code =
    'import unittest\nclass Sample(unittest.TestCase):\n def test_value(self):\n  self.assertEqual(4,'
  assert.equal((await run(code + '4)')).code, 0)
  assert.notEqual((await run(code + '50)')).code, 0)
})
test('flat Python proposals can be tested without discovering unrelated packages', async (t) => {
  const dir = temp(t)
  write(dir,'test_cmd-flag.py','raise Exception()')
  assert.equal(testSpec(dir),null)
  write(dir,'test_cursor_plan.py','import unittest\nclass Test(unittest.TestCase):\n def test_valid(self): self.assertTrue(True)')
  fs.mkdirSync(path.join(dir,'nested'))
  write(dir,'nested/__init__.py','raise Exception()')
  const spec = testSpec(dir)
  assert.equal(spec.command,'python -m unittest test_cursor_plan.py')
  const res = await projectTest(dir,spec,new AbortController().signal)
  assert.equal(res.code,0,res.output)
  assert.match(res.output,/Ran 1 test/)
  write(dir,'test_next.py','# second')
  assert.notEqual(testSpec(dir).signature,spec.signature)
  await assert.rejects(projectTest(dir,{...spec,files:['-h']},new AbortController().signal))
})
test('empty test results are not recorded as successful validation', async (t) => {
  const dir = temp(t),
    c = office(t, {
      test: async () => ({ code: 0, output: 'Ran 0 tests', command: 'npm test', at: Date.now() }),
    })
  write(dir, 'package.json', JSON.stringify({ scripts: { test: 'not executed' } }))
  c.add(dir)
  c.updateProject({ mode: 'live' })
  const j = await finish(c, c.newRun({ request: 'Tests' }))
  await c.test({ id: j.id, ...testSpec(dir) })
  assert.equal(c.getJob(j.id).test.empty, true)
  assert.doesNotMatch(c.getJob(j.id).events.at(-1).text, /Geçti|Passed/)
})
test('HTML report escapes file names, test output and user text', async (t) => {
  const c = office(t)
  const j = await finish(c, c.newRun({ request: '<script>test</script>' }))
  j.test = { code: 1, command: 'npm test', output: '<iframe></iframe>' }
  const report = renderReport(j)
  assert.ok(report.includes('&lt;script&gt;'))
  assert.doesNotMatch(report, /<script>|<iframe>/i)
})
