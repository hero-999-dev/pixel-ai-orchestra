// In-place upgrade for a verified, unpacked Test Orchestra install. An NSIS uninstall may remove
// local notes. Copy only owned files and retain every overwritten byte in a separate backup.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID, createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
// The project folder names its parts in Turkish; the older sibling names keep working.
const sibling = (...names) =>
  names.map((n) => path.resolve(root, '..', n)).find((p) => fs.existsSync(p)) ||
  path.resolve(root, '..', names.at(-1))
const target = fs.realpathSync.native(
  process.env.TEST_ORCHESTRA_DIR || sibling('Uygulama', 'Test Orchestra'),
)
const source = path.resolve(root, 'release/test/office/win-unpacked')
const vault = path.join(sibling('Calisma Dosyalari', '.pixel-office-work'), 'backups/installed')
const file = 'resources/app/package.json'
const executable = 'Pixel AI Orchestra.exe'
const former = 'Test Orchestra.exe'
// Only the downloadable package has this file. It moves the data folder, so it never enters the Test copy.
const publicMark = 'resources/orchestra-public.json'
const flags = process.argv.slice(2)
const restore = flags.find((s) => s.startsWith('--restore='))?.slice('--restore='.length)
const dry = flags.includes('--dry-run')
if (
  flags.some((s) => s !== '--dry-run' && !/^--restore=\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z$/.test(s)) ||
  flags.filter((s) => s.startsWith('--restore=')).length > 1
)
  throw Error('Expected only --dry-run or --restore=<backup timestamp>.')
const json = (p) => JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''))
function checked(parent, relative) {
  const absolute = path.resolve(parent, relative)
  const name = path.relative(parent, absolute)
  if (!name || name.startsWith('..') || path.isAbsolute(name)) throw Error('Target path escaped package')
  let item = parent
  for (const part of name.split(path.sep)) {
    item = path.join(item, part)
    const stat = fs.lstatSync(item, { throwIfNoEntry: false })
    if (stat?.isSymbolicLink() || (stat?.isFile() && stat.nlink > 1))
      throw Error('Unexpected link in ' + relative)
  }
  return absolute
}
function validate(base) {
  const p = json(checked(base, file))
  if (
    p.name !== 'test-orchestra' ||
    p.orchestraFlavor !== 'test' ||
    (!fs.existsSync(checked(base, executable)) &&
      (base === source || !fs.existsSync(checked(base, former))))
  )
    throw Error('This is not Test Orchestra')
  return p
}
const original = validate(target)
if (fs.existsSync(checked(target, publicMark)))
  throw Error('This is the public version, not Test Orchestra. Update it with its installer.')
if (!['office/main.cjs', 'apps/desktop/main.cjs'].includes(original.main))
  throw Error('Unrecognized Test Orchestra entry point.')
