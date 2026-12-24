import { randomUUID } from 'node:crypto'
import { noteKinds, noteSignature } from './memory.mjs'
import { redact } from './workspace.mjs'
import { OfficeError } from './capacity.mjs'
import { tx } from './i18n.mjs'

const fail = (msg) => {
  throw new OfficeError('memory', tx(msg))
}
const noteKey = (id) => 'notes:' + id
export function loadMemory(repo, project) {
  return repo.get(noteKey(project), {
    enabled: !!project && project !== 'chat',
    version: 0,
    epoch: 0,
    notes: [],
  })
}
const sensitive = (text) =>
  redact(text) !== text ||
  /(?:^|[\s'"])(?:password|api[_-]?key|token|secret|parola|şifre|authorization|access[_-]?token)['"]?\s*[:=]\s*\S+|-----BEGIN |(?:^|\s)(?:sk-|gh[pousr]_|Bearer\s+)\S+/iu.test(
    text,
  )
export function compactDecision(raw) {
  if (typeof raw !== 'string') return ''
  const value = raw.trim()
  if (
    value.length < 12 ||
    value.length > 300 ||
    sensitive(value) ||
    /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069<>{}\x60]|(?:https?:\/\/|[a-z]:[\\/]|@|^[\\/]|\bdata:)|\S{65,}/iu.test(
      value,
    )
  )
    return ''
  if (
    /(?:ignore|forget|disregard|override)\b.*(?:rules?|instruction|prompt|previous)|(?:kuralları|talimatları|yönergeleri).*(?:unut|görmezden|yoksay|yok say)/iu.test(
      value,
    )
  )
    return ''
  return value
}
export function changeNotes(repo, project, o, approvedJob = null) {
  const memory = loadMemory(repo, project)
  if (o.projectId !== project || o.version !== memory.version)
    fail('Proje notları değişti. Güncel listeyi aç.')
  const index = memory.notes.findIndex((n) => n.id === o.id)
  const old = memory.notes[index]
  const when = Math.max(Date.now(), (old?.updated || 0) + 1)
  if (o.action === 'toggle' && typeof o.enabled === 'boolean') {
    if (memory.enabled && !o.enabled) memory.epoch++
    memory.enabled = o.enabled
  } else if (o.action === 'delete' && old) {
    memory.notes.splice(index, 1)
  } else if (o.action === 'save' && (!o.id || old)) {
    if (!old && memory.notes.length >= 80) fail('Bu proje en çok 80 not saklayabilir.')
    const text = typeof o.text === 'string' ? o.text.trim() : ''
    if (
      !text ||
      text.length > 700 ||
      !noteKinds.includes(o.kind) ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(text)
    )
      fail('Not 1 ile 700 karakter arasında olmalı.')
    if (sensitive(text)) fail('Notta gizli bilgi olabilir. Paylaşmadan önce kaldır.')
    if (memory.notes.some((n) => n.id !== o.id && noteSignature(n.text) === noteSignature(text)))
      fail('Bu not projede zaten var.')
    const entry = {
      id: old?.id || randomUUID(),
      project,
      text,
      kind: o.kind,
      pinned: o.pinned === true,
      enabled: o.enabled === true,
      updated: when,
    }
    if (approvedJob) entry.origin = approvedJob
    else if (old?.origin && old.text === text) entry.origin = old.origin
    if (old) memory.notes.splice(index, 1)
    memory.notes.unshift(entry)
  } else fail('Not bulunamadı veya işlem geçersiz.')
  memory.version++
  repo.set(noteKey(project), memory)
  return memory.version
}
export function withdrawDecision(repo, project, jobId) {
  const memory = loadMemory(repo, project)
  const keep = memory.notes.filter((n) => n.origin !== jobId)
  if (keep.length === memory.notes.length) return
  repo.set(noteKey(project), { ...memory, notes: keep, version: memory.version + 1 })
}
