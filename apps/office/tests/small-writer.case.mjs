// docs/karar-PAO-49A.md: GLM writes a small job and Sonnet audits it first. Fake
// workers only: no real model and no real CLI is called.
import { assessTask } from '../lib/scope.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { agent, office, fixture, finish, temp, opts, testImage } from './helpers.mjs'
import { rules, normalizeRules } from '../lib/catalog.mjs'
import { OfficeError, rank, reserve } from '../lib/capacity.mjs'
import { Workflow, createJob } from '../lib/workflow.mjs'
import {
  smallRequest,
  smallWork,
  planSmallWriter,
  namedFiles,
  SMALL_REQUEST,
  SMALL_TARGET,
} from '../lib/small-writer.mjs'
import { soleAuthor } from '../lib/quality.mjs'
import { tierReasons } from '../lib/tiers.mjs'
import { setLanguage } from '../lib/i18n.mjs'
import { localScope } from '../lib/smart.mjs'
import english from '../lib/en.mjs'
import { forecast } from '../lib/forecast.mjs'

const WRITER = 'Küçük iş · GLM yazar'
const AUDITOR = 'Küçük iş · Sonnet denetler'
const TEAM = ['opus', 'carbon', 'vibeGlm', 'mistral', 'sonnet']
const SMALL = 'app.py içindeki sayaç rengini mavi yap'

function folder(t, files = { 'app.py': 'print(0)\n' }) {
  const dir = temp(t)
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
    fs.writeFileSync(path.join(dir, name), content)
  }
  return dir
}

// ---------- rule 1: the request and the target ----------
test('rule 1: 1,200 characters are small, 1,201 are not', (t) => {
  assert.equal(SMALL_REQUEST, 1200)
  const dir = folder(t)
  const at = (n) => smallRequest({ request: 'app.py '.padEnd(n, 'x') }, dir)
  assert.equal(at(1200), true)
  assert.equal(at(1201), false)
})

test('rule 1: a target of 16,000 bytes is small, 16,001 is not, and bytes are counted', (t) => {
  assert.equal(SMALL_TARGET, 16000)
  const dir = folder(t, { 'a.py': 'x'.repeat(16000), 'b.py': 'x'.repeat(16001), 'c.py': 'ş'.repeat(8001) })
  assert.equal(smallRequest({ request: 'düzelt a.py' }, dir), true)
  assert.equal(smallRequest({ request: 'düzelt b.py' }, dir), false)
  assert.equal(smallRequest({ request: 'düzelt c.py' }, dir), false)
})

test('rule 1: exactly one named file; zero or two are not small', (t) => {
  const dir = folder(t, { 'src/app.py': 'a', 'src/b.py': 'b', 'x/same.py': '1', 'y/same.py': '2' })
  const ok = (request) => smallRequest({ request }, dir)
  assert.equal(ok('sayaç ekle'), false)
  assert.equal(ok('src/app.py düzelt'), true)
  assert.equal(ok('app.py düzelt, sonra src/app.py dosyasını kontrol et'), true)
  assert.equal(ok('src/app.py ve src/b.py düzelt'), false)
  assert.equal(ok('yeni.py oluştur'), true, 'a new file')
  assert.equal(ok('same.py düzelt'), false, 'which one?')
  assert.equal(ok("app.py'de 12. satır; app.py:12"), true)
  // Pasted code is part of the request.
  assert.equal(ok("app.py düzelt:\nimport x from './other.mjs'"), false)
  assert.equal(ok('app.py düzelt, Node.js ile res.json(x) kullan'), true)
})

test('rule 1: a file and its own test are one target', (t) => {
  const big = 'x'.repeat(16001)
  const dir = folder(t, {
    'x.mjs': 'a',
    'x.test.mjs': 'b',
    'y.mjs': 'c',
    'big.mjs': big,
    'big.test.mjs': 'd',
    'lib/z.mjs': 'e',
    'tests/z.test.mjs': 'f',
    'other/z.test.mjs': 'g',
  })
  const ok = (request) => smallRequest({ request }, dir)
  assert.equal(ok('x.mjs ve x.test.mjs'), true)
  assert.equal(ok('x.test.mjs düzelt'), true)
  assert.equal(ok('y.mjs ve x.test.mjs'), false)
  assert.equal(ok('lib/z.mjs ve tests/z.test.mjs'), true)
  assert.equal(ok('lib/z.mjs ve other/z.test.mjs'), false)
  assert.equal(ok('big.test.mjs düzelt'), false, 'the tested source counts')
})

