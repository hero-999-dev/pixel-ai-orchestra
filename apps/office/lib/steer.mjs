// docs/karar-PAO-63A.md: instructions the owner adds to a running job. Pure, so
// the screen and the workflow judge the same job the same way.
import { titles } from './catalog.mjs'
import { tx } from './i18n.mjs'
export const STEER_MAX = 5
export const STEER_CHARS = 2000
export const STEER_BYTES = 8000

// The follow-up step runs as a fix, but it is not an audit fix.
export const stepTitle = (row) => (String(row?.key || '').startsWith('steer-') ? tx('Talimat adımı') : titles[row?.stage])
export const jobTitle = (j) => (Object.keys(j.inflight || {}).some((key) => key.startsWith('steer-')) ? tx('Talimat adımı') : titles[j.stage])
export const steerTexts = (j) => (Array.isArray(j?.steers) ? j.steers.map((s) => s.text) : [])
export const steerBytes = (texts) => new TextEncoder().encode(JSON.stringify(texts)).length
// No successful delivery, fix or follow-up step has had these in its prompt.
export const uncovered = (j) => (Array.isArray(j?.steers) ? j.steers.slice(j.steered || 0) : [])
// The job ended without giving them to anyone who could change the delivery.
export const missed = (j) => (['review', 'done'].includes(j?.status) ? uncovered(j) : [])
// Exactly the request while there is no instruction.
export const wholeRequest = (j) => [j.request, ...steerTexts(j)].join('\n')
export const callRoom = (j) => Math.max(j.rules?.maxCalls || 0, j.smart?.ceiling || 0)
// One more call by the author, with the audit still owed kept aside (rule 5).
// An audit that only an instruction added gives way to that instruction.
export const hasRoom = (j) => {
  const owed = j.rules?.quality && !j.steerAudit && !j.quality ? 1 : 0
  return j.used + 1 + owed <= callRoom(j)
}
// No call is left that could carry a new instruction. A running audit is already counted.
export const noSpare = (j) =>
  j.stage === 'quality' ? j.used + 1 > callRoom(j) : ['final', 'fix'].includes(j.stage) && !hasRoom(j)
// Rule 7: a follow-up step wrote, or may have written, the folder. The earlier test
// result no longer describes it and the test is due again. A spent repair stays spent.
export function stepWrote(j) {
  if (j.test) j.test.stale = true
  if (j.checks) {
    j.checks.status = 'stale'
    delete j.checks.proof
  }
  if (j.checkSteps?.fixed) j.checkSteps.retested = false
  else delete j.checkSteps
}
// Rule 2, without what only the running process knows.
export function canTake(j) {
  if (!j || j.status !== 'running' || j.mode !== 'live' || j.direct || j.consoleSeat) return false
  if (j.qualityPending || j.fix || j.quality) return false
  // The plan call is the last one of a discussion: nothing after it could carry it. Once the
  // options are being written, an instruction would reach only some of the voters.
  if (j.discuss && ['joint', 'options', 'ballot'].includes(j.stage)) return false
  // During the audit only the one fix could still carry it; "one model" never gets a fix.
  if (j.stage === 'quality') return !!j.smart && j.smart.kind !== 'solo' && !j.smart.reasons?.includes('one_model')
  return true
}
