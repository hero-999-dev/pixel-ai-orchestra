// docs/karar-PAO-61A.md: which finished run deserves a Windows notification and
// what it may say. Pure: the desktop shell only shows what this returns.
import { say, tx } from './i18n.mjs'
import { redact } from './workspace.mjs'
import { testWarning } from './decide.mjs'
import { missed } from './steer.mjs'
import { providers } from './catalog.mjs'

const line = (value, max) => {
  const text = redact(String(value || ''))
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ')
    .trim()
  return text.length > max ? [...text].slice(0, max - 1).join('') + '…' : text
}
function headline(j) {
  switch (j.status) {
    case 'review':
      if (j.final?.vote) return j.final.vote.winner ? tx('Oylama bitti, onayını bekliyor') : tx('Oylamada kazanan çıkmadı, seçim senin')
      if (j.discuss) return tx('Plan hazır, onayını bekliyor')
      return {
        failed: tx('Test kaldı, teslim hazır değil'),
        missing: tx('İş bitti, test sonuç vermedi'),
      }[testWarning(j)] || (missed(j).length ? tx('İş bitti, bir talimat yetişmedi') : tx('İş bitti, onayını bekliyor'))
    case 'planReview':
      return tx('Plan onayını bekliyor')
    case 'done':
      return tx('Yanıt hazır')
    case 'blocked':
      return tx('İş durdu, sana ihtiyacı var')
    case 'limit':
      return tx('İş sınırda durdu, kararını bekliyor')
    default:
      // Paused and cancelled runs were stopped by the owner; a waiting one resumes by itself.
      return ''
  }
}
export function noticeFor(j, { enabled = true, focused = false, project = '' } = {}) {
  if (!j || !enabled || focused) return null
  const title = headline(j)
  if (!title) return null
  // The name of the job and its project, never an answer, a problem text or a file path.
  const body = [line(j.title, 90), line(project, 40)].filter(Boolean).join('\n')
  return { title, body, project: j.projectId, job: j.id }
}
// docs/karar-PAO-65A.md: the question itself is answered inside the office.
export function restNotice(asks, { enabled = true, focused = false } = {}) {
  if (!asks?.length || !enabled || focused) return null
  const names = [...new Set(asks.map((x) => providers[x.pool]?.name || x.pool))]
  return {
    title: say('{name} · kota %5’in altında', { name: names.join(', ') }),
    body: tx('Molaya alalım mı? Yanıt verene kadar çalışmaya devam eder.'),
  }
}
