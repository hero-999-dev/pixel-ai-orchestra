// Sleep and desktop lock may overlap, and Windows can deliver unlock before resume.
// Only the visual layer and dictation subscribe. Work stays in the controller.
export function watchDisplay(monitor, changed) {
  const isLocked = (fallback) => {
    try {
      const state = monitor.getSystemIdleState(300)
      if (state === 'active' || state === 'idle') return false
      return state === 'locked' ? true : fallback
    } catch {
      return fallback
    }
  }
  let locked = isLocked(false)
  let suspended = false
  let previous
  function publish() {
    const paused = locked || suspended
    if (paused === previous) return
    previous = paused
    changed(paused)
  }
  const events = {
    'lock-screen': () => {
      locked = true
      publish()
    },
    'unlock-screen': () => {
      locked = false
      publish()
    },
    suspend: () => {
      suspended = true
      publish()
    },
    resume: () => {
      suspended = false
      locked = isLocked(locked)
      publish()
    },
  }
  for (const [event, fn] of Object.entries(events)) monitor.on(event, fn)
  publish()
  return () => {
    for (const [event, fn] of Object.entries(events)) monitor.removeListener(event, fn)
  }
}

// An unattended office need not repaint an empty room all night. Only local
// activity wakes this idle timer. It does not collect input or affect audio.
export function watchFloor(view, scene, { paused, active }, idleMs = 120000) {
  scene.setSuspended(!!paused)
  if (paused || active) return
  const events = ['focus', 'resize', 'pointermove', 'pointerdown', 'keydown', 'wheel']
  let last = view.performance.now()
  let asleep = false
  let timer = view.setTimeout(check, idleMs)
  function check() {
    const remaining = idleMs - (view.performance.now() - last)
    if (remaining > 0) timer = view.setTimeout(check, remaining)
    else if (scene.busy || scene.queue.length) timer = view.setTimeout(check, idleMs)
    else {
      asleep = true
      scene.setSuspended(true)
    }
  }
  function wake() {
    last = view.performance.now()
    if (!asleep) return
    asleep = false
    scene.setSuspended(false)
    timer = view.setTimeout(check, idleMs)
  }
  for (const name of events) view.addEventListener(name, wake, { passive: true, capture: true })
  return () => {
    view.clearTimeout(timer)
    for (const name of events) view.removeEventListener(name, wake, true)
  }
}
