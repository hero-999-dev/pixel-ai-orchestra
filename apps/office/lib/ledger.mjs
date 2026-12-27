import { UsageReader } from './usage-reader.mjs'
// Append-only accounting identity per attempt. A retry is a new row. Content deletion cannot
// cause a budget refund. No prompts, file paths, CLI output or secret material are stored here.
import { cast } from './catalog.mjs'
import { unusualCalls } from './ceiling.mjs'

const DAY = 86400000
const metadata = (ticket) => {
  const {
    id,
    run,
    mode,
    project,
    thread,
    stage,
    workflow,
    verdict,
    notesUsed,
    reach,
    ceiling,
    steps,
    sub,
    workflows,
    agent,
    pool,
    quotaPool,
    model,
    effort,
    seatEffort,
    look,
    label,
    scope,
    at,
    finished,
    busy,
    outcome,
    cost,
    pricing,
    hold,
    meter,
    units,
  } = ticket
  return {
    id,
    run,
    mode,
    project,
    thread,
    stage,
    workflow,
    verdict,
    notesUsed,
    agent,
    pool,
    quotaPool,
    model,
    effort,
    seatEffort,
    look,
    label,
    scope,
    at,
    finished,
    busy,
    outcome,
    cost,
    pricing,
    hold,
    meter,
    units,
    reach,
    ceiling,
    steps,
    sub,
    workflows,
  }
}
function scopeMatches(w, all, t) {
  if (w.scope === 'all' || w.scope === t.scope) return true
  return (
    w.scope === 'gemini' &&
    t.scope === 'neon' &&
    !all.some((item) => item.scope === 'neon' && item.period === w.period && item.observed >= w.observed)
  )
}
function shares(sample, related) {
  // An unmetered interruption can account for the entire change. Never charge its
  // neighbours for that unknown share, or reuse their weights on another account.
  if (!related.length || related.some((t) => !(t?.meter?.total > 0))) return []
  const tokens = related.reduce((n, t) => n + t.meter.total, 0)
  return related.map((t) => {
    const share = t.meter.total / tokens
    return [
      t.id,
      sample.period,
      sample.scope,
      sample.observed,
      sample.points * share,
      sample.amount == null ? null : sample.amount * share,
      sample.currency,
      related.length,
    ]
  })
}

