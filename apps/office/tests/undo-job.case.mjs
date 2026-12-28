// docs/karar-PAO-59A.md. Fake workers only.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, office, fixture, finish, program, temp } from './helpers.mjs'
import { cliTurn } from '../lib/runner.mjs'
import { changeJournal, digest, reconcileChanges, undoPlan } from '../lib/workspace.mjs'
import { OfficeError } from '../lib/capacity.mjs'

const at = (dir, name) => path.join(dir, name)
const read = (dir, name) => (fs.existsSync(at(dir, name)) ? fs.readFileSync(at(dir, name), 'utf8') : null)
let n = 0
const rec = (name, before, after) => ({
  id: 'r' + ++n,
  name,
  from: 'opus',
  reach: 'full',
  stage: 'final',
  content: after ?? '',
  beforeHash: before === null ? null : digest(before),
  applied: n,
  saved: before,
  ...(after === null ? { deleted: true } : {}),
})
async function setup(t, files, disk, status = 'done') {
  const dir = temp(t),
    o = office(t)
  o.add(dir)
  o.updateProject({ mode: 'live' })
  const j = await finish(o, o.newRun({ request: 'Build it' }))
  j.files = files
  j.status = status
  o.persist(j)
  for (const [name, text] of Object.entries(disk)) fs.writeFileSync(at(dir, name), text)
  return { o, dir, id: j.id, undo: (names) => o.undoJob({ id: j.id, names: names || o.undoList({ id: j.id }).files.map((f) => f.name) }) }
}
const mixed = () => [
  rec('a.js', 'one', 'two'),
  rec('new.js', null, 'draft'),
  rec('a.js', 'two', 'three'),
  rec('gone.js', '\uFEFFbye\r\n', null),
  rec('new.js', 'draft', 'final'),
  rec('brief.js', null, 'x'),
  rec('brief.js', 'x', null),
]

test('a whole job goes back to the bytes before its first write, in every allowed state', async (t) => {
  for (const status of ['review', 'done', 'blocked', 'cancelled']) {
    const { o, dir, id, undo } = await setup(t, mixed(), { 'a.js': 'three', 'new.js': 'final' }, status)
    const list = o.undoList({ id })
    assert.deepEqual(list.blocked, [])
    assert.deepEqual(Object.fromEntries(list.files.map((f) => [f.name, f.act])), {
      'a.js': 'restore',
      'new.js': 'delete',
      'gone.js': 'restore',
      'brief.js': 'delete',
    })
    undo()
    assert.equal(read(dir, 'a.js'), 'one')
    assert.equal(read(dir, 'new.js'), null)
    assert.equal(read(dir, 'gone.js'), '\uFEFFbye\r\n')
    assert.equal(read(dir, 'brief.js'), null)
    const j = o.getJob(id)
    assert.ok(j.files.every((f) => f.reverted && !f.applied && f.saved === undefined))
    assert.equal(o.repo.get('pendingWrite', null), null)
    assert.throws(() => undo(['a.js']), 'nothing is left to undo')
  }
})

test('a file somebody else changed is named and stays; the others go back', async (t) => {
  const files = [rec('a.js', 'one', 'two'), rec('b.js', 'x', 'y'), rec('c.js', '1', '2'), rec('c.js', 'edited', '3')]
  const { o, dir, id, undo } = await setup(t, files, { 'a.js': 'two', 'b.js': 'mine', 'c.js': '3' })
  assert.deepEqual(o.undoList({ id }).blocked, [
    { name: 'b.js', reason: 'changed' },
    { name: 'c.js', reason: 'between' },
  ])
  undo()
  assert.deepEqual([read(dir, 'a.js'), read(dir, 'b.js'), read(dir, 'c.js')], ['one', 'mine', '3'])
  assert.deepEqual(o.getJob(id).files.map((f) => !!f.applied), [false, true, true, true])
})

