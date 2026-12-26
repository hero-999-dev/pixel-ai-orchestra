import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { temp } from './helpers.mjs'
import { runProcess, which, publicEnv } from '../lib/runner.mjs'
const runtime = fileURLToPath(new URL('../clawus_runtime.py', import.meta.url))
const python = which('python')
function setup(t) {
  const root = temp(t)
  const code = path.join(root, 'application')
  const settings = path.join(root, 'data')
  fs.mkdirSync(code)
  fs.mkdirSync(settings)
  const script = path.join(code, 'clawus_runtime.py')
  fs.copyFileSync(runtime, script)
  const files = {}
  for (const name of ['office_bridge.py', 'collectors.py', 'cursor_plan.py']) {
    const source =
      name === 'office_bridge.py'
        ? "import json\nfrom collectors import tag\ndef read_for_office(folder):\n return dict(schema=1,tag=tag,ok=(folder/'settings.json').is_file(),refresh=False)\ndef refresh_unmetered(folder):\n return dict(read_for_office(folder), refresh=True)\n"
        : "tag = 'bundled'\n"
    fs.writeFileSync(path.join(code, name), source)
    fs.writeFileSync(path.join(settings, name), "raise ValueError('settings folder must stay data-only')")
    files[name] = createHash('sha256').update(source).digest('hex')
  }
  fs.writeFileSync(path.join(code, 'connections.json'), JSON.stringify({ schema: 1, files }))
  fs.writeFileSync(path.join(settings, 'settings.json'), '{}')
  const run = (args = []) =>
    runProcess(python.bin, ['-I', '-B', '-X', 'utf8', script, ...args], {
      env: { ...publicEnv(), PYTHONPATH: settings, CLAWUS_ROOT: settings },
      cwd: settings,
      timeout: 12000,
    })
  return { run, code }
}
test(
  'isolated Python loads only the packaged reader and resolves settings separately',
  { skip: !python },
  async (t) => {
    const { run, code } = setup(t)
    for (const refresh of [false, true]) {
      const result = await run(refresh ? ['--refresh'] : [])
      assert.equal(result.code, 0)
      assert.deepEqual(JSON.parse(result.stdout), { schema: 1, tag: 'bundled', ok: true, refresh })
    }
    assert.ok(!fs.existsSync(path.join(code, '__pycache__')))
  },
)
test(
  'the widget folder is found from both workspace layouts and never from a deeper one',
  { skip: !python },
  async (t) => {
    const { code } = setup(t)
    for (const [depth, ok] of [[4, true], [5, true], [6, false]]) {
      const root = temp(t)
      const deep = path.join(root, ...Array.from({ length: depth }, (_, i) => 'd' + i), 'office')
      const widget = path.join(root, 'Mistral', 'clawus')
      fs.mkdirSync(widget, { recursive: true })
      fs.writeFileSync(path.join(widget, 'settings.json'), '{}')
      fs.cpSync(code, deep, { recursive: true })
      const result = await runProcess(
        python.bin,
        ['-I', '-B', '-X', 'utf8', path.join(deep, 'clawus_runtime.py')],
        // An empty LOCALAPPDATA keeps the real ClaWus folder of this computer out of the test.
        { env: { ...publicEnv(), CLAWUS_ROOT: '', LOCALAPPDATA: root }, cwd: root, timeout: 12000 },
      )
      assert.equal(result.code, 0, result.stderr)
      assert.equal(JSON.parse(result.stdout).ok, ok, 'depth ' + depth)
    }
  },
)
test('bundled bridge refuses a mismatched release even on manual refresh', { skip: !python }, async (t) => {
  const { run, code } = setup(t)
  fs.appendFileSync(path.join(code, 'collectors.py'), '\n# a different version was copied\n')
  const result = await run(['--refresh'])
  assert.notEqual(result.code, 0)
  assert.equal(result.stdout, '')
  assert.match(result.stderr, /Mismatched ClaWus build/)
})
