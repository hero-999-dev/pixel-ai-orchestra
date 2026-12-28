import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { fileURLToPath } from 'node:url'
import { Inbox, INBOX, inboxAllowed, parseTask, resultFor } from '../lib/inbox.mjs'
import { providers } from '../lib/catalog.mjs'
import { setLanguage, language } from '../lib/i18n.mjs'
import english from '../lib/en.mjs'
import { temp, office, finish, fixture } from './helpers.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))
const put = (dir, name, body) =>
  fs.writeFileSync(path.join(dir, name), typeof body === 'string' ? body : JSON.stringify(body))

// A fully injected inbox: fake clock, timers that never fire on their own, a fake watcher.
function rig(t, extra = {}) {
  const dir = path.join(temp(t), 'inbox')
  const clock = { now: 100000 }
  const calls = []
  const watcher = Object.assign(new EventEmitter(), { closed: false, close() { this.closed = true } })
  const statuses = []
  const box = new Inbox({
    dir,
    now: () => clock.now,
    schedule: () => ({}),
    cancel: () => {},
    watch: () => watcher,
    settle: 0,
    dispatch: (task) => {
      calls.push(task)
      return { job: 'job-' + calls.length, stage: 'queued' }
    },
    lookup: () => null,
    onStatus: (s) => statuses.push(s),
    ...extra,
  })
  t.after(() => box.stop())
  return { dir, clock, calls, watcher, statuses, box, result: (n) => read(path.join(dir, 'result', n)) }
}
const task = { project: 'p1', request: 'Do the thing' }
const settle = async (c, id) => {
  await c.tasks.get(id)?.done
}

// Rule 1
test('rule 1: off by default; nothing is watched, read or created until the setting is on', (t) => {
  assert.equal(inboxAllowed({}), false)
  assert.equal(inboxAllowed({ enabled: undefined }), false)
  assert.equal(inboxAllowed({ enabled: 'true' }), false)
  assert.equal(inboxAllowed({ enabled: true }), true)
  const dir = path.join(temp(t), 'inbox')
  let watched = 0
  const box = new Inbox({ dir, dispatch: () => assert.fail(), lookup: () => null, watch: () => (watched++, new EventEmitter()) })
  assert.equal(fs.existsSync(dir), false)
  assert.equal(watched, 0)
  assert.equal(box.status, 'off')
})
test('rule 1: only the settings call turns it on, and a task file can change no setting', async (t) => {
  const c = office(t)
  assert.notEqual(c.general.inbox, true)
  assert.equal(c.state().inbox, 'off')
  c.settings({ inbox: 'yes' })
  assert.notEqual(c.general.inbox, true)
  c.settings({ inbox: true })
  assert.equal(c.general.inbox, true)
  const before = JSON.stringify(c.general)
  const r = rig(t, { dispatch: (x) => c.inboxRun(x) })
  r.box.start()
  put(r.dir, 'a.json', { ...task, project: c.current, inbox: false })
  put(r.dir, 'b.json', { ...task, project: c.current, settings: { ui: 'en' } })
  await r.box.step()
  assert.equal(r.result('a.json').ok, false)
  assert.equal(r.result('b.json').ok, false)
  assert.equal(JSON.stringify(c.general), before)
})

