import { test } from 'node:test'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
import { office, agent, finish, fixture, temp } from './helpers.mjs'
import {
  cliCommand,
  providerFailure,
  cursorWorkspace,
  cursorRuntime,
  windowsCursorAsk,
} from '../lib/runner.mjs'
import { readReply } from '../lib/protocol.mjs'
import { OfficeError } from '../lib/capacity.mjs'
test('Windows Cursor prefers the newest complete release in PATH and does not pair files across installs', (t) => {
  const root = temp(t)
  const build = (name, ver, files = ['node.exe', 'index.js']) => {
    const dir = path.join(root, name, 'cursor-agent'),
      bin = path.join(dir, 'versions', ver)
    fs.mkdirSync(bin, { recursive: true })
    for (const f of ['agent.cmd', 'cursor-agent.cmd']) fs.writeFileSync(path.join(dir, f), '')
    for (const f of files) fs.writeFileSync(path.join(bin, f), '')
    return dir
  }
  const old = build('profile-a', '2026.09.26-dd393fe')
  const current = build('profile-b', '2026.12.15-99da7c2')
  const bad = build('.grok', '2027.04.12-1234567')
  build('profile-a', '2027.01.01-00-45-58-9f61de7', ['index.js'])
  build('profile-b', '2027.01.01-00-45-58-9f61de7', ['node.exe'])
  build('profile-a', '2026.13.00-9f61de7')
  build('profile-a', '2026.12.20-extract')
  const expected = path.join(fs.realpathSync.native(current), 'versions', '2026.12.15-99da7c2')
  for (const order of [
    [bad, old, current],
    [current, old, bad],
    ['"' + current + '"', old],
  ]) {
    assert.deepEqual(cursorRuntime(order), {
      bin: path.join(expected, 'node.exe'),
      baseArgs: [path.join(expected, 'index.js')],
    })
  }
  assert.equal(cursorRuntime([bad, 'cursor-agent', root]), null)
  build('profile-a', '2026.12.15-10-22-17-f6aba9a')
  assert.match(cursorRuntime([current, old]).bin, /10-22-17-f6aba9a/)
})
test('a native CLI crash cannot spend the provider quota or put another model to sleep by mistake', () => {
  for (const code of [3221226505, -1073740791]) {
    const err = providerFailure(code, 'quota 429 C:\\data\\private_example')
    assert.equal(err.code, 'setup')
    assert.match(err.message, /0xC0000409/)
    assert.doesNotMatch(err.message, /private|429/)
  }
})
test('Windows uses stdin-only Ask in a fresh folder with deny rules and no global switches', (t) => {
  const a = agent('grok')
  const text = 'A private request unavailable on the process command line.'
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'px-turn-'))
  const config = path.join(dir, '.cursor'),
    rules = path.join(config, 'cli.json')
  t.after(() => {
    if (fs.existsSync(rules)) fs.unlinkSync(rules)
    if (fs.existsSync(config)) fs.rmdirSync(config)
    fs.rmdirSync(dir)
  })
  assert.throws(() => windowsCursorAsk(a, text, temp(t), true))
  assert.throws(() => windowsCursorAsk({ ...a, pool: 'grok' }, text, dir, true))
  assert.throws(() => windowsCursorAsk({ ...a, model: '--force' }, text, dir, true))
  const { args, input } = windowsCursorAsk(a, text, dir, true)
  assert.equal(args[args.indexOf('--mode') + 1], 'ask')
  assert.equal(args[args.indexOf('--workspace') + 1], dir)
  assert.equal(args[args.indexOf('--model') + 1], a.model)
  assert.ok(args.includes('--stream-partial-output') && args.includes('--skip-worktree-setup'))
  assert.ok(
    !args.some((s) =>
      ['--sandbox', 'disabled', '--force', '--yolo', '--approve-mcps', '--auto-review'].includes(s),
    ),
  )
  assert.ok(!args.join(' ').includes(text))
  assert.ok(input.includes(text))
  const settings = JSON.parse(fs.readFileSync(rules, 'utf8'))
  assert.deepEqual(settings.permissions.allow, [])
  for (const rule of ['Shell(*)', 'Read(**/*)', 'Write(**/*)', 'Mcp(*:*)', 'WebFetch(*)'])
    assert.ok(settings.permissions.deny.includes(rule))
  assert.deepEqual(fs.readdirSync(dir), ['.cursor'])
  assert.deepEqual(fs.readdirSync(config), ['cli.json'])
  assert.ok(!JSON.stringify(settings).includes(text))
  assert.throws(() => windowsCursorAsk(a, text, dir, true))
  assert.equal(
    providerFailure(
      1,
      'Error: Sandbox mode is enabled but not available on this system. Sandbox requires macOS or Linux.',
    ).code,
    'setup',
  )
})
test('Cursor trusts only a new single-file staging folder and retains the sandbox and ask mode', (t) => {
  const text = 'Synthetic question'
  const wrong = temp(t)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'px-turn-'))
  const file = path.join(dir, 'brief.md'),
    other = path.join(dir, 'extra.txt')
  t.after(() => {
    for (const p of [file, other]) if (fs.existsSync(p)) fs.unlinkSync(p)
    fs.rmdirSync(dir)
  })
  assert.throws(() => cursorWorkspace(wrong, text))
  assert.throws(() => cursorWorkspace(os.tmpdir(), text))
  assert.throws(() => cursorWorkspace(dir, text))
  const { args } = cliCommand(agent('grok'), text, [], dir, true)
  assert.equal(args.includes('--trust'), false)
  const full = [...cursorWorkspace(dir, text), ...args]
  assert.deepEqual(full.slice(0, 3), ['--workspace', dir, '--trust'])
  assert.equal(full[full.indexOf('--mode') + 1], 'ask')
  assert.equal(full[full.indexOf('--sandbox') + 1], 'enabled')
  assert.ok(full.includes('--skip-worktree-setup'))
  assert.ok(!full.includes('--force'))
  assert.ok(!full.join(' ').includes(text))
  assert.throws(() => cursorWorkspace(dir, 'different question'))
  assert.throws(() => cliCommand(agent('grok'), 'new', [], dir, true))
  assert.equal(fs.readFileSync(file, 'utf8'), text)
  fs.writeFileSync(other, 'not expected')
  assert.throws(() => cursorWorkspace(dir, text))
})
test('pre-prompt workspace errors are setup issues, never a quota or a raw error', () => {
  for (const failure of [
    'Workspace Trust Required',
    'Workspace is not trusted',
    'Sandbox unavailable',
    'unknown option --sandbox',
  ]) {
    const err = providerFailure(1, failure + ' C:\\data\\private_example')
    assert.equal(err.code, 'setup')
    assert.doesNotMatch(err.message, /private_example/)
  }
})
test('a consolidated delivery can acknowledge an unambiguous original, never invent a version or cite an unknown file', () => {
  const j = {
    files: [{ from: 'neon', name: 'sample.mjs', content: 'export {}', branch: 0 }],
    context: [],
    rules: {},
  }
  const read = (files) => readReply(JSON.stringify({ answer: 'Combined', files }), { stage: 'final' }, j)
  for (const x of [
    'sample.mjs',
    { path: 'sample.mjs' },
    { path: 'sample.mjs', by: 'neon', branch: 1, bytes: 9 },
  ]) {
    assert.deepEqual(read([x]).files, [])
  }
  for (const x of [
    'unknown.mjs',
    { path: 'sample.mjs', bytes: 5 },
    { path: 'sample.mjs', replace: 'x' },
    { path: 'sample.mjs', content: null },
    { path: 'sample.mjs', content: 'password=1234' },
    { path: 'sample.mjs', patch: 'omitted' },
  ]) {
    assert.throws(
      () => read([x]),
      (e) => e.code === 'invalid',
    )
  }
  assert.equal(read([{ path: 'changed.mjs', content: 'updated' }]).files[0].content, 'updated')
  j.files[0].incomplete = true
  assert.throws(() => read(['sample.mjs']))
  j.files[0].incomplete = false
  j.files.push({ ...j.files[0], branch: 1 })
  assert.throws(() => read(['sample.mjs']))
})
test('replays the two live consolidation failures without replaying either contributor or losing review', async (t) => {
  const seen = []
  let attempts = 0
  const c = office(t, {
    turn: async (req) => {
      const stage = req.call.stage
      seen.push(stage)
      if (stage === 'final') {
        attempts++
        if (attempts === 1)
          return {
            text: JSON.stringify({ answer: 'Work', files: [{ path: 'missing', content: [] }] }),
            usage: { in: 4, out: 5 },
          }
        if (attempts === 2) throw new OfficeError('provider', 'Service stopped')
      }
      return fixture(req)
    },
  })
  c.updateProject({ mode: 'live', smart: true, rules: { apiRouting: 'off', maxCalls: 7 } })
  // PAO-30A kural 1: ekip artık açık istek ister; beklentiler aynı.
  const j = await finish(c, c.newRun({ request: 'İki kola böl: iki ayrı modül geliştir ve test et' }))
  assert.deepEqual(seen, ['plan', 'branch', 'branch', 'final', 'final', 'final', 'quality'])
  assert.equal(j.smart.expected, 5)
  assert.equal(j.rules.maxCalls, 7)
  assert.equal(j.status, 'review')
  assert.equal(j.used, 7)
  assert.ok(j.quality.agent)
  assert.notEqual(j.quality.agent, j.final.agent)
  const handed = j.events.filter((v) => v.type === 'handoff')
  assert.equal(handed.length, 2)
  const detail = await c.dispatch('personLog', { projectId: c.current, id: j.id, seat: j.manager })
  assert.equal(detail.run.rows.filter((v) => v.type === 'assignment' && v.stage === 'branch').length, 2)
  assert.equal(detail.run.rows.filter((v) => v.type === 'assignment' && v.pending).length, 0)
})
test('user ceiling remains binding, and a resumed Auto job shows its new limit on the decision card', async (t) => {
  let attempts = 0
  const c = office(t, {
    turn: async (req) => {
      if (req.call.stage === 'final' && ++attempts < 3) throw new OfficeError('provider', 'Service stopped')
      return fixture(req)
    },
  })
  c.updateProject({ mode: 'live', smart: true, rules: { maxCalls: 6 } })
  // PAO-30A kural 1: ekip artık açık istek ister; beklentiler aynı.
  const j = await finish(c, c.newRun({ request: 'İki kola böl: iki ayrı modül geliştir ve test et' }))
  assert.equal(j.status, 'limit')
  assert.equal(j.used, 5)
  assert.equal(j.rules.maxCalls, 6)
  assert.equal(c.state().job.extraNeeded, 1)
  c.command({ op: 'resume', id: j.id, extra: 1 })
  const done = await finish(c, j.id)
  assert.equal(done.status, 'review')
  assert.equal(done.used, 7)
  assert.equal(done.smart.ceiling, 7)
  assert.equal(done.smart.extension, 1)
  assert.equal(done.smart.expected, 5)
  assert.equal(done.events.filter((v) => v.type === 'message' && v.stage === 'branch').length, 2)
})
