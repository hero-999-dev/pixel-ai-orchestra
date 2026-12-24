// Narrow, deterministic checks. Never call another model, change an answer,
// mark a task failed or infer content quality from a formatting mismatch.
import { instructionText } from './coordination.mjs'
const units = new Map([
  ['cumle', 'sentences'],
  ['sentence', 'sentences'],
  ['satir', 'lines'],
  ['line', 'lines'],
  ['kelime', 'words'],
  ['sozcuk', 'words'],
  ['word', 'words'],
  ['madde', 'items'],
  ['bullet', 'items'],
  ['item', 'items'],
  ['point', 'items'],
])
const names = {
  bir: 1,
  tek: 1,
  one: 1,
  single: 1,
  iki: 2,
  two: 2,
  uc: 3,
  three: 3,
  dort: 4,
  four: 4,
  bes: 5,
  five: 5,
  alti: 6,
  six: 6,
  yedi: 7,
  seven: 7,
  sekiz: 8,
  eight: 8,
  dokuz: 9,
  nine: 9,
  on: 10,
  ten: 10,
}
const rule =
  /\b(?:(en fazla|en cok|at most|up to|no more than|maximum(?: of)?|en az|at least|minimum(?: of)?|tam olarak|tam|exactly|only|sadece|yalnizca|yalniz)\s+)?(?:a )?(?:tek bir|bir tek|[1-9]\d{0,3}|bir|tek|one|single|iki|two|uc|three|dort|four|bes|five|alti|six|yedi|seven|sekiz|eight|dokuz|nine|on|ten)\s+(?:kisa |short |brief |farkli |distinct )?(cumle|satir|kelime|sozcuk|madde|sentence|line|word|bullet|item|point)(yle|yla|le|la|de|da|lik|luk|lar|ler|i|u|s| halinde)?\b/g
