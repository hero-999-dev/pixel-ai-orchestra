// docs/karar-PAO-27A.md with the PAO-27B correction: end-of-task review.
// Hand-made jobs and ledger rows, a fixture controller and a server-side render;
// no real model call.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { buildSync } from 'esbuild'
import { jobRetro, RETRO_TEXT, RETRO_ROLE } from '../lib/retro.mjs'
import english from '../lib/en.mjs'
import { signals } from '../lib/performance.mjs'
import { agent, office, finish, temp } from './helpers.mjs'

const team = ['opus', 'fable', 'neon', 'mistral'].map(agent)
const call = (a, stage, total = 100, extra = {}) => ({
  run: 'r1',
  mode: 'live',
  agent: a,
  stage,
  outcome: 'ok',
  meter: total == null ? undefined : { source: 'reported', total },
  ...extra,
})
const job = (over = {}) => ({
  id: 'r1',
  mode: 'live',
  status: 'done',
  accepted: 1,
  request: 'SECRET PROMPT text',
  team,
  final: { agent: 'opus', answer: 'SECRET ANSWER' },
  files: [],
  ...over,
})
const codes = (r) => r.notes.map((n) => n.code)
const has = (r, code) => codes(r).includes(code)
const member = (r, id) => r.members.find((m) => m.agent === id)
const roleOf = (r, id) => member(r, id).role
const deepFreeze = (o) => {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o)
    for (const v of Object.values(o)) deepFreeze(v)
  }
  return o
}

test('rule 2: four null cases', () => {
  const calls = [call('opus', 'final')]
  assert.equal(jobRetro(job({ status: 'review' }), calls), null)
  assert.equal(jobRetro(job({ direct: true }), calls), null)
  assert.equal(jobRetro(job({ mode: 'demo' }), calls), null)
  assert.equal(jobRetro(job(), []), null)
  assert.notEqual(jobRetro(job(), calls), null)
})

test('rule 3: a busy call is not counted', () => {
  assert.equal(jobRetro(job(), [call('opus', 'final', 50, { busy: true })]), null)
  const r = jobRetro(job(), [call('opus', 'final', 50), call('fable', 'branch', 70, { busy: true })])
  assert.deepEqual(r.measured, { tokens: 50, calls: 1, unmetered: 0 })
  assert.equal(member(r, 'fable'), undefined)
})

test('rule 4: tokens, unmetered, share, stages; no `used` field left', () => {
  const r = jobRetro(job(), [
    call('opus', 'final', 300),
    call('opus', 'plan', 100),
    call('opus', 'final', null),
    call('fable', 'branch', 0),
    call('fable', 'branch', 100, { meter: { source: 'estimated', total: 900 } }),
    call('neon', 'branch', Number.NaN),
  ])
  const o = member(r, 'opus')
  assert.equal(o.tokens, 400)
  assert.equal(o.calls, 3)
  assert.equal(o.unmetered, 1)
  assert.equal(o.share, 1)
  assert.deepEqual(o.stages, ['plan', 'final'])
  const f = member(r, 'fable')
  assert.equal(f.tokens, 0)
  assert.equal(f.unmetered, 2)
  assert.equal(f.share, 0)
  assert.deepEqual(r.measured, { tokens: 400, calls: 6, unmetered: 4 })
  for (const m of r.members) assert.ok(!('used' in m))
  const z = jobRetro(job(), [call('opus', 'final', null), call('fable', 'branch', 0)])
  assert.equal(member(z, 'opus').share, null)
  assert.equal(z.measured.tokens, 0)
})

// ---------- PAO-27B 1: roles ----------
test('27B 1: final, also before any other role', () => {
  const r = jobRetro(job({ files: [{ id: 'f', name: 'a.js', from: 'opus', applied: true }] }), [
    call('opus', 'final'),
    call('opus', 'quality'),
  ])
  assert.equal(roleOf(r, 'opus'), 'final')
  const r2 = jobRetro(job({ final: { agent: 'fable' } }), [call('opus', 'final'), call('fable', 'final')])
  assert.notEqual(roleOf(r2, 'opus'), 'final')
  assert.equal(roleOf(r2, 'fable'), 'final')
})

