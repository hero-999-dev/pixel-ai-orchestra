import { providers, titles } from './catalog.mjs'
import { displayModel } from './model-labels.mjs'
import { tx, say, intl } from './i18n.mjs'

// A read-only view over public events and accounting records. Old records have
// no ticket link, so consume each matching route in chronological order once.
export function consoleRows(run) {
  if (!run) return []
  const rows = []
  const people = new Map(run.team.map((a) => [a.id, a]))
  const used = new Set()
  for (const e of run.rows) {
    if (e.type === 'route') {
      const t = run.attempts.find(
        (a) => !used.has(a.id) && (e.ticket ? a.id === e.ticket : a.agent === e.actor && a.stage === e.stage),
      )
      if (t) {
        used.add(t.id)
        rows.push({ ...e, ticket: t.id, attempt: t })
        continue
      }
    }
    rows.push(e)
  }
  for (const a of run.attempts) {
    if (!used.has(a.id))
      rows.push({
        id: 's' + a.id,
        type: 'route',
        actor: a.agent,
        stage: a.stage,
        ticket: a.id,
        at: a.at,
        attempt: a,
      })
    if (a.finished)
      rows.push({
        id: 'x' + a.id,
        type: 'result',
        actor: a.agent,
        stage: a.stage,
        at: a.finished,
        ticket: a.id,
        attempt: a,
      })
  }
  if (run.unfinished) {
    const { text, agent, at } = run.unfinished
    rows.push({ id: 'unfinished', type: 'unfinished', at, stage: 'chat', actor: agent, text })
  }
  const lines = []
  for (const h of run.history || []) {
    lines.push({ id: h.id + 'u', type: 'input', at: h.created, text: h.request })
    lines.push({ id: h.id + 'm', type: 'message', at: h.at, stage: 'chat', actor: h.agent, text: h.answer })
  }
  lines.push({ id: 'request', at: run.created, type: 'input', text: run.request })
  lines.push(...rows.sort((a, b) => a.at - b.at))
  return lines.map((row) => {
    const a = people.get(row.actor)
    const ticket = row.attempt
    const model = ticket
      ? { ...a, pool: ticket.pool, model: ticket.model, effort: ticket.effort, name: ticket.label }
      : a
    return {
      ...row,
      label: displayModel(model, { compact: true }),
      pool: model?.pool,
      service: providers[model?.pool]?.cli || (model ? 'API' : ''),
      step: titles[row.stage] || '',
    }
  })
}
// Silence on stdout cannot tell us whether the provider is still generating.
// Show elapsed time and a deadline without inferring an error or retrying.
export function processClock(proc, now) {
  if (!proc || proc.phase === 'closed' || !Number.isFinite(now)) return null
  const start = proc.started || proc.at
  const idle = Math.max(0, now - (proc.lastOutput || proc.at || start))
  const remaining = proc.timeout ? Math.max(0, start + proc.timeout - now) : null
  return {
    idle,
    remaining,
    quiet: idle >= 45000,
    firstMs: proc.firstOutput ? Math.max(0, proc.firstOutput - start) : null,
  }
}
export function lineLabel(r) {
  const n = r.attempt
  if (r.type === 'result') {
    const m = n.meter
    const tokens =
      m && m.total != null && ['reported', 'estimated', 'demo'].includes(m.source)
        ? (m.source === 'estimated' ? '≈' : '') + m.total.toLocaleString(intl()) + ' ' + tx('token')
        : tx('Token bilgisi yok')
    return [
      n.outcome === 'ok' ? tx('Tamamlandı') : n.outcome || tx('Kesildi'),
      duration(n.finished - n.at),
      tokens,
    ].join(' · ')
  }
  if (r.type === 'unfinished')
    return tx('Tamamlanmadı') + (r.text ? '\n' + r.text : ' · ' + tx('Yarım kalan yanıttan metin saklanamadı.'))
  if (r.type === 'route') return [r.step, r.label, r.why].filter(Boolean).join(' · ')
  return r.text
}
// A newly arrived inbox job on the open project should break a stale pinned
// view once so the CLI tab or worker feed shows it live, without overriding a
// later manual selection for that same inbox job.
export function followInboxJob(seen, job) {
  const id = job?.via === 'inbox' ? job.id : ''
  if (!id || id === seen) return { seen, follow: false }
  return { seen: id, follow: true }
}
export function terminalChoice({ view = '', active = null, job = null, choices = [] } = {}) {
  return view || active?.job || job?.id || choices[0]?.id || ''
}
export function duration(ms) {
  const tenths = Math.round(Math.max(0, Number.isFinite(ms) ? ms : 0) / 100)
  if (tenths < 600) {
    const n = (tenths / 10).toLocaleString(intl(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    return say('{n} sn', { n })
  }
  const t = Math.round(ms / 1000)
  return say('{m} dk {s} sn', { m: Math.floor(t / 60), s: String(t % 60).padStart(2, '0') })
}
