// docs/karar-PAO-83A.md. Fake workers only.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { office, finish, temp } from './helpers.mjs'
import { writableFiles } from '../lib/decide.mjs'
import { digest } from '../lib/workspace.mjs'

const has = (dir, name) => fs.existsSync(path.join(dir, name))
const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8')
const offer = (id, name, content, extra = {}) => ({
  id,
  name,
  from: 'opus',
  stage: 'final',
  content,
  beforeHash: null,
  restricted: false,
  ...extra,
})
async function setup(t, files, change = {}) {
  const dir = temp(t),
    o = office(t)
  o.add(dir)
  o.updateProject({ mode: 'live' })
  const j = await finish(o, o.newRun({ request: 'Build it' }))
  delete j.quality
  Object.assign(j, { files, status: 'review', ...change })
  o.persist(j)
  const accept = (write, more = {}) => o.command({ op: 'accept', id: j.id, write, ...more })
  return { o, dir, id: j.id, accept, job: () => o.getJob(j.id) }
}

test('the newest version of every open file is offered, never a written or a blocked one', async (t) => {
  const { job } = await setup(t, [
    offer('a1', 'a.js', 'old'),
    offer('a2', 'A.js', 'new'),
    offer('b1', 'b.js', 'chosen', { applied: 5, saved: null }),
    offer('b2', 'b.js', 'later'),
    offer('c1', 'c.js', 'x', { restricted: true }),
    offer('d1', 'd.js', 'x', { incomplete: true }),
  ])
  const ids = (j) => writableFiles(j).map((f) => f.id)
  assert.deepEqual(ids(job()), ['a2'])
  for (const change of [{ status: 'done' }, { mode: 'rehearsal' }, { direct: true }, { discuss: true }, { files: [] }])
    assert.deepEqual(ids({ ...job(), ...change }), [])
  assert.deepEqual(ids(null), [])
})

test('files are written first and the saved job is then approved', async (t) => {
  const { dir, accept, job } = await setup(t, [offer('a', 'a.js', 'one'), offer('b', 'sub/b.js', 'two')])
  accept(['a', 'b'])
  assert.equal(read(dir, 'a.js'), 'one')
  assert.equal(read(dir, 'sub/b.js'), 'two')
  const j = job()
  assert.equal(j.status, 'done')
  assert.ok(j.accepted && j.files.every((f) => f.applied))
})

test('only the chosen files are written, and approving alone writes none', async (t) => {
  const one = await setup(t, [offer('a', 'a.js', 'one'), offer('b', 'b.js', 'two')])
  one.accept(['b'])
  assert.ok(!has(one.dir, 'a.js') && has(one.dir, 'b.js'))
  const none = await setup(t, [offer('a', 'a.js', 'one')])
  none.accept(undefined)
  assert.equal(none.job().status, 'done')
  assert.ok(!has(none.dir, 'a.js'))
})

test('a failed write leaves the delivery open and the folder as it was', async (t) => {
  const { dir, accept, job } = await setup(t, [
    offer('new', 'new.js', 'made'),
    offer('a', 'a.js', 'next', { beforeHash: digest('first') }),
  ])
  fs.writeFileSync(path.join(dir, 'a.js'), 'changed by hand')
  assert.throws(() => accept(['new', 'a']))
  assert.equal(job().status, 'review')
  assert.ok(!job().accepted && !has(dir, 'new.js'))
  assert.equal(read(dir, 'a.js'), 'changed by hand')
  for (const wrong of [[], ['unknown'], 'new', null]) assert.throws(() => accept(wrong))
  assert.equal(job().status, 'review')
})

test('an unread warning stops both the write and the approval', async (t) => {
  const { dir, accept, job } = await setup(t, [offer('a', 'a.js', 'one')], {
    quality: { verdict: 'revise', answer: 'Fix it', checkedIds: ['a'] },
  })
  assert.throws(() => accept(['a']))
  assert.ok(!has(dir, 'a.js') && job().status === 'review')
  accept(['a'], { acknowledge: true })
  assert.ok(has(dir, 'a.js') && job().status === 'done')
})
