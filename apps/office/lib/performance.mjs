import { hostedVariant } from './model-labels.mjs'
import { scoreTrack } from './track.mjs'
import { taskDomain } from './benchmarks.mjs'
import { contributorIdentity } from './catalog.mjs'
import { cleanChecks } from './efficiency.mjs'

const DAY = 86400000
const STAGES = ['chat', 'plan', 'branch', 'review', 'reply', 'vote', 'final', 'quality']
const neutrals = new Set([
  'budget',
  'cancelled',
  'interrupted',
  'quota',
  'auth',
  'network',
  'billing',
  'setup',
  'context',
  'aborted',
  'provider',
  'model',
])
const tallyFields = [
  'approved',
  'declined',
  'accepted',
  'proposed',
  'applied',
  'rewritten',
  'replaced',
  'edits',
  'passes',
  'fixes',
  'testsOk',
  'testsBad',
  // docs/karar-PAO-22D.md rule 4. Display only: scoreTrack never reads them.
  'delivered',
  'firstTime',
]
// PAO-25C: a call lowered by stage effort keeps its seat's level in
// `seatEffort`; the key is always the seat (model and own level).
const key = (a) =>
  JSON.stringify([a.pool, a.model || '', (a.seatEffort ?? a.effort) || hostedVariant(a.model).effort || ''])
const cycle = (domain, stage) => domain + '/' + stage
const counters = () => Object.fromEntries(tallyFields.map((k) => [k, 0]))

// Only numeric evidence and route identifiers survive here. No notes, prompts,
// paths or code. One row per job is replaced on edit, undo, rating or reopen.
export function signals(j) {
  const domain = taskDomain({ request: j.request || '' }, { stage: 'branch' })
  // PAO-69A: a plan is not a delivery and says nothing about who writes well.
  if (j.discuss) return { domain, rows: [], checks: cleanChecks(j.checks) }
  const rows = new Map()
  const actor = (x) => x?.route || j.team?.find((a) => a.id === (x?.agent || x?.from))
  const row = (a, stage) => {
    if (!a?.pool || !STAGES.includes(stage)) return null
    const id = key(a)
    const group = id + '/' + stage
    if (!rows.has(group)) rows.set(group, { id, stage, ...counters() })
    return rows.get(group)
  }
  const author = actor(j.final)
  const delivery = row(author, j.direct ? 'chat' : 'final')
  if (delivery) {
    if (j.accepted && j.status === 'done') delivery.accepted++
    if (j.rating === 'useful') delivery.approved++
    if (j.rating === 'improve') delivery.declined++
  }
  const paths = new Map()
  for (const f of j.files || []) {
    // PAO-45A: a stopped worker's half file is nobody's result. The heir's version is.
    if (f.downloadOnly || f.incomplete || f.restricted || f.interrupted || !f.name) continue
    const path = f.name.toLowerCase()
    if (!paths.has(path)) paths.set(path, [])
    paths.get(path).push(f)
  }
  const tested = new Set()
  let ownerChanged = false
  // PAO-22E 4.1: rework of the delivery means the deliverer's own version of a
  // file was not the one applied: the owner's edit or another model's version
  // went in instead, whichever came first. A branch draft that the manager's
  // final version supersedes is the normal merge, not rework.
  const authorKey = author?.pool ? key(author) : null
  let reworkedDelivery = false
  for (const versions of paths.values()) {
    const chosen = versions.find((f) => f.applied)
    const latest = new Map()
    const appliedIndex = chosen ? versions.indexOf(chosen) : -1
    for (const f of versions) {
      if (f.from === 'owner' || f.editedFrom) continue
      const a = actor(f)
      if (a?.pool) latest.set(key(a), f)
    }
    const selected = chosen && chosen.from !== 'owner' && !chosen.editedFrom ? actor(chosen) : null
    if (chosen && !selected) ownerChanged = true
    if (authorKey && chosen && latest.has(authorKey)) {
      if (!selected) reworkedDelivery = true
      else if (
        selected.pool &&
        key(selected) !== authorKey &&
        contributorIdentity(selected) !== contributorIdentity(author)
      )
        reworkedDelivery = true
    }
    for (const [k, draft] of latest) {
      const current = selected && k === key(selected) ? chosen : draft
      const item = row(actor(current), current.stage || 'final')
      if (!item) continue
      item.proposed++
      if (!chosen) continue
      if (selected && key(selected) === k) {
        item.applied++
        tested.add(item)
      } else if (versions.indexOf(draft) < appliedIndex) {
        // Count only a later applied version, never a pending alternative.
        if (!selected) {
          item.edits++
          item.rewritten++
        } else if (contributorIdentity(selected) !== contributorIdentity(actor(draft))) {
          item.replaced++
          item.rewritten++
        }
      }
    }
  }
  // Project tests are attributable only for one unambiguous original author.
  if (tested.size === 1 && !ownerChanged && j.test && !j.test.empty && !j.test.stale && j.test.code >= 0) {
    const target = [...tested][0]
    target[j.test.code === 0 ? 'testsOk' : 'testsBad']++
  }
  // A reviewer flag describes a delivery, not a bug count or reviewer failure.
  // Never score local rewrites or an unrelated branch as the manager's code.
  const audit = [...(j.auditHistory || []), j.quality].filter(Boolean).find((q) => {
    const reviewer = actor(q)
    if (
      !author ||
      !reviewer ||
      contributorIdentity(author) === contributorIdentity(reviewer) ||
      !['pass', 'revise'].includes(q.verdict) ||
      q.stale
    )
      return false
    const checked = q.checkedIds || []
    if (!checked.length) return !paths.size
    return checked.every((id) => {
      const f = j.files.find((f) => f.id === id)
      const a = actor(f)
      return f && !f.editedFrom && f.from !== 'owner' && a && key(a) === key(author)
    })
  })
  if (audit && delivery) delivery[audit.verdict === 'pass' ? 'passes' : 'fixes']++
  // docs/karar-PAO-22D.md rule 4. A delivered task counts as a first-time
  // success only when it was accepted without a test repair call, a failed
  // local test, rework (a reopened review, the deliverer's own file edited by
  // the owner or replaced by another model, a later revision task or any
  // recorded repair call: see buildProfiles) or any "revise" verdict.
  // PAO-22E 4.3: a delivery the owner has not decided on yet (still in review,
  // never reopened) is not in the denominator.
  const checks = cleanChecks(j.checks)
  // PAO-51A: closing a reopened review without approval must not erase its recorded rework.
  const decided =
    j.status === 'done' || ((j.status === 'review' || (j.status === 'cancelled' && j.closed)) && Number(j.reopened) > 0)
  if (delivery && !j.direct && j.final && decided) {
    delivery.delivered++
    const revised = [...(j.auditHistory || []), j.quality].some((q) => q?.verdict === 'revise')
    const reworked = Number(j.reopened) > 0 || reworkedDelivery
    if (j.accepted && j.status === 'done' && !checks?.repaired && checks?.status !== 'failed' && !revised && !reworked)
      delivery.firstTime++
  }
  const revisionOf = typeof j.revisionOf?.id === 'string' && j.revisionOf.id ? j.revisionOf.id : undefined
  return { domain, rows: [...rows.values()], checks, ...(revisionOf ? { revisionOf } : {}) }
}

