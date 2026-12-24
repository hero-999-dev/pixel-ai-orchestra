const MIN_RELEVANCE = 0.2
const MIN_FILE_SCORE = 0.5

// Türkçe/İngilizce harf varyantlarını tek biçime indirir.
function normalizeText(value) {
  const lower = String(value ?? '').toLowerCase()
  const stripped = lower.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  return stripped
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/\s+/g, ' ')
    .trim()
}

const common = new Set(
  've veya icin ile da de bir bu su o gibi bana daha nasil neden mi ne ve yeni lutfen yap yaz olan her gibi var sadece kullan dosya dosyada the a is was for to of on in an and or by at it my so if you help please can this that how all are from with into do make fix add use file updated update'.split(
    ' ',
  ),
)
function tokenizeNormalized(text) {
  return text.split(/[^\p{L}\d]+/u).filter((token) => token.length >= 2 && !common.has(token))
}

function uniqueTokens(text) {
  return [...new Set(tokenizeNormalized(normalizeText(text)))]
}

function parseTime(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return 0
}

export function recallNotes(notes, { project, query = '', files = [], maxChars = 1400 } = {}) {
  if (!Array.isArray(notes) || typeof project !== 'string' || project === '') return []
  if (!Number.isFinite(maxChars) || maxChars <= 0) return []

  const queryTokens = uniqueTokens(normalizeText(query).replace(/(\w)\.[a-z0-9]{1,6}\b/g, '$1'))
  const fileList = Array.isArray(files)
    ? files.map((file) => normalizeText(file).split(/[\\/]/).at(-1)).filter(Boolean)
    : []
  const fileTokenSet = new Set(
    fileList.flatMap((file) =>
      tokenizeNormalized(file.replace(/\.[^.]+$/, '')).filter((token) => token.length >= 3),
    ),
  )

  const candidates = []
  for (const note of notes) {
    if (!note || note.project !== project || note.enabled !== true) continue
    if (note.id === undefined || note.id === null) continue
    if (typeof note.text !== 'string' || note.text.trim() === '') continue
    const normalizedText = normalizeText(note.text)
    const tokens = new Set(tokenizeNormalized(normalizedText))
    const signature = normalizedText
    candidates.push({
      id: note.id,
      pinned: note.pinned === true,
      updated: parseTime(note.updated),
      length: note.text.length,
      normalizedText,
      tokens,
      signature,
    })
  }
  if (candidates.length === 0) return []

  const documentFrequency = new Map()
  for (const token of queryTokens) {
    let count = 0
    for (const candidate of candidates) {
      if (candidate.tokens.has(token)) count += 1
    }
    if (count > 0) documentFrequency.set(token, count)
  }

  const tokenWeights = new Map()
  let totalWeight = 0
  for (const [token, count] of documentFrequency) {
    const weight = 1 / (1 + count)
    tokenWeights.set(token, weight)
    totalWeight += weight
  }

  const times = candidates.map((candidate) => candidate.updated)
  const minTime = Math.min(...times)
  const maxTime = Math.max(...times)
  const timeRange = maxTime - minTime

  const scored = candidates.map((candidate) => {
    let relevance = 0
    if (totalWeight > 0) {
      let matchedWeight = 0
      for (const [token, weight] of tokenWeights) {
        if (candidate.tokens.has(token)) matchedWeight += weight
      }
      relevance = matchedWeight / totalWeight
    }

    let fileScore = 0
    if (fileList.length > 0) {
      const mentioned = candidate.normalizedText
        .split(/[^\p{L}\d_.-]+/u)
        .map((part) => part.replace(/\.+$/, ''))
      const fullHit = fileList.some((file) => mentioned.includes(file))
      if (fullHit) {
        fileScore = 1
      } else {
        let tokenHit = false
        for (const token of fileTokenSet) {
          if (candidate.tokens.has(token)) {
            tokenHit = true
            break
          }
        }
        fileScore = tokenHit ? 0.6 : 0
      }
    }

    const recency = timeRange > 0 ? (candidate.updated - minTime) / timeRange : 0.5
    const score = 2 * relevance + 0.5 * fileScore + 0.3 * recency + (candidate.pinned ? 0.5 : 0)
    return { ...candidate, relevance, fileScore, recency, score }
  })

  const qualified = scored.filter(
    (candidate) => candidate.relevance >= MIN_RELEVANCE || candidate.fileScore >= MIN_FILE_SCORE,
  )
  if (qualified.length === 0) return []

  // Aynı içeriği yalnızca bir kez döndürür.
  const bySignature = new Map()
  for (const candidate of qualified) {
    const existing = bySignature.get(candidate.signature)
    if (
      !existing ||
      Number(candidate.pinned) > Number(existing.pinned) ||
      (candidate.pinned === existing.pinned &&
        (candidate.score > existing.score ||
          (candidate.score === existing.score && candidate.updated > existing.updated)))
    ) {
      bySignature.set(candidate.signature, candidate)
    }
  }

  const ranked = [...bySignature.values()].sort(
    (a, b) =>
      (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) ||
      b.score - a.score ||
      b.updated - a.updated ||
      a.length - b.length,
  )

  // Toplam karakter bütçesini aşmadan en fazla dört not seçer.
  const selected = []
  let remaining = Math.floor(maxChars)
  for (const candidate of ranked) {
    if (selected.length >= 4) break
    if (candidate.length <= remaining && !selected.includes(candidate.id)) {
      selected.push(candidate.id)
      remaining -= candidate.length
    }
  }
  return selected
}
