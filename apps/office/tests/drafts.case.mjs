import { test } from 'node:test'
import assert from 'node:assert/strict'
import { draftKey, keepDraft, photoRoom } from '../lib/drafts.mjs'
const draft = { text: 'hello', names: ['a.md'], photos: [{ data: 'photo' }], linked: false }
test('unsent text and attachments stay with the selected parent and project', () => {
  const drafts = new Map()
  keepDraft(drafts, draftKey('p', 'run-1'), draft)
  assert.equal(drafts.get(draftKey('p', 'run-2')), undefined)
  assert.equal(drafts.get(draftKey('p')), undefined)
  assert.equal(drafts.get(draftKey('chat', 'run-1')), undefined)
  assert.deepEqual(drafts.get(draftKey('p', 'run-1')), draft)
  assert.equal(draftKey('p', null), draftKey('p'))
  assert.notEqual(draftKey('p', null), draftKey('p', 'null'))
})
test('unlinked and empty drafts are independent, clearing text preserves source-only drafts', () => {
  const d = new Map()
  keepDraft(d, 'key', { ...draft, text: '', photos: [] })
  assert.deepEqual(d.get('key').names, ['a.md'])
  keepDraft(d, 'key', { ...draft, text: '', photos: [], names: [] })
  assert.equal(d.size, 0)
})
test('draft budget does not double-count the active message or evict another unsent draft', () => {
  const d = new Map()
  const photos = [{ data: { length: 61 * 1024 * 1024 } }]
  keepDraft(d, 'p', { ...draft, photos })
  assert.ok(photoRoom(d, 'p', photos, [{ size: 1024 }]))
  assert.ok(!photoRoom(d, 'q', photos, [{ size: 1024 }]))
  assert.equal(d.size, 1)
  assert.deepEqual(d.get('p').photos, photos)
})
