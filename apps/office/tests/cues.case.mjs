import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stageCue } from '../lib/cues.mjs'
const response = {
  type: 'message',
  actor: 'a',
  text: 'PRIVATE',
  short: 'Move the index',
  action: 'visit',
  stage: 'review',
  to: 'b',
}
test('stage cues carry short public replies, never full answers, raw errors or drafts', () => {
  assert.equal(stageCue({}, response, true).text, response.short)
  assert.equal(stageCue({}, { ...response, type: 'user' }), null)
  assert.equal(stageCue({}, { ...response, type: 'route' }), null)
  for (const short of ['https://PRIVATE', 'token=PRIVATE', 'x<PRIVATE>', 'test@PRIVATE', 'C:\\PRIVATE', '']) {
    const cue = stageCue({}, { ...response, short })
    assert.ok(cue.text)
    assert.doesNotMatch(JSON.stringify(cue), /PRIVATE/)
  }
})
test('legacy replay counts ballots as they arrive, without applying later review results', () => {
  const vote = { ...response, stage: 'vote', action: 'vote', choice: 'combine' }
  const events = [
    { ...vote, id: 1 },
    { ...vote, id: 2 },
  ]
  const job = {
    events,
    rules: { reviewers: 2 },
    quality: { agent: 'a', verdict: 'revise' },
    final: { agent: 'b' },
  }
  assert.deepEqual(stageCue(job, events[0]).progress, { done: 1, total: 2 })
  assert.deepEqual(stageCue(job, events[1]).progress, { done: 2, total: 2 })
  const check = { ...response, stage: 'quality' }
  assert.equal(stageCue(job, check, true).kind, 'paper')
  assert.equal(stageCue({ ...job, auditHistory: [{}] }, check, true).kind, 'visit')
  assert.equal(stageCue(job, { ...check, feedback: 'pass' }, true).feedback, 'pass')
  assert.equal(stageCue(job, check, true).to, 'b')
})