test('27B 1: applied, not applied, owner file', () => {
  const calls = [call('opus', 'final'), call('fable', 'branch')]
  const f = { id: 'f1', name: 'a.js', from: 'fable', applied: true }
  assert.equal(roleOf(jobRetro(job({ files: [f] }), calls), 'fable'), 'applied')
  assert.equal(roleOf(jobRetro(job({ files: [{ ...f, applied: false }] }), calls), 'fable'), 'helped')
  assert.equal(roleOf(jobRetro(job({ files: [{ ...f, from: 'owner' }] }), calls), 'fable'), 'helped')
})

test('27B 1: editedFrom chain to the original, robust to cycles and missing records', () => {
  const calls = [call('opus', 'final'), call('fable', 'branch')]
  const orig = { id: 'f1', name: 'a.js', from: 'fable', applied: false }
  const e1 = { id: 'f2', name: 'a.js', from: 'owner', editedFrom: 'f1', applied: false }
  const e2 = { id: 'f3', name: 'a.js', from: 'owner', editedFrom: 'f2', applied: true }
  assert.equal(roleOf(jobRetro(job({ files: [orig, e1, e2] }), calls), 'fable'), 'applied')
  // The chosen edit leads nowhere: no author, no throw.
  assert.equal(roleOf(jobRetro(job({ files: [orig, e2] }), calls), 'fable'), 'helped')
  // A cycle ends without an author.
  const c1 = { id: 'c1', name: 'b.js', from: 'owner', editedFrom: 'c2', applied: true }
  const c2 = { id: 'c2', name: 'b.js', from: 'owner', editedFrom: 'c1' }
  assert.equal(roleOf(jobRetro(job({ files: [orig, c1, c2] }), calls), 'fable'), 'helped')
  const self = { id: 's', name: 'c.js', editedFrom: 's', applied: true, from: 'fable' }
  assert.equal(roleOf(jobRetro(job({ files: [self] }), calls), 'fable'), 'helped')
})

test('27B 1: audit holds after the verdict goes stale; a failed audit is not one', () => {
  const calls = [call('opus', 'final'), call('neon', 'quality')]
  const quality = { verdict: 'pass', agent: 'neon', stale: true }
  assert.equal(roleOf(jobRetro(job({ quality }), calls), 'neon'), 'audit')
  const failed = [call('opus', 'final'), call('neon', 'quality', 10, { outcome: 'limit' })]
  assert.equal(roleOf(jobRetro(job(), failed), 'neon'), 'no-answer')
  // A failed audit next to a successful branch call is interim work.
  assert.equal(roleOf(jobRetro(job(), [...failed, call('neon', 'branch')]), 'neon'), 'helped')
})

test('27B 1: helped, voted, failed votes and handoff rows', () => {
  const r = jobRetro(job(), [
    call('opus', 'final'),
    call('fable', 'branch'),
    call('fable', 'vote'),
    call('neon', 'vote'),
    call('mistral', 'vote', null, { outcome: 'error' }),
  ])
  assert.equal(roleOf(r, 'fable'), 'helped')
  assert.equal(roleOf(r, 'neon'), 'voted')
  assert.equal(roleOf(r, 'mistral'), 'no-answer')
  // A successful vote next to a failed one is still a vote.
  const r2 = jobRetro(job(), [call('opus', 'final'), call('neon', 'vote', 5, { outcome: 'error' }), call('neon', 'vote')])
  assert.equal(roleOf(r2, 'neon'), 'voted')
  // Handoff: the first member's final call failed, the second delivered.
  const r3 = jobRetro(job({ final: { agent: 'fable' } }), [
    call('opus', 'final', null, { outcome: 'limit' }),
    call('fable', 'final'),
  ])
  assert.equal(roleOf(r3, 'opus'), 'no-answer')
  assert.equal(roleOf(r3, 'fable'), 'final')
  assert.deepEqual(r3.notes.find((n) => n.code === 'no-answer'), { code: 'no-answer', agents: ['opus'] })
})

