import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'
import { finish, office, temp } from './helpers.mjs'
import { Repository } from '../lib/repository.mjs'

test('all project titles are searchable beyond the latest 250, including Turkish letters and exact punctuation', async (t) => {
  const c = office(t)
  const p = c.current
  const created = Date.now() - 400
  for (let i = 0; i < 367; i++) {
    const id = 'old-' + i
    c.repo.checkpoint(
      {
        id,
        projectId: p,
        title: i === 0 ? 'İŞ IŞIĞI #1 100%' : i === 1 ? 'İş ışığı #2' : 'title ' + i,
        status: 'done',
        mode: i % 2 ? 'demo' : 'live',
        created: created + Math.floor(i / 2),
        used: 1,
        direct: i % 2 === 0,
        thread: id,
      },
      c.book,
    )
  }
  assert.equal(c.state().runCount, 367)
  assert.equal(c.state().runs.length, 30)
  const row = await c.dispatch('history', { query: 'is isigi', kind: 'chat', mode: 'live' })
  assert.equal(row.total, 1)
  assert.equal(row.rows[0].id, 'old-0')
  assert.equal((await c.dispatch('history', { query: 'İŞ IŞIĞI' })).total, 2)
  assert.equal((await c.dispatch('history', { query: '%' })).total, 1)
  assert.equal((await c.dispatch('history', { query: '_' })).total, 0)
  assert.equal((await c.dispatch('history', { query: 'title', status: 'cancelled' })).total, 0)
  assert.equal((await c.dispatch('history', { query: "' or 1=1 --" })).total, 0)
  const ids = new Set()
  for (let page = 0; page < 13; page++) {
    const result = await c.dispatch('history', { page })
    for (const entry of result.rows) {
      assert.ok(!('data' in entry))
      ids.add(entry.id)
    }
  }
  assert.equal(ids.size, 367)
  const last = await c.dispatch('history', { page: 999999999, limit: 9000 })
  assert.equal(last.page, 4)
  assert.equal(last.rows.at(-1).id, 'old-0')
  c.add(null, 'Somewhere else')
  assert.equal((await c.dispatch('history', { project: p, query: 'isigi' })).total, 0)
})
test('conversations group linked turns with separate per-message and full-thread analytics', async (t) => {
  const c = office(t, { folder: temp(t) })
  await c.dispatch('select', { project: 'chat' })
  const a = await finish(c, c.newRun({ request: 'Opening request' }))
  const b = await finish(c, c.newRun({ request: 'Revision', parent: a.id }))
  await finish(c, c.newRun({ request: 'Another chat' }))
  const page = await c.dispatch('history', { grouped: true })
  assert.equal(page.total, 2)
  const pair = page.rows.find((x) => x.turns === 2)
  assert.equal(pair.firstTitle, 'Opening request')
  assert.equal(pair.id, b.id)
  assert.equal(pair.calls, 2)
  const turns = await c.dispatch('history', { thread: pair.thread, grouped: true })
  assert.deepEqual(
    turns.rows.map((r) => r.id),
    [b.id, a.id],
  )
  const match = await c.dispatch('history', { query: 'opening', grouped: true })
  assert.equal(match.grouped, false)
  assert.equal(match.rows[0].id, a.id)
  const query = { thread: pair.thread, period: 'all', mode: 'demo' }
  const summary = await c.dispatch('analytics', query)
  assert.equal(summary.groups.thread.length, 1)
  assert.equal(summary.total.tokens, 1400)
  assert.equal(summary.total.calls, 2)
  assert.equal(summary.range.unit, 'hour')
  assert.equal((await c.dispatch('analytics', { ...query, run: b.id })).total.tokens, 700)
  assert.equal((await c.dispatch('analytics', { ...query, mode: 'live' })).total.tokens, 0)
  assert.equal((await c.dispatch('usageCsv', query)).trim().split('\n').length, 3)
  await c.dispatch('forget', { id: a.id })
  const page2 = await c.dispatch('history', { grouped: true })
  assert.doesNotMatch(JSON.stringify(page2), /Opening request/)
  const after = await c.dispatch('analytics', query)
  assert.equal(after.total.tokens, 1400)
  assert.doesNotMatch(JSON.stringify(after), /Opening request/)
})
test('older direct messages page by 20 while the provider context stays limited to eight', async (t) => {
  const c = office(t)
  await c.dispatch('select', { project: 'chat' })
  let j
  for (let i = 0; i < 47; i++) j = await finish(c, c.newRun({ request: 'Message ' + i, parent: j?.id }))
  const s = c.state()
  assert.equal(s.history.length, 20)
  assert.equal(s.history[0].request, 'Message 26')
  assert.equal(s.moreHistory, true)
  assert.equal(j.previous.length, 8)
  const middle = await c.dispatch('olderChat', { id: j.id, before: s.history[0].id })
  assert.equal(middle.rows.length, 20)
  assert.equal(middle.rows[0].request, 'Message 6')
  assert.equal(middle.more, true)
  const first = await c.dispatch('olderChat', { id: j.id, before: middle.rows[0].id })
  assert.equal(first.rows.length, 6)
  assert.equal(first.rows[0].request, 'Message 0')
  assert.equal(first.more, false)
  const other = await finish(c, c.newRun({ request: 'Separate chat' }))
  await assert.rejects(c.dispatch('olderChat', { before: j.id, id: other.id }), { code: 'state' })
})
test('legacy histories migrate idempotently without copying their private content into results', (t) => {
  const dir = temp(t),
    db = new DatabaseSync(path.join(dir, 'office.sqlite'))
  db.exec(
    'CREATE TABLE jobs(id TEXT PRIMARY KEY,project TEXT NOT NULL,created INTEGER,status TEXT,title TEXT,mode TEXT,steps INTEGER,data TEXT NOT NULL)',
  )
  db.prepare('INSERT INTO jobs VALUES(?,?,?,?,?,?,?,?)').run(
    'child',
    'p',
    12,
    'done',
    'Visible title',
    'live',
    2,
    JSON.stringify({ thread: 'base', direct: true, previous: 'Private draft' }),
  )
  db.close()
  for (let open = 0; open < 2; open++) {
    const repo = new Repository(dir)
    const page = repo.history('p', { grouped: true })
    assert.equal(page.total, 1)
    assert.equal(page.rows[0].thread, 'base')
    assert.equal(page.rows[0].direct, true)
    assert.doesNotMatch(JSON.stringify(page), /Private draft/)
    repo.close()
  }
})
