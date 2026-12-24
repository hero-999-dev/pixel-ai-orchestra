// Prompt diet PAO-24B (docs/karar-PAO-24B.md). No model is called.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyPatch } from 'diff'
import { agent } from './helpers.mjs'
import { caps, cast, rules, normalizeRules, estimateCalls } from '../lib/catalog.mjs'
import { preparePrompt, readReply, DIFF_SHARE } from '../lib/protocol.mjs'
import { proposal } from '../lib/workspace.mjs'
import en from '../lib/en.mjs'

const lines = Array.from({ length: 300 }, (_, i) => `const value${String(i).padStart(3, '0')} = compute(${i}, 'stable text') // keep\n`)
const SOURCE = lines.join('')
const edit = (changes) => {
  const out = [...lines]
  for (const [i, text] of changes) out[i] = text + '\n'
  return out.join('')
}
// Three branches, each changing one to three lines of the same 15 KB file.
const BRANCHES = [
  edit([[10, 'const value010 = compute(10, "branch one")']]),
  edit([
    [120, 'const value120 = 0 // branch two'],
    [121, 'const value121 = 1 // branch two'],
  ]),
  edit([
    [200, '// branch three a'],
    [250, '// branch three b'],
    [299, '// branch three c'],
  ]),
]
const fixedJob = (fullEvidence, contents = BRANCHES) => ({
  team: cast,
  boss: 'astra',
  rules: { ...rules, parts: 3, fullEvidence },
  attachments: [],
  mode: 'live',
  language: 'en',
  request: 'Adjust the selected module in three small places',
  projectName: 'Demo',
  previous: null,
  context: [{ name: 'src/module.js', text: SOURCE }],
  revisionFiles: [],
  parts: contents.map((_, i) => ({
    title: 'Part ' + (i + 1),
    brief: 'Change part ' + (i + 1),
    agent: cast[i].id,
    output: { agent: cast[i].id, summary: 'Changed part ' + (i + 1), answer: 'Edited lines of part ' + (i + 1) },
  })),
  exchange: [],
  files: contents.map((content, i) => ({
    id: 'f' + i,
    name: 'src/module.js',
    from: cast[i].id,
    key: 'branch-' + i,
    content,
  })),
  final: { agent: 'astra', answer: 'Merged the three edits.' },
})
const choicesFor = [
  { id: 'a', label: 'Keep A' },
  { id: 'b', label: 'Keep B' },
]
const calls = {
  vote: { stage: 'vote', choices: choicesFor },
  final: { stage: 'final' },
  review: { stage: 'review', branch: 0 },
  quality: { stage: 'quality' },
}
const run = (job, stage, who = 'sol') => preparePrompt(job, calls[stage] || { stage }, agent(who))
const rows = (text, kind) =>
  text
    .split('\n')
    .filter((s) => s.startsWith(kind + ' '))
    .map((s) => JSON.parse(s.slice(kind.length + 1)))

test('rule 7: fixed job shrinks vote and final by 40%, review and quality by 25%', () => {
  assert.ok(Buffer.byteLength(SOURCE) >= 15000 && Buffer.byteLength(SOURCE) < 16500)
  const goals = { vote: 0.4, final: 0.4, review: 0.25, quality: 0.25 }
  const report = {}
  for (const [stage, goal] of Object.entries(goals)) {
    const before = Buffer.byteLength(run(fixedJob(true), stage).text)
    const after = Buffer.byteLength(run(fixedJob(false), stage).text)
    const cut = 1 - after / before
    report[stage] = { before, after, cut: Math.round(cut * 1000) / 10 + '%' }
    assert.ok(cut >= goal, stage + ' ' + JSON.stringify(report[stage]))
  }
  console.log('PAO-24B bytes ' + JSON.stringify(report))
})

