import { providers, cast } from './catalog.mjs'
import { tx } from './i18n.mjs'
import { OfficeError } from './capacity.mjs'
import { recordTrends } from './trends.mjs'
import { workload, workflowOf, localChecks, cleanChecks } from './efficiency.mjs'
import { displayModel, hostedVariant } from './model-labels.mjs'
import { chainCost, jobTokens, targetOutcomes } from './token-target.mjs'
const pad = (n) => String(n).padStart(2, '0')
export const monthKey = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1)
const dayKey = (d) => monthKey(d) + '-' + pad(d.getDate())
export function rangeFor(value, first, now = Date.now()) {
  const today = new Date(now)
  const dayStart = (offset) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset).getTime()
  if (value === 'today') return { id: value, from: dayStart(0), to: dayStart(1), unit: 'hour' }
  if (value === 'week') return { id: value, from: dayStart(-6), to: dayStart(1), unit: 'day' }
  if (value === 'all') {
    const d = new Date(Math.min(first || now, now))
    return {
      id: value,
      from: new Date(d.getFullYear(), d.getMonth(), 1).getTime(),
      to: new Date(today.getFullYear(), today.getMonth() + 1, 1).getTime(),
      unit: 'month',
    }
  }
  const id = typeof value === 'string' && /^(20\d\d)-(0[1-9]|1[012])$/.test(value) ? value : monthKey(today)
  const [year, month] = id.split('-').map(Number)
  return {
    id,
    from: new Date(year, month - 1, 1).getTime(),
    to: new Date(year, month, 1).getTime(),
    unit: 'day',
  }
}

const summary = () => ({
  tokens: 0,
  input: 0,
  output: 0,
  cache: 0,
  cacheWrite: 0,
  reasoning: 0,
  reported: 0,
  estimated: 0,
  unmeasured: 0,
  inputs: 0,
  outputs: 0,
  reads: 0,
  writes: 0,
  reasoningReports: 0,
  reportedCalls: 0,
  estimatedCalls: 0,
  calls: 0,
  active: 0,
  failed: 0,
  ok: 0,
  api: 0,
  priced: 0,
  held: 0,
  reference: 0,
  referenceCount: 0,
  limits: {},
  duration: 0,
  finished: 0,
})
function add(total, t) {
  const u = t.meter || {}
  total.calls++
  if (t.busy) total.active++
  else {
    if (t.outcome === 'ok') total.ok++
    else total.failed++
    total.finished++
    total.duration += Math.max(0, (t.finished || t.at) - t.at)
    if (u.total == null) total.unmeasured++
    else {
      total.tokens += u.total
      if (u.source === 'reported') {
        total.reported += u.total
        total.reportedCalls++
      } else {
        total.estimated += u.total
        total.estimatedCalls++
      }
    }
    if (u.in != null) total.inputs++
    if (u.out != null) total.outputs++
    if (u.cached != null) total.reads++
    if (u.written != null) total.writes++
    if (u.reasoning != null) total.reasoningReports++
    total.input += u.in || 0
    total.output += u.out || 0
    total.cache += u.cached || 0
    total.cacheWrite += u.written || 0
    total.reasoning += u.reasoning || 0
    if (u.referenceUsd > 0) {
      total.reference += u.referenceUsd
      total.referenceCount++
    }
  }
  if (t.hold) total.held += t.cost || 0
  else if (t.pricing) {
    total.api += t.cost || 0
    total.priced++
  }
  for (const a of t.allocations || []) {
    const key = [t.pool, a.period, a.scope, a.currency || ''].join('/')
    const target = (total.limits[key] ??= {
      pool: t.pool,
      period: a.period,
      scope: a.scope,
      points: 0,
      amount: null,
      currency: a.currency,
      observed: 0,
      shared: false,
    })
    target.points += a.points
    target.observed = Math.max(a.observed, target.observed)
    target.shared ||= a.shared > 1
    if (a.amount != null) target.amount = (target.amount || 0) + a.amount
  }
  return total
}

