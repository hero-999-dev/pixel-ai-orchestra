// docs/karar-PAO-35A.md. Fake workers only: no real model, no real test process.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { office, fixture, finish, temp } from './helpers.mjs'
import { syntaxError, deliveredErrors } from '../lib/syntax.mjs'
import { coveredByTests } from '../lib/workflow.mjs'
import { readReply } from '../lib/protocol.mjs'
import { OfficeError } from '../lib/capacity.mjs'

const GOOD = "export const a = 'x'\n"
const BAD = "export const a = 'it's'\n"
const LOW = 'Yeni özellik ekle: sayaç'

function setup(t, { bodies, fix, full = false, set = {}, smart = true, before } = {}) {
  const dir = temp(t),
    log = []
  if (before != null) fs.writeFileSync(path.join(dir, 'a.mjs'), before)
  const c = office(t, {
    turn: async (req) => {
      const stage = req.call.stage
      log.push({ stage, prompt: req.prompt, agent: req.agent.id })
      const usage = { in: 500, out: 200 }
      if (stage === 'quality') return { usage, text: JSON.stringify({ verdict: 'pass', answer: 'ok', checks: ['c'] }) }
      if (stage === 'final' || stage === 'fix') {
        if (stage === 'fix' && fix) return fix(req, dir)
        const body = bodies[stage === 'fix' ? 1 : 0]
        if (req.reach === 'full') fs.writeFileSync(path.join(dir, 'a.mjs'), body)
        const files = req.reach === 'full' ? [] : [{ path: 'a.mjs', content: body }]
        return { usage, text: JSON.stringify({ summary: stage, answer: stage, files }) }
      }
      return fixture(req)
    },
  })
  c.add(dir)
  c.updateProject({ mode: 'live', smart, rules: { apiRouting: 'off', ...set } })
  if (full) c.settings({ reachAll: 'full' })
  return { c, dir, log }
}
const stages = (log) => log.map((x) => x.stage)
const warned = (j) => j.events.filter((e) => e.type === 'warning' && e.text.includes('Söz dizimi hatası'))

test('a broken file is named with line, message and text; readable or foreign files pass', () => {
  const e = syntaxError('a.mjs', 'const b = 1\n' + BAD)
  assert.equal(e.path, 'a.mjs')
  assert.equal(e.line, 2)
  assert.ok(e.message && !/\(\d+:\d+\)/.test(e.message))
  assert.equal(e.text, BAD.trim())
  for (const [name, text] of [
    ['a.mjs', GOOD],
    ['a.mjs', 'await fetch("x")'],
    ['a.cjs', 'return require("x")'],
    ['a.js', 'module.exports = 1; return'],
    ['a.js', 'export default () => <b>x</b>'],
    ['a.jsx', 'export default () => <b>x</b>'],
    ['a.mjs', '#!/usr/bin/env node\nimport "x"'],
    ['a.ts', 'let a: = 3'],
    ['a.py', 'print('],
    ['README', '('],
    ['a.js', '// @flow\nfunction f(a: string) {}'],
    ['a.mjs', undefined],
    ['a.js', 'var await = 1; module.exports = await'],
    ['a.js', 'class A { @dec accessor x = 1 }'],
    ['a.js', 'import p from "./p.json" assert { type: "json" }'],
  ])
    assert.equal(syntaxError(name, text), null, name + ' ' + text)
  assert.ok(syntaxError('a.jsx', 'const = 1'))
})
test('only the current version counts, and an earlier breakage is not blamed on the job', () => {
  const j = { files: [{ id: 1, name: 'a.mjs', content: BAD }], context: [] }
  assert.equal(deliveredErrors(j).length, 1)
  assert.equal(deliveredErrors({ ...j, files: [...j.files, { id: 2, name: 'a.mjs', content: GOOD }] }).length, 0)
  assert.equal(deliveredErrors({ ...j, context: [{ name: 'a.mjs', text: BAD }] }).length, 0)
  assert.equal(deliveredErrors({ ...j, context: [{ name: 'a.mjs', text: GOOD }] }).length, 1)
  const wrote = (saved, id = 1) => ({ id, name: 'a.mjs', content: BAD + '//' + id, applied: id, saved })
  assert.equal(deliveredErrors({ files: [wrote(BAD)], context: [] }).length, 0)
  assert.equal(deliveredErrors({ files: [wrote(null), wrote(BAD, 2)], context: [] }).length, 1, 'broken by this job')
})
for (const full of [false, true])
  test('a broken delivery goes back to its author before the audit, full access ' + full, async (t) => {
    const { c, log } = setup(t, { bodies: [BAD, GOOD], full })
    const j = await finish(c, c.newRun({ request: LOW }))
    assert.equal(j.status, 'review', j.problem)
    assert.deepEqual(stages(log), ['final', 'fix', 'quality'])
    assert.equal(log[1].agent, log[0].agent)
    assert.match(log[1].prompt, /syntaxErrors/)
    assert.ok(log[1].prompt.includes("it's"))
    assert.doesNotMatch(log[1].prompt, /independent auditor/)
    assert.equal(j.syntax.status, 'done')
    assert.equal(warned(j).length, 0)
    assert.equal(j.fix, undefined)
    assert.ok(log[2].prompt.includes("'x'"))
  })
