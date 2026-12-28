import fs from 'node:fs'
import path from 'node:path'
import { tx } from './i18n.mjs'
import { testHeld } from './decide.mjs'

// Opt-in task inbox (PAO-21D). Files dropped into <profile>/inbox start ordinary
// jobs through the controller's newRun path. Nothing here knows about Electron:
// the job start, the job lookup, the clock, the timer and fs.watch are injected.
export const INBOX = Object.freeze({
  bytes: 64 * 1024,
  pending: 20,
  gap: 1000,
  answer: 20000,
  from: 40,
  settle: 400,
  debounce: 250,
})
const FIELDS = ['project', 'request', 'seat', 'from', 'answerOnly']
// A result stays open until the job can no longer change.
const CLOSED = ['done', 'cancelled']
export const FINISHED = ['review', 'done', 'blocked', 'cancelled']

// Rule 1 and rule 8 in one place: the watcher runs only when the owner switched
// it on and never in the self-test or an isolated profile.
export function inboxAllowed({ enabled, smoke, isolated } = {}) {
  return enabled === true && !smoke && !isolated
}

const reject = (message) => ({ ok: false, message })
const unsafeText = /[\u{0}-\u{8}\u{b}\u{c}\u{e}-\u{1f}\u{7f}\u{202a}-\u{202e}\u{2066}-\u{2069}]/u

// Parses one task file. Takes the raw bytes; returns { ok, task } or { ok: false, message }.
export function parseTask(bytes) {
  if (!Buffer.isBuffer(bytes)) bytes = Buffer.from(String(bytes ?? ''), 'utf8')
  if (bytes.length > INBOX.bytes) return reject(tx('Gelen kutusu: dosya 64 KB sınırını aşıyor.'))
  let text
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return reject(tx('Gelen kutusu: dosya UTF-8 değil.'))
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  let data
  try {
    data = JSON.parse(text)
  } catch {
    return reject(tx('Gelen kutusu: JSON bozuk.'))
  }
  if (!data || typeof data !== 'object' || Array.isArray(data))
    return reject(tx('Gelen kutusu: dosya bir JSON nesnesi olmalı.'))
  const extra = Object.keys(data).filter((k) => !FIELDS.includes(k))
  if (extra.length) return reject(tx('Gelen kutusu: bilinmeyen alan ·') + ' ' + extra.slice(0, 5).join(', '))
  if (typeof data.project !== 'string' || !data.project.trim())
    return reject(tx('Gelen kutusu: "project" alanı eksik.'))
  if (typeof data.request !== 'string' || !data.request.trim())
    return reject(tx('Gelen kutusu: "request" alanı eksik.'))
  if (data.seat !== undefined && (typeof data.seat !== 'string' || !data.seat.trim()))
    return reject(tx('Gelen kutusu: "seat" alanı geçersiz.'))
  if (data.from !== undefined) {
    if (typeof data.from !== 'string' || unsafeText.test(data.from))
      return reject(tx('Gelen kutusu: "from" alanı geçersiz.'))
    if ([...data.from.trim()].length > INBOX.from)
      return reject(tx('Gelen kutusu: "from" en çok 40 karakter olabilir.'))
  }
  if (data.answerOnly !== undefined && typeof data.answerOnly !== 'boolean')
    return reject(tx('Gelen kutusu: "answerOnly" alanı true ya da false olmalı.'))
  const task = { project: data.project.trim(), request: data.request }
  if (data.answerOnly) task.answerOnly = true
  if (data.seat !== undefined) task.seat = data.seat.trim()
  if (data.from !== undefined && data.from.trim()) task.from = data.from.trim()
  return { ok: true, task }
}

// The result file for a job at the given moment.
export function resultFor(id, job) {
  const out = { ok: true, job: id, stage: job?.status || 'unknown' }
  if (job && FINISHED.includes(job.status)) {
    const answer = typeof job.answer === 'string' ? job.answer : ''
    out.answer = answer.slice(0, INBOX.answer)
    if (job.problem) out.message = String(job.problem).slice(0, 2000)
    // PAO-61A: the sender must not read a held delivery as a finished one.
    else if (testHeld(job)) out.message = tx('Yerel test geçmedi. Teslim hazır değil.')
  }
  // docs/karar-PAO-73A.md: what a stopped chat had written so far. Never the answer.
  if (job?.unfinished && !job.answer && [...FINISHED, 'paused', 'limit'].includes(job.status))
    out.unfinished = String(job.unfinished).slice(0, INBOX.answer)
  return out
}

const isTaskName = (name) => typeof name === 'string' && /\.json$/i.test(name) && !name.startsWith('.')

