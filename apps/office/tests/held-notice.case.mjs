// docs/karar-PAO-61A.md: a failed local test holds the delivery, and a finished run
// tells the owner. No real model, test process or notification.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { office, fixture, finish, temp } from './helpers.mjs'
import { testHeld, testWarning } from '../lib/decide.mjs'
import { noticeFor } from '../lib/notice.mjs'
import { revisionText } from '../lib/quality.mjs'
import { resultFor } from '../lib/inbox.mjs'

const PASS = { code: 0, output: 'Ran 3 tests in 0.01s\nOK' }
const FAIL = { code: 1, output: 'Ran 3 tests in 0.01s\nFAILED (failures=1)' }
const LOW = 'Yeni özellik ekle: sayaç'

function setup(t, results, extra = {}) {
  const dir = temp(t)
  fs.writeFileSync(path.join(dir, 'test_app.py'), '# local test')
  fs.writeFileSync(path.join(dir, 'app.py'), 'print(0)')
  let n = 0
  const turn = async (req) => {
    const out = await fixture(req)
    if (req.reach !== 'full' || req.call.stage === 'quality') return out
    fs.writeFileSync(path.join(dir, 'app.py'), 'print(1) # ' + req.call.stage)
    const { files, ...rest } = JSON.parse(out.text)
    return { ...out, text: JSON.stringify(rest) }
  }
  const run = async (d, spec) => ({
    command: spec.command,
    at: Date.now(),
    ...results[Math.min(n++, results.length - 1)],
  })
  const c = office(t, { turn, test: run, ...extra })
  c.add(dir)
  c.updateProject({ mode: 'live', smart: true, rules: { autoTest: true } })
  c.settings({ reachAll: 'full' })
  return { c, dir }
}
const said = (j, part) => j.events.some((e) => e.type === 'note' && e.text.includes(part))

test('a failed test holds the delivery everywhere; a passing rerun frees it', async (t) => {
  const { c, dir } = setup(t, [FAIL, FAIL, PASS])
  const id = c.newRun({ request: LOW })
  const j = await finish(c, id)
  assert.equal(j.status, 'review', j.problem)
  assert.equal(testWarning(j), 'failed')
  assert.ok(testHeld(j))
  assert.ok(said(j, 'Teslim hazır değil'))
  assert.ok(!said(j, 'Teslim hazır. '))
  assert.equal(c.workItems().find((x) => x.id === j.id).held, true)
  const rows = () => c.repo.history(c.current, {}).rows.find((x) => x.id === j.id)
  assert.equal(rows().held, true)
  assert.equal(c.repo.history(c.current, { grouped: true }).rows[0].held, true)
  const sent = resultFor(j.id, c.inboxJob(j.id))
  assert.equal(sent.stage, 'review')
  assert.match(sent.message, /Teslim hazır değil/)
  assert.throws(() => c.command({ op: 'accept', id: j.id }))
  const { testSpec } = await import('../lib/workspace.mjs')
  const spec = testSpec(dir)
  await c.test({ id: j.id, command: spec.command, signature: spec.signature })
  assert.equal(testHeld(c.getJob(j.id)), false)
  assert.equal(rows().held, undefined)
  assert.equal(c.workItems().find((x) => x.id === j.id).held, undefined)
  assert.equal(resultFor(j.id, c.inboxJob(j.id)).message, undefined)
})

test('a passing test keeps the ordinary ready note', async (t) => {
  const { c } = setup(t, [PASS])
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(testHeld(j), false)
  assert.ok(said(j, 'Teslim hazır. '))
  assert.equal(c.workItems().find((x) => x.id === j.id).held, undefined)
})

test('a manual pass that goes stale is a warning, never a failed test again', async (t) => {
  const { c, dir } = setup(t, [FAIL, FAIL, PASS])
  const id = (await finish(c, c.newRun({ request: LOW }))).id
  const { testSpec } = await import('../lib/workspace.mjs')
  const spec = testSpec(dir)
  await c.test({ id, command: spec.command, signature: spec.signature })
  c.repo.set('revision:' + c.current, 99)
  assert.equal(testWarning(c.getJob(id)), 'missing')
  assert.equal(c.workItems().find((x) => x.id === id).held, undefined)
})

