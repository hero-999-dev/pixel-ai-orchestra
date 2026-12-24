// docs/karar-PAO-30A.md: "Küçük başla, gerekirse büyü". Fake workers and a fake
// test runner only: no real model, no real test process.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { office, fixture, finish, temp, agent } from './helpers.mjs'
import { assessTask } from '../lib/scope.mjs'
import { decide, smartExplicit } from '../lib/smart.mjs'
import { rules, cast, titles } from '../lib/catalog.mjs'
import { reachLevel, reachArgs } from '../lib/reach.mjs'
import { stageEffort } from '../lib/stage-effort.mjs'
import { qualityVerdict } from '../lib/quality.mjs'
import { auditFits, Workflow } from '../lib/workflow.mjs'
import { publicJob } from '../lib/controller.mjs'
import { jobRetro, RETRO_TEXT } from '../lib/retro.mjs'
import { OfficeError } from '../lib/capacity.mjs'
import english from '../lib/en.mjs'

const LOW = 'Yeni özellik ekle: sayaç'
const HIGH = 'Ödeme hatasını düzelt'
const REVIEW = 'Bağımsız kontrol ile yeni özellik ekle: sayaç'
const plan = (text, extra = {}) => decide({ smart: true }, { ...rules, ...extra }, cast, assessTask(text), 12)
const by = (j, key) => j.events.filter((e) => e.type === 'message' && e.key === key)

// Every audit returns the next verdict; a fix changes app.py.
function setup(t, { verdicts = ['revise'], full = false, smart = true, set = {}, fix, turn, test: runner, seats, ...extra } = {}) {
  const dir = temp(t),
    log = [],
    runs = []
  fs.writeFileSync(path.join(dir, 'app.py'), 'print(0)\n')
  fs.writeFileSync(path.join(dir, 'test_app.py'), '# local test')
  let audits = 0
  const c = office(t, {
    turn: async (req) => {
      const stage = req.call.stage
      log.push({ stage, reach: req.reach || 'answer', prompt: req.prompt, agent: req.agent.id, job: req.job })
      const custom = await turn?.(req, log)
      if (custom) return custom
      const usage = { in: 500, out: 200 }
      if (stage === 'quality') {
        const verdict = verdicts[Math.min(audits++, verdicts.length - 1)]
        return { usage, text: JSON.stringify({ verdict, answer: 'finding-canary', checks: ['check-canary'] }) }
      }
      if (stage === 'final' || stage === 'fix') {
        const body = stage === 'fix' ? 'print(2)\n' : 'print(1)\n'
        if (stage === 'fix' && fix) return fix(req, dir)
        if (req.reach === 'full') fs.writeFileSync(path.join(dir, 'app.py'), body)
        const files = req.reach === 'full' ? [] : [{ path: 'app.py', content: body }]
        return { usage, text: JSON.stringify({ summary: stage, answer: stage + '-answer', files }) }
      }
      return fixture(req)
    },
    test: async (d, spec) => {
      runs.push(spec.command)
      return { command: spec.command, at: Date.now(), ...(runner?.(runs.length) || { code: 0, output: 'Ran 3 tests in 0.01s\nOK' }) }
    },
    ...extra,
  })
  c.add(dir)
  c.updateProject({ mode: 'live', smart, rules: { apiRouting: 'off', ...set } })
  if (full) c.settings({ reachAll: 'full' })
  if (seats) c.settings({ reachAll: seats })
  return { c, dir, log, runs }
}
const stages = (log) => log.map((x) => x.stage)

