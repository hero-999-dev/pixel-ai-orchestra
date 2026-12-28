// Public model output is ephemeral. Only allowlisted response channels can
// contribute. Never forward a raw packet, stderr, tool args or private reasoning.
import { redact } from './workspace.mjs'

const MAX = 32_000
const KEPT = 8_000
const PRIVATE =
  /<\/?(?:think(?:ing)?|reasoning|analysis|tool_call|scratchpad)\b|-----BEGIN |(?:api[_-]?key|password|secret|access[_-]?token|authorization|parola|şifre)["']?\s*[:=]/iu
const clean = (value) => {
  if (typeof value !== 'string') return ''
  const s = value.slice(0, MAX).replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '')
  if (PRIVATE.test(s)) return ''
  return redact(s)
    .replace(/\b(?:sk-|gh[pousr]_|Bearer\s+)[^\s]*/gi, '[…]')
    .replace(/[\uD800-\uDBFF]$/, '')
}
const stringAt = (text, from) => {
  let i = from + 1
  for (; i < text.length; i++) {
    if (text[i] === '"') {
      return { value: JSON.parse(text.slice(from, i + 1)), end: i + 1, done: true }
    }
    if (text[i] === '\\') {
      i++
      if (i === text.length) {
        i--
        break
      }
      if (text[i] === 'u' && i + 4 >= text.length) {
        i--
        break
      }
    }
  }
  return { value: JSON.parse(text.slice(from, i) + '"'), end: i, done: false }
}
// Read only root-level string fields in the Office protocol, including an
// incomplete answer. Braces and escaped quotes inside code cannot create keys.
function publicFields(raw) {
  const view = { summary: '', answer: '' }
  const text = raw.trimStart().replace(/^\x60{3}(?:json)?\s+/i, '')
  if (text[0] !== '{') return view
  let i = 1
  const space = () => {
    while (i < text.length && /\s/.test(text[i])) i++
  }
  try {
    while (i < text.length) {
      space()
      if (text[i] !== '"') break
      const key = stringAt(text, i)
      if (!key.done) break
      i = key.end
      space()
      if (text[i++] !== ':') break
      space()
      if (text[i] === '"') {
        const v = stringAt(text, i)
        if (key.value === 'summary' || key.value === 'answer') {
          view[key.value] = v.value
          if (v.done) view[key.value + 'Done'] = true
        }
        if (!v.done) break
        i = v.end
      } else if (text[i] === '[' || text[i] === '{') {
        if (key.value === 'files' && text[i] === '[' && /^\[\s*\{/.test(text.slice(i))) view.writing = true
        const stack = []
        while (i < text.length) {
          const c = text[i]
          if (c === '"') {
            const nested = stringAt(text, i)
            if (!nested.done) return view
            i = nested.end
            continue
          }
          if (c === '{' || c === '[') stack.push(c)
          if (c === '}' || c === ']') {
            if (stack.pop() !== (c === '}' ? '{' : '[')) return view
          }
          i++
          if (!stack.length) break
        }
        if (stack.length) break
        view.writing = false
      } else {
        const token = /^(?:true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(text.slice(i))
        if (!token) break
        i += token[0].length
      }
      space()
      if (text[i++] !== ',') break
    }
  } catch {
    /* Wait for another complete public token. */
  }
  return view
}
const privateChannel = (v) =>
  !!(
    v?.hidden ||
    v?.internal ||
    v?.thought ||
    v?.thinking ||
    v?.is_thought ||
    v?.reasoning ||
    v?.tool_call ||
    v?.is_reasoning ||
    (v?.channel && !['final', 'commentary', 'assistant'].includes(v.channel))
  )
function textBlocks(event) {
  const msg = event?.message
  if (privateChannel(msg) || (msg?.role && msg.role !== 'assistant')) return ''
  return Array.isArray(msg?.content)
    ? msg.content
        .filter((v) => !privateChannel(v) && v?.type === 'text' && typeof v.text === 'string')
        .map((v) => v.text)
        .join('\n')
    : ''
}
const safeLabel = (s) => clean(s).trim().slice(0, 600)
export function publicStream(pool, stage) {
  let trailing = '',
    text = '',
    alt = '',
    dirty = false,
    hidden = false,
    activity = '',
    at = 0,
    updates = 0
  let snapshot = null,
    fresh = false
  // docs/karar-PAO-73A.md: the newest part, for a chat that is stopped. The live view
  // stops growing at MAX. A private sign anywhere before it bars the whole text.
  let tail = '',
    barred = false,
    // The text ends where a message or block ended, so its last word is finished.
    whole = false
  // Cursor sends the pieces of a message and then the message itself.
  let said = '',
    from = 0
  const record = () => {
    dirty = true
    at = Date.now()
    updates++
  }
  const receive = (fragment, replace = false) => {
    if (typeof fragment !== 'string' || !fragment || hidden) return
    if (fresh) {
      fresh = false
      text = ''
      tail = ''
      barred = false
    }
    barred = PRIVATE.test(replace ? fragment : tail.slice(-200) + fragment) || (barred && !replace)
    tail = replace ? fragment : tail + fragment
    if (tail.length > 2 * MAX) tail = tail.slice(-MAX)
    whole = replace
    if (!replace && text.length >= MAX) return
    if (
      /<\/?(?:think(?:ing)?|analysis|reasoning|tool_call|scratchpad)\b/iu.test(text.slice(-24) + fragment)
    ) {
      hidden = true
      text = ''
      alt = ''
      record()
      return
    }
    text = replace ? fragment.slice(0, MAX) : text + fragment.slice(0, MAX - text.length)
    record()
  }
  function cursor(row) {
    if (!row) return
    const again = [from, 0].find((i) => {
      const length = said.length - i
      return length > 3 && row.length >= length && row.startsWith(said.slice(i))
    })
    if (again === undefined && whole) from = said.length
    const more = again === undefined ? row : row.slice(said.length - again)
    said += more
    if (more) receive(more)
    else whole = true
  }
  function line(input) {
    let v
    try {
      v = JSON.parse(input)
    } catch {
      return
    }
    // The message before a tool call is over.
    if (pool === 'cursor' && v?.type === 'tool_call') whole = true
    if (
      !v ||
      typeof v !== 'object' ||
      v.is_error ||
      v.error ||
      v.parent_tool_use_id ||
      (v.role && v.role !== 'assistant') ||
      privateChannel(v)
    )
      return
    // PAO-70A rule 7: a workflow gives the run a second turn. The text of the
    // turn before it was only an interim message and must not stay in the answer.
    if (pool === 'claude' && (v.type === 'result' || (v.type === 'system' && v.subtype === 'init'))) fresh = true
    else if (pool === 'claude' || pool === 'grok') {
      if (v.type === 'stream_event') {
        const e = v.event
        if (privateChannel(e)) return
        if (e?.type === 'content_block_delta' && e.delta?.type === 'text_delta' && !privateChannel(e.delta))
          receive(e.delta.text)
        if (
          e?.type === 'content_block_start' &&
          e.content_block?.type === 'text' &&
          !privateChannel(e.content_block)
        )
          receive(e.content_block.text)
        if (e?.type === 'content_block_stop') whole = true
      } else if (v.type === 'assistant' && (!text || fresh)) receive(textBlocks(v), true)
    } else if (pool === 'codex') {
      if (privateChannel(v.item)) return
      if (v.type === 'item.completed' && v.item?.type === 'agent_message') {
        if (v.item.phase === 'commentary') {
          alt = safeLabel(v.item.text)
          record()
        } else if (!v.item.phase || ['final_answer', 'final'].includes(v.item.phase))
          receive(v.item.text, true)
      }
      if (v.type === 'item.started' && ['command_execution', 'file_change'].includes(v.item?.type)) {
        activity = v.item.type
        record()
      } else if (v.type === 'item.completed' && v.item?.type === activity) {
        activity = ''
        record()
      }
    } else if (pool === 'google' && v.event === 'step_update') {
      const step = v.step_update
      const visibleType = (x) =>
        !x || ['MESSAGE', 'ASSISTANT_MESSAGE', 'MODEL_RESPONSE', 'PLANNER_RESPONSE'].includes(x)
      if (
        step &&
        !privateChannel(step) &&
        (!step.role || ['assistant', 'model'].includes(step.role)) &&
        visibleType(step.kind) &&
        visibleType(step.type)
      )
        receive(step.text_delta)
    } else if (pool === 'cursor' && v.type === 'assistant') cursor(textBlocks(v))
  }
  return {
    feed(chunk) {
      if (typeof chunk !== 'string' || hidden || !['codex', 'claude', 'cursor', 'google'].includes(pool))
        return
      const pieces = (trailing + chunk).split(/\r?\n/)
      trailing = pieces.pop()
      if (trailing.length > 1_000_000) trailing = ''
      for (const row of pieces) if (row) line(row)
    },
    // An unfinished last word is left out here too, and the filter sees the whole window
    // before it is shortened. '' = nothing may be kept.
    kept() {
      if (hidden || barred || stage !== 'chat') return ''
      const end = tail.slice(-MAX)
      return clean(whole ? end : end.replace(/\S+$/u, ''))
        .trim()
        .slice(-KEPT)
        .replace(/^[\uDC00-\uDFFF]/, '')
    },
    view() {
      if (!dirty) return snapshot
      dirty = false
      const content = stage === 'chat' ? { answer: text } : publicFields(text)
      // Delay the unfinished trailing word. A partial key, surrogate or tag
      // need never be shown. Committed messages use the regular final parser.
      const display = (s, done) =>
        clean(done ? s : s.replace(/\S+$/u, ''))
          .trimEnd()
          .slice(0, 8000)
      const answer = display(content.answer, content.answerDone)
      const summary = content.summary ? display(content.summary, content.summaryDone).slice(0, 600) : alt
      const state = activity || (content.writing ? 'files' : '')
      snapshot = answer || summary || state ? { answer, summary, activity: state, at, updates } : null
      return snapshot
    },
  }
}