test('rule 1: every diff reproduces the proposal byte for byte; a proposal without its source goes complete', () => {
  for (const stage of ['review', 'reply', 'final', 'quality']) {
    const job = fixedJob(false)
    const call = stage === 'reply' ? { stage, branch: 1 } : calls[stage]
    const p = preparePrompt(job, call, agent('sol'))
    const source = rows(p.text, 'SOURCE')
    assert.equal(source.length, 1, stage)
    assert.equal(source[0].text, SOURCE)
    const diffs = rows(p.text, 'PROPOSAL_DIFF')
    assert.ok(diffs.length >= 1, stage)
    for (const d of diffs) {
      const branch = d.branch ?? Number(job.files.find((f) => f.from === d.by).key.slice(7)) + 1
      assert.equal(applyPatch(source[0].text, d.diff), BRANCHES[branch - 1], stage)
    }
    assert.deepEqual(p.partial, [])
  }
  const job = fixedJob(false)
  job.files.push({ id: 'n', name: 'src/new.js', from: 'neon', key: 'branch-0', content: 'export const n = 1\n' })
  const final = run(job, 'final')
  assert.deepEqual(rows(final.text, 'PROPOSAL').map((r) => r.path), ['src/new.js'])
  // A source that does not fit is omitted, so its proposals go complete.
  const big = fixedJob(false)
  big.context.push({ name: 'huge.txt', text: 'h'.repeat(caps.input) })
  big.context.reverse()
  const crowded = run(big, 'review')
  assert.deepEqual(crowded.omitted, ['huge.txt'])
  assert.equal(rows(crowded.text, 'PROPOSAL_DIFF').length, 1)
  big.context = [{ name: 'src/module.js', text: SOURCE + 'h'.repeat(caps.input) }]
  const missing = run(big, 'review')
  assert.deepEqual(missing.omitted, ['src/module.js'])
  assert.equal(rows(missing.text, 'PROPOSAL_DIFF').length, 0)
  assert.equal(rows(missing.text, 'PROPOSAL')[0].text, BRANCHES[0])
})

test('rule 2: diff rows are labelled with their SOURCE; large diffs and other stages stay complete', () => {
  const d = rows(run(fixedJob(false), 'review').text, 'PROPOSAL_DIFF')[0]
  assert.equal(d.against, 'SOURCE src/module.js')
  assert.match(d.form, /unified diff/)
  assert.equal(d.text, undefined)
  assert.equal(d.bytes, Buffer.byteLength(BRANCHES[0]))
  // Rewriting most lines makes the diff larger than 60% of the full text.
  const rewritten = lines.map((l, i) => (i % 3 ? 'changed ' + i + '\n' : l)).join('')
  const job = fixedJob(false, [rewritten])
  const p = run(job, 'review')
  assert.equal(rows(p.text, 'PROPOSAL_DIFF').length, 0)
  assert.equal(rows(p.text, 'PROPOSAL')[0].text, rewritten)
  assert.ok(DIFF_SHARE === 0.6)
  // A stored workspace diff that matches the SOURCE is reused verbatim.
  const stored = proposal(null, { path: 'src/module.js', content: BRANCHES[0] }, fixedJob(false).context, 'neon')
  const withStored = fixedJob(false, [BRANCHES[0]])
  withStored.files[0].diff = stored.diff
  const reused = rows(run(withStored, 'review').text, 'PROPOSAL_DIFF')[0]
  assert.equal(reused.diff, stored.diff.replace(/^=+\r?\n/, ''))
  // A stale or corrupt stored diff is never trusted.
  withStored.files[0].diff = stored.diff.replace('branch one', 'branch zero')
  const fresh = rows(run(withStored, 'review').text, 'PROPOSAL_DIFF')[0]
  assert.equal(applyPatch(SOURCE, fresh.diff), BRANCHES[0])
  // Branch and plan stages never receive proposals in either mode.
  for (const stage of ['branch', 'plan']) assert.doesNotMatch(run(fixedJob(false), stage).text, /PROPOSAL/)
})

test('rule 3: the final sends one copy of identical proposals and names every branch', () => {
  const job = fixedJob(false, [BRANCHES[0], BRANCHES[0], BRANCHES[2]])
  const p = run(job, 'final', 'astra')
  const diffs = rows(p.text, 'PROPOSAL_DIFF')
  assert.equal(diffs.length, 2)
  const shared = diffs.find((d) => d.alsoProposedBy)
  assert.equal(applyPatch(SOURCE, shared.diff), BRANCHES[0])
  assert.deepEqual(
    [{ by: shared.by, branch: shared.branch }, ...shared.alsoProposedBy].map((x) => x.branch).sort(),
    [1, 2],
  )
  assert.equal(applyPatch(SOURCE, diffs.find((d) => !d.alsoProposedBy).diff), BRANCHES[2])
  const legacy = run(fixedJob(true, [BRANCHES[0], BRANCHES[0], BRANCHES[2]]), 'final', 'astra')
  assert.equal(rows(legacy.text, 'PROPOSAL').length + rows(legacy.text, 'PROPOSAL_EXCERPT').length, 3)
  assert.doesNotMatch(legacy.text, /alsoProposedBy|PROPOSAL_DIFF/)
})

