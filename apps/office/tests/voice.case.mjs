import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { VoiceDetector } from '../lib/voice-detection.mjs'
import { OfficeController } from '../lib/controller.mjs'
const samples = (level) => new Float32Array(512).fill(level)
const args = () => ({ token: randomUUID(), audio: new Uint8Array(16), language: 'auto' })
function fixture(t, transcribe) {
  const c = new OfficeController({ connections: {}, models: [], transcribe })
  t.after(() => c.close())
  return c
}
function stalled(file, bytes, language, signal) {
  return new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('abort')), { once: true })
  })
}

test('speech detector waits for 4.6 seconds of silence after sustained quiet speech', () => {
  const d = new VoiceDetector()
  for (let i = 1; i <= 5; i++) d.observe(samples(0.002), i * 70)
  for (let i = 6; i <= 12; i++) d.observe(samples(0.012), i * 70)
  assert.equal(d.observe(samples(0), 1000).speech, true)
  assert.equal(d.observe(samples(0), 5400).end, false)
  assert.equal(d.observe(samples(0), 5500).end, true)
})
test('a brief spike does not end a silent recording early and Auto off never cuts the mic', () => {
  const d = new VoiceDetector(15)
  d.observe(samples(0.12), 30)
  assert.equal(d.observe(samples(0), 10000).end, false)
  assert.equal(d.observe(samples(0), 30016).silent, true)
  assert.equal(d.observe(samples(0), 43123, false).silent, false)
  for (let i = 0; i < 5; i++) d.observe(samples(0.2), 45000 + i * 70, false)
  assert.equal(d.observe(samples(0), 59000, false).end, false)
})
test('silence clock resets for a second sentence and tolerates a background timer', () => {
  const d = new VoiceDetector()
  for (let i = 1; i <= 6; i++) d.observe(samples(0.3), i * 70)
  d.observe(samples(0), 2400)
  for (let i = 1; i <= 5; i++) d.observe(samples(0.3), 3000 + i * 70)
  assert.equal(d.observe(samples(0), 6000).end, false)
  assert.equal(d.observe(samples(0), 8800).end, true)
})
test('dictation is cancelled by matching token only and can restart immediately', async (t) => {
  let runs = 0
  const c = fixture(t, (...params) =>
    ++runs === 1 ? stalled(...params) : { text: 'Second sentence', language: params[2] },
  )
  const first = args()
  const pending = c.dispatch('voice', first)
  assert.equal(await c.dispatch('cancelVoice', { token: randomUUID() }), false)
  await assert.rejects(c.dispatch('voice', args()))
  assert.equal(await c.dispatch('cancelVoice', { token: first.token }), true)
  const next = c.dispatch('voice', args())
  assert.deepEqual(await pending, { cancelled: true })
  assert.deepEqual(await next, { text: 'Second sentence', language: 'auto' })
  assert.equal(c.recording, null)
  assert.equal(c.repo.list(c.current).length, 0)
})
test('a closed project cannot receive a stale transcript', async (t) => {
  let finish
  const c = fixture(
    t,
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const pending = c.dispatch('voice', args())
  await c.dispatch('select', { project: 'chat' })
  finish({ text: 'stale' })
  assert.deepEqual(await pending, { cancelled: true })
})
test('unmount in the old project can still cancel its recording', async (t) => {
  const c = fixture(t, stalled)
  const input = { ...args(), projectId: c.current }
  const pending = c.dispatch('voice', input)
  await c.dispatch('select', { project: 'chat' })
  assert.equal(await c.dispatch('cancelVoice', { projectId: input.projectId, token: input.token }), true)
  assert.deepEqual(await pending, { cancelled: true })
})
test('bad audio never starts transcription, and closing cancels the worker', async (t) => {
  const c = fixture(t, stalled)
  await assert.rejects(c.dispatch('voice', { ...args(), token: 'invalid' }))
  await assert.rejects(c.dispatch('voice', { ...args(), audio: new Uint8Array(0) }))
  const pending = c.dispatch('voice', args())
  await c.close()
  assert.deepEqual(await pending, { cancelled: true })
})
