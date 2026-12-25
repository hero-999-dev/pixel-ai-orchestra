import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { engineDir, findExport, fingerprint, lockFile, readExport, takeEngine, verifiedEngine } from '../engine.mjs'
import { temp } from './helpers.mjs'

const sha = (raw) => createHash('sha256').update(raw).digest('hex')
const setup = (t) => {
  const dir = temp(t)
  const source = path.join(dir, 'export')
  fs.cpSync(engineDir, source, { recursive: true })
  return { dir, source, options: { folder: path.join(dir, 'engine'), lockPath: path.join(dir, 'lock.json') } }
}
// A second export with other movement code, signed the way the Engine signs one.
const another = (source) => {
  const file = path.join(source, 'engine.json')
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.appendFileSync(path.join(source, 'pomo.js'), '\n// next release\n')
  const hash = sha(fs.readFileSync(path.join(source, 'pomo.js')))
  manifest.files['pomo.js'] = manifest.outputs['pomo.js'] = hash
  const list = (o) => Object.keys(o).sort().map((n) => n + ':' + o[n] + '\n').join('')
  const listing = list(manifest.files) + 'sources:' + sha(list(manifest.sources)) + '\n'
  manifest.id = manifest.release + '-' + sha(listing).slice(0, 12)
  fs.writeFileSync(file, JSON.stringify(manifest))
  return manifest.id
}

test('the build and the tests never read the live Engine folder', () => {
  assert.equal(verifiedEngine().id, JSON.parse(fs.readFileSync(lockFile, 'utf8')).id)
  const here = path.dirname(engineDir)
  const files = ['build.mjs', ...fs.readdirSync(path.join(here, 'tests')).map((n) => 'tests/' + n)]
  for (const name of files.filter((n) => /\.(?:mjs|jsx)$/.test(n) && !n.includes('engine-copy')))
    assert.doesNotMatch(fs.readFileSync(path.join(here, name), 'utf8'), /PIXEL_POMO_ROOT|Engine\/app/, name)
})

test('a changed, missing or extra engine file stops the build', (t) => {
  const { source, options } = setup(t)
  takeEngine(source, options)
  const check = () => verifiedEngine(options.folder, options.lockPath)
  check()
  // The manifest beside the files is rewritten too: only the recorded fingerprints notice.
  another(options.folder)
  readExport(options.folder)
  assert.throws(check, /differs from engine\.lock\.json/)
  takeEngine(source, options)
  fs.writeFileSync(path.join(options.folder, 'extra.js'), '')
  assert.throws(check, /exactly/)
  fs.rmSync(options.folder, { recursive: true })
  assert.throws(check, new RegExp('missing.*office:engine -- --id=' + verifiedEngine().id))
})

test('taking a new copy reports the change, and an older export can be taken back', (t) => {
  const { dir, source, options } = setup(t)
  const first = takeEngine(source, options)
  assert.equal(first.previous, null)
  const newer = path.join(dir, 'newer')
  fs.cpSync(source, newer, { recursive: true })
  const id = another(newer)
  const before = fingerprint(options.folder)
  assert.deepEqual(takeEngine(newer, { ...options, dry: true }).changed, ['engine.json', 'pomo.js'])
  assert.deepEqual(fingerprint(options.folder), before, 'a rehearsal changes nothing')
  assert.deepEqual(takeEngine(newer, options), { id, previous: first.id, changed: ['engine.json', 'pomo.js'] })
  assert.equal(verifiedEngine(options.folder, options.lockPath).id, id)
  takeEngine(source, options)
  assert.deepEqual(fingerprint(options.folder), before)
  assert.deepEqual(fs.readdirSync(dir).sort(), ['engine', 'export', 'lock.json', 'newer'])
})

test('a damaged or unreviewed export is refused and the working copy stays', (t) => {
  const { dir, source, options } = setup(t)
  takeEngine(source, options)
  const before = fingerprint(options.folder)
  const attempt = (change, message) => {
    const bad = path.join(dir, 'bad')
    fs.rmSync(bad, { recursive: true, force: true })
    fs.cpSync(source, bad, { recursive: true })
    change(bad)
    assert.throws(() => takeEngine(bad, options), message)
    assert.deepEqual(fingerprint(options.folder), before)
    verifiedEngine(options.folder, options.lockPath)
  }
  attempt((d) => fs.appendFileSync(path.join(d, 'pomo.js'), '//'), /changed after it was made/)
  attempt((d) => fs.rmSync(path.join(d, 'art.js')), /exactly/)
  attempt((d) => {
    fs.appendFileSync(path.join(d, 'scene.js'), '\n// new drawing\n')
    const file = path.join(d, 'engine.json')
    const m = JSON.parse(fs.readFileSync(file, 'utf8'))
    m.files['scene.js'] = m.outputs['scene.js'] = sha(fs.readFileSync(path.join(d, 'scene.js')))
    fs.writeFileSync(file, JSON.stringify(m))
    another(d)
  }, /Review this studio drawing source/)
})

test('a failed swap puts the previous copy back', (t) => {
  const { dir, source, options } = setup(t)
  takeEngine(source, options)
  const newer = path.join(dir, 'newer')
  fs.cpSync(source, newer, { recursive: true })
  another(newer)
  const before = fingerprint(options.folder)
  fs.mkdirSync(options.lockPath + '.next')
  assert.throws(() => takeEngine(newer, options))
  assert.deepEqual(fingerprint(options.folder), before)
})

test('an export is found by its pointer or its id, never by a path', (t) => {
  const { dir } = setup(t)
  const all = path.join(dir, 'Engine/dist/office')
  assert.throws(() => findExport(dir), /EXPORT OFFICE/)
  const id = '1.2.3-0123456789ab'
  fs.mkdirSync(path.join(all, id), { recursive: true })
  fs.writeFileSync(path.join(all, 'latest.json'), JSON.stringify({ id }))
  assert.equal(findExport(dir), path.join(all, id))
  assert.equal(findExport(dir, id), path.join(all, id))
  assert.throws(() => findExport(dir, '../../secret'), /Unusable/)
  assert.throws(() => findExport(dir, '9.9.9-0123456789ab'), /no engine export/)
})
