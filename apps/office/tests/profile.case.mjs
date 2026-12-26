import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import profile from '../profile.cjs'
import { Repository } from '../lib/repository.mjs'
import { after, office, temp } from './helpers.mjs'

// docs/karar-PAO-67A.md
const put = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
}
const setup = (t, { mark = true, old = true } = {}) => {
  const dir = temp(t)
  const appData = path.join(dir, 'Roaming')
  const resources = path.join(dir, 'resources')
  const from = path.join(appData, 'Test Orchestra', 'pixel-office')
  const to = path.join(appData, 'Pixel AI Orchestra', 'pixel-office')
  fs.mkdirSync(appData, { recursive: true })
  fs.mkdirSync(resources)
  if (mark) put(path.join(resources, profile.PUBLIC_MARK), '{}')
  if (old) {
    const repo = new Repository(from)
    repo.set('general', { ui: 'en' })
    repo.close()
    put(path.join(from, 'profile/Local State'), 'key')
    put(path.join(from, 'profile/inbox/taken/a.json'), 'a')
    put(path.join(from, 'profile/inbox/result/a.json'), 'b')
    put(path.join(from, 'profile/inbox/pending.json'), 'c')
    put(path.join(from, 'profile/Cache/big'), 'd')
    put(path.join(from, 'office.before-x.sqlite'), 'e')
  }
  return { from, to, run: (wait = 0) => profile.dataFolder({ appData, resources, wait }) }
}
const tree = (dir) =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.join(e.parentPath, e.name))
    .sort()
    .map((f) => [path.relative(dir, f), createHash('sha256').update(fs.readFileSync(f)).digest('hex'), fs.statSync(f).mtimeMs])
const pref = (dir, key) => {
  const repo = new Repository(dir)
  try {
    return repo.get(key)
  } finally {
    repo.close()
  }
}

