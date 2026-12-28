// docs/karar-PAO-73A.md: what a stopped chat had written. Fake programs only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { access, agent, finish, office, program, temp } from './helpers.mjs'
import { cliTurn, which } from '../lib/runner.mjs'
import { publicStream } from '../lib/visible.mjs'
import { OfficeError } from '../lib/capacity.mjs'
import { Inbox, INBOX, resultFor } from '../lib/inbox.mjs'
import { consoleRows, lineLabel } from '../lib/console.mjs'
import { exhaustedCLI } from '../lib/drafts.mjs'
import { setLanguage, language } from '../lib/i18n.mjs'

const line = (row) => JSON.stringify(row) + '\n'
const piece = (text) => ({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } })
const init = { type: 'system', subtype: 'init', session_id: 'raw-session', tools: [] }
const result = (text, more) => ({
  type: 'result',
  subtype: 'success',
  is_error: false,
  result: text,
  usage: { input_tokens: 40, output_tokens: 8 },
  ...more,
})
// Prints the rows and stays open, like a CLI that is still working.
const talk = (...rows) => `note()
process.stdout.write(${JSON.stringify(rows.map(line).join(''))})
setInterval(() => {}, 1000)`
const until = async (ready) => {
  for (let i = 0; i < 200 && !ready(); i++) await new Promise((r) => setTimeout(r, 50))
  return ready()
}
// The first call runs the fake program. Every later call answers at once.
function rig(t, body, { limit, seat = 'opus', members, handoff = false, folder } = {}) {
  const fake = program(t, body)
  const seen = { text: '', prompts: [], kept: [] }
  const c = office(t, {
    ...(folder ? { folder } : {}),
    connections: access(),
    turn: async (req) => {
      seen.prompts.push(req.prompt)
      seen.kept.push(c.getJob(req.job.id).unfinished?.text)
      if (seen.prompts.length > 1) return { text: 'Second answer', usage: { in: 3, out: 2 } }
      const reader = {
        feed: (s) => {
          req.reader.feed(s)
          seen.text += s
        },
      }
      const scope = { reach: req.reach, root: req.root, stage: req.call.stage, limit: limit || req.limit }
      return cliTurn(req.agent, req.prompt, req.photos, req.signal, req.progress, reader, scope, fake.spec)
    },
  })
  c.updateProject({
    mode: 'live',
    direct: true,
    members: members || [seat],
    boss: seat,
    rules: { apiRouting: 'off', autoHandoff: handoff },
  })
  return { c, seen, fake }
}
async function stopped(t, rows, { op = 'cancel', ...options } = {}) {
  const r = rig(t, talk(...rows), options)
  const id = r.c.newRun({ request: 'Hello' })
  assert.ok(await until(() => r.seen.text.endsWith('\n')))
  if (op === 'close') return { ...r, id }
  r.c.command({ id, op })
  return { ...r, id, j: await finish(r.c, id) }
}
const call = (c, id) => c.ledger.attempts(id)[0]

test('a stopped chat keeps the newest visible text, never as a delivery', async (t) => {
  const words = Array.from({ length: 9000 }, (_, i) => 'word' + i).join(' ')
  assert.ok(words.length > 64000)
  const cuts = words.match(/[\s\S]{1,1500}/g)
  const { c, id, j } = await stopped(t, [init, ...cuts.map(piece)])
  assert.equal(j.status, 'cancelled')
  assert.equal(j.final, null)
  assert.equal(j.unfinished.why, 'cancelled')
  assert.equal(j.unfinished.agent, 'opus')
  const { text } = j.unfinished
  assert.ok(text.length <= 8000 && text.length > 7900)
  // The word that was being written is left out.
  assert.ok(text.endsWith('word8998'))
  // Usage nobody reported is unknown, not zero.
  assert.equal(call(c, id).meter.source, 'unknown')
  assert.ok(call(c, id).meter.total == null)
  assert.equal(j.events.filter((e) => e.type === 'message').length, 0)
  assert.deepEqual(c.state().job.unfinished, j.unfinished)
  assert.doesNotMatch(JSON.stringify([c.repo.load(id), c.state()]), /raw-session|stream_event/)
  // The CLI tab shows the same text once.
  const { run } = await c.dispatch('cliLog', { id })
  const rows = consoleRows(run).filter((r) => r.type === 'unfinished')
  assert.equal(rows.length, 1)
  assert.ok(lineLabel(rows[0]).endsWith('word8998'))
})

