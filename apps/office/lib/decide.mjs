import { cleanChecks } from './efficiency.mjs'
import { missed } from './steer.mjs'
import { tx } from './i18n.mjs'
import { auditFiles, qualityLabel, qualityVerdict, reviewStamp, testEvidence } from './quality.mjs'

export const DECIDE_MAX = 200

// docs/karar-PAO-58A.md: an agent's approval never replaces a test that failed or that
// was due and gave no result. The newest run counts, also one the owner started.
export function testWarning(j) {
  const run = testEvidence(j?.test)?.status,
    // A run the owner started replaces the automatic result, also after it goes stale.
    due = j?.test && j.test.auto !== true ? null : cleanChecks(j?.checks)?.status
  if (run === 'passed') return null
  if (run === 'failed' || due === 'failed') return 'failed'
  return run || ['skipped', 'stale', 'empty', 'error'].includes(due) ? 'missing' : null
}

// The project test runs on the folder, so a proposal that is not there was not tried.
const untested = (j) =>
  auditFiles(j).some((f) => !f.applied && !f.deleted) ||
  (j.files || []).some(
    (f, i) => !f.applied && !f.deleted && !j.files.some((x, k) => k > i && x.applied && x.name.toLowerCase() === f.name.toLowerCase()),
  )
// docs/karar-PAO-83A.md: the files "write and approve" offers, the newest version of
// each. A version the owner already wrote is his choice and is not replaced.
export const writableFiles = (j) =>
  j?.status === 'review' && j.mode === 'live' && !j.direct && !j.discuss && j.files?.length
    ? auditFiles(j).filter((f) => !f.applied && !f.restricted)
    : []
// Three separate facts about a delivery: what a model said about it, whether the local
// test really ran, and the owner's own decision. None of them stands in for another.
export function deliveryProof(j) {
  const own = j?.test ? null : j?.checks?.proof
  const verdict = qualityVerdict(j),
    warning = testWarning(j),
    run = testEvidence(j?.test)?.status
  const test =
    run === 'passed'
      ? untested(j)
        ? ['wait', tx('Geçti, uygulanmayan dosyalar denenmedi')]
        : ['good', tx('Geçti')]
      : own?.ran || own?.failing?.length
        ? own.ran
          ? ['wait', tx('Yalnız teslim edilen testler geçti')]
          : ['bad', tx('Teslim edilen testler geçmedi')]
        : run === 'failed' && j.test.code === -1
        ? ['wait', tx('Sonuç vermedi')]
        : warning === 'failed'
        ? ['bad', tx('Geçmedi')]
        : run === 'stale'
          ? ['wait', tx('Güncel değil')]
          : run || (warning && cleanChecks(j?.checks)?.status !== 'skipped')
            ? ['wait', tx('Sonuç vermedi')]
            : ['none', tx('Çalıştırılmadı')]
  const row = (key, title, [tone, text]) => ({ key, title, tone, text })
  return [
    row('model', tx('Model incelemesi'), [
      verdict === 'pass' ? 'good' : verdict === 'revise' ? 'bad' : verdict ? 'wait' : 'none',
      qualityLabel(verdict),
    ]),
    row('test', tx('Yerel test'), test),
    row('owner', tx('Senin kararın'), j?.accepted && j.status === 'done' ? ['good', tx('Onaylandı')] : ['wait', tx('Bekleniyor')]),
  ]
}

// docs/karar-PAO-61A.md: a delivery whose newest local test failed is held. The saved
// status stays 'review'; list rows carry the flag because they hold no test record.
export const testHeld = (j) =>
  j?.status === 'review' && !j.direct && (j.held === true || testWarning(j) === 'failed')

// docs/karar-PAO-51A.md rule 2: a row is clean only with a current clean audit
// and no failed local check. A failed check or any non-pass audit is a warning
// the owner must read before deciding.
export function decideState(j) {
  if (testWarning(j) || missed(j).length) return 'warn'
  const verdict = qualityVerdict(j)
  if (verdict === null) return 'unchecked'
  return verdict === 'pass' ? 'pass' : 'warn'
}

// A display row carries only identity, counts and the stamp of the reviewed
// version. No request text, answer or file path ever reaches the list.
export function decideRow(j) {
  const files = Array.isArray(j?.files) ? j.files : []
  // Read through a normalized copy: reviewStamp iterates j.files, but a row is
  // still built for a job that carries no files. The job itself is not touched.
  const base = { ...j, files }
  const team = Array.isArray(base.team) ? base.team : []
  const author = team.find((a) => a && a.id === base.final?.agent) || null
  return {
    id: base.id,
    projectId: base.projectId,
    created: base.created,
    title: base.title,
    mode: base.mode,
    state: decideState(base),
    verdict: qualityVerdict(base),
    files: files.length,
    applied: files.filter((f) => f?.applied).length,
    author: author
      ? {
          id: author.id ?? '',
          pool: author.pool ?? '',
          model: author.model ?? '',
          name: author.name ?? '',
        }
      : null,
    stamp: reviewStamp(base),
  }
}

// docs/karar-PAO-51A.md rules 9-10: one request holds at most 200 unique jobs
// and no model call. An invalid request is rejected as a whole, whatever its
// shape, without throwing.
export function decideRequest(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null
  const action = o.action
  if (action !== 'accept' && action !== 'close' && action !== 'reopen') return null
  if (!Array.isArray(o.items) || o.items.length < 1 || o.items.length > DECIDE_MAX) return null
  const seen = new Set()
  const items = []
  for (const item of o.items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null
    const id = item.id
    const projectId = item.projectId
    if (typeof id !== 'string' || !id || id.length > 100) return null
    if (seen.has(id)) return null
    seen.add(id)
    if (typeof projectId !== 'string' || !projectId || projectId.length > 100) return null
    // A reopen needs no stamp; the reviewed version is not re-confirmed.
    const stamp = action === 'reopen' ? '' : item.stamp
    if (action !== 'reopen' && (typeof stamp !== 'string' || stamp.length < 1 || stamp.length > 20000))
      return null
    items.push({ id, projectId, stamp })
  }
  return { action, items }
}