// ---------- PAO-27B 2-7: notes ----------
test('27B 2: no-answer note; the old codes are gone', () => {
  const r = jobRetro(job(), [call('opus', 'final'), call('fable', 'branch'), call('neon', 'branch')])
  assert.ok(!has(r, 'no-answer'))
  const r2 = jobRetro(job(), [call('opus', 'final'), call('fable', 'branch', null, { outcome: 'error' })])
  assert.deepEqual(r2.notes.find((n) => n.code === 'no-answer').agents, ['fable'])
  for (const x of [r, r2]) for (const c of ['unused-member', 'smaller-team']) assert.ok(!has(x, c))
  assert.ok(!('unused-member' in RETRO_TEXT) && !('smaller-team' in RETRO_TEXT))
})

test('27B 3: first-time needs no repair call, successful or failed', () => {
  const calls = [call('opus', 'final')]
  assert.ok(has(jobRetro(job(), calls), 'first-time'))
  assert.ok(!has(jobRetro(job({ accepted: undefined }), calls), 'first-time'))
  assert.ok(!has(jobRetro(job({ reopened: 1 }), calls), 'first-time'))
  assert.ok(!has(jobRetro(job(), [...calls, call('opus', 'repair')]), 'first-time'))
  assert.ok(!has(jobRetro(job(), [...calls, call('opus', 'repair', null, { outcome: 'error' })]), 'first-time'))
})

test('27B 4: repair only when repaired and passed; failed or stale after the fix', () => {
  const calls = [call('opus', 'final'), call('opus', 'repair')]
  assert.ok(has(jobRetro(job({ checks: { status: 'passed', repaired: true } }), calls), 'repair'))
  for (const status of ['failed', 'stale'])
    assert.ok(!has(jobRetro(job({ checks: { status, repaired: true } }), calls), 'repair'), status)
  assert.ok(!has(jobRetro(job({ checks: { status: 'passed' } }), calls), 'repair'))
  assert.ok(!has(jobRetro(job({ checks: { status: 'bogus', repaired: true } }), calls), 'repair'))
})

test('27B 5: audit-skipped unless an audit was asked for by hand', () => {
  const checks = { status: 'passed', skippedQuality: true }
  const calls = [call('opus', 'final')]
  assert.ok(has(jobRetro(job({ checks }), calls), 'audit-skipped'))
  assert.ok(!has(jobRetro(job({ checks: { status: 'passed' } }), calls), 'audit-skipped'))
  // The owner asked for the audit after the skip.
  const manual = [...calls, call('neon', 'quality')]
  assert.ok(!has(jobRetro(job({ checks, quality: { verdict: 'pass', agent: 'neon' } }), manual), 'audit-skipped'))
  // A failed manual audit call leaves the skip standing.
  const failed = [...calls, call('neon', 'quality', null, { outcome: 'error' })]
  assert.ok(has(jobRetro(job({ checks }), failed), 'audit-skipped'))
})

test('27B 6: audit-clean, audit-found, never both; stale after approval gives no note', () => {
  const calls = [call('opus', 'final'), call('neon', 'quality')]
  const pass = { verdict: 'pass', agent: 'neon' }
  const revise = { verdict: 'revise', agent: 'neon' }
  const clean = codes(jobRetro(job({ quality: pass }), calls))
  assert.ok(clean.includes('audit-clean') && !clean.includes('audit-found'))
  const past = codes(jobRetro(job({ quality: pass, auditHistory: [revise] }), calls))
  assert.ok(past.includes('audit-found') && !past.includes('audit-clean'))
  const now = codes(jobRetro(job({ quality: revise }), calls))
  assert.ok(now.includes('audit-found') && !now.includes('audit-clean'))
  const none = codes(jobRetro(job(), calls))
  assert.ok(!none.includes('audit-clean') && !none.includes('audit-found'))
  // The audit went stale after approval.
  const stale = codes(jobRetro(job({ quality: { ...pass, stale: true } }), calls))
  assert.ok(!stale.includes('audit-clean') && !stale.includes('audit-found'))
  // A test that failed or went stale after approval makes a pass stale.
  for (const test of [{ code: 1 }, { code: 0, stale: true }]) {
    const r = jobRetro(job({ quality: pass, test }), calls)
    assert.ok(!has(r, 'audit-clean') && !has(r, 'audit-found'))
    assert.equal(roleOf(r, 'neon'), 'audit')
  }
})

