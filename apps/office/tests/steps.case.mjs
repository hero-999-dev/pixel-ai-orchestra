import assert from 'node:assert/strict'
import test from 'node:test'
import { jobSteps } from '../lib/steps.mjs'

const job = (x = {}) => ({
  status: 'running',
  stage: 'plan',
  parts: [],
  answers: {},
  checks: {},
  ...x,
  rules: { parts: 5, reviewers: 2, rounds: 1, quality: true, ...x.rules },
})
const ids = (j) => jobSteps(j).map((x) => x.id).join(' ')
const now = (j) => jobSteps(j).filter((x) => x.state === 'now').map((x) => x.id).join(' ')

test('PAO-80A: only the steps this job has are named', () => {
  assert.equal(ids(job()), 'plan branch review vote final quality approve')
  assert.equal(ids(job({ rules: { quality: false } })), 'plan branch review vote final approve')
  assert.equal(ids(job({ rules: { rounds: 0 } })), 'plan branch vote final quality approve')
  assert.equal(ids(job({ smart: { kind: 'squad' }, rules: { reviewers: 1 } })), 'plan branch review final quality approve')
  assert.equal(ids(job({ smart: { kind: 'solo' } })), 'final quality approve')
  assert.equal(ids(job({ rules: { pair: true } })), 'final quality approve')
  assert.equal(ids(job({ rules: { pair: true }, checks: { skippedQuality: true } })), 'final approve')
  assert.equal(ids(job({ discuss: { rounds: 2, round: 1 } })), 'opinion talk joint approve')
  assert.equal(ids(job({ discuss: { rounds: 1, round: 1, vote: true } })), 'opinion ballot approve')
  assert.equal(ids(job({ discuss: { rounds: 2, round: 2, vote: true, ended: 'agreed' } })), 'opinion talk joint approve')
  assert.deepEqual(jobSteps(job({ direct: true })), [])
  assert.deepEqual(jobSteps(null), [])
})
test('PAO-80A: the current step follows the job', () => {
  assert.equal(now(job({ stage: undefined })), 'plan')
  assert.equal(now(job({ stage: 'reply' })), 'review')
  assert.equal(now(job({ stage: 'repair' })), 'final')
  assert.equal(now(job({ stage: 'fix' })), 'final')
  assert.equal(now(job({ stage: 'fix', quality: { verdict: 'fix' } })), 'quality')
  assert.equal(now(job({ stage: 'opinion', discuss: { rounds: 2, round: 1 } })), 'opinion')
  assert.equal(now(job({ stage: 'opinion', discuss: { rounds: 2, round: 2 } })), 'talk')
  assert.equal(now(job({ stage: 'options', discuss: { rounds: 2, round: 2, vote: true } })), 'ballot')
  assert.equal(now(job({ status: 'review', stage: 'quality' })), 'approve')
  assert.ok(jobSteps(job({ status: 'done' })).every((x) => x.state === 'done'))
  const all = jobSteps(job({ stage: 'vote' }))
  assert.deepEqual(all.map((x) => x.state).join(' '), 'done done done now next next next')
})
