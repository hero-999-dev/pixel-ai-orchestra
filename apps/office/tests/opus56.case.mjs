import test from 'node:test'
import assert from 'node:assert/strict'
import { cast, levelsFor } from '../lib/catalog.mjs'
import { displayModel } from '../lib/model-labels.mjs'
import { stageEffort } from '../lib/stage-effort.mjs'
import { benchmark } from '../lib/benchmarks.mjs'

test('an Opus seat set to 5.6 has every Claude level; the default seat stays 5.5', () => {
  const seat = cast.find((a) => a.id === 'opus')
  assert.equal(seat.model, 'claude-opus-5-5')
  const opus = { ...seat, model: 'claude-opus-5-6' }
  assert.equal(displayModel({ ...opus, effort: 'medium' }), 'Opus 5.6 Medium')
  for (const id of ['claude-opus-5-6', 'claude-opus-5-5'])
    assert.deepEqual(levelsFor('claude', id), { options: ['low', 'medium', 'high', 'xhigh', 'max'], default: 'medium' })
  assert.equal(stageEffort({ ...opus, effort: 'high' }, 'plan', 'balanced').effort, 'low')
  // No published measurement is recorded for 5.6: unknown, never copied from 5.5.
  assert.equal(benchmark(opus).overall, undefined)
})
