// Trust bounded, explicit reset hints from a failed response. No prompt or
// provider diagnostic is sent to the renderer or kept in the quota book.
const day = 86400000
function future(t, now) {
  return Number.isFinite(t) && t > now && t < now + 32 * day ? Math.ceil(t) : null
}
export function retryAt(header, now = Date.now()) {
  const value = String(header ?? '').trim()
  if (!value || value.length > 120) return null
  if (/^\d+(?:\.\d+)?$/.test(value)) return future(now + Number(value) * 1000, now)
  if (
    !/^(?:[a-z]{3},?\s+\d{1,2}\s+[a-z]{3}\s+\d{4}\s+\d\d:\d\d:\d\d\s+GMT|\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d))$/i.test(
      value,
    )
  )
    return null
  return future(Date.parse(value), now)
}
function duration(value, now) {
  const token =
    /(\d+(?:\.\d+)?)\s*(milliseconds?|ms|seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d)(?=\d|\b)/iy
  let ms = 0,
    offset = 0
  for (let i = 0; i < 5; i++) {
    token.lastIndex = offset
    const m = token.exec(value)
    if (!m) break
    const type = m[2].toLowerCase()
    const factor =
      type === 'ms' || type.startsWith('milli') ? 1 : { d: day, h: 3600000, m: 60000, s: 1000 }[type[0]]
    ms += Number(m[1]) * factor
    offset = token.lastIndex
    const space = value.slice(offset).match(/^\s*,?\s*(?:and\s+)?/i)
    offset += space[0].length
  }
  return future(now + ms, now)
}
function wallClock(h, m, zone, now) {
  if (h > 23 || m > 59) return null
  try {
    // A time without a date means the next occurrence in the supplied zone.
    // Re-check the resulting components so a DST gap never turns into a false time.
    const display = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone || undefined,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
      minute: '2-digit',
    })
    const wall = (t) => {
      const p = Object.fromEntries(display.formatToParts(t).map((x) => [x.type, Number(x.value)]))
      return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute)
    }
    const current = wall(now)
    const target = Math.floor(current / day) * day + h * 3600000 + m * 60000
    const wanted = target <= current ? target + day : target
    let guess = Math.floor(now / 60000) * 60000 + wanted - current
    for (let i = 0; i < 3; i++) {
      const delta = wanted - wall(guess)
      if (!delta) return future(guess, now)
      guess += delta
    }
  } catch {}
  return null
}
export function resetHint(diagnostic, header = null, now = Date.now()) {
  const retry = retryAt(header, now)
  if (retry) return retry
  const text = String(diagnostic ?? '')
    .slice(-12000)
    .replace(/\u001b\[[\d;]*m/g, '')
    .replace(/\\n/g, ' ')
  const explicit = text.match(
    /\b(?:retry[-_ ]?after(?:[-_ ]?seconds)?|retry[-_ ]?delay|resets?[-_]?(?:at|time))["']?\s*[:=]\s*["']?([\d.]+)\s*(ms|s)?(?=[\s,}"']|$)/i,
  )
  if (explicit) {
    const value = Number(explicit[1])
    const t = /^reset/i.test(explicit[0])
      ? value < 1e11
        ? value * 1000
        : value
      : now + value * (explicit[2]?.toLowerCase() === 'ms' ? 1 : 1000)
    const when = future(t, now)
    if (when) return when
  }
  const rel = text.match(
    /\b(?:try again|retry|resets?|refreshes?|replenishes?|available)\s+(?:after|in)\s+(\d[^\n]{0,100})/i,
  )
  if (rel) {
    const when = duration(rel[1], now)
    if (when) return when
  }
  const iso = text.match(
    /\b(?:try again|retry|resets?|refreshes?)(?:\s+at|[-_]?at|[-_]?time)?["']?[\s:="']+(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d))/i,
  )
  if (iso) return retryAt(iso[1], now)
  const clock = text.match(
    /\b(?:try again at|retry at|resets?(?: at)?|refreshes? at)\s+(\d{1,2})(?::(\d\d))?(?:\s*(am|pm)\b)?(?=\s|[.,]|$)(?:\s*\(([^()]{1,60})\)|\s+(UTC|GMT|[A-Za-z_]+\/[A-Za-z_]+)\b)?/i,
  )
  if (clock && (clock[2] || clock[3])) {
    let h = Number(clock[1])
    if (clock[3]) {
      if (h === 0 || h > 12) return null
      h = (h % 12) + (clock[3].toLowerCase() === 'pm' ? 12 : 0)
    }
    return wallClock(h, Number(clock[2] || 0), clock[4] || clock[5], now)
  }
  return null
}
