import { distinctModels, isPaid } from './catalog.mjs'
import { tierOf } from './tiers.mjs'

// docs/karar-PAO-36A.md: the manager reads the request first and decides who
// writes it. Pure helpers; the workflow makes the one call.
export const LEAD_LIMIT = 90 * 1000
export const LOADS = Object.freeze(['light', 'normal', 'risky'])
const MIN_CALLS = 5
const MAX_SEATS = 12
// The owner already decided these, or the plan has several branches.
const DECIDED = ['review', 'full_team', 'parallel_work', 'one_model', 'plan', 'planned', 'revision', 'multi_domain']

// Rules 1-3. `cap` is the project's own call ceiling, before the smart plan.
export function leaderDue(job, cap) {
  const { smart, rules } = job
  if (job.mode !== 'live' || !smart || job.direct || rules.leader !== true) return false
  if (!rules.autoHandoff || rules.benchmarks === false || rules.reviewPlan) return false
  if (!['solo', 'pair'].includes(smart.kind) || smart.work || smart.risk === true) return false
  if (smart.requestedParts || smart.requestedVoters) return false
  if (smart.reasons.some((x) => DECIDED.includes(x))) return false
  if (!(cap >= MIN_CALLS) || distinctModels(job.team) < 2) return false
  const boss = job.team.find((a) => a.id === job.boss && a.enabled)
  if (!boss || isPaid(boss.pool)) return false
  return ['strong', 'mid'].includes(tierOf(boss))
}

// Rules 4 and 5. `ranked` comes from capacity.rank, best first.
export function leaderSeats(ranked, bossId, fullReach) {
  const fit = ranked.filter((x) => x.q.ready && !isPaid(x.agent.pool) && tierOf(x.agent))
  const boss = fit.find((x) => x.agent.id === bossId)
  if (!boss) return []
  const able = fullReach(boss.agent) ? fit.filter((x) => fullReach(x.agent)) : fit
  const list = able.slice(0, MAX_SEATS)
  if (!list.includes(boss)) list[list.length - 1] = boss
  if (distinctModels(list.map((x) => x.agent)) < 2) return []
  return list.map((x) => ({
    id: x.agent.id,
    strength: tierOf(x.agent),
    quotaLeft: x.q.known && Number.isFinite(x.q.rest) ? Math.round(x.q.rest) : null,
  }))
}

// Rules 6-8. Changes only the plan of a job that has not produced anything yet.
export function applyLeader(job, reply, seats) {
  const strength = (id) => seats.find((s) => s.id === id)?.strength
  const lead = job.lead
  const { load } = reply
  let { author, reviewer } = reply
  if (load === 'light' && strength(author) === 'strong') author = ''
  if (load === 'risky' && strength(author) !== 'strong') author = job.boss
  if (load === 'normal' && !author) author = job.boss
  if (reviewer === author || (load !== 'risky' && strength(reviewer) === 'strong')) reviewer = ''
  Object.assign(lead, { load, author, reviewer, brief: reply.brief, why: reply.why })
  const smart = job.smart
  if (load === 'light') smart.work = 'leader'
  if (load === 'risky') smart.risk = true
  smart.reasons = [...new Set([...smart.reasons, 'leader_' + load])]
  if (load === 'risky' || (load === 'normal' && strength(author) !== 'strong')) addAudit(job, lead.cap)
}
// `cap` is the project's own call ceiling. PAO-49A rule 5 plans its audit here too.
export function addAudit(job, cap) {
  const { smart } = job
  if (smart.kind !== 'solo') return
  // PAO-63A rule 5: the audit is now part of the plan and no longer gives way to an instruction.
  delete job.steerAudit
  // Extra calls the owner granted meanwhile are never taken back.
  const upTo = (now, add) => Math.max(now, Math.min(cap, now + add))
  const maxCalls = upTo(job.rules.maxCalls, 1)
  // PAO-62A rule 5: one fix and the second audit on top of the audit itself.
  Object.assign(smart, { kind: 'pair', expected: smart.expected + 1, ceiling: Math.max(smart.ceiling, upTo(maxCalls, 2)) })
  smart.reasons = [...new Set([...smart.reasons, 'review_floor'])]
  Object.assign(job.rules, { pair: true, quality: true, maxCalls })
}
// Rule 6 after a handover: the leader trusted a strong author without an audit,
// but a weaker seat delivered.
export function auditAfterHandover(job) {
  if (job.lead?.status !== 'done' || job.lead.load !== 'normal' || !job.final || job.answers.quality) return
  if (tierOf(job.team.find((a) => a.id === job.final.agent)) !== 'strong') addAudit(job, job.lead.cap)
}