// PAO-25C item 3: a call lowered by stage effort (it has `seatEffort`) is
// shown and grouped under its seat: the seat's model and the seat's level.
const lowered = (t) => t.seatEffort !== undefined && t.seatEffort !== null
const seatModel = (t) => (lowered(t) ? t.model : t.meter?.effective || t.model)
const seatLevel = (t) => (lowered(t) ? t.seatEffort : t.effort)
function dimensions(t) {
  const model = seatModel(t) || t.agent
  const hosted = hostedVariant(model).effort
  const own = seatLevel(t)
  const level = own && own !== hosted ? '#' + own : ''
  return {
    model: t.pool + '/' + model + level,
    pool: t.pool,
    project: t.project,
    thread: t.thread,
    stage: t.stage,
  }
}
function callName(t) {
  const model = seatModel(t) || ''
  const base = cast.find((a) => a.id === t.agent)?.name
  const name = t.label || base || t.agent
  const display = displayModel({ model, name, effort: seatLevel(t) }, { compact: true })
  if (!model || !display) return name
  return name && name !== base && name !== display ? name + ' · ' + display : display
}
function describe(name, id, t, projects) {
  const common = { id, ...summary() }
  if (name === 'model')
    return {
      ...common,
      model: seatModel(t) || '',
      agent: t.agent,
      look: t.look,
      title: callName(t),
      effort: seatLevel(t) || hostedVariant(seatModel(t)).effort || null,
      pool: t.pool,
    }
  if (name === 'pool') return { ...common, title: providers[id]?.name || id }
  if (name === 'thread') return { ...common, project: t.project, at: t.at }
  if (name === 'project') return { ...common, title: projects.get(id) || tx('Eski proje') }
  return { ...common, title: id }
}
function bucketId(d, unit) {
  if (unit === 'hour') return dayKey(d) + 'T' + pad(d.getHours())
  return unit === 'month' ? monthKey(d) : dayKey(d)
}
function buckets(range) {
  const cells = new Map()
  const date = new Date(range.from)
  for (let n = 0; date.getTime() < range.to && n < 1500; n++) {
    const id = bucketId(date, range.unit)
    cells.set(id, { id, at: date.getTime(), ...summary(), split: {}, callSplit: {} })
    if (range.unit === 'hour') date.setHours(date.getHours() + 1)
    else if (range.unit === 'month') date.setMonth(date.getMonth() + 1)
    else date.setDate(date.getDate() + 1)
  }
  return cells
}
const keys = ['model', 'project', 'pool', 'thread', 'stage']
const order = (a, b) => b.tokens - a.tokens || b.calls - a.calls || a.id.localeCompare(b.id)
// A run is a single submitted turn. A thread can contain multiple turns, even across months.
export function runUsage(ledger, job) {
  const total = summary(),
    groups = new Map()
  if (!job) return null
  const calls = []
  for (const t of ledger.rows(job.mode, 0, Number.MAX_SAFE_INTEGER, job.id)) {
    add(total, t)
    calls.push(t)
    const id = dimensions(t).model
    if (!groups.has(id)) groups.set(id, describe('model', id, t))
    add(groups.get(id), t)
  }
  // docs/karar-PAO-23A.md rules 2-4. Live jobs only; a rehearsal never has one.
  const budget = job.mode === 'live' ? jobTokens(calls, job.rules?.tokenTarget) : null
  return { total, models: [...groups.values()].sort(order), budget }
}
function selectedRun(query) {
  if (query.run == null || query.run === '') return null
  if (typeof query.run !== 'string' || query.run.length > 128)
    throw new OfficeError('state', tx('Görev bulunamadı'))
  return query.run
}
function queryRange(period, run, bounds, now) {
  const range = rangeFor(period, bounds.first, now)
  if (run && period === 'all' && bounds.first != null) {
    const from = new Date(bounds.first),
      last = new Date(bounds.last)
    range.from = new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime()
    range.to = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1).getTime()
    range.unit =
      dayKey(from) === dayKey(last) ? 'hour' : range.to - range.from > 1500 * 86400000 ? 'month' : 'day'
  }
  return range
}

// Use the same elapsed local month for an ongoing period. Clamp March 29–31 to
// the end of February instead of silently including the first days of March.
export function comparisonRange(range, now) {
  if (!/^\d{4}-\d{2}$/.test(range.id)) return null
  const current = new Date(range.from),
    today = new Date(now)
  if (range.from > now) return null
  const month = current.getMonth() - 1,
    year = current.getFullYear()
  const from = new Date(year, month, 1).getTime()
  const partial = now < range.to
  const to = partial
    ? Math.min(
        range.from,
        new Date(
          year,
          month,
          today.getDate(),
          today.getHours(),
          today.getMinutes(),
          today.getSeconds(),
          today.getMilliseconds(),
        ).getTime(),
      )
    : range.from
  return { id: monthKey(new Date(from)), from, to, partial }
}
const matches = (filter, keysForCall) => keys.every((k) => !filter[k] || filter[k] === keysForCall[k])
function compareMonth(ledger, mode, range, filter, split, now) {
  const previous = comparisonRange(range, now)
  if (!previous) return null
  const total = summary(),
    groups = new Map()
  for (const t of ledger.rows(mode, previous.from, previous.to)) {
    const dim = dimensions(t)
    if (!matches(filter, dim)) continue
    add(total, t)
    const id = dim[split]
    if (!groups.has(id)) groups.set(id, { tokens: 0, calls: 0, measured: 0 })
    const g = groups.get(id)
    g.calls++
    if (t.meter?.total != null) {
      g.measured++
      g.tokens += t.meter.total
    }
  }
  return { range: previous, total, groups }
}

