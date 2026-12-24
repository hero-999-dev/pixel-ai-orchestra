import { marked } from 'marked'

// Lex only. The view renders a restricted set of React elements, never model HTML.
export function messageTokens(source) {
  const text = String(source ?? '')
  const literal = () => [{ type: 'text', text }]
  if (text.length > 80000 || text.split('\n', 2401).length > 2400) return literal()
  try {
    return marked.lexer(text, { gfm: true, breaks: true })
  } catch {
    return literal()
  }
}

const fullDocument = (text) =>
  /^(?:<!doctype\s+html\s*>\s*)?<html(?:\s|>)/i.test(text) && /<\/html\s*>$/i.test(text)
export function messageHeadline(raw, documentName = '') {
  const top = String(raw || '')
    .trimStart()
    .slice(0, 512)
    .split(/\r?\n/, 1)[0]
    .trim()
  if (documentName && /^(?:<|~{3,}|`{3,})/.test(top)) return documentName
  const clean = top
    .replace(/^(?:#{1,6}|>|[-+*])\s+/, '')
    .replace(/!?(?:\[([^\]]*)\])\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|`)(.+?)\1/g, '$2')
  return clean || documentName || top
}
export function chatDocuments(text) {
  if (typeof text !== 'string' || text.length > 80000 || text.includes('\0')) return []
  const found = new Set()
  const clean = text.trim()
  if (fullDocument(clean)) found.add(clean)
  else if (/<html(?:\s|>)/i.test(clean))
    for (const token of messageTokens(clean)) {
      if (token.type !== 'code' || !/^html?(?:\s|$)/i.test(token.lang || '')) continue
      const code = token.text.trim()
      // A cut-off fence may contain an incomplete document even if HTML looks valid.
      const marker = token.raw.trimStart().match(/^(`{3,}|~{3,})/)?.[1]
      if (!marker || !token.raw.trimEnd().endsWith(marker) || !fullDocument(code)) continue
      found.add(code)
      if (found.size >= 4) break
    }
  return [...found].map((content, index) => ({
    path: 'office-document' + (index ? '-' + (index + 1) : '') + '.html',
    content,
  }))
}
