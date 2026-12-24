import { makeOfficeIcon } from '../../tools/build/office-icon.mjs'
import { checkArtwork, checkRenderer } from './studio.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
const here = path.dirname(fileURLToPath(import.meta.url))
const workspace = path.resolve(here, '../../../..')
const engine = path.resolve(
  process.env.PIXEL_POMO_ROOT || path.join(workspace, 'Pixel Pomo'),
  'Engine/app/web/office',
)
import { guides } from './guide/publish.mjs'
const config = JSON.parse(fs.readFileSync(path.join(engine, 'engine.json'), 'utf8'))
checkArtwork(config, engine, here)
if (config.engine !== 'Pixel Pomo Office' || config.version !== 2 || !config.outputs?.['pomo.js']) {
  throw Error('This build needs the Pixel Pomo Office v2 engine. Run Engine/office/build_office.py.')
}
for (const [file, expected] of Object.entries(config.outputs)) {
  const digest = createHash('sha256')
    .update(fs.readFileSync(path.join(engine, file)))
    .digest('hex')
  if (digest !== expected)
    throw Error('Pixel Pomo output is stale: ' + file + '. Run Engine/office/build_office.py.')
}
for (const [file, expected] of Object.entries(config.sources)) {
  const source = path.resolve(engine, '../../../..', file)
  const hash = createHash('sha256').update(fs.readFileSync(source)).digest('hex')
  if (hash !== expected)
    throw Error('Pixel Pomo kaynakları değişti. Engine/office/build_office.py çalıştır. ' + file)
}
const dist = path.join(here, 'dist')
fs.mkdirSync(dist, { recursive: true })
makeOfficeIcon(dist)
const copy = (from, to) => fs.copyFileSync(from, path.join(dist, to))
const req = createRequire(import.meta.url)
const pdf = path.dirname(req.resolve('pdfjs-dist/build/pdf.mjs'))
const mainPackage = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8'))
await build({
  entryPoints: [path.join(here, 'lib/entry.mjs')],
  platform: 'node',
  bundle: true,
  target: 'node24',
  format: 'esm',
  outfile: path.join(dist, 'core.mjs'),
  legalComments: 'eof',
})
await build({
  entryPoints: [path.join(here, 'lib/analysis-reader.mjs')],
  platform: 'node',
  bundle: true,
  target: 'node24',
  format: 'esm',
  outfile: path.join(dist, 'analysis-reader.mjs'),
  legalComments: 'eof',
})
const uiBundle = await build({
  entryPoints: [path.join(here, 'renderer/main.jsx')],
  metafile: true,
  platform: 'browser',
  format: 'iife',
  jsx: 'automatic',
  alias: { 'pomo-stage': path.join(engine, 'scene.js') },
  external: ['./pdf.min.mjs'],
  bundle: true,
  target: 'chrome140',
  minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  outfile: path.join(dist, 'app.js'),
  legalComments: 'eof',
})
checkRenderer(uiBundle.metafile.inputs, here, engine)
for (const file of ['main.cjs', 'preload.cjs', 'speech.py']) copy(path.join(here, file), file)
for (const file of ['pomo.js', 'engine.json']) copy(path.join(engine, file), file)
for (const file of ['pdf.min.mjs', 'pdf.worker.min.mjs']) copy(path.join(pdf, file), file)
for (const file of ['index.html', 'brand.svg']) copy(path.join(here, 'renderer', file), file)
copy(path.join(pdf, '../LICENSE'), 'PDF-LICENSE.txt')
const notices = ['Pixel AI Orchestra • third-party notices\n']
for (const name of [
  'react',
  'react-dom',
  'scheduler',
  'diff',
  'lucide-react',
  'parse5',
  'entities',
  'marked',
  '@babel/parser',
]) {
  const entry = req.resolve(name)
  let dir = path.dirname(entry)
  while (dir !== path.dirname(dir)) {
    const packagePath = path.join(dir, 'package.json')
    if (fs.existsSync(packagePath) && JSON.parse(fs.readFileSync(packagePath, 'utf8')).name === name) break
    dir = path.dirname(dir)
  }
  const lic = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENSE-MIT']
    .map((p) => path.join(dir, p))
    .find((p) => fs.existsSync(p))
  if (!lic) throw Error('Missing license for ' + name)
  notices.push(name + '\n' + fs.readFileSync(lic, 'utf8'))
}
fs.writeFileSync(path.join(dist, 'NOTICES.txt'), notices.join('\n\n'))
const bridge = path.resolve(process.env.CLAWUS_ROOT || path.join(workspace, 'Mistral', 'clawus'))
const files = {}
copy(path.join(here, 'clawus_runtime.py'), 'clawus_runtime.py')
for (const name of ['office_bridge.py', 'collectors.py', 'cursor_plan.py']) {
  copy(path.join(bridge, name), name)
  files[name] = createHash('sha256')
    .update(fs.readFileSync(path.join(dist, name)))
    .digest('hex')
}
fs.writeFileSync(path.join(dist, 'connections.json'), JSON.stringify({ schema: 1, files }, null, 2))
fs.writeFileSync(
  path.join(dist, 'package.json'),
  JSON.stringify(
    {
      name: 'test-orchestra',
      productName: 'Pixel AI Orchestra',
      version: mainPackage.version,
      main: 'main.cjs',
      orchestraFlavor: 'test',
    },
    null,
    2,
  ),
)
guides(mainPackage.version)
console.log('Pixel AI Orchestra', mainPackage.version, '·', config.engine, '·', dist)
