import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { buildSync } from 'esbuild'
import { providers } from '../lib/catalog.mjs'
import { OfficeError } from '../lib/capacity.mjs'
import { draftKey, transitionChatDraft } from '../lib/drafts.mjs'
import { followInboxJob, terminalChoice } from '../lib/console.mjs'
import { office, finish, temp, fixture } from './helpers.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const officeRoot = path.resolve(here, '..')

test('inboxRun with seat updates selected job, consoleTurns, cliLog, personLog and notifications without breaking cliSend or switching projects', async (t) => {
  const started = Promise.withResolvers()
  const release = Promise.withResolvers()
  let notifications = 0
  let hold = false
  const c = office(t, {
    changed: () => notifications++,
    turn: async (req) => {
      if (hold) {
        hold = false
        started.resolve()
        await release.promise
      }
      return { text: 'Inbox reply for ' + req.agent.id, usage: { in: 12, out: 8 } }
    },
  })
  const projectA = c.add(temp(t), 'Inbox Live')
  const projectB = c.add(temp(t), 'Other Open')
  await c.dispatch('select', { project: projectA })
  const seat = c.roster(c.project(projectA)).find((a) => a.enabled && providers[a.pool]?.cli)
  assert.ok(seat)

  // Seed an older selected job on projectA so we prove inboxRun replaces it and does not snap back.
  const prior = await finish(c, c.newRun({ request: 'Earlier project job', rehearseLimit: false }))
  assert.equal(c.state().job.id, prior.id)

  const beforeNotify = notifications
  hold = true
  const { job: inboxId } = c.inboxRun({
    project: projectA,
    request: 'Live inbox seat prompt',
    seat: seat.id,
    from: 'Fable',
  })
  try {
    await started.promise
    assert.ok(notifications > beforeNotify, 'change notification must fire for inbox runs')
    assert.equal(c.current, projectA)
    const liveState = c.state()
    assert.equal(liveState.job.id, inboxId, 'Chat must see the running inbox seat job immediately')
    assert.equal(liveState.job.via, 'inbox')
    assert.equal(liveState.job.from, 'Fable')
    assert.equal(liveState.job.consoleSeat, seat.id)
    assert.deepEqual(liveState.cliWork, { id: inboxId, agent: seat.id, mode: 'demo' })
    const workRow = liveState.work.find((w) => w.id === inboxId)
    assert.equal(workRow?.via, 'inbox')
    assert.equal(workRow?.from, 'Fable')

    const turnRow = c.repo.db.prepare('SELECT job, project, seat FROM consoleTurns WHERE job=?').get(inboxId)
    assert.deepEqual({ ...turnRow }, { job: inboxId, project: projectA, seat: seat.id })

    const cliDuring = await c.dispatch('cliLog', { projectId: projectA })
    assert.equal(cliDuring.run.id, inboxId)
    assert.equal(cliDuring.run.via, 'inbox')
    assert.equal(cliDuring.run.from, 'Fable')
    assert.ok(cliDuring.run.rows.some((r) => r.type === 'note' && /Fable/.test(r.text)))

    const personDuring = await c.dispatch('personLog', { projectId: projectA, seat: seat.id })
    assert.equal(personDuring.run.id, inboxId)
    assert.equal(personDuring.run.via, 'inbox')
    assert.equal(personDuring.run.from, 'Fable')
  } finally {
    release.resolve()
  }

  const completed = await finish(c, inboxId)
  assert.equal(completed.status, 'done')
  assert.equal(c.state().job.id, inboxId, 'Chat must stay on the inbox seat job after completion')
  assert.equal(c.state().cliWork, null)

  // CLI tab and worker feed in auto-follow mode stay on the completed inbox job instead of snapping back to prior.
  const cliAfter = await c.dispatch('cliLog', { projectId: projectA })
  assert.equal(cliAfter.run.id, inboxId)
  assert.equal(cliAfter.run.via, 'inbox')
  assert.equal(cliAfter.run.from, 'Fable')
  assert.equal(cliAfter.heads.find((h) => h.seat === seat.id)?.job, inboxId)

  const personAfter = await c.dispatch('personLog', { projectId: projectA, seat: seat.id })
  assert.equal(personAfter.run.id, inboxId)
  assert.equal(personAfter.run.via, 'inbox')
  assert.equal(personAfter.run.from, 'Fable')

  // Manual cliSend keeps its existing contract: it does NOT replace home.selected.
  const manualId = await c.dispatch('cliSend', {
    projectId: projectA,
    mode: c.project(projectA).mode,
    seat: seat.id,
    pool: seat.pool,
    model: seat.model,
    effort: seat.effort,
    request: 'Manual CLI message',
  })
  await finish(c, manualId)
  assert.equal(c.state().job.id, inboxId, 'manual cliSend must preserve the selected chat job')

  // When the owner has another project open, inboxRun must NOT switch projects or disturb the open project.
  await c.dispatch('select', { project: projectB })
  assert.equal(c.current, projectB)
  assert.equal(c.state().job, null)
  const { job: backgroundInbox } = c.inboxRun({
    project: projectA,
    request: 'Background project inbox',
    seat: seat.id,
    from: 'Fable',
  })
  await c.tasks.get(backgroundInbox)?.done
  assert.equal(c.getJob(backgroundInbox, projectA).status, 'done')
  assert.equal(c.current, projectB, 'open project must never be switched by inboxRun')
  assert.equal(c.state().job, null)
  await c.dispatch('select', { project: projectA })
  assert.equal(c.state().job.id, backgroundInbox, 'opening the target project shows its latest inbox job')
})

