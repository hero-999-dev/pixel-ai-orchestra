// The office floor runs on a fixed copy of one Pixel Pomo Engine export. The
// build and the tests read only this copy, so work in the Engine folder can
// neither break nor change this app. `npm run office:engine` takes a new one.
// The copy stays out of git; `engine.lock.json` records exactly what it must be.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkArtwork } from './studio.mjs'

export const here = path.dirname(fileURLToPath(import.meta.url))
export const engineDir = path.join(here, 'engine')
export const lockFile = path.join(here, 'engine.lock.json')
export const scene = path.join(engineDir, 'scene.js')
const names = ['actors.dart', 'art.js', 'engine.json', 'pomo.js', 'scene.js']
const hint = (lock) =>
  ' Run "npm run office:engine -- --id=' + lock.id + '" to restore the recorded copy.'
const sha = (raw) => createHash('sha256').update(raw).digest('hex')

export function fingerprint(folder) {
  const found = fs.readdirSync(folder).sort()
  if (found.length !== names.length || names.some((name, i) => found[i] !== name))
    throw Error('The engine folder must hold exactly: ' + names.join(', '))
  const files = {}
  for (const name of names) {
    const file = path.join(folder, name)
    if (!fs.lstatSync(file).isFile()) throw Error('Not a plain engine file: ' + name)
    files[name] = sha(fs.readFileSync(file))
  }
  return files
}

// Checks an export on its own terms, before anything here is replaced.
export function readExport(folder, base = here) {
  const files = fingerprint(folder)
  const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'engine.json'), 'utf8'))
  const content = names.filter((name) => name !== 'engine.json')
  if (manifest.engine !== 'Pixel Pomo Office' || manifest.version !== 2 || manifest.export !== 1)
    throw Error('This app needs a Pixel Pomo Office v2 export.')
  if (
    !manifest.files ||
    Object.keys(manifest.files).length !== content.length ||
    content.some((name) => manifest.files[name] !== files[name]) ||
    Object.entries(manifest.outputs || {}).some(([name, hash]) => files[name] !== hash)
  )
    throw Error('The engine export was changed after it was made.')
  const list = (hashes) => Object.keys(hashes).sort().map((name) => name + ':' + hashes[name] + '\n').join('')
  const listing = list(manifest.files) + 'sources:' + sha(list(manifest.sources || {})) + '\n'
  if (
    !/^\d+\.\d+\.\d+$/.test(manifest.release) ||
    manifest.id !== manifest.release + '-' + sha(listing).slice(0, 12)
  )
    throw Error('The engine export does not match its own id.')
  checkArtwork(manifest, folder, base)
  return { manifest, files }
}

// The gate for every build: our copy, byte for byte the one recorded in git.
export function verifiedEngine(folder = engineDir, lockPath = lockFile, base = here) {
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
  if (!fs.existsSync(folder)) throw Error('The engine copy is missing.' + hint(lock))
  const files = fingerprint(folder)
  for (const name of names)
    if (files[name] !== lock.files?.[name])
      throw Error('The engine copy differs from engine.lock.json: ' + name + '.' + hint(lock))
  const { manifest } = readExport(folder, base)
  if (manifest.id !== lock.id) throw Error('The engine copy is not the recorded release.' + hint(lock))
  return manifest
}

export function findExport(root, id) {
  const all = path.join(root, 'Engine/dist/office')
  const pointer = path.join(all, 'latest.json')
  if (!id && !fs.existsSync(pointer))
    throw Error('No engine export found. Run EXPORT OFFICE in the Engine first: ' + all)
  const name = id || JSON.parse(fs.readFileSync(pointer, 'utf8')).id
  if (!/^\d+\.\d+\.\d+-[0-9a-f]{12}$/.test(name)) throw Error('Unusable engine export id: ' + name)
  const folder = path.join(all, name)
  if (!fs.existsSync(folder)) throw Error('There is no engine export called ' + name)
  return folder
}

// Swaps in a checked copy. The old one comes back if any step fails.
export function takeEngine(source, { folder = engineDir, lockPath = lockFile, base = here, dry = false } = {}) {
  const { manifest, files } = readExport(source, base)
  const before = fs.existsSync(lockPath) ? JSON.parse(fs.readFileSync(lockPath, 'utf8')) : { files: {} }
  const changed = names.filter((name) => before.files[name] !== files[name])
  const result = { id: manifest.id, previous: before.id || null, changed }
  if (dry) return result
  const next = folder + '.next'
  const old = folder + '.old'
  for (const dir of [next, old]) fs.rmSync(dir, { recursive: true, force: true })
  try {
    fs.mkdirSync(next, { recursive: true })
    for (const name of names) fs.copyFileSync(path.join(source, name), path.join(next, name))
    const copied = readExport(next, base).files
    if (names.some((name) => copied[name] !== files[name])) throw Error('The engine changed while copying.')
    if (fs.existsSync(folder)) fs.renameSync(folder, old)
    try {
      fs.renameSync(next, folder)
      const text = JSON.stringify({ id: manifest.id, files }, null, 2) + '\n'
      fs.writeFileSync(lockPath + '.next', text)
      fs.renameSync(lockPath + '.next', lockPath)
    } catch (error) {
      fs.rmSync(folder, { recursive: true, force: true })
      if (fs.existsSync(old)) fs.renameSync(old, folder)
      throw error
    }
  } finally {
    fs.rmSync(next, { recursive: true, force: true })
    fs.rmSync(lockPath + '.next', { force: true })
  }
  try {
    fs.rmSync(old, { recursive: true, force: true })
  } catch {
    // The new copy is in place. The next run clears a leftover that is still in use.
  }
  return result
}
