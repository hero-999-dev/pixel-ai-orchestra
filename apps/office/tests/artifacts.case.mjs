import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { staticPage, previewFile, exportProposal, writeCopy } from '../lib/artifacts.mjs'
import { setLanguage } from '../lib/i18n.mjs'

const card = {
  id: 'a',
  name: 'docs/Özet.htm',
  type: 'html',
  text: '<h1>Özet</h1><p>Kullanım · 280.000 token</p>',
}

test('one static page supplies preview, exported HTML and PDF, preserving Unicode', () => {
  const a = previewFile(card)
  const b = exportProposal(card, 'html')
  const c = exportProposal(card, 'pdf')
  assert.equal(a.staticHtml, b.bytes)
  assert.equal(b.bytes, c.html)
  assert.equal(a.text, card.text)
  assert.deepEqual([b.name, c.name], ['Özet.html', 'Özet.pdf'])
  assert.match(a.staticHtml, /Özet/)
  assert.match(a.staticHtml, /280.000/)
})
test('policy is pinned before styles even when an existing head carries attributes', () => {
  const html = staticPage(
    '<html lang="tr"><head id="x"><style>p{color:navy}</style></head><body>Türkçe</body></html>',
  )
  assert.ok(html.indexOf('Content-Security-Policy') > 0)
  assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<style>'))
  assert.match(html, /default-src 'none'/)
  assert.match(html, /lang="tr"/)
  assert.match(html, /color:navy/)
})
test('interactive markup is removed from copies and remains available for source review', () => {
  const doc =
    '<a href="https://example.test/">Caption</a><script>void 0</script>' +
    '<meta http-equiv="refresh" content="60"><link rel="stylesheet">' +
    '<form><button>Keep label</button><input value="unused"></form><iframe></iframe>'
  const view = previewFile({ ...card, text: doc })
  assert.equal(view.text, doc)
  assert.doesNotMatch(view.staticHtml, /<script|href=|refresh|<link|<form|<input|<iframe|unused/)
  assert.match(view.staticHtml, /Caption/)
  assert.match(view.staticHtml, /Keep label/)
})
test('basic inline pixel art, charts and embedded raster images survive', () => {
  const html = staticPage(
    '<svg viewBox="0 0 8 8"><rect width="4" height="3" fill="#abc"/><text>EUR</text></svg>' +
      '<img src="data:image/png;base64,Zm9v"><img src="https://example.test/art.png" alt="Offline"/>',
  )
  assert.match(html, /viewBox="0 0 8 8"/)
  assert.match(html, /<rect width="4"/)
  assert.match(html, /EUR/)
  assert.match(html, /src="data:image\/png/)
  assert.match(html, /Offline/)
  assert.doesNotMatch(html, /example.test/)
})
test('oversize or deeply nested HTML falls back to plain text', () => {
  for (const text of ['<div>'.repeat(140), 'é'.repeat(1_048_577)]) {
    const r = previewFile({ ...card, text })
    assert.equal(r.text, text)
    assert.equal(r.type, 'text')
    assert.ok(r.notice)
    assert.throws(() => exportProposal({ ...card, text }, 'pdf'))
  }
})
test('code proposals save as text with an explicit extension', () => {
  const input = { ...card, name: 'src/app.js', type: 'text', text: 'export default 1' }
  assert.equal(exportProposal(input, 'txt').name, 'app.js.txt')
  assert.equal(exportProposal(input, 'txt').bytes, input.text)
  assert.throws(() => exportProposal(input, 'html'))
  assert.throws(() => exportProposal(input, 'pdf'))
  assert.throws(() => exportProposal({ ...input, id: null }, 'txt'))
})
test('copy is exclusive, limited to document types and rejects wrong extensions', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'office-copy-'))
  const file = path.join(dir, 'Özet.html')
  t.after(() => {
    fs.unlinkSync(file)
    fs.rmdirSync(dir)
  })
  setLanguage('en')
  t.after(() => setLanguage('tr'))
  assert.equal(writeCopy(file, 'html', 'First'), true)
  assert.throws(() => writeCopy(file, 'html', 'Second'), /already exists/)
  assert.equal(fs.readFileSync(file, 'utf8'), 'First')
  assert.throws(() => writeCopy(path.join(dir, 'script.js'), 'js', 'x'))
  assert.throws(() => writeCopy(path.join(dir, 'report.pdf'), 'html', 'x'))
  assert.throws(() => writeCopy('file.txt', 'txt', 'x'))
  assert.deepEqual(fs.readdirSync(dir), ['Özet.html'])
})
