import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { OfficeController } from '../lib/controller.mjs'
import { providers, cast, rules } from '../lib/catalog.mjs'
import { rehearsal } from '../lib/protocol.mjs'
import { blankBook, normalizeSnapshot } from '../lib/capacity.mjs'
const cleanup = new WeakMap()
export function after(t, cb) {
  if (!cleanup.has(t)) {
    const stack = []
    cleanup.set(t, stack)
    t.after(async () => {
      for (const clean of stack.reverse()) await clean()
    })
  }
  cleanup.get(t).push(cb)
}
export function temp(t) {
  const home = fs.realpathSync.native(os.tmpdir())
  const dir = fs.mkdtempSync(path.join(home, 'px-office-test-'))
  after(t, () => {
    if (path.dirname(dir) === home && path.basename(dir).startsWith('px-office-test-'))
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  })
  return dir
}
export const agent = (id) => ({ ...cast.find((a) => a.id === id), enabled: true })
export const access = () => Object.fromEntries(Object.keys(providers).map((k) => [k, { ready: true }]))
export const fixture = async (req) => ({
  ...(await rehearsal({ ...req, fast: true })),
  usage: { in: 500, out: 200 },
})
export function office(t, options = {}) {
  const c = new OfficeController({ models: [], connections: access(), turn: fixture, fast: true, ...options })
  after(t, () => c.close())
  return c
}
export const opts = (now = Date.now()) => ({
  now,
  connections: access(),
  book: blankBook(),
  policies: {},
  snapshot: normalizeSnapshot(),
  rules: { ...rules },
  mode: 'live',
})
export const windowOf = (used = 10, m = {}) => ({
  scope: 'all',
  period: 'h5',
  used,
  source: 'service',
  observed: Date.now(),
  reset: Date.now() + 3600000,
  ...m,
})
export const snap = (pool, ...windows) =>
  normalizeSnapshot({ schema: 1, at: Date.now(), providers: { [pool]: { status: 'ok', windows } } })
export async function finish(c, id) {
  const task = c.tasks.get(id)
  if (task) await task.done
  return c.getJob(id)
}
export const testImage = {
  name: 'pixel.png',
  data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
}
