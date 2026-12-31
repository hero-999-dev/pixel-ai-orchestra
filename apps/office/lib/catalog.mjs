import { tx, labels } from './i18n.mjs'
import { geminiModels, hostedVariant, modelLabel, EFFORTS } from './model-labels.mjs'
import { familyOf } from './benchmarks.mjs'
import { ULTRACODE, hasUltracode } from './ultracode.mjs'
// Names are roles. A versioned model id, the connection and the quota pool are independent.
export const providers = {
  codex: { name: 'ChatGPT · Codex', cli: 'codex', vision: true },
  claude: { name: 'Claude Code', cli: 'claude', vision: true },
  google: { name: 'Google · Antigravity', cli: 'agy' },
  mistral: { name: 'Mistral · Vibe', cli: 'vibe' },
  glm: { name: 'Z.ai · GLM Coding Plan', key: 'ZAI_CODING_KEY', plan: true },
  cursor: { name: 'Cursor', cli: 'agent' },
  grok: { name: 'Grok CLI', cli: 'grok' },
  openaiApi: { name: 'OpenAI API', key: 'OPENAI_API_KEY', vision: true },
  anthropicApi: { name: 'Anthropic API', key: 'ANTHROPIC_API_KEY', vision: true },
  geminiApi: { name: 'Gemini API', key: 'GEMINI_API_KEY', vision: true },
  mistralApi: { name: 'Mistral API', key: 'MISTRAL_API_KEY' },
  glmApi: { name: 'Z.ai API', key: 'ZAI_API_KEY' },
  grokApi: { name: 'xAI API', key: 'XAI_API_KEY' },
}
export const isPaid = (key) => !!providers[key]?.key && !providers[key].plan
// GLM and Grok are hosted seats here. A dormant standalone connector is
// not a subscription. Preserve visibility of any explicitly selected route.
export function visibleAccount(pool, state) {
  if (!['glm', 'grok', 'glmApi', 'grokApi'].includes(pool)) return true
  return (
    state.general?.separateAccounts === true ||
    state.roster?.some((a) => a.pool === pool && a.enabled) === true ||
    (!!providers[pool]?.key && state.connections?.[pool]?.ready === true)
  )
}
// A worker can be renamed, dressed or assigned to another role without
// becoming an independent model on the same connection.
const nativeClaude = Object.freeze({
  fable: 'claude-fable-5-2',
  opus: 'claude-opus-5-5',
  sonnet: 'claude-sonnet-5-5',
  haiku: 'claude-haiku-5-5',
})
// Other native ids a seat may be set to. Each level answered through the Claude CLI
// (low, medium, high) on 2026-12-21; the seat's default model stays as listed above.
export const otherClaude = Object.freeze(['claude-opus-5-6', 'claude-sonnet-5-6'])
export const modelIdentity = (agent) => {
  const raw = (agent.model || '').trim().toLowerCase()
  const model = ['google', 'cursor'].includes(agent.pool)
    ? hostedVariant(raw).base
    : agent.pool === 'claude' && Object.hasOwn(nativeClaude, raw)
      ? nativeClaude[raw]
      : raw
  return agent.pool + '|' + model
}
// A billing connection may fail over to another host for the same model.
// The different host, alias or effort still cannot cast another vote.
export function contributorIdentity(seatOrRoute) {
  const route = typeof seatOrRoute === 'string' ? seatOrRoute : modelIdentity(seatOrRoute)
  return familyOf({ model: route.split('|').at(-1) }) || route
}
export const distinctModels = (team) => new Set(team.filter((a) => a.enabled).map(contributorIdentity)).size
export const cast = [
  ['astra', 'Astra', 'codex', 'gpt-6.3-astra', 'Mimari', 0],
  ['fable', 'Fable', 'claude', nativeClaude.fable, 'Strateji', 1],
  ['neon', 'Neon', 'google', geminiModels[0].id, 'Araştırma', 2],
  ['opus', 'Opus', 'claude', nativeClaude.opus, 'Tasarım', 3],
  ['mistral', 'Mistral 4', 'mistral', 'mistral-large-4-0-3', 'Test', 4],
  ['vibeGlm', 'GLM 5.3', 'mistral', 'glm-5-3', 'Uygulama', 5],
  ['sol', 'Sol', 'codex', 'gpt-6.2-sol', 'Kod', 6],
  ['grok', 'Grok', 'cursor', 'grok-4.7-medium', 'Eleştiri', 7],
  ['terra', 'Terra', 'codex', 'gpt-6.1-terra', 'İnceleme', 8],
  ['sonnet', 'Sonnet', 'claude', nativeClaude.sonnet, 'Kod', 9],
  ['haiku', 'Haiku', 'claude', nativeClaude.haiku, 'Özet', 10],
  ['googleOpus', 'Opus 5.5', 'google', 'claude-opus-5-5-high', 'Mimari', 11],
  ['googleSonnet', 'Sonnet 5.5', 'google', 'claude-sonnet-5-5-high', 'Kod', 9],
  ['glm', 'GLM · Z.ai', 'glm', 'glm-5', 'Uygulama', 5],
  ['composer', 'Composer', 'cursor', 'composer-2.5', 'Uygulama', 11],
  ['xgrok', 'Grok CLI', 'grok', '', 'Eleştiri', 7],
  ['luna', 'Luna', 'codex', 'gpt-6-luna', 'Test', 2],
  ['carbon', 'Carbon', 'google', geminiModels[1].id, 'Araştırma', 6],
  ['helium', 'Helium', 'google', geminiModels[2].id, 'İnceleme', 4],
  ['hydrogen', 'Hydrogen', 'google', geminiModels[3].id, 'Kod', 8],
  ['apiOpen', 'GPT API', 'openaiApi', '', 'Mimari', 0],
  ['apiClaude', 'Claude API', 'anthropicApi', '', 'Kod', 3],
  ['apiGem', 'Gemini API', 'geminiApi', '', 'Araştırma', 2],
  ['apiMist', 'Mistral API', 'mistralApi', '', 'Test', 4],
  ['apiGLM', 'GLM API', 'glmApi', '', 'Uygulama', 5],
  ['apiX', 'Grok API', 'grokApi', '', 'Eleştiri', 7],
  // Alternative managers on the same Cursor account. These seats are opt-in.
  ['cursorAstra', 'Astra · Cursor', 'cursor', 'gpt-6.3-astra-high', 'Mimari', 0],
  ['cursorFable', 'Fable · Cursor', 'cursor', 'claude-fable-5-2-high', 'Strateji', 1],
  ['cursorOpus', 'Opus · Cursor', 'cursor', 'claude-opus-5-5-xhigh', 'Tasarım', 3],
].map(([id, name, pool, model, role, look], index) => ({
  id,
  name,
  pool,
  model,
  role,
  look,
  enabled: index < 12 || ['carbon', 'helium', 'hydrogen'].includes(id),
}))
// PAO-81A rule 8: a listed model nobody on the cast uses gets a seat of its own. The id
// carries the connection and the model, so a saved team finds it without a second registry.
const LISTED_SEAT = /^x-(claude|mistral)-([a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,87})$/
export const listedSeatId = (pool, model) => 'x-' + pool + '-' + model
export function listedSeat(id) {
  const [, pool, model] = LISTED_SEAT.exec(id) || []
  if (!pool) return null
  const look = [...model].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 12, 7)
  return { id, name: modelLabel(model) || model, pool, model, role: 'Uygulama', look, enabled: false, listed: true }
}
export const seatFor = (id) => cast.find((a) => a.id === id) || listedSeat(id)
// `lists`: the models each CLI named. `keep`: seats a saved team already has.
export function listedSeats(lists = {}, overrides = {}, keep = []) {
  const used = new Set(cast.map((a) => a.pool + '|' + (overrides[a.id]?.model || a.model)))
  const open = Object.entries(lists).flatMap(([pool, models]) =>
    models.filter((model) => !used.has(pool + '|' + model)).map((model) => listedSeatId(pool, model)),
  )
  return [...new Set([...open, ...keep])].map(listedSeat).filter(Boolean)
}
export const previousMembers = cast.slice(0, 12).map((a) => a.id)
export function listing(team) {
  const order = ['astra', 'fable', 'neon', 'carbon', 'helium', 'hydrogen']
  const weight = (a) => (order.includes(a.id) ? order.indexOf(a.id) : order.length)
  return team.slice().sort((a, b) => weight(a) - weight(b))
}
// Measured against Vibe 3.1.4 on 2026-12-21: the API refuses any other level.
// Mistral 5 was measured on 2026-12-27; it has Max and no Medium.
// A model outside these families gets the levels all of them accept.
export const MISTRAL_LEVELS = Object.freeze({
  medium: Object.freeze(['none', 'high']),
  glm: Object.freeze(['low', 'high', 'max']),
  mistral: Object.freeze(['low', 'medium', 'high']),
  mistral5: Object.freeze(['low', 'high', 'max']),
  other: Object.freeze(['low', 'high']),
})
// Can be picked beside the seats' own until the account's list is read (PAO-81A).
export const MORE_MODELS = Object.freeze({
  claude: otherClaude,
  mistral: Object.freeze(['mistral-5-0-flash', 'mistral-5-0-nano']),
})
// PAO-81A rule 3: the levels the installed CLIs listed, as { 'pool|model': [level] }.
// They travel with the capabilities; code that builds a command line has none at hand
// and uses the last list this process learned.
const LISTED = '@levels'
let learned = {}
export const listedLevels = (capabilities) => capabilities?.[LISTED] || {}
export function withLevels(capabilities = {}, levels = {}) {
  const { [LISTED]: _, ...rest } = capabilities
  return Object.keys(levels).length ? { ...rest, [LISTED]: levels } : rest
}
export const learnLevels = (levels) => {
  learned = levels || {}
}
export function listed(pool, model, capabilities) {
  const all = capabilities?.[LISTED] || learned
  const key = pool + '|' + model
  return Object.hasOwn(all, key) ? all[key] : null
}
export function mistralLevels(model) {
  const id = String(model || '').toLowerCase()
  if (/^(zai-)?glm-/.test(id)) return MISTRAL_LEVELS.glm
  if (/^mistral-(?:[a-z]+-)?5(?:-|$)/.test(id)) return MISTRAL_LEVELS.mistral5
  if (/^mistral-medium(?:-|$)/.test(id)) return MISTRAL_LEVELS.medium
  if (/^mistral-/.test(id)) return MISTRAL_LEVELS.mistral
  return MISTRAL_LEVELS.other
}
export function levelsFor(pool, model, capabilities = {}) {
  const live = ['claude', 'mistral'].includes(pool) ? listed(pool, model, capabilities) : null
  if (live && pool === 'claude')
    return {
      options: [...live, ...(live.includes('xhigh') && hasUltracode(capabilities) ? [ULTRACODE] : [])],
      default: live.includes('medium') ? 'medium' : '',
    }
  if (live) return { options: [...live], default: '' }
  if (pool === 'claude' && [...Object.values(nativeClaude), ...otherClaude].includes(model))
    return {
      options: ['low', 'medium', 'high', 'xhigh', 'max', ...(hasUltracode(capabilities) ? [ULTRACODE] : [])],
      default: 'medium',
    }
  if (pool === 'codex' && Object.hasOwn(capabilities, model)) {
    const info = capabilities[model]
    return { options: EFFORTS.filter((e) => info.options.includes(e)), default: info.default }
  }
  if (['google', 'cursor', 'grok'].includes(pool))
    return { options: [], default: hostedVariant(model).effort }
  // The Vibe CLI takes the level per run; '' leaves the CLI's own setting.
  if (pool === 'mistral') return { options: [...mistralLevels(model)], default: '' }
  return { options: [], default: '' }
}
// PAO-70A rule 2: a chosen Ultracode stays with the seat when the installed CLI
// lacks it. The call then runs at Medium and says so.
export const keepsUltracode = (pool, model, effort, capabilities) =>
  effort === ULTRACODE && pool === 'claude' && levelsFor(pool, model, capabilities).options.includes('xhigh')
