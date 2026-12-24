// Resolve from the Office workspace. The classic desktop remains on its original pinned runtime.
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'
import path from 'node:path'
const here = path.dirname(fileURLToPath(import.meta.url))
const workspace = path.resolve(here, '../../apps/office')
const req = createRequire(path.join(workspace, 'package.json'))
const expected = req('./package.json').devDependencies.electron
const pkg = req('electron/package.json')
if (pkg.version !== expected)
  throw Error('Office expects Electron ' + expected + '. Run npm install at the repository root.')
const directory = path.dirname(req.resolve('electron/package.json'))
if (
  !fs.existsSync(path.join(directory, 'path.txt')) ||
  !fs.existsSync(path.join(directory, 'dist', 'version')) ||
  fs.readFileSync(path.join(directory, 'dist', 'version'), 'utf8').trim() !== expected
) {
  execFileSync(process.execPath, [path.join(directory, 'install.js')], {
    cwd: workspace,
    stdio: 'inherit',
    windowsHide: true,
  })
}
export const electronDist = path.dirname(req('electron'))
export const electronVersion = pkg.version
if (!fs.existsSync(req('electron'))) throw Error('Pixel Office Electron runtime unavailable.')
console.log('Pixel Office Electron', electronVersion, electronDist)