test('the next message does not receive the kept text', async (t) => {
  const { c, id, seen, j } = await stopped(t, [init, piece('Half of a thought. ')])
  assert.equal(j.unfinished.text, 'Half of a thought.')
  const next = c.newRun({ request: 'Go on', parent: id })
  assert.equal((await finish(c, next)).final.answer, 'Second answer')
  assert.doesNotMatch(seen.prompts[1], /Half of a thought/)
  assert.equal(c.getJob(next).unfinished, undefined)
})

test('a result that was already written survives the stop with its real usage', async (t) => {
  const { c, id, j } = await stopped(t, [init, piece('The wh'), result('The whole answer.')])
  assert.equal(j.status, 'cancelled')
  assert.equal(j.final, null)
  assert.equal(j.unfinished.text, 'The whole answer.')
  assert.equal(call(c, id).meter.source, 'reported')
  assert.equal(call(c, id).meter.total, 48)
})

test('a pause and closing the app keep the text too, and a later answer drops it', async (t) => {
  const { c, id, j } = await stopped(t, [init, piece('Paused here now ')], { op: 'pause' })
  assert.equal(j.status, 'paused')
  assert.equal(j.unfinished.text, 'Paused here now')
  c.command({ id, op: 'resume' })
  const done = await finish(c, id)
  assert.equal(done.final.answer, 'Second answer')
  assert.equal(done.unfinished, undefined)

  const folder = temp(t)
  const open = await stopped(t, [init, piece('Closed here now ')], { op: 'close', folder })
  await open.c.close()
  const back = office(t, { folder }).getJob(open.id)
  assert.equal(back.status, 'paused')
  assert.equal(back.unfinished.text, 'Closed here now')
  assert.equal(back.unrecorded, undefined)
})

test('after the time limit a finished result is delivered, a partial one is kept', async (t) => {
  const whole = rig(t, talk(init, result('In time.')), { limit: 2500 })
  const a = await finish(whole.c, whole.c.newRun({ request: 'Hello' }))
  assert.equal(a.status, 'done', a.problem)
  assert.equal(a.final.answer, 'In time.')
  assert.equal(a.unfinished, undefined)
  assert.equal(call(whole.c, a.id).meter.total, 48)

  const part = rig(t, talk(init, piece('Too late for this ')), { limit: 2500 })
  const b = await finish(part.c, part.c.newRun({ request: 'Hello' }))
  assert.equal(b.final, null)
  assert.equal(b.unfinished.text, 'Too late for this')
  assert.equal(b.unfinished.why, 'timeout')
})

test('the answer of the next model removes the kept text', async (t) => {
  const r = rig(t, talk(init, piece('First try was ')), { limit: 2500, members: ['opus', 'sol'], handoff: true })
  const j = await finish(r.c, r.c.newRun({ request: 'Hello' }))
  assert.equal(r.seen.kept[1], 'First try was')
  assert.equal(j.status, 'done', j.problem)
  assert.equal(j.final.answer, 'Second answer')
  assert.equal(j.unfinished, undefined)
})

const turn = (t, pool, body, scope, signal = new AbortController().signal) => {
  const p = program(t, body)
  return cliTurn(agent(pool), 'Hello', [], signal, undefined, publicStream(agent(pool).pool, 'chat'), { stage: 'chat', ...scope }, p.spec)
}
// The result line comes first, then more output than the app accepts.
const flood = (row) => `note()
process.stdout.write(${JSON.stringify(line(row))})
const more = JSON.stringify({ type: 'padding', pad: 'x'.repeat(1_000_000) }) + '\\n'
for (let i = 0; i < 13; i++) process.stdout.write(more)
setInterval(() => {}, 1000)`

