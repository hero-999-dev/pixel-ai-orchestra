import { redact } from './workspace.mjs'
// docs/karar-PAO-82A.md: the error text of a failed Vibe call, for the job record and the
// owner's screen only. It never enters a prompt, a classification or the public live text.
export const FAILURE_CHARS = 600
const marks = { value: '[gizlendi]', path: '[yol]' }
const ansi = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\|$)|[@-Z\\-_])/g
const hidden = /[\x00-\x08\x0b-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g
// Vibe prints this on every run, a good one included.
const harmless = /^\s*Reading API keys from the system keyring\b/i
const clean = (raw) =>
  redact(String(raw || '').replace(/\r\n?/g, '\n').replace(ansi, '').replace(hidden, ''))
    // Only the host of an address is kept: paths and queries may carry ids.
    .replace(/\b(https?|wss?):\/\/(?:[^\s\/@"'<>]*@)?([a-z0-9.-]+(?::\d+)?)[^\s"'<>]*/gi, '$1://$2')
    .replace(/\b((?:proxy-)?authorization|(?:set-)?cookie)\b(["']?\s*[:=]\s*)[^\n]+/gi, '$1$2' + marks.value)
    .replace(
      /([\w-]*(?:password|passwd|secret|token|api[_-]?key|session[_-]?id|account[_-]?id|user(?:name)?))(["']?\s*[:=]\s*)("[^"\n]*"|'[^'\n]*'|[^\s,;}]+)/gi,
      '$1$2' + marks.value,
    )
    .replace(/[^\s@"'<>()]+@[^\s@"'<>()]+\.[a-z]{2,}/gi, marks.value)
    // A folder name may hold spaces, so a path ends at a quote, a colon or the line end.
    .replace(/(?:\bfile:\/+)?(?:\b[a-z]:[\\/]|\\\\)[^\n"'<>|*?:]*(?::[\\/][^\n"'<>|*?:]*)?/gi, marks.path)
    .replace(/(?<![\w.:/])(?:~|\/(?:home|users|root|tmp|var|private|mnt|opt|etc|usr|media|volumes))\/[^\n"'<>|*?:]*/gi, marks.path)
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, marks.value)
    .replace(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi, marks.value)
    .replace(/(?=[\w-]*\d)[\w-]{20,}/g, marks.value)
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line && !harmless.test(line))
    .join('\n')
// The program's own reason comes first, then the end of what it printed: a trace ends
// with its cause. Everything is masked before it is shortened, so no secret is cut in two.
export function failureText(reason, printed) {
  const head = clean(reason).slice(0, FAILURE_CHARS / 2).trim()
  const tail = clean(printed)
  if (!tail || (head && tail === head)) return head
  const room = FAILURE_CHARS - (head ? head.length + 1 : 0)
  return [head, tail.length > room ? '…' + tail.slice(1 - room) : tail].filter(Boolean).join('\n')
}