// Rule 2
test('rule 2: only a registered project, by id or folder; never adds a project or changes its mode', async (t) => {
  const c = office(t)
  const folder = temp(t)
  const id = c.add(folder, 'Inbox target')
  const other = c.add(temp(t), 'Other')
  assert.equal(c.current, other)
  const count = c.projects.length
  const mode = c.project(id).mode
  assert.throws(() => c.inboxRun({ project: 'nope', request: 'x' }), /proje bulunamadı|project not found/)
  assert.throws(() => c.inboxRun({ project: temp(t), request: 'x' }), /proje bulunamadı|project not found/)
  assert.throws(() => c.inboxRun({ project: 'relative/dir', request: 'x' }), /proje bulunamadı|project not found/)
  const byId = c.inboxRun({ project: id, request: 'By id' })
  await settle(c, byId.job)
  const byDir = c.inboxRun({ project: folder, request: 'By folder' })
  await settle(c, byDir.job)
  for (const j of [byId.job, byDir.job]) assert.equal(c.getJob(j, id).projectId, id)
  assert.equal(c.projects.length, count)
  assert.equal(c.project(id).mode, mode)
  assert.equal(c.current, other, 'the open project stays the one the owner chose')
})
test('rule 2: a seat uses the project roster model and effort; an unknown seat is refused', async (t) => {
  const c = office(t)
  const id = c.add(temp(t), 'Seats')
  const p = c.project(id)
  const seat = c.roster(p).find((a) => a.enabled && providers[a.pool]?.cli)
  assert.ok(seat)
  const run = c.inboxRun({ project: id, request: 'Hello', seat: seat.id })
  const j = await finish(c, run.job)
  assert.equal(j.consoleSeat, seat.id)
  assert.equal(j.team.length, 1)
  assert.equal(j.team[0].model, seat.model)
  assert.equal(j.team[0].effort || '', seat.effort || '')
  assert.throws(() => c.inboxRun({ project: id, request: 'x', seat: 'nobody' }), /çalışan|worker/)
})

// Rule 3
test('rule 3: the file is in taken/ before the job starts and runs once', async (t) => {
  let seen
  const r = rig(t, {
    dispatch: (x) => {
      seen = { inbox: fs.existsSync(path.join(r.dir, 'one.json')), taken: fs.existsSync(path.join(r.dir, 'taken', 'one.json')) }
      return { job: 'j1', stage: 'queued' }
    },
  })
  r.box.start()
  put(r.dir, 'one.json', task)
  await r.box.step()
  assert.deepEqual(seen, { inbox: false, taken: true })
  await r.box.step()
  r.clock.now += 5000
  await r.box.step()
  assert.equal(fs.readdirSync(path.join(r.dir, 'taken')).length, 1)
})
test('rule 3: a failed move means no work', async (t) => {
  const r = rig(t)
  r.box.start()
  fs.rmSync(path.join(r.dir, 'taken'), { recursive: true })
  fs.writeFileSync(path.join(r.dir, 'taken'), 'not a folder')
  put(r.dir, 'stuck.json', task)
  await r.box.step()
  assert.equal(r.calls.length, 0)
  assert.equal(fs.existsSync(path.join(r.dir, 'stuck.json')), true)
  assert.equal(fs.existsSync(path.join(r.dir, 'result', 'stuck.json')), false)
})
test('rule 3: after a restart taken files are not run again and a reused name is refused', async (t) => {
  const r = rig(t)
  r.box.start()
  put(r.dir, 'again.json', task)
  await r.box.step()
  assert.equal(r.calls.length, 1)
  r.box.stop()
  const calls = []
  const next = new Inbox({
    dir: r.dir,
    now: () => r.clock.now + 10000,
    schedule: () => ({}),
    cancel: () => {},
    watch: () => new EventEmitter(),
    settle: 0,
    dispatch: (x) => (calls.push(x), 'jx'),
    lookup: () => null,
  })
  t.after(() => next.stop())
  next.start()
  await next.step()
  assert.equal(calls.length, 0)
  put(r.dir, 'again.json', task)
  await next.step()
  assert.equal(calls.length, 0)
  assert.equal(read(path.join(r.dir, 'result', 'again~2.json')).ok, false)
  assert.equal(read(path.join(r.dir, 'result', 'again.json')).ok, true, 'the first result is not overwritten')
})