// An update that only changes JavaScript may otherwise succeed behind an open, older window.
if (!dry && process.platform === 'win32') {
  const command =
    "if (Get-Process -Name 'Test Orchestra','Pixel AI Orchestra' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $env:OFFICE_INSTALL_EXE -or $_.Path -eq $env:OFFICE_LEGACY_EXE }) { Write-Output 'open' }"
  const running = execFileSync(
    path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', command],
    {
      windowsHide: true,
      encoding: 'utf8',
      timeout: 35000,
      env: { ...process.env, OFFICE_INSTALL_EXE: checked(target, executable), OFFICE_LEGACY_EXE: checked(target, former) },
    },
  )
  if (running.trim())
    throw Error('Close the Pixel AI Orchestra window before updating or restoring this copy.')
}
const digest = (p) => {
  if (!fs.existsSync(p)) return null
  const hash = createHash('sha256'),
    buf = Buffer.allocUnsafe(1048576),
    fd = fs.openSync(p, 'r')
  try {
    for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0;) hash.update(buf.subarray(0, n))
  } finally {
    fs.closeSync(fd)
  }
  return hash.digest('hex')
}
function swap(src, dest, hash) {
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  const tmp = dest + '.pixel-' + randomUUID() + '.tmp'
  fs.copyFileSync(src, tmp, fs.constants.COPYFILE_EXCL)
  try {
    if (digest(tmp) !== hash) throw Error('Copy verification failed: ' + dest)
    fs.renameSync(tmp, dest)
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp)
  }
}
function revert(base, log, strict = true) {
  // Additional resources may remain, but the prior verified entry point and runtime are restored.
  if (log.target !== target || !Array.isArray(log.items)) throw Error('Different backup destination')
  const rows = []
  for (const item of log.items) {
    const from = checked(base, item.relative),
      to = checked(target, item.relative)
    if (!item.before) continue
    const actual = digest(to)
    if (actual === item.before) continue
    if (actual !== item.after && strict)
      throw Error('Modified since this backup, cannot restore ' + item.relative)
    if (digest(from) !== item.before) throw Error('Damaged backup ' + item.relative)
    rows.push({ from, to, hash: item.before })
  }
  if (!dry) for (const item of rows.reverse()) swap(item.from, item.to, item.hash)
  console.log(dry ? 'Rollback preview' : 'Rolled back', rows.length, 'previous files')
}
if (restore) {
  const base = checked(vault, restore)
  revert(base, json(checked(base, 'manifest.json')))
} else {
  const fresh = validate(source)
  if (fresh.main !== 'office/main.cjs' || fresh.productName!=='Pixel AI Orchestra') throw Error('First build the Pixel AI Orchestra package.')
  const before = Date.now(),
    stamp = new Date(before).toISOString().replaceAll(':', '-')
  const base = checked(vault, stamp)
  const log = { target, version: fresh.version, previous: original.version, stamp, items: [] }
  const files = []
  function visit(sub = '') {
    const dir = sub ? checked(source, sub) : source
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const relative = (sub ? sub + '/' : '') + entry.name
      if (entry.isSymbolicLink()) throw Error('Link in package')
      if (relative === 'resources/app/node_modules' || relative === publicMark) continue
      if (entry.isDirectory()) visit(relative)
      else if (entry.isFile()) {
        const src = checked(source, relative)
        files.push({ src, relative })
        // Existing taskbar pins and the old uninstaller still use this path.
        // Never install a second executable on a clean installation.
        if (relative === executable && fs.existsSync(checked(target, former)))
          files.push({src,relative:former})
        if (relative.startsWith('resources/docs/')) {
          const doc = relative.slice('resources/docs/'.length)
          if (doc === 'handover.md') files.push({ src, relative: 'Test-Orchestra-md/docs/handover.md' })
          files.push({
            src,
            relative:
              'Test-Orchestra-md/' +
              (/^(log|test|prompt|memory|README|handover)\.md$/.test(doc) ? doc : 'docs/' + doc),
          })
        }
      }
    }
  }
  visit()
  // The executable goes first to detect a running process before touching any other runtime file.
  const priority = (n) => (n === executable ? -1 : n === file ? 1 : 0)
  files.sort((a, b) => priority(a.relative) - priority(b.relative))
  for (const { src, relative } of files) {
    const dest = checked(target, relative)
    const old = digest(dest),
      next = digest(src)
    if (old === next) continue
    if (!dry && old) {
      const backup = checked(base, relative)
      fs.mkdirSync(path.dirname(backup), { recursive: true })
      fs.copyFileSync(dest, backup, fs.constants.COPYFILE_EXCL)
      if (digest(backup) !== old) throw Error('Backup failed for ' + relative)
    }
    log.items.push({ relative, before: old, after: next })
  }
  console.log(
    dry ? 'Preview' : 'Installing',
    'Pixel AI Orchestra',
    original.version,
    '=>',
    fresh.version,
    'changed',
    log.items.length,
  )
  if (!dry && log.items.length) {
    fs.mkdirSync(base, { recursive: true })
    fs.writeFileSync(checked(base, 'manifest.json'), JSON.stringify(log, null, 2))
    console.log('Backup', base)
    const completed = []
    try {
      for (const row of log.items) {
        const { src } = files.find((f) => f.relative === row.relative)
        const dest = checked(target, row.relative)
        if (digest(dest) !== row.before) throw Error('Installation target changed ' + row.relative)
        swap(src, dest, row.after)
        completed.push(row)
      }
      const env = { ...process.env }
      delete env.ELECTRON_RUN_AS_NODE
      const result = execFileSync(checked(target, executable), ['--office-self-test'], {
        cwd: target,
        env,
        windowsHide: true,
        // The isolated probe has six separately bounded phases, including
        // three PDF jobs. Only use this as a last resort if its timer stalls.
        timeout: 450000,
        encoding: 'utf8',
      })
      if (!result.includes('"rendered":true') || !result.includes('"stage":"review"'))
        throw Error('Desktop probe failed')
      console.log(result.trim())
      console.log('Rollback command: npm run office:install -- --restore=' + stamp)
    } catch (error) {
      revert(base, { ...log, items: completed })
      throw error
    }
  }
}