test('27B 7: note order', () => {
  const calls = [call('opus', 'final', null), call('fable', 'branch', null, { outcome: 'error' }), call('mistral', 'vote')]
  const quality = { verdict: 'pass', agent: 'neon' }
  const r = jobRetro(job({ quality, checks: { status: 'passed', skippedQuality: true } }), calls)
  assert.deepEqual(codes(r), ['first-time', 'no-answer', 'audit-clean', 'audit-skipped', 'unmeasured'])
  // A repaired test is never first time (performance.mjs), so repair is checked apart.
  const rr = jobRetro(job({ quality, checks: { status: 'passed', skippedQuality: true, repaired: true } }), calls)
  assert.deepEqual(codes(rr), ['no-answer', 'audit-clean', 'audit-skipped', 'repair', 'unmeasured'])
  const r2 = jobRetro(job({ quality: { verdict: 'revise', agent: 'neon' } }), [call('opus', 'final', null)])
  assert.deepEqual(codes(r2), ['audit-found', 'unmeasured'])
})

test('rule 6: unmeasured', () => {
  assert.ok(has(jobRetro(job(), [call('opus', 'final', null)]), 'unmeasured'))
  assert.ok(!has(jobRetro(job(), [call('opus', 'final', 10)]), 'unmeasured'))
})

test('27B 8: old or broken records do not throw', () => {
  const calls = [call('opus', 'final'), call('fable', 'branch'), null, 'x']
  const broken = [
    { files: undefined },
    { files: null },
    { files: 'nope' },
    { files: [null, { id: 'a' }, { id: 'b', name: 'x.js', from: 'fable', applied: true }] },
    { auditHistory: 'nope', quality: { verdict: 'pass', agent: 'neon', checkedIds: 'x' } },
    { auditHistory: [null, 3], quality: 'pass' },
    { team: undefined, final: 'opus' },
    { test: 'x', checks: 'x' },
  ]
  for (const over of broken) {
    const j = deepFreeze(job(over))
    const r = jobRetro(j, calls)
    assert.ok(r && Array.isArray(r.notes), JSON.stringify(over))
  }
  const r = jobRetro(job(broken[3]), calls)
  assert.equal(roleOf(r, 'fable'), 'applied')
})

test('rule 1 and 8: inputs unchanged, no prompt, path or answer in output', () => {
  const j = job({
    files: [{ id: 'f1', name: 'src/secret-path.js', from: 'fable', applied: true, content: 'SECRET CODE' }],
    quality: { verdict: 'pass', agent: 'neon', answer: 'SECRET AUDIT' },
    checks: { status: 'passed', repaired: true },
  })
  const calls = [call('opus', 'final'), call('fable', 'branch', null), call('neon', 'quality')]
  const before = JSON.stringify([j, calls])
  deepFreeze(j)
  deepFreeze(calls)
  const r = jobRetro(j, calls)
  assert.equal(JSON.stringify([j, calls]), before)
  const text = JSON.stringify(r)
  for (const s of ['SECRET', 'secret-path', 'a.js', 'src/']) assert.ok(!text.includes(s), s)
  for (const n of r.notes) assert.deepEqual(Object.keys(n).filter((k) => k !== 'code' && k !== 'agents'), [])
})

test('rule 10 and 27B 1-2: sentences and labels have English', () => {
  assert.equal(english[RETRO_TEXT['no-answer']], 'No valid answer received from: {names}.')
  assert.equal(RETRO_TEXT['no-answer'], 'Geçerli yanıt alınamayan üye: {adlar}.')
  for (const s of Object.values(RETRO_TEXT)) assert.ok(english[s], s)
  assert.deepEqual(
    Object.fromEntries(Object.entries(RETRO_ROLE).map(([k, v]) => [k, english[v]])),
    {
      final: 'wrote the result',
      applied: 'file applied',
      audit: 'audited',
      helped: 'did interim work',
      voted: 'voted',
      'no-answer': 'no valid answer',
    },
  )
  for (const old of ['sonuca girdi', 'sonuca girmedi', '{adlar} çağrıldı ama çıktısı sonuca girmedi.'])
    assert.equal(english[old], undefined, old)
})