export class Inbox {
  constructor({
    dir,
    dispatch,
    lookup,
    now = Date.now,
    schedule = (fn, ms) => {
      const t = setTimeout(fn, ms)
      t.unref?.()
      return t
    },
    cancel = (t) => clearTimeout(t),
    watch = (folder, cb) => fs.watch(folder, { persistent: false }, cb),
    onStatus,
    settle = INBOX.settle,
    log,
  }) {
    this.dir = dir
    this.taken = path.join(dir, 'taken')
    this.results = path.join(dir, 'result')
    this.dispatch = dispatch
    this.lookup = lookup
    this.now = now
    this.schedule = schedule
    this.cancel = cancel
    this.watchFn = watch
    this.onStatus = onStatus
    this.settle = settle
    this.log = log
    this.status = 'off'
    this.last = -Infinity
    this.open = new Map() // result name -> { job, stage, answer, message }
    this.skip = new Map() // file name -> mtime of a file that could not be moved
    this.timer = null
    this.watcher = null
    this.busy = null
  }
  setStatus(s) {
    if (this.status === s) return
    this.status = s
    try {
      this.onStatus?.(s)
    } catch {}
  }
  start() {
    if (this.status === 'on') return true
    try {
      for (const d of [this.dir, this.taken, this.results]) fs.mkdirSync(d, { recursive: true })
      this.loadOpen()
      this.watcher = this.watchFn(this.dir, () => this.poke(INBOX.debounce))
      this.watcher?.on?.('error', (e) => this.fail(e))
    } catch (e) {
      this.fail(e)
      return false
    }
    this.setStatus('on')
    this.poke(0)
    return true
  }
  // Closing never touches files still waiting in the folder (rule 10).
  stop() {
    this.closeWatcher()
    this.setStatus('off')
  }
  closeWatcher() {
    if (this.timer) this.cancel(this.timer)
    this.timer = null
    try {
      this.watcher?.close?.()
    } catch {}
    this.watcher = null
  }
  // A watcher error stops watching without taking the app down (rule 9).
  fail(e) {
    this.log?.('inbox', e?.code || e?.message)
    this.closeWatcher()
    this.setStatus('stopped')
  }
  poke(ms) {
    if (this.status === 'off' && !this.watcher) return
    if (this.status === 'stopped') return
    if (this.timer) this.cancel(this.timer)
    this.timer = this.schedule(() => {
      this.timer = null
      this.step().catch((e) => this.log?.('inbox', e?.code || e?.message))
    }, Math.max(0, ms))
  }
  loadOpen() {
    this.open.clear()
    let names = []
    try {
      names = fs.readdirSync(this.results).filter(isTaskName)
    } catch {
      return
    }
    for (const name of names.slice(-500)) {
      try {
        const r = JSON.parse(fs.readFileSync(path.join(this.results, name), 'utf8'))
        if (r?.ok === true && typeof r.job === 'string' && !CLOSED.includes(r.stage))
          this.open.set(name, { job: r.job, stage: r.stage, answer: r.answer, unfinished: r.unfinished, message: r.message })
      } catch {}
    }
  }
  writeResult(name, value) {
    const target = path.join(this.results, name)
    const tmp = path.join(this.results, '.' + name + '.' + process.pid + '.tmp')
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8')
    fs.renameSync(tmp, target)
  }
  // Picks a name in taken/ and result/ that has never been used.
  freeName(name) {
    const used = (n) => fs.existsSync(path.join(this.taken, n)) || fs.existsSync(path.join(this.results, n))
    if (!used(name)) return { name, reused: false }
    const base = name.slice(0, -5)
    for (let i = 2; i < 10000; i++) {
      const n = base + '~' + i + '.json'
      if (!used(n)) return { name: n, reused: true }
    }
    throw Error('inbox names exhausted')
  }
  // Rule 3: a file is moved to taken/ before anything reads it. No move, no work.
  take(name, stat) {
    let as, reused
    try {
      ;({ name: as, reused } = this.freeName(name))
      fs.renameSync(path.join(this.dir, name), path.join(this.taken, as))
    } catch (e) {
      this.skip.set(name, stat?.mtimeMs ?? 0)
      this.log?.('inbox-take', e?.code)
      return null
    }
    this.skip.delete(name)
    return { as, reused }
  }
  refuse(name, stat, message) {
    const taken = this.take(name, stat)
    if (!taken) return false
    this.writeResult(taken.as, reject(message))
    return true
  }
  list() {
    const rows = []
    for (const ent of fs.readdirSync(this.dir, { withFileTypes: true })) {
      if (!isTaskName(ent.name)) continue
      let stat
      try {
        stat = fs.lstatSync(path.join(this.dir, ent.name))
      } catch {
        continue
      }
      // Real folders (taken, result or anything else) are not task files.
      if (stat.isDirectory() && !stat.isSymbolicLink()) continue
      if (this.skip.has(ent.name) && this.skip.get(ent.name) === stat.mtimeMs) continue
      rows.push({ name: ent.name, stat })
    }
    return rows.sort((a, b) => a.stat.mtimeMs - b.stat.mtimeMs || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  }
  step() {
    if (!this.busy)
      this.busy = this.process().finally(() => {
        this.busy = null
      })
    return this.busy
  }
  async process() {
    if (this.status !== 'on') return
    let rows
    try {
      rows = this.list()
    } catch (e) {
      this.fail(e)
      return
    }
    // Rule 7: at most 20 waiting files; the newest extras are refused at once.
    for (const row of rows.slice(INBOX.pending))
      this.refuse(row.name, row.stat, tx('Gelen kutusunda en çok 20 bekleyen dosya olabilir.'))
    rows = rows.slice(0, INBOX.pending)
    for (const row of rows) {
      if (this.status !== 'on') return
      const { name, stat } = row
      if (stat.isSymbolicLink() || !stat.isFile() || stat.nlink > 1) {
        this.refuse(name, stat, tx('Gelen kutusu: bağlantılar ve klasörler kabul edilmez.'))
        continue
      }
      if (stat.size > INBOX.bytes) {
        this.refuse(name, stat, tx('Gelen kutusu: dosya 64 KB sınırını aşıyor.'))
        continue
      }
      const now = this.now()
      // A file still being written gets a moment to settle.
      if (this.settle > 0 && stat.mtimeMs > now - this.settle && stat.mtimeMs <= now + 2000) {
        this.poke(this.settle)
        return
      }
      // Rule 7: at least one second between two job starts.
      const wait = this.last + INBOX.gap - now
      if (wait > 0) {
        this.poke(wait)
        return
      }
      await this.handle(name, stat)
    }
  }
  async handle(name, stat) {
    const taken = this.take(name, stat)
    if (!taken) return
    const file = path.join(this.taken, taken.as)
    let parsed
    try {
      parsed = this.readTaken(file)
    } catch {
      parsed = reject(tx('Gelen kutusu: dosya okunamadı.'))
    }
    if (parsed.ok && taken.reused) parsed = reject(tx('Gelen kutusu: bu dosya adı daha önce kullanıldı.'))
    if (!parsed.ok) {
      this.writeResult(taken.as, parsed)
      return
    }
    let started
    try {
      started = await this.dispatch(parsed.task)
    } catch (e) {
      this.writeResult(taken.as, reject(String(e?.message || tx('Gelen kutusu: görev başlatılamadı.'))))
      return
    }
    this.last = this.now()
    const id = typeof started === 'string' ? started : started?.job
    const stage = (typeof started === 'object' && started?.stage) || 'queued'
    this.writeResult(taken.as, { ok: true, job: id, stage })
    this.open.set(taken.as, { job: id, stage })
    this.refresh()
  }
  // Reads a file already in taken/ without following links (rule 7).
  readTaken(file) {
    const stat = fs.lstatSync(file)
    if (stat.isSymbolicLink() || !stat.isFile() || stat.nlink > 1)
      return reject(tx('Gelen kutusu: bağlantılar ve klasörler kabul edilmez.'))
    if (stat.size > INBOX.bytes) return reject(tx('Gelen kutusu: dosya 64 KB sınırını aşıyor.'))
    const fd = fs.openSync(file, 'r')
    try {
      const fstat = fs.fstatSync(fd)
      if (fstat.ino !== stat.ino || fstat.nlink > 1)
        return reject(tx('Gelen kutusu: bağlantılar ve klasörler kabul edilmez.'))
      const buf = Buffer.alloc(INBOX.bytes + 1)
      let n = 0,
        r
      while (n < buf.length && (r = fs.readSync(fd, buf, n, buf.length - n, n)) > 0) n += r
      return parseTask(buf.subarray(0, n))
    } finally {
      fs.closeSync(fd)
    }
  }
  // Rule 4: keeps result files in step with their jobs until they are closed.
  refresh() {
    if (this.status !== 'on') return
    for (const [name, open] of [...this.open]) {
      let job
      try {
        job = this.lookup(open.job)
      } catch {
        job = null
      }
      if (!job) continue
      const next = resultFor(open.job, job)
      if (['stage', 'answer', 'unfinished', 'message'].every((k) => next[k] === open[k])) continue
      try {
        this.writeResult(name, next)
        const { stage, answer, unfinished, message } = next
        this.open.set(name, { job: open.job, stage, answer, unfinished, message })
        if (CLOSED.includes(next.stage)) this.open.delete(name)
      } catch (e) {
        this.log?.('inbox-result', e?.code)
      }
    }
  }
}
