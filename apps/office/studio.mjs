// Keep studio drawing code separate from all garden, art and development
// libraries. Changes to these sources need explicit review, independent of
// the Engine manifest. The only other artwork is our small grid logo.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const expected = {
  'art.js': '2c0e32d39bb42378bb48f1e4bae243172eccc600bcf61de9c02d7bf39f1e4802',
  'scene.js': '0347a7f48f928be9985b81399db64d56ff2579c64e767bed11b2e27543d5c290',
  'actors.dart': '9321355aea04c99134fa7dd4041109aff499c25dad73f8923638b44492bc00c8',
}
const camera = ['App/flutter/lib/engine/garden_engine.dart', 'App/flutter/lib/engine/garden_view.dart']
const src = [
  ...camera,
  ...['actors.dart', 'art.js', 'scene.js', 'lab.js', 'index.html', 'build_office.py'].map(
    (n) => 'Engine/office/' + n,
  ),
]
const out = ['pomo.js', 'scene.js', 'art.js', 'index.html', 'lab.js', 'docs.html']
const keysMatch = (obj, keys) =>
  obj && Object.keys(obj).length === keys.length && keys.every((k) => Object.hasOwn(obj, k))
const pin = (file, expected) => {
  const raw = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
  if (fs.lstatSync(file).isSymbolicLink() || createHash('sha256').update(raw).digest('hex') !== expected)
    throw Error('Review this studio drawing source before packaging: ' + path.basename(file))
}
export function checkArtwork(manifest, engine, here) {
  const group = manifest.artwork
  if (
    !keysMatch(manifest.sources, src) ||
    !keysMatch(manifest.outputs, out) ||
    group?.origin !== 'studio-canvas' ||
    group.externalImages !== 0 ||
    !keysMatch(group.reviewed, Object.keys(expected))
  )
    throw Error('Missing or unrecognized studio artwork manifest')
  for (const [name, sha] of Object.entries(expected)) {
    if (group.reviewed[name] !== sha) throw Error('Studio review mismatch: ' + name)
    pin(path.resolve(engine, '../../../office', name), sha)
    if (name.endsWith('.js')) pin(path.join(engine, name), sha)
  }
  pin(
    path.join(here, 'renderer/brand.svg'),
    'da87ec19be9e6092057d7d0c07376f58c8e4ceaf15f860422a7a38186d799cf2',
  )
  pin(
    path.resolve(here, '../../tools/build/office-icon.mjs'),
    '663817425a7d344f56f64c3c627ac8347ed807bab05834335636ad68524cd24c',
  )
}

export function checkRenderer(inputs, here, engine) {
  const studio = new Set(['art.js', 'scene.js'].map((n) => fs.realpathSync.native(path.join(engine, n))))
  const project = fs.realpathSync.native(path.resolve(here, '../..')) + path.sep
  const loaded = new Set()
  for (const name of Object.keys(inputs)) {
    const source = fs.realpathSync.native(path.resolve(name))
    if (studio.has(source)) {
      loaded.add(source)
      continue
    }
    if (
      !source.startsWith(project) ||
      !/\.(?:mjs|cjs|js|jsx|css)$/.test(source) ||
      /[/\\](?:artkit|devkit|pixelpomodata(?:-test)?)[/\\]/i.test(source)
    )
      throw Error('Unexpected artwork input: ' + name)
  }
  if (loaded.size !== 2) throw Error('The renderer must use the reviewed scene and original artwork')
}

// The distribution must never pick up older files left in an incremental
// build directory. This also keeps removed quota readers out of new builds.
export const runtimeFiles = [
  'analysis-reader.mjs',
  'app.css',
  'app.js',
  'brand.svg',
  'clawus_runtime.py',
  'collectors.py',
  'connections.json',
  'core.mjs',
  'cursor_plan.py',
  'engine.json',
  'index.html',
  'main.cjs',
  'NOTICES.txt',
  'office_bridge.py',
  'office.ico',
  'office.png',
  'PDF-LICENSE.txt',
  'pdf.min.mjs',
  'pdf.worker.min.mjs',
  'pomo.js',
  'preload.cjs',
  'speech.py',
]
