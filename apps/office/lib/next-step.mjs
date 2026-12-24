// Pick the next step from evidence about the delivery, per docs/karar-PAO-21B.md.
// Pure preview: no clock, randomness, disk, network or model call. Input text
// never reaches the output; only fixed codes and numbers do.
export const steps = Object.freeze(['keep', 'produce', 'fix', 'specialist', 'review', 'council', 'stop', 'wait', 'ask'])
export const reasons = Object.freeze([
  'user_choice',
  'start_single',
  'fix_part',
  'repeat_failure',
  'unresolved',
  'method_split',
  'ambiguity',
  'reviewed',
  'review_uncertain',
  'review_floor',
  'checks_passed',
  'baseline_solo',
  'test_permission',
  'no_evidence',
  'user_solo',
  'quota',
  'unmeasured',
  'no_calls',
  'reserve',
  'budget',
])
const KINDS = ['solo', 'pair', 'squad', 'crew']
const VERDICTS = ['pass', 'revise', 'uncertain', 'unavailable', 'stale']
const QUOTAS = ['ok', 'low', 'blocked', 'unknown']
const CALLS = ['produce', 'fix', 'specialist', 'review', 'council']
const FREE = () => ({ calls: 0, tokens: { low: 0, high: 0 } })
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x)
const int = (x, min, fallback) => (Number.isSafeInteger(x) && x >= min ? x : fallback)

// Malformed or missing fields fall back to the cautious default.
function normalize(raw) {
  const s = isObj(raw) ? raw : {}
  const ex = isObj(s.explicit) ? s.explicit : {}
  const t = isObj(s.test) ? s.test : null
  return {
    risk: s.risk !== false,
    planned: KINDS.includes(s.planned) ? s.planned : 'pair',
    team: ex.team === true,
    vote: ex.vote === true,
    plan: ex.plan === true,
    askReview: ex.review === true,
    solo: ex.solo === true,
    attempts: int(s.attempts, 0, 0),
    modules: int(s.modules, 1, 1),
    passed: t?.status === 'passed' && t.trusted === true,
    testFailed: t?.status === 'failed' && t.trusted === true,
    testable: s.testable === true,
    failures: int(s.failures, 0, 0),
    uncertain: s.uncertain === true,
    disagreement: s.disagreement === true,
    review: VERDICTS.includes(s.review) ? s.review : null,
    specialist: s.specialist === true,
    council: s.council === true,
    callsLeft: int(s.callsLeft, 0, 0),
    quota: QUOTAS.includes(s.quota) ? s.quota : 'unknown',
    strict: s.strict === true,
    tokensLeft:
      typeof s.tokensLeft === 'number' && Number.isFinite(s.tokensLeft) && s.tokensLeft >= 0 ? s.tokensLeft : null,
    estimate: isObj(s.estimate) ? s.estimate : {},
  }
}

// A record counts only with safe integers, calls >= 1 and 0 < low <= high.
function estimateOf(estimate, step) {
  const e = Object.hasOwn(estimate, step) ? estimate[step] : null
  if (!isObj(e)) return null
  const { calls, low, high } = e
  if (!Number.isSafeInteger(calls) || calls < 1) return null
  if (!Number.isSafeInteger(low) || !Number.isSafeInteger(high) || low <= 0 || low > high) return null
  return { calls, low, high }
}

function costOf(s, step) {
  if (!CALLS.includes(step)) return FREE()
  const e = estimateOf(s.estimate, step)
  if (e) return { calls: e.calls, tokens: { low: e.low, high: e.high } }
  return { calls: step === 'council' ? null : 1, tokens: null }
}

// Decision table: the first matching row wins.
function choose(s, must) {
  const failed = s.testFailed || s.review === 'revise'
  if (s.team || s.vote || s.plan) return ['keep', 'user_choice']
  if (s.attempts === 0) return ['produce', 'start_single']
  if (failed) {
    if (s.failures <= 1) return ['fix', 'fix_part']
    if (!s.specialist) return ['specialist', 'repeat_failure']
    if (!s.council) return ['council', 'unresolved']
    return ['ask', 'unresolved']
  }
  if (s.disagreement) {
    if (s.council) return ['ask', 'method_split']
    return [s.modules > 1 || s.specialist ? 'council' : 'specialist', 'method_split']
  }
  if (s.uncertain) return s.specialist ? ['ask', 'ambiguity'] : ['specialist', 'ambiguity']
  if (must) {
    if (s.review === 'pass') return ['stop', 'reviewed']
    if (s.review === 'uncertain') return ['ask', 'review_uncertain']
    return ['review', 'review_floor']
  }
  if (s.passed) return ['stop', 'checks_passed']
  if (s.review === 'pass') return ['stop', 'reviewed']
  if (s.planned === 'solo') return ['stop', 'baseline_solo']
  if (s.testable) return ['ask', 'test_permission']
  if (s.review === null || s.review === 'stale') return ['review', 'no_evidence']
  return ['ask', 'no_evidence']
}

export function nextStep(state) {
  const s = normalize(state)
  const must = s.risk || s.askReview
  let [step, reason] = choose(s, must)
  let wanted = null
  let over = false
  // One requested model blocks extra seats before any budget check.
  if (s.solo && (step === 'specialist' || step === 'council')) {
    wanted = step
    ;[step, reason] = ['ask', 'user_solo']
  }
  const cost = costOf(s, wanted ?? step)
  if (CALLS.includes(step)) {
    const held = must && step === 'review'
    const need = cost.calls ?? 2
    const e = estimateOf(s.estimate, step)
    let gate = null
    if (s.quota === 'blocked') gate = ['wait', 'quota']
    else if (s.strict && s.quota === 'unknown') gate = ['wait', 'unmeasured']
    else if (s.callsLeft < need) gate = [held ? 'wait' : 'ask', 'no_calls']
    else if (s.quota === 'low') gate = [held ? 'wait' : 'ask', 'reserve']
    else if (e && s.tokensLeft !== null && e.high > s.tokensLeft) {
      if (held) over = true
      else gate = ['ask', 'budget']
    }
    if (gate) {
      wanted = step
      ;[step, reason] = gate
    }
  }
  return {
    step,
    reason,
    wanted,
    required: must && (wanted ?? step) === 'review',
    verified: step === 'stop' && (s.passed || s.review === 'pass'),
    over,
    cost,
  }
}
