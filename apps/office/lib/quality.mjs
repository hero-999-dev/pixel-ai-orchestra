import { modelIdentity, contributorIdentity } from './catalog.mjs'
import { tx } from './i18n.mjs'

// Inspect the version the owner actually chose. Before a selection, inspect the
// last complete proposal per path. Never silently replace a chosen version.
export function auditFiles(job) {
  const rows = new Map()
  for (const f of job.files) {
    if (f.downloadOnly || f.incomplete) continue
    const key = f.name.toLowerCase()
    if (f.applied || !rows.get(key)?.applied) rows.set(key, f)
  }
  return [...rows.values()]
}

// The author's own records on the changes after the delivery: the fix, or before it
// every follow-up step (docs/karar-PAO-63A.md).
export function changeNotes(job) {
  if (job.fix?.status === 'done') return job.answers?.fix ? [job.answers.fix] : []
  return Object.keys(job.answers || {})
    .filter((key) => key.startsWith('steer-'))
    .map((key) => job.answers[key])
}

// docs/karar-PAO-47A.md rule 1: the characters of the delivery the auditor is given:
// the answer, the author's note on a fix and the audited files. The same text
// counts once. Null when a part has no known size.
export function auditSize(job) {
  const files = auditFiles(job)
  // A deletion is offered as an empty row: what went missing is not in it.
  if (files.some((f) => f.deleted)) return null
  const notes = changeNotes(job).map((note) => note.answer).filter((text) => text !== undefined)
  const texts = [job.final?.answer, ...notes, ...files.map((f) => f.content)]
  if (texts.some((t) => typeof t !== 'string')) return null
  return [...new Set(texts)].reduce((n, t) => n + t.length, 0)
}

// Version numbers follow the immutable order of proposals for one path.
// Undo and re-apply must not renumber the review history.
export function auditVersions(j, audit = j.quality) {
  const counts = new Map()
  const versions = new Map()
  for (const f of j.files) {
    const key = f.name.toLowerCase()
    const n = (counts.get(key) || 0) + 1
    counts.set(key, n)
    versions.set(f.id, { name: f.name, key, n, id: f.id })
  }
  const old = new Map(
    (audit?.checkedIds || [])
      .map((id) => versions.get(id))
      .filter(Boolean)
      .map((f) => [f.key, f]),
  )
  const current = new Map(auditFiles(j).map((f) => [f.name.toLowerCase(), versions.get(f.id)]))
  return [...new Set([...old.keys(), ...current.keys()])].map((key) => {
    const a = old.get(key),
      b = current.get(key)
    return {
      name: (b || a).name,
      previous: a?.n ?? null,
      current: b?.n ?? null,
      changed: !!audit?.checkedIds && a?.id !== b?.id,
    }
  })
}
export function reviewStamp(j) {
  return JSON.stringify([
    j.quality?.at || 0,
    auditFiles(j).map((f) => [f.id, !!f.applied]),
    j.test?.at || 0,
    !!j.test?.stale,
  ])
}
export function testEvidence(test) {
  if (!test) return null
  const status = test.stale ? 'stale' : test.empty ? 'empty' : test.code === 0 ? 'passed' : 'failed'
  return {
    at: test.at,
    status,
    count: Number.isSafeInteger(test.count) && test.count >= 0 ? test.count : null,
  }
}
export function auditorRoute(j, audit) {
  if (audit?.route?.model) return audit.route
  const a = j.team.find((x) => x.id === audit?.agent)
  if (a && (!audit.sourceModel || modelIdentity(a) === audit.sourceModel)) return a
  const [pool, model] = (audit?.sourceModel || '').split('|')
  if (model) return { pool, model }
  return null
}
export function independentOfFinal(job, a) {
  if (!job.final || a.id === job.final.agent) return false
  const original = job.team.find((b) => b.id === job.final.agent)
  const key = job.final.sourceModel || (original && modelIdentity(original))
  if (!key || key === modelIdentity(a)) return false
  return contributorIdentity(key) !== contributorIdentity(a)
}
// A second person may still be the author of a delivered file, including
// under a different host. Such feedback is useful but cannot certify itself.
export function authoredEvidence(job, reviewer) {
  const identity = contributorIdentity(reviewer)
  return auditFiles(job).some((f) => fileAuthor(job, f) === identity)
}
// The model that wrote one file, whatever host it ran on. Null for the owner's text.
function fileAuthor(job, f) {
  if (f.from === 'owner' || f.editedFrom) return null
  const author = f.route?.model ? f.route : job.team.find((a) => a.id === f.from)
  return author ? contributorIdentity(author) : null
}
// docs/karar-PAO-49A.md rule 7: the one model that wrote every audited file, or null.
export function soleAuthor(job) {
  const authors = new Set(auditFiles(job).map((f) => fileAuthor(job, f)))
  return authors.size === 1 ? [...authors][0] : null
}