test('without the public mark nothing moves', (t) => {
  const { from, to, run } = setup(t, { mark: false })
  const before = tree(from)
  assert.equal(run(), from)
  assert.equal(fs.existsSync(path.dirname(to)), false)
  assert.deepEqual(tree(from), before)
})
test('a new user starts in the new folder with nothing copied', (t) => {
  const { from, to, run } = setup(t, { old: false })
  assert.equal(run(), to)
  assert.equal(fs.existsSync(to), false)
  assert.equal(fs.existsSync(from), false)
})
test('the first start copies the needed files once and leaves the old folder alone', (t) => {
  const { from, to, run } = setup(t)
  const before = tree(from)
  assert.equal(run(), to)
  assert.deepEqual(tree(to).map((r) => r[0].replaceAll('\\', '/')).sort(), [
    'office.sqlite',
    'profile/Local State',
    'profile/inbox/result/a.json',
    'profile/inbox/taken/a.json',
  ])
  assert.deepEqual(tree(from), before)
  assert.deepEqual(pref(to, 'general'), { ui: 'en' })
  const repo = new Repository(to)
  repo.set('general', { ui: 'pl' })
  repo.close()
  assert.equal(run(), to)
  assert.deepEqual(pref(to, 'general'), { ui: 'pl' }, 'a second start copies nothing')
  assert.deepEqual(fs.readdirSync(path.dirname(to)), ['pixel-office'])
})
test('records still in the write-ahead log and job order survive the copy', (t) => {
  const { from, to, run } = setup(t)
  const db = new DatabaseSync(path.join(from, 'office.sqlite'))
  after(t, () => db.close())
  db.exec('PRAGMA wal_autocheckpoint=0')
  const add = db.prepare("INSERT INTO jobs(id,project,data) VALUES(?,'p','{}')")
  for (const id of ['z', 'x', 'a']) add.run(id)
  db.exec("DELETE FROM jobs WHERE id='x'")
  assert.ok(fs.statSync(path.join(from, 'office.sqlite-wal')).size > 0)
  run()
  const copy = new DatabaseSync(path.join(to, 'office.sqlite'))
  const rows = copy.prepare('SELECT rowid AS n,id FROM jobs ORDER BY rowid').all().map((r) => [r.n, r.id])
  copy.close()
  assert.deepEqual(rows, [[1, 'z'], [3, 'a']])
})
test('an open previous version stops the copy, and the next start completes it', async (t) => {
  if (process.platform !== 'win32') return t.skip('Windows file sharing')
  const { from, to, run } = setup(t)
  const lock = path.join(from, 'profile', 'lockfile')
  // Holds the file the way Chromium does: others may read, not write.
  const child = spawn('powershell.exe', ['-NoProfile', '-Command',
    "$f=[IO.File]::Open($env:LOCK,'Create','Write','Read'); 'ready'; [Console]::In.ReadLine() | Out-Null; $f.Close()"],
    { env: { ...process.env, LOCK: lock }, windowsHide: true })
  await new Promise((done) => child.stdout.once('data', done))
  assert.throws(() => run(), { code: 'open' })
  assert.equal(fs.existsSync(to), false)
  child.stdin.end('\n')
  await new Promise((done) => child.once('exit', done))
  assert.equal(fs.existsSync(lock), true)
  assert.equal(run(), to, 'a leftover lock file does not count')
})
test('a file read by a scanner delays the copy instead of failing it', (t) => {
  const { to, run } = setup(t)
  const rename = fs.renameSync
  let fd, tries = 0
  t.after(() => (fs.renameSync = rename))
  fs.renameSync = (a, b) => {
    if (++tries === 1) fd = fs.openSync(path.join(a, 'profile/Local State'), 'r')
    if (tries === 3) fs.closeSync(fd)
    return rename(a, b)
  }
  assert.equal(run(), to)
  assert.ok(fs.existsSync(path.join(to, 'office.sqlite')))
  if (process.platform === 'win32') assert.equal(tries, 3)
  else fs.closeSync(fd)
})
test('a damaged database never becomes the new profile and leaves nothing behind', (t) => {
  const { from, to, run } = setup(t)
  fs.writeFileSync(path.join(from, 'office.sqlite'), 'x'.repeat(9000))
  const before = tree(from)
  assert.throws(() => run(), { code: 'copy' })
  assert.deepEqual(fs.readdirSync(path.dirname(to)), [])
  assert.deepEqual(tree(from), before)
})
test('an interrupted copy is cleared, one that is still running is not', (t) => {
  const { to, run } = setup(t)
  const base = path.dirname(to)
  put(path.join(base, 'pixel-office.copy-999999998/office.sqlite'), 'half')
  put(path.join(base, `pixel-office.copy-${process.ppid}/office.sqlite`), 'other')
  run()
  assert.deepEqual(fs.readdirSync(base).sort(), ['pixel-office', `pixel-office.copy-${process.ppid}`])
})
test('waiting jobs pause in the copy, once, and keep waiting without a copy', (t) => {
  const { from, to, run } = setup(t)
  const first = office(t, { folder: from })
  const id = first.projects[0].id
  const wait = (repo, name) =>
    repo.db
      .prepare("INSERT INTO jobs(id,project,created,status,title,mode,steps,data) VALUES(?,?,1,'waiting','t','live',0,?)")
      .run(name, id, JSON.stringify({ ...sample, id: name, projectId: id, wake: Date.now() + 9e6 }))
  const sample = { mode: 'live', status: 'waiting', title: 't', created: 1, used: 0, parts: [], files: [], events: [], team: [], inflight: {} }
  wait(first.repo, 'w1')
  first.repo.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  run()
  const second = office(t, { folder: to })
  assert.equal(second.getJob('w1', id).status, 'paused')
  assert.equal(second.getJob('w1', id).wake, null)
  assert.equal(second.waiting.size, 0)
  assert.equal(second.repo.get('copiedProfile', true), false)
  const same = office(t, { folder: from })
  assert.equal(same.waiting.size, 1, 'the old profile is not affected')
})
test('every interface language explains both stops', () => {
  const seen = new Set()
  for (const lang of ['tr-TR', 'en-US', 'pl', 'de', 'fr', 'it', 'es', 'pt-BR'])
    for (const code of ['open', 'copy']) seen.add(profile.profileMessage(new profile.ProfileError(code, ''), lang))
  assert.equal(seen.size, 16)
  assert.equal(profile.profileMessage({ code: 'open' }, 'ja'), profile.profileMessage({ code: 'open' }, 'en'))
})