const avoid =
  /\b(?:ornegin|mesela|alinti|ornek metin|for example|example prompt|quote|quoted|ifadesi ne|means?|meaning|izin ver|olmasin|yazma|cevaplama|anlatma|istemiyorum|degil|gerek yok|without|avoid|do not|don't|instead of|each|per|her biri|her biri icin|her bir|her satir|her konu|veya|or|yaklasik|about \d|roughly|around|between)\b|\d\s*[-–/]\s*\d/
const direct =
  /(?:^|[\s,])(?:in|using|use|give|provide|list|write|send|produce|output|include|just|return|exactly|only|make|limit to|of|to)\s*$/
const action =
  /^(?: halinde)?\s*(?:\s|,\s*)?(?:yaz|acikla|anlat|ozetle|yanitla|cevapla|olsun|ure[t]|hazirla|ver|listele|sirala|kullan)\w*\b/
export function formatRules(request) {
  if (typeof request !== 'string' || !request.trim()) return []
  const input = instructionText(request)
  const found = new Map(),
    skip = new Set()
  for (const raw of input.split(/(?:[.!?](?=\s|$)|\n)+/)) {
    const clause = raw.trim()
    if (!clause || avoid.test(clause)) continue
    for (const hit of clause.matchAll(rule)) {
      const [full, modifier, key, suffix] = hit
      const before = clause.slice(0, hit.index)
      const after = clause.slice(hit.index + full.length)
      if (
        /(?:\d[,.]|[-+]|[.,]\s*e|ilk |last |first |read |these |bu |son |delete |remove |count |than |less |more |over |under )$/.test(
          before,
        ) &&
        !modifier
      )
        continue
      if (/^\s+(?:ne|neden|nedir|neydi|is |are |will |was |how |of input|per |each )/.test(after)) continue
      const tr = ['cumle', 'satir', 'kelime', 'sozcuk', 'madde'].includes(key)
      const merged = key === 'satir' && /\byonetici\s+$/.test(before) && /^\s+birles/.test(after)
      if (tr && (suffix === 'i' || suffix === 'u') && !merged) continue
      if (
        !tr &&
        !modifier &&
        before &&
        !/\b(?:summarize|summarise|explain|reply|describe|translate|respond|answer|suggest|share|outline|using|use|give|provide|list|write|send|produce|output|include|just|return|make|limit|brief|condense|reduce|keep)\b/.test(
          before,
        ) &&
        !/^(?:in |using )$/.test(before)
      )
        continue
      if (
        !modifier &&
        !(tr
          ? merged || action.test(after) || (!after && (suffix || !before))
          : direct.test(before) || (!before && !after))
      )
        continue
      if (!modifier && key === 'word' && !before.trim().endsWith('in') && after.trim()) continue
      const digits = full
        .slice(modifier?.length || 0)
        .trim()
        .replace(/^a /, '')
        .split(' ')[0]
      const limit = Number(digits) || names[digits]
      if (!limit || limit > 2000) continue
      const unit = units.get(key)
      const op = /^(?:en fazla|en cok|at most|up to|no more than|maximum)/.test(modifier)
        ? 'max'
        : /^(?:en az|at least|minimum)/.test(modifier)
          ? 'min'
          : 'eq'
      const old = found.get(unit)
      if (old && (old.op !== op || old.limit !== limit)) skip.add(unit)
      found.set(unit, { unit, op, limit })
    }
  }
  return [...found.values()].filter((r) => !skip.has(r.unit)).slice(0, 3)
}
export function formatHint(request) {
  const rules = formatRules(request)
  if (!rules.length) return ''
  return (
    'Check the requested response length before you send. Use ' +
    rules
      .map((r) => {
        const noun = r.unit === 'items' ? 'list items' : r.unit
        return (
          { eq: 'exactly ', min: 'at least ', max: 'at most ' }[r.op] +
          r.limit +
          ' ' +
          (r.limit === 1 ? noun.slice(0, -1) : noun)
        )
      })
      .join(' and ') +
    '. Do not add a preface, heading, or closing line. The explicit user request has priority.'
  )
}
const segmenter = new Intl.Segmenter('tr', { granularity: 'sentence' })
const wordSegmenter = new Intl.Segmenter('tr', { granularity: 'word' })
function countMatches(iter, check) {
  let n = 0
  for (const item of iter) if (check(item)) n++
  return n
}
function quantity(unit, answer) {
  const lines = answer
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean)
  if (unit === 'lines') return lines.length
  if (unit === 'items') {
    const n = lines.filter((x) => /^(?:[-+*•‣]|\d{1,3}[.)])\s+\S/.test(x)).length
    // A prose list is ambiguous. Do not label it incorrect.
    return n || null
  }
  const plain = answer
    .replace(/\[([^\]\n]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, 'link')
    .replace(/[~*_]/g, '')
    .trim()
  if (unit === 'words') return countMatches(wordSegmenter.segment(plain), (item) => item.isWordLike)
  const cleaned = plain
    .replace(/\b(?:dr|prof|av|doç|sn|mr|mrs|ms|st|ör|e\.g|i\.e)\.(?=\s+\p{L})/giu, 'abbr')
    .replace(/(?:^|\n)\s*\d+[.)]\s+/g, '\n')
  return countMatches(segmenter.segment(cleaned), (item) => /[\p{L}\p{N}]/u.test(item.segment)) || null
}
export function formatWarnings(request, answer) {
  if (
    typeof answer !== 'string' ||
    !answer.trim() ||
    answer.length > 80000 ||
    /(?:~~~|\x60\x60\x60|<html\b|<svg\b)/i.test(answer)
  )
    return []
  const warnings = []
  for (const r of formatRules(request)) {
    const actual = quantity(r.unit, answer.trim())
    if (actual == null) continue
    if (r.op === 'max' ? actual > r.limit : r.op === 'min' ? actual < r.limit : actual !== r.limit)
      warnings.push({ ...r, actual })
  }
  return warnings
}
export function visibleEvents(j) {
  // Preserve original history for the terminal. The bottom status panel
  // already names the active problem. Collapse only the matching tail.
  const events = j.events || []
  const active = ['waiting', 'paused', 'planReview', 'blocked', 'limit'].includes(j.status)
  if (!active || !j.problem || j.wake) return events
  let n = events.length
  while (n && ['note', 'warning'].includes(events[n - 1].type) && events[n - 1].text === j.problem) n--
  return n === events.length ? events : events.slice(0, n)
}