test('the output cap does not throw away a finished chat answer; other stages are unchanged', async (t) => {
  const out = await turn(t, 'opus', flood(result('Under the cap.')))
  assert.equal(out.text, 'Under the cap.')
  assert.equal(out.usage.total, 48)
  await assert.rejects(turn(t, 'opus', flood(result('Under the cap.')), { stage: 'final' }), (e) => {
    assert.equal(e.finished, undefined)
    return e.code === 'size'
  })
})

test('only the line that closes an answer counts as a result', async (t) => {
  const limit = 2500
  const google = { event: 'result', result: { status: 'SUCCESS', response: 'Done.', usage: { input_tokens: 5, output_tokens: 2 } } }
  assert.equal((await turn(t, 'neon', talk(google), { limit })).text, 'Done.')
  // A failed result leaves its usage and no text.
  await assert.rejects(turn(t, 'opus', talk(init, result('Broken', { is_error: true })), { limit }), (e) => {
    assert.equal(e.usage.total, 48)
    assert.equal(e.finished, undefined)
    return e.code === 'timeout'
  })
  // A new turn began after the result, so it was not the last one.
  await assert.rejects(turn(t, 'opus', talk(init, result('First.'), init), { limit }), (e) => {
    assert.equal(e.usage, undefined)
    return e.code === 'timeout'
  })
  // A line that was cut in the middle.
  const half = `note()\nprocess.stdout.write(${JSON.stringify(line(init) + line(result('Cut.')).slice(0, -20))})\nsetInterval(() => {}, 1000)`
  await assert.rejects(turn(t, 'opus', half, { limit }), (e) => e.code === 'timeout' && !e.usage && !e.finished)
})

const read = (...texts) => {
  const r = publicStream('claude', 'chat')
  for (const text of texts) r.feed(line(piece(text)))
  return r
}
test('text that looks private is not kept, wherever it stood', () => {
  assert.equal(read('A normal reply ').kept(), 'A normal reply')
  assert.equal(read('Use password: hunter2 for it ').kept(), '')
  assert.equal(read('Use pass', 'word: hunter2 for it ').kept(), '')
  assert.equal(read('-----BEGIN KEY----- ' + 'abc '.repeat(20000)).kept(), '')
  assert.equal(read('abc '.repeat(20000), '<think>hm</think> ', 'abc '.repeat(20000)).kept(), '')
  assert.doesNotMatch(read('The token is sk-abcdefghijklmnopqrstuvwx and more ').kept(), /abcdefgh/)
  const other = publicStream('claude', 'final')
  other.feed(line(piece('{"answer":"Half ')))
  assert.equal(other.kept(), '')
  // The live view still shows the first part and stops there.
  const long = read('first ', 'mid '.repeat(20000), 'last word ')
  assert.match(long.view().answer, /^first mid/)
  assert.ok(long.kept().endsWith('last word'))
  assert.ok(long.kept().length <= 8000)
})
test('the last word is left out only while it is being written', () => {
  const kept = (pool, ...rows) => {
    const r = publicStream(pool, 'chat')
    for (const row of rows) r.feed(line(row))
    return r.kept()
  }
  const codex = (text) => ({ type: 'item.completed', item: { type: 'agent_message', text } })
  const said = (text) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } })
  for (const text of ['The answer is 42.', '42']) {
    assert.equal(kept('codex', codex(text)), text)
    assert.equal(kept('claude', said(text)), text)
    assert.equal(kept('claude', piece(text), { type: 'stream_event', event: { type: 'content_block_stop' } }), text)
  }
  assert.equal(kept('claude', piece('The answer is 42.')), 'The answer is')
  assert.equal(kept('claude', said('Whole one. '), piece('Then ha')), 'Whole one. Then')
  assert.equal(kept('codex', codex('My password: hunter2')), '')
})
test('Cursor repeats each message once it is complete, and the text holds it once', () => {
  const said = (text) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } })
  const tool = { type: 'tool_call', subtype: 'started', tool_call: { readToolCall: {} } }
  const both = 'I will look first. The answer is here.'
  const read = (...rows) => {
    const r = publicStream('cursor', 'chat')
    for (const row of rows) r.feed(line(row))
    assert.equal(r.view().answer, r.kept())
    return r.kept()
  }
  const first = [said('I will look '), said('first. '), said('I will look first. ')]
  const second = [said('The answer '), said('is here. '), said('The answer is here. ')]
  assert.equal(read(...first, tool, ...second), both)
  assert.equal(read(...first, ...second), both)
  // Without the closing row of the first message, or with the closing row sent twice.
  assert.equal(read(...first.slice(0, 2), tool, ...second), both)
  assert.equal(read(...first, tool, ...second, second[2]), both)
  // The last row may also repeat everything.
  assert.equal(read(...first, tool, ...second.slice(0, 2), said(both + ' ')), both)
})
test('a refused text leaves the note that nothing could be kept', async (t) => {
  const { j } = await stopped(t, [init, piece('My password: hunter2 is here ')])
  assert.equal(j.unfinished.text, '')
  assert.doesNotMatch(JSON.stringify(j), /hunter2/)
})
test('a connection without live text says that nothing could be kept', async (t) => {
  const lang = language()
  t.after(() => setLanguage(lang))
  const { c, id, j } = await stopped(t, ['Plain text of Vibe'], { seat: 'mistral' })
  assert.equal(j.team[0].pool, 'mistral')
  assert.equal(j.unfinished.text, '')
  assert.doesNotMatch(JSON.stringify(j), /Plain text of Vibe/)
  const { run } = await c.dispatch('cliLog', { id })
  setLanguage('en')
  assert.equal(lineLabel(consoleRows(run).find((r) => r.type === 'unfinished')), 'Not finished · No partial text could be kept.')
})