// ---------- rules 1 and 2 ----------
test('rule 1: separable areas in the text stop at pair, the reason stays recorded', () => {
  for (const text of [
    'İki ayrı modül geliştir ve test et',
    'Pixel Office için iki ayrı modül geliştir. Küçük, saf JS ESM, importsuz.',
    'Build frontend UI, backend API and database schema as independent modules',
  ]) {
    const s = assessTask(text)
    assert.equal(s.kind, 'pair', text)
    assert.ok(s.reasons.includes('multi_component'), text)
    const r = plan(text).smart
    assert.equal(r.kind, 'pair')
    assert.equal(r.expected, 2)
    assert.ok(r.reasons.includes('multi_component'))
  }
})
test('rule 2: explicit requests, risk, review, plan approval and simple work are unchanged', () => {
  const kinds = {
    'İşi iki kola böl.': 'squad',
    'İki kola böl: iki ayrı modül geliştir': 'squad',
    'Önerileri tartışın ve işi paralel yapın.': 'crew',
    'İşi üç kola böl, sonra oy verin.': 'crew',
    'Please use the full team.': 'crew',
    'Bunu iki cümleyle özetle.': 'solo',
    [HIGH]: 'pair',
    [REVIEW]: 'pair',
  }
  for (const [text, kind] of Object.entries(kinds)) assert.equal(assessTask(text).kind, kind, text)
  assert.equal(plan('İki ayrı modül geliştir', { reviewPlan: true }).smart.kind, 'squad')
})
test('rule 7: the fix may hold one call, never above the saved ceiling, expected stays', () => {
  const a = plan(LOW)
  assert.deepEqual([a.smart.expected, a.rules.maxCalls, a.smart.ceiling], [2, 3, 4])
  for (const maxCalls of [2, 3, 4]) assert.ok(plan(LOW, { maxCalls }).smart.ceiling <= maxCalls)
  const one = plan('Ödeme hatasını düzelt. Tek model kullan.')
  assert.ok(smartExplicit(one.smart).solo)
  assert.equal(one.smart.ceiling, 3)
})

// ---------- rules 3 to 5 ----------
test('rule 3: reachLevel answers when everything fits, else reads; never full, never above the seat', () => {
  const at = (seat, fits) => reachLevel('claude', seat, { root: 'C:/p', stage: 'quality', fits }).used
  for (const seat of ['read', 'full']) {
    assert.equal(at(seat, true), 'answer')
    assert.equal(at(seat, false), 'read')
    assert.equal(at(seat, undefined), 'read')
  }
  assert.equal(at('answer', true), 'answer')
  assert.equal(at('answer', false), 'answer')
  assert.equal(reachLevel('claude', 'full', { root: 'C:/p', stage: 'final', fits: true }).used, 'full')
})
test('rule 3: partial, omitted, shortened, incomplete or unrecorded evidence does not fit', () => {
  const j = { files: [{ id: 1, name: 'a.js', content: 'x' }] }
  const ok = { partial: [], omitted: [], shortened: false }
  assert.equal(auditFits(j, ok), true)
  assert.equal(auditFits(j, { ...ok, partial: ['a.js'] }), false)
  assert.equal(auditFits(j, { ...ok, omitted: ['a.js'] }), false)
  assert.equal(auditFits(j, { ...ok, shortened: true }), false)
  assert.equal(auditFits({ ...j, unrecorded: true }, ok), false)
  assert.equal(auditFits({ files: [...j.files, { id: 2, name: 'b.js', incomplete: true }] }, ok), false)
})
for (const smart of [true, false])
  test('rules 3 and 11: a live audit of a small disk write runs at answer, smart ' + smart, async (t) => {
    const { c, log } = setup(t, { full: true, smart, verdicts: ['pass'], set: { pair: true } })
    const j = await finish(c, c.newRun({ request: LOW }))
    assert.equal(j.status, 'review', j.problem)
    const audit = log.find((x) => x.stage === 'quality')
    assert.equal(audit.reach, 'answer')
    assert.ok(audit.prompt.includes('print(1)'), 'the disk write is visible in the request')
    assert.equal(j.reaches.find((r) => r.stage === 'quality').why, 'fits')
  })
