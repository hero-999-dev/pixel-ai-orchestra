// Project-specific activity for one office seat. The right-hand timeline
// deliberately has a smaller, different contract from the terminal.
export function recentJobs(db, project, seat, mode) {
  return db
    .prepare(
      "SELECT j.id, j.title, j.status, j.created, j.mode FROM jobs j WHERE j.project=? AND j.mode=? AND EXISTS (SELECT 1 FROM attempts t WHERE t.run=j.id AND t.project=j.project AND json_extract(t.data,'$.agent')=?) ORDER BY j.created DESC, j.rowid DESC LIMIT 16",
    )
    .all(project, mode, seat)
}
const allowed = new Set([
  'message',
  'proposal',
  'handoff',
  'route',
  'warning',
  'sleep',
  'context',
  'meeting',
  'decision',
])
export function personLog(job, seat, attempts, history = []) {
  if (!job || !job.team.some((a) => a.id === seat)) return null
  const rows = []
  const guest = job.team.find((a) => a.id === seat)
  for (const item of history) {
    if (item.agent !== seat || !item.answer) continue
    rows.push({ id: item.id + '-request', type: 'input', text: item.request, at: item.created })
    rows.push({
      id: item.id + '-answer',
      type: 'message',
      text: item.answer,
      at: item.at,
      actor: seat,
      stage: 'chat',
    })
  }
  const owner = { id: 'owner', type: 'input', text: job.request, at: job.created }
  let first = job.consoleSeat !== seat
  // PAO-69A: seats of one model share one voice in a discussion.
  const voice = job.discuss?.voices.find((v) => v.seats.includes(seat))?.id
  if (!first) rows.push(owner)
  for (const e of job.events) {
    if (!allowed.has(e.type)) continue
    const assigned =
      seat === job.manager &&
      e.actor !== seat &&
      e.type === 'route' &&
      ['branch', 'review', 'reply', 'quality'].includes(e.stage)
    const involved =
      assigned ||
      e.actor === seat ||
      e.to === seat ||
      (voice && e.voice === voice) ||
      (e.type === 'meeting' && e.participants?.includes(seat))
    if (!involved) continue
    if (first) {
      first = false
      rows.push(owner)
    }
    const { id, at, type, ticket, stage, key, actor, to, text, why, feedback, choice, file, progress } = e
    const step = { id, at, type, ticket, stage, key, actor, to, text, why, feedback, choice, file, progress }
    if (type === 'message' && ['chat', 'final'].includes(stage) && job.mode === 'live')
      step.checkRequest = job.request
    if (assigned) step.type = 'assignment'
    if (e.detail) step.detail = e.detail
    if (!step.feedback && stage === 'quality' && type === 'message') {
      const rec = [...(job.auditHistory || []), job.quality].find(
        (q) => q?.agent === actor && q.answer === text,
      )
      if (rec) step.feedback = rec.verdict
    }
    if (actor) step.name = job.team.find((a) => a.id === actor)?.name
    if (e.route?.model)
      step.route = { name: e.route.name, model: e.route.model, effort: e.route.effort, pool: e.route.pool }
    if (to) step.recipient = job.team.find((a) => a.id === to)?.name
    if (type === 'route') {
      const rec = attempts.find((a) => a.id === ticket)
      if (rec)
        step.attempt = {
          outcome: rec.outcome,
          busy: !!rec.busy,
          total: rec.meter?.total,
          finished: rec.finished,
          source: rec.meter?.source,
          notes: rec.notesUsed || 0,
          ...(rec.ceiling?.enforced ? { ceiling: rec.ceiling.tokens } : {}),
        }
      const part = stage === 'branch' && job.parts[e.index]
      if (part) step.brief = part.brief
    }
    rows.push(step)
  }
  const activeTickets = new Set(Object.values(job.inflight).map((r) => r.ticket))
  for (const item of rows) if (item.type === 'assignment') item.pending = activeTickets.has(item.ticket)
  const running = Object.values(job.inflight)
    .filter((r) => r.agent === seat)
    .map(({ ticket, stage, at }) => ({ ticket, stage, at }))
  const { id, title, created, mode, status, finished, via, from } = job
  return {
    id,
    title,
    created,
    mode,
    status,
    finished,
    ...(via ? { via, ...(from ? { from } : {}) } : {}),
    rows,
    running,
    agent: {
      id: guest.id,
      name: guest.name,
      model: guest.model,
      pool: guest.pool,
      effort: guest.effort,
      look: guest.look,
    },
  }
}
export function personPulse(task, seat, project) {
  if (!task || task.c.signal.aborted || task.j.projectId !== project || task.j.mode !== 'live') return []
  const list = []
  for (const { ticket, stage, at, agent } of Object.values(task.j.inflight)) {
    if (agent !== seat) continue
    const proc = task.j.processes?.[ticket]
    let preview = null
    try {
      preview = task.readers?.get(ticket)?.view() || null
    } catch {}
    list.push({
      ticket,
      stage,
      at,
      preview,
      phase: proc?.phase,
      packets: proc?.packets,
      bytes: proc?.bytes,
      firstOutput: proc?.firstOutput,
      lastOutput: proc?.lastOutput,
    })
  }
  return list
}
