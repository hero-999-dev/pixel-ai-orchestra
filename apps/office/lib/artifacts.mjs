import fs from 'node:fs'
import path from 'node:path'
import { parse, serialize } from 'parse5'
import { tx } from './i18n.mjs'
import { OfficeError } from './capacity.mjs'

const fail = (message) => {
  throw new OfficeError('file', message)
}
export const staticPolicy =
  "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none'; connect-src 'none'"
const htmlTags = new Set(
  (
    'html head body style title article aside header footer main nav section div p h1 h2 h3 h4 h5 h6 ' +
    'abbr address b bdi bdo blockquote br cite code data dd del dfn dl dt em figcaption figure hr i img ins kbd ' +
    'li mark ol pre q rp rt ruby s samp small span strong sub sup time u ul var wbr table thead tbody tr th td ' +
    'tfoot col colgroup caption details summary meter progress picture label center strike font'
  ).split(' '),
)
const svgTags = new Set(
  'svg g line circle rect path ellipse polyline polygon text tspan title desc defs lineargradient radialgradient stop clippath mask pattern'.split(
    ' ',
  ),
)
const fields = new Set(
  (
    'id class lang dir role style alt title width height align valign cellspacing cellpadding border ' +
    'colspan rowspan scope span start reversed type datetime value min max open aria-label aria-hidden ' +
    'color bgcolor face size viewbox preserveaspectratio d x y x1 y1 x2 y2 r rx ry cx cy dx dy points ' +
    'fill fill-rule fill-opacity stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray stroke-opacity ' +
    'clip-path opacity transform font-family font-weight font-size text-anchor offset stop-color stop-opacity ' +
    'gradientunits gradienttransform'
  ).split(' '),
)
const frame =
  '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
  staticPolicy +
  '">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer">' +
  '<style>body{overflow-wrap:anywhere}pre{white-space:pre-wrap}img{max-width:100%}' +
  '@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}img,figure,tr{break-inside:avoid}}</style>'

// Parse without a browsing context. The same static document is shown, saved and printed.
// The original proposal stays unchanged for source review and project approval.
export function staticPage(raw) {
  if (typeof raw !== 'string' || Buffer.byteLength(raw) > 2 * 1024 * 1024)
    fail(tx('HTML önizlemesi en fazla 2 MB olabilir.'))
  const doc = parse(raw, { scriptingEnabled: false, sourceCodeLocationInfo: false })
  let count = 0
  function clean(parent, depth) {
    if (depth > 100) fail(tx('Bu belge önizleme için fazla karmaşık.'))
    const children = []
    for (const node of parent.childNodes || []) {
      if (++count > 35000) fail(tx('Bu belge önizleme için fazla karmaşık.'))
      if (node.nodeName === '#text') {
        children.push(node)
        continue
      }
      const tag = node.tagName?.toLowerCase()
      if (!tag) continue
      const isSvg = node.namespaceURI === 'http://www.w3.org/2000/svg'
      if (!isSvg && node.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue
      if (!(isSvg ? svgTags : htmlTags).has(tag)) {
        if (!isSvg && ['a', 'button', 'fieldset', 'form', 'legend', 'output', 'dialog'].includes(tag)) {
          clean(node, depth + 1)
          for (const child of node.childNodes) {
            child.parentNode = parent
            children.push(child)
          }
        }
        continue
      }
      node.attrs = (tag === 'head' ? [] : node.attrs || []).filter((attr) => {
        if (attr.prefix || attr.namespace) return false
        const name = attr.name.toLowerCase()
        if (name === 'src' && tag === 'img')
          return /^data:image\/(?:jpeg|png|gif|webp);base64,[a-z0-9+/=\r\n]+$/i.test(attr.value)
        return fields.has(name)
      })
      clean(node, depth + 1)
      children.push(node)
    }
    parent.childNodes = children
  }
  clean(doc, 0)
  return '<!doctype html>' + serialize(doc).replace('<head>', '<head>' + frame)
}

export function previewFile(file) {
  if (file?.type !== 'html') return file
  try {
    return { ...file, staticHtml: staticPage(file.text) }
  } catch (e) {
    if (e instanceof OfficeError) return { ...file, type: 'text', notice: e.message }
    throw e
  }
}

export function printProposal(file) {
  if (!file?.id || file.type !== 'html' || !file.name)
    fail(tx('Yalnızca HTML önerileri PDF olarak açılabilir.'))
  return { name: path.basename(file.name).replace(/\.html?$/i, '.pdf'), html: staticPage(file.text) }
}
export function exportProposal(file, format) {
  if (!file?.id || typeof file.text !== 'string') fail(tx('Öneri bulunamadı.'))
  const name = path.basename(file.name)
  if (format === 'html' && file.type === 'html')
    return { name: name.replace(/\.htm$/i, '.html'), bytes: staticPage(file.text), extension: 'html' }
  if (format === 'txt') {
    return { name: /\.txt$/i.test(name) ? name : name + '.txt', bytes: file.text, extension: 'txt' }
  }
  if (format === 'pdf') return { ...printProposal(file), extension: 'pdf' }
  fail(tx('Dosya uzantısını kontrol et.'))
}

export function writeCopy(file, extension, bytes) {
  if (
    !['html', 'pdf', 'txt', 'csv'].includes(extension) ||
    typeof file !== 'string' ||
    !path.isAbsolute(file) ||
    path.extname(file).toLowerCase() !== '.' + extension ||
    /[<>:"|?*\x00-\x1f]/.test(path.basename(file)) ||
    /^(con|nul|aux|prn|com\d|lpt\d)(\.|$)/i.test(path.basename(file))
  )
    fail(tx('Dosya uzantısını kontrol et.'))
  try {
    fs.writeFileSync(file, bytes, { flag: 'wx', mode: 0o600 })
  } catch (e) {
    if (e.code === 'EEXIST') fail(tx('Bu isimde bir dosya var. Kopya için yeni bir ad seç.'))
    throw e
  }
  return true
}
