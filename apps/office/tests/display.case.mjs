import { EventEmitter } from 'node:events'
import assert from 'node:assert/strict'
import test from 'node:test'
import { watchDisplay, watchFloor } from '../lib/display.mjs'

function desktop(state) {
  const monitor = new EventEmitter()
  monitor.state = state
  monitor.getSystemIdleState = () => {
    if (monitor.state instanceof Error) throw monitor.state
    return monitor.state
  }
  const events = []
  const close = watchDisplay(monitor, (value) => events.push(value))
  return { monitor, events, close }
}

test('locking drops capture once, an unlock during suspend does not restart the display', () => {
  const { monitor, events, close } = desktop('active')
  for (const key of ['lock-screen', 'lock-screen', 'suspend', 'unlock-screen']) monitor.emit(key)
  assert.deepEqual(events, [false, true])
  monitor.emit('resume')
  monitor.emit('unlock-screen')
  assert.deepEqual(events, [false, true, false])
  close()
  assert.deepEqual(monitor.eventNames(), [])
  monitor.emit('lock-screen')
  assert.equal(events.length, 3)
})

test('a session launched locked stays paused on wake until an explicit unlock', () => {
  const { monitor, events } = desktop('locked')
  monitor.emit('suspend')
  monitor.emit('resume')
  monitor.state = new Error('system state unavailable')
  monitor.emit('suspend')
  monitor.emit('resume')
  assert.deepEqual(events, [true])
  monitor.emit('unlock-screen')
  assert.deepEqual(events, [true, false])
})

test('unsupported platforms are usable and ordinary idle time does not cancel a recording', () => {
  for (const state of ['idle', 'unknown', new Error('unsupported')]) {
    const { monitor, events } = desktop(state)
    monitor.emit('suspend')
    monitor.emit('resume')
    assert.deepEqual(events, [false, true, false])
  }
})

test('a desktop locked during sleep is detected even if lock notification was missed', () => {
  const { monitor, events } = desktop('active')
  monitor.emit('suspend')
  monitor.state = 'locked'
  monitor.emit('resume')
  monitor.emit('lock-screen')
  assert.deepEqual(events, [false, true])
  monitor.emit('unlock-screen')
  assert.deepEqual(events, [false, true, false])
})

function floor() {
  let time = 0
  const timers = new Map()
  const view = new EventEmitter()
  view.performance = { now: () => time }
  view.addEventListener = view.on
  view.removeEventListener = view.off
  view.setTimeout = (cb, ms) => {
    timers.set(cb, ms + time)
    return cb
  }
  view.clearTimeout = (cb) => timers.delete(cb)
  const advance = (ms) => {
    time += ms
    for (const [cb, when] of [...timers])
      if (when <= time) {
        timers.delete(cb)
        cb()
      }
  }
  const scene = { queue: [], setSuspended: (value) => (scene.paused = value) }
  return { view, scene, timers, advance }
}

test('only an inactive office rests after two minutes and local input wakes it immediately', () => {
  const { view, scene, timers, advance } = floor()
  const stop = watchFloor(view, scene, {})
  advance(90000)
  for (let i = 0; i < 200; i++) view.emit('pointermove')
  advance(119999)
  assert.equal(scene.paused, false)
  assert.equal(timers.size, 1)
  advance(1)
  assert.equal(scene.paused, true)
  assert.equal(timers.size, 0)
  for (const input of ['focus', 'resize', 'pointermove', 'pointerdown', 'keydown', 'wheel']) {
    view.emit(input)
    assert.equal(scene.paused, false)
    advance(120000)
    assert.equal(scene.paused, true)
  }
  view.emit('keydown')
  stop()
  assert.deepEqual(view.eventNames(), [])
  assert.equal(timers.size, 0)
})

test('a live update wakes the floor, and idle input cannot override a locked desktop', () => {
  const { view, scene, timers, advance } = floor()
  const stop = watchFloor(view, scene, {}, 10)
  advance(15)
  assert.equal(scene.paused, true)
  stop()
  watchFloor(view, scene, { active: true })
  advance(3600000)
  assert.equal(scene.paused, false)
  watchFloor(view, scene, { paused: true, active: true })
  view.emit('focus')
  assert.equal(scene.paused, true)
  assert.equal(timers.size, 0)
})

test('queued actions and animations in progress are never cleared by the idle timer', () => {
  const { view, scene, advance } = floor()
  const stop = watchFloor(view, scene, {}, 10)
  scene.queue.push({ kind: 'meet' })
  advance(10)
  assert.equal(scene.paused, false)
  scene.busy = scene.queue.pop()
  advance(10)
  assert.equal(scene.paused, false)
  scene.busy = null
  advance(10)
  assert.equal(scene.paused, true)
  stop()
})
