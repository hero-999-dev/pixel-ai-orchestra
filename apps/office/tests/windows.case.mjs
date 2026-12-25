import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { bindWindow, liveWindows } from '../lib/windows.mjs'

const names = (stack) => stack.map((w) => w.name)

test('a job window closes with its job, together with what is on top of it', () => {
  const stack = [bindWindow('settings', {}, 'a'), bindWindow('delivery', {}, 'a'), bindWindow('confirm', {}, 'a')]
  assert.equal(liveWindows(stack, 'a'), stack)
  assert.deepEqual(names(liveWindows(stack, undefined)), ['settings'])
  assert.deepEqual(names(liveWindows(stack, 'b')), ['settings'])
})
test('every job window is bound; a window without a job never draws', () => {
  for (const name of ['delivery', 'details', 'plan', 'resume', 'revision'])
    assert.deepEqual(liveWindows([bindWindow(name, {}, undefined)], undefined), [], name)
  for (const name of ['team', 'limits', 'person', 'memory', 'preview'])
    assert.equal(liveWindows([bindWindow(name, {}, undefined)], undefined).length, 1, name)
})
test('the screen draws only live windows', () => {
  const main = fs.readFileSync(new URL('../renderer/main.jsx', import.meta.url), 'utf8')
  assert.match(main, /const stack = liveWindows\(opened, s\?\.job\?\.id\)/)
  assert.match(main, /\{stack\.map\(/)
  assert.doesNotMatch(main, /\{opened\.map\(/)
})