// Sum only monthly account-wide money. Short windows overlap and cannot be
// added to the monthly bill. Keep all other values on their individual rows.
export function subscriptionAmounts(row) {
  const amounts = new Map()
  for (const w of Object.values(row.limits || {})) {
    if (w.period !== 'month' || w.scope !== 'all' || !w.currency || w.amount == null) continue
    amounts.set(w.currency, (amounts.get(w.currency) || 0) + w.amount)
  }
  return [...amounts].map(([currency, amount]) => ({ currency, amount }))
}
export function analytics(ledger, projects, query = {}, now = Date.now()) {
  const mode = query.mode === 'demo' ? 'demo' : 'live'
  const projectNames = new Map(
    projects.map((p) => [p.id, p.kind === 'chat' ? tx('Projesiz sohbet') : p.name]),
  )
  const run = selectedRun(query),
    thread = run ? null : selectedRun({ run: query.thread })
  const bounds = ledger.bounds(mode, run, thread),
    range = queryRange(query.period, run || thread, bounds, now)
  const chart = buckets(range)
  const total = summary(),
    groups = {},
    choices = {},
    recent = []
  for (const k of keys) {
    groups[k] = new Map()
    choices[k] = new Map()
  }
  const split = keys.includes(query.split) ? query.split : 'model'
  const filter = query.filter || {}
  const childKey = split === 'model' ? 'project' : 'model'
  const items = new Map(),
    titles = new Map(),
    registry = new Map()
  const titleOf = (id) => {
    if (!titles.has(id)) titles.set(id, ledger.title(id) || null)
    return titles.get(id)
  }
  const comparison =
    run || thread || query.bucket ? null : compareMonth(ledger, mode, range, filter, split, now)
  const work = workload(),
    checks = localChecks(),
    targetRuns = new Set()
  for (const t of ledger.rows(mode, range.from, range.to, run, thread)) {
    const dimensionsForCall = dimensions(t)
    const matching = matches(filter, dimensionsForCall)
    for (const k of keys) {
      const id = dimensionsForCall[k]
      if (!choices[k].has(id)) choices[k].set(id, describe(k, id, t, projectNames))
    }
    if (!matching) continue
    const cell = chart.get(bucketId(new Date(t.at), range.unit))
    if (cell) {
      add(cell, t)
      const id = dimensionsForCall[split]
      cell.split[id] = (cell.split[id] || 0) + (t.meter?.total || 0)
      cell.callSplit[id] = (cell.callSplit[id] || 0) + 1
      recordTrends(registry, cell, id, t)
    }
    if (query.bucket && query.bucket !== cell?.id) continue
    work.record(t)
    checks.record(t)
    if (typeof t.run === 'string' && t.run) targetRuns.add(t.run)
    add(total, t)
    for (const k of keys) {
      const id = dimensionsForCall[k]
      if (!groups[k].has(id)) groups[k].set(id, describe(k, id, t, projectNames))
      add(groups[k].get(id), t)
    }
    const parent = dimensionsForCall[split],
      child = dimensionsForCall[childKey]
    if (!items.has(parent)) items.set(parent, new Map())
    const entries = items.get(parent)
    if (!entries.has(child)) entries.set(child, describe(childKey, child, t, projectNames))
    add(entries.get(child), t)
    if (recent.length < 80) recent.push({ ...t, title: titleOf(t.run), modelTitle: callName(t) })
  }
  const ordered = {},
    options = {}
  total.amounts = subscriptionAmounts(total)
  for (const k of keys) {
    ordered[k] = [...groups[k].values()].sort(order)
    options[k] = [...choices[k].values()].map(({ id, title, pool, model, project }) => ({
      id,
      title,
      pool,
      model,
      project,
    }))
    if (k === split) {
      for (const row of ordered[k]) {
        row.amounts = subscriptionAmounts(row)
        row.previous = comparison?.groups.get(row.id) || null
        row.children = [...items.get(row.id).values()].sort(order)
      }
    }
    if (k === 'thread') {
      for (const row of [...options[k], ...ordered[k]]) {
        row.title = titleOf(row.id)?.slice(0, 104) || tx('Silinen sohbet')
      }
    }
  }
  return {
    mode,
    run,
    thread,
    runTitle: run && bounds.first != null ? titleOf(run) : null,
    range,
    bounds,
    split,
    childKey,
    series: [...chart.values()],
    performance: work.result(),
    // Rehearsals never mix with live numbers (docs/karar-PAO-22D.md rule 6).
    localChecks: checks.result(mode === 'live' && ledger.checks ? (runs) => ledger.checks(runs) : null),
    // docs/karar-PAO-23A.md rules 7 and 9. Live jobs only.
    tokenTargets: mode === 'live' ? targetOutcomes(targetRuns, ledger) : null,
    // docs/karar-PAO-38A.md. Live team jobs only.
    chainCost: mode === 'live' ? chainCost(targetRuns, ledger) : null,
    total,
    groups: ordered,
    options,
    recent,
    previous: comparison ? { total: comparison.total, range: comparison.range } : null,
    trends: [...registry.values()].sort((a, b) => a.id.localeCompare(b.id)),
    updated: now,
    revision: ledger.revision,
  }
}