test('rule 3: a file too large for the request is read from the project', async (t) => {
  const { c, dir, log } = setup(t, {
    full: true,
    verdicts: ['uncertain'],
    turn: (req) => {
      if (req.call.stage !== 'final') return null
      for (const n of [1, 2, 3, 4]) fs.writeFileSync(path.join(dir2(), 'big' + n + '.py'), ('# ' + n + ' line\n').repeat(9000))
      return { usage: { in: 1, out: 1 }, text: JSON.stringify({ summary: 's', answer: 'a', files: [] }) }
    },
  })
  function dir2() {
    return dir
  }
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(j.status, 'review', j.problem)
  assert.equal(log.find((x) => x.stage === 'quality').reach, 'read')
})
test('rule 3: a manual audit follows the same rule', async (t) => {
  const { c, log } = setup(t, { full: true, verdicts: ['pass', 'revise'] })
  const j = await finish(c, c.newRun({ request: LOW }))
  const other = c.state().roster.find((a) => a.enabled && a.pool !== 'anthropicApi' && ![j.final.agent, j.quality.agent].includes(a.id) && a.pool === 'mistral')
  c.command({ op: 'quality', id: j.id, agent: other.id })
  const k = await finish(c, j.id)
  assert.equal(k.status, 'review', k.problem)
  const audits = log.filter((x) => x.stage === 'quality')
  assert.equal(audits.length, 2)
  assert.equal(audits[1].reach, 'answer')
  // Rule 7: a manual audit never starts a fix.
  assert.equal(k.quality.verdict, 'revise')
  assert.ok(!stages(log).includes('fix'))
  assert.equal(k.fix, undefined)
})
test('rule 4: a reading Mistral audit gets 4 turns, other stages and CLIs stay as they were', () => {
  const at = (pool, level, stage) =>
    reachArgs({ pool, model: 'm' }, level, { root: 'C:/p', staging: 'C:/s', stage })?.args || []
  const turns = (a) => a[a.indexOf('--max-turns') + 1]
  assert.equal(turns(at('mistral', 'read', 'quality')), '4')
  assert.equal(turns(at('mistral', 'read', 'final')), '12')
  assert.equal(turns(at('mistral', 'full', 'final')), '40')
  for (const pool of ['codex', 'claude', 'google', 'cursor', 'grok'])
    assert.deepEqual(at(pool, 'read', 'quality'), at(pool, 'read', 'final'), pool)
})
test('rule 5: balanced and lean cap the audit at medium, risk and off keep the level', () => {
  const a = { ...agent('opus'), effort: 'max' }
  for (const mode of ['balanced', 'lean']) {
    assert.equal(stageEffort(a, 'quality', mode).effort, 'medium')
    assert.equal(stageEffort(a, 'quality', mode, {}, { risk: true }).agent, a)
    assert.equal(stageEffort(a, 'final', mode, {}, { risk: true }).effort, 'medium')
  }
  assert.equal(stageEffort(a, 'quality', 'off').agent, a)
})

// ---------- rules 6 to 10 ----------
test('rule 6: revise gets one fix by the author with request, current version and findings', async (t) => {
  const { c, log } = setup(t)
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(j.status, 'review', j.problem)
  assert.deepEqual(stages(log), ['final', 'quality', 'fix'])
  const call = log[2]
  assert.equal(call.agent, j.final.agent)
  for (const text of [LOW, 'print(1)', 'finding-canary', 'check-canary', 'Do not apply an ungrounded finding'])
    assert.ok(call.prompt.includes(text), text)
  assert.equal(j.used, 3)
  assert.equal(j.fix.status, 'done')
  assert.equal(j.fix.changed, true)
  assert.equal(j.files.at(-1).content, 'print(2)\n')
  // Rule 8: low risk has no second audit, and the old one is not current.
  assert.equal(j.quality.verdict, 'revise')
  assert.equal(qualityVerdict(j), 'stale')
  assert.throws(() => c.command({ op: 'accept', id: j.id }))
  // Rule 10.
  assert.equal(by(j, 'fix')[0].actor, j.final.agent)
  assert.equal(by(j, 'fix')[0].stage, 'fix')
  assert.equal(c.book.calls.filter((x) => x.run === j.id).length, 3)
  assert.equal(publicJob(j).fix.status, 'done')
})
for (const verdict of ['pass', 'uncertain', 'unavailable'])
  test('rule 6: ' + verdict + ' starts no fix', async (t) => {
    const { c, log } = setup(t, {
      verdicts: [verdict],
      turn: (req) => {
        if (verdict === 'unavailable' && req.call.stage === 'quality') throw new OfficeError('context', 'too large')
      },
    })
    const j = await finish(c, c.newRun({ request: LOW }))
    assert.equal(j.status, 'review', j.problem)
    assert.equal(j.quality.verdict, verdict)
    assert.ok(!stages(log).includes('fix'))
  })