test('rule 1: outside, private, unreadable or doubtful means not small', (t) => {
  const dir = folder(t, { 'app.py': 'a', 'dir.py/x.txt': 'b' })
  const ok = (request, extra) => smallRequest({ request, ...extra }, dir)
  for (const request of [
    '../app.py düzelt',
    '~/app.py düzelt',
    'C:/Windows/app.py düzelt',
    '/etc/app.py düzelt',
    'https://a.b/app.py düzelt',
    '.env düzelt',
    '*.py düzelt',
    'a.mjs/b.mjs düzelt',
    '"my app.py" düzelt',
    'Dockerfile ve app.py',
    'dir.py düzelt',
    'app.py dosyasını ../other klasörüne kopyala',
  ])
    assert.equal(ok(request), false, request)
  assert.equal(ok('app.py'), true)
  assert.equal(ok('app.py', { sources: 1 }), false)
  assert.equal(ok('app.py', { follows: true }), false)
  assert.equal(smallRequest({ request: 'app.py' }, ''), false)
  assert.equal(smallRequest({ request: 'app.py' }, path.join(dir, 'missing')), false)
  assert.deepEqual(namedFiles('.mjs dosyaları'), [])
})

// ---------- rules 1, 2, 5 and 8: the job ----------
function made(t, extra = {}) {
  const { project, team = TEAM, ...rest } = extra
  const dir = folder(t)
  return createJob({
    project: { id: 'p', name: 'p', dir, smart: true, ...project },
    mode: 'live',
    boss: 'opus',
    team: team.map(agent),
    request: SMALL,
    askLeader: false,
    ...rest,
    rules: { ...rules, ...extra.rules },
  })
}
test("rules 1, 2 and 8: what keeps today's writer", (t) => {
  const yes = made(t)
  assert.equal(yes.smart.kind, 'solo')
  assert.deepEqual(yes.smallWriter, { cap: normalizeRules(rules).maxCalls })
  for (const [name, extra] of Object.entries({
    demo: { mode: 'demo' },
    'not smart': { project: { smart: false } },
    'single seat chat': { project: { direct: true, smart: false } },
    'no folder': { project: { dir: '' } },
    risk: { request: 'app.py içindeki ödeme ve parola güvenlik açığını düzelt' },
    image: { attachments: [{ name: 'a.png' }] },
    'selected source': { context: [{ name: 'a.txt', text: 'a' }] },
    revision: { revision: true },
    continuation: { previous: { request: 'x', answer: 'y', files: [] } },
    'plan approval': { rules: { reviewPlan: true } },
    'one model': { request: 'Tek model kullan. ' + SMALL },
    'full team': { request: 'Tüm ekip çalışsın. ' + SMALL },
    'setting off': { rules: { smallWriter: false } },
    'no handoff': { rules: { autoHandoff: false } },
    'benchmarks off': { rules: { benchmarks: false } },
    'no room for the audit': { rules: { maxCalls: 2 } },
    'nobody else': { team: ['vibeGlm'], boss: 'vibeGlm' },
  }))
    assert.equal(made(t, extra).smallWriter, undefined, name)
})

test("rule 2: branches and votes asked for keep today's writer", (t) => {
  const j = made(t)
  assert.equal(smallWork(j, 24), true)
  for (const smart of [
    { requestedParts: 2 },
    { requestedVoters: 3 },
    { work: 'docs' },
    { kind: 'squad' },
    { reasons: ['parallel_work'] },
  ])
    assert.equal(smallWork({ ...j, smart: { ...j.smart, ...smart } }, 24), false, JSON.stringify(smart))
})

test('rule 2: an independent check does not turn it off', (t) => {
  const j = made(t, { request: 'Bağımsız kontrol ile ' + SMALL })
  assert.equal(j.smart.kind, 'pair')
  assert.ok(j.smallWriter)
})

test('rule 8: a boolean, on by default, also for an old project', () => {
  assert.equal(rules.smallWriter, true)
  const { smallWriter, ...old } = rules
  assert.equal(smallWriter, true)
  assert.equal(normalizeRules(old).smallWriter, true)
  assert.equal(normalizeRules({ ...rules, smallWriter: false }).smallWriter, false)
})