test('a clean delivery costs nothing extra', async (t) => {
  const { c, log } = setup(t, { bodies: [GOOD] })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.deepEqual(stages(log), ['final', 'quality'])
  assert.equal(j.syntax, undefined)
})
test('still broken after the one round: the owner is warned once, no second round', async (t) => {
  const { c, log } = setup(t, { bodies: [BAD, "export const a = 'that's'\n"] })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.deepEqual(stages(log), ['final', 'fix', 'quality'])
  assert.equal(j.status, 'review', j.problem)
  assert.equal(warned(j).length, 1)
  assert.match(warned(j)[0].text, /a\.mjs:1 · /)
})
test('a failed round is not repeated; the audit still runs and the warning stays', async (t) => {
  const { c, log } = setup(t, {
    bodies: [BAD],
    fix: () => {
      throw new OfficeError('provider', 'broke')
    },
  })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.deepEqual(stages(log), ['final', 'fix', 'quality'])
  assert.equal(j.syntax.status, 'failed')
  assert.equal(warned(j).length, 1)
})
test('no room for the round keeps the audit call and warns', async (t) => {
  const { c, log } = setup(t, { bodies: [BAD, GOOD], smart: false, set: { maxCalls: 2, pair: true } })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.ok(!stages(log).includes('fix'))
  assert.equal(j.syntax.status, 'skipped')
  assert.equal(warned(j).length, 1)
})
test('green tests speak only for applied product code they could have seen', () => {
  const code = { id: 1, name: 'lib/a.mjs', content: GOOD, applied: 1 }
  const j = (files, more) => ({ files, test: { code: 0, count: 3 }, ...more })
  assert.equal(coveredByTests(j([code])), true)
  for (const name of ['a.test.mjs', 'test2.js', 'tests1/a.js', 'spec2.js', 'test/a.mjs', 'tests\\a.mjs', 'test_app.py', 'app_test.go', '__tests__/a.js', 'x/fixtures/a.json', 'conftest.py', 'a.spec.ts', 'FooTest.java', 'a.snap', 'APITest.java', 'TestApp.java', 'UserTestCase.java', 'vitest.config.mjs', 'jest.config.js', 'pytest.ini', 'e2e/login.mjs', 'unit-tests/a.mjs', 'test-utils/mock.js', 'app.cy.js'])
    assert.equal(coveredByTests(j([code, { id: 2, name, content: 'x', applied: 1 }])), false, name)
  for (const name of ['latest.mjs', 'latest2.mjs', 'contest.js', 'inspect.mjs', 'attestation.js'])
    assert.equal(coveredByTests(j([{ ...code, name }])), true, name)
  assert.equal(coveredByTests(j([{ ...code, name: 'README.md' }])), false)
  assert.equal(coveredByTests(j([code, { ...code, id: 3, name: 'b.mjs', applied: undefined }])), false)
  assert.equal(coveredByTests(j([code, { ...code, id: 3, name: 'b.mjs', incomplete: true }])), false)
  assert.equal(coveredByTests(j([{ ...code, deleted: true }])), false)
  assert.equal(coveredByTests(j([{ ...code, content: BAD }])), false, 'a file that cannot run')
  const newer = { ...code, id: 4, content: GOOD + '//2', applied: undefined }
  assert.equal(coveredByTests(j([code, newer])), false, 'a newer proposal nobody tested')
  assert.equal(coveredByTests(j([newer, code])), true, 'an older proposal, since written')
  assert.equal(coveredByTests(j([code], { unrecorded: true })), false)
  assert.equal(coveredByTests(j([code], { test: { code: 0 } })), false)
})
test('one closing bracket too many is dropped; a cut or wrong reply is still refused', () => {
  const job = { files: [], context: [] },
    call = { stage: 'final' }
  const body = '{"summary":"s","answer":"a","files":[{"path":"a.mjs","content":"const a = [1]"'
  const read = (tail) => readReply(body + tail, call, job).files[0].content
  assert.equal(read('}]}'), 'const a = [1]')
  for (const tail of [']}]}', '}]]}', '}]}}', '}]}]', '}}]}', ']\n}]}']) assert.equal(read(tail), 'const a = [1]', tail)
  for (const tail of ['', '}', '}]', ']]}]}', '},{"path":"b.mjs","content":"x']) assert.throws(() => read(tail), undefined, tail)
})