test('rule 7: retro is read only by the view and the state', () => {
  const lib = fileURLToPath(new URL('../lib/', import.meta.url))
  for (const f of fs.readdirSync(lib)) {
    if (!f.endsWith('.mjs') || f === 'retro.mjs' || f === 'controller.mjs') continue
    assert.ok(!fs.readFileSync(lib + f, 'utf8').includes('retro.mjs'), f)
  }
})

// ---------- PAO-27B 9: the real state() ----------
test('27B 9: state().retro only for a finished live team task', async (t) => {
  const c = office(t)
  c.updateProject({ mode: 'live' })
  const id = c.newRun({ request: 'Prepare release notes', rehearseLimit: false })
  const j = await finish(c, id)
  assert.equal(j.status, 'review', j.problem)
  assert.equal(c.state().retro, null)
  c.command({ op: 'accept', id, acknowledge: true })
  const s = c.state()
  assert.equal(s.job.status, 'done')
  assert.ok(s.retro && s.retro.members.length > 0)
  assert.equal(s.retro.measured.calls, s.usage.total.calls)
  for (const m of s.retro.members) assert.ok(m.role in RETRO_ROLE, m.role)
  assert.equal(s.retro.members.find((m) => m.agent === s.job.final.agent).role, 'final')
  // A rehearsal is never reviewed.
  c.updateProject({ mode: 'demo' })
  const demo = await finish(c, c.newRun({ request: 'Prepare release notes' }))
  assert.equal(demo.mode, 'demo')
  assert.equal(c.state().job.id, demo.id)
  assert.equal(c.state().retro, null)
})

// ---------- PAO-27B 10-11: the real view ----------
test('27B 10: RunUsage draws the review, labels, "—", `$` names, TR and EN', async (t) => {
  const here = fileURLToPath(new URL('../', import.meta.url))
  const workspace = path.resolve(here, '../../../..')
  const engine = path.resolve(
    process.env.PIXEL_POMO_ROOT || path.join(workspace, 'Pixel Pomo'),
    'Engine/app/web/office/scene.js',
  )
  const outfile = path.join(temp(t), 'retro-views.cjs')
  buildSync({
    entryPoints: [path.join(here, 'tests/views.jsx')],
    format: 'cjs',
    platform: 'node',
    bundle: true,
    target: 'node24',
    outfile,
    alias: { 'pomo-stage': engine },
    loader: { '.css': 'empty' },
    jsx: 'automatic',
    external: ['./pdf.min.mjs'],
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
  })
  const { draw } = createRequire(import.meta.url)(outfile)
  const c = office(t)
  c.updateProject({ mode: 'live' })
  const id = c.newRun({ request: 'Prepare release notes', rehearseLimit: false })
  await finish(c, id)
  c.command({ op: 'accept', id, acknowledge: true })
  const base = c.state()
  assert.ok(base.retro)
  const ids = base.job.team.map((a) => a.id)
  assert.ok(ids.length >= 2)
  const [a, b] = ids
  const retro = jobRetro(
    { ...base.job, team: base.job.team.map((x) => (x.id === b ? { ...x, name: 'Cash $& $1' } : x)) },
    [
      call(a, 'final', 400),
      call(b, 'branch', null, { outcome: 'error' }),
      call(b, 'vote', null, { outcome: 'error' }),
    ],
  )
  const s = {
    ...base,
    job: { ...base.job, team: base.job.team.map((x) => (x.id === b ? { ...x, name: 'Cash $& $1' } : x)) },
    retro,
  }
  const tr = draw('runUsage', s, { ui: 'tr' })
  assert.match(tr, /Değerlendirme/)
  assert.ok(tr.includes('Geçerli yanıt alınamayan üye: Cash $&amp; $1.'), tr)
  assert.match(tr, /sonucu yazdı/)
  assert.match(tr, /geçerli yanıt alınamadı/)
  assert.match(tr, /retrotag no-answer/)
  // Member b: 0 measured tokens and unmetered calls: the share is a dash.
  const row = tr.slice(tr.indexOf('Cash $&amp; $1</b>'))
  assert.match(row, /^Cash \$&amp; \$1<\/b><span>—<\/span>/)
  for (const old of ['sonuca girdi', 'sonuca girmedi', 'küçük bir ekip']) assert.ok(!tr.includes(old), old)
  const en = draw('runUsage', s, { ui: 'en' })
  assert.match(en, /<h4>Review<\/h4>/)
  assert.ok(en.includes('No valid answer received from: Cash $&amp; $1.'), en)
  assert.match(en, /wrote the result/)
  assert.match(en, />no valid answer</)
  // Compact view: no review section.
  const compact = draw('runUsage', s, { ui: 'tr', compact: true })
  assert.ok(compact.includes('turnusage'))
  assert.ok(!compact.includes('Değerlendirme') && !compact.includes('retro'))
  // No notes: no heading.
  const quiet = draw('runUsage', { ...s, retro: { ...retro, notes: [] } }, { ui: 'tr' })
  assert.ok(!quiet.includes('Değerlendirme'))
  // Real state: every member label is drawn.
  const real = draw('runUsage', base, { ui: 'tr' })
  for (const m of base.retro.members) assert.ok(real.includes(RETRO_ROLE[m.role]), m.role)
})

