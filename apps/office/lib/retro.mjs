// docs/karar-PAO-27A.md with the PAO-27B correction: end-of-task review. Pure:
// no file, network, clock or randomness; inputs are never changed. Only member
// ids, numbers and codes leave here (rule 8): no prompt, path, file name or
// answer text. Nothing here claims what cannot be read from the records.
import { signals } from './performance.mjs'
import { cleanChecks } from './efficiency.mjs'
import { qualityVerdict } from './quality.mjs'

const ORDER = ['lead', 'plan', 'branch', 'review', 'reply', 'vote', 'opinion', 'joint', 'options', 'ballot', 'final', 'quality', 'repair', 'fix', 'chat']
const stageOrder = (a, b) => {
  const x = ORDER.indexOf(a),
    y = ORDER.indexOf(b)
  if (x !== y) return (x < 0 ? ORDER.length : x) - (y < 0 ? ORDER.length : y)
  return a < b ? -1 : a > b ? 1 : 0
}
const metered = (t) =>
  t?.meter?.source === 'reported' && Number.isFinite(t.meter.total) && t.meter.total > 0 ? t.meter.total : null
const isObject = (x) => !!x && typeof x === 'object' && !Array.isArray(x)

// PAO-27B 8: old or broken records never throw. Helpers get a cleaned shallow
// copy; the original job is not touched. PAO-27C 4: `checkedIds` that is not a
// list is dropped (also in `auditHistory`), and a team or route record keeps
// `model`, `pool` and `effort` only as text.
const ROUTE_FIELDS = ['model', 'pool', 'effort']
function cleanRoute(a) {
  if (!isObject(a)) return undefined
  const out = { ...a }
  for (const k of ROUTE_FIELDS) if (k in out && typeof out[k] !== 'string') delete out[k]
  return out
}
// A record that may carry a `route` (final, file, verdict).
function cleanActor(x) {
  if (!isObject(x)) return undefined
  const out = { ...x }
  if ('route' in out) {
    const r = cleanRoute(out.route)
    if (r) out.route = r
    else delete out.route
  }
  return out
}
function cleanVerdict(q) {
  const out = cleanActor(q)
  if (out && 'checkedIds' in out && !Array.isArray(out.checkedIds)) delete out.checkedIds
  return out
}
function cleanJob(job) {
  const files = (Array.isArray(job.files) ? job.files : [])
    .filter((f) => isObject(f) && typeof f.name === 'string' && f.name)
    .map(cleanActor)
  return {
    ...job,
    files,
    quality: cleanVerdict(job.quality),
    auditHistory: (Array.isArray(job.auditHistory) ? job.auditHistory : []).filter(isObject).map(cleanVerdict),
    team: (Array.isArray(job.team) ? job.team : []).filter(isObject).map(cleanRoute),
    final: cleanActor(job.final),
    test: isObject(job.test) ? job.test : undefined,
  }
}

// PAO-27B 1 `applied`: an owner-edited version counts for the member whose file
// it was edited from. The chain is followed to the original; a cycle or a
// missing record ends it without an author.
function appliedAuthors(files) {
  const byId = new Map(files.filter((f) => f.id != null).map((f) => [f.id, f]))
  const authors = new Set()
  for (const f of files) {
    if (!f.applied) continue
    let cur = f
    const seen = new Set()
    while (cur && cur.editedFrom != null) {
      if (seen.has(cur)) {
        cur = null
        break
      }
      seen.add(cur)
      cur = byId.get(cur.editedFrom)
    }
    if (cur && typeof cur.from === 'string' && cur.from && cur.from !== 'owner') authors.add(cur.from)
  }
  return authors
}

