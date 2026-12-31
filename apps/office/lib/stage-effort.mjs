// docs/karar-PAO-25A.md: effort per stage. Pure, no I/O. The caller keeps
// routing, quota, prompts and voting on the seat itself; only the process
// that runs the turn receives the capped level (rules 1, 8).
import { tx, say } from './i18n.mjs'
import { levelsFor, listed, titles, mistralLevels, MISTRAL_LEVELS } from './catalog.mjs'
import { hostedVariant, effortLabel } from './model-labels.mjs'
import { ULTRACODE } from './ultracode.mjs'

export const STAGE_EFFORT_MODES = Object.freeze(['off', 'balanced', 'lean'])
// Rule 2; docs/karar-PAO-30A.md rule 5 adds the quality ceiling to balanced. A missing stage stays at the worker's own level.
const BALANCED = Object.freeze({ lead: 'low', plan: 'low', vote: 'low', review: 'medium', reply: 'medium', final: 'medium', quality: 'medium', opinion: 'medium', joint: 'medium', options: 'medium', ballot: 'low' })
export const STAGE_CEILINGS = Object.freeze({
  off: Object.freeze({}),
  balanced: BALANCED,
  lean: BALANCED,
})
// The only ordered scale. 'none', 'minimal', 'ultra', 'persistent' and '' are
// outside it and never touched (no guess about their place).
export const EFFORT_ORDER = Object.freeze(['low', 'medium', 'high', 'xhigh', 'max'])
// Rule 5. Pools whose level is part of the model id (Google, Cursor, Grok)
// change only through a path verified with the real CLI. This is the one place
// to add one: pool -> base id -> levels proven to exist as `<base>-<level>`.
// Google: each id below answered through agy on 2026-12-21 and an unknown id was
// refused; on one reasoning task Neon's thinking tokens were 4,678 / 3,394 / 792
// at high / medium / low. Cursor and Grok are not verified: every such worker
// stays as it is and the job record says so.
const LOW_MEDIUM = Object.freeze(['low', 'medium'])
export const VERIFIED_LOWER = Object.freeze({
  google: Object.freeze({
    'gemini-4-neon': LOW_MEDIUM,
    'gemini-4-carbon': LOW_MEDIUM,
    'gemini-helium': LOW_MEDIUM,
    'gemini-4-hydrogen': LOW_MEDIUM,
    'claude-opus-5-5': LOW_MEDIUM,
    'claude-sonnet-5-5': LOW_MEDIUM,
  }),
  cursor: Object.freeze({}),
  grok: Object.freeze({}),
})
const EMBEDDED = ['google', 'cursor', 'grok']

export const cleanStageEffort = (value) => (STAGE_EFFORT_MODES.includes(value) ? value : 'balanced')
export const stageCeiling = (mode, stage) => STAGE_CEILINGS[cleanStageEffort(mode)][stage] || ''
// PAO-70A rule 3: Ultracode counts as above max here and is never a target.
const rank = (level) => (level === ULTRACODE ? EFFORT_ORDER.length : EFFORT_ORDER.indexOf(level))

// The worker's own level: the seat's level, or a pool default that is known
// (Claude: medium; Codex: the model cache default). '' is unknown.
export function ownEffort(agent, capabilities = {}) {
  if (EMBEDDED.includes(agent?.pool)) return hostedVariant(agent.model).effort
  return agent?.effort || levelsFor(agent?.pool, agent?.model, capabilities).default || ''
}
// Levels the model is known to accept, ordered, in the scale only.
export function acceptedEfforts(agent, capabilities = {}) {
  if (EMBEDDED.includes(agent?.pool)) {
    const { base, suffix } = hostedVariant(agent.model)
    return suffix ? [] : [...(VERIFIED_LOWER[agent.pool]?.[base] || [])]
  }
  // PAO-25C item 4: an unknown or empty Vibe model id has no measured levels.
  // levelsFor keeps its own answer for the settings screen.
  if (
    agent?.pool === 'mistral' &&
    !listed('mistral', agent.model, capabilities) &&
    mistralLevels(agent.model) === MISTRAL_LEVELS.other
  )
    return []
  return levelsFor(agent?.pool, agent?.model, capabilities).options.filter((e) => EFFORT_ORDER.includes(e))
}

// Returns { agent, effort, from, lowered, unverified }. `agent` is the seat
// itself when nothing changes, so the command line is byte-identical (rule 2 off).
// PAO-30A rule 5: the audit of a risky task keeps the worker's own level.
export function stageEffort(agent, stage, mode, capabilities = {}, { risk = false } = {}) {
  const from = ownEffort(agent, capabilities)
  const same = { agent, effort: from, from, lowered: false, unverified: false }
  const cap = risk && stage === 'quality' ? '' : stageCeiling(mode, stage)
  // Rule 1: never above the worker's own level; unknown own level is untouched.
  if (!cap || rank(from) < 0 || rank(from) <= rank(cap)) return same
  const accepted = acceptedEfforts(agent, capabilities)
  // Rule 4: the ceiling if accepted, else the nearest accepted level below it.
  const to = accepted.filter((e) => rank(e) <= rank(cap)).sort((a, b) => rank(b) - rank(a))[0]
  if (!to) return { ...same, unverified: EMBEDDED.includes(agent.pool) }
  const changed =
    EMBEDDED.includes(agent.pool)
      ? { ...agent, model: hostedVariant(agent.model).base + '-' + to, effort: to }
      : { ...agent, effort: to }
  return { agent: changed, effort: to, from, lowered: true, unverified: false }
}

// Rule 7 (and the rule 5 record): one line per stage, plain text.
export function stageEffortNote(stage, result, name = '') {
  const title = titles[stage] || stage
  if (result.lowered)
    return tx('Aşamaya göre düşünme') + ' · ' + title + ' · ' + effortLabel(result.from) + ' → ' + effortLabel(result.effort)
  if (result.unverified)
    return (
      tx('Aşamaya göre düşünme') + ' · ' +
      title +
      ' · ' +
      say('{name} kendi düzeyinde kaldı ({level}): doğrulanmış daha düşük düzey yok.', {
        name,
        level: effortLabel(result.from),
      })
    )
  return ''
}

// PAO-25C item 5: the single line of a stage with every worker of that stage.
// workers: [{ name, from, to, lowered }]. One worker keeps the line above.
export function stageEffortLine(stage, workers) {
  if (workers.length === 1) {
    const w = workers[0]
    return stageEffortNote(stage, { lowered: w.lowered, unverified: !w.lowered, from: w.from, effort: w.to }, w.name)
  }
  const lowered = workers.filter((w) => w.lowered)
  const kept = workers.filter((w) => !w.lowered)
  const parts = []
  if (lowered.length)
    parts.push(lowered.map((w) => w.name + ' ' + effortLabel(w.from) + ' → ' + effortLabel(w.to)).join(', '))
  if (kept.length) {
    const names = kept.map((w) => w.name).join(', ')
    parts.push(
      kept.length > 1
        ? say('{names} kendi düzeylerinde kaldı: doğrulanmış daha düşük düzey yok.', { names })
        : say('{name} kendi düzeyinde kaldı: doğrulanmış daha düşük düzey yok.', { name: names }),
    )
  }
  return tx('Aşamaya göre düşünme') + ' · ' + (titles[stage] || stage) + ' · ' + parts.join('; ')
}
