import { hostedVariant } from './model-labels.mjs'

// Compare the requested route. An agent seat can change model and effort, and the
// same model can be served under several subscriptions with different limits.
export function sameRoute(t, agent) {
  if (!t.model || t.model !== agent.model || t.pool !== agent.pool) return false
  // PAO-25C: a lowered call is compared by its seat's own level.
  const effort = (x) => (x.seatEffort ?? x.effort) || hostedVariant(x.model).effort
  return effort(t) === effort(agent)
}
function median(values) {
  if (!values.length) return null
  const sorted = values.slice().sort((a, b) => a - b)
  return (sorted[Math.floor((values.length - 1) / 2)] + sorted[Math.floor(values.length / 2)]) / 2
}
export function recentPerformance(calls, agent) {
  const rows = calls.filter((t) => t.mode === 'live' && !t.busy && t.outcome && sameRoute(t, agent))
  const ok = rows.filter((t) => t.outcome === 'ok')
  const measured = ok.filter(
    (t) => t.meter?.source === 'reported' && Number.isFinite(t.meter.total) && t.meter.total >= 0,
  )
  const times = ok.filter((t) => Number.isFinite(t.finished) && Number.isFinite(t.at) && t.finished >= t.at)
  const last = measured.sort((a, b) => (b.finished ?? b.at) - (a.finished ?? a.at))[0]
  return {
    calls: rows.length,
    ok: ok.length,
    reported: measured.length,
    medianTokens: median(measured.map((t) => t.meter.total)),
    medianMs: median(times.map((t) => t.finished - t.at)),
    recent: last?.meter.total ?? null,
    reasoning: last?.meter.reasoning ?? null,
  }
}
// Parallel calls share clock time. Keep process time and the union of active
// intervals separate, excluding gaps for approvals, outages and quota resets.
export const workflowOf = (t) =>
  t.stage === 'chat' ? 'solo' : ['solo', 'pair', 'squad', 'discuss'].includes(t.workflow) ? t.workflow : 'crew'
export function workload() {
  const spans = []
  const durations = []
  const seen = new Set()
  const solo = { calls: 0, tokens: 0, ok: 0, unmeasured: 0, results: 0, activeMs: 0, runs: 0 }
  const crew = { ...solo },
    pair = { ...solo },
    squad = { ...solo },
    discuss = { ...solo },
    modes = { solo, pair, squad, crew, discuss }
  // A job may change its workflow, for example from one model to a pair. It counts once,
  // where its newest call ran. Calls, tokens and time stay with the workflow that used them.
  const last = new Map(),
    moved = new Set()
  const audit = { pass: 0, revise: 0, uncertain: 0, failed: 0 }
  // Two overlapping questions, not a partition. A failed check is both
  // quality work and an unsuccessful attempt, never two billable calls.
  const auditCost = { calls: 0, tokens: 0, missing: 0, estimated: 0 }
  const failedCost = { ...auditCost }
  const account = (row, t) => {
    row.calls++
    if (t.meter?.total == null) row.missing++
    else {
      row.tokens += t.meter.total
      if (t.meter.source !== 'reported') row.estimated++
    }
  }
  let coordination = 0,
    processMs = 0
  function record(t) {
    if (t.busy) return
    seen.add(t.run)
    const key = workflowOf(t)
    const bucket = modes[key]
    const at = Number.isFinite(t.at) ? t.at : -Infinity,
      known = last.get(t.run)
    if (known && known.key !== key) moved.add(t.run)
    if (!known || at > known.at) last.set(t.run, { at, key })
    const tokens = t.meter?.total
    bucket.calls++
    if (tokens == null) bucket.unmeasured++
    else bucket.tokens += tokens
    if (t.outcome === 'ok') {
      bucket.ok++
      if (['final', 'chat', 'joint'].includes(t.stage)) bucket.results++
    } else account(failedCost, t)
    if (['lead', 'plan', 'review', 'vote', 'quality', 'opinion', 'joint', 'options', 'ballot'].includes(t.stage)) coordination += tokens || 0
    if (t.stage === 'quality') {
      account(auditCost, t)
      if (t.outcome !== 'ok') audit.failed++
      else if (['pass', 'revise', 'uncertain'].includes(t.verdict)) audit[t.verdict]++
    }
    if (Number.isFinite(t.at) && Number.isFinite(t.finished) && t.finished >= t.at) {
      spans.push([t.at, t.finished, key])
      durations.push(t.finished - t.at)
      processMs += t.finished - t.at
    }
  }
  function result() {
    let activeMs = 0,
      edge = -Infinity
    const right = { solo: -Infinity, pair: -Infinity, squad: -Infinity, crew: -Infinity, discuss: -Infinity }
    for (const key of Object.keys(modes)) {
      modes[key].activeMs = 0
      modes[key].runs = 0
    }
    for (const { key } of last.values()) modes[key].runs++
    for (const [start, end, key] of spans.sort((a, b) => a[0] - b[0])) {
      activeMs += Math.max(0, end - Math.max(start, edge))
      edge = Math.max(end, edge)
      modes[key].activeMs += Math.max(0, end - Math.max(start, right[key]))
      right[key] = Math.max(end, right[key])
    }
    durations.sort((a, b) => a - b)
    const n = durations.length,
      medianMs = n ? (durations[Math.floor((n - 1) / 2)] + durations[Math.floor(n / 2)]) / 2 : null
    return {
      runs: seen.size,
      moved: moved.size,
      processMs,
      activeMs,
      medianMs,
      coordination,
      failedTokens: failedCost.tokens,
      failedCost,
      auditCost,
      audit,
      solo,
      pair,
      squad,
      crew,
      discuss,
    }
  }
  return { record, result }
}