test('rule 4: the vote keeps file names and package answers but no file texts', () => {
  const job = fixedJob(false)
  job.revisionFiles = [{ name: 'docs/old.md', content: 'PRIOR DRAFT BODY' }]
  const p = run(job, 'vote')
  assert.doesNotMatch(p.text, /\nSOURCE |\nREVISION |\nPROPOSAL|stable text|PRIOR DRAFT BODY/)
  const packet = JSON.parse(p.text.split('\n').find((s) => s.startsWith('{')))
  assert.deepEqual(packet.sourceNames, ['src/module.js'])
  assert.deepEqual(packet.revisionNames, ['docs/old.md'])
  assert.equal(packet.packages[2].progress, 'Edited lines of part 3')
  assert.deepEqual(packet.options, choicesFor)
  const legacy = run({ ...job, rules: { ...job.rules, fullEvidence: true } }, 'vote')
  assert.match(legacy.text, /\nSOURCE .*stable text/)
  assert.match(legacy.text, /PRIOR DRAFT BODY/)
})

test('rule 5: the auditor sees the full source and the whole change; overflow keeps today\'s behaviour', () => {
  const p = run(fixedJob(false), 'quality')
  assert.equal(rows(p.text, 'SOURCE')[0].text, SOURCE)
  const [d] = rows(p.text, 'PROPOSAL_DIFF')
  assert.equal(applyPatch(SOURCE, d.diff), BRANCHES[2])
  assert.equal(JSON.parse(p.text.split('\n').find((s) => s.startsWith('{'))).offeredFiles[0].bytes, d.bytes)
  // Sources that do not fit: identical prompt to the legacy rule.
  for (const extra of [caps.input - 20000, caps.input - 30000, caps.input]) {
    const make = (full) => {
      const j = fixedJob(full)
      j.context.unshift({ name: 'big.txt', text: 'b'.repeat(extra) })
      j.files.push({ id: 'x', name: 'big.txt', from: 'neon', content: 'c'.repeat(extra) })
      return j
    }
    const a = run(make(true), 'quality'),
      b = run(make(false), 'quality')
    assert.deepEqual(b.omitted, a.omitted)
    assert.equal(b.shortened, a.shortened)
    // Nothing that was complete before is cut now.
    for (const path of b.partial) assert.ok(a.partial.includes(path), path)
    if (a.omitted.includes('src/module.js')) assert.equal(rows(b.text, 'PROPOSAL_DIFF').length, 0)
  }
})

test('rule 6: replies, manifest acknowledgements and call counts are unchanged', () => {
  for (const full of [true, false]) {
    const job = fixedJob(full, [BRANCHES[2]])
    job.rules.pair = false
    const call = { stage: 'final', ...run(job, 'final', 'astra') }
    const reply = JSON.stringify({
      summary: 's',
      answer: 'Kept all three edits.',
      files: [{ path: 'src/module.js', by: cast[0].id, branch: 1, bytes: Buffer.byteLength(BRANCHES[2]) }],
    })
    const out = readReply(reply, call, job)
    assert.equal(out.answer, 'Kept all three edits.')
    assert.deepEqual(out.files, [])
  }
  assert.equal(estimateCalls({ ...rules, fullEvidence: true }), estimateCalls(rules))
})

test('rule 8: fullEvidence is off by default, boolean only, with TR and EN labels', () => {
  assert.equal(rules.fullEvidence, false)
  assert.equal(normalizeRules({}).fullEvidence, false)
  assert.equal(normalizeRules({ fullEvidence: true }).fullEvidence, true)
  for (const bad of ['true', 1, null, {}]) assert.equal(normalizeRules({ fullEvidence: bad }).fullEvidence, false)
  assert.equal(en['Tam dosya kanıtı gönder'], 'Send full file evidence')
  assert.ok(Object.keys(en).some((k) => k.startsWith('Kapalıyken kaynağı istemde olan öneriler')))
  // With the rule on, every stage sends complete texts and no diff rows.
  for (const stage of Object.keys(calls)) assert.doesNotMatch(run(fixedJob(true), stage).text, /PROPOSAL_DIFF|alsoProposedBy/)
})