// PAO-27C 2: `revised` is true when another task's `revisionOf.id` is this task;
// the controller reads it from the records, this module stays pure.
export function jobRetro(job, calls, options) {
  // Rule 2.
  if (!isObject(job) || job.status !== 'done' || job.direct || job.mode !== 'live') return null
  // PAO-69A: a plan is not a delivery to learn from.
  if (job.discuss) return null
  // Rule 3: a running call is not counted.
  const done = (Array.isArray(calls) ? calls : []).filter((t) => isObject(t) && !t.busy)
  if (!done.length) return null
  const j = cleanJob(job)

  const measured = { tokens: 0, calls: 0, unmetered: 0 }
  const byAgent = new Map()
  for (const t of done) {
    measured.calls++
    const n = metered(t)
    if (n == null) measured.unmetered++
    else measured.tokens += n
    if (typeof t.agent !== 'string' || !t.agent) continue
    if (!byAgent.has(t.agent))
      byAgent.set(t.agent, { agent: t.agent, calls: 0, tokens: 0, unmetered: 0, stages: new Set(), ok: [] })
    const m = byAgent.get(t.agent)
    m.calls++
    if (n == null) m.unmetered++
    else m.tokens += n
    if (typeof t.stage === 'string' && t.stage) m.stages.add(t.stage)
    if (t.outcome === 'ok') m.ok.push(t.stage)
  }

  // PAO-27B 1: one role code per member, the first that matches.
  const finalAgent = j.final?.agent
  const applied = appliedAuthors(j.files)
  const role = (m) => {
    if (m.agent === finalAgent) return 'final'
    if (applied.has(m.agent)) return 'applied'
    if (m.ok.includes('quality')) return 'audit'
    if (m.ok.some((s) => s !== 'vote')) return 'helped'
    if (m.ok.length) return 'voted'
    return 'no-answer'
  }
  const members = [...byAgent.values()].map((m) => ({
    agent: m.agent,
    calls: m.calls,
    tokens: m.tokens,
    unmetered: m.unmetered,
    share: measured.tokens > 0 ? m.tokens / measured.tokens : null,
    stages: [...m.stages].sort(stageOrder),
    role: role(m),
  }))

  // PAO-27B 7: first-time, no-answer, audit-found | audit-clean, audit-skipped, repair, unmeasured.
  const notes = []
  const repairCall = done.some((t) => t.stage === 'repair' || t.stage === 'fix')
  const okAudit = done.some((t) => t.stage === 'quality' && t.outcome === 'ok')
  const firstTime = options?.revised !== true && !repairCall && signals(j).rows.some((r) => r.firstTime > 0)
  const silent = members.filter((m) => m.role === 'no-answer').map((m) => m.agent)
  const revised = [...j.auditHistory, j.quality].some((q) => q?.verdict === 'revise')
  const checks = cleanChecks(j.checks)
  if (firstTime) notes.push({ code: 'first-time' })
  if (silent.length) notes.push({ code: 'no-answer', agents: silent })
  if (revised) notes.push({ code: 'audit-found' })
  else if (qualityVerdict(j) === 'pass') notes.push({ code: 'audit-clean' })
  if (checks?.skippedQuality && !okAudit) notes.push({ code: 'audit-skipped' })
  if (checks?.repaired && checks.status === 'passed') notes.push({ code: 'repair' })
  if (isObject(j.fix) && j.fix.changed) notes.push({ code: 'audit-fix' })
  if (measured.unmetered > 0) notes.push({ code: 'unmeasured' })
  return { members, notes, measured }
}

// Turkish sentence per note code (rule 10). `{names}` is replaced by the UI.
export const RETRO_TEXT = {
  'first-time': 'İlk seferde kabul edildi.',
  'no-answer': 'Geçerli yanıt alınamayan üye: {names}.',
  'audit-clean': 'Bağımsız denetim sorun bulmadı.',
  // PAO-27C 1: a contributor auditor can also ask for a fix; no independence claim.
  'audit-found': 'Denetim düzeltme istedi.',
  'audit-skipped': 'Yerel testler geçtiği için denetim çağrısı atlandı.',
  repair: 'Yerel testler bir düzeltme çağrısından sonra geçti.',
  'audit-fix': 'Denetimden sonra teslim bir ek çağrıyla düzeltildi.',
  unmeasured: 'Bazı çağrıların token sayısı ölçülemedi.',
}
// PAO-27B 1: member labels (Turkish; English via lib/en.mjs).
export const RETRO_ROLE = {
  final: 'sonucu yazdı',
  applied: 'dosyası uygulandı',
  audit: 'denetledi',
  helped: 'ara çalışma yaptı',
  voted: 'oy verdi',
  'no-answer': 'geçerli yanıt alınamadı',
}
