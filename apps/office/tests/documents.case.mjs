import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { office, finish, temp } from './helpers.mjs'
import { chatDocuments, messageTokens, messageHeadline } from '../lib/messages.mjs'
import { readReply } from '../lib/protocol.mjs'
import { exportProposal, previewFile } from '../lib/artifacts.mjs'
const doc = '<!doctype html>\n<html lang="tr"><body><h1>Plan</h1><script>1</script></body></html>'
const wrap = (s) => '~~~html\n' + s + '\n~~~'
test('activity captions summarize formatted text without document markup', () => {
  assert.equal(messageHeadline('### **Weekly** plan\n\n- Review'), 'Weekly plan')
  assert.equal(messageHeadline('[Guide](https://example.test) — __Phase one__'), 'Guide — Phase one')
  assert.equal(messageHeadline(wrap(doc), 'file.html'), 'file.html')
  assert.equal(messageHeadline(doc, 'file.html'), 'file.html')
})
test('a complete standalone or fenced HTML response becomes an exportable document', () => {
  const text = 'Document\n\n' + wrap(doc)
  assert.equal(chatDocuments(doc).length, 1)
  assert.equal(chatDocuments(wrap(doc))[0].path, 'office-document.html')
  assert.equal(chatDocuments(text)[0].content, doc)
  const docs = chatDocuments([wrap(doc), wrap(doc), wrap(doc.replace('Plan', 'Second'))].join('\n\n'))
  assert.equal(docs.length, 2)
  assert.equal(docs[1].path, 'office-document-2.html')
  const result = readReply(text, { stage: 'chat' })
  assert.equal(result.files.length, 1)
  assert.equal(result.answer, text)
})
test('snippets, incomplete answers and arbitrary languages cannot turn into HTML cards', () => {
  for (const s of [
    '~~~html\n' + doc,
    '<body>fragment</body>',
    wrap('<html>missing close'),
    wrap(doc).replace('~~~html', '~~~js'),
    'text ' + doc,
    'a'.repeat(80001) + wrap(doc),
    wrap(doc) + '\0',
  ])
    assert.deepEqual(chatDocuments(s), [])
  const huge = readReply(doc + '\n' + 'a'.repeat(90000), { stage: 'chat' })
  assert.equal(huge.files.length, 0)
  assert.equal(messageTokens('a\n'.repeat(3000)).length, 1)
})
test('single-model documents use the static HTML and PDF paths and cannot write to a linked project', async (t) => {
  const dir = temp(t)
  const c = office(t, { turn: async () => ({ text: wrap(doc), usage: { in: 200, out: 60 } }) })
  c.add(dir, 'Linked')
  c.updateProject({ mode: 'live', direct: true })
  const j = await finish(c, c.newRun({ request: 'Prepare this as a PDF' }))
  assert.equal(j.status, 'done')
  assert.equal(j.files.length, 1)
  const file = j.files[0]
  assert.equal(j.events.find((e) => e.type === 'message').short, file.name)
  assert.ok(
    j.events.findIndex((e) => e.type === 'proposal') > j.events.findIndex((e) => e.type === 'message'),
  )
  assert.equal(file.restricted, true)
  assert.equal(file.downloadOnly, true)
  assert.equal(c.state().job.files[0].downloadOnly, true)
  const item = c.preview({ kind: 'proposal', id: j.id, file: file.id })
  assert.match(previewFile(item).staticHtml, /Plan/)
  assert.doesNotMatch(previewFile(item).staticHtml, /<script/i)
  assert.doesNotMatch(exportProposal(item, 'html').bytes, /<script/i)
  assert.match(exportProposal(item, 'pdf').html, /Plan/)
  assert.throws(() => c.command({ id: j.id, op: 'reopen' }))
  assert.throws(() => c.modify({ id: j.id, ids: [file.id] }))
  assert.deepEqual(fs.readdirSync(dir), [])
  await finish(c, c.newRun({ request: 'Revise that', parent: j.id }))
  assert.equal(c.state().history[0].files[0].id, file.id)
  assert.ok(!('content' in c.state().history[0].files[0]))
  assert.ok(!('diff' in c.state().history[0].files[0]))
})