// ---------- rules 3 and 5: right before the delivery ----------
const plan = (t, change = () => {}, extra) => {
  const j = made(t, extra),
    ctx = opts()
  change(j, ctx)
  return { ok: planSmallWriter({ ...ctx, rules: j.rules }, j), j }
}
test('rule 3: GLM missing, disabled, not ready or only on a paid API', (t) => {
  assert.equal(plan(t).ok, true)
  for (const [name, change, extra] of [
    ['missing', undefined, { team: ['opus', 'carbon', 'sonnet'] }],
    ['disabled', (j) => (j.team.find((a) => a.id === 'vibeGlm').enabled = false)],
    ['not ready', (j, ctx) => (ctx.connections.mistral.ready = false)],
    ['pool off', (j) => (j.poolsOff.mistral = 'x')],
    ['seat off', (j) => (j.unavailable.vibeGlm = 'x')],
    [
      'paid only',
      (j, ctx) => {
        ctx.policies = { glmApi: { useApi: true, budget: 100, inputRate: 0.01, outputRate: 0.01 } }
        j.team.find((a) => a.id === 'apiGLM').model = 'glm-5-3'
      },
      { team: ['opus', 'carbon', 'apiGLM'] },
    ],
  ]) {
    const { ok, j } = plan(t, change, extra)
    assert.equal(ok, false, name)
    assert.equal(j.smart.kind, 'solo', name + ' gains no audit')
  }
})

test("rule 5: a solo job gains its audit, never above the project's ceiling", (t) => {
  const before = made(t),
    { j } = plan(t)
  assert.equal(j.smart.kind, 'pair')
  assert.equal(j.rules.pair && j.rules.quality, true)
  assert.equal(j.smart.expected, before.smart.expected + 1)
  assert.equal(j.rules.maxCalls, before.rules.maxCalls + 1)
  const three = plan(t, undefined, { rules: { maxCalls: 3 } })
  assert.equal(three.ok, true)
  assert.equal(three.j.rules.maxCalls, 3)
  // The owner's extra stays; used calls leave no room.
  assert.equal(plan(t, (x) => (x.rules.maxCalls = 30)).j.rules.maxCalls, 30)
  const spent = plan(t, (x) => (x.used = x.rules.maxCalls))
  assert.equal(spent.ok, false)
  assert.equal(spent.j.smart.kind, 'solo')
})

// ---------- rules 6 and 7: the auditor ----------
const file = (from, extra = {}) => ({ id: from, name: 'app.py', from, content: 'x', diff: '', ...extra })
function delivered(extra = {}) {
  const by = extra.by || 'vibeGlm'
  const team = (extra.team || TEAM).map(agent)
  const { model, pool } = team.find((a) => a.id === by)
  return {
    id: 'j',
    projectId: 'p',
    projectName: 'p',
    mode: 'live',
    request: 'check',
    boss: 'opus',
    language: 'tr',
    attachments: [],
    context: [],
    parts: [],
    answers: {},
    inflight: {},
    handoffs: {},
    unavailable: {},
    poolsOff: {},
    events: [],
    used: 1,
    smart: { kind: 'pair', risk: false, reasons: [] },
    files: [file(by)],
    final: { agent: by, answer: 'done', sourceModel: pool + '|' + model },
    smallWriter: { cap: 24, agent: 'vibeGlm' },
    ...extra,
    rules: { ...rules, strict: false },
    team,
  }
}
function audit(j, { ctx = opts(), manual, tried = [] } = {}) {
  const wf = new Workflow({ context: () => ctx, save: () => {} })
  const source = wf.auditSource(j, manual),
    full = wf.ctx(j)
  const { call } = wf.choose(full, j, 'quality', source, tried)
  const pick = rank(full, j, call).find((x) => x.q.ready)?.agent.id
  return { source, call, pick, why: pick && reserve(full, structuredClone(j), call).why }
}
test("rule 6: Sonnet audits what GLM wrote, otherwise today's score", () => {
  const got = audit(delivered())
  assert.equal(got.pick, 'sonnet')
  assert.equal(got.source.small, false)
  const plain = audit(delivered({ smallWriter: undefined, cut: { key: 'x' } }))
  assert.equal(got.why.includes(AUDITOR), plain.pick !== 'sonnet', 'named only when moved ahead')
  const without = ['opus', 'carbon', 'vibeGlm', 'mistral']
  const none = audit(delivered({ team: without }))
  assert.equal(none.pick, audit(delivered({ team: without, smallWriter: undefined, cut: { key: 'x' } })).pick)
  assert.ok(!none.why.includes('Küçük iş'))
})

test("rule 6: the manager took over, so PAO-47A applies; the owner's pick stays", () => {
  const taken = audit(delivered({ by: 'opus' }))
  assert.equal(taken.source.sonnet, false)
  assert.equal(taken.source.small, true)
  assert.ok(['vibeGlm', 'mistral'].includes(taken.pick))
  const manual = audit(delivered(), { manual: { id: 'carbon' } })
  assert.equal(manual.pick, 'carbon')
  assert.equal(manual.source.sonnet, false)
})