// Model-suggested counterexamples are inert, bounded public text. No code,
// command or claim that a test ran can come from these optional rows.
export function reviewExamples(value, files, redact) {
  if (!Array.isArray(value)) return []
  const result = [],
    seen = new Set()
  let altered = false
  const text = (v) => {
    if (typeof v !== 'string' || v.length > 420 || redact(v) !== v) return ''
    const clean = v.replace(/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, ' ')
    if (clean !== v) altered = true
    return clean.trim()
  }
  for (const item of value.slice(0, 12)) {
    altered = false
    const input = text(item?.input),
      expected = text(item?.expected),
      predicted = text(item?.predicted)
    if (!input || !expected || !predicted || expected === predicted) continue
    if ([input, expected, predicted].some((v) => /^(?:\.\.\.|…)$/.test(v))) continue
    const path = files.find((f) => f.name === item.path)?.name
    if (item.path && !path) continue
    const row = { ...(path ? { path } : {}), input, expected, predicted, ...(altered ? { altered } : {}) }
    const id = JSON.stringify(row)
    if (seen.has(id) || new TextEncoder().encode(id).length > 1700) continue
    seen.add(id)
    result.push(row)
    if (result.length >= 4) break
  }
  return result
}

// Both the plain text and JSON wire representation have byte ceilings.
// Avoid splitting Unicode code points when pre-filling a revision.
// `tail` is kept whole; only the audit note is shortened to make room for it.
export function revisionText(audit, tail = '') {
  if (!audit) return tail
  const end = tail ? '\n\n' + tail : ''
  const clean = [audit.answer, ...(audit.checks || [])].filter(Boolean).join('\n')
  const examples = audit.examples?.length
    ? (audit.examples.some((row) => ['matches', 'differs'].includes(row.local?.result))
        ? tx('Denetçinin örneklerinden bazıları yerelde denendi. Sonuç "local" alanında.')
        : tx('Denetçinin önerdiği örnekler henüz çalıştırılmadı. Beklentileri ilk görevle karşılaştır.')) +
      '\n' +
      audit.examples.map((row) => JSON.stringify(row)).join('\n') +
      '\n\n'
    : ''
  const encoder = new TextEncoder()
  const within = (t) => encoder.encode(t).length <= 10000 && encoder.encode(JSON.stringify(t)).length <= 18000
  const all = examples + clean
  if (within(all + end)) return all + end
  const short = tx('Denetim notu kısaltıldı. Göndermeden önce kontrol et.')
  const chars = Array.from(all)
  const preview = (i) => chars.slice(0, i).join('') + '…\n' + short + end
  let low = 0,
    high = chars.length
  while (high - low > 1) {
    const mid = Math.floor((high + low) / 2)
    if (within(preview(mid))) low = mid
    else high = mid
  }
  return preview(low)
}
// docs/karar-PAO-37A.md: what happened when the app tried one example.
export function exampleResult(row) {
  const { result, actual } = row.local || {}
  if (result === 'matches') return tx('Yerelde denendi · beklenen sonuç geldi, sorun görülmedi')
  if (result === 'differs') return tx('Yerelde denendi · beklenen sonuç gelmedi') + (actual ? ' · ' + actual : '')
  return tx('Çalıştırılmadı')
}
export function qualityLabel(verdict) {
  return (
    {
      pass: tx('Uygun bulundu'),
      revise: tx('Düzeltme gerekiyor'),
      uncertain: tx('Kanıt yetersiz'),
      unavailable: tx('Kontrol yapılamadı'),
      stale: tx('Kontrol güncel değil'),
    }[verdict] || tx('Henüz denetlenmedi')
  )
}
export function qualityVerdict(j) {
  if (!j?.quality) return null
  const q = j.quality
  if (q.verdict === 'unavailable') return 'unavailable'
  // PAO-30A rule 8: a fix replaced the version this audit read.
  if (q.stale || q.superseded) return 'stale'
  if (!q.checkedIds && j.files?.some((f) => f.editedFrom)) return 'stale'
  if (q.checkedIds) {
    const ids = new Set(auditFiles(j).map((f) => f.id))
    if (ids.size !== q.checkedIds.length || q.checkedIds.some((id) => !ids.has(id))) return 'stale'
  }
  if (q.verdict === 'pass' && j.test && (j.test.code !== 0 || j.test.stale || j.test.empty)) return 'stale'
  return q.verdict
}