// Rule 4
test('rule 4: accept, then the same result file follows the job to its end with a capped answer', async (t) => {
  const jobs = new Map()
  const r = rig(t, { lookup: (id) => jobs.get(id) || null })
  r.box.start()
  put(r.dir, 'work.json', task)
  await r.box.step()
  assert.deepEqual(r.result('work.json'), { ok: true, job: 'job-1', stage: 'queued' })
  jobs.set('job-1', { status: 'running', answer: '' })
  r.box.refresh()
  assert.equal(r.result('work.json').stage, 'running')
  assert.equal(r.result('work.json').answer, undefined)
  jobs.set('job-1', { status: 'review', answer: 'x'.repeat(30000) })
  r.box.refresh()
  const out = r.result('work.json')
  assert.equal(out.ok, true)
  assert.equal(out.job, 'job-1')
  assert.equal(out.stage, 'review')
  assert.equal(out.answer.length, INBOX.answer)
  for (const status of ['done', 'cancelled']) assert.equal(resultFor('a', { status, answer: 'ok' }).stage, status)
  assert.equal(resultFor('a', { status: 'blocked', answer: '', problem: 'Broken' }).message, 'Broken')
  put(r.dir, 'bad.json', '{')
  r.clock.now += 5000
  await r.box.step()
  const bad = r.result('bad.json')
  assert.equal(bad.ok, false)
  assert.equal(typeof bad.message, 'string')
})
test('rule 4: with the real controller a rehearsal ends and the result carries its answer', async (t) => {
  const c = office(t)
  const id = c.add(temp(t), 'Results')
  const r = rig(t, { dispatch: (x) => c.inboxRun(x), lookup: (j) => c.inboxJob(j) })
  r.box.start()
  put(r.dir, 'live.json', { project: id, request: 'Write a short plan.' })
  await r.box.step()
  const accepted = r.result('live.json')
  assert.equal(accepted.ok, true)
  const j = await finish(c, accepted.job)
  r.box.refresh()
  const done = r.result('live.json')
  assert.ok(['review', 'done', 'blocked'].includes(done.stage), done.stage)
  assert.equal(done.stage, j.status)
  assert.equal(done.answer, (j.final?.answer || '').slice(0, INBOX.answer))
})
test('rule 4: open results are picked up again after a restart', async (t) => {
  const jobs = new Map()
  const r = rig(t, { lookup: (id) => jobs.get(id) || null })
  r.box.start()
  put(r.dir, 'later.json', task)
  await r.box.step()
  r.box.stop()
  jobs.set('job-1', { status: 'done', answer: 'Finished' })
  const next = new Inbox({ dir: r.dir, schedule: () => ({}), cancel: () => {}, watch: () => new EventEmitter(), dispatch: () => 'x', lookup: (id) => jobs.get(id) })
  t.after(() => next.stop())
  next.start()
  next.refresh()
  assert.deepEqual(r.result('later.json'), { ok: true, job: 'job-1', stage: 'done', answer: 'Finished' })
})

// Rule 5
test('rule 5: the job carries via and from, the event stream has a note and the card shows the label', async (t) => {
  const c = office(t)
  const id = c.add(temp(t), 'Visible')
  const { job } = c.inboxRun({ project: id, request: 'Visible job', from: 'Fable' })
  const j = await finish(c, job)
  assert.equal(j.via, 'inbox')
  assert.equal(j.from, 'Fable')
  assert.ok(j.events.some((e) => e.type === 'note' && /Gelen kutusundan geldi · Fable|Arrived from the inbox · Fable/.test(e.text)))
  c.dispatch('select', { project: id, job })
  const pub = c.state().job
  assert.equal(pub.via, 'inbox')
  assert.equal(pub.from, 'Fable')
  const manual = await finish(c, await c.dispatch('run', { request: 'Manual job', projectId: id, via: 'inbox', from: 'Spoof' }))
  assert.equal(manual.via, undefined, 'the renderer cannot mark a job as coming from the inbox')
  assert.equal(manual.from, undefined)
  const chat = fs.readFileSync(path.join(here, '../renderer/chat.jsx'), 'utf8')
  const queue = fs.readFileSync(path.join(here, '../renderer/queue.jsx'), 'utf8')
  assert.match(chat, /j\.via === 'inbox'[\s\S]{0,200}tx\('Gelen kutusu'\)[\s\S]{0,80}j\.from/)
  assert.match(queue, /row\.via === 'inbox' \? tx\('Gelen kutusu'\)/)
})