test('queued inbox seat job behind a running job is visible in state(), cliLog and personLog', async (t) => {
  const started = Promise.withResolvers()
  const release = Promise.withResolvers()
  let first = true
  const c = office(t, {
    turn: async (req) => {
      if (first) {
        first = false
        started.resolve()
        await release.promise
      }
      return fixture(req)
    },
  })
  const projectId = c.add(temp(t), 'Queued Seat')
  const seat = c.roster(c.project(projectId)).find((a) => a.enabled && providers[a.pool]?.cli && a.id !== c.project(projectId).boss)
  assert.ok(seat)
  c.updateProject({ direct: true })
  const blocking = c.newRun({ request: 'Blocking job', rehearseLimit: false })
  try {
    await started.promise
    const { job: queuedInbox } = c.inboxRun({
      project: projectId,
      request: 'Queued inbox task',
      seat: seat.id,
      from: 'Fable',
    })
    assert.equal(c.getJob(queuedInbox).status, 'queued')
    assert.equal(c.state().job.id, queuedInbox)
    const pLog = await c.dispatch('personLog', { projectId, seat: seat.id })
    assert.equal(pLog.run.id, queuedInbox)
    assert.equal(pLog.run.via, 'inbox')
    assert.equal(pLog.run.from, 'Fable')
  } finally {
    release.resolve()
  }
  await finish(c, blocking)
  const queuedJobId = c.project(projectId).selected
  await finish(c, queuedJobId)
  assert.equal(c.getJob(queuedJobId).status, 'done')
})

test('workItems keeps inbox via/from metadata after jobs settle into review or blocked, while non-inbox rows stay clean', async (t) => {
  let failNext = false
  const c = office(t, {
    turn: async (req) => {
      if (failNext) throw new OfficeError('provider', 'offline')
      return fixture(req)
    },
  })
  const projectId = c.add(temp(t), 'Queue Badges')
  const manual = await finish(c, c.newRun({ request: 'Normal team job', rehearseLimit: false }))
  assert.equal(manual.status, 'review')
  const { job: reviewInbox } = c.inboxRun({ project: projectId, request: 'Inbox team job', from: 'Fable' })
  const reviewed = await finish(c, reviewInbox)
  assert.equal(reviewed.status, 'review')

  c.updateProject({ mode: 'live' })
  failNext = true
  const seat = c.roster(c.project(projectId)).find((a) => a.enabled && providers[a.pool]?.cli)
  const { job: blockedInbox } = c.inboxRun({
    project: projectId,
    request: 'Inbox blocked job',
    seat: seat.id,
    from: 'Fable',
  })
  const blocked = await finish(c, blockedInbox)
  assert.equal(blocked.status, 'blocked')

  const work = c.state().work
  const manualRow = work.find((w) => w.id === manual.id)
  const reviewRow = work.find((w) => w.id === reviewInbox)
  const blockedRow = work.find((w) => w.id === blockedInbox)
  assert.equal('via' in manualRow, false)
  assert.equal('from' in manualRow, false)
  assert.equal(reviewRow.via, 'inbox')
  assert.equal(reviewRow.from, 'Fable')
  assert.equal(blockedRow.via, 'inbox')
  assert.equal(blockedRow.from, 'Fable')
})