test('a direct CLI message still ends as before', async (t) => {
  const { c, seen } = rig(t, talk(init, piece('Half here ')))
  const a = c.roster(c.project()).find((x) => x.id === 'opus')
  const body = { projectId: c.current, mode: 'live', seat: 'opus', request: 'Hello', model: a.model, effort: a.effort }
  const id = await c.dispatch('cliSend', body)
  assert.ok(await until(() => seen.text.endsWith('\n')))
  c.command({ id, op: 'pause' })
  const j = await finish(c, id)
  assert.equal(j.status, 'paused')
  assert.equal(j.unfinished.text, 'Half here')
  assert.equal(j.used, 1)
  assert.equal(exhaustedCLI(j), true)
  assert.throws(() => c.command({ id, op: 'resume' }))
  const next = await c.dispatch('cliSend', { ...body, request: 'Again' })
  assert.equal((await finish(c, next)).final.answer, 'Second answer')
  assert.doesNotMatch(seen.prompts[1], /Half here/)
})

test('a smart chat that ran out of calls reports the kept text to the inbox', async (t) => {
  const c = office(t, {
    connections: access(),
    turn: async (req) => {
      req.reader.feed(line(piece('Half text here ')))
      throw new OfficeError('timeout', 'Too long')
    },
  })
  c.updateProject({ mode: 'live', smart: true, members: ['opus', 'sol'], boss: 'opus', rules: { apiRouting: 'off', autoHandoff: true } })
  const id = c.newRun({ request: 'Hello', via: 'inbox' })
  const j = await finish(c, id)
  assert.equal(j.status, 'limit')
  assert.deepEqual(resultFor('a', c.inboxJob(id)), { ok: true, job: 'a', stage: 'limit', unfinished: 'Half text here' })
})

test('a helper that holds the temporary folder a little longer does not cost the answer', async (t) => {
  const body = `note()
spawn(process.execPath, ['-e', 'setTimeout(() => {}, 250)'], { detached: true, stdio: 'ignore' }).unref()
process.stdout.write(${JSON.stringify(line(init) + line(result('Still delivered.')))})`
  assert.equal((await turn(t, 'opus', body)).text, 'Still delivered.')
})

