import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import { agent, finish, fixture, office, temp } from './helpers.mjs'
import { caps, cast, rules } from '../lib/catalog.mjs'
import { preparePrompt, readReply, tally, choices } from '../lib/protocol.mjs'
const item = (id, text) => ({ label: 'Choice ' + id, approach: text || 'Approach ' + id })
const plan = { summary: 'A plan', parts: [{ title: 'Branch', brief: 'Write the guide' }] }
const base = {
  team: cast,
  boss: 'astra',
  rules: { ...rules, parts: 1 },
  attachments: [],
  context: [],
  request: 'Keep this entirely',
  projectName: 'Demo',
  previous: null,
  files: [],
  parts: [],
  exchange: [],
}
const reply = (approaches) => readReply(JSON.stringify({ ...plan, approaches }), { stage: 'plan' }, base)
const firstPacket = (r) =>
  JSON.parse(r.text.split('\n').findLast((s) => s.startsWith('{') && s.endsWith('}')))
const qaJob = (src, rev, content) => ({
  ...base,
  mode: 'live',
  request: 'Review the selected file',
  final: { agent: 'astra', answer: 'Complete delivery.' },
  context: src == null ? [] : [{ name: 'a.txt', text: src }],
  revisionFiles: rev == null ? [] : [{ name: 'a.txt', content: rev }],
  files: [{ name: 'a.txt', from: 'astra', id: 'file-a', content }],
})
const qualityFor = (job) => preparePrompt(job, { stage: 'quality' }, agent('neon'))
test('full audit sends identical source, prior draft and proposal once while preserving their roles', () => {
  const body = 'distinctive-one-copy-' + 'ü'.repeat(10600)
  const job = qaJob(body, body, body)
  const audit = qualityFor(job)
  assert.equal(audit.text.split('distinctive-one-copy-').length, 2)
  assert.deepEqual(audit.omitted, [])
  assert.deepEqual(audit.partial, [])
  assert.equal(audit.shortened, false)
  assert.equal(firstPacket(audit).offeredFiles[0].bytes, Buffer.byteLength(body))
  const row = JSON.parse(audit.text.split('\nSOURCE ')[1])
  assert.deepEqual(row.also, ['REVISION', 'PROPOSAL'])
  assert.equal(row.text, body)
  assert.ok(Buffer.byteLength(audit.text) < 26000)
  assert.doesNotMatch(audit.text, /find,replace|For files use/)
  assert.equal(job.context[0].also, undefined)
  assert.equal(job.revisionFiles[0].also, undefined)
})
test('an audit never folds different bytes, names, source versions or case changes', () => {
  const job = qaJob('ascii\n', 'ascii\r\n', 'ascii\n ')
  job.files.push({ name: 'b.txt', content: 'ascii\n', from: 'astra', id: 'b' })
  job.context.push({ name: 'B.txt', text: 'ascii\n' })
  const audit = qualityFor(job)
  assert.equal(audit.text.match(/\nPROPOSAL /g).length, 2)
  assert.equal(audit.text.match(/\nSOURCE /g).length, 2)
  assert.equal(audit.text.match(/\nREVISION /g).length, 1)
  assert.doesNotMatch(audit.text, /"also":/)
  const rev = qualityFor(qaJob('old', 'new', 'new'))
  assert.match(rev.text, /\nREVISION \{"path":"a.txt","also":\["PROPOSAL"\],"text":"new"\}/)
  assert.match(rev.text, /\nSOURCE \{"path":"a.txt","text":"old"\}/)
  const plain = preparePrompt(job, { stage: 'final' }, agent('astra'))
  assert.match(plain.text, /find,replace/)
  assert.doesNotMatch(plain.text, /"also":/)
})
test('an omitted combined source and draft remains missing for the quality gate', () => {
  const body = 'X'.repeat(caps.input + 1)
  const job = qaJob(body, body, body)
  const p = qualityFor(job)
  assert.deepEqual(p.partial, ['a.txt'])
  assert.deepEqual(p.omitted, ['a.txt'])
  assert.doesNotMatch(p.text, /\nSOURCE |\nREVISION |\nPROPOSAL /)
  const parsed = readReply(
    JSON.stringify({ verdict: 'pass', checks: ['one'], answer: 'OK' }),
    { ...p, stage: 'quality' },
    job,
  )
  assert.equal(parsed.verdict, 'uncertain')
  assert.equal(parsed.incomplete, true)
})
test('the text reviewer sees local shape hints as advisory, without file edit instructions', () => {
  const job = {
    ...base,
    mode: 'live',
    request: 'Return exactly two lines.',
    final: { agent: 'astra', answer: 'One\nTwo\nExtra' },
  }
  const audit = qualityFor(job)
  assert.deepEqual(firstPacket(audit).delivery.approximateFormatChecks, [
    { unit: 'lines', op: 'eq', limit: 2, actual: 3 },
  ])
  assert.match(audit.text, /not proof or a verdict/)
  assert.doesNotMatch(audit.text, /find,replace/)
  job.final.answer = 'One\nTwo'
  assert.equal(firstPacket(qualityFor(job)).delivery.approximateFormatChecks, undefined)
})
test('small team plans omit inapplicable vote and image requests, branch inputs stay independent of completion order', () => {
  const job = {
    ...base,
    smart: { kind: 'squad' },
    rules: { ...base.rules, parts: 2 },
    parts: [{ title: 'A' }, { title: 'B' }],
  }
  const src = preparePrompt(job, { stage: 'plan' }, agent('astra'))
  assert.doesNotMatch(src.text, /"approaches"|later team vote|"vision"/)
  const branch = () =>
    preparePrompt(job, { stage: 'branch', branch: 1, focus: { title: 'B' } }, agent('neon')).text
  job.parts[0].output = { agent: 'opus', answer: 'sibling-secret-answer', summary: 'sibling-secret-summary' }
  assert.doesNotMatch(branch(), /sibling-secret/)
  assert.match(preparePrompt(job, { stage: 'final' }, agent('astra')).text, /sibling-secret-answer/)
  job.smart.kind = 'crew'
  job.attachments = [{}]
  const full = preparePrompt(job, { stage: 'plan' }, agent('astra')).text
  assert.match(full, /"approaches"/)
  assert.match(full, /"vision"/)
  assert.match(branch(), /sibling-secret-summary/)
})
test('five real methods get stable vote ids, malformed or repeated items do not get ballots', () => {
  const job = {
    ...base,
    parts: plan.parts,
    plan: reply([null, {}, item('A'), item('a'), ...[1, 2, 3, 4, 5, 6].map((i) => item(i))]),
  }
  const options = choices(job)
  assert.equal(options.length, 7)
  assert.deepEqual(
    options.slice(2).map((p) => p.id),
    ['method1', 'method2', 'method3', 'method4', 'method5'],
  )
  const vote = readReply(
    '{"choice":"method3","answer":"More predictable."}',
    { stage: 'vote', choices: options },
    job,
  )
  const result = tally({ ...job, ballots: [vote, vote, { choice: 'combine' }] })
  assert.equal(result.decision, 'method3')
  assert.equal(result.rows[0].count, 2)
  assert.equal(choices({ ...job, plan: reply([item(1)]) }).at(-1).id, 'part1')
})
test('ballots are blind and use the revised package, final receives votes and outcome', () => {
  const job = {
    ...base,
    plan: reply([item(1), item(2)]),
    parts: [{ ...plan.parts[0], output: { answer: 'obsolete' }, revised: { answer: 'corrected answer' } }],
    ballots: [{ choice: 'method2', answer: 'PRIVATE VOTE' }],
  }
  const vote = preparePrompt(job, { stage: 'vote', choices: choices(job) }, agent('neon'))
  assert.match(vote.text, /corrected answer/)
  assert.doesNotMatch(vote.text, /obsolete|PRIVATE VOTE/)
  const final = preparePrompt({ ...job, tally: tally(job) }, { stage: 'final' }, agent('astra'))
  assert.match(final.text, /PRIVATE VOTE/)
  assert.equal(firstPacket(final).tally.decision, 'method2')
})
test('deep reviews and four large unicode submissions keep balanced JSON and the original request', () => {
  const blob = '🌙 Başlık \\"ölç\\"'.repeat(1600)
  const job = {
    ...base,
    request: 'ğ'.repeat(4500),
    parts: Array.from({ length: 5 }, (_, i) => ({ title: 'P' + i, output: { answer: blob } })),
    plan: reply([item(1, blob), item(2, blob), item(3, blob), item(4, blob), item(5, blob)]),
    files: Array.from({ length: 10 }, (_, i) => ({
      name: 'doc-' + i + '.html',
      from: 'neon',
      content: blob,
    })),
    exchange: Array.from({ length: 22 }, () => ({ agent: 'vibeGlm', to: 'astra', answer: blob })),
    ballots: Array.from({ length: 4 }, () => ({ choice: 'method5', answer: blob })),
    context: [{ name: 'full.js', text: 'ṻ'.repeat(9700) }],
  }
  job.tally = tally(job)
  const final = preparePrompt(job, { stage: 'final' }, agent('astra'))
  const packet = firstPacket(final)
  assert.ok(final.shortened)
  assert.equal(packet.request, job.request)
  assert.equal(packet.tally.decision, 'method5')
  assert.equal(packet.ballots.length, 4)
  assert.ok(Buffer.byteLength(final.text) <= caps.input)
  assert.equal(final.omitted.length, 0)
  assert.equal(JSON.parse(final.text.split('\nSOURCE ')[1]).text, job.context[0].text)
})
test('overflow sources are excluded intact and marked', () => {
  const a = preparePrompt(
    {
      ...base,
      context: [
        { name: 'huge.md', text: '"'.repeat(29900) },
        { name: 'ok.js', text: 'a' },
      ],
    },
    { stage: 'review' },
    agent('sol'),
  )
  assert.deepEqual(a.omitted, ['huge.md'])
  assert.match(a.text, /SOURCE {"path":"ok.js"/)
  assert.ok(Buffer.byteLength(a.text) < caps.input)
})
test('a revision retains the old delivery, carries only opted-in proposals and gets a new receipt', async (t) => {
  const seen = []
  const c = office(t, {
    turn: async (options) => {
      seen.push(options.prompt)
      return fixture(options)
    },
  })
  const a = await finish(c, c.newRun({ request: 'Design the first report', rehearseLimit: false }))
  assert.equal(a.status, 'review')
  const baseline = JSON.stringify(c.getJob(a.id))
  const b = await finish(
    c,
    await c.dispatch('revise', { id: a.id, request: 'Simplify the summary', ids: [a.files[0].id] }),
  )
  assert.equal(b.status, 'review')
  assert.equal(b.revisionOf.id, a.id)
  assert.equal(b.thread, a.thread)
  assert.notEqual(b.id, a.id)
  assert.equal(JSON.stringify(c.getJob(a.id)), baseline)
  assert.equal(c.state().job.revisionFiles, undefined)
  assert.equal(c.state().usage.total.calls, b.used)
  assert.equal(
    (await c.dispatch('analytics', { mode: 'demo', filter: { thread: a.thread } })).total.calls,
    b.used + a.used,
  )
  assert.match(seen.at(-1), /\nREVISION /)
  assert.match(seen.at(-1), /Simplify the summary/)
  await finish(c, c.requestRevision({ id: a.id, request: 'Revise without sharing proposals' }))
  assert.doesNotMatch(seen.at(-1), /\nREVISION /)
})
test('revision requires current project and mode, valid selections and a real delivery', async (t) => {
  const c = office(t)
  const a = await finish(c, c.newRun({ request: 'First draft', rehearseLimit: false }))
  const o = { id: a.id, request: 'Review' }
  for (const ids of [[a.files[0].id, a.files[0].id], ['made-up'], {}, 'bad'])
    assert.throws(() => c.requestRevision({ ...o, ids }))
  assert.throws(() => c.requestRevision({ ...o, names: ['arbitrary.txt'] }))
  c.updateProject({ mode: 'live' })
  assert.throws(() => c.requestRevision(o))
  c.updateProject({ mode: 'demo', direct: true })
  assert.throws(() => c.requestRevision(o))
  await c.dispatch('select', { project: 'chat' })
  assert.throws(() => c.requestRevision(o))
  const chat = await finish(c, c.newRun({ request: 'Hello' }))
  assert.throws(() => c.requestRevision({ ...o, id: chat.id }))
})
test('a selected source is deliberately re-read from disk for revision and the old baseline stays intact', async (t) => {
  const dir = temp(t),
    c = office(t)
  c.add(dir)
  fs.writeFileSync(path.join(dir, 'source.md'), 'version one')
  const old = await finish(c, c.newRun({ request: 'Draft', names: ['source.md'], rehearseLimit: false }))
  fs.writeFileSync(path.join(dir, 'source.md'), 'version two')
  const next = await finish(
    c,
    c.requestRevision({ request: 'Use changes', id: old.id, names: ['source.md'] }),
  )
  assert.equal(next.context[0].text, 'version two')
  assert.equal(c.getJob(old.id).context[0].text, 'version one')
  const other = await finish(c, c.requestRevision({ request: 'No source', id: old.id }))
  assert.equal(other.context.length, 0)
})
test('a single-agent chat can refresh its team without a second member', async (t) => {
  const c = office(t, {
    turn: async (r) => {
      await new Promise((resolve) => setTimeout(resolve, 12))
      return fixture(r)
    },
  })
  await c.dispatch('select', { project: 'chat' })
  c.updateProject({ members: ['astra'] })
  const id = c.newRun({ request: 'One question' })
  c.command({ op: 'pause', id })
  assert.equal((await finish(c, id)).status, 'paused')
  c.command({ op: 'resume', id, updateTeam: true })
  assert.equal((await finish(c, id)).status, 'done')
})

test('a late objection reaches its author once, without the other package or duplicate copies', async (t) => {
  const objections = [],
    answers = []
  const c = office(t, {
    turn: async (req) => {
      const r = await fixture(req)
      if (req.call.stage === 'review') {
        const b = req.call.branch
        const o = JSON.parse(r.text)
        o.answer = 'A'.repeat(2500) + '-end-of-review-' + b
        o.suggestion = 'B'.repeat(2100) + '-end-of-suggestion-' + b
        objections[b] = o
        r.text = JSON.stringify(o)
      }
      if (req.call.stage === 'reply') answers[req.call.branch] = req.prompt
      return r
    },
  })
  c.updateProject({ mode: 'live', rules: { parts: 2, reviewers: 2 } })
  const j = await finish(c, c.newRun({ request: 'Test feedback', rehearseLimit: false }))
  assert.equal(j.status, 'review')
  assert.equal(answers.filter(Boolean).length, 2)
  for (const [b, r] of answers.entries()) {
    const packet = firstPacket({ text: r })
    assert.equal(packet.focus.feedback[0].review, objections[b].answer)
    assert.equal(packet.focus.feedback[0].suggestion, objections[b].suggestion)
    assert.equal(packet.packages[b].progress, undefined)
    assert.equal(r.split('-end-of-review-').length, 2)
    assert.equal(r.split('-end-of-suggestion-').length, 2)
    assert.ok(!r.includes('-end-of-review-' + (1 - b)))
    assert.ok(Buffer.byteLength(r) <= caps.input)
  }
})
test('latest complete reply appears exactly once in final and voting, automatic audit stays blind', () => {
  const recent = {
    agent: 'carbon',
    stage: 'reply',
    branch: 0,
    answer: 'draft ' + 'X'.repeat(4900) + ' LAST-LINE',
  }
  const work = {
    ...base,
    parts: [{ title: 'A', brief: 'A small task', revised: recent }],
    exchange: [recent],
    ballots: [{ choice: 'combine', answer: 'PRIVATE VOTE' }],
    tally: { description: 'PRIVATE COUNT' },
    final: { agent: 'astra', answer: 'Public answer' },
  }
  for (const stage of ['final', 'vote']) {
    const r = preparePrompt(work, { stage }, agent('sol'))
    assert.equal(r.text.split('LAST-LINE').length, 2)
    assert.equal(firstPacket(r).packages[0].assigned, 'carbon')
    if (stage === 'vote') assert.doesNotMatch(r.text, /PRIVATE/)
  }
  const audit = preparePrompt(work, { stage: 'quality' }, agent('sol'))
  assert.doesNotMatch(audit.text, /LAST-LINE|PRIVATE/)
  assert.match(audit.text, /Public answer/)
})
test('a reviewer receives the entire latest file for its branch including changes at the end', () => {
  const text = 'line\n'.repeat(1450) + 'important final detail'
  const job = {
    ...base,
    files: [
      { name: 'guide.html', from: 'neon', key: 'branch-0', content: 'old draft' },
      { name: 'guide.html', from: 'opus', key: 'reply-1-0', content: text },
      { name: 'guide.html', from: 'fable', key: 'branch-1', content: 'other branch' },
      { name: 'incomplete.md', from: 'sol', key: 'branch-0', content: 'missing source', incomplete: true },
    ],
  }
  const r = preparePrompt(job, { stage: 'review', branch: 0 }, agent('sol'))
  const row = JSON.parse(r.text.split('\nPROPOSAL ')[1])
  assert.equal(row.branch, 1)
  assert.equal(row.text, text)
  assert.equal(row.by, 'opus')
  assert.deepEqual(r.partial, [])
  assert.doesNotMatch(r.text, /other branch|old draft|missing source/)
  const final = preparePrompt(job, { stage: 'final' }, agent('astra'))
  assert.match(final.text, /other branch/)
  assert.match(final.text, /important final detail/)
  assert.doesNotMatch(final.text, /old draft/)
  assert.equal(firstPacket(final).offeredFiles.length, 2)
})
test('overlarge drafts never displace user-selected source files or masquerade as complete evidence', () => {
  const complete = 'import x from "./y";\n'.repeat(950)
  const job = {
    ...base,
    files: [
      { name: 'proposed.js', from: 'neon', key: 'branch-1', content: 'a'.repeat(70000) },
      { name: 'small.js', from: 'neon', key: 'branch-1', content: '1 + 1' },
    ],
    context: [{ name: 'selected.js', text: complete }],
  }
  const out = preparePrompt(job, { stage: 'review', branch: 1 }, agent('sol'))
  assert.ok(Buffer.byteLength(out.text) <= caps.input)
  assert.deepEqual(out.omitted, [])
  assert.deepEqual(out.partial, ['proposed.js'])
  assert.match(out.text, /\nPROPOSAL_EXCERPT \{"path":"proposed.js"/)
  assert.match(out.text, /\nPROPOSAL \{"path":"small.js"/)
  assert.doesNotMatch(out.text, /\nPROPOSAL \{"path":"proposed.js"/)
  assert.equal(JSON.parse(out.text.split('\nSOURCE ')[1]).text, complete)
})
test('a plan, branch, direct reply and vote do not receive other proposed files', () => {
  const job = { ...base, files: [{ name: 'other.md', from: 'neon', content: 'private draft' }] }
  for (const stage of ['plan', 'branch', 'chat', 'vote']) {
    assert.doesNotMatch(preparePrompt(job, { stage }, agent('astra')).text, /other.md|private draft/)
  }
})

// docs/karar-PAO-34A.md
test('PAO-34A: a stray backslash in the explanation does not cost the whole job', () => {
  const read = (raw) => readReply(raw, { stage: 'final' }, base)
  const file = { path: 'a.test.mjs', content: "x.split(/\\s+/)\n" }
  const good = JSON.stringify({ summary: 'S', answer: 'ayraç (\\s+) ve \\d\nson', files: [file] })
  const slip = good.replace('(\\\\s+)', '(\\s+)').replace('\\\\d', '\\d')
  assert.throws(() => JSON.parse(slip))
  assert.deepEqual(read(slip), read(good))
  assert.equal(read(slip).answer, 'ayraç (\\s+) ve \\d\nson')
  // The same slip inside a file may hide a wrong \b or \t: still refused.
  assert.throws(() => read(good.replace('/\\\\s+/', '/\\s+/')), /JSON/)
  // Nothing else is repaired.
  for (const broken of [slip.slice(0, -2), slip.replace('"files"', 'files'), good.replace('"S"', '"S'), '{"answer":"\\u12"}'])
    assert.throws(() => read(broken), /JSON/)
  // What the review got through the first version.
  for (const raw of [
    '{"summary":"S","answer":"a (\\s+)","files":[{"path":"a.mjs","content":"export const W = /\\bfoo\\b/\\n"}]}',
    '{"summary":"S","answer":"a \\s+","files":[{"path":"a.mjs","content":"export const re = /https?:\\/\\/x/"}]}',
    '{"summary":"S","answer":"const re = /\\s+\\bword\\b/","files":[]}',
    '{"summary":"S","answer":"\\ue000 ve \\s+","files":[]}',
    '{"files":[{"path":"a.mjs","content":"/\\s+/"}],"files":[{"path":"a.mjs","content":"x"}],"answer":"ok"}',
  ])
    assert.throws(() => read(raw), /JSON/, raw)
})

test('PAO-35A: several edits of one file in one reply all reach the delivery', () => {
  const job = { ...base, context: [{ name: 'a.mjs', text: 'one\ntwo\nthree\n' }] }
  const read = (files) => readReply(JSON.stringify({ answer: 'ok', files }), { stage: 'final' }, job).files
  const edit = (find, replace, path = 'a.mjs') => ({ path, find, replace })
  assert.deepEqual(read([edit('one', '1'), edit('two', '2'), edit('three', '3')]), [{ path: 'a.mjs', content: '1\n2\n3\n' }])
  // An edit may change what an earlier one wrote, and new files can be edited too.
  assert.deepEqual(read([{ path: 'b.mjs', content: 'x y' }, edit('x', 'z', 'b.mjs')]), [{ path: 'b.mjs', content: 'z y' }])
  // The text to replace must still be there, exactly once.
  assert.throws(() => read([edit('one', '1'), edit('one', 'uno')]), /benzersiz/)
})