test('a file whose first content was not saved is never put back to a middle version', async (t) => {
  const files = [rec('big.txt', 'huge', 'small'), rec('big.txt', 'small', 'last')]
  delete files[0].saved
  const { o, dir, id, undo } = await setup(t, files, { 'big.txt': 'last' })
  assert.deepEqual(o.undoList({ id }), { files: [], blocked: [{ name: 'big.txt', reason: 'unsaved' }], unrecorded: false })
  assert.throws(() => undo(), /yok/)
  assert.equal(read(dir, 'big.txt'), 'last')
})

test('only the list the owner saw is undone, never in a running, waiting or rehearsal job', async (t) => {
  const { o, dir, id, undo } = await setup(t, [rec('a.js', 'one', 'two'), rec('b.js', 'x', 'y')], { 'a.js': 'two', 'b.js': 'y' })
  fs.writeFileSync(at(dir, 'b.js'), 'mine')
  assert.throws(() => undo(['a.js', 'b.js']))
  assert.throws(() => o.undoJob({ id }))
  assert.equal(read(dir, 'a.js'), 'two')
  const j = o.getJob(id)
  for (const status of ['running', 'waiting', 'paused', 'limit', 'planReview']) {
    j.status = status
    o.persist(j)
    assert.throws(() => undo(['a.js']), status)
  }
  j.status = 'done'
  j.mode = 'demo'
  o.persist(j)
  assert.throws(() => undo(['a.js']))
  assert.equal(read(dir, 'a.js'), 'two')
})

test('a stop between the disk and the record still marks every write of the file', (t) => {
  const dir = temp(t)
  fs.writeFileSync(at(dir, 'a.js'), 'three')
  const job = { id: 'j', projectId: 'p', files: [rec('a.js', 'one', 'two'), rec('a.js', 'two', 'three')] }
  const record = changeJournal(dir, job, undoPlan(dir, job).ready, true)
  fs.writeFileSync(at(dir, 'a.js'), 'one')
  assert.deepEqual(reconcileChanges(dir, job, record), { matched: ['a.js'], conflicts: [] })
  assert.ok(job.files.every((f) => f.reverted && !f.applied))
})

// A first writer with full access that ends early, then whoever comes next.
function broken(t, code, usage) {
  const dir = temp(t),
    log = []
  let hit = 0
  const c = office(t, {
    turn: async (req) => {
      const stage = req.call.stage
      log.push({ stage, id: req.agent.id, prompt: req.prompt })
      if (stage === 'final' && req.reach === 'full' && !hit++) {
        fs.writeFileSync(at(dir, 'half.mjs'), 'export const half = 1\n')
        throw Object.assign(new OfficeError(code, 'stopped'), { usage })
      }
      if (stage === 'quality') return { text: JSON.stringify({ verdict: 'pass', answer: 'ok', checks: ['c'] }) }
      if (stage === 'final') return { text: JSON.stringify({ summary: 's', answer: 'a', files: [] }) }
      return fixture(req)
    },
  })
  c.add(dir)
  c.updateProject({ mode: 'live', smart: true })
  c.settings({ reachAll: 'full' })
  return { c, dir, log }
}
for (const code of ['quota', 'timeout', 'provider'])
  test('the heir and the auditor learn which files a ' + code + ' stop left half finished', async (t) => {
    const { c, log } = broken(t, code)
    const id = c.newRun({ request: 'Yeni özellik ekle: sayaç' })
    const before = c.getJob(id).rules.maxCalls
    const j = await finish(c, id)
    const finals = log.filter((x) => x.stage === 'final')
    assert.equal(j.status, 'review', j.problem + ' ' + JSON.stringify(log.map((x) => [x.stage, x.id])))
    assert.equal(finals.length, 2)
    assert.match(finals[1].prompt, /unfinishedFiles/)
    assert.match(finals[1].prompt, /half\.mjs/)
    assert.equal(j.files.find((f) => f.name === 'half.mjs').interrupted, true)
    assert.equal(j.halts?.final, undefined, 'the note ends with the step')
    assert.equal(j.rules.maxCalls, before + (code === 'quota' ? 1 : 0), 'only a refused call is given back')
  })

