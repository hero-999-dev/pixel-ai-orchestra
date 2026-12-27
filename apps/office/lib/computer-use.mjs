// Token use of the whole computer, from ClaWus, beside the office's own part of it.
// The two are never added: ClaWus counts the calls of the office too.
const pad = (n) => String(n).padStart(2, '0')
const dayId = (time) => {
  const d = new Date(time)
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
}
// Rows for a range of whole local days, the largest first. Null when ClaWus has
// passed on nothing, or only one sum that a part of the range cannot be taken from.
export function computerUse(tokens, range, pools = []) {
  if (!tokens?.days || !range) return null
  const all = range.id === 'all'
  const from = dayId(range.from)
  const to = dayId(range.to - 1)
  if (!all && from < tokens.since && Object.keys(tokens.before || {}).length) return null
  const sums = new Map()
  const add = (counts) => {
    for (const [pool, three] of Object.entries(counts || {})) {
      const row = sums.get(pool) || { pool, input: 0, cache: 0, output: 0, tokens: 0 }
      row.input += three[0]
      row.cache += three[1]
      row.output += three[2]
      row.tokens += three[0] + three[1] + three[2]
      sums.set(pool, row)
    }
  }
  for (const [id, counts] of Object.entries(tokens.days)) if (all || (id >= from && id <= to)) add(counts)
  if (all) add(tokens.before)
  // Only measured office calls: ClaWus leaves the estimated ones out as well.
  const rows = [...sums.values()].map((row) => ({
    ...row,
    office: pools.find((x) => x.id === row.pool)?.reported || 0,
  }))
  rows.sort((a, b) => b.tokens - a.tokens || a.pool.localeCompare(b.pool))
  return { at: tokens.at, rows, total: rows.reduce((n, row) => n + row.tokens, 0) }
}