// PAO-73A
test('a team job from the inbox asks for one project note; other inbox jobs never do', async (t) => {
  const prompts = []
  const c = office(t, {
    turn: async (req) => {
      prompts.push(req.prompt)
      return fixture(req)
    },
  })
  const id = c.add(temp(t), 'Notes')
  const run = async (extra = {}) => {
    prompts.length = 0
    const j = await finish(c, c.inboxRun({ project: id, request: 'Name the tables', ...extra }).job)
    assert.ok(j.final, j.problem)
    assert.equal(j.noteRefs, undefined, 'an inbox job still receives no notes')
    const asked = prompts.some((p) => p.includes('projectNote'))
    assert.equal(asked, !!j.suggestNote)
    return asked
  }
  c.updateProject({ mode: 'live', rules: { pair: true } })
  assert.equal(await run(), true)
  const seat = c.roster(c.project(id)).find((a) => a.enabled && providers[a.pool]?.cli)
  assert.equal(await run({ seat: seat.id }), false, 'one seat')
  c.updateProject({ mode: 'demo' })
  assert.equal(await run(), false, 'rehearsal')
  c.updateProject({ mode: 'live', rules: { pair: false, quality: false } })
  assert.equal(await run(), false, 'no audit')
  c.updateProject({ rules: { pair: true, quality: true } })
  assert.equal(await run(), true)
  const { version } = c.state().memory
  await c.dispatch('memory', { projectId: id, version, action: 'toggle', enabled: false })
  assert.equal(await run(), false, 'sharing off')
  await c.dispatch('memory', { projectId: id, version: version + 1, action: 'toggle', enabled: true })
  c.updateProject({ direct: true })
  assert.equal(await run(), false, 'one-model project')
})

// Rule 6
test('rule 6: the ordinary newRun checks apply unchanged to inbox jobs', async (t) => {
  const c = office(t, { noLive: true })
  const id = c.add(temp(t), 'Live')
  c.project(id).mode = 'live'
  let manual, inbox
  try {
    await c.dispatch('run', { request: 'x', projectId: id })
  } catch (e) {
    manual = e.message
  }
  try {
    c.inboxRun({ project: id, request: 'x' })
  } catch (e) {
    inbox = e.message
  }
  assert.ok(manual)
  assert.equal(inbox, manual)
  c.project(id).mode = 'demo'
  const saved = c.queue
  c.queue = Array.from({ length: 61 }, (_, i) => ({ id: 'fake-' + i, projectId: 'none' }))
  try {
    assert.throws(() => c.inboxRun({ project: id, request: 'x' }), /bekleyen görev|pending task|tasks waiting/i)
  } finally {
    c.queue = saved
  }
  c.unsaved.set('u', { id: 'u' })
  try {
    assert.throws(() => c.inboxRun({ project: id, request: 'x' }))
  } finally {
    c.unsaved.delete('u')
  }
})