export class Ledger extends UsageReader {
  constructor(repo) {
    super(repo.db)
    this.repo = repo
    this.revision = 0
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS attempts(id TEXT PRIMARY KEY,project TEXT,thread TEXT,run TEXT,mode TEXT,at INTEGER,ended INTEGER,pool TEXT,data TEXT NOT NULL);' +
        'CREATE INDEX IF NOT EXISTS attempts_time ON attempts(mode,at);' +
        'CREATE INDEX IF NOT EXISTS attempts_pool ON attempts(pool,ended);' +
        'CREATE INDEX IF NOT EXISTS attempts_run ON attempts(run);' +
        'CREATE INDEX IF NOT EXISTS attempts_thread ON attempts(thread,mode,at);' +
        'CREATE TABLE IF NOT EXISTS allocations(attempt TEXT REFERENCES attempts(id) ON DELETE CASCADE,period TEXT,scope TEXT,observed INTEGER,points REAL,amount REAL,currency TEXT,shared INTEGER,PRIMARY KEY(attempt,period,scope,observed));',
    )
    const columns = this.db
      .prepare('PRAGMA table_info(allocations)')
      .all()
      .map((row) => row.name)
    if (!columns.includes('amount')) this.db.exec('ALTER TABLE allocations ADD COLUMN amount REAL')
    if (!columns.includes('currency')) this.db.exec('ALTER TABLE allocations ADD COLUMN currency TEXT')
    if (columns.includes('usd'))
      this.db.exec(
        "UPDATE allocations SET amount=usd,currency='USD' WHERE usd IS NOT NULL AND amount IS NULL",
      )
    this.put = this.db.prepare(
      'INSERT INTO attempts(id,project,thread,run,mode,at,ended,pool,data) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET ended=excluded.ended,data=excluded.data',
    )
    this.putAllocation = this.db.prepare(
      'INSERT OR IGNORE INTO allocations(attempt,period,scope,observed,points,amount,currency,shared) VALUES(?,?,?,?,?,?,?,?)',
    )
    this.getLive = this.db.prepare("SELECT data FROM attempts WHERE id=? AND mode='live'")
    this.saved = new WeakMap()
    this.findRoute = this.db.prepare(
      "SELECT data FROM attempts WHERE pool=? AND mode='live' AND ended IS NOT NULL AND json_extract(data,'$.model')=?",
    )
    this.unusualCounts = new Map()
    this.addGoogleCache()
  }
  // docs/karar-PAO-50A.md: older Google rows hold input and total without the
  // cache reads. Once per profile; the flag and the rows change together.
  addGoogleCache() {
    if (this.repo.get('google-cache-counted', false)) return
    this.repo.atomic(() => {
      this.db.exec(
        "UPDATE attempts SET data=json_set(data,'$.meter.in',json_extract(data,'$.meter.in')+json_extract(data,'$.meter.cached')," +
          "'$.meter.total',json_extract(data,'$.meter.total')+json_extract(data,'$.meter.cached')) " +
          "WHERE pool='google' AND mode='live' AND ended IS NOT NULL AND json_extract(data,'$.meter.source')='reported' " +
          "AND json_extract(data,'$.meter.cached')>0 AND json_extract(data,'$.meter.in') IS NOT NULL AND json_extract(data,'$.meter.total') IS NOT NULL",
      )
      // Points per token were learned from the short totals: learn them again.
      const book = this.repo.get('book', null)
      if (book?.rates) {
        const rates = Object.fromEntries(Object.entries(book.rates).filter(([key]) => !key.startsWith('google/')))
        this.repo.set('book', { ...book, rates })
      }
      this.repo.set('google-cache-counted', true)
    })
  }
  // docs/karar-PAO-45A.md rule 13, over every stored call of the route. The screen
  // state asks often: a count stands until a live call of the same pool is stored.
  unusual(agent) {
    if (!agent.model) return 0
    const key = JSON.stringify([agent.pool, agent.model, agent.effort || ''])
    if (!this.unusualCounts.has(key)) {
      const calls = this.findRoute.all(agent.pool, agent.model).map((row) => JSON.parse(row.data))
      this.unusualCounts.set(key, unusualCalls(calls, agent))
    }
    return this.unusualCounts.get(key)
  }
  loadBook(base) {
    const from = Date.now() - 34 * DAY
    const calls = this.db
      .prepare('SELECT data FROM attempts WHERE at>=? OR ended IS NULL ORDER BY at,rowid')
      .all(from)
      .map((row) => JSON.parse(row.data))
    const index = new Set(calls.map((c) => c.id))
    for (const c of calls) this.saved.set(c, c.busy)
    for (const legacy of base.calls || []) {
      if (index.has(legacy.id) || (!legacy.busy && legacy.at < from)) continue
      const project = this.db.prepare('SELECT project FROM jobs WHERE id=?').get(legacy.run)?.project
      const actor = cast.find((a) => a.id === legacy.agent)
      calls.push({
        ...legacy,
        project: project || 'legacy',
        thread: legacy.run,
        label: actor?.name,
        look: actor?.look,
      })
    }
    return { ...base, calls }
  }
  persist(book, run) {
    const changed = []
    for (const t of book.calls) {
      if ((run && t.run !== run) || this.saved.get(t) === t.busy) continue
      this.put.run(
        t.id,
        t.project,
        t.thread,
        t.run,
        t.mode,
        t.at,
        t.finished ?? null,
        t.pool,
        JSON.stringify(metadata(t)),
      )
      changed.push(t)
    }
    if (changed.some((t) => !t.busy && t.mode === 'live')) this.finalizeReadings(changed)
    this.repo.set('book', { ...book, calls: [] })
    return changed
  }
  // This executes in the same SQLite transaction as the completed attempts. A crash
  // cannot leave an allocated sample pending or drop the last call's counters.
  finalizeReadings(changed) {
    const pending = this.repo.get('meter-pending', [])
    if (!pending.length) return
    const done = new Set(changed.filter((t) => !t.busy).map((t) => t.id))
    const keep = []
    for (const sample of pending) {
      if (!sample.ids.some((id) => done.has(id))) {
        keep.push(sample)
        continue
      }
      const related = sample.ids.map((id) => {
        const row = this.getLive.get(id)
        return row && JSON.parse(row.data)
      })
      if (related.some((t) => t?.busy)) {
        keep.push(sample)
        continue
      }
      for (const row of shares(sample, related)) this.putAllocation.run(...row)
    }
    if (keep.length !== pending.length) this.repo.set('meter-pending', keep)
  }
  committed(changed) {
    for (const c of changed) {
      this.saved.set(c, c.busy)
      if (c.busy || c.mode !== 'live') continue
      for (const key of this.unusualCounts.keys()) if (JSON.parse(key)[0] === c.pool) this.unusualCounts.delete(key)
    }
    if (changed.length) this.revision++
  }
  observe(snapshot, now = Date.now(), book) {
    // Compare fresh readings from the same clock, source, scope and reset cycle. The observed change
    // can include activity in other apps. Allocate only as a labelled estimate, never as reported cost.
    const baselines = this.repo.get('meter-baselines', {})
    const increments = [],
      deferred = []
    const rates = { ...book?.rates }
    let updated = false
    // Delivery can lag behind observation. Include a call that ended between the
    // meter's timestamp and receipt of its update, even after a restart.
    const select = this.db.prepare(
      "SELECT data FROM attempts WHERE pool=? AND mode='live' AND ended>? AND at<=?",
    )
    const active = this.db.prepare(
      "SELECT data FROM attempts WHERE pool=? AND mode='live' AND at<=? AND ended IS NULL",
    )
    for (const [pool, group] of Object.entries(snapshot?.providers || {})) {
      if (group.status !== 'ok' || group.manual) {
        if (group.manual || ['disabled', 'signed_out', 'blocked', 'managed_login'].includes(group.status)) {
          for (const key of Object.keys(baselines))
            if (key.startsWith(pool + '/')) {
              delete baselines[key]
              updated = true
            }
        }
        continue
      }
      for (const w of group.windows) {
        if (
          !['service', 'snapshot', 'header'].includes(w.source) ||
          w.observed > now + 120000 ||
          now - w.observed > 3600000 ||
          (w.reset && w.reset <= w.observed)
        )
          continue
        const key = [pool, w.period, w.scope].join('/')
        const prior = baselines[key]
        if (prior?.observed >= w.observed) continue
        baselines[key] = w
        updated = true
        if (
          !prior ||
          prior.source !== w.source ||
          !Number.isFinite(prior.reset) ||
          !Number.isFinite(w.reset) ||
          prior.reset <= w.observed ||
          Math.abs(w.reset - prior.reset) > 180000 ||
          w.observed - prior.observed > 1800000 ||
          w.used < prior.used
        )
          continue
        const delta = w.used - prior.used
        const money =
          w.money &&
          prior.money &&
          w.money.currency === prior.money.currency &&
          w.money.cap === prior.money.cap &&
          w.money.used >= prior.money.used
            ? w.money.used - prior.money.used
            : null
        if (delta <= 0 && !(money > 0)) continue
        const related = select
          .all(pool, prior.observed, w.observed)
          .map((v) => JSON.parse(v.data))
          .filter((t) => scopeMatches(w, group.windows, t))
        const running = active
          .all(pool, w.observed)
          .map((v) => JSON.parse(v.data))
          .filter((t) => t.busy && scopeMatches(w, group.windows, t))
        const sample = {
          period: w.period,
          scope: w.scope,
          observed: w.observed,
          points: delta,
          amount: money,
          currency: money == null ? null : w.money.currency,
        }
        if (running.length) {
          // A tray update can precede the CLI response. Freeze only the eligible IDs
          // now, then wait for their counters. Later calls never inherit an earlier delta.
          deferred.push({ ...sample, ids: [...related, ...running].map((t) => t.id) })
          continue
        }
        const rows = shares(sample, related)
        if (!rows.length) continue
        const tokens = related.reduce((n, t) => n + t.meter.total, 0)
        // Feed only complete reported counters to the capacity estimator. Never learn from a
        // rehearsal, manual reading or unconfirmed cost. Long gaps and reset crossings are skipped above.
        if (
          book &&
          delta > 0 &&
          related.every(
            (t) =>
              t.at >= prior.observed &&
              t.finished <= w.observed &&
              t.meter.source === 'reported' &&
              t.outcome === 'ok',
          ) &&
          delta / related.length <= 20 &&
          w.source !== 'manual'
        ) {
          rates[key] = [...(rates[key] || []).slice(-23), { at: w.observed, points: delta, tokens }]
        }
        increments.push(...rows)
      }
    }
    if (!updated) return
    this.repo.atomic(() => {
      for (const item of increments) this.putAllocation.run(...item)
      if (deferred.length)
        this.repo.set('meter-pending', [...this.repo.get('meter-pending', []), ...deferred])
      this.repo.set('meter-baselines', baselines)
      if (book) this.repo.set('book', { ...book, calls: [], rates })
    })
    if (book) book.rates = rates
    if (increments.length) this.revision++
  }
}