// Excel may interpret spreadsheet formula prefixes even inside quoted strings.
function csvCell(value) {
  if (value == null) return ''
  if (typeof value === 'number') return String(value)
  const s = String(value).replace(/[\r\n\t]/g, ' ')
  return '"' + (/^\s*[+=@-]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"'
}
export function csvReport(ledger, projects, query = {}, now = Date.now()) {
  const mode = query.mode === 'demo' ? 'demo' : 'live'
  const names = new Map(projects.map((p) => [p.id, p.kind === 'chat' ? tx('Projesiz sohbet') : p.name]))
  const run = selectedRun(query),
    thread = run ? null : selectedRun({ run: query.thread })
  const bounds = ledger.bounds(mode, run, thread)
  const range = queryRange(query.period, run || thread, bounds, now)
  const rows = [
    [
      'time_utc',
      'mode',
      'project',
      'project_id',
      'thread_id',
      'run_id',
      'agent',
      'model',
      'subscription',
      'stage',
      'status',
      'token_source',
      'input',
      'output',
      'total',
      'cache_read',
      'cache_written',
      'reasoning',
      'api_estimate_usd',
      'budget_hold_usd',
      'provider_reference_usd',
      'estimated_limit_points_by_window',
      'estimated_limit_amount_by_window',
      'effort',
      'duration_ms',
      'quality_verdict',
      'attempt_id',
      'workflow',
      'local_check',
      'local_check_auto',
      'local_check_repaired',
      'quality_skipped',
    ],
  ]
  const checked = new Map()
  const checksOf = (run) => {
    if (mode !== 'live' || !ledger.checks || typeof run !== 'string') return null
    if (!checked.has(run)) checked.set(run, cleanChecks(ledger.checks([run]).get(run)))
    return checked.get(run)
  }
  for (const t of ledger.rows(mode, range.from, range.to, run, thread)) {
    if (query.bucket && query.bucket !== bucketId(new Date(t.at), range.unit)) continue
    const dim = dimensions(t)
    if (!matches(query.filter || {}, dim)) continue
    const u = t.meter || {}
    const windows = t.allocations
    const c = checksOf(t.run)
    rows.push([
      new Date(t.at).toISOString(),
      mode,
      names.get(t.project),
      t.project,
      t.thread,
      t.run,
      t.label,
      seatModel(t),
      providers[t.pool]?.name,
      t.stage,
      t.busy ? 'active' : t.outcome,
      u.source,
      u.in,
      u.out,
      u.total,
      u.cached,
      u.written,
      u.reasoning,
      t.hold || !t.pricing ? null : t.cost,
      t.hold ? t.cost : null,
      u.referenceUsd > 0 ? u.referenceUsd : null,
      windows.map((a) => a.period + '/' + a.scope + '=' + a.points.toFixed(5)).join(' | '),
      windows
        .filter((a) => a.amount != null)
        .map((a) => a.period + '/' + a.scope + '=' + a.amount.toFixed(6) + ' ' + a.currency)
        .join(' | '),
      t.effort || hostedVariant(u.effective || t.model).effort,
      t.finished ? Math.max(0, t.finished - t.at) : null,
      t.verdict,
      t.id,
      workflowOf(t),
      c?.status,
      c ? String(c.auto) : null,
      c ? String(c.repaired) : null,
      c ? String(c.skippedQuality) : null,
    ])
  }
  if (rows.length === 1) throw new OfficeError('state', tx('Bu aralıkta aktarılacak çağrı yok.'))
  return '\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}