function bucket() {
  return {
    ...counters(),
    calls: 0,
    eligible: 0,
    ok: 0,
    reported: 0,
    tokens: 0,
    times: [],
    amounts: [],
    unmetered: 0,
  }
}
// Route-only display counters (PAO-22E 5.1, 5.2). scoreTrack never reads them.
const extras = () => ({ repairTokens: 0, repairReported: 0, repairUnmetered: 0, revisedAccepted: 0 })
function median(values) {
  if (!values.length) return null
  values.sort((a, b) => a - b)
  return (values[(values.length - 1) >> 1] + values[values.length >> 1]) / 2
}
function summarize(b) {
  b.tokenSamples = b.amounts.filter((n) => Number.isSafeInteger(n) && n > 0).length
  b.timeSamples = b.times.length
  b.medianMs = median(b.times)
  b.medianTokens = median(b.amounts)
  // Keep the summary compact. Positive values are required for budgeting:
  // a zero receipt alone is not evidence that a future call will be free.
  const amounts = b.amounts.filter((n) => Number.isSafeInteger(n) && n > 0)
  if (amounts.length) {
    const quantile = (q) => {
      const position = (amounts.length - 1) * q
      const left = Math.floor(position),
        delta = position - left
      return Math.round(amounts[left] * (1 - delta) + amounts[Math.ceil(position)] * delta)
    }
    b.referenceTokens = { middle: quantile(0.5), low: quantile(0.25), high: quantile(0.75) }
  }
  delete b.times
  delete b.amounts
}
export function buildProfiles(calls, records, project, now = Date.now()) {
  const byRun = new Map(records.map((x) => [x.job, x]))
  const routes = new Map(),
    types = new Map()
  const add = (id, domain, stage) => {
    if (!routes.has(id)) routes.set(id, { ...bucket(), ...extras(), categories: {} })
    const r = routes.get(id)
    const label = cycle(domain, stage)
    if (!r.categories[label]) {
      const group = (r.categories[label] = { domain, stage, ...bucket() })
      if (!types.has(label)) types.set(label, [])
      types.get(label).push(group)
    }
    return [r, r.categories[label]]
  }
  const seen = new Set()
  // A later revision task means the earlier delivery needed rework.
  const reworked = new Set(records.map((x) => x.revisionOf).filter(Boolean))
  // PAO-22E 4.2 and 5.1: a recorded repair call (also a failed one) rules out
  // a first-time success. Its tokens are kept apart from the STAGES buckets so
  // routing scores stay exactly as before; only acceptedTokens reads them.
  const repaired = new Set(),
    repairCalls = []
  for (const t of calls) {
    if (t?.stage === 'repair' || t?.stage === 'fix') {
      if (t.project === project && t.mode === 'live' && byRun.has(t.run)) {
        repaired.add(t.run)
        if (!t.busy && t.outcome && t.pool && t.at >= now - 30 * DAY && t.at <= now) repairCalls.push(t)
      }
      continue
    }
    if (
      t.project !== project ||
      t.mode !== 'live' ||
      t.busy ||
      !t.outcome ||
      !t.pool ||
      !STAGES.includes(t.stage) ||
      !(t.at >= now - 30 * DAY && t.at <= now) ||
      !byRun.has(t.run)
    )
      continue
    const record = byRun.get(t.run)
    const id = key(t)
    seen.add(JSON.stringify([t.run, id, t.stage]))
    for (const b of add(id, record.domain, t.stage)) {
      b.calls++
      if (!neutrals.has(t.outcome)) b.eligible++
      if (t.outcome === 'ok') b.ok++
      const measured = t.meter?.source === 'reported' && Number.isFinite(t.meter.total) && t.meter.total >= 0
      if (measured) {
        b.reported++
        b.tokens += t.meter.total
      } else b.unmetered++
      if (t.outcome === 'ok') {
        if (measured) b.amounts.push(t.meter.total)
        if (Number.isFinite(t.finished) && t.finished > t.at) b.times.push(t.finished - t.at)
      }
    }
  }
  for (const t of repairCalls) {
    const r = routes.get(key(t))
    if (!r) continue
    if (t.meter?.source === 'reported' && Number.isFinite(t.meter.total) && t.meter.total >= 0) {
      r.repairReported++
      r.repairTokens += t.meter.total
    } else r.repairUnmetered++
  }
  for (const { job, domain, rows, checks } of records) {
    const notFirst = reworked.has(job) || repaired.has(job) || checks?.status === 'failed'
    for (const e of rows) {
      if (!seen.has(JSON.stringify([job, e.id, e.stage]))) continue
      const targets = add(e.id, domain, e.stage)
      for (const target of targets)
        for (const field of tallyFields) target[field] += field === 'firstTime' && notFirst ? 0 : e[field] || 0
      // PAO-22E 5.2: a delivery that later needed a revision task is not an
      // accepted delivery for the per-task token figure. Its tokens stay.
      if (reworked.has(job)) targets[0].revisedAccepted += e.accepted || 0
    }
  }
  for (const r of routes.values()) summarize(r)
  for (const group of types.values()) {
    const timePeers = group.filter((b) => b.times.length >= 3)
    const tokenPeers = group.filter((b) => b.amounts.length >= 3)
    for (const b of group) summarize(b)
    for (const b of group) {
      const peers = (list, k) => {
        if (!list.includes(b) || !(b[k] > 0)) return null
        const base = median(list.filter((x) => x !== b && x[k] > 0).map((x) => x[k]))
        return base ? Math.max(0.5, Math.min(2, base / b[k])) : null
      }
      b.faster = peers(timePeers, 'medianMs')
      b.leaner = peers(tokenPeers, 'medianTokens')
      Object.assign(b, scoreTrack({ ...b, calls: b.eligible }))
    }
  }
  return { project, routes }
}
// docs/karar-PAO-22D.md rules 4 and 5, for the "Ekip performansı" window.
// Below 3 deliveries there is no rate, only the counts.
export function firstTimeShare(b) {
  const total = b?.delivered || 0
  if (!total) return null
  const ok = Math.min(total, b.firstTime || 0)
  return { ok, total, rate: total >= 3 ? (100 * ok) / total : null }
}
// Measured tokens of the route per accepted delivery. Unknown usage is never
// zero: with unmeasured calls the value is a lower bound, with no measured
// call there is no value. Without an accepted delivery there is nothing.
// Repair calls of the route are part of its cost (PAO-22E 5.1); deliveries
// that later needed a revision task are not accepted ones (5.2).
export function acceptedTokens(b) {
  const accepted = (b?.accepted || 0) - (b?.revisedAccepted || 0)
  if (!(accepted > 0)) return null
  const reported = (b.reported || 0) + (b.repairReported || 0)
  if (!(reported > 0)) return { tokens: null, atLeast: false }
  const tokens = (b.tokens || 0) + (b.repairTokens || 0)
  return { tokens: Math.round(tokens / accepted), atLeast: (b.unmetered || 0) + (b.repairUnmetered || 0) > 0 }
}
export const routeProfile = (profiles, a) => profiles?.routes.get(key(a)) || null
export function trackFor(profiles, project, agent, request, stage) {
  if (!profiles || profiles.project !== project) return null
  const domain = taskDomain({ request }, { stage: 'branch' })
  return routeProfile(profiles, agent)?.categories[cycle(domain, stage)] || null
}

