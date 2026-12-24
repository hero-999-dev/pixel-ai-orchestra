// docs/karar-PAO-38A.md: "Başarılı iş başına token". No real model: hand-made
// ledger rows and server-side rendering only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import { temp, agent, after } from './helpers.mjs'
import { Repository } from '../lib/repository.mjs'
import { UsageReader } from '../lib/usage-reader.mjs'
import { analytics } from '../lib/analytics.mjs'
import { chainCost } from '../lib/token-target.mjs'
import { blankBook, settle } from '../lib/capacity.mjs'
import { modelPool, quotaPool } from '../lib/catalog.mjs'

const here = fileURLToPath(new URL('../', import.meta.url))
const now = new Date(2026, 11, 20, 10, 20, 0).getTime()
const projects = [{ id: 'p', name: 'Pomo' }]
function make(t) {
  const r = new Repository(temp(t))
  after(t, () => {
    if (r.db.isOpen) r.close()
  })
  return r
}
let serial = 0
function call(run, tokens, p = {}) {
  const a = agent('mistral')
  const t = {
    id: run + '-' + ++serial, agent: 'mistral', run, thread: run, mode: 'live', project: 'p',
    pool: a.pool, model: a.model, scope: modelPool(a), quotaPool: quotaPool(a), label: a.name, look: a.look,
    stage: 'final', at: now - 6000, ...p,
  }
  settle({ now: t.at + 200 }, t, tokens == null ? undefined : { in: tokens - 100, out: 100 }, null, '', 'ok')
  if (p.source) t.meter = { ...t.meter, source: p.source }
  return t
}
function job(r, id, status, extra = {}) {
  const j = { id, projectId: 'p', mode: 'live', created: now - 7000, request: 'REQUEST_CANARY', status, ...extra }
  r.db
    .prepare('INSERT INTO jobs(id, project, created, status, title, mode, steps, data) VALUES(?,?,?,?,?,?,?,?)')
    .run(id, 'p', j.created, status, 'Item', j.mode, 2, JSON.stringify(j))
  if (extra.revisionOf)
    r.db
      .prepare('INSERT OR REPLACE INTO workSignals(job,project,created,data) VALUES(?,?,?,?)')
      .run(id, 'p', j.created, JSON.stringify({ revisionOf: extra.revisionOf.id }))
}
const yes = { accepted: now }
const from = (id) => ({ revisionOf: { id } })
const read = (r, query = {}) => analytics(r.ledger, projects, query, now).chainCost

test('rules 2-5: chains are counted once, whole, and failures add to the cost', (t) => {
  const r = make(t)
  job(r, 'a', 'done', yes)
  job(r, 'b', 'done') // closed without approval, then revised twice
  job(r, 'b2', 'cancelled', from('b'))
  job(r, 'b3', 'done', { ...yes, ...from('b2') })
  job(r, 'c', 'done', yes)
  job(r, 'lost', 'blocked')
  job(r, 'wait', 'review')
  job(r, 'solo', 'done', { direct: true })
  job(r, 'demo', 'done', { ...yes, mode: 'demo' })
  r.saveBook({
    ...blankBook(),
    calls: [
      call('a', 1000),
      call('a', 500, { stage: 'quality' }),
      // Its first task ran long before the selected month.
      call('b', 2000, { at: now - 60 * 86400000 }),
      call('b2', 1000),
      call('b3', 1000),
      call('c', 1500),
      call('lost', 2000),
      call('wait', 9000),
      call('solo', 9000),
      call('demo', 9000, { mode: 'demo' }),
    ],
  })
  assert.deepEqual(read(r), {
    chains: 5, accepted: 3, unresolved: 1, open: 1, tokens: 9000, unmeasured: 0, atLeast: false, each: 3000,
  })
  assert.equal(read(r, { mode: 'demo' }), null)
  // The report thread uses the plain reader on the same database.
  assert.equal(chainCost(new Set(['b3']), new UsageReader(r.db)).tokens, 4000)
})

