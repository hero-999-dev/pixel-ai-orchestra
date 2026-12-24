import React, { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Copy, Link2 } from 'lucide-react'
import { messageTokens } from '../lib/messages.mjs'
import { tx, countLabel } from '../lib/i18n.mjs'
import { useOffice } from './common.jsx'
import './answer.css'

export function CopyText({ text, label, link = false }) {
  const { act } = useOffice()
  const [success, mark] = useState(false)
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  const title = success ? tx('Kopyalandı') : label
  const copy = async () => {
    if (!(await act('copyText', { text }))) return
    clearTimeout(timer.current)
    mark(true)
    timer.current = setTimeout(() => mark(false), 1800)
  }
  return (
    <button
      type="button"
      className={'copy-text ' + (success ? 'copied' : '')}
      aria-label={title}
      title={title}
      onClick={copy}
    >
      {success ? <Check size={14} /> : link ? <Link2 size={13} /> : <Copy size={13} />}
    </button>
  )
}

function CodeBlock({ text, lang }) {
  const lines = text.split('\n').length
  const long = lines > 14 || text.length > 900
  const [open, expand] = useState(!long)
  const language = (lang || '').trim().split(/\s+/)[0].slice(0, 30) || tx('Metin')
  return (
    <div className="code-frame">
      <div>
        {long ? (
          <button type="button" className="code-switch" aria-expanded={open} onClick={() => expand(!open)}>
            <ChevronDown size={13} />
            <b>{language}</b>
            {countLabel(lines, 'satır', 'line')}
          </button>
        ) : (
          <b>{language}</b>
        )}
        <CopyText label={tx('Kodu kopyala')} text={text} />
      </div>
      {open && (
        <pre className="scroll">
          <code>{text}</code>
        </pre>
      )}
    </div>
  )
}

function Reference({ token, children }) {
  const href = token.href || ''
  let domain
  try {
    const url = new URL(href)
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) domain = url.hostname
  } catch {}
  // External images are labels. URLs are shown for copying and never fetched.
  if (!domain) return <span>{children || token.text || tx('Bağlantı')}</span>
  return (
    <span className="answer-reference" title={href}>
      {children || token.text || domain}
      {token.text !== href && <small> ({domain})</small>}
      <CopyText label={tx('Bağlantıyı kopyala')} link text={href} />
    </span>
  )
}

function block(token, depth) {
  if (depth > 18) return token.raw || token.text || ''
  const parts = (list) => nodes(list, depth + 1)
  const children = () => (token.tokens?.length ? parts(token.tokens) : token.text)
  switch (token.type) {
    case 'space':
    case 'def':
      return null
    case 'br':
      return <br />
    case 'hr':
      return <hr />
    case 'text':
    case 'escape':
      return children()
    case 'checkbox':
      return <span className="mark-box">{token.checked ? '☑ ' : '☐ '}</span>
    case 'paragraph':
      return <p>{children()}</p>
    case 'heading':
      return (
        <div
          className={'answer-heading h' + token.depth}
          role="heading"
          aria-level={Math.min(6, token.depth + 2)}
        >
          {children()}
        </div>
      )
    case 'strong':
      return <strong>{children()}</strong>
    case 'em':
      return <em>{children()}</em>
    case 'del':
      return <del>{children()}</del>
    case 'codespan':
      return <code>{token.text}</code>
    case 'code':
      return <CodeBlock lang={token.lang} text={token.text} />
    case 'html':
      return token.block ? <CodeBlock lang="html" text={token.text.trimEnd()} /> : <code>{token.text}</code>
    case 'blockquote':
      return <blockquote>{children()}</blockquote>
    case 'list':
      return token.ordered ? (
        <ol start={Number(token.start) || 1}>{parts(token.items)}</ol>
      ) : (
        <ul>{parts(token.items)}</ul>
      )
    case 'list_item':
      return <li className={token.task ? 'item-task' : undefined}>{children()}</li>
    case 'image':
      return <Reference token={token} />
    case 'link':
      return <Reference token={token}>{children()}</Reference>
    case 'table': {
      if (token.header.length * (token.rows.length + 1) > 1400)
        return <pre className="scroll">{token.raw}</pre>
      const line = (row, Cell) =>
        row.map((c, i) => (
          <Cell key={i} style={{ textAlign: c.align || undefined }}>
            {parts(c.tokens)}
          </Cell>
        ))
      return (
        <div className="answer-grid scroll">
          <table>
            <thead>
              <tr>{line(token.header, 'th')}</tr>
            </thead>
            <tbody>
              {token.rows.map((r, i) => (
                <tr key={i}>{line(r, 'td')}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    }
    default:
      return token.text || token.raw || ''
  }
}
function nodes(list, depth = 0) {
  return list.map((token, i) => <React.Fragment key={i}>{block(token, depth)}</React.Fragment>)
}
export const Answer = memo(function Answer({ text }) {
  const tokens = useMemo(() => {
    const source = String(text || '')
    if (/^(?:<!doctype\s+html\s*>\s*)?<html(?:\s|>)/i.test(source))
      return [{ type: 'code', lang: 'html', text: source }]
    return messageTokens(source)
  }, [text])
  return <div className="bodytext answer">{nodes(tokens)}</div>
})
