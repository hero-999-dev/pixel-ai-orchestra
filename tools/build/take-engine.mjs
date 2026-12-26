// Takes a new fixed copy of the office engine from an export.
//   npm run office:engine                  the newest export
//   npm run office:engine -- --dry-run     only show what would change
//   npm run office:engine -- --id=<id>     a particular export, for example an older one
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beside } from './beside.mjs'
import { findExport, takeEngine } from '../../apps/office/engine.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const args = process.argv.slice(2)
const id = args.find((a) => a.startsWith('--id='))?.slice(5)
const unknown = args.filter((a) => a !== '--dry-run' && !a.startsWith('--id='))
try {
  if (unknown.length || id === '') throw Error('Unknown option: ' + (unknown.join(' ') || '--id='))
  const pomo = path.resolve(process.env.PIXEL_POMO_ROOT || beside(root, 'Pixel Pomo'))
  const dry = args.includes('--dry-run')
  const r = takeEngine(findExport(pomo, id), { dry })
  console.log((dry ? 'Would take ' : 'Engine copy: ') + r.id + (r.previous ? ' (before: ' + r.previous + ')' : ''))
  console.log(r.changed.length ? 'Changed: ' + r.changed.join(', ') : 'Same files as before.')
  if (!dry) console.log('Next: npm run office:build, npm run office:test')
} catch (error) {
  console.error('The engine copy was not changed. ' + error.message)
  process.exitCode = 1
}
