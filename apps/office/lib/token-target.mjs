// docs/karar-PAO-23A.md: a per-job token target, measurement and display only.
// Nothing here is read by routing, approval, voting, the call cap, nextStep or
// the PAO-22A flow. Only the attempt's meter is used: never a request, file
// name or output.
import { tx, intl } from './i18n.mjs'
import { cleanTarget } from './catalog.mjs'

// Rule 2. Four fixed stage groups.
export const STAGE_GROUPS = Object.freeze({
  plan: Object.freeze(['lead', 'plan', 'vote', 'opinion', 'joint', 'options', 'ballot']),
  build: Object.freeze(['branch', 'reply', 'final', 'chat']),
  review: Object.freeze(['review', 'quality']),
  repair: Object.freeze(['repair', 'fix']),
})
export const groupOf = (stage) => Object.keys(STAGE_GROUPS).find((k) => STAGE_GROUPS[k].includes(stage)) || null

// Only a provider-reported counter is a measurement. An estimate, a partial
// reading, a rehearsal sample or a running call is not.
export const isMeasured = (t) =>
  t?.meter?.source === 'reported' && !t.busy && Number.isSafeInteger(t.meter.total) && t.meter.total >= 0

const blank = () => ({ used: 0, calls: 0, unmeasured: 0 })

// Rules 2 and 3. `used` is the measured sum; with any unmeasured or estimated
// call it is a lower bound (`atLeast`) and the count of those calls is kept.
export function jobTokens(calls, target) {
  const groups = { plan: blank(), build: blank(), review: blank(), repair: blank() }
  const out = { target: cleanTarget(target), used: 0, calls: 0, unmeasured: 0, groups }
  for (const t of calls || []) {
    if (!t || t.mode !== 'live') continue
    const g = groups[groupOf(t.stage)]
    out.calls++
    if (g) g.calls++
    if (isMeasured(t)) {
      out.used += t.meter.total
      if (g) g.used += t.meter.total
    } else {
      out.unmeasured++
      if (g) g.unmeasured++
    }
  }
  out.atLeast = out.unmeasured > 0
  out.over = out.target != null && out.used > out.target
  return out
}

// docs/karar-PAO-58A.md. Off unless the owner switched it on. Returns what was spent when
// the job must ask before its next call. `tokenAllow` is what the owner agreed to since.
export function targetPause(j, calls) {
  const target = cleanTarget(j?.rules?.tokenTarget)
  if (j?.mode !== 'live' || j.rules?.tokenStop !== true || target == null || j.qualityPending) return null
  const { used, atLeast } = jobTokens(calls.filter((t) => !t.busy), target)
  return used > Math.max(target, j.tokenAllow || 0) ? { used, target, atLeast } : null
}
const number = (n) => n.toLocaleString(intl())
// Rule 5. Numbers only; never any request text, file name or output. With
// an unmeasured or estimated call the total is a lower bound (rule 3).
export const targetNote = (used, target, atLeast = false) =>
  tx('Token hedefi aşıldı') + ' · ' + (atLeast ? tx('en az') + ' ' : '') + number(used) + ' / ' + number(target)

// PAO-23B item 1. Every attempt of one job: the stored rows (all of them, not
// the in-memory book's 34-day window) with the in-memory rows on top, so a
// call that has just settled counts with its final meter.
export function jobCalls(stored, live, run) {
  const out = new Map()
  for (const t of stored || []) if (t?.run === run && t.id != null) out.set(t.id, t)
  for (const t of live || []) if (t?.run === run && t.id != null) out.set(t.id, t)
  return [...out.values()]
}

// Rule 5. Returns the note once, the first time the measured total of a live
// job passes its target, and marks the job so it is never repeated. It does
// not touch the job's status, plan, calls or any routing input.
export function markTargetCrossing(j, calls) {
  const target = cleanTarget(j?.rules?.tokenTarget)
  if (!j || j.mode !== 'live' || target == null || j.tokenTargetNoted) return null
  let used = 0,
    unmeasured = 0
  for (const t of calls || []) {
    // A call still running (a parallel branch) has no result yet: it is
    // neither measured nor a settled unmeasured call at this moment.
    if (t?.run !== j.id || t.mode !== 'live' || t.busy) continue
    if (isMeasured(t)) used += t.meter.total
    else unmeasured++
  }
  if (used <= target) return null
  // Numbers only (rule 9); the count appears only when there is one.
  j.tokenTargetNoted = unmeasured ? { used, target, unmeasured } : { used, target }
  return targetNote(used, target, unmeasured > 0)
}

// Rule 6. Compare only a complete plan reference (`typical`) with the target.
export function planTarget(reference, target) {
  const goal = cleanTarget(target)
  if (goal == null) return null
  const typical = Number.isSafeInteger(reference?.typical) && reference.typical > 0 ? reference.typical : null
  return { target: goal, typical, none: typical == null, over: typical != null && typical > goal }
}

// Rule 7. One outcome per live job with a target. A job is counted once,
// using all of its attempts, not only those in the selected period.
// PAO-23B item 2: only review and done are finished. Every other status
// (cancelled, paused, blocked, limit, waiting, planReview, running) and a job
// with a running call is one "not finished" item, kept under the `running`
// key. A job over its target is "over" whatever its status.
const FINISHED = new Set(['review', 'done'])
export function classifyJob(totals, status) {
  if (totals.target == null) return null
  if (totals.over) return 'over'
  if (!FINISHED.has(status) || totals.busy) return 'running'
  return totals.unmeasured > 0 ? 'unmeasured' : 'within'
}
// docs/karar-PAO-38A.md. Display only, like the rest of this file.
export const CHAIN_MIN = 3
const CLOSED = new Set(['done', 'cancelled', 'blocked'])
export function chainCost(runs, ledger) {
  const out = { chains: 0, accepted: 0, unresolved: 0, open: 0, tokens: 0, unmeasured: 0, each: null }
  if (!runs?.size || !ledger?.chains) return out
  for (const jobs of ledger.chains([...runs])) {
    // Rule 3: a direct task counts only as part of a team chain.
    if (jobs.every((j) => j.direct)) continue
    out.chains++
    // Rule 4: an open task means the result is not known yet.
    if (jobs.some((j) => !CLOSED.has(j.status))) {
      out.open++
      continue
    }
    if (jobs.some((j) => j.status === 'done' && j.accepted)) out.accepted++
    else out.unresolved++
    for (const j of jobs) {
      const t = jobTokens(ledger.attempts(j.id), null)
      out.tokens += t.used
      out.unmeasured += t.unmeasured
    }
  }
  out.atLeast = out.unmeasured > 0
  if (out.accepted >= CHAIN_MIN) out.each = Math.round(out.tokens / out.accepted)
  return out
}
export function targetOutcomes(runs, ledger) {
  const out = { jobs: 0, within: 0, over: 0, unmeasured: 0, running: 0 }
  if (!runs.size || !ledger?.targets) return out
  for (const [run, info] of ledger.targets([...runs])) {
    const calls = ledger.attempts(run)
    const totals = jobTokens(calls, info.target)
    totals.busy = calls.some((t) => t?.busy)
    const kind = classifyJob(totals, info.status)
    if (!kind) continue
    out.jobs++
    out[kind]++
  }
  return out
}
