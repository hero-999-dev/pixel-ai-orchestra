// docs/karar-PAO-45A.md. How many tokens is far too many for one call? Pure
// arithmetic over finished attempts, shared by the workflow and the screens.
import { sameRoute } from './efficiency.mjs'

export const CEILING_FLOOR = 400000
const HISTORY = 40,
  ENOUGH = 5,
  FACTOR = 3,
  UNUSUAL = 60000
const stages = new Set(['plan', 'branch', 'review', 'reply', 'vote', 'final', 'quality'])
const tokens = (n) => Number.isFinite(n) && n >= 0
const ended = (t) => t.finished ?? t.at

// Rule 2: only a team step of the Vibe pool that somebody else may take over.
export const canCap = (agent, call, key) =>
  agent.pool === 'mistral' && stages.has(call.stage) && !call.single && !call.noRetry && key !== 'recheck'

// Vibe holds its sub-agents against the same limit but reports them apart.
export const spentOf = (t) => (tokens(t?.meter?.total) ? t.meter.total + (t.sub?.total || 0) : null)

const finishedCalls = (calls, agent, stage) =>
  calls
    .filter((t) => t.mode === 'live' && !t.busy && t.outcome && t.stage === stage && sameRoute(t, agent))
    .sort((a, b) => ended(a) - ended(b))

// Rule 4. A stopped call counts with what it spent, so healthy growth lifts the ceiling.
function baseOf(rows) {
  const sizes = rows
    .filter((t) => ['ok', 'budget'].includes(t.outcome) && t.meter?.source === 'reported' && spentOf(t) != null)
    .slice(-HISTORY)
    .map(spentOf)
    .sort((a, b) => a - b)
  const n = sizes.length
  return { samples: n, base: n < ENOUGH ? null : sizes[n - Math.ceil(n / 10) - 1] }
}

export function ceilingFor(calls, agent, stage) {
  const rows = finishedCalls(calls, agent, stage)
  const { samples, base } = baseOf(rows)
  return {
    tokens: Math.ceil(Math.max(CEILING_FLOOR, FACTOR * (base || 0)) / 1000) * 1000,
    samples,
    // Rule 5: two stops among the last ten say the ceiling is wrong, not the calls.
    tripped: rows.slice(-10).filter((t) => t.outcome === 'budget').length >= 2,
  }
}

// Rule 13: calls of one route far above its usual size, without cached input.
export function unusualCalls(calls, agent) {
  let count = 0
  for (const stage of new Set(calls.map((t) => t.stage))) {
    const rows = finishedCalls(calls, agent, stage)
    const { base } = baseOf(rows)
    if (base == null) continue
    for (const { meter: m } of rows) {
      if (![m?.in, m?.out, m?.cached].every(tokens) || m.cached > m.in) continue
      const fresh = m.in + m.out - m.cached
      if (fresh > FACTOR * base && fresh > UNUSUAL) count++
    }
  }
  return count
}
