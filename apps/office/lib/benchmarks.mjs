import { hostedVariant } from './model-labels.mjs'

// Curated, dated measurements for models in this office. Public test percentages
// are not success probabilities for a local project, nor signals about its budget.
export const benchmarkSources = Object.freeze({
  asOf: '2026-12-20',
  bench: 'https://benchlm.ai/',
  cursor: 'https://cursor.com/cursorbench',
  version: '4.1',
})
// BenchLM fields are overall, agentic, coding, reasoning. Missing fields are unknown.
const scores = {
  'gpt-6.3-astra': [95.2, 95, 96, 95],
  'gpt-6.2-astra': [91.2, 93, 89, 93],
  'gpt-6-astra': [83.7, 87, 82, 88],
  'gpt-6.2-sol': [85.4, 87, 82, 89],
  'gpt-6.1-sol': [81.1, 84, 81, 83],
  'gpt-6.1-terra': [80.8, 83, 81, 80],
  'gpt-6-luna': [61.3],
  'gemini-4-neon': [92.7, 92, 93, 94],
  'gemini-4-carbon': [88.9, 89, 92, 89],
  'gemini-4-hydrogen': [78.9, 82, 77, 77],
  'gemini-helium': [81.1, 86, 80],
  'claude-fable-5-2': [93.2, 93, 92, 94],
  'claude-opus-5-5': [82.5, 87, 88, 81],
  'claude-sonnet-5-5': [77.5, 81, 86, 75],
  'claude-haiku-5-5': [63.3],
  'glm-5-3': [63.5],
  'mistral-large-4': [55.8],
}
// CursorBench 4.1 coding accuracy by exact effort. No interpolation for Ultra,
// Persistent, Fast, alternate context sizes or an unrecognised CLI model ID.
const coding = {
  'gpt-6.3-astra': { low: 44.5, medium: 56.5, high: 62.1, xhigh: 64.4, max: 67.7 },
  'gpt-6.2-astra': { low: 45.7, medium: 58.8, high: 62.8, xhigh: 63.1, max: 65.2 },
  'gpt-6.2-sol': { low: 38.4, medium: 50.5, high: 53, xhigh: 53.8, max: 57.3 },
  'gpt-6.1-terra': { none: 32.5, low: 34.9, medium: 43.6, high: 46.7, xhigh: 49.4, max: 54.6 },
  'gpt-6-luna': { none: 12.1, low: 15.6, medium: 25.5, high: 28.9, xhigh: 31, max: 32.8 },
  'gemini-4-neon': { low: 45.5, medium: 57.7, high: 63.7, xhigh: 65.4 },
  'gemini-4-carbon': { low: 55, medium: 60.4, high: 61.5 },
  'gemini-4-hydrogen': { low: 23.9, medium: 46.4, high: 57.3, xhigh: 61.4 },
  'gemini-helium': { minimal: 25.4, low: 29, medium: 45.3, high: 54.7, xhigh: 57.4 },
  'claude-fable-5-2': { low: 53.4, medium: 54.2, high: 56.5, xhigh: 58.8, max: 61.3 },
  // Only the Max level is published for 5.6 (PAO-30B rule 10).
  'claude-opus-5-6': { max: 63.9 },
  'claude-opus-5-5': { low: 42.7, medium: 50, high: 54.5, xhigh: 56.7, max: 58.1 },
  'claude-sonnet-5-5': { low: 31.8, medium: 34.3, high: 43.8, xhigh: 49.9, max: 54.4 },
  'claude-haiku-5-5': { low: 27.8, medium: 34.2, high: 37.5, xhigh: 45.2, max: 48.4 },
  'grok-4.7': { low: 31.5, medium: 42.5, high: 46, xhigh: 48.6 },
}
export function familyOf(a) {
  const { base } = hostedVariant(a?.model)
  return base.replace(/^glm-5\.3$/, 'glm-5-3')
}
export function benchmark(a) {
  const variant = hostedVariant(a?.model)
  const key = familyOf(a)
  const family = key === 'mistral-large-4-0-3'
  const id = family ? 'mistral-large-4' : key
  const [overall, agentic, code, reasoning] = Object.hasOwn(scores, id) ? scores[id] : []
  const level = variant.effort || a?.effort
  const row = Object.hasOwn(coding, key) ? coding[key] : null
  const cursor = !variant.suffix && row && Object.hasOwn(row, level) ? row[level] : undefined
  return { overall, agentic, code, reasoning, cursor, family }
}
export function taskDomain(job, call) {
  if (call.stage === 'plan') return 'agentic'
  if (['opinion', 'joint', 'options', 'ballot'].includes(call.stage)) return 'reasoning'
  const key = [job.request, call.role, call.focus?.title, call.focus?.brief]
    .join(' ')
    .toLowerCase()
    .replaceAll('i\u0307', 'i')
  // Match whole Turkish words too. A literary review may include "okudu"
  // and a request to apply a style is not in itself a coding task.
  const words = key.match(/[\p{L}\d_]+/gu) || []
  if (
    /\.(?:[mc]?[jt]sx?|py|dart|rs|go|css|cs|java|html?|cpp|php|swift|kt)\b/u.test(key) ||
    words.some((word) =>
      /^(?:code|coding|bug|bugfix|debug|refactor|api|cli|software|tests?|function|python|html|sql|typescript|javascript|css|react|kod(?:u|un|una|unu|unda|undan|daki|a|la\p{L}*|ları\p{L}*)?|hata(?:yı|sı|lar\p{L}*)?|yazılım\p{L}*|programla(?:ma|yın)?|fonksiyon\p{L}*|uygulama(?:yı|ya|da|daki)?)$/u.test(
        word,
      ),
    )
  )
    return 'code'
  if (['quality', 'review', 'vote'].includes(call.stage)) return 'reasoning'
  return 'overall'
}
export function fitEvidence(agent, domain) {
  const m = benchmark(agent)
  const exact = m[domain]
  const bench = exact ?? m.overall
  // Independent, bounded bonuses around a neutral midpoint. A missing measurement
  // has zero influence. Each source retains its own scale and meaning.
  const benchPoints = bench == null ? 0 : (bench - 75) * 0.38 * (m.family ? 0.4 : exact == null ? 0.55 : 1)
  const cursorPoints = domain === 'code' && m.cursor != null ? (m.cursor - 50) * 0.42 : 0
  return {
    domain:
      exact != null || (domain === 'code' && m.cursor != null)
        ? domain
        : bench != null
          ? 'overall'
          : undefined,
    bench,
    cursor: domain === 'code' ? m.cursor : undefined,
    family: m.family,
    points: Math.max(-15, Math.min(15, benchPoints + cursorPoints)),
  }
}
