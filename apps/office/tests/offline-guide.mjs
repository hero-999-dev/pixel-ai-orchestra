// Run after npm run office:build. This only reads the published guides.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { lessons } from '../guide/topics.mjs'
const sources = ['tr', 'en'].map((locale) => lessons(locale))
const structure = (guide) => guide.map((g) => [g.id, g.action, g.steps.length])
assert.deepEqual(structure(sources[0]), structure(sources[1]))
const esc = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
for (const lang of ['tr', 'en']) {
  const s = fs.readFileSync(new URL('../../../docs/office/guide/' + lang + '.html', import.meta.url), 'utf8')
  const guide = lessons(lang)
  const ids = guide.map((t) => t.id)
  assert.equal(new Set(ids).size, guide.length)
  assert.ok(s.includes('href="' + (lang === 'tr' ? 'en' : 'tr') + '.html"'))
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
