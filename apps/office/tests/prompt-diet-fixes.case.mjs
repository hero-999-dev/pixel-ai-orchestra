// PAO-24C: fixes from the PAO-24B review (docs/karar-PAO-24B.md). No model is called.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { applyPatch } from 'diff'
import { agent, temp } from './helpers.mjs'
import { caps, cast, rules } from '../lib/catalog.mjs'
import { preparePrompt, readReply, DIFF_NOTE } from '../lib/protocol.mjs'
import { Workflow } from '../lib/workflow.mjs'
import { snapshotProject } from '../lib/workspace.mjs'

const lines = Array.from({ length: 300 }, (_, i) => `const value${String(i).padStart(3, '0')} = compute(${i}, 'stable text') // keep\n`)
const SOURCE = lines.join('')
const edit = (changes, base = lines) => {
  const out = [...base]
  for (const [i, text] of changes) out[i] = text + '\n'
  return out.join('')
}
const ONE = edit([[10, 'const value010 = compute(10, "branch one")']])
const TWO = edit([[120, 'const value120 = 0 // branch two']])
const makeJob = (fullEvidence, { context = [{ name: 'src/module.js', text: SOURCE }], files = [], revisionFiles = [] } = {}) => ({
  team: cast,
  boss: 'astra',
  rules: { ...rules, parts: 3, fullEvidence, pair: false },
  attachments: [],
  mode: 'live',
  language: 'en',
  request: 'Adjust the selected module',
  projectName: 'Demo',
  previous: null,
  context,
  revisionFiles,
  parts: [0, 1, 2].map((i) => ({
    title: 'Part ' + (i + 1),
    brief: 'Change part ' + (i + 1),
    agent: cast[i].id,
    output: { agent: cast[i].id, summary: 'Changed part ' + (i + 1), answer: 'Edited part ' + (i + 1) },
  })),
  exchange: [],
  files: files.map(([name, content, branch = 0], i) => ({
    id: 'f' + i,
    name,
    from: cast[branch].id,
    key: 'branch-' + branch,
    content,
  })),
  final: { agent: 'astra', answer: 'Merged.' },
})
const STAGES = {
  review: { stage: 'review', branch: 0 },
  reply: { stage: 'reply', branch: 0 },
  final: { stage: 'final' },
  quality: { stage: 'quality' },
}
const run = (job, stage) => preparePrompt(job, STAGES[stage] || { stage }, agent(stage === 'final' ? 'astra' : 'sol'))
const rows = (text, kind) =>
  text
    .split('\n')
    .filter((s) => s.startsWith(kind + ' '))
    .map((s) => JSON.parse(s.slice(kind.length + 1)))
const packetOf = (text) => JSON.parse(text.split('\n').find((s) => s.startsWith('{')))
// What a prompt lets the model see: complete sources, complete proposals
// (PROPOSAL, or PROPOSAL_DIFF that reproduces the bytes against a SOURCE row
// in the same prompt) and excerpts.
function seen(p) {
  const sources = new Map(rows(p.text, 'SOURCE').map((r) => [r.path, r.text]))
  const full = rows(p.text, 'PROPOSAL').map((r) => r.path + ' ' + r.bytes)
  for (const d of rows(p.text, 'PROPOSAL_DIFF')) {
    assert.ok(sources.has(d.path), 'diff without its SOURCE ' + d.path)
    const text = applyPatch(sources.get(d.path), d.diff)
    assert.equal(typeof text, 'string')
    assert.equal(Buffer.byteLength(text), d.bytes)
    full.push(d.path + ' ' + d.bytes)
  }
  return {
    sources: [...sources.keys()],
    revisions: rows(p.text, 'REVISION').map((r) => r.path),
    full,
    excerpts: rows(p.text, 'PROPOSAL_EXCERPT').map((r) => r.path + ' ' + r.bytes),
  }
}
// fullEvidence:false must show everything fullEvidence:true shows, within caps.input.
function superset(legacy, compact, label) {
  assert.ok(Buffer.byteLength(legacy.text) <= caps.input, label + ' legacy ' + Buffer.byteLength(legacy.text))
  assert.ok(Buffer.byteLength(compact.text) <= caps.input, label + ' compact ' + Buffer.byteLength(compact.text))
  const a = seen(legacy),
    b = seen(compact)
  for (const s of a.sources) assert.ok(b.sources.includes(s), label + ' source ' + s)
  for (const s of a.revisions) assert.ok(b.revisions.includes(s), label + ' revision ' + s)
  for (const s of a.full) assert.ok(b.full.includes(s), label + ' proposal ' + s)
  for (const s of a.excerpts) assert.ok(b.excerpts.includes(s) || b.full.includes(s), label + ' excerpt ' + s)
  for (const s of compact.partial) assert.ok(legacy.partial.includes(s), label + ' partial ' + s)
  assert.deepEqual(compact.omitted, legacy.omitted, label)
  assert.equal(compact.shortened, legacy.shortened, label)
  // The note appears exactly when a diff row is in the prompt; never with fullEvidence:true.
  assert.equal(compact.text.includes(DIFF_NOTE), /\nPROPOSAL_DIFF /.test(compact.text), label)
  assert.ok(!legacy.text.includes(DIFF_NOTE), label)
  return { a, b }
}

