// Supplement token/call charts without stacking unrelated units. Each account,
// window and scope is a distinct metric. API estimates and CLI references never add.
export function recordTrends(registry, cell, group, ticket) {
  if (ticket.mode !== 'live') return
  const activity = (cell.metricTraffic ??= Object.create(null))
  const mark = (key) => {
    activity[key] = (activity[key] || 0) + 1
  }
  mark(ticket.pool + '/all')
  if (ticket.scope && ticket.scope !== 'all') mark(ticket.pool + '/' + ticket.scope)
  if (ticket.scope === 'neon') mark('google/gemini')
  if (ticket.pricing) mark('api')
  if (ticket.meter?.referenceUsd > 0) mark('reference')
  if (ticket.busy) return
  let counted
  const record = (spec, value) => {
    if (!Number.isFinite(value) || value < 0) return
    const id = [spec.kind, spec.pool, spec.period, spec.scope, spec.currency].join('|')
    if (!registry.has(id)) registry.set(id, { ...spec, id })
    const row = ((cell.trends ??= {})[id] ??= {
      value: 0,
      split: Object.create(null),
      tokens: 0,
      calls: 0,
      measured: 0,
    })
    counted ??= new Set()
    if (!counted.has(id)) {
      counted.add(id)
      row.calls++
      if (ticket.meter?.total != null) {
        row.measured++
        row.tokens += ticket.meter.total
      }
    }
    row.value += value
    row.split[group] = (row.split[group] || 0) + value
  }
  if (ticket.pricing && !ticket.hold) record({ kind: 'api', currency: 'USD' }, ticket.cost)
  if (ticket.meter?.referenceUsd > 0)
    record({ kind: 'reference', currency: 'USD' }, ticket.meter.referenceUsd)
  for (const a of ticket.allocations || []) {
    const key = { pool: ticket.pool, period: a.period, scope: a.scope }
    if (a.points > 0) record({ kind: 'points', ...key }, a.points)
    if (a.amount != null && a.currency) record({ kind: 'amount', ...key, currency: a.currency }, a.amount)
  }
}
export function chartSelection(trends, id) {
  const quotas = trends.filter((x) => x.kind === 'points')
  const amounts = trends.filter((x) => x.kind !== 'points')
  const active = trends.find((x) => x.id === id)
  const tab = active ? (active.kind === 'points' ? 'quota' : 'amounts') : id === 'calls' ? 'calls' : 'tokens'
  const options = tab === 'quota' ? quotas : tab === 'amounts' ? amounts : []
  return { active, tab, options, quotas, amounts }
}
export function chartMeasure(cell, selection) {
  if (selection.active) {
    const m = selection.active
    const calls = cell.metricTraffic?.[m.pool ? m.pool + '/' + m.scope : m.kind] || 0
    return cell.trends?.[m.id] || { value: null, split: {}, tokens: 0, calls, measured: 0 }
  }
  if (selection.tab === 'calls') return { value: cell.calls, split: cell.callSplit }
  return { value: cell.tokens, split: cell.split }
}
export function chartOrder(rows, series, selection) {
  if (!selection.active && selection.tab === 'tokens') return rows
  const totals = new Map()
  for (const cell of series) {
    const metric = chartMeasure(cell, selection)
    for (const [key, value] of Object.entries(metric.split)) totals.set(key, (totals.get(key) || 0) + value)
  }
  return rows.filter((x) => totals.has(x.id)).sort((a, b) => totals.get(b.id) - totals.get(a.id))
}
