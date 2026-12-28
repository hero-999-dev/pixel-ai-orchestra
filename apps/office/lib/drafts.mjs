// A draft belongs to the exact message it would follow. These values never
// cross the IPC boundary until the user actually sends them.
export const draftKey = (project, job) => JSON.stringify([project, job || null])
export const terminalKey = (p, a) =>
  JSON.stringify(['tty', p.id, p.mode, a?.id, a?.pool, a?.model, a?.effort || ''])
export const sameEndpoint = (a, b) =>
  !!a &&
  !!b &&
  a.id === b.id &&
  a.pool === b.pool &&
  a.model === b.model &&
  (a.effort || '') === (b.effort || '')
export const exhaustedCLI = (j) => !!(j?.consoleSeat && !j.final && j.used >= j.rules?.maxCalls)
export function reopenCLI(drafts, p, j, agent, commit = false) {
  if (
    !exhaustedCLI(j) ||
    !agent?.enabled ||
    j.projectId !== p.id ||
    j.mode !== p.mode ||
    !['blocked', 'paused', 'limit'].includes(j.status) ||
    !sameEndpoint(
      agent,
      j.team?.find((a) => a.id === j.consoleSeat),
    ) ||
    typeof j.request !== 'string' ||
    !j.request.trim() ||
    j.request.length > 10000
  )
    return null
  const key = terminalKey(p, agent)
  if (drafts.has(key)) return 'existing'
  if (commit) {
    drafts.set(key, j.request)
    drafts.set('retry|' + key, j.id)
    // A user must explicitly include a new conversation or new notes. A
    // failed message can be retried after a project has changed substantially.
    drafts.set('fresh|' + key, true)
    drafts.set('skip|' + key, true)
  }
  return 'ready'
}
// An existing unsent draft may be unrelated to the failed message that
// opened the card. Only an explicit retry of that exact turn follows it.
export function retryOrigin(drafts, key, composeFor, selected, previous) {
  return composeFor &&
    composeFor === selected &&
    drafts.get('retry|' + key) === composeFor &&
    drafts.has(key) &&
    !previous
    ? composeFor
    : undefined
}
export function keepDraft(drafts, key, { text, photos, names, linked, skipNotes, answerOnly, secondCheck }) {
  if (text || photos.length || names.length || skipNotes || answerOnly || secondCheck)
    drafts.set(key, {
      text,
      photos,
      names,
      linked,
      ...(skipNotes ? { skipNotes: true } : {}),
      ...(answerOnly ? { answerOnly: true } : {}),
      ...(secondCheck ? { secondCheck: true } : {}),
    })
  else drafts.delete(key)
}
// When an inbox job updates the open project's selected job, keep any text or
// attachments the owner is currently composing instead of discarding them.
export function transitionChatDraft(drafts, prevKey, nextKey, current, nextJob) {
  if (prevKey === nextKey) return null
  const hasDraft = !!(
    current.text ||
    current.photos?.length ||
    current.names?.length ||
    current.skipNotes ||
    current.answerOnly ||
    current.secondCheck
  )
  if (nextJob?.via === 'inbox' && hasDraft && !drafts.has(nextKey)) {
    const carried = { ...current, linked: false }
    drafts.delete(prevKey)
    keepDraft(drafts, nextKey, carried)
    return carried
  }
  keepDraft(drafts, prevKey, current)
  const saved = drafts.get(nextKey) || {}
  return {
    text: saved.text || '',
    photos: saved.photos || [],
    names: saved.names || [],
    linked: saved.linked !== false,
    skipNotes: !!saved.skipNotes,
    ...(saved.answerOnly ? { answerOnly: true } : {}),
    ...(saved.secondCheck ? { secondCheck: true } : {}),
  }
}
export function photoRoom(drafts, key, photos, files) {
  // Avoid dropping older unsent attachments when several projects are open.
  let bytes = 0
  for (const [id, draft] of drafts) {
    if (id === key) continue
    for (const photo of draft.photos || []) bytes += photo.data.length
  }
  for (const photo of photos) bytes += photo.data.length
  for (const file of files) bytes += Math.ceil(file.size / 3) * 4 + 64
  return bytes <= 96 * 1024 * 1024
}
