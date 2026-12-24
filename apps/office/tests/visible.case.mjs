import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agent, office, finish, fixture, temp } from './helpers.mjs'
import { publicStream } from '../lib/visible.mjs'
import { personLog, personPulse } from '../lib/person.mjs'
import { cliCommand, cliResponse, runProcess } from '../lib/runner.mjs'
import { photoRoom } from '../lib/drafts.mjs'
const packet = (obj) => JSON.stringify(obj) + '\r\n'
const delta = (text, extra) => ({
  type: 'stream_event',
  event: { type: 'content_block_delta', delta: { type: 'text_delta', text, ...extra } },
})
const assistant = (text, more) => ({
  type: 'assistant',
  message: { role: 'assistant', content: [{ type: 'text', text }, ...(more || [])] },
})
test('model activity handles fragmented UTF-8 strings and only the visible root fields of a structured answer', () => {
  const r = publicStream('claude', 'final')
  const feed = (value) => {
    for (const c of packet(delta(value))) r.feed(c)
  }
  const inner = {
    summary: 'Kayıtları inceliyorum.',
    analysis: 'not for display',
    files: [{ answer: 'not for display', content: '{"answer":"not for display"}' }],
    answer: 'Kabul "önce" 🌱\nSonuç',
  }
  const wire = JSON.stringify(inner)
  feed(wire.slice(0, wire.indexOf('content') + 4))
  assert.equal(r.view().summary, inner.summary)
  assert.equal(r.view().activity, 'files')
  assert.equal(r.view().answer, '')
  feed(wire.slice(wire.indexOf('content') + 4, wire.indexOf('önce')))
  assert.equal(r.view().answer, 'Kabul')
  feed(wire.slice(wire.indexOf('önce')))
  assert.equal(r.view().answer, inner.answer)
  assert.equal(r.view().activity, '')
  assert.doesNotMatch(JSON.stringify(r.view()), /not for display/)
  assert.equal(r.view(), r.view())
  const x = publicStream('claude', 'branch')
  x.feed(packet(delta('{"answer":"Bir \\u0')))
  assert.equal(x.view().answer, 'Bir')
  x.feed(packet(delta('15fey geldi"}')))
  assert.equal(x.view().answer, 'Bir şey geldi')
})
test('stream ignores tool payloads, notes, thought blocks, hidden messages and unsupported channels', () => {
  const hidden = 'unlisted example '
  const checks = {
    claude: [
      { type: 'user', text: hidden },
      { type: 'result', result: hidden },
      {
        type: 'stream_event',
        event: { type: 'content_block_delta', delta: { type: 'thinking_delta', text: hidden } },
      },
      delta(hidden, { channel: 'analysis' }),
      { ...delta(hidden), parent_tool_use_id: 'another' },
      { ...assistant(hidden), role: 'user' },
      assistant('', [
        { type: 'tool_use', text: hidden },
        { type: 'thinking', text: hidden },
      ]),
    ],
    google: [
      ...['thought', 'reasoning', 'internal', 'hidden', 'is_thought', 'tool_call'].map((k) => ({
        event: 'step_update',
        step_update: { text_delta: hidden, [k]: true },
      })),
      ...['kind', 'type', 'role'].map((k) => ({
        event: 'step_update',
        step_update: { text_delta: hidden, [k]: 'THOUGHT' },
      })),
    ],
    cursor: [
      { type: 'thinking', text: hidden },
      assistant('', [
        { type: 'thinking', text: hidden },
        { type: 'text', internal: true, text: hidden },
      ]),
    ],
    codex: [
      { type: 'item.completed', item: { type: 'reasoning', text: hidden } },
      { type: 'item.completed', item: { type: 'agent_message', text: hidden, phase: 'analysis' } },
    ],
    mistral: [assistant(hidden), delta(hidden)],
  }
  for (const [pool, items] of Object.entries(checks)) {
    const r = publicStream(pool, 'chat')
    r.feed('stderr, not-json\n' + items.map(packet).join(''))
    assert.equal(r.view(), null, pool)
  }
  for (const str of [
    '<analysis>' + hidden,
    '<think>' + hidden,
    'apiKey=example ' + hidden,
    'Şifre: ' + hidden,
    '-----BEGIN PRIVATE KEY----- ' + hidden,
  ]) {
    const r = publicStream('claude', 'chat')
    for (const c of str) r.feed(packet(delta(c)))
    assert.equal(r.view(), null)
  }
  const r = publicStream('codex', 'chat')
  r.feed(packet({ type: 'item.started', item: { type: 'command_execution', command: hidden } }))
  assert.equal(r.view().activity, 'command_execution')
  assert.doesNotMatch(JSON.stringify(r.view()), /unlisted/)
  r.feed(packet({ type: 'item.completed', item: { type: 'command_execution', aggregated_output: hidden } }))
  assert.equal(r.view(), null)
})
test('Claude and Cursor streaming keep the original receipt and their terminal result independent', (t) => {
  for (const [id, pool, flag, usage, input] of [
    ['opus', 'claude', '--include-partial-messages', { input_tokens: 12, output_tokens: 8 }, 12],
    ['grok', 'cursor', '--stream-partial-output', { inputTokens: 16, outputTokens: 4 }, 16],
  ]) {
    const tdir = temp(t)
    const a = agent(id)
    const config = cliCommand(a, 'Hi', [], tdir, true)
    assert.ok(config.args.includes(flag) && config.args.includes('stream-json'))
    const r = publicStream(pool, 'chat')
    const begin = packet(pool === 'cursor' ? assistant('Public answer ') : delta('Public answer '))
    r.feed(begin)
    assert.equal(r.view().answer, 'Public answer')
    const end = packet({ type: 'result', result: 'Commit', usage })
    r.feed(end)
    const response = cliResponse(a, { stdout: begin + end, stderr: '', code: 0 }, tdir)
    assert.equal(response.text, 'Commit')
    assert.equal(response.usage.in, input)
    assert.equal(response.usage.total, 20)
  }
})
test('Google and Codex public messages are isolated from diagnostics. Cursor handles an identical accumulated packet', () => {
  const google = publicStream('google', 'chat')
  google.feed(
    packet({ event: 'step_update', step_update: { text_delta: 'Office response ', state: 'ACTIVE' } }),
  )
  assert.equal(google.view().answer, 'Office response')
  const codex = publicStream('codex', 'chat')
  codex.feed(
    packet({
      type: 'item.completed',
      item: { type: 'agent_message', text: 'Progress', phase: 'commentary' },
    }),
  )
  assert.equal(codex.view().summary, 'Progress')
  codex.feed(
    packet({
      type: 'item.completed',
      item: { type: 'agent_message', text: 'Result ', phase: 'final_answer' },
    }),
  )
  assert.equal(codex.view().answer, 'Result')
  const r = publicStream('cursor', 'chat')
  r.feed(packet(assistant('A partial ')) + packet(assistant('A partial line ')))
  assert.equal(r.view().answer, 'A partial line')
})
test('runner reads stdout only and a failed renderer cannot impact a CLI receipt', async (t) => {
  const cwd = temp(t)
  const stdout = packet(delta('Canlı bilgi '))
  const stderr = packet(delta('private example '))
  const args = [
    '-e',
    'process.stdout.write(' +
      JSON.stringify(stdout) +
      ');process.stderr.write(' +
      JSON.stringify(stderr) +
      ')',
  ]
  const r = publicStream('claude', 'chat')
  for (const reader of [
    r,
    {
      feed: () => {
        throw new Error('test')
      },
    },
  ]) {
    const res = await runProcess(process.execPath, args, { cwd, reader })
    assert.equal(res.stdout, stdout)
    assert.equal(res.code, 0)
  }
  assert.equal(r.view().answer, 'Canlı bilgi')
})
test('one project can run parallel calls without overlapping drafts, tickets, settings or private outputs', () => {
  const [a, b] = ['opus', 'sol'].map(agent)
  const job = {
    id: 'a',
    mode: 'live',
    projectId: 'p',
    team: [a, b],
    request: 'question',
    events: [
      { id: 1, type: 'route', actor: a.id, ticket: 'one', evidence: 'unlisted', stage: 'final' },
      {
        id: 2,
        type: 'message',
        actor: b.id,
        text: 'only second user',
        stage: 'branch',
        short: 'not displayed',
      },
      { id: 3, type: 'message', actor: b.id, to: a.id, text: 'to first user', stage: 'review' },
      { id: 4, type: 'meeting', participants: [b.id], text: 'second meeting' },
    ],
    inflight: { p: { ticket: 'one', agent: a.id }, q: { ticket: 'two', agent: b.id } },
    processes: { one: { phase: 'reading', pid: 42, bytes: 88 } },
  }
  const task = {
    j: job,
    c: new AbortController(),
    readers: new Map([
      ['one', { view: () => ({ answer: 'first' }) }],
      ['two', { view: () => ({ answer: 'second' }) }],
    ]),
  }
  const first = personPulse(task, a.id, 'p')
  assert.equal(first.length, 1)
  assert.equal(first[0].preview.answer, 'first')
  assert.equal(first[0].pid, undefined)
  assert.deepEqual(personPulse(task, b.id, 'other'), [])
  const run = personLog(job, a.id, [{ id: 'one', notesUsed: 3, meter: { total: 42 } }])
  assert.equal(run.rows.length, 3)
  assert.equal(run.rows[1].attempt.total, 42)
  assert.equal(run.rows[1].attempt.notes, 3)
  assert.equal(run.rows.at(-1).text, 'to first user')
  assert.doesNotMatch(JSON.stringify(run), /unlisted|second meeting|only second|not displayed/)
  task.c.abort()
  assert.deepEqual(personPulse(task, a.id, 'p'), [])
})
test('real controller keeps streams transient, reopens chat history and separates projects and modes', async (t) => {
  const gate = Promise.withResolvers(),
    started = Promise.withResolvers()
  const folder = temp(t)
  let calls = 0
  const c = office(t, {
    folder,
    turn: async (req) => {
      calls++
      if (calls === 1) {
        req.reader.feed(packet(delta('transient sample ')))
        req.progress({ phase: 'reading', at: Date.now(), bytes: 41, packets: 2 })
        started.resolve()
        await gate.promise
      }
      return { text: 'Committed ' + calls, usage: { in: 4, out: 8 } }
    },
  })
  c.updateProject({ mode: 'live', rules: { includeContext: true } })
  const projectId = c.current
  const a = c.roster(c.project()).find((a) => a.id === 'opus')
  const body = {
    seat: a.id,
    projectId,
    mode: 'live',
    model: a.model,
    effort: a.effort,
    request: 'Hello Office',
  }
  const id = await c.dispatch('cliSend', body)
  try {
    await started.promise
    const x = await c.dispatch('personLog', { projectId, seat: a.id })
    assert.equal(x.run.id, id)
    const [now] = await c.dispatch('personPulse', { id, projectId, seat: a.id })
    assert.equal(now.preview.answer, 'transient sample')
    assert.equal(now.bytes, 41)
    assert.doesNotMatch(
      JSON.stringify([c.state(), c.repo.load(id), x, await c.dispatch('cliPulse', { id, projectId })]),
      /transient sample/,
    )
    assert.deepEqual(await c.dispatch('personPulse', { id, projectId, seat: 'sol' }), [])
    c.add(null, 'Elsewhere')
    await assert.rejects(c.dispatch('personLog', { id, projectId, seat: a.id }))
    await assert.rejects(c.dispatch('personLog', { id, projectId: c.current, seat: a.id }))
    assert.deepEqual(await c.dispatch('personPulse', { id, projectId: c.current, seat: a.id }), [])
    await c.dispatch('select', { project: projectId })
  } finally {
    gate.resolve()
  }
  await finish(c, id)
  assert.deepEqual(await c.dispatch('personPulse', { id, projectId, seat: a.id }), [])
  const next = await c.dispatch('cliSend', { ...body, request: 'Next question', parent: id })
  await finish(c, next)
  const again = await c.dispatch('personLog', { projectId, seat: a.id })
  assert.equal(again.run.id, next)
  assert.equal(again.choices.length, 2)
  assert.deepEqual(
    again.run.rows.filter((x) => ['message', 'input'].includes(x.type)).map((x) => x.text),
    ['Hello Office', 'Committed 1', 'Next question', 'Committed 2'],
  )
  assert.doesNotMatch(JSON.stringify(again), /transient sample/)
  assert.equal(again.run.rows.find((x) => x.type === 'route').attempt.total, 12)
  c.updateProject({ mode: 'demo' })
  assert.equal((await c.dispatch('personLog', { projectId, seat: a.id })).run, undefined)
  c.updateProject({ mode: 'live' })
  await c.close()
  const other = office(t, { folder, turn: fixture })
  const restored = await other.dispatch('personLog', { projectId, seat: a.id })
  assert.equal(restored.run.id, next)
  assert.doesNotMatch(JSON.stringify(restored), /transient sample/)
})
test('adding a photo keeps unrelated model message drafts', () => {
  assert.ok(photoRoom(new Map([['tty', 'Unsent message']]), 'chat', [], [{ size: 5678 }]))
})