test('rule 6: an answer-only delivery is replaced by the corrected answer', async (t) => {
  const { c } = setup(t, {
    turn: (req) =>
      ['final', 'fix'].includes(req.call.stage)
        ? { usage: { in: 1, out: 1 }, text: JSON.stringify({ summary: 's', answer: req.call.stage + ' text', files: [] }) }
        : null,
  })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(j.final.answer, 'fix text')
  assert.equal(qualityVerdict(j), 'stale')
})
test('rule 6: find and replace works on the audited version', async (t) => {
  const { c } = setup(t, {
    fix: () => ({
      usage: { in: 1, out: 1 },
      text: JSON.stringify({ summary: 's', answer: 'a', files: [{ path: 'app.py', find: 'print(1)', replace: 'print(3)' }] }),
    }),
  })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(j.fix.status, 'done')
  assert.equal(j.files.at(-1).content, 'print(3)\n')
})
test('rule 7: full ceiling, one model, solo and non-smart projects get no fix', async (t) => {
  for (const [request, options] of [
    [LOW, { set: { maxCalls: 2 } }],
    ['Ödeme hatasını düzelt. Tek model kullan.', {}],
    [LOW, { smart: false, set: { pair: true } }],
  ]) {
    const { c, log } = setup(t, options)
    const j = await finish(c, c.newRun({ request }))
    assert.equal(j.status, 'review', j.problem)
    assert.deepEqual(stages(log), ['final', 'quality'], request)
    assert.equal(qualityVerdict(j), 'revise')
  }
})
test('rule 7: a quota failure in the fix keeps the delivery and the finding', async (t) => {
  const { c, log } = setup(t, {
    fix: () => {
      throw new OfficeError('quota', 'window', Date.now() + 3600000)
    },
  })
  const j = await finish(c, c.newRun({ request: HIGH }))
  assert.equal(j.status, 'review', j.problem)
  assert.deepEqual(stages(log), ['final', 'quality', 'fix'])
  assert.equal(j.fix.status, 'failed')
  assert.equal(qualityVerdict(j), 'revise')
})
test('rule 8: a full-access fix reruns the allowed test once', async (t) => {
  const { c, dir, log, runs } = setup(t, { full: true, set: { autoTest: true } })
  const j = await finish(c, c.newRun({ request: REVIEW }))
  assert.equal(j.status, 'review', j.problem)
  assert.equal(fs.readFileSync(path.join(dir, 'app.py'), 'utf8'), 'print(2)\n')
  assert.deepEqual(stages(log), ['final', 'quality', 'fix', 'quality'])
  assert.equal(runs.length, 2)
  assert.equal(j.checks.status, 'passed')
  assert.ok(!j.test.stale)
  assert.ok(j.files.some((f) => f.key === 'fix' && f.applied))
})
test('rule 8: without test permission the test does not run after the fix', async (t) => {
  const { c, runs } = setup(t, { full: true })
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(j.fix.status, 'done')
  assert.equal(runs.length, 0)
})
for (const second of ['pass', 'revise'])
  test('rule 8: risky work gets one more independent audit and no second fix, ' + second, async (t) => {
    const { c, log } = setup(t, { verdicts: ['revise', second] })
    const j = await finish(c, c.newRun({ request: HIGH }))
    assert.equal(j.status, 'review', j.problem)
    assert.deepEqual(stages(log), ['final', 'quality', 'fix', 'quality'])
    assert.ok(log[3].prompt.includes('print(2)'))
    assert.notEqual(j.quality.agent, j.final.agent)
    assert.equal(j.auditHistory.length, 1)
    assert.equal(j.auditHistory[0].verdict, 'revise')
    assert.equal(qualityVerdict(j), second)
    assert.equal(j.fix.recheck, 'done')
    assert.equal(j.used, 4)
    assert.equal(by(j, 'recheck')[0].feedback, second)
    const calls = c.book.calls.filter((x) => x.run === j.id)
    const retro = jobRetro({ ...j, status: 'done' }, calls)
    assert.equal(retro.measured.calls, 4)
    assert.ok(retro.members.find((m) => m.agent === j.final.agent).stages.includes('fix'))
    assert.ok(retro.notes.some((n) => n.code === 'audit-fix'))
    assert.ok(!retro.notes.some((n) => n.code === 'first-time'))
  })