test('item 1: a 215-byte file at the limit never pushes a prompt past caps.input or drops the excerpt', () => {
  // Short lines keep the diff under 60% of 215 bytes, but its labelled row
  // is larger than the complete PROPOSAL row.
  const small = Array.from({ length: 27 }, (_, i) => ('l' + i).padEnd(7, '.') + '\n').join('').slice(0, 215)
  assert.equal(Buffer.byteLength(small), 215)
  const changed = small.replace('l13', 'L13')
  const overflow = 'x'.repeat(30000)
  const job = (full, pad) =>
    makeJob(full, {
      context: [
        { name: 'a.txt', text: small },
        { name: 'pad.txt', text: 'p'.repeat(pad) },
      ],
      files: [
        ['a.txt', changed],
        ['b.txt', overflow],
      ],
    })
  let hits = 0,
    upgrades = 0
  for (const stage of Object.keys(STAGES)) {
    // With b.txt excerpted, each pad byte adds one prompt byte while the pad
    // source fits. Scan the bytes where the legacy excerpt just fits.
    const probe = 30000
    const exact = probe + caps.input - Buffer.byteLength(run(job(true, probe), stage).text)
    for (let pad = exact - 400; pad <= exact + 200; pad += 1) {
      const legacy = run(job(true, pad), stage),
        compact = run(job(false, pad), stage)
      const { a, b } = superset(legacy, compact, stage + ' pad ' + pad)
      if (a.excerpts.length && Buffer.byteLength(legacy.text) > caps.input - 200) {
        hits++
        assert.ok(b.excerpts.includes('b.txt 30000'), stage + ' pad ' + pad + ' excerpt kept')
      }
      if (b.full.length > a.full.length) upgrades++
    }
  }
  assert.ok(hits > 100, 'boundary scenarios covered ' + hits)
  // The labelled diff of this file is larger than its complete row, so the row stays.
  const p = run(job(false, 0), 'review')
  assert.equal(rows(p.text, 'PROPOSAL_DIFF').length, 0)
  assert.equal(rows(p.text, 'PROPOSAL').find((r) => r.path === 'a.txt').text, changed)
  assert.ok(upgrades >= 0)
})

test('item 1: a large file at the limit keeps every row of fullEvidence:true and turns saved bytes into more evidence', () => {
  const job = (full, pad) =>
    makeJob(full, {
      context: [
        { name: 'src/module.js', text: SOURCE },
        { name: 'pad.txt', text: 'p'.repeat(pad) },
      ],
      files: [
        ['src/module.js', ONE],
        ['src/other.js', 'y'.repeat(18000)],
      ],
    })
  let upgraded = 0
  for (const stage of Object.keys(STAGES))
    for (let pad = 0; pad <= caps.input; pad += 997) {
      const { a, b } = superset(run(job(true, pad), stage), run(job(false, pad), stage), stage + ' pad ' + pad)
      if (b.full.length > a.full.length) upgraded++
    }
  assert.ok(upgraded > 0, 'a diff lets an otherwise excerpted proposal through')
})

