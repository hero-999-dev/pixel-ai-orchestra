import { test } from 'node:test'
import assert from 'node:assert/strict'
import { office, fixture, finish, temp, agent, opts } from './helpers.mjs'
import { signals, buildProfiles, routeProfile, trackFor } from '../lib/performance.mjs'
import { rank } from '../lib/capacity.mjs'
import { rules } from '../lib/catalog.mjs'
import { memoryRefs, resolveNotes, selectedNotes } from '../lib/memory.mjs'
import { loadMemory } from '../lib/project-notes.mjs'
const callNote = (c, o) =>
  c.dispatch('memory', { projectId: c.current, version: loadMemory(c.repo, c.current).version, ...o })
const put = (c, text, opts) => callNote(c, { action: 'save', kind: 'decision', enabled: true, text, ...opts })
const live = (c, request, o) =>
  c.newRun({ projectId: c.current, useNotes: true, memoryVersion: c.state().memory.version, request, ...o })
const project = 'p'
const author = { ...agent('opus'), effort: 'medium' }
const checker = agent('vibeGlm')
const file = (id, route = author, opts = {}) => ({
  id,
  name: 'plan.js',
  from: route.id,
  stage: 'final',
  route,
  ...opts,
})
const job = {
  id: 'j',
  team: [author, checker],
  request: 'code please',
  final: { agent: author.id, route: author },
  files: [file(1, author, { applied: true })],
  test: { code: 0 },
  rating: 'useful',
  accepted: 32,
  status: 'done',
  quality: { agent: checker.id, checkedIds: [1], verdict: 'pass' },
}
test('Project memory survives reload. Only selected notes may reach a normal live turn', async (t) => {
  const prompts = []
  const folder = temp(t)
  const options = {
    folder,
    turn: async (req) => {
      prompts.push(req.prompt)
      return fixture(req)
    },
  }
  const c = office(t, options)
  const project = c.current
  c.updateProject({ mode: 'live', direct: true })
  assert.equal(c.state().memory.enabled, true)
  await callNote(c, { action: 'toggle', enabled: false })
  await put(c, 'Kullanıcı arabirimi için TURKUAZ_804 paleti')
  await put(c, 'Başka bir karar ALFA_551')
  await put(c, 'Short paragraphs ENGLISH_34', { kind: 'preference', pinned: true })
  await put(c, 'Kullanıcı arabirimi için GİZLİ_573', { enabled: false })
  const request = 'Kullanıcı arabirimi'
  await finish(c, live(c, request))
  assert.doesNotMatch(prompts.at(-1), /PROJECT_NOTE/)
  await callNote(c, { action: 'toggle', enabled: true })
  await finish(c, live(c, request, { useNotes: false }))
  assert.doesNotMatch(prompts.at(-1), /PROJECT_NOTE/)
  const j = await finish(c, live(c, request))
  assert.match(prompts.at(-1), /PROJECT_NOTE.*TURKUAZ_804/)
  assert.match(prompts.at(-1), /ENGLISH_34/)
  assert.doesNotMatch(prompts.at(-1), /GİZLİ_573|ALFA_551/)
  assert.equal(j.memoryStats.chosen, 2)
  assert.equal(j.memoryStats.uses, 2)
  assert.equal(j.memoryStats.calls, 1)
  const one = await finish(
    c,
    live(c, request, { previewNotes: [c.state().memory.notes.find((n) => n.kind === 'preference').id] }),
  )
  assert.equal(one.memoryStats.chosen, 1)
  assert.equal(one.memoryStats.uses, 1)
  assert.equal(one.memoryStats.calls, 1)
  assert.doesNotMatch(prompts.at(-1), /TURKUAZ_804/)
  assert.doesNotMatch(JSON.stringify(c.repo.load(j.id)), /TURKUAZ_804|ENGLISH_34/)
  assert.doesNotMatch(JSON.stringify(c.ledger.attempts(j.id)), /TURKUAZ_804/)
  const a = c.roster(c.project())[0]
  await finish(
    c,
    await c.dispatch('cliSend', {
      projectId: c.current,
      mode: 'live',
      seat: a.id,
      model: a.model,
      effort: a.effort,
      request,
    }),
  )
  assert.doesNotMatch(prompts.at(-1), /PROJECT_NOTE/)
  c.updateProject({ mode: 'demo' })
  await finish(c, live(c, request))
  assert.doesNotMatch(prompts.at(-1), /PROJECT_NOTE/)
  c.add(null, 'Other')
  assert.equal(c.state().memory.notes.length, 0)
  assert.doesNotMatch(JSON.stringify(c.state()), /TURKUAZ_804/)
  await assert.rejects(put(c, 'must not be saved', { projectId: project }))
  await c.dispatch('select', { project })
  await c.close()
  const d = office(t, options)
  assert.equal(d.current, project)
  assert.equal(d.state().memory.notes.length, 4)
  assert.equal(d.state().memory.enabled, true)
})
test('Memory is versioned, bounded and revocable after queuing', async (t) => {
  const c = office(t)
  c.updateProject({ mode: 'live', direct: true })
  await assert.rejects(put(c, 'api_key=SECRET_VALUE'))
  await assert.rejects(put(c, 'x'.repeat(701)))
  await assert.rejects(put(c, 'Text', { kind: 'unknown' }))
  await put(c, 'Guidance for canvas', { pinned: true })
  await assert.rejects(put(c, 'GUIDANCE   for canvas'))
  await callNote(c, { action: 'toggle', enabled: true })
  const initial = c.state().memory
  const ref = {
    noteRefs: memoryRefs(initial, c.current, 'canvas'),
    memoryEpoch: initial.epoch,
    mode: 'live',
    projectId: c.current,
  }
  assert.equal(resolveNotes(initial, ref).length, 1)
  await put(c, 'Change of guidance', { id: initial.notes[0].id })
  assert.equal(resolveNotes(c.state().memory, ref).length, 0)
  await assert.rejects(put(c, 'Stale', { version: initial.version }))
  assert.throws(() => live(c, 'canvas', { memoryVersion: initial.version }))
  const id = c.state().memory.notes[0].id
  const next = { ...ref, noteRefs: memoryRefs(c.state().memory, c.current, 'guidance') }
  await callNote(c, { action: 'toggle', enabled: false })
  await callNote(c, { action: 'toggle', enabled: true })
  assert.equal(resolveNotes(c.state().memory, next).length, 0)
  await callNote(c, { action: 'delete', id })
  assert.equal(c.state().memory.notes.length, 0)
})
test('Only opted-in preferences accompany unrelated new tasks and notes are never truncated', () => {
  const notes = Array.from({ length: 6 }, (_, i) => ({
    id: i,
    project,
    enabled: true,
    pinned: true,
    kind: 'preference',
    text: String(i).repeat(540),
    updated: i,
  }))
  const m = { notes, enabled: true }
  const chosen = selectedNotes(m, project, 'help')
  assert.equal(chosen.length, 2)
  assert.ok(chosen.every((x) => x.text.length === 540))
  assert.deepEqual(selectedNotes(m, 'p2', 'help'), [])
})
test('Paired author and checker see relevant context. A manual audit never resends notes.', async (t) => {
  const seen = []
  const c = office(t, {
    turn: async (req) => {
      seen.push(req.prompt)
      return fixture(req)
    },
  })
  c.updateProject({ mode: 'live', rules: { pair: true } })
  await put(c, 'Color preference: shade VIN_123', { pinned: true, kind: 'preference' })
  await callNote(c, { action: 'toggle', enabled: true })
  const j = await finish(c, live(c, 'Make a card'))
  assert.equal(seen.length, 2)
  assert.ok(seen.every((s) => s.includes('VIN_123')))
  assert.equal(j.memoryStats.uses, 2)
  assert.equal(j.memoryStats.calls, 2)
  c.command({ op: 'quality', id: j.id, agent: 'opus' })
  await finish(c, j.id)
  assert.equal(seen.length, 3)
  assert.doesNotMatch(seen.at(-1), /VIN_123/)
})
test('Project ratings are reversible and never enter prompts, estimates or accounting', async (t) => {
  const c = office(t)
  c.updateProject({ mode: 'live', direct: true })
  const id = c.newRun({ request: 'Test 8591' })
  await finish(c, id)
  c.command({ op: 'rate', id, rating: 'useful' })
  assert.equal(c.state().profiles.astra.approved, 1)
  assert.throws(() => c.command({ op: 'rate', id, rating: 'yes' }))
  c.command({ op: 'rate', id, rating: 'improve' })
  assert.equal(c.state().profiles.astra.declined, 1)
  assert.equal(c.state().profiles.astra.approved, 0)
  c.command({ op: 'rate', id, rating: null })
  assert.equal(c.state().profiles.astra.declined, 0)
  assert.doesNotMatch(c.repo.db.prepare('select data from workSignals').get().data, /8591/)
  assert.equal(c.book.calls.length, 1)
  await c.dispatch('forget', { id })
  assert.equal(c.repo.db.prepare('select count(*) n from workSignals').get().n, 0)
  assert.equal(c.state().profiles.astra, null)
  assert.equal(c.ledger.attempts(id).length, 1)
})
test('Delivery, QA and an actual chosen version are counted once. Local edits and different models stay distinct', () => {
  const row = signals(job).rows[0]
  for (const k of ['proposed', 'applied', 'accepted', 'approved', 'passes', 'testsOk'])
    assert.equal(row[k], 1, k)
  assert.equal(row.rewritten, 0)
  const edit = signals({
    ...job,
    files: [file(1), { id: 2, name: 'plan.js', from: 'owner', editedFrom: 1, applied: true }],
  }).rows[0]
  assert.equal(edit.edits, 1)
  assert.equal(edit.applied + edit.testsOk + edit.replaced, 0)
  const fixed = signals({ ...job, files: [file(1), file(2, checker, { applied: true })] }).rows
  assert.equal(fixed[0].replaced, 1)
  assert.equal(fixed[1].testsOk, 1)
  const stale = signals({ ...job, test: { code: 0, stale: true }, quality: { ...job.quality, stale: true } })
  assert.equal(stale.rows[0].testsOk + stale.rows[0].passes, 0)
  const mix = signals({
    ...job,
    files: [file(1, author, { applied: true }), file(2, checker, { applied: true, name: 'extra.js' })],
  })
  assert.ok(mix.rows.every((row) => !row.testsOk && !row.testsBad))
})
test('Performance scoring only compares mature matching projects, stage, account and effort', () => {
  const now = 1800000000000
  const calls = [],
    records = []
  for (const [a, count] of [
    [author, 5],
    [checker, 5],
  ]) {
    for (let i = 0; i < count; i++) {
      const id = a.id + i,
        flag = a === author
      records.push({
        job: id,
        ...signals({
          ...job,
          id,
          files: [],
          quality: null,
          final: { route: a, agent: a.id },
          rating: flag ? 'useful' : 'improve',
        }),
      })
      calls.push({
        project,
        mode: 'live',
        run: id,
        stage: 'final',
        pool: a.pool,
        model: a.model,
        effort: a.effort,
        at: now - 1200,
        finished: now - (flag ? 1000 : 200),
        outcome: 'ok',
        meter: { total: flag ? 120 : 4000, source: 'reported' },
      })
    }
  }
  const base = calls[0]
  calls.push(
    { ...base, mode: 'demo' },
    { ...base, busy: true },
    { ...base, project: 'b' },
    { ...base, at: now - 32 * 86400000 },
  )
  const profiles = buildProfiles(calls, records, project, now)
  assert.equal(routeProfile(profiles, author).calls, 5)
  assert.equal(routeProfile(profiles, { ...author, effort: 'high' }), null)
  const value = trackFor(profiles, project, author, 'code', 'final')
  assert.ok(value.points > 0)
  assert.equal(value.leaner, 2)
  assert.equal(value.faster, 2)
  assert.equal(trackFor(profiles, project, author, 'code', 'quality'), null)
  assert.equal(trackFor(profiles, project, author, 'hello', 'final'), null)
  assert.equal(trackFor(profiles, 'b', author, 'code', 'final'), null)
  const x = {
    projectId: project,
    request: 'code',
    id: 'w',
    team: [author, checker],
    rules: { ...rules, benchmarks: false },
    mode: 'live',
  }
  const ctx = { ...opts(now), profiles }
  const ranked = rank(ctx, x, { stage: 'final' })
  assert.equal(ranked[0].agent.id, author.id)
  assert.equal(ranked[0].learned.count, 5)
  assert.equal(rank(ctx, x, { stage: 'final', force: checker.id })[0].learned, null)
  x.rules.learning = false
  assert.ok(rank(ctx, x, { stage: 'final' }).every((r) => !r.learned))
})
test('Quota interruptions do not count as evidence against output quality', () => {
  const now = Date.now(),
    records = [{ job: 'q', domain: 'code', rows: [] }]
  const calls = Array.from({ length: 5 }, () => ({
    ...author,
    project,
    mode: 'live',
    run: 'q',
    stage: 'branch',
    at: now,
    outcome: 'quota',
  }))
  const p = buildProfiles(calls, records, project, now)
  const row = trackFor(p, project, author, 'code', 'branch')
  assert.equal(row.calls, 5)
  assert.equal(row.eligible, 0)
  assert.equal(row.points, 0)
})