test('rule 8: no call left for the second audit shows the old one as out of date', async (t) => {
  const { c, log } = setup(t, { set: { maxCalls: 3 } })
  const j = await finish(c, c.newRun({ request: HIGH }))
  assert.deepEqual(stages(log), ['final', 'quality', 'fix'])
  assert.equal(j.fix.recheck, 'limit')
  assert.equal(qualityVerdict(j), 'stale')
})
for (const at of ['fix', 'recheck'])
  test('rule 9: a pause during ' + at + ' is never paid or sent again', async (t) => {
    let c, audits = 0, id
    const s = setup(t, {
      full: true,
      verdicts: ['revise', 'pass'],
      turn: (req) => {
        if (req.call.stage === 'quality') audits++
        if (at === 'fix' ? req.call.stage !== 'fix' : !(req.call.stage === 'quality' && audits === 2)) return null
        if (at === 'fix') fs.writeFileSync(path.join(s.dir, 'app.py'), 'print("half")\n')
        c.command({ op: 'pause', id })
        throw new OfficeError('cancelled', 'stopped')
      },
    })
    c = s.c
    id = c.newRun({ request: HIGH })
    let j = await finish(c, id)
    assert.equal(j.status, 'paused', j.problem)
    const sent = s.log.length
    if (at === 'fix') {
      assert.equal(j.fix.status, 'interrupted')
      assert.ok(j.files.some((f) => f.key === 'fix' && f.applied && f.content.includes('half')))
    } else assert.equal(j.fix.recheck, 'interrupted')
    c.command({ op: 'resume', id })
    j = await finish(c, id)
    assert.equal(j.status, 'review', j.problem)
    assert.equal(s.log.length, sent)
    assert.equal(j.used, sent)
    assert.equal(qualityVerdict(j), 'stale')
  })