test('rule 7: the model that wrote every file is no automatic auditor', () => {
  const team = ['opus', 'mistral']
  const all = delivered({ by: 'opus', team, smallWriter: undefined, files: [file('mistral')] })
  assert.equal(audit(all).pick, undefined)
  assert.equal(audit(all, { manual: { id: 'mistral' } }).pick, 'mistral')
  const half = { ...all, files: [file('mistral'), file('opus', { name: 'b.py' })] }
  assert.equal(audit(half).pick, 'mistral')
  for (const files of [[], [file('owner')], [file('mistral', { editedFrom: 'mistral' })]]) {
    assert.equal(soleAuthor({ ...all, files }), null)
    assert.equal(audit({ ...all, files }).pick, 'mistral')
  }
  // The same model on another connection is the same author.
  const hosted = delivered({
    by: 'opus',
    team: ['opus', 'sonnet', 'googleSonnet'],
    smallWriter: undefined,
    files: [file('sonnet')],
  })
  assert.equal(audit(hosted).pick, undefined)
})

// ---------- whole jobs ----------
function setup(t, { fail = {}, onTurn, lead, verdicts = ['pass'], team = TEAM, project = {}, ...options } = {}) {
  const dir = folder(t),
    log = []
  let audits = 0
  const c = office(t, {
    ...options,
    turn: async (req) => {
      const { stage } = req.call
      log.push({ stage, id: req.agent.id })
      onTurn?.(req.agent.id, c)
      if (fail[req.agent.id] && stage === 'final') throw new OfficeError(fail[req.agent.id], 'down')
      const usage = { in: 500, out: 200 }
      if (stage === 'lead') {
        if (!lead) throw new OfficeError('timeout', 'down')
        return { usage, text: JSON.stringify({ author: '', reviewer: '', brief: 'b', why: 'w', ...lead }) }
      }
      if (stage === 'quality')
        return {
          usage,
          text: JSON.stringify({
            verdict: verdicts[Math.min(audits++, verdicts.length - 1)],
            answer: 'finding',
            checks: ['c'],
          }),
        }
      if (stage === 'final' || stage === 'fix')
        return {
          usage,
          text: JSON.stringify({ summary: 's', answer: stage, files: [{ path: 'app.py', content: '# ' + stage }] }),
        }
      return fixture(req)
    },
  })
  c.add(dir)
  c.updateProject({
    mode: 'live',
    smart: true,
    members: team,
    boss: 'opus',
    ...project,
    rules: { apiRouting: 'off', ...project.rules },
  })
  return {
    c,
    dir,
    log,
    run: async (o = {}) => finish(c, c.newRun({ request: SMALL, ...o })),
    by: (stage) => log.filter((x) => x.stage === stage).map((x) => x.id),
  }
}
const why = (j, stage) => j.events.filter((e) => e.type === 'route' && e.stage === stage).map((e) => e.why)

test('a whole small job: GLM writes, Sonnet audits, both say why', async (t) => {
  const s = setup(t),
    j = await s.run()
  assert.equal(j.status, 'review', j.problem)
  assert.deepEqual(
    s.log.map((x) => x.stage + ':' + x.id),
    ['final:vibeGlm', 'quality:sonnet'],
  )
  assert.ok(why(j, 'final')[0].endsWith(WRITER), why(j, 'final')[0])
  assert.equal(j.smart.kind, 'pair')
  assert.equal(j.quality.verdict, 'pass')
})

test('rules 1, 2 and 8: whole jobs that keep the manager', async (t) => {
  for (const [name, options, o] of [
    ['off', { project: { rules: { smallWriter: false } } }],
    ['image', {}, { photos: [testImage] }],
    ['no file named', {}, { request: 'yeni özellik ekle: sayaç' }],
  ]) {
    const s = setup(t, options),
      j = await s.run(o)
    assert.equal(s.by('final')[0], 'opus', name)
    assert.ok(!why(j, 'final')[0].includes(WRITER), name)
  }
})

