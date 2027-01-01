// Keep the upgrade identity. Pixel AI Orchestra has its own display name and executable.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { Arch, build, Platform } from 'electron-builder'
import { electronDist, electronVersion } from './office-runtime.mjs'
import '../../apps/office/build.mjs'
import {runtimeFiles} from '../../apps/office/studio.mjs'
import profile from '../../apps/office/profile.cjs'
const { PUBLIC_MARK } = profile
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const source = path.join(root, 'apps', 'office', 'dist')
const pkg = JSON.parse(fs.readFileSync(path.join(source, 'package.json'), 'utf8'))
const work = path.join(root, 'build', 'pixel-office')
fs.mkdirSync(work, { recursive: true })
const office = path.join(work, 'office')
fs.mkdirSync(office, { recursive: true })
const files = runtimeFiles
for (const name of files) fs.copyFileSync(path.join(source, name), path.join(office, name))
const productName = 'Pixel AI Orchestra'
fs.writeFileSync(
  path.join(work, 'package.json'),
  JSON.stringify(
    {
      ...pkg,
      private: true,
      main: 'office/main.cjs',
      description: 'Pixel AI Orchestra',
      author: 'Orchestra',
    },
    null,
    2,
  ),
)
fs.writeFileSync(
  path.join(work, 'package-lock.json'),
  JSON.stringify({
    name: pkg.name,
    version: pkg.version,
    lockfileVersion: 3,
    packages: { '': { name: pkg.name, version: pkg.version } },
  }),
)
const icon = path.join(source, 'office.ico')
const output = path.join(root, 'release', 'test', 'office')
const dirOnly = process.argv.includes('--dir')
// Marks the package people download. install-office.mjs leaves it out, so the
// Test copy keeps its own data folder (docs/karar-PAO-67A.md).
const mark = path.join(work, PUBLIC_MARK)
fs.writeFileSync(mark, JSON.stringify({ channel: 'public' }) + '\n')
// Only documents the repository publishes go into the package. A local, git-ignored folder under docs
// once reached a public installer this way.
const published = (spec, base = '') =>
  execFileSync('git', ['ls-files', '-z', '--', spec], { cwd: root, encoding: 'utf8', windowsHide: true })
    .split('\0')
    .filter((name) => name && fs.existsSync(path.join(root, name)))
    .map((name) => name.slice(base.length))
const documents = published('docs', 'docs/').filter((name) => name !== 'handover.md')
const notes = published(':(glob)*.md')
const officeNotes = published(':(glob)apps/office/*.md', 'apps/office/')
if (![documents, notes, officeNotes].every((list) => list.length)) throw Error('No published documents were found.')
const resources = [
  { from: mark, to: PUBLIC_MARK },
  { from: path.join(root, 'docs'), to: 'docs', filter: documents },
  { from: root, to: 'docs', filter: notes },
  { from: path.join(root, 'apps', 'office'), to: 'docs/office', filter: officeNotes },
]
const result = await build({
  projectDir: work,
  targets: Platform.WINDOWS.createTarget(dirOnly ? 'dir' : 'nsis', Arch.x64),
  publish: 'never',
  config: {
    appId: 'dev.hero999.orchestra.test',
    productName,
    executableName: productName,
    electronDist,
    electronVersion,
    asar: false,
    npmRebuild: false,
    disableDefaultIgnoredFiles: true,
    files: [
      'package.json',
      ...files.map((name) => 'office/' + name),
      '!node_modules/**',
      '!**/node_modules/**',
    ],
    directories: { output, buildResources: path.join(root, 'assets') },
    extraResources: resources,
    win: { icon },
    nsis: {
      oneClick: false,
      perMachine: false,
      allowToChangeInstallationDirectory: true,
      installerIcon: icon,
      uninstallerIcon: icon,
      shortcutName: productName,
      artifactName: 'Pixel-AI-Orchestra-Setup-${version}.${ext}',
    },
    publish: null,
  },
})
console.log(result.join('\n'))