test('rule 9: a restart during or right after a call never sends it again', async (t) => {
  const { c } = setup(t, { verdicts: ['revise', 'pass'] })
  const done = await finish(c, c.newRun({ request: HIGH }))
  const calls = []
  const wf = new Workflow({
    context: () => c.context(),
    save() {},
    turn: async (req) => {
      calls.push(req.call.stage)
      return { usage: { in: 1, out: 1 }, text: JSON.stringify({ verdict: 'pass', answer: 'ok', checks: ['ok'] }) }
    },
  })
  const signal = new AbortController().signal
  const saved = (fix, drop) => {
    const j = structuredClone(done)
    for (const k of drop) delete j.answers[k]
    if (drop.includes('recheck')) j.quality = j.auditHistory.pop()
    delete j.quality.superseded
    return Object.assign(j, { fix: { at: 1, agent: j.final.agent, ...fix }, used: drop.includes('fix') ? 3 : 4 })
  }
  // Died during the fix call.
  let j = saved({ status: 'running' }, ['fix', 'recheck'])
  j.files = j.files.filter((f) => f.key !== 'fix')
  await wf.auditFix(j, signal)
  assert.equal(j.fix.status, 'interrupted')
  assert.deepEqual(calls, [])
  // A full-access author may have written files nobody recorded.
  j = saved({ status: 'running' }, ['fix', 'recheck'])
  j.reaches = [{ key: 'fix', used: 'full' }]
  await wf.auditFix(j, signal)
  assert.equal(qualityVerdict(j), 'stale')
  assert.equal(j.unrecorded, true)
  // Died during the second audit.
  j = saved({ status: 'done', changed: true, recheck: 'running' }, ['recheck'])
  await wf.auditFix(j, signal)
  assert.equal(j.fix.recheck, 'interrupted')
  assert.deepEqual(calls, [])
  // Died after the fix answer was saved: only the second audit is still due.
  j = saved({ status: 'running' }, ['recheck'])
  j.used = 3
  await wf.auditFix(j, signal)
  assert.deepEqual(calls, ['quality'])
  assert.equal(j.fix.status, 'done')
  assert.equal(j.fix.recheck, 'done')
  await wf.auditFix(j, signal)
  assert.deepEqual(calls, ['quality'])
})
test('review 1: an unrecorded disk change never passes the audit', async (t) => {
  const { c, dir, log } = setup(t, {
    full: true,
    verdicts: ['pass'],
    turn: (req) => {
      if (req.call.stage !== 'final') return null
      fs.writeFileSync(path.join(dir2(), 'app.py'), 'print(1)\n')
      fs.writeFileSync(path.join(dir2(), 'huge.py'), '# line\n'.repeat(60000))
      return { usage: { in: 1, out: 1 }, text: JSON.stringify({ summary: 's', answer: 'a', files: [] }) }
    },
  })
  function dir2() {
    return dir
  }
  const j = await finish(c, c.newRun({ request: LOW }))
  assert.equal(j.status, 'review', j.problem)
  assert.equal(j.unrecorded, true)
  assert.ok(log.find((x) => x.stage === 'quality').prompt.includes('unrecordedChanges'))
  assert.equal(j.quality.verdict, 'uncertain')
  assert.equal(j.quality.incomplete, true)
})
test('review 3: a fix written to disk and repeated in files still gets the second audit', async (t) => {
  const { c, log } = setup(t, {
    full: true,
    verdicts: ['revise', 'pass'],
    fix: (req, dir) => {
      fs.writeFileSync(path.join(dir, 'app.py'), 'print(2)\n')
      return {
        usage: { in: 1, out: 1 },
        text: JSON.stringify({ summary: 's', answer: 'a', files: [{ path: 'app.py', content: 'print(2)\n' }] }),
      }
    },
  })
  const j = await finish(c, c.newRun({ request: HIGH }))
  assert.deepEqual(stages(log), ['final', 'quality', 'fix', 'quality'])
  assert.equal(j.fix.recheck, 'done')
})
test('review 4: the office\'s own fix is not reported as an outside change', async (t) => {
  const { c } = setup(t, { full: true })
  const id = c.newRun({ request: LOW })
  await finish(c, id)
  const j = c.getJob(id)
  assert.equal(j.fix.changed, true)
  assert.equal(qualityVerdict(j), 'stale')
  assert.ok(!j.quality.stale)
})
test('rule 10: every new text has an English version', () => {
  assert.ok(english[titles.fix])
  assert.ok(english[RETRO_TEXT['audit-fix']])
  for (const text of [
    'Denetim bulgusunu düzeltiyor',
    'Denetim düzeltmesi yapılamadı.',
    'İkinci denetim yapılamadı.',
    'İkinci denetim yapılmadı · düzeltme önerisi henüz seçilmedi',
    'İkinci denetim için çağrı kalmadı · eski denetim güncel değil',
    'denetlenecek dosyalar isteğe tam sığdı',
  ])
    assert.ok(english[text], text)
})