test('rule 2: the leader reads first; only its "normal" or its silence leaves GLM the job', async (t) => {
  const run = async (lead) => {
    const s = setup(t, { lead, project: { rules: { leader: true } } }),
      j = await s.run()
    assert.equal(s.by('lead').length, 1, JSON.stringify(lead))
    assert.equal(j.status, 'review', j.problem)
    return { j, s, author: s.by('final')[0], auditor: s.by('quality')[0] }
  }
  for (const lead of [{ load: 'normal', author: 'opus', reviewer: 'carbon' }, { load: 'normal' }, undefined]) {
    const got = await run(lead)
    assert.equal(got.author, 'vibeGlm', JSON.stringify(lead))
    assert.equal(got.auditor, 'sonnet', JSON.stringify(lead))
  }
  const risky = await run({ load: 'risky', author: 'opus' })
  assert.equal(risky.author, 'opus')
  assert.equal(risky.j.smart.risk, true)
  const light = await run({ load: 'light', author: 'mistral' })
  assert.equal(light.author, 'mistral')
  assert.equal(light.j.smallWriter.agent, undefined)
})

test('rule 4: the manager takes over whatever stopped GLM, and PAO-47A audits', async (t) => {
  for (const code of ['timeout', 'quota', 'provider']) {
    const s = setup(t, { fail: { vibeGlm: code } }),
      j = await s.run()
    assert.deepEqual(s.by('final'), ['vibeGlm', 'opus'], code)
    assert.equal(j.final.agent, 'opus', code)
    assert.ok(!why(j, 'final')[1].includes(WRITER), code)
    assert.ok(j.used <= j.rules.maxCalls, code)
    assert.equal(s.by('quality').length, 1, code)
    assert.ok(!why(j, 'quality')[0].includes(AUDITOR), code)
  }
})

test("rule 4: a manager who is not ready either leaves today's order", async (t) => {
  const s = setup(t, { fail: { vibeGlm: 'timeout', opus: 'timeout' } })
  s.c.connections.claude = { ready: false }
  const j = await s.run()
  assert.equal(s.by('final')[0], 'vibeGlm')
  assert.ok(!s.by('final').includes('opus'))
  assert.ok(j.final && !['vibeGlm', 'opus'].includes(j.final.agent), j.problem)
})

test('rule 6: the recheck after a fix goes to Sonnet too', async (t) => {
  const s = setup(t, { verdicts: ['revise', 'pass'] })
  const j = await s.run({ request: 'Bağımsız kontrol ile ' + SMALL })
  assert.equal(j.fix?.recheck, 'done')
  assert.deepEqual(s.by('quality'), ['sonnet', 'sonnet'])
})

test('rule 7: no other auditor means no audit and no call spent', async (t) => {
  const s = setup(t, { team: ['opus', 'vibeGlm'] })
  const j = await s.run()
  assert.equal(j.final.agent, 'vibeGlm')
  assert.deepEqual(s.by('quality'), ['opus'])
  // Now every file is Opus's while GLM signs the delivery.
  const wf = new Workflow({ context: () => opts(), save: () => {}, turn: () => assert.fail('no call') })
  const alone = delivered({ team: ['opus', 'vibeGlm'], files: [file('opus')] })
  const { used } = alone
  await assert.rejects(wf.call(alone, 'quality', wf.auditSource(alone), new AbortController().signal), OfficeError)
  assert.equal(alone.used, used)
})

test('rule 10: the decision is stored and no later file change moves it', async (t) => {
  const dir = folder(t)
  const create = (request = SMALL) =>
    createJob({
      project: { id: 'p', name: 'p', dir, smart: true },
      mode: 'live',
      boss: 'opus',
      team: TEAM.map(agent),
      request,
      rules,
      askLeader: false,
    })
  const yes = JSON.parse(JSON.stringify(create()))
  fs.writeFileSync(path.join(dir, 'app.py'), 'x'.repeat(20000))
  const no = JSON.parse(JSON.stringify(create()))
  fs.writeFileSync(path.join(dir, 'app.py'), 'x')
  const ctx = { ...opts(), rules: yes.rules }
  assert.equal(planSmallWriter(ctx, yes), true)
  assert.equal(planSmallWriter(ctx, no), false)
  // Restarted between plan and call: the audit is not added twice.
  const again = JSON.parse(JSON.stringify(yes))
  assert.equal(planSmallWriter(ctx, again), true)
  assert.deepEqual(again.smart, yes.smart)
  assert.equal(again.rules.maxCalls, yes.rules.maxCalls)
  // A failure remembered over a restart stays with the manager.
  assert.equal(planSmallWriter(ctx, { ...again, handoffs: { final: { from: 'vibeGlm' } } }), false)
})

