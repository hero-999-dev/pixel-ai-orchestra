import test from 'node:test'
import assert from 'node:assert/strict'
import { office, agent, finish } from './helpers.mjs'
import { stepReference, summarizeReferences } from '../lib/call-estimates.mjs'
import { buildProfiles } from '../lib/performance.mjs'
const now = Date.now(),
  project = 'alpha',
  a = agent('neon')
const record = (n, changes = {}, i = n) => ({
  model: a.model,
  pool: a.pool,
  effort: a.effort,
  at: now - 5000,
  finished: now - 1000,
  run: 'call-' + i,
  project,
  mode: 'live',
  outcome: 'ok',
  stage: 'branch',
  meter: { source: 'reported', total: n },
  ...changes,
})
function groups(rows) {
  return buildProfiles(
    rows,
    rows.map((r) => ({ job: r.run, domain: 'code', rows: [] })),
    project,
    now,
  )
}
test('routing references match only live metered work by exact subscription, project, type, role, model and effort', () => {
  const bad = [
    { model: 'other' },
    { pool: 'different' },
    { effort: 'other' },
    { stage: 'quality' },
    { mode: 'demo' },
    { project: 'other' },
    { busy: true },
    { outcome: 'provider' },
    { outcome: 'invalid' },
    { at: now - 31 * 86400000 },
    { at: now + 1 },
    { meter: { source: 'estimated', total: 900 } },
  ]
  const rows = [
    record(190),
    record(10),
    record(60),
    record(0),
    ...bad.map((patch, i) => record(4000 + i, patch)),
  ]
  const index = groups(rows)
  const ref = stepReference(index, project, a, 'code', 'branch')
  assert.deepEqual(ref, { samples: 3, low: 35, middle: 60, high: 125, typical: true })
  assert.equal(stepReference(index, project, a, 'poem', 'branch'), null)
  assert.equal(stepReference(index, 'other', a, 'code', 'branch'), null)
  assert.equal(stepReference(index, project, { ...a, pool: 'codex' }, 'code', 'branch'), null)
  assert.equal(stepReference(index, project, a, 'code', 'reply'), null)
  assert.equal(stepReference(null, project, a, 'code', 'branch'), null)
  assert.equal(stepReference(groups([record(0)]), project, a, 'code', 'branch'), null)
})
test('few examples, interrupted schedules and missing steps never yield a false total', () => {
  const one = stepReference(groups([record(100)]), project, a, 'code', 'branch')
  const ref = stepReference(groups([record(100), record(200), record(300)]), project, a, 'code', 'branch')
  assert.ok(!one.typical)
  assert.deepEqual(summarizeReferences([], true), { covered: 0, linked: 0, total: 0, complete: false })
  const rows = [{ reference: ref }, { reference: one }, { reference: null }, { reference: ref }]
  assert.deepEqual(summarizeReferences(rows, true), {
    total: 4,
    linked: 3,
    covered: 2,
    complete: false,
    subtotal: 400,
  })
  assert.equal(summarizeReferences([rows[0]], false).typical, undefined)
  assert.deepEqual(summarizeReferences([rows[0], rows[3]], true), {
    total: 2,
    linked: 2,
    covered: 2,
    complete: true,
    subtotal: 400,
    typical: 400,
  })
})
test('the preview sums historical middle values without a new call or sending the draft', async (t) => {
  let sent = 0
  const c = office(t, {
    turn: async () => ({ text: 'ok', usage: { in: [600, 200, 1000][sent++], out: 100 } }),
  })
  c.updateProject({ mode: 'live', direct: true, boss: 'astra', smart: false })
  for (let i = 0; i < 3; i++) {
    const run = await finish(c, c.newRun({ request: 'Test metni ' + i }))
    assert.equal(run.status, 'done')
  }
  const before = structuredClone(c.book)
  const preview = await c.dispatch('forecast', { code: true, request: 'Hidden content' })
  assert.equal(preview.status, 'ready')
  assert.equal(preview.steps.length, 1)
  assert.equal(preview.steps[0].reference?.samples, 3)
  assert.equal(preview.reference.typical, 700)
  assert.equal(preview.reference.complete, true)
  assert.equal(sent, 3)
  assert.deepEqual(c.book, before)
  assert.ok(!JSON.stringify(preview).includes('Hidden content'))
  assert.equal((await c.dispatch('forecast', { code: false })).reference.complete, false)
})