test('transitionChatDraft keeps the owner draft intact when an inbox job arrives and isolates manual switches', () => {
  const drafts = new Map()
  const oldKey = draftKey('p1', 'old-job')
  const inboxKey = draftKey('p1', 'inbox-1')
  const manualKey = draftKey('p1', 'manual-2')
  const current = {
    text: 'Sahibin yazmakta olduğu metin',
    photos: [{ name: 'a.png', data: 'data:image/png;base64,AA' }],
    names: ['README.md'],
    linked: true,
    skipNotes: true,
  }

  // Inbox job arrives while the owner is typing: preserve text & attachments, unlink from inbox job.
  const carried = transitionChatDraft(drafts, oldKey, inboxKey, current, { id: 'inbox-1', via: 'inbox' })
  assert.equal(carried.text, current.text)
  assert.deepEqual(carried.photos, current.photos)
  assert.deepEqual(carried.names, current.names)
  assert.equal(carried.skipNotes, true)
  assert.equal(carried.linked, false)
  assert.equal(drafts.has(oldKey), false)
  assert.equal(drafts.get(inboxKey).text, current.text)

  // Manual switch to another job stores the current draft on inboxKey and opens a fresh draft for manualKey.
  const manual = transitionChatDraft(drafts, inboxKey, manualKey, carried, { id: 'manual-2' })
  assert.equal(manual.text, '')
  assert.deepEqual(manual.photos, [])
  assert.deepEqual(manual.names, [])
  assert.equal(manual.linked, true)
  assert.equal(drafts.get(inboxKey).text, current.text)

  // Switching manually back to an older inbox job that already has its own draft restores that saved draft.
  const back = transitionChatDraft(
    drafts,
    manualKey,
    inboxKey,
    { text: 'Other draft', photos: [], names: [], linked: true, skipNotes: false },
    { id: 'inbox-1', via: 'inbox' },
  )
  assert.equal(back.text, current.text)
  assert.equal(drafts.get(manualKey).text, 'Other draft')
})

test('followInboxJob and terminalChoice break stale pinned CLI views once per new inbox job', () => {
  // Stale pinned view from a prior cliSend is unaffected by non-inbox jobs.
  let state = followInboxJob('', { id: 'old-job' })
  assert.deepEqual(state, { seen: '', follow: false })
  assert.equal(
    terminalChoice({ view: 'old-cli', active: { job: 'old-job' }, job: { id: 'old-job' }, choices: [] }),
    'old-cli',
  )

  // New inbox job breaks the stale pin once and switches Terminal to auto-follow.
  state = followInboxJob(state.seen, { id: 'inbox-1', via: 'inbox' })
  assert.deepEqual(state, { seen: 'inbox-1', follow: true })
  const viewAfterFollow = ''
  assert.equal(
    terminalChoice({ view: viewAfterFollow, active: { job: 'inbox-1' }, job: { id: 'inbox-1' }, choices: [] }),
    'inbox-1',
  )
  // After inbox-1 finishes (active becomes null), auto-follow stays on inbox-1 via job.id.
  assert.equal(
    terminalChoice({ view: viewAfterFollow, active: null, job: { id: 'inbox-1' }, choices: [{ id: 'old-cli' }] }),
    'inbox-1',
  )

  // If the owner later picks an older job manually while inbox-1 is still selected, do not yank them back.
  state = followInboxJob(state.seen, { id: 'inbox-1', via: 'inbox' })
  assert.deepEqual(state, { seen: 'inbox-1', follow: false })
  assert.equal(
    terminalChoice({ view: 'old-cli', active: null, job: { id: 'inbox-1' }, choices: [] }),
    'old-cli',
  )

  // A second inbox job triggers auto-follow again.
  state = followInboxJob(state.seen, { id: 'inbox-2', via: 'inbox' })
  assert.deepEqual(state, { seen: 'inbox-2', follow: true })
})