test('rule 10: the forecast uses the same decision and never shows the draft', async (t) => {
  const { c } = setup(t)
  const ask = (o) => c.dispatch('forecast', { scope: localScope(SMALL), ...o })
  const steps = (plan) => plan.steps.map((x) => x.stage + ':' + x.id)
  const small = await ask({ request: SMALL })
  assert.deepEqual(steps(small), ['final:vibeGlm', 'quality:sonnet'])
  assert.ok(small.steps[0].why.endsWith(WRITER))
  assert.equal(small.smart.kind, 'pair')
  assert.equal(small.expected, 2)
  assert.ok(!JSON.stringify(small).includes('sayaç'))
  for (const o of [{}, { request: SMALL, sources: 1 }, { request: SMALL, follows: true }, { request: 'sayaç ekle' }])
    assert.equal(steps(await ask(o))[0], 'final:opus', JSON.stringify(o))
})

test('rules 8 and 9: every text exists in both languages', (t) => {
  assert.equal(tierReasons.writer, WRITER)
  assert.equal(tierReasons.sonnet, AUDITOR)
  const ui = fs.readFileSync(new URL('../renderer/team.jsx', import.meta.url), 'utf8')
  const at = ui.indexOf("label={tx('Küçük işi GLM yazsın')}")
  assert.ok(at > ui.indexOf('r.callCeiling'))
  const description = /description=\{tx\(\s*'([^']+)'/.exec(ui.slice(at))[1]
  for (const text of [WRITER, AUDITOR, 'Küçük işi GLM yazsın', description]) assert.ok(english[text], text)
  try {
    setLanguage('en')
    const j = made(t)
    const ctx = { ...opts(), rules: j.rules }
    assert.ok(
      reserve(ctx, j, { stage: 'final', small: true, exclude: TEAM.filter((x) => x !== 'vibeGlm') }).why.endsWith(
        english[WRITER],
      ),
    )
  } finally {
    setLanguage('tr')
  }
})

