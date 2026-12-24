import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { office, fixture, finish, temp, testImage } from './helpers.mjs'
import { estimateCalls, rules } from '../lib/catalog.mjs'
import { qualityVerdict, independentOfFinal } from '../lib/quality.mjs'
import { OfficeError } from '../lib/capacity.mjs'
import { testSpec } from '../lib/workspace.mjs'
const check = {
  text: JSON.stringify({ answer: 'Checked two cases', checks: ['Both pass'], verdict: 'pass' }),
  usage: { in: 4, out: 6 },
}
const author = {
  text: JSON.stringify({
    answer: 'Revised',
    summary: 'Fix',
    files: [{ path: 'example.txt', content: 'Initial delivery' }],
  }),
  usage: { in: 8, out: 12 },
}
const pair = { author: 'carbon', checker: 'astra' }
test('paired mode has only final and independent audit including the photo, preserves group configuration', async (t) => {
  const trace = []
  const c = office(t, {
    turn: async (req) => {
      trace.push([req.call.stage, req.call.usePhotos])
      return req.call.stage === 'quality' ? check : fixture(req)
    },
  })
  const group = { pair: true, maxCalls: 28, parts: 4, reviewPlan: true, reviewers: 4, quality: false }
  c.updateProject({ mode: 'live', rules: group, boss: 'astra' })
  const j = await finish(c, c.newRun({ request: 'Test this image', photos: [testImage] }))
  assert.equal(estimateCalls({ ...rules, ...group }), 2)
  assert.equal(j.status, 'review')
  assert.deepEqual(trace, [
    ['final', true],
    ['quality', true],
  ])
  assert.equal(j.final.agent, 'astra')
  assert.ok(
    independentOfFinal(
      j,
      j.team.find((a) => a.id === j.quality.agent),
    ),
  )
  assert.equal(j.used, 2)
  assert.equal(j.rules.maxCalls, 2)
  assert.equal(c.project().rules.maxCalls, 28)
  assert.equal(c.project().rules.parts, 4)
  assert.equal(c.state().usage.total.calls, 2)
  assert.equal((await c.dispatch('analytics', { mode: 'live', run: j.id })).performance.pair.calls, 2)
  assert.ok(c.ledger.attempts(j.id).every((t) => t.workflow === 'pair'))
  c.updateProject({ direct: true })
  const one = await finish(c, c.newRun({ request: 'Hello', rehearseLimit: false }))
  assert.equal(one.used, 1)
  assert.equal(one.status, 'done')
})
for (const stage of ['final', 'quality'])
  test('a provider failure never triggers hidden extra attempts in a pair at ' + stage, async (t) => {
    const trace = []
    const c = office(t, {
      turn: async (req) => {
        trace.push(req.call.stage)
        if (req.call.stage === stage) throw new OfficeError('provider', 'offline')
        return author
      },
    })
    c.updateProject({ mode: 'live', rules: { pair: true, autoHandoff: true } })
    const j = await finish(c, c.newRun({ request: 'Test' }))
    assert.deepEqual(trace, stage === 'final' ? ['final'] : ['final', 'quality'])
    if (stage === 'quality') {
      assert.equal(j.status, 'review')
      assert.equal(j.quality.verdict, 'unavailable')
    }
  })
