import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { readMeter, captureMeter } from '../lib/meter.mjs'
import { Repository } from '../lib/repository.mjs'

test('Google leaves cache reads out of input and total: both get them back once', () => {
  const usage = { input_tokens: 15384, output_tokens: 733, thinking_tokens: 0, cache_read_tokens: 99340, total_tokens: 16117 }
  const m = readMeter('google', { usage })
  assert.deepEqual([m.in, m.out, m.cached, m.total], [114724, 733, 99340, 115457])
  const kept = captureMeter({ mode: 'live', pool: 'google' }, m, 'p', 'a')
  assert.deepEqual([kept.in, kept.cached, kept.total, kept.source], [114724, 99340, 115457, 'reported'])
  const plain = readMeter('google', { usage: { ...usage, cache_read_tokens: 0 } })
  assert.deepEqual([plain.in, plain.total], [15384, 16117])
  // A CLI that starts counting them in its total is not counted twice there.
  assert.equal(readMeter('google', { usage: { ...usage, total_tokens: 115457 } }).total, 115457)
  // Vibe already includes them.
  const vibe = readMeter('mistral', { usage: { input_tokens: 100, output_tokens: 5, cached_input_tokens: 20, total_tokens: 105 } })
  assert.deepEqual([vibe.in, vibe.total], [100, 105])
})

test('stored Google rows are corrected once, other rows and rates stay', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'google-cache-'))
  const file = path.join(dir, 'profile')
  let repo = new Repository(file)
  t.after(() => {
    repo.db.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const put = (id, pool, meter, mode = 'live') =>
    repo.db
      .prepare('INSERT INTO attempts(id,mode,at,ended,pool,data) VALUES(?,?,?,?,?,?)')
      .run(id, mode, 1, 2, pool, JSON.stringify({ id, mode, pool, meter }))
  const short = { source: 'reported', in: 100, out: 10, total: 110, cached: 900 }
  put('g', 'google', short)
  put('none', 'google', { ...short, cached: 0 })
  put('demo', 'google', short, 'demo')
  put('guess', 'google', { ...short, source: 'estimated' })
  put('c', 'claude', { ...short, in: 1000, total: 1010 })
  repo.set('book', { calls: [], rates: { 'google/week/gemini': [1], 'claude/h5/all': [2] } })
  repo.set('google-cache-counted', false)
  const read = (id) => JSON.parse(repo.db.prepare('SELECT data FROM attempts WHERE id=?').get(id).data).meter
  for (let i = 0; i < 2; i++) {
    repo.db.close()
    repo = new Repository(file)
    assert.deepEqual(read('g'), { ...short, in: 1000, total: 1010 })
    assert.equal(read('none').total, 110)
    assert.deepEqual(read('demo'), short)
    assert.equal(read('guess').total, 110)
    assert.equal(read('c').total, 1010)
    assert.deepEqual(repo.get('book').rates, { 'claude/h5/all': [2] })
  }
})
