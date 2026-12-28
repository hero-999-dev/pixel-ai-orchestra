// docs/karar-PAO-63A.md: an instruction for a running job. Fake workers and a
// fake test runner only: no real model, no real test process.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import { office, fixture, finish, temp } from './helpers.mjs'
import { canTake, hasRoom, missed, uncovered, STEER_CHARS, noSpare, stepWrote } from '../lib/steer.mjs'
import { decideState } from '../lib/decide.mjs'
import { addAudit } from '../lib/leader.mjs'
import { preparePrompt } from '../lib/protocol.mjs'
import { auditSize } from '../lib/quality.mjs'
import english from '../lib/en.mjs'

const LOW = 'Yeni özellik ekle: sayaç'
const NOTE = 'talimat-kanarya: başlığı mavi yap'
const DECISION = 'Sayaç her zaman sıfırdan başlar ve elle değiştirilmez.'
const usage = { in: 500, out: 200 }
const reply = (o) => ({ usage, text: JSON.stringify(o) })

// `at` runs inside the call of that stage, before the fake model answers.
function setup(t, { verdicts = ['pass'], full = false, smart = true, set = {}, at = {}, fix, repair, tests, test: runner, folder } = {}) {
  const dir = temp(t),
    log = []
  fs.writeFileSync(path.join(dir, 'app.py'), 'print(0)\n')
  if (tests) fs.writeFileSync(path.join(dir, 'test_app.py'), '# local test')
  let audits = 0
  const seen = {}
  const c = office(t, {
    folder,
    turn: async (req) => {
      const stage = req.call.stage
      seen[stage] = (seen[stage] || 0) + 1
      req.id = [...c.tasks.keys()][0]
      log.push({ stage, prompt: req.prompt, agent: req.agent.id, steer: !!req.call.steer })
      await at[stage]?.(c, req, seen[stage])
      if (stage === 'quality') return reply({ verdict: verdicts[Math.min(audits++, verdicts.length - 1)], answer: 'bulgu', checks: ['kontrol'] })
      if (stage === 'repair' && repair) return repair()
      if (stage === 'final' || stage === 'fix') {
        if (stage === 'fix' && fix) {
          const own = await fix(req, dir, seen.fix)
          if (own) return own
        }
        const body = `print(${log.length})\n`
        if (req.reach === 'full') fs.writeFileSync(path.join(dir, 'app.py'), body)
        return reply({ summary: stage, answer: stage + '-cevap', projectNote: DECISION, files: req.reach === 'full' ? [] : [{ path: 'app.py', content: body }] })
      }
      return fixture(req)
    },
    test: async (d, spec) => (await runner?.(c, spec)) || { command: spec.command, at: Date.now(), code: 0, output: 'Ran 3 tests in 0.01s\nOK' },
  })
  c.add(dir)
  c.updateProject({ mode: 'live', smart, rules: { apiRouting: 'off', ...set } })
  if (full) c.settings({ reachAll: 'full' })
  return { c, dir, log }
}
const send = (c, id, text = NOTE) => c.command({ id, op: 'steer', text })
const once = (text = NOTE) => (c, req, n) => n === 1 && send(c, req.id, text)
const run = async (c, request) => {
  const j = await finish(c, c.newRun({ request }))
  return j
}
const stages = (log) => log.map((x) => x.stage)
const solo = 'Tek model kullan. ' + LOW

