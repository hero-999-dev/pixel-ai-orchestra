// model-labels.mjs — Gemini model etiket modülü (ESM).
// Etiket yalnızca girdide veya eşleşen tam kimlikte (id) gerçekten
// bulunan sürüm ve düşünme seviyesini gösterir; eksik değer uydurulmaz.
// Listede sürüm+seviye göstermek için: modelLabel({ model: m.id }).

export const geminiModels = Object.freeze([
  Object.freeze({ id: 'gemini-4-neon-high', name: 'Gemini 4 Neon', model: 'gemini-4-neon' }),
  Object.freeze({ id: 'gemini-4-carbon-high', name: 'Gemini 4 Carbon', model: 'gemini-4-carbon' }),
  Object.freeze({ id: 'gemini-helium-high', name: 'Gemini Helium', model: 'gemini-helium' }),
  Object.freeze({ id: 'gemini-4-hydrogen-high', name: 'Gemini 4 Hydrogen', model: 'gemini-4-hydrogen' }),
])

// The live Office trial supplied the base parser and four verified Antigravity IDs.
// Hosted variants encode their level in the ID. Native CLIs receive a separate option.
export const EFFORTS = Object.freeze([
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
  'ultra',
  'persistent',
  'ultracode',
])
const VENDOR_WORDS = ['claude', 'anthropic', 'openai', 'google']

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()
const norm = (s) => (typeof s === 'string' ? s.trim().toLowerCase() : '')
const effortKey = (s) => (/^(?:x|extra)[ _-]?high$/.test(norm(s)) ? 'xhigh' : norm(s))
export const effortLabel = (value) =>
  EFFORTS.includes(effortKey(value)) ? (effortKey(value) === 'xhigh' ? 'XHigh' : cap(effortKey(value))) : ''
export function hostedVariant(model) {
  const slug = norm(model)
  const match = /^(.*)-(none|minimal|low|medium|high|xhigh|max|ultra|persistent)(-fast)?$/.exec(slug)
  return match
    ? { base: match[1], effort: match[2], suffix: match[3] || '' }
    : { base: slug, effort: '', suffix: '' }
}
export function siblingEfforts(model, ids) {
  const { base, effort, suffix } = hostedVariant(model)
  if (!effort) return []
  return EFFORTS.map((level) => base + '-' + level + suffix).filter((id) => ids.includes(id))
}
const acronyms = { gpt: 'GPT', glm: 'GLM', ai: 'AI', api: 'API', vl: 'VL' }
const splitTokens = (s) =>
  norm(s)
    .split(/[^a-z0-9]+/)
    .filter(Boolean)

// Kimlik dizgesini güvenli ayrıştırır: bilinen efor son ekine göre;
// ardışık sayı belirteçleri sürüm olarak noktayla birleşir (5-5 -> 5.5).
function parseSlug(slug) {
  const hosted = hostedVariant(slug)
  const tokens = splitTokens(hosted.suffix ? hosted.base + '-' + hosted.effort : slug)
  let effort = null
  if (tokens.length > 1 && EFFORTS.includes(tokens[tokens.length - 1])) {
    effort = tokens.pop()
  }
  const wordCount = tokens.filter((t) => /^[a-z]+$/.test(t)).length
  if (wordCount > 1) {
    while (tokens.length > 0 && VENDOR_WORDS.includes(tokens[0])) {
      tokens.shift()
    }
  }
  const parts = []
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (/^\d+$/.test(t)) {
      let version = t
      while (i + 1 < tokens.length && /^\d+$/.test(tokens[i + 1])) {
        i += 1
        version += '.' + tokens[i]
      }
      parts.push(version)
    } else {
      parts.push(Object.hasOwn(acronyms, t) ? acronyms[t] : cap(t))
    }
  }
  const base = parts.join(' ').replace(/^Mistral Large (\d)/, 'Mistral $1')
  return { base, effort }
}