// ---------- PAO-27C ----------
test('27C 1: audit-found makes no independence claim, also for a contributor auditor', () => {
  assert.equal(RETRO_TEXT['audit-found'], 'Denetim düzeltme istedi.')
  assert.equal(english[RETRO_TEXT['audit-found']], 'The audit asked for a fix.')
  assert.equal(english['Bağımsız denetim düzeltme istedi.'], undefined)
  for (const s of [RETRO_TEXT['audit-found'], english[RETRO_TEXT['audit-found']]]) assert.doesNotMatch(s, /bağımsız|independent/i)
  // The auditor also wrote a file: the note still comes, with the same sentence.
  const files = [{ id: 'f1', name: 'a.js', from: 'neon', applied: true }]
  const r = jobRetro(job({ files, quality: { verdict: 'revise', agent: 'neon', contributor: true } }), [
    call('opus', 'final'),
    call('neon', 'quality'),
  ])
  assert.ok(has(r, 'audit-found'))
  assert.ok(!has(jobRetro(job({ files }), [call('opus', 'final')]), 'audit-found'))
})

test('27C 2: first-time is dropped once a revision task was opened from this one', () => {
  const calls = [call('opus', 'final')]
  assert.ok(has(jobRetro(job(), calls), 'first-time'))
  assert.ok(has(jobRetro(job(), calls, { revised: false }), 'first-time'))
  assert.ok(has(jobRetro(job(), calls, undefined), 'first-time'))
  assert.ok(has(jobRetro(job(), calls, null), 'first-time'))
  // Only a strict true counts.
  assert.ok(has(jobRetro(job(), calls, { revised: 'yes' }), 'first-time'))
  const r = jobRetro(job(), calls, { revised: true })
  assert.ok(!has(r, 'first-time'))
  // The rest of the review is unchanged.
  assert.deepEqual(r.members, jobRetro(job(), calls).members)
  assert.deepEqual(r.measured, jobRetro(job(), calls).measured)
})

test('27C 2: real state(): a revision opened from a finished task removes first-time', async (t) => {
  const c = office(t)
  c.updateProject({ mode: 'live' })
  const a = await finish(c, c.newRun({ request: 'Design the first report', rehearseLimit: false }))
  assert.equal(a.status, 'review', a.problem)
  c.command({ op: 'accept', id: a.id, acknowledge: true })
  const before = c.state()
  assert.equal(before.job.id, a.id)
  assert.ok(before.retro.notes.some((n) => n.code === 'first-time'), JSON.stringify(before.retro.notes))
  // An unrelated later task does not count.
  const other = await finish(c, c.newRun({ request: 'Prepare release notes', rehearseLimit: false }))
  c.command({ op: 'accept', id: other.id, acknowledge: true })
  await c.dispatch('select', { job: a.id })
  assert.equal(c.state().job.id, a.id)
  assert.ok(c.state().retro.notes.some((n) => n.code === 'first-time'))
  // A revision of a, opened and still unfinished, already counts.
  const b = await c.dispatch('revise', { id: a.id, request: 'Simplify the summary', ids: [a.files[0].id] })
  await c.dispatch('select', { job: a.id })
  assert.ok(!c.state().retro.notes.some((n) => n.code === 'first-time'))
  const done = await finish(c, b)
  assert.equal(done.revisionOf.id, a.id)
  await c.dispatch('select', { job: a.id })
  const after = c.state()
  assert.equal(after.job.id, a.id)
  assert.ok(after.retro, 'still reviewed')
  assert.ok(!after.retro.notes.some((n) => n.code === 'first-time'), JSON.stringify(after.retro.notes))
  // The other task is untouched by a's revision.
  await c.dispatch('select', { job: other.id })
  assert.ok(c.state().retro.notes.some((n) => n.code === 'first-time'))
})