test('rules 4, 6 and 7: open revisions wait, few approvals give no ratio, unknown is not zero', (t) => {
  const r = make(t)
  job(r, 'a', 'done', yes)
  job(r, 'a2', 'running', from('a'))
  job(r, 'b', 'done', yes)
  job(r, 'c', 'done', { ...yes, ...from('deleted') })
  job(r, 'd', 'done', yes)
  job(r, 'd2', 'done', { direct: true, ...from('d') })
  r.saveBook({ ...blankBook(), calls: [call('a', 1000), call('b', 1000), call('b', null), call('c', 800)] })
  let c = read(r)
  assert.deepEqual([c.accepted, c.open, c.each, c.atLeast, c.unmeasured, c.tokens], [2, 1, null, true, 1, 1800])
  r.saveBook({ ...blankBook(), calls: [call('b', 1000), call('b', 700, { source: 'estimated' }), call('c', 800), call('d', 900), call('d2', 300)] })
  c = read(r)
  assert.deepEqual([c.accepted, c.atLeast, c.each], [3, true, Math.round((c.tokens) / 3)])
  assert.ok(c.tokens >= 3000, 'a direct revision is part of its team chain')
  // A loop in damaged records ends.
  job(r, 'x', 'done', from('y'))
  job(r, 'y', 'done', from('x'))
  assert.equal(chainCost(new Set(['x', 'y']), r.ledger).chains, 1)
  assert.equal(chainCost(new Set(['none']), r.ledger).chains, 0)
  assert.equal(chainCost(new Set(['x']), {}).chains, 0)
})

test('rules 7 and 8: both cards say what they are, in both languages', (t) => {
  const dir = temp(t)
  const stub = path.join(dir, 'stage-stub.mjs')
  fs.writeFileSync(stub, 'export const tones = Array.from({ length: 12 }, () => "#64d5af"); export function paintPortrait() {} export function paintTerminal() {} export function pixelStack() { return [] } export class PixelStage { dispose() {} }\n')
  const outfile = path.join(dir, 'render.cjs')
  buildSync({
    stdin: {
      contents: `import { renderToStaticMarkup as html } from 'react-dom/server'
import { ChainCost } from './renderer/analytics.jsx'
import { CursorUse } from './renderer/team.jsx'
import { setLanguage } from './lib/i18n.mjs'
export const chain = (c, ui) => { setLanguage(ui); return html(<ChainCost c={c} />) }
export const cursor = (v, ui) => { setLanguage(ui); return html(<CursorUse total={v} />) }`,
      resolveDir: here, loader: 'jsx',
    },
    format: 'cjs', platform: 'node', bundle: true, target: 'node24', outfile,
    alias: { 'pomo-stage': stub }, loader: { '.css': 'empty' }, jsx: 'automatic', external: ['./pdf.min.mjs'],
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const { chain, cursor } = createRequire(import.meta.url)(outfile)
  const strip = (s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  const c = { chains: 5, accepted: 3, unresolved: 1, open: 1, tokens: 9000, unmeasured: 1, atLeast: true, each: 3000 }
  assert.match(strip(chain(c, 'tr')), /en az 3\.000 token Sonuçsuz işlerin tokenları dahil Onaylanan · 3 Sonuçsuz · 1 Karar bekleyen · 1$/)
  assert.match(strip(chain({ ...c, each: null, open: 0 }, 'en')), /— Needs at least three approved jobs Approved · 3 Unsuccessful · 1$/)
  assert.equal(chain(null, 'tr'), '')
  const u = { calls: 4, finished: 3, reportedCalls: 2, reported: 12000 }
  assert.equal(strip(cursor(u, 'tr')), 'Bu ofis · Son 7 gün · 4 çağrı · en az 12.000 token · 1 ölçülmedi Bu, Cursor kotası ya da tutarı değildir. Diğer uygulamaların kullanımı görünmez.')
  assert.match(strip(cursor({ calls: 0, finished: 0, reportedCalls: 0, reported: 0 }, 'en')), /^This office · Last 7 days · 0 calls This is not your Cursor quota or bill\./)
  // A running call is not in the sum either.
  assert.match(strip(cursor({ calls: 2, finished: 1, reportedCalls: 1, reported: 5000 }, 'tr')), /2 çağrı · en az 5\.000 token Bu,/)
  assert.doesNotMatch(cursor(u, 'en'), /%|\$/)
})
