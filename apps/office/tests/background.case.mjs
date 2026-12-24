import { test } from 'node:test'
import assert from 'node:assert/strict'
import { office, temp, finish, fixture } from './helpers.mjs'
import { analytics, csvReport } from '../lib/analytics.mjs'

test('file-backed charts and CSV match the same read snapshot as the ledger', async (t) => {
  const c = office(t, { folder: temp(t) })
  c.updateProject({ name: 'Multi model', mode: 'live' })
  const j = await finish(c, c.newRun({ request: 'Test the report thread' }))
  const query = { mode: 'live', period: 'all', split: 'pool', run: j.id }
  const [chart, csv] = await Promise.all([c.dispatch('analytics', query), c.dispatch('usageCsv', query)])
  const expected = analytics(c.ledger, c.projects, query, chart.updated)
  assert.deepEqual(chart, structuredClone(expected))
  assert.equal(csv, csvReport(c.ledger, c.projects, query))
  assert.equal(c.reports.completed, 2)
  assert.equal(chart.total.tokens, 700 * j.used)
  assert.ok(chart.groups.pool.length > 1)
  await assert.rejects(c.dispatch('usageCsv', { ...query, mode: 'demo' }), /aktarılacak/)
  assert.equal((await c.dispatch('analytics', query)).total.tokens, chart.total.tokens)
})
test('queued superseded charts are replaced without dropping an export or mixing languages', async (t) => {
  const c = office(t, { folder: temp(t) })
  await c.dispatch('select', { project: 'chat' })
  const j = await finish(c, c.newRun({ request: 'Example' }))
  const query = { mode: 'demo', run: j.id, period: 'all' }
  const first = c.dispatch('analytics', query)
  const old = c.dispatch('analytics', { ...query, interactive: true, split: 'pool' })
  const csv = c.dispatch('usageCsv', query)
  c.settings({ ui: 'en' })
  const last = c.dispatch('analytics', { ...query, interactive: true, split: 'project' })
  const values = await Promise.all([first, old, csv, last])
  assert.equal(values[0].groups.project[0].title, 'Projesiz sohbet')
  assert.equal(values[1], null)
  assert.ok(values[2].includes('Projesiz sohbet'))
  assert.equal(values[3].groups.project[0].title, 'General chat')
  assert.equal(values[3].revision, c.ledger.revision)
})
test('a concurrent chart sees one reserved attempt, then sees the measured response exactly once', async (t) => {
  let finishCall
  const pause = new Promise((resolve) => {
    finishCall = resolve
  })
  const c = office(t, {
    folder: temp(t),
    turn: async (req) => {
      await pause
      return fixture(req)
    },
  })
  c.updateProject({ mode: 'live', direct: true })
  const id = c.newRun({ request: 'Observe during work' })
  const query = { mode: 'live', run: id, period: 'all' }
  let first
  try {
    first = await c.dispatch('analytics', query)
    assert.equal(first.total.active, 1)
    assert.equal(first.total.tokens, 0)
  } finally {
    finishCall()
  }
  await finish(c, id)
  const second = await c.dispatch('analytics', query)
  assert.equal(second.total.active, 0)
  assert.equal(second.total.calls, 1)
  assert.equal(second.total.tokens, 700)
  assert.ok(second.revision > first.revision)
  await c.dispatch('forget', { id })
  const third = await c.dispatch('analytics', query)
  assert.equal(third.total.tokens, 700)
  assert.equal(third.runTitle, null)
  assert.doesNotMatch(JSON.stringify(third), /Observe during work/)
})
test('a stopped report worker is relaunched while the office stays open', async (t) => {
  const c = office(t, { folder: temp(t) })
  await c.dispatch('analytics', { period: 'all' })
  const original = c.reports.worker
  await original.terminate()
  const chart = await c.dispatch('analytics', { period: 'all' })
  assert.notEqual(c.reports.worker, original)
  assert.equal(chart.total.calls, 0)
  await c.close()
  assert.equal(c.reports.worker, null)
})
