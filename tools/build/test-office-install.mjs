// Real, offline installation rehearsal. Neither the installed application nor its profile is opened.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const release = path.join(root, 'release/test/office/win-unpacked')
const exe = 'Pixel AI Orchestra.exe'
const app = 'resources/app/package.json'
const main = 'resources/app/office/main.cjs'
const read = (f) => fs.readFileSync(f, 'utf8')
const sum = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const resolveFile = (dir, name) => path.join(dir, name)
function manifest(dir) {
  const paths = fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((x) => x.isFile())
  return new Map(
    paths.map((x) => {
      const f = path.join(x.parentPath, x.name)
      return [path.relative(dir, f), sum(f)]
    }),
  )
}
function verify(original, dir) {
  for (const [name, sha] of original) assert.equal(sum(resolveFile(dir, name)), sha, name)
}
if (process.platform !== 'win32' || !fs.existsSync(path.join(release, exe)))
  throw Error('First build the Windows directory target with npm run dist:win:test -- --dir.')
const temp = fs.realpathSync.native(os.tmpdir())
const base = fs.mkdtempSync(path.join(temp, 'office-install-'))
const fakeRoot = path.join(base, 'repo')
const source = path.join(fakeRoot, 'release/test/office/win-unpacked')
const target = path.join(base, 'Test Orchestra')
const installer = 'tools/build/install-office.mjs'
const vault = path.join(base, '.pixel-office-work/backups/installed')
const run = (args, expectedError = null) => {
  const probe = spawnSync(process.execPath, [installer, ...args], {
    cwd: fakeRoot,
    windowsHide: true,
    // Include manifest comparison and backup time around the desktop probe.
    timeout: 570000,
    encoding: 'utf8',
    env: { ...process.env, TEST_ORCHESTRA_DIR: target },
  })
  if (probe.error) throw probe.error
  if (expectedError) {
    assert.notEqual(probe.status, 0, probe.stdout)
    assert.match(probe.stderr, expectedError)
  } else assert.equal(probe.status, 0, probe.stderr)
  return probe.stdout
}
try {
  fs.mkdirSync(path.join(fakeRoot, 'tools/build'), { recursive: true })
  fs.copyFileSync(path.join(root, installer), path.join(fakeRoot, installer))
  fs.cpSync(release, source, { recursive: true })
  fs.cpSync(source, target, { recursive: true })
  const mark = 'resources/orchestra-public.json'
  assert.ok(fs.existsSync(path.join(source, mark)), 'the package people download is marked')
  run(['--dry-run'], /public version, not Test Orchestra/)
  fs.unlinkSync(path.join(target, mark))
  const previous = path.join(target, 'Test Orchestra.exe')
  fs.renameSync(path.join(target,exe),previous)
  const fresh = JSON.parse(read(path.join(target, app)))
  const pkg = path.join(target, app)
  fs.writeFileSync(pkg, JSON.stringify({ ...fresh, orchestraFlavor: 'normal' }))
  run(['--dry-run'], /not Test Orchestra/)
  fs.writeFileSync(pkg, JSON.stringify({ ...fresh, version: '0.3.0' }))
  const note = path.join(target, 'Test-Orchestra-md/README.md')
  fs.mkdirSync(path.dirname(note), { recursive: true })
  fs.writeFileSync(note, 'Pre-existing notes.')
  fs.writeFileSync(path.join(target, 'personal.txt'), 'Untouched.')
  fs.appendFileSync(path.join(target, main), '\n// Previous office build\n')
  const original = manifest(target)
  run(['--restore='], /Expected only/)
  run(['--restore'], /Expected only/)
  run(['--unknown'], /Expected only/)
  assert.match(run(['--dry-run']), /Preview Pixel AI Orchestra/)
  assert.equal(fs.existsSync(vault), false)
  verify(original, target)
  // A deliberately failing disposable main must restore every previous byte automatically.
  fs.writeFileSync(path.join(source, main), "require('electron').app.exit(1)\n")
  run([], /Command failed|Desktop probe failed/)
  verify(original, target)
  fs.copyFileSync(path.join(release, main), path.join(source, main))
  const install = run([])
  const stamp = install.match(/--restore=(\S+)/)?.[1]
  assert.ok(stamp)
  assert.match(install, /"rendered":true/)
  assert.equal(read(pkg), read(path.join(source, app)))
  assert.equal(fs.existsSync(path.join(target, mark)), false, 'the Test copy keeps its own data folder')
  assert.equal(JSON.parse(read(pkg)).productName,'Pixel AI Orchestra')
  assert.equal(fs.statSync(previous).size,fs.statSync(path.join(target,exe)).size)
  const changes = JSON.parse(read(path.join(vault, stamp, 'manifest.json')))
  assert.equal(changes.target, target)
  assert.equal(read(note), read(path.join(source, 'resources/docs/README.md')))
  assert.match(run(['--dry-run']), /changed 0\b/)
  const restore = ['--restore=' + stamp]
  fs.writeFileSync(note, 'New, unsaved user notes.')
  const conflict = manifest(target)
  run(restore, /Modified since this backup/)
  verify(conflict, target)
  fs.copyFileSync(path.join(source, 'resources/docs/README.md'), note)
  const installed = manifest(target)
  assert.match(run([...restore, '--dry-run']), /Rollback preview/)
  verify(installed, target)
  assert.match(run(restore), /Rolled back/)
  verify(original, target)
  assert.match(run(restore), /Rolled back 0 previous files/)
  console.log(
    'Passed flavor guard, option validation, dry runs, failed-boot recovery, real desktop update, conflict protection and repeatable rollback.',
    original.size,
    'original files verified.',
  )
} finally {
  cleanFixture()
}
function cleanFixture() {
  const verified = fs.realpathSync.native(base)
  if (
    verified !== base ||
    path.dirname(verified) !== temp ||
    !/^office-install-[a-zA-Z0-9]{6}$/.test(path.basename(base))
  )
    throw Error('Unexpected temporary folder')
  fs.rmSync(verified, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 })
}