// docs/karar-PAO-22D.md rules 1-3. Only the fixed codes and booleans of
// j.checks ever reach analytics or the CSV: no output, command, path or text.
const CHECK_CODES = new Set(['none', 'skipped', 'passed', 'failed', 'stale', 'empty', 'error'])
const NO_EVIDENCE = new Set(['stale', 'empty', 'error', 'skipped'])
export function cleanChecks(c) {
  if (!c || typeof c !== 'object' || !CHECK_CODES.has(c.status)) return null
  return {
    auto: c.auto === true,
    status: c.status,
    repaired: c.repaired === true,
    skippedQuality: c.skippedQuality === true,
  }
}
// Jobs are counted once when any of their calls matches the selected period
// and filter. Skipped audits are a count; a token value is only an estimate
// from at least 3 measured audit calls in the same selection.
export function localChecks() {
  const runs = new Set()
  const audits = []
  // PAO-22E 1.2: a running call is not counted. 3.1: only successful audit
  // calls with a positive reported total are a basis for the estimate.
  function record(t) {
    if (t.busy) return
    if (typeof t.run === 'string' && t.run) runs.add(t.run)
    if (
      t.stage === 'quality' &&
      t.outcome === 'ok' &&
      t.meter?.source === 'reported' &&
      Number.isFinite(t.meter.total) &&
      t.meter.total > 0
    )
      audits.push(t.meter.total)
  }
  function result(lookup) {
    const out = { jobs: 0, ran: 0, firstPass: 0, repairedPass: 0, failed: 0, noEvidence: 0, skippedQuality: 0 }
    const found = runs.size && lookup ? lookup([...runs]) : null
    for (const run of runs) {
      const c = cleanChecks(found?.get(run))
      if (c?.skippedQuality) out.skippedQuality++
      if (!c || c.status === 'none') continue
      out.jobs++
      if (c.auto) out.ran++
      if (c.status === 'passed') out[c.repaired ? 'repairedPass' : 'firstPass']++
      else if (c.status === 'failed') out.failed++
      else if (NO_EVIDENCE.has(c.status)) out.noEvidence++
    }
    const middle = median(audits)
    out.auditSamples = audits.length
    out.estimate = out.skippedQuality > 0 && audits.length >= 3 ? Math.round(middle * out.skippedQuality) : null
    return out
  }
  return { record, result }
}