test('a paired revision reloads only declared applied paths, selects the new run and leaves the parent and project alone', async (t) => {
  const dir = temp(t)
  const seen = []
  const c = office(t, {
    turn: async (req) => {
      seen.push(req.prompt)
      if (req.call.stage === 'quality') return check
      if (req.call.stage === 'final') return author
      return fixture(req)
    },
  })
  c.add(dir)
  c.updateProject({ mode: 'live', rules: { pair: true } })
  const a = await finish(c, c.newRun({ request: 'Initial example' }))
  const f = a.files[0]
  await c.dispatch('apply', { id: a.id, ids: [f.id] })
  c.updateProject({ rules: { pair: false, reviewPlan: true } })
  const before = structuredClone(c.project())
  const o = { id: a.id, request: 'Revise the original', names: [f.name], pair }
  for (const params of [
    { ids: [f.id] },
    { names: [f.name, f.name] },
    { names: ['secret.txt'] },
    { pair: { ...pair, checker: 'carbon' } },
    { pair: { author: 'googleOpus', checker: 'opus' } },
  ])
    assert.throws(() => c.requestRevision({ ...o, ...params }))
  assert.equal(qualityVerdict(c.getJob(a.id)), 'pass')
  fs.writeFileSync(path.join(dir, f.name), 'Changed on disk by owner')
  assert.equal(qualityVerdict(c.getJob(a.id)), 'stale')
  const b = await finish(c, c.requestRevision(o))
  assert.equal(b.id, c.state().job.id)
  assert.equal(b.revisionOf.id, a.id)
  assert.equal(b.final.agent, pair.author)
  assert.equal(b.quality.agent, pair.checker)
  assert.equal(b.used, 2)
  assert.equal(b.rules.apiRouting, 'off')
  assert.equal(b.rules.autoHandoff, false)
  assert.deepEqual(c.project(), { ...before, selected: b.id })
  assert.match(seen.at(-2), /Changed on disk by owner/)
  assert.equal(c.getJob(a.id).files[0].content, 'Initial delivery')
})
test('local edits create private draft versions, invalidate stale reviews and require a separate guarded apply', async (t) => {
  const dir = temp(t)
  let calls = 0
  const c = office(t, {
    turn: async (req) => {
      calls++
      return req.call.stage === 'quality' ? check : author
    },
  })
  c.add(dir)
  c.updateProject({ mode: 'live', rules: { pair: true } })
  const j = await finish(c, c.newRun({ request: 'Initial example' }))
  const root = path.join(dir, 'example.txt')
  const req = { id: j.id, file: j.files[0].id, text: 'Reviewed locally' }
  for (const row of [
    { file: 'missing' },
    { text: '' },
    { text: 'bad\0text' },
    { text: 'Initial delivery' },
    { text: 'a'.repeat(120001) },
  ])
    await assert.rejects(c.dispatch('editProposal', { ...req, ...row }))
  const id = await c.dispatch('editProposal', { ...req, path: 'ignored.txt' })
  const after = c.getJob(j.id)
  assert.equal(after.files.length, 2)
  assert.equal(after.files[0].content, 'Initial delivery')
  assert.equal(after.files[1].from, 'owner')
  assert.equal(after.files[1].editedFrom, req.file)
  assert.equal(after.files[1].name, 'example.txt')
  assert.equal(qualityVerdict(after), 'stale')
  assert.equal(fs.existsSync(root), false)
  assert.equal(c.state().job.files[1].content, undefined)
  assert.equal(c.state().job.files[1].editedFrom, req.file)
  await assert.rejects(c.dispatch('editProposal', req))
  await assert.rejects(c.dispatch('apply', { id: j.id, ids: [req.file, id] }))
  await c.dispatch('apply', { id: j.id, ids: [id] })
  assert.equal(fs.readFileSync(root, 'utf8'), 'Reviewed locally')
  await assert.rejects(c.dispatch('editProposal', { ...req, file: id, text: 'unexpected' }))
  await c.dispatch('undo', { id: j.id, ids: [id] })
  assert.equal(fs.existsSync(root), false)
  assert.equal(calls, 2)
})
test('test evidence sent to the auditor excludes the private test output and flags disk changes', async (t) => {
  const dir = temp(t)
  fs.writeFileSync(path.join(dir, 'test_check.py'), '# local test')
  const seen = []
  const c = office(t, {
    test: async () => ({ code: 0, output: 'local-only-canary\nRan 12 tests in 0.21s\nOK' }),
    turn: async (req) => {
      seen.push(req.prompt)
      return req.call.stage === 'quality' ? check : author
    },
  })
  c.add(dir)
  c.updateProject({ mode: 'live', rules: { pair: true } })
  const a = await finish(c, c.newRun({ request: 'Initial example' }))
  const f = a.files[0]
  await c.dispatch('apply', { id: a.id, ids: [f.id] })
  await c.test({ id: a.id, ...testSpec(dir) })
  const audit = async () => {
    c.command({ op: 'quality', id: a.id, agent: 'carbon' })
    return finish(c, a.id)
  }
  const b = await audit()
  assert.equal(b.test.count, 12)
  assert.equal(b.quality.verdict, 'pass')
  assert.match(seen.at(-1), /testsRun":12/)
  assert.match(seen.at(-1), /matchesDisk":true/)
  assert.doesNotMatch(seen.at(-1), /local-only-canary/)
  fs.writeFileSync(path.join(dir, f.name), 'different')
  const changed = await audit()
  assert.equal(changed.quality.verdict, 'uncertain')
  assert.equal(changed.quality.versionMismatch, true)
  assert.match(seen.at(-1), /matchesDisk":false/)
})
