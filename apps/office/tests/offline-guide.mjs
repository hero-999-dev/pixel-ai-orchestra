// Run after npm run office:build. This only reads the published guides.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { lessons } from '../guide/topics.mjs'
import { LANGUAGES } from '../lib/i18n.mjs'
const codes = LANGUAGES.map(([id]) => id)
const sources = codes.map((locale) => lessons(locale))
const structure = (guide) => guide.map((g) => [g.id, g.action, g.steps.length])
for (const one of sources) assert.deepEqual(structure(one), structure(sources[0]))
const esc = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
for (const lang of codes) {
  const s = fs.readFileSync(new URL('../../../docs/office/guide/' + lang + '.html', import.meta.url), 'utf8')
  const guide = lessons(lang)
  const ids = guide.map((t) => t.id)
  assert.equal(new Set(ids).size, guide.length)
  for (const other of codes) assert.equal(s.includes('href="' + other + '.html"'), other !== lang)
  assert.deepEqual(
    [...s.matchAll(/href="#([^"]+)"/g)].map((t) => t[1]),
    [...ids, 'top'],
  )
  assert.deepEqual(
    [...s.matchAll(/<section id="([^"]+)"/g)].map((t) => t[1]),
    ids,
  )
  assert.ok(s.includes('<html lang="' + lang + '">'))
  assert.doesNotMatch(s, /<script\b|<iframe\b|<img\b|<object\b|\bsrc\s*=|url\s*\(\s*https?:/i)
  for (const lesson of guide) {
    const part = s.split('<section id="' + lesson.id + '">')[1].split('</section>')[0]
    for (const value of [lesson.title, lesson.intro, ...lesson.steps.flat()]) {
      assert.ok(value.trim())
      assert.ok(part.includes(esc(value)), lesson.id + ' ' + value.slice(0, 40))
    }
  }
  console.log(
    lang,
    guide.length,
    'topics',
    guide.reduce((n, g) => n + g.steps.length, 0),
    'steps match offline copy',
  )
}