export const periods = labels({ h5: '5 saat', week: 'Hafta', month: 'Ay' })
export const hours = { h5: 5, week: 168, month: 720 }
export const titles = labels({
  chat: 'Sohbet',
  plan: 'İş bölümü',
  branch: 'Çalışma',
  review: 'Eleştiri',
  reply: 'Yanıt',
  vote: 'Oylama',
  final: 'Teslim',
  quality: 'Kalite kontrolü',
  repair: 'Test düzeltmesi',
  fix: 'Denetim düzeltmesi',
  lead: 'Lider kararı',
  opinion: 'Görüş',
  joint: 'Ortak plan',
  options: 'Seçenekler',
  ballot: 'Oy',
})
export const rules = {
  parts: 5,
  parallel: 3,
  reviewers: 2,
  rounds: 1,
  maxCalls: 24,
  autoHandoff: true,
  strict: false,
  includeContext: true,
  reviewPlan: false,
  reviewAll: false,
  benchmarks: true,
  pacing: true,
  learning: true,
  quality: true,
  pair: false,
  discuss: false,
  discussRounds: 2,
  // How a discussion ends (PAO-75A): one shared 'plan', or a 'vote' on several options.
  discussEnd: 'plan',
  apiRouting: 'fallback',
  apiLimit: 0,
  // Run the project's own test command after a delivery without asking (PAO-22A).
  autoTest: false,
  // Owner-set token target per job (docs/karar-PAO-23A.md rule 1). Measurement
  // and display only: never an input to routing, approval or any call cap.
  tokenTarget: null,
  // Stop and ask the owner before the next call once the target is passed (PAO-58A).
  tokenStop: false,
  // Prompt diet rollback (docs/karar-PAO-24B.md rule 8): true sends every
  // complete file text to every stage as before.
  fullEvidence: false,
  // Stop a GLM or Mistral team step that spends far too much (PAO-45A).
  callCeiling: true,
  // GLM writes a small single-file job in a smart project (PAO-49A).
  smallWriter: true,
  // Effort per stage (docs/karar-PAO-25A.md rule 2): 'off' | 'balanced' | 'lean'.
  stageEffort: 'balanced',
  // The manager reads the request first and decides who writes it (PAO-36A).
  leader: false,
}
export function normalizeRules(raw = {}) {
  const o = { ...rules }
  for (const [k, min, max] of [
    ['parts', 1, 5],
    ['parallel', 1, 5],
    ['reviewers', 1, 4],
    ['rounds', 1, 3],
    ['discussRounds', 2, 3],
    ['maxCalls', 2, 96],
  ]) {
    const value = Number(raw[k])
    if (Number.isFinite(value)) o[k] = Math.max(min, Math.min(max, Math.floor(value)))
  }
  for (const k of [
    'strict',
    'autoHandoff',
    'includeContext',
    'reviewPlan',
    'reviewAll',
    'benchmarks',
    'pacing',
    'learning',
    'quality',
    'pair',
    'discuss',
    'autoTest',
    'fullEvidence',
    'leader',
    'callCeiling',
    'smallWriter',
    'tokenStop',
  ])
    if (typeof raw[k] === 'boolean') o[k] = raw[k]
  if (['off', 'fallback', 'balanced'].includes(raw.apiRouting)) o.apiRouting = raw.apiRouting
  const usd = Number(raw.apiLimit)
  if (Number.isFinite(usd) && usd > 0)
    o.apiLimit = Math.min(100000, Math.max(1, Math.floor(usd * 1e6 + 1e-8)) / 1e6)
  o.tokenTarget = cleanTarget(raw.tokenTarget)
  if (['off', 'balanced', 'lean'].includes(raw.stageEffort)) o.stageEffort = raw.stageEffort
  if (['plan', 'vote'].includes(raw.discussEnd)) o.discussEnd = raw.discussEnd
  // Rule 1: one way of working at a time.
  if (o.pair) o.discuss = false
  return o
}
// Empty, or a whole number of tokens from 1,000 to 5,000,000. Anything else is
// empty: the app never rounds, clamps or invents a target for the owner.
export const TOKEN_TARGET = Object.freeze({ min: 1000, max: 5000000 })
export function cleanTarget(value) {
  const n = typeof value === 'string' && /^\d{1,7}$/.test(value.trim()) ? Number(value.trim()) : value
  return Number.isSafeInteger(n) && n >= TOKEN_TARGET.min && n <= TOKEN_TARGET.max ? n : null
}
export function reviewTargets(o, round, total = o.parts) {
  if (!total) return []
  const count = o.reviewAll ? Math.max(total, o.reviewers) : o.reviewers
  const start = (round - 1) * count
  return Array.from({ length: count }, (_, i) => (start + i) % total)
}
// `voices` is the number of different models and counts for a discussion only.
export function estimateCalls(o, direct = false, voices = 0) {
  if (direct) return 1
  // A vote adds one ballot per voice; the manager writes the options instead of the plan.
  if (o.discuss) return voices * (o.discussRounds + (o.discussEnd === 'vote' ? 1 : 0)) + 1
  if (o.pair) return 2
  const targets = reviewTargets(o, 1)
  return 2 + o.parts + o.rounds * (targets.length + new Set(targets).size) + o.reviewers + Number(!!o.quality)
}
export const caps = { input: 55000, output: 4608, maxText: 120000, photos: 4, photoBytes: 4 * 1024 * 1024 }
export function supportedImage(a) {
  return !!providers[a.pool]?.vision
}
export const shortModel = (a) =>
  a.model || (['mistral', 'grok'].includes(a.pool) ? tx('CLI varsayılanı') : tx('Model seçilmedi'))
