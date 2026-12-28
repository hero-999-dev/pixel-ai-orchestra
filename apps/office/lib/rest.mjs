// docs/karar-PAO-65A.md: a subscription rests only when the owner says so, and
// the office asks only below this share. Pure: the controller stores the answers.
export const REST_BELOW = 5
const HOUR = 36e5
const LIFE = { h5: HOUR, week: 12 * HOUR, month: 24 * HOUR }
export const restKey = (pool, w) => [pool, w.period, w.scope].join('/')
// Until when a reading may decide anything: its renewal, or its own lifetime.
export const restEnd = (w) => w.reset || w.observed + LIFE[w.period]
// The measured share only. Estimates and calls in flight never put anyone to rest.
export const isLow = (w, now) =>
  Number.isFinite(w?.used) &&
  100 - w.used < REST_BELOW &&
  restEnd(w) > now &&
  (!!w.reset || now >= w.observed - 120000)
// docs/karar-PAO-71A.md: nothing is left to use, so no answer keeps it awake.
export const isSpent = (w) => w?.low === true && w.used >= 100
// Whether a window of statusOf() puts its account to rest.
export const restsNow = (w) => w?.low === true && (w.answer === 'rest' || isSpent(w))
export const restAnswer = (book, key, now) => {
  const saved = Object.hasOwn(book?.rests || {}, key) ? book.rests[key] : null
  return saved && saved.until > now && ['rest', 'use'].includes(saved.answer) ? saved.answer : ''
}
// An answer lives as long as the low window it was given for. Returns the same
// object when nothing changed, so the caller knows whether to save.
export function tidyRests(rests, snapshot, now) {
  const next = {}
  let changed = false
  for (const [key, saved] of Object.entries(rests || {})) {
    const pool = key.split('/')[0]
    const w = snapshot.providers?.[pool]?.windows?.find((x) => restKey(pool, x) === key)
    // Without a reading the answer stays until the renewal it was given for.
    if (!(saved?.until > now) || (w && restEnd(w) > now && !isLow(w, now))) {
      changed = true
      continue
    }
    const until = w && isLow(w, now) ? restEnd(w) : saved.until
    if (until !== saved.until) changed = true
    next[key] = until === saved.until ? saved : { ...saved, until }
  }
  return changed ? next : rests || {}
}
// Accounts to ask about, once per window. `rows` are [agent, status] pairs; an
// account that cannot work anyway is not worth a question.
export function restAsks(rows) {
  const asks = new Map()
  for (const [a, q] of rows)
    if (q.ready)
      for (const w of q.windows)
        if (w.low && !w.answer && !asks.has(w.key))
          asks.set(w.key, {
            key: w.key,
            pool: a.pool,
            period: w.period,
            scope: w.scope,
            left: Math.max(0, 100 - w.used),
            until: restEnd(w),
            reset: w.reset || null,
          })
  return [...asks.values()]
}
// docs/karar-PAO-73A.md: one question at a time, the lowest window first. The one on
// screen stays until it is answered, closed or no longer asked, so no reading puts
// another account under the pointer.
export function pickAsk(asks, closed, shown) {
  const open = asks.filter((x) => !closed.has(x.key)).sort((a, b) => a.left - b.left)
  return { ask: open.find((x) => x.key === shown) || open[0] || null, count: open.length }
}
// The later clicks of a double click would answer for the next account. When the line goes
// away the page moves up, so they would press what is under the pointer then. The whole
// page ignores them until a new click begins.
export const singleClick =
  (fn, page = globalThis.window) =>
  (e) => {
    if (e.detail > 1) return
    if (e.detail === 1) dropSeries(page)
    return fn()
  }
function dropSeries(page) {
  const held = new AbortController()
  const late = (e) => {
    if (e.detail > 1) {
      e.preventDefault()
      e.stopImmediatePropagation()
    } else held.abort()
  }
  for (const type of ['mousedown', 'mouseup', 'click', 'dblclick'])
    page?.addEventListener(type, late, { capture: true, signal: held.signal })
}
