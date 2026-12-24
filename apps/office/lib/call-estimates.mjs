import { trackFor } from './performance.mjs'

// Match the exact subscription, model, effort, domain, stage and project.
// Never use a token count inferred from text, another provider or a failed
// attempt. These records are for the user, never an input to a spending cap.
export function stepReference(profiles, project, agent, request, stage) {
  const group = trackFor(profiles, project, agent, request, stage)
  if (!group || !Number.isSafeInteger(group.tokenSamples) || group.tokenSamples <= 0) return null
  const q = group.referenceTokens
  if (
    !q ||
    ![q.low, q.middle, q.high].every((n) => Number.isSafeInteger(n) && n > 0) ||
    q.low > q.middle ||
    q.high < q.middle
  )
    return null
  const n = group.tokenSamples
  return { samples: n, low: q.low, middle: q.middle, high: q.high, typical: n >= 3 }
}
export function summarizeReferences(steps, ready) {
  const total = steps.length
  const refs = steps.map((s) => s.reference).filter(Boolean)
  const covered = refs.filter((v) => v.typical)
  const count = covered.length
  const complete = !!ready && total > 0 && count === total
  const result = { total, linked: refs.length, covered: count, complete }
  if (!count) return result
  // Sum marginal medians only. Quartiles for each step are not an interval
  // for the whole plan, particularly for branches that run concurrently.
  result.subtotal = covered.reduce((n, r) => n + r.middle, 0)
  if (complete) result.typical = result.subtotal
  return result
}
