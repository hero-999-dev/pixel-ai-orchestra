import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { DatabaseSync } from 'node:sqlite'
import { temp, office, fixture, access, windowOf, snap, finish, testImage, program } from './helpers.mjs'
import { OfficeError, normalizeSnapshot } from '../lib/capacity.mjs'
import { tally, readReply } from '../lib/protocol.mjs'
import { estimateCalls } from '../lib/catalog.mjs'
import { createJob } from '../lib/workflow.mjs'
import { cliTurn } from '../lib/runner.mjs'
async function waitFor(fn, timeout = 6000) {
  const limit = Date.now() + timeout
  while (!fn() && Date.now() < limit) await delay(15)
  assert.ok(fn(), 'timeout')
}
test('real workflow transport injected: plan, five branches, two critiques and replies, independent votes, one final and an independent quality audit', async (t) => {
  const seen = []
  const c = office(t, {
    turn: async (req) => {
      seen.push(req.call.stage)
      return fixture(req)
    },
  })
  c.updateProject({ mode: 'live' })
  const j = await finish(c, c.newRun({ request: 'Test the office' }))
  assert.equal(j.status, 'review')
  assert.equal(j.used, estimateCalls(j.rules))
  assert.equal(j.parts.length, 5)
  assert.equal(j.exchange.length, 4)
  assert.equal(j.ballots.length, 2)
  assert.equal(new Set(j.ballots.map((v) => v.agent)).size, 2)
  assert.ok(j.exchange.every((x) => x.agent !== x.to))
  assert.equal(j.final.agent, 'astra')
  assert.equal(j.events.filter((v) => v.type === 'meeting').length, 1)
  assert.equal(seen[0], 'plan')
  assert.deepEqual(seen.slice(-2), ['final', 'quality'])
  assert.notEqual(j.quality.agent, j.final.agent)
  assert.equal(j.quality.verdict, 'uncertain')
  assert.ok(j.files.some((f) => f.name.endsWith('html')))
  assert.ok(!c.state().job.files.some((f) => f.content || f.saved))
  assert.match(c.preview({ id: j.id, kind: 'report' }).text, /PIXEL AI ORCHESTRA/)
  assert.equal(c.preview({ id: j.id, file: j.files[0].id }).type, 'html')
  assert.throws(() => c.command({ id: j.id, op: 'accept' }), /kalite/)
  c.command({ id: j.id, op: 'accept', acknowledge: true })
  assert.equal(c.getJob(j.id).status, 'done')
  c.command({ id: j.id, op: 'reopen' })
  assert.equal(c.getJob(j.id).status, 'review')
})
test('real quota rejection hands off, preserving prior answers, then lets the original director deliver', async (t) => {
  let failed, packet
  const c = office(t, {
    turn: async (r) => {
      if (r.call.stage === 'branch' && r.call.index === 0) {
        if (!failed) {
          failed = r.agent
          throw new OfficeError('quota', 'quota', Date.now() + 120000)
        }
        packet = r.call.handover
      }
      return fixture(r)
    },
  })
  c.updateProject({ mode: 'live', rules: { parallel: 1 } })
  const j = await finish(c, c.newRun({ request: 'Handoff' }))
  assert.equal(j.status, 'review')
  assert.equal(j.used, 15)
  assert.notEqual(j.parts[0].agent, failed.id)
  assert.equal(packet.from, failed.id)
  assert.ok(packet.finished.includes('plan'))
  assert.ok(packet.package)
  assert.ok(j.events.some((e) => e.type === 'sleep' && e.until))
  assert.ok(j.events.some((e) => e.type === 'handoff' && e.from === failed.id))
  assert.equal(c.state().limits[failed.id].ready, false)
})
test('a job never contacts a known exhausted seat. A fresh worker gets handoff context', async (t) => {
  const actors = []
  const c = office(t, {
    snapshot: snap('google', windowOf(100)),
    turn: async (r) => {
      actors.push(r.agent.id)
      return fixture(r)
    },
  })
  c.updateProject({ mode: 'live' })
  const j = await finish(c, c.newRun({ request: 'Existing drain' }))
  assert.equal(j.status, 'review')
  assert.ok(!actors.includes('neon'))
  assert.ok(j.events.some((e) => e.type === 'handoff' && e.from === 'neon'))
})
test('failed manager switches to a supported seat before delivering an image', async (t) => {
  const connections = access()
  connections.codex.ready = false
  const c = office(t, {
    connections,
    turn: async (r) => {
      if (r.call.stage === 'plan') assert.equal(r.photos.length, 1)
      else assert.equal(r.photos.length, 0)
      return fixture(r)
    },
  })
  c.updateProject({ mode: 'live' })
  const j = await finish(c, c.newRun({ request: 'Describe photo', photos: [testImage] }))
  assert.equal(j.status, 'review')
  assert.equal(j.team.find((a) => a.id === j.manager).pool, 'claude')
  assert.equal(c.preview({ id: j.id, kind: 'image', index: 0 }).src, testImage.data)
  assert.doesNotMatch(JSON.stringify(c.state()), /iVBOR/)
})
test('a pause aborts active work and resumes only unanswered steps after reopening the database', async (t) => {
  const folder = temp(t)
  let calls = 0
  const c = office(t, {
    folder,
    turn: async (r) => {
      calls++
      if (r.call.stage === 'branch' && r.call.index === 1) await delay(9000, null, { signal: r.signal })
      return fixture(r)
    },
  })
  c.updateProject({ mode: 'live', rules: { parallel: 1 } })
  const id = c.newRun({ request: 'Pause' })
  await waitFor(() => calls === 3)
  c.command({ op: 'pause', id })
  const paused = await finish(c, id)
  assert.equal(paused.status, 'paused')
  assert.equal(paused.parts[0].status, 'done')
  assert.equal(paused.parts[1].status, 'queued')
  await c.close()
  const restarted = []
  const fresh = office(t, {
    folder,
    turn: async (r) => {
      restarted.push(r.call)
      return fixture(r)
    },
  })
  fresh.command({ op: 'resume', id })
  const j = await finish(fresh, id)
  assert.equal(j.status, 'review')
  assert.ok(!restarted.some((call) => call.stage === 'plan' || (call.stage === 'branch' && call.index === 0)))
  assert.equal(j.used, 15)
  assert.equal(fresh.book.calls.filter((x) => x.outcome === 'cancelled').length, 1)
})
test('crash recovery marks unfinished attempts interrupted, never silently repeats them', async (t) => {
  const folder = temp(t)
  const c = office(t, { folder })
  const p = c.project()
  const j = createJob({
    project: p,
    mode: 'live',
    boss: p.boss,
    team: c.roster(p),
    request: 'interrupted',
    rules: p.rules,
  })
  j.status = 'running'
  j.used = 1
  j.inflight.plan = { agent: j.boss }
  c.book.calls.push({
    run: j.id,
    id: j.id + '-1',
    at: Date.now(),
    project: p.id,
    thread: j.id,
    busy: true,
    agent: 'astra',
    mode: 'live',
    stage: 'plan',
    pool: 'codex',
  })
  c.repo.checkpoint(j, c.book)
  await c.close()
  const fresh = office(t, { folder })
  assert.equal(fresh.tasks.size, 0)
  assert.equal(fresh.getJob(j.id).status, 'paused')
  assert.deepEqual(fresh.getJob(j.id).inflight, {})
  assert.equal(fresh.ledger.attempts(j.id)[0].outcome, 'interrupted')
})
test('approved plan edits survive a restart and invalid fields do not commit', async (t) => {
  const folder = temp(t),
    c = office(t, { folder })
  c.updateProject({ rules: { reviewPlan: true } })
  const id = c.newRun({ request: 'Check', rehearseLimit: false })
  const p = await finish(c, id)
  assert.equal(p.status, 'planReview')
  assert.equal(p.used, 1)
  const bad = structuredClone(p.parts)
  bad[1].title = ''
  assert.throws(() => c.command({ id, op: 'resume', parts: bad }))
  await c.close()
  const fresh = office(t, { folder })
  const parts = fresh.getJob(id).parts
  parts[1].title = 'Revised plan unit'
  fresh.command({ id, op: 'resume', parts })
  const j = await finish(fresh, id)
  assert.equal(j.parts[1].title, 'Revised plan unit')
  assert.equal(j.used, 14)
  assert.equal(j.status, 'review')
})
test('the per-run ceiling stops admissions precisely even with five concurrent branches', async (t) => {
  const c = office(t)
  c.updateProject({ rules: { parallel: 5, maxCalls: 3 } })
  const id = c.newRun({ request: 'Cap', rehearseLimit: false })
  const j = await finish(c, id)
  assert.equal(j.status, 'limit')
  assert.equal(j.used, 3)
  assert.equal(j.parts.filter((p) => p.output).length, 2)
  assert.throws(() => c.command({ id, op: 'resume', extra: 0 }))
  c.command({ id, op: 'resume', extra: 20 })
  const end = await finish(c, id)
  assert.equal(end.status, 'review')
  assert.equal(end.used, 14)
})
test('a real quota reset wakes a queued single-model chat once, even across a restart', async (t) => {
  const folder = temp(t)
  const c = office(t, {
    folder,
    turn: async () => {
      throw new OfficeError('quota', 'wait', Date.now() + 1200)
    },
  })
  await c.dispatch('select', { project: 'chat' })
  c.updateProject({ mode: 'live', rules: { autoHandoff: false } })
  const id = c.newRun({ request: 'Resume at reset' })
  const j = await finish(c, id)
  assert.equal(j.status, 'waiting')
  assert.ok(j.wake)
  await c.close()
  let calls = 0
  const fresh = office(t, {
    folder,
    collect: async () => normalizeSnapshot(null),
    turn: async (r) => {
      calls++
      return fixture(r)
    },
  })
  await waitFor(() => fresh.getJob(id).status === 'done')
  assert.equal(calls, 1)
  assert.equal(fresh.getJob(id).used, 2)
  assert.equal(fresh.waiting.size, 0)
})
test('an explicit pause removes a quota timer', async (t) => {
  const c = office(t, {
    turn: async () => {
      throw new OfficeError('quota', 'wait', Date.now() + 240000)
    },
  })
  await c.dispatch('select', { project: 'chat' })
  c.updateProject({ mode: 'live', rules: { autoHandoff: false } })
  const id = c.newRun({ request: 'Stop the clock' })
  const j = await finish(c, id)
  assert.equal(j.status, 'waiting')
  c.command({ id, op: 'pause' })
  assert.equal(c.getJob(id).status, 'paused')
  assert.equal(c.waiting.size, 0)
  c.command({ id, op: 'cancel' })
  assert.equal(c.getJob(id).status, 'cancelled')
})
test('a project runs one task at a time and the controller respects the global concurrency bound', async (t) => {
  let active = 0,
    peak = 0,
    released = false
  const per = new Set()
  const c = office(t, {
    turn: async (r) => {
      const proj = r.job.projectId
      assert.ok(!per.has(proj))
      per.add(proj)
      active++
      peak = Math.max(peak, active)
      await waitFor(() => released)
      const result = await fixture(r)
      active--
      per.delete(proj)
      return result
    },
  })
  const ids = []
  for (let i = 0; i < 5; i++) {
    const p = c.add(null, 'Task ' + i)
    c.updateProject({ mode: 'live', direct: true })
    for (let n = 0; n < 2; n++) ids.push([p, c.newRun({ request: 'entry ' + n })])
  }
  assert.equal(c.tasks.size, 3)
  assert.equal(c.queue.length, 7)
  const [p, id] = ids.at(-1)
  c.command({ id, op: 'cancel' })
  assert.equal(c.getJob(id, p).status, 'cancelled')
  released = true
  await waitFor(() => c.tasks.size === 0 && c.queue.length === 0)
  assert.equal(peak, 3)
  assert.equal(ids.filter(([p, id]) => c.getJob(id, p).status === 'done').length, 9)
})
test('same-name directories and database project identifiers stay independent', async (t) => {
  const folder = temp(t)
  const c = office(t)
  const paths = ['one', 'two'].map((n) => path.join(folder, n, 'app'))
  for (const p of paths) fs.mkdirSync(p, { recursive: true })
  const a = c.add(paths[0]),
    id = c.newRun({ request: 'First', rehearseLimit: false })
  await finish(c, id)
  const b = c.add(paths[1])
  assert.notEqual(a, b)
  assert.equal(c.project().name, 'app')
  assert.throws(() => c.getJob(id))
  await assert.rejects(c.dispatch('run', { request: 'Wrong project', projectId: a }))
  assert.equal(c.add(paths[0]), a)
  assert.equal(c.state().job.request, 'First')
})
test('legacy import reads only project names and paths, leaves the original database unchanged', async (t) => {
  const root = temp(t),
    legacy = path.join(root, 'origin.sqlite')
  const db = new DatabaseSync(legacy)
  db.exec('CREATE TABLE projects(name TEXT,path TEXT,updated_at INTEGER,secret TEXT)')
  db.prepare('INSERT INTO projects VALUES(?,?,?,?)').run('Origin', root, 111, 'private history')
  db.close()
  const before = fs.readFileSync(legacy)
  const c = office(t, { legacy, folder: path.join(root, 'fresh') })
  assert.equal(c.project().name, 'Origin')
  assert.ok(c.projects.some((p) => p.kind === 'chat'))
  assert.ok(!JSON.stringify(c.state()).includes('private history'))
  assert.deepEqual(fs.readFileSync(legacy), before)
})
test('chat messages use one model by default, preserve history, and stay isolated across live vs demo modes', async (t) => {
  const seen = []
  const c = office(t, {
    turn: async (r) => {
      seen.push(r.prompt)
      return fixture(r)
    },
  })
  await c.dispatch('select', { project: 'chat' })
  const first = await finish(c, c.newRun({ request: 'first prompt' }))
  const next = await finish(c, c.newRun({ request: 'follow up', parent: first.id }))
  assert.ok(first.direct && first.used === 1)
  assert.equal(first.thread, next.thread)
  assert.equal(c.state().history.length, 1)
  assert.ok(seen[1].includes('first prompt'))
  c.updateProject({ mode: 'live' })
  const fresh = await finish(c, c.newRun({ request: 'third prompt', parent: next.id }))
  assert.equal(fresh.parent, '')
  assert.ok(!seen[2].includes('first prompt'))
})
test('locale is pinned for the whole run even if a user switches language mid-way', async (t) => {
  const prompts = []
  const c = office(t, {
    turn: async (r) => {
      prompts.push(r.prompt)
      return fixture(r)
    },
  })
  c.settings({ ui: 'en' })
  const id = c.newRun({ request: 'Please analyze the first release' })
  c.settings({ ui: 'tr' })
  const j = await finish(c, id)
  assert.ok(prompts.every((s) => s.includes('English')))
  assert.equal(j.language, 'en')
  assert.match(j.tally.description, /Combine/)
  assert.equal(c.state().general.ui, 'tr')
  assert.equal(c.state().projects[0].name, 'Çalışma masası')
  assert.ok(!j.events.some((e) => /[İıöşçüĞ]/.test(e.text)))
})
test('vote tally preserves ties and rejects invented choices', () => {
  const j = { parts: [{ title: 'A' }], ballots: [{ choice: 'combine' }, { choice: 'part1' }] }
  assert.equal(tally(j).decision, 'tie')
  assert.throws(
    () => readReply('{"choice":"fake","answer":"no"}', { stage: 'vote', choices: [{ id: 'combine' }] }, j),
    (e) => e.code === 'invalid',
  )
})
test('invalid manager output is retried on another seat without erasing measured usage', async (t) => {
  let count = 0
  const c = office(t, {
    turn: async (r) => (count++ ? fixture(r) : { text: 'not JSON', usage: { in: 200, out: 2 } }),
  })
  c.updateProject({ mode: 'live' })
  const j = await finish(c, c.newRun({ request: 'Try a different chair' }))
  assert.equal(j.status, 'review')
  const u = c.ledger.attempts(j.id)
  assert.equal(u[0].outcome, 'invalid')
  assert.equal(u[0].meter.total, 202)
  assert.notEqual(u[0].agent, u[1].agent)
  assert.equal(j.used, 15)
})
test('preview blocks live submissions and still admits rehearsal tasks', async (t) => {
  const c = office(t, { noLive: true })
  c.updateProject({ mode: 'live' })
  assert.throws(() => c.newRun({ request: 'Prohibited' }))
  assert.equal(c.book.calls.length, 0)
  c.updateProject({ mode: 'demo' })
  assert.equal((await finish(c, c.newRun({ request: 'Okay' }))).status, 'review')
})
// docs/karar-PAO-73A.md: the first Claude seat runs a fake program that is refused.
// Everything else, and every later Claude call, goes to the fixture and is counted.
const RESET = Math.floor(Date.now() / 1000) + 5 * 86400
const refusal = (extra = '') => `${extra}
note()
process.stdout.write(JSON.stringify({ type: 'system', subtype: 'init', tools: [] }) + '\\n')
process.stdout.write(JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: ${RESET}, rateLimitType: 'seven_day' } }) + '\\n')
process.exitCode = 1`
async function limited(t, body) {
  const dir = temp(t),
    fake = program(t, body),
    log = []
  const connections = access()
  connections.codex.ready = false
  const c = office(t, {
    connections,
    turn: async (req) => {
      const { stage } = req.call
      log.push({ stage, id: req.agent.id, pool: req.agent.pool, prompt: req.prompt })
      if (stage === 'final' && log.filter((x) => x.stage === 'final').length === 1)
        return cliTurn(
          req.agent,
          req.prompt,
          req.photos,
          req.signal,
          req.progress,
          req.reader,
          { reach: req.reach, root: req.root, stage, limit: req.limit },
          fake.spec,
        )
      if (stage === 'final') return { text: JSON.stringify({ summary: 's', answer: 'a', files: [] }) }
      if (stage === 'quality') return { text: JSON.stringify({ verdict: 'pass', answer: 'ok', checks: ['c'] }) }
      return fixture(req)
    },
  })
  c.add(dir)
  c.updateProject({ mode: 'live', smart: true })
  c.settings({ reachAll: 'full' })
  const id = c.newRun({ request: 'Yeni özellik ekle: sayaç' })
  const before = c.getJob(id).rules.maxCalls
  const j = await finish(c, id)
  assert.ok(fake.started())
  return { c, log, j, before }
}
const finals = (log) => log.filter((x) => x.stage === 'final')
function handedOver({ c, log, j, before }) {
  assert.equal(j.status, 'review', j.problem)
  assert.deepEqual(finals(log).map((x) => x.pool === 'claude'), [true, false])
  assert.equal(log.filter((x) => x.pool === 'claude').length, 1, 'the sleeping account is not asked again')
  assert.deepEqual(Object.keys(c.book.sleeps), ['live:claude'])
  assert.equal(c.book.sleeps['live:claude'].until, RESET * 1000)
  assert.equal(c.book.sleeps['live:claude'].estimated, false)
  const sleeps = j.events.filter((e) => e.type === 'sleep')
  assert.deepEqual(sleeps.map((e) => e.until), [RESET * 1000])
  assert.equal(j.events.filter((e) => e.type === 'handoff' && e.from === finals(log)[0].id).length, 1)
  assert.equal(j.rules.maxCalls, before + 1, 'the refused call is given back')
}
test('a limit the Claude CLI reports as an event rests the account until its reset, and the next seat finishes', async (t) => {
  const run = await limited(t, refusal())
  handedOver(run)
  assert.equal(run.j.files.length, 0)
  assert.doesNotMatch(finals(run.log)[1].prompt, /unfinishedFiles/)
})
test('the same limit after the program wrote a file marks it interrupted and tells the next seat', async (t) => {
  const run = await limited(t, refusal("fs.writeFileSync('half.mjs', 'export const half = 1\\n')"))
  handedOver(run)
  assert.equal(run.j.files.find((f) => f.name === 'half.mjs').interrupted, true)
  assert.match(finals(run.log)[1].prompt, /unfinishedFiles/)
  assert.match(finals(run.log)[1].prompt, /half\.mjs/)
})