// docs/karar-PAO-73A.md section 4, a known limit: a helper that detached itself is not
// found any more when the program that started it has gone. It may go on writing. Undo
// must leave such a file alone.
test('a detached helper can outlive a cancelled job, and undo leaves what it changed later', async (t) => {
  const dir = temp(t)
  const p = program(
    t,
    `const work = "const fs = require('node:fs'); setInterval(() => { if (fs.existsSync('go')) fs.writeFileSync('b.txt', 'later') }, 50)"
fs.writeFileSync('a.txt', 'made')
fs.writeFileSync('b.txt', 'made')
const start = "const c = require('node:child_process').spawn(process.execPath, ['-e', " + JSON.stringify(work) + "], { detached: true, stdio: 'ignore' }); c.unref(); console.log(c.pid)"
const middle = spawn(process.execPath, ['-e', start], { stdio: ['ignore', 'pipe', 'ignore'] })
let helper = ''
middle.stdout.on('data', (s) => (helper += s))
middle.on('close', () => note({ helper: Number(helper) }))
setInterval(() => {}, 1000)`,
  )
  const c = office(t, {
    turn: (req) =>
      cliTurn(req.agent, req.prompt, req.photos, req.signal, req.progress, req.reader, { reach: req.reach, root: req.root, stage: req.call.stage }, p.spec),
  })
  c.add(dir)
  c.settings({ reachAll: 'full' })
  c.updateProject({ mode: 'live', direct: true, members: ['opus'], boss: 'opus', rules: { apiRouting: 'off' } })
  const id = c.newRun({ request: 'Sayaç ekle' })
  const until = async (ready) => {
    for (let i = 0; i < 200 && !ready(); i++) await new Promise((r) => setTimeout(r, 50))
    return ready()
  }
  assert.ok(await until(p.started))
  const { helper } = p.seen()
  assert.ok(helper > 0)
  after(t, async () => {
    try {
      process.kill(helper)
    } catch {}
    // Its working folder stays locked until it has really gone.
    const free = () => {
      try {
        fs.renameSync(dir, dir + '-free')
        fs.renameSync(dir + '-free', dir)
        return true
      } catch {
        return false
      }
    }
    assert.ok(await until(free))
  })
  c.command({ id, op: 'cancel' })
  const j = await finish(c, id)
  assert.equal(j.status, 'cancelled')
  assert.deepEqual(j.files.map((f) => [f.name, f.interrupted]).sort(), [['a.txt', true], ['b.txt', true]])
  process.kill(helper, 0)
  fs.writeFileSync(at(dir, 'go'), '')
  assert.ok(await until(() => read(dir, 'b.txt') === 'later'))
  const list = c.undoList({ id })
  assert.deepEqual(list.files.map((f) => f.name), ['a.txt'])
  assert.deepEqual(list.blocked, [{ name: 'b.txt', reason: 'changed' }])
  c.undoJob({ id, names: ['a.txt'] })
  assert.deepEqual([read(dir, 'a.txt'), read(dir, 'b.txt')], [null, 'later'])
})

test('a refusal that still spent tokens is not given back', async (t) => {
  const { c } = broken(t, 'quota', { in: 8000, out: 0, total: 8000 })
  const id = c.newRun({ request: 'Yeni özellik ekle: sayaç' })
  const before = c.getJob(id).rules.maxCalls
  await finish(c, id)
  assert.equal(c.getJob(id).rules.maxCalls, before)
})

test('a crash while a model was writing is said aloud and passed on', async (t) => {
  const folder = temp(t),
    dir = temp(t)
  const o = office(t, { folder })
  o.add(dir)
  o.updateProject({ mode: 'live' })
  const j = await finish(o, o.newRun({ request: 'Build it' }))
  j.status = 'running'
  j.inflight = {
    final: { stage: 'final', agent: 'opus', ticket: 'x', reach: 'full' },
    quality: { stage: 'quality', agent: 'sonnet', ticket: 'y', reach: 'read' },
  }
  o.persist(j)
  await o.close()
  const back = office(t, { folder }).getJob(j.id)
  assert.equal(back.status, 'paused')
  assert.equal(back.unrecorded, true)
  assert.deepEqual(back.halts, { final: { names: [], unknown: true } })
})
