import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { holdsPrivate, projectChanges, redact, snapshotProject, undoChanges } from '../lib/workspace.mjs'
import { temp } from './helpers.mjs'

// Every value here is made up. Token shapes are assembled so that no real-looking
// key sits in the source.
const filler = 'Ornek'.repeat(6)
const tokens = {
  sk: 'sk-' + filler,
  github: 'ghp_' + filler,
  bearer: 'Bearer ' + filler,
  block: ['-----BEGIN', 'PRIVATE KEY-----\nuydurma\n-----END', 'PRIVATE KEY-----'].join(' ORNEK '),
}
const allowed = [
  'this.secret = this.secret',
  'this.secret = options.secret;',
  'secret: this.vault.secret,',
  'this.secret = options.secret || (() => null)',
  'this.secret = options.secret || () => null',
  'this.secret = options.secret ?? (() => null);',
  'this.secret = this.secret ?? () => null,',
  'this.hasSecret = options.hasSecret || this.secret',
  'secret = () => null,',
  'secret = () => undefined;',
  '"apiKey": () => null,',
  "headers.authorization = 'Bearer ' + key",
  'headers.authorization = "Bearer " + key;',
]
const denied = [
  "password = 'uydurma'",
  'password: "uydurma",',
  'secret = `uydurma`',
  'secret = uydurma',
  'secret = this',
  'secret = other.secret',
  'secret = this.secret2',
  "secret = this.secret || 'uydurma'",
  'secret = this.secret || uydurma',
  'secret = this.secret // uydurma',
  'secret = this.secret /* uydurma */',
  'secret = this.secret, password = 5',
  'secret = () => null // uydurma',
  "secret = () => 'uydurma'",
  'secret = () => 12345',
  "authorization = 'Bearer ' + key + 'x'",
  "authorization = 'Bearer ' + this.key",
  "authorization = 'Bearer ' + key2",
  "authorization = 'Bearer '+key",
  'authorization = \'Bearer " + key',
  "authorization = 'Basic ' + key",
]
const wrap = (line) => 'const a = 1\n  ' + line + '\nconst b = 2\n'

test('allowed code lines are not private in any code extension, and redact still masks them', () => {
  for (const line of allowed)
    for (const eol of ['\n', '\r\n']) {
      const text = wrap(line).replaceAll('\n', eol)
      assert.notEqual(redact(text), text, line)
      for (const ext of ['js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx'])
        assert.equal(holdsPrivate('lib/a.' + ext, text), false, ext + ' ' + line)
    }
})

test('the same lines stay private outside code files', () => {
  for (const line of allowed)
    for (const name of ['.env', 'a.json', 'a.md', 'a.txt', 'a.py', 'a.mjs.md', 'mjs'])
      assert.equal(holdsPrivate(name, wrap(line)), true, name + ' ' + line)
})

test('any other value keeps a code file private, also beside an allowed line', () => {
  for (const line of denied) {
    assert.equal(holdsPrivate('a.mjs', wrap(line)), true, line)
    assert.equal(holdsPrivate('a.mjs', wrap('secret = () => null,\n  ' + line)), true, line)
  }
  assert.equal(holdsPrivate('a.mjs', 'const a = 1\n'), false)
  assert.equal(holdsPrivate('.env', 'A=1\n'), false)
})

test('a value that goes on below its line is judged as a whole', () => {
  for (const next of ["|| 'uydurma'", "// not\n  ?? 'uydurma'", "/* not */ + 'uydurma'"])
    assert.equal(holdsPrivate('a.mjs', 'secret = this.secret\n  ' + next + '\n'), true, next)
  assert.equal(holdsPrivate('a.mjs', "password = this.password\n!= 'uydurma'\n"), true)
  assert.equal(holdsPrivate('a.mjs', 'secret =\n  () => null\n'), true)
  assert.equal(holdsPrivate('a.mjs', "secret =\n  'uydurma'\n"), true)
  assert.equal(holdsPrivate('a.mjs', 'secret = this.secret\n// a plain note\nrun()\n'), false)
})

test('token shapes are private with or without an allowed line', () => {
  for (const [kind, token] of Object.entries(tokens))
    for (const text of [token, 'secret = () => null,\n// ' + token, '/* ' + token + ' */\nsecret = this.secret;\n'])
      assert.equal(holdsPrivate('a.mjs', text), true, kind)
  assert.equal(holdsPrivate('a.mjs', 'secret = this.' + tokens.github + '\n'), true)
  assert.equal(holdsPrivate('a.mjs', "authorization = 'Bearer ' + " + tokens.github + '\n'), true)
})

test('a key block without an algorithm word is masked and private', () => {
  const block = ['-----BEGIN', 'PRIVATE KEY-----\nuydurma\n-----END', 'PRIVATE KEY-----'].join(' ')
  assert.ok(!redact('x\n' + block + '\ny').includes('uydurma'))
  assert.equal(holdsPrivate('a.mjs', 'const k = `' + block + '`\n'), true)
})

test('the three app files that lost their undo record are no longer private', () => {
  for (const name of ['workflow', 'controller', 'runner']) {
    const text = fs.readFileSync(new URL('../lib/' + name + '.mjs', import.meta.url), 'utf8')
    assert.equal(holdsPrivate('lib/' + name + '.mjs', text), false, name)
  }
})

test('the record keeps the exact content and undo restores every byte', (t) => {
  const dir = temp(t),
    file = (name) => path.join(dir, name)
  const old = Buffer.from('\uFEFF' + allowed.join('\r\n') + '\r\n// ğüşiöç\n\n', 'utf8')
  const next = Buffer.from(old.toString('utf8') + 'secret = () => undefined,\n', 'utf8')
  fs.writeFileSync(file('edit.mjs'), old)
  fs.writeFileSync(file('gone.ts'), old)
  const before = snapshotProject(dir)
  assert.equal(before.files.get('edit.mjs').text, old.toString('utf8'))
  fs.writeFileSync(file('edit.mjs'), next)
  fs.rmSync(file('gone.ts'))
  fs.writeFileSync(file('new.js'), next)
  const { files, skipped } = projectChanges(dir, before, 'agent')
  assert.deepEqual(skipped, [])
  const by = Object.fromEntries(files.map((f) => [f.name, f]))
  assert.deepEqual(Object.keys(by), ['edit.mjs', 'gone.ts', 'new.js'])
  assert.equal(by['edit.mjs'].saved, old.toString('utf8'))
  assert.equal(by['edit.mjs'].content, next.toString('utf8'))
  undoChanges(dir, files)
  assert.ok(fs.readFileSync(file('edit.mjs')).equals(old))
  assert.ok(fs.readFileSync(file('gone.ts')).equals(old))
  assert.ok(!fs.existsSync(file('new.js')))
})

test('a private old or new version is skipped and listed by name', (t) => {
  const dir = temp(t),
    clean = 'secret = () => null,\n',
    dirty = clean + "password = 'uydurma'\n"
  const put = (name, text) => fs.writeFileSync(path.join(dir, name), text)
  put('was.mjs', dirty)
  put('becomes.mjs', clean)
  put('notes.md', clean)
  const before = snapshotProject(dir)
  assert.equal(before.files.get('was.mjs').text, null)
  put('was.mjs', clean)
  put('becomes.mjs', dirty)
  put('notes.md', clean + 'more\n')
  put('token.mjs', clean + '// ' + tokens.sk + '\n')
  const { files, skipped } = projectChanges(dir, before, 'agent')
  assert.deepEqual(files, [])
  assert.deepEqual(skipped, ['becomes.mjs', 'notes.md', 'token.mjs', 'was.mjs'])
})