// Found by the review of 23 December: each of these was read as one small file.
test('rule 1: a second target, a wider wish or a place outside is never missed', (t) => {
  const dir = folder(t, {
    ...Object.fromEntries(
      [
        'app.py',
        'app.mjs',
        'b.py',
        'views/home.ejs',
        'schema.prisma',
        'query.prisma',
        'App.config',
        'run.fish',
        'utils.js',
        'lib/index.js',
        'index.html',
        'styles.css',
        'x.ts',
        'x.test.ts',
        'src/button.test.ts',
        'a/util.test.mjs',
        'm.spec.js',
        'user_spec.rb',
        'FooTest.java',
        'src/__tests__/api.ts',
        'odd.qqq',
        'Podfile',
      ].map((x) => [x, 'x']),
    ),
    ...Object.fromEntries(
      [
        'main.zig',
        'big.mjs',
        'my file.py',
        'src/button.tsx',
        'a/util.js',
        'm.jsx',
        'user.rb',
        'Foo.java',
        'src/api.ts',
      ].map((x) => [x, 'x'.repeat(20000)]),
    ),
  })
  for (const request of [
    'app.mjs ve views/home.ejs dosyalarini duzelt',
    'app.mjs ve schema.prisma duzelt',
    'node.js ile bir sayaç yap',
    'three.js ile dönen küp yap',
    'Chart.js ile grafik çiz',
    'res.json yerine metin döndür',
    'app.py+b.py düzelt',
    'app.py(ana dosya) ve b.py düzelt',
    'my file.py dosyasını düzelt',
    '“my file.py” dosyasını düzelt',
    '«my file.py» düzelt',
    'my\\ file.py düzelt',
    'app.py düzelt, sadece Opus kullan',
    'app.py düzelt, 3 oy ile karar verin',
    'app.py için 2 iş kolu aç',
    'app.py yi paralel çalışarak düzelt',
    'app.py renk değiştir, önce planı göster',
    'app.py çıktısını /etc/hosts içine yaz',
    'app.py çıktısını /home/user/data klasörüne yaz',
    'app.py loglarını C: sürücüsüne yaz',
    "Şu hatayı düzelt: big.mjs(12,3): error TS2304. app.py'ye dokunma",
    'app.py ve big.mjs(satır 40) düzelt',
    'app.py ve main.zig dosyalarını düzelt',
    'app.py ve App.config',
    'app.py ve run.fish güncelle',
    'app.py ve utils.jsdeki hatayı düzelt',
    'app.py ve lib/index dosyalarını düzelt',
    'app.py ve odd.qqq düzelt',
    "app.py yerine bütün projeyi TypeScript'e çevir",
    'Projeyi tamamen yeniden yaz, giriş noktası app.py olsun',
    'Rewrite the whole project in TypeScript, keep app.py',
    'app.py ve onu çağıran 12 dosyayı güncelle',
    "app.py'deki fonksiyonu kullanan bütün dosyaları güncelle",
    "app.py'yi modüllere böl, her sınıfı ayrı dosyaya taşı",
    'src/button.test.ts düzelt',
    'a/util.test.mjs düzelt',
    'm.spec.js düzelt',
    'user_spec.rb düzelt',
    'FooTest.java düzelt',
    'src/__tests__/api.ts düzelt',
    'index.html+styles.css düzelt',
    'index.html_styles.css düzelt',
    'app.py ve Podfile içindeki sürümü güncelle',
    'utils.js içindeki formatDate adını formatDay yap ve kullanıldığı her yerde güncelle',
    'utils.js içindeki formatDate adını değiştir, çağrıldığı yerleri de güncelle',
    'Rename formatDate in utils.js and update all usages',
    'Rename formatDate in utils.js everywhere',
    'Fix the files that import app.py',
    "app.py'i import eden dosyaları düzelt",
    'Tüm js dosyalarını app.py gibi düzenle',
    'Format all js files like app.py',
    'Projedeki tüm hataları düzelt, app.py dahil',
    'Fix all bugs in the project, start with app.py',
    "Projeyi TypeScript'e çevir, app.py'den başla",
    'Convert the project to TypeScript, starting with app.py',
    'Add the menu from index.html to all other pages',
    "src klasöründeki dosyaları app.py'e göre düzelt",
    "Tüm kodu gözden geçir, app.py'den başla",
    'Üç sayfalı bir site yap, ana sayfa index.html olsun',
    "index.html'den başlayıp 5 sayfalık bir site yap",
    'Create a 5 page website starting with index.html',
    'index.html, about ve contact sayfaları olan bir site yap',
    'Bir React uygulaması yap, giriş dosyası src/main.jsx olsun',
    'Create a full stack todo app with backend and frontend, entry is server.js',
    'Build the app described in README.md',
    "app.py'yi böl",
    "app.py'yi bileşenlerine ayır",
    "app.py'deki yardımcıları yeni bir dosyaya taşı",
    "app.py'deki yardımcı fonksiyonları başka bir dosyaya taşı",
    'Split utils.js into smaller modules',
    'Move the helpers from app.py into a new file',
    'Move each class in app.py to its own file',
    'index.html, styles ve app dosyalarını düzelt',
    'index.html ve css dosyasını düzelt',
    'Fix index.html and its css and js files',
    'Fix index.html and the stylesheet',
    'app.py ile utils dosyasını düzelt',
    'Fix app.py and utils',
  ])
    assert.equal(smallRequest({ request }, dir), false, request)
  for (const request of [
    "app.py'deki hatayı düzelt, app.py'yi biçimlendir",
    "x.ts'ye fonksiyon ekle, x.test.ts'yi güncelle",
    "Fix app.py's header, don't touch app.py's footer",
    'app.py düzelt',
    'yeni.py oluştur',
    'app.py için Node.js 20 kullan, Math.max çağır, v1.2 yaz',
    'app.py içindeki <b>kalın</b> yazıyı kaldır',
    'app.py: okuma/yazma hatasını düzelt',
    "app.py'deki 3 fonksiyonu düzelt",
    'x.ts ve x.test.ts dosyalarını güncelle',
    'app.py satırlarını \\n ile böl, \\r\\n kabul et',
    'hesap.html adında bir hesap makinesi yap',
    'todo.html yap',
    'Design a tetris game in tetris.html',
    "app.py'deki console.log çıktılarını kaldır",
    'Remove the console.log statements from app.py',
    "index.html'de tüm sayfa arka planını siyah yap",
    'Make the whole page dark in index.html',
    "app.py'yi düzelt, diğer dosyaları değiştirme",
    'Fix app.py without changing other files',
    'Projedeki app.py dosyasını düzelt',
    'app.py içinde metni satırlara böl',
    'Fix all errors in the file app.py',
    'styles.css dosyasındaki css hatasını düzelt',
  ])
    assert.equal(smallRequest({ request }, dir), true, request)
  // No pattern may stall on a long request.
  for (const part of ['tum a ', 'app.py ve ', 'split a ', 'css, ', 'diger ', '" ', 'a.b/']) {
    const from = performance.now()
    smallRequest({ request: ('app.py ' + part.repeat(600)).slice(0, 1200) }, dir)
    assert.ok(performance.now() - from < 500, part)
  }
})