// {name, model, effort} girdisinden insan-okunur etiket üretir.
// Düz dizge kısayolu: modelLabel('x') === modelLabel({ model: 'x' }).
// Efor yalnızca tam id eşleşmesinde kimlikten türetilir; model veya
// name üzerinden eşleşme efor kazandırmaz. Açık effort parametresi
// geçerliyse kimlikten ayrıştırılan seviyeye göre önceliklidir.
// Kimlik yoksa veya çözülemiyorsa null döner; modelLabel(null) güvenlidir.
export function modelLabel(input) {
  const src = typeof input === 'string' ? { model: input } : input
  const { id, name, model, effort } = src !== null && typeof src === 'object' ? src : {}
  const explicit = effortKey(effort)
  const effortWord = EFFORTS.includes(explicit) ? explicit : null

  // Catalogue entries carry the precise variant in id, while model names
  // identify only the family. Never infer a level from the family by itself.
  const variant = geminiModels.find(
    (m) => m.id === norm(id) && (!norm(model) || [m.model, m.id].includes(norm(model))),
  )
  const key = variant?.id || norm(model) || norm(name)
  if (!key || EFFORTS.includes(effortKey(key)) || !/[a-z]/.test(key)) return null

  const byId = geminiModels.find((m) => m.id === key)
  const entry = byId ?? geminiModels.find((m) => m.model === key || norm(m.name) === key)

  let base = ''
  let parsedEffort = null
  if (byId) {
    base = byId.name
    const idTail = byId.id.split('-').pop()
    parsedEffort = EFFORTS.includes(idTail) ? idTail : null
  } else if (entry) {
    base = entry.name
  } else {
    const parsed = parseSlug(key)
    base = parsed.base
    parsedEffort = parsed.effort
  }

  if (!base) return null
  const eff = effortWord ?? parsedEffort
  const label = [base, effortLabel(eff), hostedVariant(key).suffix ? 'Fast' : '']
    .filter(Boolean)
    .join(' ')
    .trim()
  return label || null
}

// Friendly names never replace the exact outbound model in the roster or account ledger.
export function displayModel(a, { compact = false } = {}) {
  if (!a) return ''
  const model = a.model || ''
  if (!model) return a.name || ''
  let title = modelLabel({ model, effort: a.effort }) || model
  if (compact)
    title = title
      .replace(/^Gemini (?:(\d+) )?([A-Za-z]+)(.*)$/, (_, v, name, rest) => name + (v ? ' ' + v : '') + rest)
      .replace(/^GPT ([\d.]+) (Astra|Terra|Luna|Sol)(.*)$/, '$2 $1$3')
  if (a.alias && norm(a.alias) !== norm(title)) return a.alias + ' · ' + title
  return title
}

// Keep the route the caller actually selected, without carrying connection
// settings or a future replacement of the same seat into the activity log.
export function routeSnapshot(a) {
  if (!a) return null
  const { model, effort, pool, name, alias, seatEffort } = a
  return { model, effort, pool, name, alias, ...(seatEffort ? { seatEffort } : {}) }
}
export const hostLabel = (pool) =>
  ({
    claude: 'Claude',
    google: 'Google',
    codex: 'Codex',
    cursor: 'Cursor',
    mistral: 'Mistral',
    grok: 'Grok',
    glm: 'Z.ai',
  })[pool] || 'API'
export function deskLabels(a, team) {
  if (a.alias) return { name: a.alias, restName: a.alias }
  const { base } = hostedVariant(a.model)
  const others = team.filter(
    (b) => b.id !== a.id && b.enabled !== false && base && hostedVariant(b.model).base === base,
  )
  const host = hostLabel(a.pool)
  const short =
    { claude: 'C', google: 'G', codex: 'X', cursor: 'Cu', mistral: 'V' }[a.pool] || host.slice(0, 2)
  if (!others.length) {
    // docs/karar-PAO-73A.md: the first word is enough where nobody else has it.
    const word = (b) => String(b.alias || b.name || '').split(' ')[0]
    const same = team.filter((b) => b.id !== a.id && b.enabled !== false && norm(word(b)) === norm(word(a)))
    if (!same.length) return { name: a.name, restName: word(a) }
    // Somebody off the team never lengthens a member's label, so a one-word name steps aside.
    const outside = a.enabled === false || same.some((b) => b.bench === false)
    return { name: a.name, restName: outside && word(a) === a.name ? a.name + ' ' + short : a.name }
  }
  const name = displayModel(a, { compact: true }).split(' ')[0]
  return { name: name + ' · ' + host, restName: name + ' ' + short }
}