test('item 1 and 3: omission and shortening thresholds of rule 5 do not move earlier', () => {
  for (const extra of [0, 5000, 20000, caps.input - 30000, caps.input - 20000, caps.input - 16000, caps.input]) {
    for (const answer of [0, 3000, 30000]) {
      const make = (full) => {
        const j = makeJob(full, { files: [['src/module.js', ONE], ['src/module.js', TWO, 1]] })
        j.context.unshift({ name: 'big.txt', text: 'b'.repeat(extra) })
        j.files.push({ id: 'x', name: 'big.txt', from: 'neon', key: 'branch-0', content: 'c'.repeat(extra) })
        j.final.answer = 'Merged. '.repeat(answer / 8 + 1)
        j.parts[0].output.answer = 'Long answer. '.repeat(answer / 13 + 1)
        return j
      }
      for (const stage of Object.keys(STAGES)) superset(run(make(true), stage), run(make(false), stage), stage + ' ' + extra + '/' + answer)
    }
  }
  // fullEvidence:true never carries the new sentence.
  const legacy = run(makeJob(true, { files: [['src/module.js', ONE]] }), 'review')
  assert.ok(!legacy.text.includes('PROPOSAL_DIFF'))
  const compact = run(makeJob(false, { files: [['src/module.js', ONE]] }), 'review')
  assert.ok(compact.text.includes(DIFF_NOTE))
  assert.match(DIFF_NOTE, /PROPOSAL_DIFF row together with the complete SOURCE row/)
  assert.match(DIFF_NOTE, /PROPOSAL_EXCERPT or a manifest entry alone remains incomplete/)
})

const finalCall = (job) => ({ stage: 'final', ...run(job, 'final') })
const reply = (files) => JSON.stringify({ summary: 's', answer: 'Kept the proposals.', files })

test('item 2: a mirrored deduplicated manifest entry acknowledges identical proposals', () => {
  const job = makeJob(false, { files: [['src/module.js', ONE, 0], ['src/module.js', ONE, 1]] })
  const call = finalCall(job)
  const [entry] = packetOf(call.text).offeredFiles
  assert.deepEqual(entry.alsoProposedBy, [{ by: cast[0].id, branch: 1 }])
  for (const f of [
    entry,
    { path: 'src/module.js', by: cast[1].id, branch: 2, bytes: entry.bytes },
    { path: 'src/module.js', by: cast[0].id, branch: 1 },
  ])
    assert.deepEqual(readReply(reply([f]), call, job).files, [], JSON.stringify(f))
  // A mismatching entry is still not an acknowledgement. A bare path stays
  // ambiguous for a shared proposal, as tests/relay.case.mjs requires.
  for (const f of [
    'src/module.js',
    { path: 'src/module.js' },
    { path: 'src/module.js', bytes: entry.bytes },
    { ...entry, bytes: entry.bytes + 1 },
    { ...entry, alsoProposedBy: [{ by: cast[2].id, branch: 3 }] },
    { path: 'src/module.js', by: cast[2].id, branch: 3 },
    { path: 'src/module.js', by: cast[1].id, branch: 1 },
  ])
    assert.throws(() => readReply(reply([f]), call, job), /tam metin|full text|complete/i, JSON.stringify(f))
  // The reply shape is unchanged: complete files are still accepted.
  const out = readReply(reply([{ path: 'src/module.js', content: TWO }]), call, job)
  assert.deepEqual(out.files, [{ path: 'src/module.js', content: TWO }])
})

test('item 2: different contents for one path stay ambiguous', () => {
  for (const full of [false, true]) {
    const job = makeJob(full, { files: [['src/module.js', ONE, 0], ['src/module.js', TWO, 1]] })
    const call = finalCall(job)
    const offered = packetOf(call.text).offeredFiles
    assert.equal(offered.length, 2)
    assert.ok(offered.every((m) => !m.alsoProposedBy))
    for (const f of ['src/module.js', offered[0], offered[1]]) assert.throws(() => readReply(reply([f]), call, job))
  }
})

test('item 2: full-access wrote() records of the same content are acknowledged once', (t) => {
  const root = temp(t)
  fs.mkdirSync(path.join(root, 'src'))
  const file = path.join(root, 'src', 'module.js')
  const job = makeJob(false, { files: [] })
  job.events = []
  const flow = { root }
  for (const index of [0, 1]) {
    fs.writeFileSync(file, SOURCE)
    const before = snapshotProject(root)
    fs.writeFileSync(file, ONE)
    const changed = Workflow.prototype.wrote.call(flow, job, agent(cast[index].id), { stage: 'branch', index }, 'branch-' + index, before)
    assert.equal(changed, true)
  }
  assert.equal(job.files.length, 2)
  assert.deepEqual(job.files.map((f) => f.branch), [0, 1])
  const call = finalCall(job)
  const [entry, ...rest] = packetOf(call.text).offeredFiles
  assert.deepEqual(rest, [])
  assert.equal(entry.alsoProposedBy.length, 1)
  const [d] = rows(call.text, 'PROPOSAL_DIFF')
  assert.equal(applyPatch(SOURCE, d.diff), ONE)
  assert.deepEqual(readReply(reply([entry]), call, job).files, [])
  assert.deepEqual(readReply(reply([{ path: entry.path, by: cast[1].id, branch: 2 }]), call, job).files, [])
  assert.throws(() => readReply(reply(['src/module.js']), call, job))
})