import { PerformanceIndex } from '../lib/performance.mjs'
test('Backfill skips incomplete sets of 50 historical jobs and indexes later work once', (t) => {
  const c = office(t)
  const db = c.repo.db
  const write = db.prepare(
    'INSERT INTO jobs(id, project, created, status, title, mode, steps, data) VALUES(?,?,?,?,?,?,?,?)',
  )
  for (let i = 0; i < 60; i++)
    write.run('job' + i, 'a', Date.now(), 'done', 'Item', 'live', 2, i === 0 ? 'invalid' : '{}')
  const serialized = JSON.stringify({
    ...job,
    id: 'complete',
    projectId: 'a',
    mode: 'live',
    events: [],
    created: Date.now(),
    request: 'my PRIVATE_NOTE',
  })
  write.run('complete', 'a', Date.now(), 'done', 'Item', 'live', 2, serialized)
  write.run('wrong-project', 'b', Date.now(), 'done', 'Item', 'live', 2, serialized)
  for (let restart = 0; restart < 2; restart++) {
    new PerformanceIndex(db)
    const records = db.prepare('SELECT * FROM workSignals').all()
    assert.equal(records.length, 1)
    assert.equal(records[0].project, 'a')
    assert.doesNotMatch(records[0].data, /PRIVATE_NOTE|plan\.js/)
  }
})