test('rule 4: the manager takes over, not the author the leader named', async (t) => {
  for (const author of ['carbon', 'vibeGlm', 'mistral']) {
    const s = setup(t, {
      lead: { load: 'normal', author },
      fail: { vibeGlm: 'timeout' },
      project: { rules: { leader: true } },
    })
    const j = await s.run()
    assert.deepEqual(s.by('final'), ['vibeGlm', 'opus'], author)
    assert.equal(j.final.agent, 'opus', author)
  }
})

test('rule 10: a forecast reads the folder only when the job could be small', async (t) => {
  let asked = 0
  const s = setup(t)
  const ask = (rules) => {
    s.c.updateProject({ rules })
    forecast(
      s.c.project(),
      s.c.roster(s.c.project()),
      s.c.context(null),
      { scope: localScope(SMALL) },
      undefined,
      () => (asked++, true),
    )
  }
  ask({ smallWriter: false })
  assert.equal(asked, 0)
  ask({ smallWriter: true })
  assert.equal(asked, 1)
})

test("rule 4: a manager who is not ready leaves the leader's author first", async (t) => {
  const s = setup(t, {
    lead: { load: 'normal', author: 'sonnet' },
    fail: { vibeGlm: 'timeout' },
    onTurn: (id, c) => id === 'vibeGlm' && (c.connections.google = { ready: false }),
    project: { boss: 'carbon', rules: { leader: true } },
  })
  await s.run()
  assert.deepEqual(s.by('final').slice(0, 2), ['vibeGlm', 'sonnet'])
})

test('rule 1: a function or file named truncate is not a data risk, emptying a table still is', () => {
  for (const text of [
    'Yeni dosya oluştur: truncate.mjs. export function truncate(text, max) ver.',
    'Fix truncate.test.ts so that truncate (text) is covered',
  ])
    assert.equal(assessTask(text).risk, false, text)
  for (const text of [
    'TRUNCATE users',
    'truncate the orders table',
    'run truncate.sql',
    'truncate',
    'app.js: truncate table logs',
  ])
    assert.equal(assessTask(text).risk, true, text)
})

test('PAO-50A: deleting from a Map or Set made in the text is not a data risk', () => {
  for (const text of [
    'class LRU { constructor() { this.map = new Map() } get(k) { this.map.delete(k) } }',
    'const seen = new Set();\nseen.delete(key)',
    'const seen: Set<string> = new Set<string>(); seen.delete (key)',
    'class A { #m = new WeakMap(); drop(k) { this.#m.delete(k) } }',
    'Write unit tests for this: const seen = new Set(); seen.delete(k)',
    'const byId: Map<string, Set<Row>> = new Map(); byId.delete(id)',
  ])
    assert.equal(assessTask(text).risk, false, text)
  for (const text of [
    'map.delete(key)',
    'const users = new Map(); db.users.delete(id)',
    'const seen = new Set(); seen.delete(k); delete the old records',
    'const seen = new Set(); await prisma.user.delete({ where })',
    'const seen = new Set(); seen.deleteAll()',
    'function purge(db: Db, seen = new Set()) { db.delete(id) }',
    'class Repo { constructor(private db: Db, private seen = new Set()) {} drop(id) { return this.db.delete(id) } }',
    'async function f(table: Table<Row>, cache: Set<Id> = new Set()) { await table.delete(row) }',
    'Fix this: const seen = new Set(); await this.delete(id)',
    'const cache = new Map(); await Cache.delete(key)',
  ])
    assert.equal(assessTask(text).risk, true, text)
  const long = 'a.'.repeat(5000)
  const from = Date.now()
  assessTask('x = new Map() ' + long)
  assert.ok(Date.now() - from < 500)
})

test('PAO-54A: text that is split into pieces is not work split into files', (t) => {
  const root = folder(t, {})
  const ask = (x) => smallRequest({ request: 'Yeni dosya oluştur: wrap.mjs.\n' + x }, root)
  for (const x of [
    'Uzun kelime width uzunluğunda parçalara bölünür.',
    'Metin parçalara bölünerek döner.',
    'Long words are split into chunks of ten letters.',
  ])
    assert.equal(ask(x), true, x)
  for (const x of [
    'Dosya parçalara bölünür.',
    'Dosya wrap.mjs parçalara bölünür.',
    'wrap.mjs parçalara bölünür.',
    'wrap.mjs should be split into parts.',
    'Metin parçalara bölünmeli.',
    'Kod parçalara bölünür.',
    'Bunu parçalara böl.',
    'Parçalara bölünsün.',
    'The module is split into parts.',
    'Split it into parts.',
    'Uzun kelime parçalara bölünür; sonra ayrı dosyalara taşı.',
  ])
    assert.equal(ask(x), false, x)
})