// Rule 7
test('rule 7: only plain .json files right in the folder; links, folders and big files are refused', async (t) => {
  const r = rig(t)
  r.box.start()
  put(r.dir, 'notes.txt', task)
  fs.mkdirSync(path.join(r.dir, 'sub'))
  put(path.join(r.dir, 'sub'), 'deep.json', task)
  fs.writeFileSync(path.join(r.dir, 'big.json'), JSON.stringify({ ...task, request: 'x'.repeat(INBOX.bytes) }))
  const outside = temp(t)
  put(outside, 'target.json', task)
  fs.linkSync(path.join(outside, 'target.json'), path.join(r.dir, 'hard.json'))
  fs.symlinkSync(outside, path.join(r.dir, 'junction.json'), 'junction')
  let soft = true
  try {
    fs.symlinkSync(path.join(outside, 'target.json'), path.join(r.dir, 'soft.json'), 'file')
  } catch {
    soft = false
  }
  await r.box.step()
  assert.equal(r.calls.length, 0)
  for (const name of ['big.json', 'hard.json', 'junction.json', ...(soft ? ['soft.json'] : [])])
    assert.equal(r.result(name).ok, false, name)
  assert.equal(fs.existsSync(path.join(r.dir, 'notes.txt')), true)
  assert.equal(fs.existsSync(path.join(r.dir, 'sub', 'deep.json')), true)
  assert.equal(fs.existsSync(path.join(r.dir, 'result', 'deep.json')), false)
  assert.equal(fs.readFileSync(path.join(outside, 'target.json'), 'utf8'), JSON.stringify(task), 'a link target is never touched')
  assert.equal(parseTask(Buffer.alloc(INBOX.bytes + 1, 32)).ok, false)
})
test('rule 7: at most 20 waiting files and at least one second between two starts', async (t) => {
  const r = rig(t)
  r.box.start()
  const base = Date.now() / 1000 - 1000
  for (let i = 0; i < 23; i++) {
    const name = 'n' + String(i).padStart(2, '0') + '.json'
    put(r.dir, name, task)
    fs.utimesSync(path.join(r.dir, name), base + i, base + i)
  }
  await r.box.step()
  assert.equal(r.calls.length, 1)
  for (const i of [20, 21, 22]) assert.equal(r.result('n' + i + '.json').ok, false)
  await r.box.step()
  assert.equal(r.calls.length, 1, 'no second start inside the same second')
  r.clock.now += 999
  await r.box.step()
  assert.equal(r.calls.length, 1)
  r.clock.now += 1
  await r.box.step()
  assert.equal(r.calls.length, 2)
  // Refusals are not starts; the gap counts from the last real start.
  put(r.dir, 'zz-bad.json', '{')
  fs.utimesSync(path.join(r.dir, 'zz-bad.json'), base - 10, base - 10)
  r.clock.now += 1000
  await r.box.step()
  assert.equal(r.result('zz-bad.json').ok, false)
  assert.equal(r.calls.length, 3)
})

