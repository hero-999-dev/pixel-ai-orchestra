import { cleanTarget } from './catalog.mjs'
// Read-only queries shared by the live ledger and the independent report thread.
export class UsageReader {
  constructor(db) {
    this.db = db
    this.findTitle = this.db.prepare('SELECT title FROM jobs WHERE id=?')
  }
  bounds(mode, run = null, thread = null) {
    if (run)
      return this.db
        .prepare('SELECT MIN(at) AS first,MAX(at) AS last FROM attempts WHERE mode=? AND run=?')
        .get(mode, run)
    if (thread)
      return this.db
        .prepare('SELECT MIN(at) AS first,MAX(at) AS last FROM attempts WHERE mode=? AND thread=?')
        .get(mode, thread)
    return this.db.prepare('SELECT MIN(at) AS first,MAX(at) AS last FROM attempts WHERE mode=?').get(mode)
  }
  *rows(mode, from, to, run = null, thread = null) {
    const where =
      'WHERE t.mode=? AND t.at>=? AND t.at<?' + (run ? ' AND t.run=?' : thread ? ' AND t.thread=?' : '')
    const args = run || thread ? [mode, from, to, run || thread] : [mode, from, to]
    const allocations = this.db.prepare(
      'SELECT a.attempt,a.period,a.scope,a.observed,a.points,a.amount,a.currency,a.shared FROM attempts t JOIN allocations a ON t.id=a.attempt ' +
        where,
    )
    const byId = new Map()
    for (const { attempt, ...item } of allocations.iterate(...args)) {
      if (!byId.has(attempt)) byId.set(attempt, [])
      byId.get(attempt).push(item)
    }
    const query = this.db.prepare(
      'SELECT t.id,t.data FROM attempts t ' + where + ' ORDER BY t.at DESC,t.rowid DESC',
    )
    for (const row of query.iterate(...args)) {
      const t = JSON.parse(row.data)
      t.allocations = byId.get(row.id) || []
      yield t
    }
  }
  // docs/karar-PAO-22D.md rule 2. Live jobs' fixed check codes, read from the
  // performance index. Older rows without them, or a database without the
  // index, simply return nothing.
  checks(runs) {
    const out = new Map()
    try {
      this.findChecks ??= this.db.prepare('SELECT job,data FROM workSignals WHERE job=?')
    } catch {
      return out
    }
    for (const run of runs) {
      const row = this.findChecks.get(run)
      if (!row) continue
      try {
        const value = JSON.parse(row.data)?.checks
        if (value) out.set(row.job, value)
      } catch {}
    }
    return out
  }
  // docs/karar-PAO-23A.md rule 7. Only a live job's own target and status;
  // a job without a target, or an older job, is simply absent.
  targets(runs) {
    const out = new Map()
    try {
      this.findTarget ??= this.db.prepare(
        "SELECT id,status,json_extract(data,'$.rules.tokenTarget') AS target FROM jobs WHERE id=? AND mode='live'",
      )
    } catch {
      return out
    }
    for (const run of runs) {
      let row
      try {
        row = this.findTarget.get(run)
      } catch {
        continue
      }
      const target = cleanTarget(row?.target)
      if (target != null) out.set(row.id, { target, status: row.status })
    }
    return out
  }
  // docs/karar-PAO-38A.md rules 2 and 3. Live jobs grouped with the tasks opened
  // to revise them. The links come from the small workSignals rows, so the text
  // of unrelated jobs is never read.
  chains(runs) {
    const parents = new Map(),
      children = new Map()
    try {
      this.findJob ??= this.db.prepare(
        "SELECT id,status,json_extract(data,'$.accepted') AS accepted,json_extract(data,'$.direct') AS direct FROM jobs WHERE id=? AND mode='live'",
      )
      this.findLinks ??= this.db.prepare(
        "SELECT job,json_extract(data,'$.revisionOf') AS parent FROM workSignals WHERE instr(data,'\"revisionOf\"')>0 AND json_valid(data)",
      )
      for (const { job, parent } of this.findLinks.iterate()) {
        if (typeof parent !== 'string' || !parent) continue
        parents.set(job, parent)
        if (!children.has(parent)) children.set(parent, [])
        children.get(parent).push(job)
      }
    } catch {
      return []
    }
    const jobs = new Map()
    const read = (id) => {
      if (!jobs.has(id)) jobs.set(id, this.findJob.get(id) || null)
      return jobs.get(id)
    }
    const used = new Set(),
      out = []
    for (const run of runs) {
      if (used.has(run) || !read(run)) continue
      let root = run
      const path = new Set([run])
      while (parents.has(root) && !path.has(parents.get(root)) && read(parents.get(root))) {
        root = parents.get(root)
        path.add(root)
      }
      const chain = [],
        queue = [root]
      while (queue.length) {
        const id = queue.pop()
        if (used.has(id)) continue
        used.add(id)
        const row = read(id)
        if (!row) continue
        chain.push({ id, status: row.status, accepted: !!row.accepted, direct: !!row.direct })
        queue.push(...(children.get(id) || []))
      }
      if (chain.length) out.push(chain)
    }
    return out
  }
  title(id) {
    return this.findTitle.get(id)?.title
  }
  attempts(run) {
    return this.db
      .prepare('SELECT data FROM attempts WHERE run=? ORDER BY at,rowid')
      .all(run)
      .map((r) => JSON.parse(r.data))
  }
}