test('an instruction during the delivery is followed by one author step before the audit', async (t) => {
  const { c, log } = setup(t, { at: { final: once() } })
  const j = await run(c, LOW)
  assert.equal(j.status, 'review')
  assert.deepEqual(stages(log), ['final', 'fix', 'quality'])
  assert.ok(!log[0].prompt.includes('talimat-kanarya'))
  assert.ok(log[1].steer && log[1].prompt.includes('talimat-kanarya'))
  assert.ok(log[2].prompt.includes('talimat-kanarya'))
  assert.equal(log[1].agent, log[0].agent)
  assert.ok(j.answers['steer-1'])
  assert.equal(j.steered, 1)
  assert.equal(missed(j).length, 0)
  assert.equal(j.quality.superseded, undefined)
  assert.ok(j.used <= Math.max(j.rules.maxCalls, j.smart.ceiling))
})
test('an instruction before the delivery needs no extra call', async (t) => {
  const { c, log } = setup(t, { smart: false, set: { quality: false, maxCalls: 20 }, at: { plan: once() } })
  const j = await run(c, LOW)
  assert.equal(j.status, 'review')
  assert.ok(stages(log).includes('plan'))
  assert.ok(log.find((x) => x.stage === 'final').prompt.includes('talimat-kanarya'))
  assert.ok(!log.some((x) => x.steer))
  assert.equal(j.steered, 1)
})
test('without a spare call the job ends with a warning that must be read', async (t) => {
  const { c, log } = setup(t, { set: { maxCalls: 2 }, at: { final: once() } })
  const id = c.newRun({ request: LOW })
  const j = await finish(c, id)
  assert.equal(j.status, 'review')
  assert.ok(!log.some((x) => x.steer), stages(log).join())
  assert.equal(missed(j).length, 1)
  assert.equal(decideState(j), 'warn')
  assert.ok(j.events.some((e) => e.type === 'warning' && e.text.includes('talimat-kanarya')))
  assert.throws(() => c.command({ id, op: 'accept' }))
  c.command({ id, op: 'accept', acknowledge: true })
  assert.equal(c.getJob(id).status, 'done')
})
test('an instruction during a passing audit gets the one fix and is never called checked while it is not', async (t) => {
  for (const same of [false, true]) {
    const { c, log } = setup(t, {
      at: { quality: once() },
      fix: same ? () => reply({ summary: 'zaten var', answer: 'aynı', files: [] }) : undefined,
    })
    const j = await run(c, LOW)
    assert.equal(j.status, 'review')
    assert.equal(stages(log).filter((s) => s === 'fix').length, 1, stages(log).join())
    assert.ok(!log.some((x) => x.steer))
    assert.equal(j.steered, 1)
    if (!j.quality.superseded) assert.equal(j.quality.told, 1)
  }
})
test('two instructions share one step', async (t) => {
  const { c, log } = setup(t, { at: { final: (c, req) => (send(c, req.id), send(c, req.id, 'ikinci-kanarya')) } })
  const j = await run(c, LOW)
  assert.equal(log.filter((x) => x.steer).length, 1)
  assert.ok(log.find((x) => x.steer).prompt.includes('ikinci-kanarya'))
  assert.equal(j.steered, 2)
})
test('an instruction during the extra step never loops past the call limit', async (t) => {
  let n = 0
  const { c } = setup(t, { at: { final: once(), fix: (c, req) => n++ < 3 && send(c, req.id, 'yeni ' + n) } })
  const j = await run(c, LOW)
  assert.equal(j.status, 'review')
  assert.ok(j.used <= Math.max(j.rules.maxCalls, j.smart.ceiling))
  assert.equal(j.steers.length - (j.steered || 0), missed(j).length)
})
test('PAO-73A: a step or a test repair after the delivery drops the proposed note', async (t) => {
  const noted = async (c) => finish(c, c.newRun({ request: LOW, suggestNote: true }))
  const plain = await noted(setup(t).c)
  assert.equal(plain.final.projectNote, DECISION)
  const steered = await noted(setup(t, { at: { final: once() } }).c)
  assert.equal(steered.steered, 1)
  assert.equal(steered.final.projectNote, undefined)
  let runs = 0
  const { c, log } = setup(t, {
    full: true,
    tests: true,
    set: { autoTest: true, maxCalls: 8 },
    test: () => (++runs === 1 ? { command: 'python -m unittest', at: Date.now(), code: 1, output: 'Ran 3 tests in 0.01s\nFAILED (failures=1)' } : null),
    repair: () => reply({ summary: 'onarım', answer: 'onarıldı', files: [] }),
  })
  const repaired = await noted(c)
  assert.ok(stages(log).includes('repair'), stages(log).join())
  assert.equal(repaired.checks.repaired, true)
  assert.equal(repaired.final.projectNote, undefined)
})
test('full access: the step writes to disk and the audit sees the last version', async (t) => {
  const { c, dir, log } = setup(t, { full: true, at: { final: once() } })
  const j = await run(c, LOW)
  assert.equal(j.status, 'review')
  assert.equal(j.steered, 1)
  const last = j.files.filter((f) => f.applied).at(-1)
  assert.equal(last.key, 'steer-1')
  assert.equal(fs.readFileSync(path.join(dir, 'app.py'), 'utf8'), last.content)
  assert.equal(stages(log).at(-1), 'quality')
})
test('an instruction during the automatic test is followed and tested again', async (t) => {
  let runs = 0
  const { c, log } = setup(t, {
    full: true,
    tests: true,
    set: { autoTest: true },
    test: (c) => {
      if (runs++ === 0) send(c, [...c.tasks.keys()][0])
    },
  })
  const j = await run(c, LOW)
  assert.equal(j.steered, 1)
  assert.ok(runs >= 2)
  assert.ok(log.some((x) => x.steer))
})
test('a failed step ends as a warning, not as a failed job', async (t) => {
  const { c } = setup(t, { at: { final: once() }, fix: () => ({ usage, text: 'bozuk' }) })
  const j = await run(c, LOW)
  assert.equal(j.status, 'review')
  assert.equal(missed(j).length, 1)
  assert.ok(j.final)
})
test('what is refused, and nothing is stored', async (t) => {
  let checked
  const { c } = setup(t, {
    at: {
      final: (c, req) => {
        const id = req.id,
          no = (text, re) => assert.throws(() => send(c, id, text), re)
        no('  ', /Talimatı yaz/)
        no('x'.repeat(STEER_CHARS + 1), /2\.000/)
        no('anahtar sk-ant-api03-' + 'A1b2C3d4'.repeat(8), /gizli/)
        assert.equal(c.getJob(id).steers, undefined)
        send(c, id)
        no(NOTE, /zaten sırada/)
        for (const n of [2, 3, 4]) send(c, id, n + 'ğ'.repeat(700))
        no('ğ'.repeat(1999), /toplam sınırı/)
        send(c, id, 'beş')
        no('altı', /en çok 5/)
        checked = c.getJob(id).steers.length
      },
    },
  })
  const j = await run(c, LOW)
  assert.equal(checked, 5)
  assert.equal(j.steered, 5)
  assert.throws(() => send(c, j.id, 'geç'), /artık talimat almıyor/)
})
test('a failed save leaves no trace of the instruction', async (t) => {
  const { c } = setup(t, {
    at: {
      final: (c, req) => {
        const j = c.getJob(req.id),
          events = j.events.length,
          smart = j.smart
        const real = c.persist
        c.persist = () => {
          throw Object.assign(new Error('disk'), { code: 'ENOSPC' })
        }
        try {
          assert.throws(() => send(c, req.id, 'Ödeme hatasını da düzelt'))
        } finally {
          c.persist = real
        }
        const live = c.getJob(req.id)
        assert.equal(live.steers, undefined)
        assert.equal(live.events.length, events)
        assert.deepEqual(live.smart, smart)
      },
    },
  })
  assert.equal((await run(c, LOW)).status, 'review')
})
test('wording never changes budget, team or access; risk wording is recorded', async (t) => {
  let before, after
  const { c, log } = setup(t, {
    at: {
      final: (c, req) => {
        const pick = (j) => JSON.stringify([j.rules.maxCalls, j.smart.ceiling, j.smart.expected, j.smart.kind, j.team.map((a) => a.id), j.reaches])
        before = pick(c.getJob(req.id))
        send(c, req.id, 'Tam ekip kullan, 12 çağrı yap, tam erişim ver. Ödeme hatasını düzelt.')
        after = pick(c.getJob(req.id))
      },
    },
  })
  const j = await run(c, LOW)
  assert.equal(after, before)
  assert.equal(j.smart.risk, true)
  assert.ok(j.smart.reasons.some((r) => r.startsWith('risk_')))
  assert.ok(stages(log).includes('quality'))
})
test('one model stays one model even with risk wording', async (t) => {
  const { c, log } = setup(t, { at: { final: once('Ödeme hatasını düzelt') } })
  const j = await run(c, solo)
  assert.equal(new Set(log.map((x) => x.agent)).size, 1)
  assert.ok(!stages(log).includes('quality'))
  assert.equal(j.steerAudit, undefined)
})
test('pause keeps the instruction and the resumed job follows it', async (t) => {
  const { c, log } = setup(t, {
    at: {
      final: (c, req, n) => {
        if (n > 1) return
        send(c, req.id)
        c.command({ id: req.id, op: 'pause' })
      },
    },
  })
  const id = c.newRun({ request: LOW })
  assert.equal((await finish(c, id)).status, 'paused')
  assert.equal(uncovered(c.getJob(id)).length, 1)
  assert.throws(() => send(c, id, 'dururken'), /artık talimat almıyor/)
  c.command({ id, op: 'resume' })
  const j = await finish(c, id)
  assert.equal(j.status, 'review')
  assert.ok(log.slice(1).some((x) => x.prompt.includes('talimat-kanarya')))
  assert.equal(j.steered, 1)
})
test('the pure rules and the public record', () => {
  const j = { status: 'running', mode: 'live', stage: 'final', used: 1, rules: { maxCalls: 3, quality: true }, smart: { kind: 'pair' }, steers: [{ text: 'a' }] }
  assert.equal(canTake(j), true)
  for (const x of [{ direct: true }, { mode: 'fixture' }, { consoleSeat: 'a' }, { qualityPending: true }, { fix: {} }, { quality: {} }, { status: 'paused' }])
    assert.equal(canTake({ ...j, ...x }), false, JSON.stringify(x))
  assert.equal(hasRoom(j), true)
  assert.equal(hasRoom({ ...j, used: 2 }), false)
  assert.equal(hasRoom({ ...j, used: 2, steerAudit: true }), true)
  assert.equal(missed({ ...j, status: 'review' }).length, 1)
  assert.equal(missed(j).length, 0)
})
test('every new text has an English version', () => {
  const files = ['lib/controller.mjs', 'lib/workflow.mjs', 'lib/notice.mjs', 'renderer/chat.jsx', 'renderer/overlays.jsx']
  for (const f of files)
    for (const [, key] of fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8').matchAll(/tx\('([^']*[Tt]alimat[^']*)'\)/g))
      assert.ok(english[key], f + ': ' + key)
})

// The review of 25 December 2026 (docs/karar-PAO-63A.md, "Denetim sonrası").
test('rule 7: a step that wrote after a failed test repair is tested again', async (t) => {
  let runs = 0
  const { c, log } = setup(t, {
    full: true,
    tests: true,
    set: { autoTest: true, maxCalls: 8 },
    at: { repair: once() },
    test: () => (++runs === 1 ? { command: 'python -m unittest', at: Date.now(), code: 1, output: 'Ran 3 tests in 0.01s\nFAILED (failures=1)' } : null),
    repair: () => ({ usage, text: 'bozuk' }),
  })
  const j = await run(c, LOW)
  assert.ok(stages(log).includes('repair'), stages(log).join())
  assert.ok(log.some((x) => x.steer), stages(log).join())
  assert.equal(runs, 2)
  assert.equal(j.test.code, 0)
  assert.notEqual(j.test.stale, true)
  assert.equal(j.checkSteps.retested, true)
})
test('a "one model" job with a required audit takes no instruction during it', async (t) => {
  let refused
  const { c } = setup(t, {
    at: {
      quality: (c, req) => {
        refused = 0
        assert.throws(() => send(c, req.id), /artık talimat almıyor/)
        refused = 1
      },
    },
  })
  const j = await run(c, 'Tek model kullan. Ödeme hatasını düzelt: app.py')
  assert.equal(refused, 1)
  assert.equal(j.steers, undefined)
  assert.equal(j.quality.superseded, undefined)
})
test('an audit the plan needs is no longer given up for an instruction', () => {
  const job = { used: 4, steerAudit: true, rules: { maxCalls: 5, quality: true }, smart: { kind: 'solo', expected: 1, ceiling: 5, reasons: [] } }
  assert.equal(hasRoom(job), true)
  addAudit(job, 5)
  assert.equal(job.steerAudit, undefined)
  assert.equal(hasRoom(job), false)
})
test('a crash during a writing step makes the test due again', () => {
  const j = { test: { code: 0 }, checks: { status: 'passed', proof: 'x' }, checkSteps: { tested: true } }
  stepWrote(j)
  assert.deepEqual(j, { test: { code: 0, stale: true }, checks: { status: 'stale' } })
  const repaired = { checkSteps: { tested: true, fixed: true, retested: true } }
  stepWrote(repaired)
  assert.deepEqual(repaired.checkSteps, { tested: true, fixed: true, retested: false })
  stepWrote({})
})
test('reopened after a crash in a full-access step, the old test does not count', async (t) => {
  const live = path.join(temp(t), 'live'),
    copy = path.join(temp(t), 'copy')
  let runs = 0
  const { c } = setup(t, {
    folder: live,
    full: true,
    tests: true,
    set: { autoTest: true },
    test: (c) => {
      if (runs++ === 0) send(c, [...c.tasks.keys()][0])
    },
    fix: (req) => {
      if (req.call.steer) fs.cpSync(live, copy, { recursive: true })
    },
  })
  const j = await run(c, LOW)
  const again = office(t, { folder: copy }).getJob(j.id)
  assert.equal(again.status, 'paused')
  assert.equal(again.unrecorded, true)
  assert.equal(again.test.stale, true)
  assert.equal(again.checkSteps, undefined)
  assert.equal(uncovered(again).length, 1)
})
test('a step whose booking could not be saved stays due', async (t) => {
  let failed = false
  const { c, log } = setup(t, {
    at: {
      final: (c, req) => {
        send(c, req.id)
        const real = c.persist
        c.persist = function (j, ...rest) {
          if (!failed && j?.steerTried) {
            failed = true
            throw Object.assign(new Error('disk'), { code: 'ENOSPC' })
          }
          return real.call(this, j, ...rest)
        }
      },
    },
  })
  const id = c.newRun({ request: LOW })
  const first = await finish(c, id)
  assert.ok(failed)
  assert.ok(!log.some((x) => x.steer))
  assert.equal(first.steerTried || 0, 0, first.status)
  c.command({ id, op: 'resume' })
  const j = await finish(c, id)
  assert.equal(log.filter((x) => x.steer).length, 1, stages(log).join())
  assert.equal(j.steered, 1)
})
test('no spare call is said before sending, also during the audit and the extra step', () => {
  const j = { stage: 'quality', used: 2, rules: { maxCalls: 2, quality: true }, smart: { ceiling: 2 } }
  assert.equal(noSpare(j), true)
  assert.equal(noSpare({ ...j, smart: { ceiling: 3 } }), false)
  assert.equal(noSpare({ ...j, stage: 'fix', smart: { ceiling: 3 } }), true)
  assert.equal(noSpare({ ...j, stage: 'final', smart: { ceiling: 4 } }), false)
  assert.equal(noSpare({ ...j, stage: 'plan' }), false)
})
test('prompts: untouched without instructions, true and complete with them', async (t) => {
  const { c } = setup(t, { at: { final: once() } })
  const j = structuredClone(await run(c, LOW))
  const seat = j.team.find((a) => a.id === j.final.agent)
  const steer = { stage: 'fix', steer: true }
  const text = (job, call) => {
    const made = preparePrompt(job, call, seat)
    return typeof made === 'string' ? made : made.text
  }
  const plain = { ...j, steers: undefined, steered: undefined, answers: { final: j.answers.final } }
  for (const call of [{ stage: 'final' }, { stage: 'quality' }, { stage: 'fix' }]) {
    const out = text(plain, call)
    assert.ok(!/ownerInstructions|owner added/.test(out), call.stage)
    assert.equal(out, text({ ...plain, steers: [] }, call))
    assert.ok(text(j, call).includes(NOTE), call.stage)
  }
  const bare = { ...j, files: [] }
  assert.ok(!/return the delivery unchanged|rejected findings/i.test(text(bare, steer)))
  assert.match(text(bare, steer), /instructions applied/)
  assert.match(text({ ...bare, quality: { verdict: 'pass' } }, { stage: 'fix' }), /did not ask for changes/)
  assert.match(text({ ...bare, quality: { verdict: 'revise' } }, { stage: 'fix' }), /auditor asked for changes/)
  // The auditor reads the step's own note even when that step offered no file.
  const said = { ...j, files: j.files.filter((f) => f.key !== 'steer-1'), answers: { ...j.answers, 'steer-1': { answer: 'adim-notu', summary: 's' } } }
  assert.ok(text(said, { stage: 'quality' }).includes('adim-notu'))
  assert.equal(auditSize(said) - auditSize({ ...said, answers: { final: j.answers.final } }), 'adim-notu'.length)
  // Paid side calls that do other work never carry instructions.
  for (const call of [{ stage: 'fix', syntax: [{ path: 'app.py', line: 1, message: 'x' }] }, { stage: 'lead', seats: [] }]) {
    let out = ''
    try {
      out = text(j, call)
    } catch (e) {
      if (call.stage !== 'lead') throw e
    }
    assert.ok(!out.includes(NOTE), call.stage)
  }
})
test('bulk approval leaves a missed instruction to the owner', async (t) => {
  const { c } = setup(t, { set: { maxCalls: 2 }, at: { final: once() } })
  const j = await run(c, LOW)
  assert.equal(missed(j).length, 1)
  assert.notEqual(decideState(j), 'ready')
})

test('the screen: button, box and instruction state in both languages', async (t) => {
  const dir = temp(t),
    stub = path.join(dir, 'stage-stub.mjs')
  fs.writeFileSync(
    stub,
    'export const tones = Array.from({ length: 12 }, () => "#64d5af"); export function paintPortrait() {} export function paintTerminal() {} export function pixelStack() { return [] } export class PixelStage { dispose() {} }\n',
  )
  const root = fileURLToPath(new URL('../', import.meta.url))
  const source = `import { renderToStaticMarkup } from 'react-dom/server'
import { AppContext } from './renderer/common.jsx'
import { Message, RunActions, SteerBox } from './renderer/chat.jsx'
import { setLanguage } from './lib/i18n.mjs'
const views = { Message, RunActions, SteerBox }
export function draw(name, value, props, ui) { setLanguage(ui); const View = views[name]; return renderToStaticMarkup(<AppContext.Provider value={value}><View {...props} /></AppContext.Provider>) }
`
  const out = path.join(dir, 'views.cjs')
  buildSync({
    stdin: { contents: source, resolveDir: root, loader: 'jsx' },
    outfile: out,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    nodePaths: [path.join(root, 'node_modules'), path.join(root, '../../node_modules')],
    loader: { '.png': 'dataurl', '.woff2': 'dataurl', '.css': 'empty' },
    alias: { 'pomo-stage': stub },
    logLevel: 'silent',
  })
  const { draw } = createRequire(import.meta.url)(out)
  const j = {
    id: 'j', status: 'running', mode: 'live', stage: 'final', used: 1, team: [], events: [], files: [], context: [], attachments: [], inflight: {},
    rules: { maxCalls: 3, quality: true }, smart: { kind: 'pair', ceiling: 3 }, steers: [{ id: 'a', text: '<b>mavi</b>' }], request: LOW, title: LOW,
  }
  const value = (x = {}) => ({ j: { ...j, ...x }, p: { id: 'p', rules: {}, team: [] }, s: { roster: [], limits: {}, simulated: {}, general: {}, jobs: [] }, drafts: new Map([['steer|j', { text: 'taslak' }]]), now: 1, open() {}, act() {}, api() {}, safe() {}, choose() {}, toast() {} })
  const event = { type: 'steer', text: '<b>mavi</b>', steer: 1, at: 1 }
  assert.match(draw('RunActions', value(), {}, 'tr'), /Talimat ekle/)
  assert.match(draw('RunActions', value(), {}, 'en'), /Add instruction/)
  assert.doesNotMatch(draw('RunActions', value({ quality: { verdict: 'pass' } }), {}, 'tr'), /Talimat ekle/)
  assert.match(draw('RunActions', value({ stage: 'fix', inflight: { 'steer-1': { agent: 'x' } } }), {}, 'tr'), /Talimat adımı/)
  assert.match(draw('SteerBox', value(), {}, 'tr'), /taslak[\s\S]*sonraki adım görür/)
  assert.match(draw('SteerBox', value({ used: 2 }), {}, 'tr'), /boş çağrı yok/)
  assert.match(draw('Message', value({ status: 'running', qualityPending: true }), { m: event }, 'tr'), /Karşılanmadı/)
  assert.match(draw('SteerBox', value({ status: 'review' }), {}, 'en'), /no longer takes instructions/)
  assert.match(draw('Message', value(), { m: event }, 'tr'), /&lt;b&gt;mavi&lt;\/b&gt;[\s\S]*Sırada/)
  assert.match(draw('Message', value({ steered: 1 }), { m: event }, 'en'), /Given to a step/)
  assert.match(draw('Message', value({ status: 'done' }), { m: event }, 'tr'), /Karşılanmadı/)
})