export function modelPool(a) {
  const name = (a.model || a.name).toLowerCase()
  if (a.pool === 'cursor') {
    if (/^(?:auto|composer)(?:-|$)/.test(name)) return 'auto'
    if (/^(?:gpt|claude|gemini)(?:-|$)/.test(name)) return 'api'
    // Unknown or blended products only use Cursor's reported common total.
    return 'all'
  }
  if (a.pool === 'google')
    return name.includes('argon')
      ? 'argon'
      : name.includes('neon')
        ? 'neon'
        : name.includes('gemini')
          ? 'gemini'
          : 'external'
  if (a.pool === 'claude') return ['fable', 'opus', 'sonnet', 'haiku'].find((s) => name.includes(s)) || 'all'
  return 'all'
}
export function quotaPool(a) {
  if (a.pool !== 'google') return a.pool
  const group = modelPool(a)
  return group === 'external' || group === 'argon' ? a.pool + '.' + group : a.pool
}
export function applicable(snapshot, a) {
  const scope = modelPool(a)
  const windows = snapshot?.providers?.[a.pool]?.windows || []
  return windows.filter(
    (w) =>
      w.scope === 'all' ||
      w.scope === scope ||
      (scope === 'neon' &&
        w.scope === 'gemini' &&
        !windows.some((r) => r.scope === 'neon' && r.period === w.period && r.observed >= w.observed)),
  )
}
// The Mistral seat is named after its model, so another version changes the name too.
export function seatName(id, model) {
  const a = typeof id === 'string' ? cast.find((x) => x.id === id) : id
  return (a.id === 'mistral' && model && model !== a.model && modelLabel(model)) || a.name
}
export function withRoster(overrides = {}, models = [], capabilities = {}, more = []) {
  return [...cast, ...more].map((a) => {
    const mod = overrides[a.id] || {}
    const variant = a.listed
      ? a.model
      : typeof mod.model === 'string'
        ? mod.model.trim()
        : a.pool === 'codex'
          ? models.find((m) => m === a.model) || models.find((m) => m.endsWith('-' + a.id)) || a.model
          : a.model
    const look = Number(mod.look)
    const levels = levelsFor(a.pool, variant, capabilities)
    return {
      ...a,
      name: mod.name || seatName(a, variant),
      alias: mod.name || '',
      effort:
        levels.options.includes(mod.effort) || keepsUltracode(a.pool, variant, mod.effort, capabilities)
          ? mod.effort
          : levels.default,
      role: tx(a.role),
      enabled: typeof mod.enabled === 'boolean' ? mod.enabled : a.enabled,
      model: variant,
      look: Number.isInteger(look) && look >= 0 && look < 12 ? look : a.look,
      // Only a raised access level is stored on the seat; missing means 'answer'.
      ...(['read', 'full'].includes(mod.reach) ? { reach: mod.reach } : {}),
    }
  })
}
export function teamSort(team, boss, prefer = []) {
  return [
    ...new Set([
      boss,
      ...prefer,
      ...team.filter((a) => a.enabled).map((a) => a.id),
      ...team.map((a) => a.id),
    ]),
  ]
    .map((id) => team.find((a) => a.id === id))
    .filter(Boolean)
}
