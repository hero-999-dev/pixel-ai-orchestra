import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { holdsPrivate, redact } from '../lib/workspace.mjs'

// docs/karar-PAO-52A.md. Every value is made up and assembled here, so no
// real-looking key sits in the source.
const mix = 'a1B2c3D4e5'.repeat(8)
const shapes = {
  githubFine: 'github_pat_' + mix.slice(0, 40),
  gitlab: 'glpat-' + mix.slice(0, 20),
  google: 'AIza' + mix.slice(0, 35),
  aws: 'AKIA' + 'ABCDEFGH12345678',
  awsSession: 'ASIA' + 'ABCDEFGH12345678',
  slack: 'xoxb-' + '123456789012-' + mix.slice(0, 12),
  npm: 'npm_' + mix.slice(0, 36),
  huggingFace: 'hf_' + mix.slice(0, 34),
  xai: 'xai-' + mix,
  stripe: 'sk_live_' + mix.slice(0, 24),
  jwt: ['eyJ' + mix.slice(0, 20), 'eyJ' + mix.slice(0, 20), mix.slice(0, 30)].join('.'),
}

test('published key shapes are masked and keep a file out of the undo record', () => {
  for (const [name, key] of Object.entries(shapes))
    for (const text of [key, `call("${key}")`, `url?k=${key}&b=1`, `a\r\n  // ${key}\r\nb`]) {
      const safe = redact(text)
      assert.ok(!safe.includes(key), name)
      assert.ok(safe.includes('[gizlendi]'), name)
      assert.equal(redact(safe), safe, name + ' twice')
      assert.equal(holdsPrivate('a.mjs', text), true, name)
    }
})

test('a declared key keeps its code around the masked value', () => {
  const value = mix.slice(0, 24)
  assert.equal(redact(`const apiKey = '${value}';`), "const apiKey = '[gizlendi]';")
  assert.equal(redact(`export const dbPassword: string = "${value}"`), 'export const dbPassword: string = "[gizlendi]"')
  assert.equal(redact(`let CLIENT_SECRET=\`${value}\``), 'let CLIENT_SECRET=`[gizlendi]`')
  assert.equal(redact(`export API_KEY=${value}\nnext`), 'export API_KEY=[gizlendi]\nnext')
})

test('ordinary code that only looks similar stays as it is', () => {
  for (const text of [
    "const apiKey = process.env.API_KEY",
    "const password = 'short1'",
    "const secret = 'words without any digit'",
    "const accessToken = readToken('settings-2026-file')",
    "const apiKeyLabel = 'settings.apiKey.label2026'",
    'const npm_config_registry = 1',
    'AKIA is a prefix',
    'xoxb- tokens and glpat- tokens',
    'eyJhbGciOi.only.two',
    'export const secretFor = (id) => vault.get(id)',
    'hf_hub_download(repo_id="x")',
  ])
    assert.equal(redact(text), text, text)
})

test('long hostile lines are scanned in linear time', () => {
  const at = performance.now()
  for (const unit of ['eyJ-', 'eyJaaaaaaaaaa.', 'xoxb-', 'const secret = ', 'export api_key', "const apiKey='a1"])
    redact(unit.repeat(200000 / unit.length))
  assert.ok(performance.now() - at < 5000)
})

test('no source file of the app newly loses its undo record', () => {
  for (const dir of ['../lib/', '../renderer/']) {
    const base = new URL(dir, import.meta.url)
    for (const name of fs.readdirSync(base).filter((n) => /\.(mjs|jsx)$/.test(n))) {
      const text = fs.readFileSync(new URL(name, base), 'utf8')
      assert.ok(!redact(text).includes("= '[gizlendi]'"), name)
    }
  }
})

test('a shell reference is not a key, and blank lines stay fast', () => {
  for (const x of ['export API_KEY="$1"', 'export API_KEY=$OTHER', 'export API_KEY=${X:-}']) assert.equal(redact(x), x)
  for (const x of ['export API_KEY=ab12cd34', 'export API_KEY=${X:-ab12cd34}', 'set PASSWORD=$ecret12'])
    assert.match(redact(x), /=\[gizlendi\]$/, x)
  assert.equal(redact('\n\n  password: abc'), '\n\n  password: [gizlendi]')
  const start = performance.now()
  redact('\n'.repeat(250000))
  assert.ok(performance.now() - start < 5000)
})