test('lists follow the project revision and the open job', async (t) => {
  const { c, dir } = setup(t, [PASS, FAIL])
  const id = (await finish(c, c.newRun({ request: LOW }))).id
  const { testSpec } = await import('../lib/workspace.mjs')
  const spec = testSpec(dir)
  await c.test({ id, command: spec.command, signature: spec.signature })
  const row = () => c.workItems().find((x) => x.id === id)
  assert.equal(row().held, true)
  c.repo.set('revision:' + c.current, 99)
  assert.equal(row().held, undefined)
  assert.equal(testHeld(c.getJob(id)), false)
})

test('the failed test always fits into the revision draft', () => {
  const tail = 'Yerel test geçmedi.\n' + 'ş'.repeat(1500)
  const text = revisionText({ answer: 'ğ'.repeat(9000), checks: [] }, tail)
  assert.ok(text.endsWith(tail))
  assert.ok(new TextEncoder().encode(text).length <= 10000)
  assert.equal(revisionText(null, tail), tail)
})

test('held: only an undecided team delivery', () => {
  const failed = { test: { code: 1 } }
  assert.ok(testHeld({ status: 'review', ...failed }))
  assert.ok(testHeld({ status: 'review', held: true }))
  for (const j of [
    null,
    { status: 'done', ...failed },
    { status: 'review', direct: true, ...failed },
    { status: 'review', test: { code: 1, stale: true } },
    { status: 'review', test: { code: 0 } },
    { status: 'cancelled', held: true },
  ])
    assert.equal(testHeld(j), false)
})

test('the shell hears about a run once, with its final status, and cannot break it', async (t) => {
  const seen = []
  const { c } = setup(t, [FAIL], {
    settled: (j) => {
      seen.push([j.id, j.status, testWarning(j)])
      throw Error('shell')
    },
  })
  const j = await finish(c, c.newRun({ request: LOW }))
  await new Promise((r) => setTimeout(r, 20))
  assert.deepEqual(seen, [[j.id, 'review', 'failed']])
  assert.equal(c.tasks.size, 0)
})

test('notices: what is told, what is not', () => {
  const j = { id: 'j', projectId: 'p', title: 'Sayaç ekle', status: 'review' }
  const at = (more, o) => noticeFor({ ...j, ...more }, { project: 'Deneme', ...o })
  assert.deepEqual(at({}), {
    title: 'İş bitti, onayını bekliyor',
    body: 'Sayaç ekle\nDeneme',
    project: 'p',
    job: 'j',
  })
  assert.match(at({ test: { code: 1 } }).title, /Test kaldı/)
  assert.match(at({ checks: { status: 'error' } }).title, /sonuç vermedi/)
  assert.match(at({ status: 'planReview' }).title, /Plan/)
  assert.match(at({ status: 'done', direct: true }).title, /Yanıt/)
  assert.ok(at({ status: 'blocked' }) && at({ status: 'limit' }))
  for (const status of ['paused', 'cancelled', 'waiting', 'queued', 'running', 'stopping']) assert.equal(at({ status }), null)
  assert.equal(at({}, { focused: true }), null)
  assert.equal(at({}, { enabled: false }), null)
  assert.equal(noticeFor(null), null)
})

test('notices: names only, short, without keys, answers or problem texts', () => {
  const secret = 'sk-ant-' + 'a1B2'.repeat(12)
  const n = noticeFor(
    { status: 'blocked', title: 'Anahtar ' + secret + '\n\u202Esatır', problem: 'gizli sorun', final: { answer: 'gizli yanıt' } },
    { project: 'x'.repeat(200) },
  )
  assert.ok(!n.body.includes(secret))
  assert.ok(!/gizli (sorun|yanıt)/.test(n.title + n.body))
  assert.ok(!n.body.includes('\u202E'))
  assert.equal(n.body.split('\n').length, 2)
  assert.equal([...n.body.split('\n')[1]].length, 40)
})

test('the setting is a boolean and survives other settings', (t) => {
  const c = office(t, {})
  c.settings({ notifications: false })
  c.settings({ motion: false, notifications: 'yes' })
  assert.equal(c.general.notifications, false)
  c.settings({ notifications: true })
  assert.equal(c.general.notifications, true)
})