test('a stopped team step keeps nothing', async (t) => {
  const { c, seen } = rig(t, talk(init, piece('{"summary":"x","answer":"Half here ')), { seat: 'opus' })
  c.updateProject({ direct: false, members: ['opus', 'sol', 'neon'], boss: 'opus' })
  const id = c.newRun({ request: 'Build a page' })
  assert.ok(await until(() => seen.text.endsWith('\n')))
  c.command({ id, op: 'cancel' })
  const j = await finish(c, id)
  assert.equal(j.status, 'cancelled')
  assert.equal('unfinished' in j, false)
})

test('the inbox result keeps the answer empty and carries the text beside it', async (t) => {
  const { c, id } = await stopped(t, [init, piece('Half here ')])
  assert.deepEqual(resultFor('a', c.inboxJob(id)), { ok: true, job: 'a', stage: 'cancelled', answer: '', unfinished: 'Half here' })
  const cut = 'x'.repeat(INBOX.answer + 5)
  assert.equal(resultFor('a', { status: 'paused', answer: '', unfinished: cut }).unfinished.length, INBOX.answer)
  assert.equal(resultFor('a', { status: 'paused', answer: '', unfinished: cut }).answer, undefined)
  for (const job of [
    { status: 'review', answer: 'Real', unfinished: 'Half' },
    { status: 'running', answer: '', unfinished: 'Half' },
    { status: 'cancelled', answer: '', unfinished: '' },
  ])
    assert.equal('unfinished' in resultFor('a', job), false)

  const dir = path.join(temp(t), 'inbox')
  let job = { status: 'queued', answer: '' }
  const box = () =>
    new Inbox({
      dir,
      schedule: () => ({}),
      cancel: () => {},
      watch: () => ({ on() {}, close() {} }),
      settle: 0,
      dispatch: () => ({ job: 'job-1', stage: 'queued' }),
      lookup: () => job,
    })
  const first = box()
  t.after(() => first.stop())
  first.start()
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify({ project: 'p1', request: 'Do it' }))
  await first.step()
  const file = path.join(dir, 'result', 'a.json')
  const saved = () => JSON.parse(fs.readFileSync(file, 'utf8'))
  job = { status: 'paused', answer: '', unfinished: 'Half' }
  first.refresh()
  assert.equal(saved().unfinished, 'Half')
  first.stop()
  // After a restart an unchanged result is not written again.
  const again = box()
  t.after(() => again.stop())
  again.start()
  const at = fs.statSync(file).mtimeMs
  let writes = 0
  const write = again.writeResult.bind(again)
  again.writeResult = (...a) => (writes++, write(...a))
  again.refresh()
  assert.equal(writes, 0)
  assert.equal(fs.statSync(file).mtimeMs, at)
  job = { status: 'review', answer: 'Real', unfinished: '' }
  again.refresh()
  assert.deepEqual([saved().answer, saved().unfinished], ['Real', undefined])
})

test('agy is also found in the two folders of its own installer, after PATH', (t) => {
  const root = temp(t)
  const exe = 'agy' + (process.platform === 'win32' ? '.exe' : '')
  const put = (...parts) => {
    const dir = path.join(root, ...parts)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, exe), '')
    return path.join(dir, exe)
  }
  const old = {}
  for (const [k, v] of Object.entries({
    PATH: path.join(root, 'path'),
    LOCALAPPDATA: path.join(root, 'local'),
    USERPROFILE: path.join(root, 'home'),
    HOME: path.join(root, 'home'),
  })) {
    old[k] = process.env[k]
    process.env[k] = v
  }
  t.after(() => {
    for (const [k, v] of Object.entries(old)) v === undefined ? delete process.env[k] : (process.env[k] = v)
  })
  assert.equal(which('agy'), null)
  const home = put('home', '.local', 'bin')
  assert.equal(which('agy').bin, home)
  const local = put('local', 'agy', 'bin')
  assert.equal(which('agy').bin, local)
  const first = put('path')
  assert.deepEqual(which('agy'), { bin: first, baseArgs: [] })
  // Only this program is looked up there.
  fs.renameSync(home, home.replace('agy', 'vibe'))
  assert.equal(which('vibe'), null)
  delete process.env.LOCALAPPDATA
  fs.rmSync(first)
  assert.equal(which('agy'), null)
})
