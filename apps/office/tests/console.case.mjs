import { test } from 'node:test'
import assert from 'node:assert/strict'
import { office, finish, fixture, temp, snap, windowOf } from './helpers.mjs'
import { runProcess } from '../lib/runner.mjs'
import { OfficeError } from '../lib/capacity.mjs'
import { consoleRows, lineLabel, processClock, duration } from '../lib/console.mjs'
import { setLanguage, language } from '../lib/i18n.mjs'
test('duration uses the interface locale and rounds at the minute boundary', (t) => {
  const lang = language()
  t.after(() => setLanguage(lang))
  setLanguage('tr')
  assert.equal(duration(116901), '1 dk 57 sn')
  assert.equal(duration(59949), '59,9 sn')
  assert.equal(duration(59999), '1 dk 00 sn')
  assert.equal(duration(119999), '2 dk 00 sn')
  setLanguage('en')
  assert.equal(duration(32253), '32.3 s')
  assert.equal(duration(116901), '1m 57s')
  assert.equal(duration(-700), '0.0 s')
})
test('terminal distinguishes quiet stdout from an exited process without guessing why', () => {
  const row = {
    phase: 'reading',
    started: 2000,
    firstOutput: 2500,
    lastOutput: 6000,
    at: 6000,
    timeout: 900000,
  }
  assert.deepEqual(processClock(row, 51000), { firstMs: 500, idle: 45000, remaining: 851000, quiet: true })
  assert.equal(processClock(row, 7000).quiet, false)
  assert.equal(processClock(row, 905000).remaining, 0)
  assert.equal(processClock({ ...row, phase: 'closed' }, 60000), null)
  assert.equal(processClock({ at: 2000 }, 2100).remaining, null)
})
const message = (c, seat = 'sol', more = {}) => {
  const a = c.roster(c.project()).find((a) => a.id === seat)
  return c.dispatch('cliSend', {
    projectId: c.current,
    mode: c.project().mode,
    seat,
    request: 'Hello!',
    model: a?.model,
    effort: a?.effort,
    ...more,
  })
}
test('only the project currently running a CLI message animates the right seat, never exposing the prompt on the floor', async (t) => {
  const opened = Promise.withResolvers(),
    complete = Promise.withResolvers()
  const c = office(t, {
    turn: async () => {
      opened.resolve()
      await complete.promise
      return { text: 'OK', usage: { in: 2, out: 1 } }
    },
  })
  const project = c.current
  const active = await message(c, 'sol', { request: 'private' })
  try {
    await opened.promise
    const state = c.state()
    assert.deepEqual(state.cliWork, { id: active, agent: 'sol', mode: 'demo' })
    assert.equal(state.job, null)
    c.add(null, 'Elsewhere')
    assert.equal(c.state().cliWork, null)
    await c.dispatch('select', { project })
    assert.equal(c.state().cliWork.id, active)
  } finally {
    complete.resolve()
  }
  await finish(c, active)
  assert.equal(c.state().cliWork, null)
})
test('console sends exactly one turn to its chosen seat and preserves the office composer, model, project, thread and budget', async (t) => {
  const seen = []
  const c = office(t, {
    turn: async (req) => {
      seen.push([req.agent.id, req.prompt])
      return { text: 'All good.', usage: { in: 11, out: 7 } }
    },
  })
  c.updateProject({ mode: 'live' })
  const saved = structuredClone(c.project())
  const id = await message(c)
  const j = await finish(c, id)
  assert.equal(j.status, 'done')
  assert.equal(j.consoleSeat, 'sol')
  assert.equal(j.used, 1)
  assert.equal(j.team.length, 1)
  assert.equal(j.team[0].id, 'sol')
  assert.equal(j.rules.maxCalls, 1)
  assert.equal(j.direct, true)
  assert.equal(j.rules.apiRouting, 'off')
  assert.equal(j.rules.autoHandoff, false)
  assert.deepEqual(c.project(), saved)
  const log = await c.dispatch('cliLog', { id })
  assert.equal(log.heads[0].job, id)
  assert.equal(log.heads[0].model, j.team[0].model)
  const rows = consoleRows(log.run)
  assert.deepEqual(rows.filter((v) => v.type === 'route').map((v) => v.label).length, 1)
  assert.equal(rows.find((v) => v.type === 'message').text, 'All good.')
  assert.match(lineLabel(rows.find((v) => v.type === 'result')), /18 token/)
  const second = await finish(c, await message(c, 'sol', { request: 'Follow up', parent: id }))
  assert.equal(second.thread, id)
  assert.equal(second.parent, id)
  assert.equal(seen.length, 2)
  assert.match(seen[1][1], /All good/)
  const usage = await c.dispatch('analytics', { mode: 'live', period: 'all', run: id })
  assert.equal(usage.total.calls, 1)
  assert.equal((await c.dispatch('cliLog', { id: second.id })).run.history.length, 1)
  assert.equal(c.ledger.attempts(id).length, 1)
})
test('voice, files, foreign prompts, wrong models, API seats and stale mode cannot be smuggled into console messages', async (t) => {
  const c = office(t)
  const original = c.current
  const j = await finish(c, await message(c, 'sol', { photos: [{ name: 'a' }], names: ['not-exposed.txt'] }))
  assert.equal(j.attachments.length + j.context.length, 0)
  assert.ok(j.direct)
  await assert.rejects(message(c, 'astra', { parent: j.id }))
  await assert.rejects(message(c, 'sol', { model: 'fake' }))
  await assert.rejects(message(c, 'sol', { effort: 'impossible' }))
  await assert.rejects(message(c, 'sol', { mode: 'live' }))
  await assert.rejects(message(c, 'apiOpen'))
  await assert.rejects(message(c, ''))
  await assert.rejects(c.dispatch('run', { parent: j.id, request: 'Must not leak' }))
  const other = c.add(null, 'Elsewhere')
  assert.notEqual(other, original)
  await assert.rejects(c.dispatch('cliLog', { id: j.id }))
  await assert.rejects(message(c, 'sol', { parent: j.id }))
  await assert.rejects(message(c, 'sol', { projectId: original }))
  assert.deepEqual(await c.dispatch('cliPulse', { id: j.id }), {})
  assert.deepEqual((await c.dispatch('cliLog')).heads, [])
  const second = await finish(c, await message(c))
  await c.dispatch('select', { project: original })
  const { heads, run } = await c.dispatch('cliLog')
  assert.equal(heads[0].job, j.id)
  assert.notEqual(run.id, second.id)
  c.updateProject({ mode: 'live' })
  assert.equal((await c.dispatch('cliLog')).heads.length, 0)
  await assert.rejects(message(c, 'sol', { parent: j.id }))
})
test('console output is explicit, old workflow events and real process summaries join the same ledger without exposing raw diagnostics', async (t) => {
  const c = office(t, {
    turn: async (req) => {
      req.progress({
        phase: 'reading',
        at: Date.now(),
        pid: 55,
        bytes: 1234,
        packets: 2,
        stdout: 'SECRET',
        args: ['NEVER'],
        stderr: 'PRIVATE',
      })
      req.progress({ phase: 'closed', at: Date.now(), pid: 55, bytes: 1300, packets: 3, code: 0 })
      return fixture(req)
    },
  })
  c.updateProject({ mode: 'live' })
  const id = await message(c, 'neon')
  const j = await finish(c, id)
  assert.equal(j.used, 1)
  const { run } = await c.dispatch('cliLog', { id })
  const proc = run.processes[run.attempts[0].id]
  assert.equal(proc.bytes, 1300)
  assert.equal(proc.pid, 55)
  assert.equal(proc.code, 0)
  assert.doesNotMatch(JSON.stringify(run), /SECRET|NEVER|PRIVATE|\\.env|sourceModel|cliCommand/)
  for (const row of run.rows) delete row.ticket
  assert.equal(consoleRows(run).filter((l) => l.type === 'route').length, 1)
})
test('console blocks an exhausted pool before use and a failed call cannot fall back to another seat', async (t) => {
  let seen = 0
  const c = office(t, {
    turn: async () => {
      seen++
      throw new OfficeError('provider', 'offline')
    },
  })
  c.updateProject({ mode: 'live' })
  c.snapshot = snap('codex', windowOf(100))
  await assert.rejects(message(c))
  assert.equal(seen, 0)
  const j = await finish(c, await message(c, 'neon'))
  assert.equal(j.used, 1)
  assert.equal(j.status, 'blocked')
  assert.equal(seen, 1)
  assert.throws(() => c.command({ id: j.id, op: 'resume', extra: 8, updateTeam: true }))
  assert.equal(c.ledger.attempts(j.id)[0].agent, 'neon')
})
test('console can queue behind a running job without injecting into its stdin or changing its owner', async (t) => {
  let release
  const barrier = new Promise((r) => {
    release = r
  })
  const calls = []
  const c = office(t, {
    turn: async (req) => {
      calls.push(req.agent.id)
      if (calls.length === 1) {
        req.progress({ phase: 'spawned', pid: 77, bytes: 0, packets: 0, at: Date.now() })
        await barrier
      }
      return { text: 'Public reply.' }
    },
  })
  c.updateProject({ mode: 'live', direct: true })
  const id = c.newRun({ request: 'Test conversation' })
  const other = await message(c, 'neon', { request: 'Independent' })
  assert.equal(c.project().selected, id)
  assert.deepEqual(calls, ['astra'])
  assert.equal(c.getJob(other).status, 'queued')
  assert.equal(Object.values(await c.dispatch('cliPulse', { id }))[0].pid, 77)
  release()
  await finish(c, id)
  const result = await finish(c, other)
  assert.equal(result.status, 'done')
  assert.deepEqual(calls, ['astra', 'neon'])
  assert.deepEqual(result.previous, null)
})
test('ephemeral local process signals contain byte counts, never stdin, paths, stdout, stderr or arguments', async (t) => {
  const pulses = []
  const r = await runProcess(
    process.execPath,
    ['-e', "process.stdout.write('PRIVATE');process.stderr.write('NEVER')"],
    {
      cwd: temp(t),
      input: 'NOT FOR LOGGING',
      progress: (x) => pulses.push(x),
    },
  )
  assert.equal(r.stdout, 'PRIVATE')
  assert.ok(pulses.some((v) => v.phase === 'spawned'))
  assert.equal(pulses.at(-1).code, 0)
  assert.equal(pulses.at(-1).bytes, 7)
  assert.ok(pulses.at(-1).firstOutput <= pulses.at(-1).lastOutput)
  assert.ok(pulses.at(-1).firstOutput > 0)
  assert.ok(pulses.at(-1).timeout > 0)
  assert.doesNotMatch(JSON.stringify(pulses), /PRIVATE|NEVER|LOGGING|node|Users/)
})