// Index the existing ledger's most recent month once. No account data or job
// content is ever sent to another provider. FK deletion follows the job.
// PAO-22E 1.1/10.1: rows from before the check codes are indexed once more,
// a bounded slice per start. A stored high-water mark (the last job rowid
// examined) means a finished pass never scans again and a malformed row is
// read once only. Jobs that were created or finished in the last 31 days count.
const BACKFILL = 200
export class PerformanceIndex {
  constructor(db, { backfill = BACKFILL } = {}) {
    this.db = db
    db.exec(
      'CREATE TABLE IF NOT EXISTS workSignals(job TEXT PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,project TEXT NOT NULL,created INTEGER NOT NULL,data TEXT NOT NULL); CREATE INDEX IF NOT EXISTS signals_project ON workSignals(project,created DESC);' +
        'CREATE TABLE IF NOT EXISTS workSignalsMeta(key TEXT PRIMARY KEY,value INTEGER NOT NULL)',
    )
    this.put = db.prepare(
      'INSERT INTO workSignals(job,project,created,data) VALUES(?,?,?,?) ON CONFLICT(job) DO UPDATE SET data=excluded.data,created=excluded.created',
    )
    this.backfill(Math.max(0, Math.floor(Number(backfill) || 0)))
  }
  backfill(limit) {
    const db = this.db
    const mark = db.prepare("SELECT value FROM workSignalsMeta WHERE key='checks'").get()
    const top = db.prepare('SELECT ifnull(max(rowid),0) AS n FROM jobs').get().n
    let cursor = mark ? mark.value : 0
    if (cursor >= top) return
    const older = db.prepare(
      "SELECT j.rowid AS seq,j.id,j.project,j.data FROM jobs j LEFT JOIN workSignals s ON j.id=s.job WHERE j.rowid>? AND j.rowid<=? AND j.mode='live' AND (s.job IS NULL OR instr(s.data,'\"checks\":')=0) AND (j.created>=? OR (json_valid(j.data) AND json_extract(j.data,'$.finished')>=?)) ORDER BY j.rowid LIMIT ?",
    )
    const since = Date.now() - 31 * DAY
    let left = limit
    for (;;) {
      if (left <= 0) break
      const size = Math.min(50, left)
      const batch = older.all(cursor, top, since, since, size)
      for (const row of batch) {
        cursor = row.seq
        left--
        let j
        try {
          j = JSON.parse(row.data)
        } catch {
          continue
        }
        // Historical rows can be incomplete. Never let a malformed record
        // crowd out later rows or contribute data to a different project.
        if (
          j?.mode === 'live' &&
          j.projectId === row.project &&
          j.id === row.id &&
          Number.isFinite(j.created) &&
          Array.isArray(j.team) &&
          Array.isArray(j.files) &&
          Array.isArray(j.events)
        )
          this.save(j)
      }
      if (batch.length < size) {
        cursor = top
        break
      }
    }
    db.prepare(
      "INSERT INTO workSignalsMeta(key,value) VALUES('checks',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    ).run(cursor)
  }
  save(j) {
    if (j.mode !== 'live') return
    this.put.run(
      j.id,
      j.projectId,
      Math.max(j.created, j.finished || 0, ...(j.events || []).slice(-1).map((e) => e.at || 0)),
      JSON.stringify(signals(j)),
    )
    if (this.cache?.project === j.projectId) this.cache = null
  }
  get(project, calls, revision, now = Date.now()) {
    const slice = Math.floor(now / 60000)
    if (this.cache?.project === project && this.cache.slice === slice && this.cache.revision === revision)
      return this.cache.view
    const records = this.db
      .prepare('SELECT job,data FROM workSignals WHERE project=? AND created>=?')
      .all(project, now - 31 * DAY)
      .map((r) => ({ job: r.job, ...JSON.parse(r.data) }))
    const view = buildProfiles(calls, records, project, now)
    this.cache = { project, slice, revision, view }
    return view
  }
}