test('item 4: CRLF, trailing newline changes and empty files reproduce every byte', () => {
  const crlf = SOURCE.replace(/\n/g, '\r\n')
  const cases = [
    ['crlf', crlf, crlf.replace('compute(10,', 'compute(11,')],
    ['add final newline', SOURCE.slice(0, -1), SOURCE],
    ['remove final newline', SOURCE, SOURCE.slice(0, -1)],
    ['empty source', '', 'export const a = 1\n'],
    ['emptied file', SOURCE, ''],
    ['mixed endings', SOURCE, SOURCE.replace('\n', '\r\n')],
  ]
  for (const [label, source, content] of cases) {
    const job = (full) => makeJob(full, { context: [{ name: 'f.txt', text: source }], files: [['f.txt', content]] })
    for (const stage of Object.keys(STAGES)) {
      const legacy = run(job(true), stage),
        compact = run(job(false), stage)
      superset(legacy, compact, label + ' ' + stage)
      const full = rows(compact.text, 'PROPOSAL').find((r) => r.path === 'f.txt')
      const [d] = rows(compact.text, 'PROPOSAL_DIFF')
      // Either the complete text or a diff that reproduces it exactly.
      if (d) assert.equal(applyPatch(source, d.diff), content, label + ' ' + stage)
      else assert.equal(full.text, content, label + ' ' + stage)
    }
  }
  // Large files with these edits are sent as diffs.
  for (const [, source, content] of cases.slice(0, 3)) {
    const p = run(makeJob(false, { context: [{ name: 'f.txt', text: source }], files: [['f.txt', content]] }), 'review')
    assert.equal(rows(p.text, 'PROPOSAL_DIFF').length, 1)
  }
})

test('item 4: REVISION plus SOURCE on one path; when SOURCE drops the diff goes too', () => {
  const revisionFiles = [{ name: 'src/module.js', content: ONE }]
  const ok = run(makeJob(false, { revisionFiles, files: [['src/module.js', TWO]] }), 'review')
  assert.equal(rows(ok.text, 'REVISION')[0].text, ONE)
  const [d] = rows(ok.text, 'PROPOSAL_DIFF')
  assert.equal(applyPatch(SOURCE, d.diff), TWO)
  // The SOURCE no longer fits, the small REVISION does: no diff against it.
  const big = SOURCE + 'h'.repeat(caps.input - 10000)
  const job = (full) =>
    makeJob(full, {
      context: [{ name: 'src/module.js', text: big }],
      revisionFiles: [{ name: 'src/module.js', content: 'old draft\n' }],
      files: [['src/module.js', big.replace('compute(10,', 'compute(11,')]],
    })
  for (const stage of Object.keys(STAGES)) {
    const legacy = run(job(true), stage),
      compact = run(job(false), stage)
    superset(legacy, compact, stage)
    assert.deepEqual(compact.omitted, ['src/module.js'], stage)
    assert.equal(rows(compact.text, 'PROPOSAL_DIFF').length, 0, stage)
    assert.ok(!compact.text.includes(DIFF_NOTE), stage)
    assert.equal(rows(compact.text, 'REVISION')[0].text, 'old draft\n', stage)
  }
})

test('item 4: paths that differ only in case are never merged', () => {
  const job = makeJob(false, {
    context: [{ name: 'src/Module.js', text: SOURCE }],
    files: [['src/module.js', ONE, 0], ['src/Module.js', ONE, 1]],
  })
  const call = finalCall(job)
  const offered = packetOf(call.text).offeredFiles
  assert.deepEqual(offered.map((m) => m.path).sort(), ['src/Module.js', 'src/module.js'])
  assert.ok(offered.every((m) => !m.alsoProposedBy))
  // Only the exact-case SOURCE serves as a diff base.
  assert.deepEqual(rows(call.text, 'PROPOSAL_DIFF').map((r) => r.path), ['src/Module.js'])
  assert.deepEqual(rows(call.text, 'PROPOSAL').map((r) => r.path), ['src/module.js'])
  for (const f of ['src/module.js', 'src/Module.js']) assert.deepEqual(readReply(reply([f]), call, job).files, [])
})