test('27C 3: no-answer covers a call that came back but was refused', () => {
  assert.equal(RETRO_ROLE['no-answer'], 'geçerli yanıt alınamadı')
  assert.equal(english['geçerli yanıt alınamadı'], 'no valid answer')
  assert.equal(english['Geçerli yanıt alınamayan üye: {adlar}.'], 'No valid answer received from: {names}.')
  for (const old of ['yanıt alınamadı', 'Yanıt alınamayan üye: {adlar}.']) assert.equal(english[old], undefined, old)
  // An answer that arrived but was rejected (measured tokens, outcome not ok).
  const r = jobRetro(job(), [call('opus', 'final'), call('fable', 'branch', 120, { outcome: 'invalid' })])
  assert.equal(roleOf(r, 'fable'), 'no-answer')
  assert.equal(member(r, 'fable').tokens, 120)
  assert.deepEqual(r.notes.find((n) => n.code === 'no-answer').agents, ['fable'])
  const ok = jobRetro(job(), [call('opus', 'final'), call('fable', 'branch', 120)])
  assert.ok(!has(ok, 'no-answer'))
})

test('27C 4: broken checkedIds in auditHistory and non-text route fields do not throw', () => {
  const calls = [call('opus', 'final'), call('neon', 'quality')]
  const broken = [
    { auditHistory: [{ verdict: 'revise', agent: 'neon', checkedIds: 'x' }] },
    { auditHistory: [{ verdict: 'pass', agent: 'neon', checkedIds: 7, route: { pool: 'google', model: 5 } }] },
    { auditHistory: [{ verdict: 'pass', agent: 'neon', checkedIds: { a: 1 } }], quality: { verdict: 'pass', agent: 'neon', checkedIds: null } },
    { team: team.map((a) => ({ ...a, model: 5, pool: {}, effort: [] })) },
    { team: team.map((a) => ({ ...a, model: null })) },
    { final: { agent: 'opus', route: { pool: 'claude', model: 42, effort: 1 } } },
    { final: { agent: 'opus', route: 'claude' } },
    { files: [{ id: 'f1', name: 'a.js', from: 'opus', applied: true, route: { pool: 3, model: {} } }] },
    { quality: { verdict: 'pass', agent: 'neon', route: { model: Symbol.for('x') } } },
  ]
  for (const over of broken) {
    const j = deepFreeze(job(over))
    let r
    assert.doesNotThrow(() => (r = jobRetro(j, calls)), String(Object.keys(over)))
    assert.ok(r && Array.isArray(r.notes))
  }
  // The raw record really breaks the helper; the cleaned copy does not.
  assert.throws(() => signals(job({ auditHistory: [{ verdict: 'pass', agent: 'neon', checkedIds: 'x' }] })))
  assert.doesNotThrow(() => jobRetro(job({ auditHistory: [{ verdict: 'pass', agent: 'neon', checkedIds: 'x' }] }), calls))
  // A broken auditHistory entry still records the revise.
  assert.ok(has(jobRetro(job(broken[0]), calls), 'audit-found'))
  // Valid text fields are kept: the same job reviews the same with clean data.
  const good = job({ auditHistory: [{ verdict: 'pass', agent: 'neon', checkedIds: [] }] })
  assert.deepEqual(jobRetro(good, calls), jobRetro(structuredClone(good), calls))
  assert.ok(has(jobRetro(job(), calls), 'first-time'))
  // Inputs are never changed by cleaning.
  const j = job(broken[3])
  const snap = JSON.stringify(j)
  jobRetro(j, calls)
  assert.equal(JSON.stringify(j), snap)
})
