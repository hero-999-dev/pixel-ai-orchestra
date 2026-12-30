import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { clearTurn, cliTurn } from '../lib/runner.mjs'
import { agent, program } from './helpers.mjs'

// docs/karar-PAO-79A.md rule 5.
const busy = () => Object.assign(new Error('busy'), { code: 'EBUSY' })
const settle = () => new Promise((done) => setTimeout(done, 40))
test('a held folder is tried again and only a lasting lock is reported', async () => {
  const seen = []
  let fails = 2
  const remove = async (dir) => {
    seen.push(dir)
    if (fails-- > 0) throw busy()
  }
  const warned = []
  const warn = (...a) => warned.push(a)
  assert.equal(await clearTurn('C:/x/px-turn-a', { remove, warn, waits: [1, 1, 1] }), false)
  await settle()
  assert.deepEqual(seen, Array(3).fill('C:/x/px-turn-a'), 'only this folder, and no more tries once it is gone')
  assert.deepEqual(warned, [])
  fails = Infinity
  assert.equal(await clearTurn('C:/x/px-turn-b', { remove, warn, waits: [1, 1] }), false)
  await settle()
  assert.deepEqual(warned, [['Temporary folder kept: px-turn-b', 'EBUSY']])
  assert.equal(await clearTurn('C:/x/px-turn-c', { remove: async () => {}, warn, waits: [1] }), true)
})
for (const [name, body, check] of [
  [
    'a finished answer and its usage survive a folder that cannot be removed',
    "note(); console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'READY', usage: { input_tokens: 7, output_tokens: 3 } }))",
    async (run) => {
      const r = await run()
      assert.match(r.text, /READY/)
      assert.equal(r.usage.out, 3)
    },
  ],
  [
    'the real error is not replaced by the folder error',
    "note(); console.error('boom'); process.exitCode = 1",
    (run) => assert.rejects(run, (e) => e.code !== 'EBUSY' && !!e.message),
  ],
])
  test(name, async (t) => {
    const cli = program(t, body)
    const real = fs.promises.rm
    const held = []
    t.mock.method(fs.promises, 'rm', async (dir, o) => {
      if (!String(dir).includes('px-turn-')) return real(dir, o)
      held.push(dir)
      throw busy()
    })
    t.after(async () => {
      for (const dir of new Set(held)) await real(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 })
    })
    await check(() => cliTurn(agent('opus'), 'Q', [], undefined, undefined, undefined, undefined, cli.spec))
    assert.equal(held.length, 1)
    assert.ok(cli.started())
  })
