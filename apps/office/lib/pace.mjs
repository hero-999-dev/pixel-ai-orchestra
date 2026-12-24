// Preference only: real limits are enforced elsewhere.
const HOUR = 36e5
const DAY = 24 * HOUR
const LEN = { week: 7 * DAY, month: 31 * DAY }
const neutral = () => ({ points: 0, period: null, daily: null, days: null })
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const r2 = (v) => Math.round(v * 100) / 100

function valid(w, now, len) {
  return (
    w.fresh === true &&
    Number.isFinite(w.projected) &&
    w.projected >= 0 &&
    Number.isFinite(w.reset) &&
    w.reset > now &&
    w.reset - now <= len + 36e5
  )
}

export function planPace(windows, now, reserve = 12) {
  if (!Array.isArray(windows) || !Number.isFinite(now)) return neutral()
  const budget = 100 - (Number.isFinite(reserve) ? clamp(reserve, 0, 80) : 12)
  let best = null
  // A near-empty shorter or overlapping scope takes precedence over an expiring surplus.
  let tight = false
  for (const w of windows) {
    if (!w || typeof w !== 'object') continue
    const cost = Number.isFinite(w.reserveUnits) ? Math.max(0, w.reserveUnits) : 0
    if (
      w.fresh === true &&
      ['h5', 'week', 'month'].includes(w.period) &&
      (w.reset == null || w.reset > now) &&
      Number.isFinite(w.projected) &&
      w.projected + cost >= budget - 3
    )
      tight = true
    if (w.period === 'h5') {
      // h5 never creates a bonus; it can only block a positive one.

      continue
    }
    if (w.period !== 'week' && w.period !== 'month') continue
    const len = LEN[w.period]
    if (!valid(w, now, len)) continue
    const used = Math.min(100, w.projected)
    const left = w.reset - now
    const elapsed = clamp(1 - left / len, 0, 1)
    const ratio = (elapsed * budget - used) / budget // >0 under pace, <0 over pace
    // Encouragement grows near the reset; slowdown applies at any time.
    const points = clamp(Math.round(16 * ratio * (ratio > 0 ? elapsed : 1)), -8, 8) || 0
    const days = left / DAY
    const daily = Math.max(0, budget - used) / Math.max(1, days)
    // The most restrictive negative signal wins. A neutral overlapping
    // cycle must not hide a different cycle's imminent renewal.
    if (
      !best ||
      (points < 0 ? points < best.points : best.points >= 0 && points > best.points) ||
      (points === best.points && daily < best.daily)
    ) {
      best = { points, period: w.period, daily, days }
    }
  }
  if (!best) return neutral()
  return {
    points: tight && best.points > 0 ? 0 : best.points,
    period: best.period,
    daily: r2(best.daily),
    days: r2(best.days),
  }
}