test('Chat, OfficeQueue, Terminal and PersonFeed render inbox badges cleanly and keep composer drafts', async (t) => {
  const dir = temp(t)
  const stub = path.join(dir, 'stage-stub.mjs')
  fs.writeFileSync(
    stub,
    'export const tones = Array.from({ length: 12 }, () => "#64d5af"); export function paintPortrait() {} export class PixelStage { dispose() {} setActors() {} setRoster() {} clear() {} fit() {} play() {} }\n',
  )
  const source = `import { renderToStaticMarkup } from 'react-dom/server'
import { AppContext } from './renderer/common.jsx'
import { Chat } from './renderer/chat.jsx'
import { OfficeQueue } from './renderer/queue.jsx'
import { setLanguage } from './lib/i18n.mjs'
const noop = () => {}
export function render(which, s, { ui = 'tr', drafts = new Map() } = {}) {
  const lang = setLanguage(ui)
  const p = s.projects.find((x) => x.id === s.current)
  const ctx = {
    s: { ...s, general: { ...s.general, ui: lang } },
    p,
    j: s.job,
    now: Date.now(),
    open: noop,
    close: noop,
    dismiss: noop,
    go: noop,
    choose: noop,
    act: noop,
    api: noop,
    safe: noop,
    painted: noop,
    toast: noop,
    setChat: noop,
    setRail: noop,
    setWide: noop,
    analyze: noop,
    tab: 'office',
    chat: true,
    rail: true,
    drafts,
    skipDecision: {},
    setSkipDecision: noop,
    analysisMemory: { current: {} },
  }
  return renderToStaticMarkup(
    <AppContext.Provider value={ctx}>
      {which === 'chat' ? <Chat /> : <OfficeQueue />}
    </AppContext.Provider>,
  )
}
`
  const outfile = path.join(dir, 'render.cjs')
  buildSync({
    stdin: { contents: source, resolveDir: officeRoot, loader: 'jsx' },
    format: 'cjs',
    platform: 'node',
    bundle: true,
    target: 'node24',
    outfile,
    alias: { 'pomo-stage': stub },
    loader: { '.css': 'empty' },
    jsx: 'automatic',
    external: ['./pdf.min.mjs'],
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const { render } = createRequire(import.meta.url)(outfile)

  const c = office(t)
  const projectId = c.add(temp(t), 'UI Inbox')
  const seat = c.roster(c.project(projectId)).find((a) => a.enabled && providers[a.pool]?.cli)
  const { job: seatInbox } = c.inboxRun({
    project: projectId,
    request: 'Check inbox UI visibility',
    seat: seat.id,
    from: 'Fable <ops>',
  })
  await finish(c, seatInbox)

  const drafts = new Map([[draftKey(projectId, seatInbox), { text: 'Unsent owner note', photos: [], names: [], linked: false }]])
  const chatTr = render('chat', c.state(), { ui: 'tr', drafts })
  assert.match(chatTr, /Gelen kutusu · Fable &lt;ops&gt;/)
  assert.doesNotMatch(chatTr, /<ops>/)
  assert.match(chatTr, /CLI/)
  assert.match(chatTr, /Unsent owner note/)

  const chatEn = render('chat', c.state(), { ui: 'en', drafts })
  assert.match(chatEn, /Inbox · Fable &lt;ops&gt;/)

  const { job: teamInbox } = c.inboxRun({ project: projectId, request: 'Team review inbox', from: 'Fable' })
  await finish(c, teamInbox)
  const queueTr = render('queue', c.state(), { ui: 'tr' })
  assert.match(queueTr, /Gelen kutusu · Fable/)
  const queueEn = render('queue', c.state(), { ui: 'en' })
  assert.match(queueEn, /Inbox · Fable/)

  // Verify renderer wiring for Terminal, PersonFeed and Chat key stability.
  const mainSrc = fs.readFileSync(path.join(officeRoot, 'renderer/main.jsx'), 'utf8')
  const consoleSrc = fs.readFileSync(path.join(officeRoot, 'renderer/console.jsx'), 'utf8')
  const personSrc = fs.readFileSync(path.join(officeRoot, 'renderer/person.jsx'), 'utf8')
  assert.match(mainSrc, /<Chat key=\{p\.id\} \/>/)
  assert.match(consoleSrc, /followInboxJob\(/)
  assert.match(consoleSrc, /run\.via === 'inbox'/)
  assert.match(personSrc, /followInboxJob\(/)
  assert.match(personSrc, /run\?\.via === 'inbox'/)
})
