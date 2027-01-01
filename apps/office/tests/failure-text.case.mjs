import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { buildSync } from 'esbuild'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { agent, finish, fixture, office, temp } from './helpers.mjs'
import { OfficeError } from '../lib/capacity.mjs'
import { FAILURE_CHARS, failureText } from '../lib/failure-text.mjs'
import { personLog } from '../lib/person.mjs'
import { cliTurn } from '../lib/runner.mjs'

// docs/karar-PAO-82A.md: the cleaned error text of a failed Vibe call.
const KEYRING = 'Reading API keys from the system keyring (set them as environment variables to skip this)'

test('private values are masked and the reason stays readable', () => {
  const secret = 'Zq8' + 'x7Kp'.repeat(8)
  const cases = [
    ['key ' + 'sk-' + secret + ' refused', /refused/],
    ['Authorization: Basic ' + secret, /Authorization/],
    ['request with api_key=short1 failed', /failed/],
    ['{"access_token": "abc def", "status": 401}', /401/],
    ['Cookie: a=short1; b=abc def', /Cookie/],
    ['mail jane.doe@example.com is unknown', /is unknown/],
    ['session 0b8f6a52-1c3d-4e5f-8a9b-001122334455 ended', /session .* ended/],
    ['Cannot open C:\\Users\\Jane Doe\\work\\x.json: access denied', /Cannot open \[yol\]: access denied/],
    ["File 'C:\\\\Users\\\\Jane Doe\\\\a.py', line 12", /line 12/],
    ['file:///C:/Users/Jane%20Doe/a.py: bad', /bad/],
    ['\\\\server\\Jane Doe\\a: bad', /bad/],
    ['/home/jane/.vibe/config.toml: bad value', /bad value/],
    ['POST https://jane:short1@api.example.com/v1/acct/jane?key=short1 503', /api\.example\.com 503/],
    ['peer 203.0.113.7 closed', /closed/],
    ['-----BEGIN PRIVATE KEY-----\n' + secret + '\n-----END PRIVATE KEY-----\nbad key file', /bad key file/],
  ]
  for (const [raw, kept] of cases)
    for (const out of [failureText(raw, ''), failureText('', raw)]) {
      assert.match(out, kept, raw)
      assert.doesNotMatch(out, /Zq8|short1|abc def|jane|doe|0b8f6a52|203\.0|server/i, raw)
    }
})

test('control characters and the harmless line go, the end is kept within the cap', () => {
  assert.equal(failureText('', KEYRING + '\r\n'), '')
  assert.equal(failureText(undefined, undefined), '')
  assert.equal(failureText('', KEYRING + '\n\x1b[31mmodel\u202e  API\x07 503\x1b[0m\n'), 'model API 503')
  assert.equal(failureText('model API 503', 'model API 503\n'), 'model API 503')
  const long = failureText('first '.repeat(200), 'noise line\n'.repeat(9000) + 'the cause')
  assert.ok(long.length <= FAILURE_CHARS, String(long.length))
  assert.match(long, /^first /)
  assert.match(long, /the cause$/)
  // Masked before it is shortened: no tail of a key survives the cut.
  const key = 'sk-' + 'Ab3d'.repeat(300)
  assert.doesNotMatch(failureText(key, key), /Ab3d/)
})

const vibe = (t, body) => {
  const file = path.join(temp(t), 'vibe.mjs')
  fs.writeFileSync(
    file,
    `import fs from 'node:fs'
const a = process.argv, out = a[a.indexOf('--output-dir') + 1]
const meter = (o) => { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(out + '/export.json', JSON.stringify(o)) }
console.error(${JSON.stringify(KEYRING)})
${body}`,
  )
  return { bin: process.execPath, baseArgs: [file] }
}
const call = (program, { signal = new AbortController().signal, limit, pool = 'mistral' } = {}) =>
  cliTurn(agent(pool), 'hello', [], signal, undefined, undefined, limit ? { limit } : undefined, program)

test('a real program: what a failed, hung, stopped and good call leaves behind', async (t) => {
  const broken = vibe(
    t,
    `meter({ outcome: 'infrastructure_failure', error: { message: 'model API 503 after retries' } })
console.log('half an answer of the model')
console.error('at C:\\\\Users\\\\Jane Doe\\\\x.py: short write')
process.exitCode = 2`,
  )
  await assert.rejects(call(broken), (e) => {
    assert.match(e.detail, /model API 503 after retries/)
    assert.match(e.detail, /short write/)
    assert.doesNotMatch(e.detail, /Jane|half an answer|keyring/)
    assert.doesNotMatch(e.message, /503|short write/, 'the message stays as it was')
    return e instanceof OfficeError
  })
  const hung = vibe(t, `console.error('waiting for the lock')\nsetInterval(() => {}, 1000)`)
  await assert.rejects(call(hung, { limit: 2500 }), (e) => e.code === 'timeout' && e.detail === 'waiting for the lock')
  const stop = new AbortController()
  setTimeout(() => stop.abort(), 1500)
  await assert.rejects(call(hung, { signal: stop.signal }), (e) => e.code === 'cancelled' && !('detail' in e))
  const good = vibe(t, `meter({ outcome: 'finished' })\nconsole.log('fine')`)
  const answer = await call(good)
  assert.equal(answer.text, 'fine')
  assert.ok(!('detail' in answer))
})

test('the record and the screens have it, the other models do not', async (t) => {
  const TEXT = 'DETAIL-503 after retries'
  const prompts = []
  const turn = async (req) => {
    prompts.push(JSON.stringify([req.prompt, req.text]))
    if (req.call.stage === 'opinion' && req.call.round === 1 && req.agent.id === 'mistral')
      throw Object.assign(new OfficeError('provider', 'No answer'), { detail: TEXT })
    return fixture(req)
  }
  const c = office(t, { turn })
  c.updateProject({
    mode: 'live',
    members: ['astra', 'opus', 'mistral', 'grok'],
    boss: 'opus',
    rules: { discuss: true },
  })
  const j = await finish(c, c.newRun({ request: 'Plan the next release' }))
  assert.equal(j.status, 'review', j.problem)
  const rows = j.events.filter((e) => e.detail)
  assert.equal(rows.length, 1)
  assert.deepEqual([rows[0].type, rows[0].actor, rows[0].detail], ['warning', 'mistral', TEXT])
  assert.doesNotMatch(rows[0].text, /DETAIL/)
  assert.ok(prompts.length > 4 && prompts.every((p) => p.length > 100), 'the prompts were really read')
  assert.ok(prompts.every((p) => !p.includes('DETAIL-503')))
  const seat = personLog(c.getJob(j.id), 'mistral', c.ledger.attempts(j.id))
  assert.equal(seat.rows.filter((r) => r.detail === TEXT).length, 1)

  const here = fileURLToPath(new URL('../', import.meta.url))
  const outfile = path.join(temp(t), 'views.cjs')
  buildSync({
    entryPoints: [path.join(here, 'tests/views.jsx')],
    format: 'cjs',
    platform: 'node',
    bundle: true,
    target: 'node24',
    outfile,
    alias: { 'pomo-stage': path.join(here, 'engine/scene.js') },
    loader: { '.css': 'empty' },
    jsx: 'automatic',
    external: ['./pdf.min.mjs'],
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const { draw } = createRequire(import.meta.url)(outfile)
  const html = draw('office', c.state(), { ui: 'en' })
  assert.equal(html.split(TEXT).length - 1, 1, 'once, in the line of the absent voice')
  assert.match(html, /<details class="failure-text"><summary>.*?Error text from the program/)
})
