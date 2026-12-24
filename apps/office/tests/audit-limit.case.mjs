// docs/karar-PAO-31A.md: an audit of ordinary smart work stops after six minutes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { office, fixture, finish, temp } from './helpers.mjs'
import { AUDIT_LIMIT, auditLimit } from '../lib/workflow.mjs'
import { OfficeError } from '../lib/capacity.mjs'
import { runProcess } from '../lib/runner.mjs'

test('rules 1 and 2: only an ordinary smart audit is limited', () => {
  assert.equal(AUDIT_LIMIT, 360000)
  assert.equal(auditLimit({ smart: { risk: false } }, 'quality'), AUDIT_LIMIT)
  assert.equal(auditLimit({ smart: {} }, 'quality'), AUDIT_LIMIT)
  assert.equal(auditLimit({ smart: { risk: true } }, 'quality'), undefined)
  assert.equal(auditLimit({}, 'quality'), undefined)
  assert.equal(auditLimit({ smart: {}, qualityPending: { id: 'x' } }, 'quality'), undefined)
  for (const stage of ['chat', 'plan', 'branch', 'review', 'final', 'fix'])
    assert.equal(auditLimit({ smart: {} }, stage), undefined, stage)
})
for (const [text, limit] of [['Yeni özellik ekle: sayaç', AUDIT_LIMIT], ['Ödeme hatasını düzelt', undefined]])
  test('rule 3: the limit reaches the call and a timeout never passes · ' + text, async (t) => {
    const log = []
    const c = office(t, {
      turn: async (req) => {
        log.push([req.call.stage, req.limit])
        if (req.call.stage === 'quality') throw new OfficeError('timeout', 'late')
        return fixture(req)
      },
    })
    c.add(temp(t))
    c.updateProject({ mode: 'live', smart: true, rules: { apiRouting: 'off', autoHandoff: false } })
    const j = await finish(c, c.newRun({ request: text }))
    const audits = log.filter((x) => x[0] === 'quality')
    assert.equal(audits.length, 1)
    assert.equal(audits[0][1], limit)
    assert.ok(log.filter((x) => x[0] !== 'quality').every((x) => x[1] === undefined))
    assert.equal(j.quality.verdict, 'unavailable')
    assert.equal(j.quality.code, 'timeout')
  })
test('rule 3: with handoff on, one other auditor is asked under the same limit', async (t) => {
  const log = []
  const c = office(t, {
    turn: async (req) => {
      if (req.call.stage !== 'quality') return fixture(req)
      log.push([req.agent.id, req.limit])
      if (log.length === 1) throw new OfficeError('timeout', 'late')
      return { usage: { in: 1, out: 1 }, text: JSON.stringify({ verdict: 'pass', answer: 'ok', checks: ['x'] }) }
    },
  })
  c.add(temp(t))
  c.updateProject({ mode: 'live', smart: true, rules: { apiRouting: 'off', autoHandoff: true } })
  const j = await finish(c, c.newRun({ request: 'Yeni özellik ekle: sayaç' }))
  assert.equal(log.length, 2)
  assert.notEqual(log[0][0], log[1][0])
  assert.deepEqual(log.map((x) => x[1]), [AUDIT_LIMIT, AUDIT_LIMIT])
  assert.equal(j.quality.agent, log[1][0])
})
test('rule 5: a surviving grandchild cannot keep a timed out call open', async () => {
  const code =
    "require('child_process').spawn(process.execPath, ['-e', 'setTimeout(()=>{},9000)'], { detached: true, stdio: ['ignore', 'inherit', 'inherit'] }).unref(); process.exit(0)"
  const at = Date.now()
  await assert.rejects(runProcess(process.execPath, ['-e', code], { timeout: 1500, grace: 300 }), { code: 'timeout' })
  assert.ok(Date.now() - at < 7000, 'closed before the grandchild ended')
})
