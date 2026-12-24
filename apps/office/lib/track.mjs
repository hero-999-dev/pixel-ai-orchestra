// Küçük örneklerde oranı nötre çeker.
const DEFAULT_PRIOR = 4

function toCount(value) {
  return Number.isFinite(value) ? Math.min(1e8, Math.max(0, Math.floor(value))) : 0
}

function rate(good, bad, prior = DEFAULT_PRIOR) {
  const g = toCount(good)
  const b = toCount(bad)
  const n = g + b
  if (n === 0) return null
  return {
    score: (g + prior / 2) / (n + prior),
    reliability: n / (n + prior),
  }
}

// Hız ve verimlilikte 1 nötr kabul edilir.
function ratioScore(value) {
  if (value === null || value === undefined) return null
  const n = value
  if (!Number.isFinite(n)) return null
  const clamped = Math.min(2, Math.max(0.5, n))
  return 0.5 + 0.5 * Math.log2(clamped)
}

export function scoreTrack(stats) {
  const s = stats ?? {}
  const calls = toCount(s.calls)
  if (calls < 3) return { points: 0, confidence: 0 }

  const parts = []
  const add = (weight, part) => {
    if (!part) return
    parts.push({ weight, score: part.score, reliability: part.reliability })
  }

  // A receipt isn't proof of correctness. A missing outcome is not a failure.
  const observed = (key) => Number.isFinite(s[key]) && s[key] >= 0
  const ok = Math.min(calls, toCount(s.ok))
  if (observed('ok')) add(1.6, rate(ok, Math.max(0, calls - ok)))
  add(4.5, rate(s.approved, s.declined))
  // Pending proposals don't count against their authors. A confirmed local edit or
  // a replacement by another contributor is separate evidence from applying the original.
  if (observed('proposed') && s.proposed > 0)
    add(1.2, rate(Math.min(toCount(s.applied), s.proposed), Math.min(toCount(s.rewritten), s.proposed)))
  add(1.8, rate(s.passes, s.fixes))
  add(1.2, rate(s.testsOk, s.testsBad))

  const faster = ratioScore(s.faster)
  if (faster !== null)
    add(0.6, { score: 0.5 + ((faster - 0.5) * calls) / (calls + 4), reliability: calls / (calls + 4) })
  const leaner = ratioScore(s.leaner)
  if (leaner !== null)
    add(0.6, { score: 0.5 + ((leaner - 0.5) * calls) / (calls + 4), reliability: calls / (calls + 4) })

  const totalWeight = parts.reduce((sum, part) => sum + part.weight, 0)
  if (totalWeight === 0) return { points: 0, confidence: 0 }

  // Neutral mass prevents one dimension (speed, delivery, tokens) dominating a sparse profile.
  const averageScore =
    0.5 + parts.reduce((sum, part) => sum + part.weight * (part.score - 0.5), 0) / Math.max(5, totalWeight)
  const averageReliability =
    parts.reduce((sum, part) => sum + part.weight * part.reliability, 0) / totalWeight

  const points = Math.max(-8, Math.min(8, Math.round(160 * (averageScore - 0.5)) / 10 || 0))
  const confidence = Math.max(0, Math.min(1, averageReliability * Math.min(1, totalWeight / 5)))
  return { points, confidence: Number(confidence.toFixed(2)) }
}
