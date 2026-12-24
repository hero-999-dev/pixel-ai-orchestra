import { recallNotes } from './recall.mjs'
import { tx } from './i18n.mjs'
import { qualityVerdict } from './quality.mjs'
export const noteKinds = ['architecture', 'decision', 'preference', 'lesson']
export function memoryLabel(kind) {
  return tx(
    { architecture: 'Mimari', decision: 'Karar', preference: 'Tercih', lesson: 'Ders' }[kind] || 'Not',
  )
}
// No additional model call, no search across projects. Owner-pinned preferences
// are evergreen. Other pinned items still need a topic or file match.
export function selectedNotes(memory, project, query, files = []) {
  if (!memory?.enabled || !project || !Array.isArray(memory.notes)) return []
  const candidates = memory.notes.filter(
    (n) => n?.project === project && n.enabled === true && typeof n.text === 'string',
  )
  const permanent = candidates
    .filter((n) => n.kind === 'preference' && n.pinned === true)
    .sort((a, b) => b.updated - a.updated)
  const fixed = []
  let maxChars = 1400
  for (const n of permanent) {
    if (fixed.length === 4) break
    if (n.text.length > maxChars) continue
    fixed.push(n)
    maxChars -= n.text.length
  }
  const more = candidates.filter((n) => !permanent.includes(n))
  const ids = recallNotes(more, { project, query, files, maxChars })
  return [...fixed, ...ids.map((id) => more.find((n) => n.id === id)).filter(Boolean)].slice(0, 4)
}
export function memoryRefs(memory, project, query, files) {
  return selectedNotes(memory, project, query, files).map(({ id, updated }) => ({ id, updated }))
}
// References capture the exact approved versions. A queued task cannot gain new
// context after submission. Recheck on retries and after a restart.
export function resolveNotes(memory, job) {
  if (
    !memory?.enabled ||
    job.mode !== 'live' ||
    !Array.isArray(job.noteRefs) ||
    memory.epoch !== job.memoryEpoch
  )
    return []
  const result = []
  let room = 1400
  for (const { id, updated } of job.noteRefs.slice(0, 4)) {
    const item = memory.notes.find(
      (n) => n.id === id && n.updated === updated && n.enabled && n.project === job.projectId,
    )
    if (item && item.text.length <= room) {
      result.push({ kind: item.kind, text: item.text })
      room -= item.text.length
    }
  }
  return result
}

export const noteSignature = (text) => text.toLowerCase().replace(/\s+/g, ' ').trim()
// A model may propose a compact convention. Only a fresh independent check
// and the owner's visible approval can promote it to a reusable project note.
export function proposedDecision(job, memory) {
  const note = job?.final?.projectNote
  if (
    !job?.suggestNote ||
    !note ||
    job.status !== 'review' ||
    !memory?.enabled ||
    job.rating === 'improve' ||
    job.mode !== 'live' ||
    job.direct ||
    job.consoleSeat ||
    job.projectId === 'chat' ||
    memory.notes.length >= 80 ||
    qualityVerdict(job) !== 'pass' ||
    job.files?.some((f) => f.incomplete) ||
    memory.notes.some((n) => noteSignature(n.text) === noteSignature(note))
  )
    return ''
  return note
}
