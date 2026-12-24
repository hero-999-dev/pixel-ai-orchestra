import { familyOf } from './benchmarks.mjs'
import { lightWork, asksChange } from './scope.mjs'

// docs/karar-PAO-30B.md: light work goes to light models, so the strongest
// accounts keep their limits. Points only order accounts that are already
// allowed and ready; they never open, close or force one (rule 6).
const tiers = {
  strong: ['claude-opus-5-6', 'claude-fable-5-2', 'gemini-4-neon', 'gpt-6.3-astra'],
  mid: [
    'claude-opus-5-5',
    'gemini-4-carbon',
    'gemini-helium',
    'gpt-6.2-sol',
    'gpt-6.2-astra',
    'gpt-6.1-terra',
  ],
  support: [
    'claude-sonnet-5-5',
    'gemini-4-hydrogen',
    'mistral-large-4-0-3',
    'mistral-large-4',
    'grok-4.7',
    'glm-5-3',
    'composer-2.5',
  ],
  light: ['claude-haiku-5-5', 'gpt-6-luna'],
}
const byFamily = new Map(Object.entries(tiers).flatMap(([tier, list]) => list.map((id) => [id, tier])))
// An unknown model has no tier and no influence.
export const tierOf = (agent) => byFamily.get(familyOf(agent)) ?? null

// docs/karar-PAO-47A.md rule 2: these audit a small job first. An order, not points.
const smallAuditors = new Set(['glm-5-3', 'mistral-large-4', 'mistral-large-4-0-3'])
export const auditsSmall = (agent) => smallAuditors.has(familyOf(agent))
// docs/karar-PAO-49A.md rules 3 and 6: who writes a small job, and who then audits it first.
export const writesSmall = (agent) => familyOf(agent) === 'glm-5-3'
export const auditsSmallWriter = (agent) => familyOf(agent) === 'claude-sonnet-5-5'

const rows = {
  light: { strong: -18, mid: -4, support: 12, light: 12 },
  // Writing a test takes more than the lightest model offers.
  lightTests: { strong: -18, mid: -4, support: 12, light: -6 },
  risk: { strong: 10, mid: 6, support: -8, light: -20 },
  audit: { strong: -6, mid: 8, support: 0, light: -14 },}
export const tierReasons = Object.freeze({
  light: 'Hafif iş · güçlü model limiti korunuyor',
  risk: 'Riskli iş · güçlü denetçi',
  audit: 'Denetim · orta kademe yeter',
  small: 'Küçük iş · denetim destek modelde',
  writer: 'Küçük iş · GLM yazar',
  sonnet: 'Küçük iş · Sonnet denetler',
})
const lightRow = (work) => ({ reason: 'light', points: work === 'tests' ? rows.lightTests : rows.light })

// The brief is the order; the title may only name it.
const branchWork = (focus) => {
  const work = lightWork(focus?.brief)
  const named = lightWork(focus?.title)
  return named ? (named === work ? work : null) : asksChange(focus?.title) ? null : work
}

// Rule 5: the row of one call, or null when tiers do not take part in it at all.
export function tierRow(job, call) {
  if (job.mode !== 'live' || !job.smart || job.rules.benchmarks === false || call.force) return null
  const { stage } = call
  const risk = job.smart.risk === true
  if (stage === 'vote') return lightRow()
  if (['quality', 'review'].includes(stage)) {
    const reason = risk ? 'risk' : 'audit'
    return { reason, points: rows[reason] }
  }
  if (!risk) {
    const work = ['chat', 'final'].includes(stage)
      ? job.smart.work
      : stage === 'branch'
        ? branchWork(call.focus)
        : null
    if (work) return lightRow(work)
  }
  return { reason: null, points: {} }
}
export function tierFit(agent, row) {
  const tier = row ? tierOf(agent) : null
  if (!tier) return null
  const points = row.points[tier] || 0
  // The reason is shown only when the tier spoke for this account, so the line
  // never praises a model the tier argued against (rule 8).
  return { tier, points, reason: points > 0 ? row.reason : null }
}