// Rule 8
test('rule 8: never in the self-test or an isolated profile', () => {
  assert.equal(inboxAllowed({ enabled: true, smoke: true }), false)
  assert.equal(inboxAllowed({ enabled: true, isolated: true }), false)
  assert.equal(inboxAllowed({ enabled: true, smoke: true, isolated: true }), false)
  const main = fs.readFileSync(path.join(here, '../main.cjs'), 'utf8')
  assert.match(main, /const isolated = smoke \|\| preview/)
  assert.match(main, /lib\.inboxAllowed\(\{ enabled: office\.general\?\.inbox, smoke, isolated \}\)/)
  assert.equal(main.match(/new lib\.Inbox\(/g)?.length, 1, 'the inbox is created in one guarded place')
})

// Rule 9
test('rule 9: broken JSON, missing fields, unknown project or worker give a clear reason in Turkish and English', async (t) => {
  const lang = language()
  t.after(() => setLanguage(lang))
  const cases = [
    '{',
    '[]',
    JSON.stringify({ request: 'x' }),
    JSON.stringify({ project: 'p' }),
    JSON.stringify({ project: 'p', request: 'x', extra: 1 }),
    JSON.stringify({ project: 'p', request: 'x', secondCheck: true }),
    JSON.stringify({ project: 'p', request: 'x', from: 'y'.repeat(41) }),
    JSON.stringify({ project: 'p', request: 'x', seat: 3 }),
  ]
  for (const body of cases) {
    setLanguage('tr')
    const tr = parseTask(body)
    setLanguage('en')
    const en = parseTask(body)
    assert.equal(tr.ok, false, body)
    assert.match(tr.message, /^Gelen kutusu/)
    assert.match(en.message, /^(The )?[Ii]nbox/)
    assert.notEqual(tr.message, en.message)
  }
  assert.deepEqual(parseTask(JSON.stringify({ project: ' p ', request: 'go', seat: 'sol', from: 'Fable' })), {
    ok: true,
    task: { project: 'p', request: 'go', seat: 'sol', from: 'Fable' },
  })
  const c = office(t)
  const id = c.add(temp(t), 'Reasons')
  for (const [bad, tr] of [
    [{ project: 'missing', request: 'x' }, 'Gelen kutusu: proje bulunamadı. Yalnız eklenmiş projeler kabul edilir.'],
    [{ project: id, request: 'x', seat: 'ghost' }, 'Gelen kutusu: çalışan bu projenin ekibinde bir CLI modeli değil.'],
  ]) {
    setLanguage('tr')
    assert.throws(() => c.inboxRun(bad), (e) => e.message === tr)
    setLanguage('en')
    assert.throws(() => c.inboxRun(bad), (e) => e.message === english[tr])
  }
  for (const key of Object.keys(english).filter((k) => /Gelen kutusu|İzlen/.test(k))) assert.ok(english[key])
})
test('rule 9: a watcher error stops watching without throwing and shows as not watching', async (t) => {
  const r = rig(t)
  assert.equal(r.box.start(), true)
  assert.equal(r.box.status, 'on')
  assert.doesNotThrow(() => r.watcher.emit('error', Object.assign(new Error('gone'), { code: 'EPERM' })))
  assert.equal(r.box.status, 'stopped')
  assert.equal(r.watcher.closed, true)
  assert.deepEqual(r.statuses, ['on', 'stopped'])
  const broken = new Inbox({ dir: path.join(temp(t), 'x'), dispatch: () => 'x', lookup: () => null, schedule: () => ({}), watch: () => { throw Object.assign(new Error('no'), { code: 'EMFILE' }) } })
  assert.equal(broken.start(), false)
  assert.equal(broken.status, 'stopped')
  const team = fs.readFileSync(path.join(here, '../renderer/team.jsx'), 'utf8')
  assert.match(team, /s\.inbox === 'on' \? tx\('İzleniyor'\) : tx\('İzlenmiyor'\)/)
  assert.equal(english['İzlenmiyor'], 'Not watching')
})

// Rule 10
test('rule 10: turning it off closes the watcher and leaves waiting files alone', async (t) => {
  const r = rig(t)
  r.box.start()
  put(r.dir, 'first.json', task)
  put(r.dir, 'second.json', task)
  r.box.stop()
  assert.equal(r.watcher.closed, true)
  assert.equal(r.box.status, 'off')
  await r.box.step()
  assert.equal(r.calls.length, 0)
  assert.deepEqual(fs.readdirSync(r.dir).filter((n) => n.endsWith('.json')).sort(), ['first.json', 'second.json'])
  assert.deepEqual(fs.readdirSync(path.join(r.dir, 'result')), [])
  const c = office(t)
  c.settings({ inbox: true })
  c.settings({ inbox: false })
  assert.equal(c.general.inbox, false)
})

test('rules 3 and 4 end to end: the real fs.watch picks up a dropped file', async (t) => {
  const dir = path.join(temp(t), 'inbox')
  const calls = []
  const box = new Inbox({ dir, dispatch: (x) => (calls.push(x), { job: 'w1', stage: 'queued' }), lookup: () => null })
  t.after(() => box.stop())
  assert.equal(box.start(), true)
  put(dir, 'drop.json', task)
  const file = path.join(dir, 'result', 'drop.json')
  for (let i = 0; i < 60 && !fs.existsSync(file); i++) await new Promise((r) => setTimeout(r, 100))
  assert.deepEqual(read(file), { ok: true, job: 'w1', stage: 'queued' })
  assert.equal(calls.length, 1)
  assert.equal(fs.existsSync(path.join(dir, 'taken', 'drop.json')), true)
})
