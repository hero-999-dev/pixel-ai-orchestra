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

test('PAO-54A: a password inside an address is masked, references and stand-ins are not', () => {
  for (const [head, value, tail] of [
    ['postgres://admin:', 'hunter2', '@db.example.com:5432/app'],
    ['mongodb+srv://u:', 'p%40ss', '@cluster0.example.net'],
    ['redis://:', 'abc123', '@localhost:6379'],
    ['https://user:', 'a@b#c', '@example.com/x'],
    ['amqp://u:', '12345', '@[::1]/'],
    ['postgres://admin:', '$uper1Secret', '@db.example.com'],
    ['postgres://admin:', '{Tr0ub4dor}', '@db.example.com'],
    ['https://bob:', '2024;Summer', '@git.example.com'],
    ['https://bob:', '2024?Summer', '@git.example.com'],
    ['postgres://admin:', '2024#Summer', '@db.example.com/app'],
    ['postgres://admin:', '2024,Summer?', '@db.example.com/app'],
  ])
    for (const [a, z] of [['', ''], ['DATABASE_URL="', '"'], ["connect('", "')"]]) {
      const text = a + head + value + tail + z
      const safe = redact(text)
      assert.equal(safe, a + head + '[gizlendi]' + tail + z)
      assert.equal(redact(safe), safe)
      assert.equal(holdsPrivate('a.mjs', text), true)
    }
  for (const text of [
    'postgres://user:password@localhost/db',
    'postgres://ad:parola@sunucu',
    'postgres://$USER:$PASS@$HOST/db',
    'postgres://u:${DB_PASS}@h',
    '`postgres://${user}:${encodeURIComponent(pw)}@${host}`',
    'https://u:<parola>@host',
    'http://localhost:3000/?to=a@b.com',
    'http://localhost:3000?to=a@b.com',
    'http://localhost:3000, me@example.com',
    'http://example.com:8080?to=a@b.com',
    'https://example.com/@user',
    'git@github.com:owner/repo.git',
    'https://example.com:8080/a:b@c',
  ])
    assert.equal(redact(text), text, text)
  const at = performance.now()
  for (const unit of ['a://', 'a://b:', 'ab://b:c', 'a', 'http://x:y@', '-----BEGIN PRIVATE KEY-----\n', '-----BEGIN ', '-----END PRIVATE KEY-----'])
    redact(unit.repeat(200000 / unit.length))
  assert.ok(performance.now() - at < 5000)
})

test('PAO-54A: every closed private key block is masked, text around it stays', () => {
  const block = (kind) => `-----BEGIN ${kind}PRIVATE KEY-----\nabc\n-----END ${kind}PRIVATE KEY-----`
  assert.equal(redact('a\n' + block('RSA ') + '\nb\n' + block('') + 'c'), 'a\n[gizlendi]\nb\n[gizlendi]c')
  assert.equal(redact('-----BEGIN PRIVATE KEY-----\nabc\n' + block('')), '[gizlendi]')
  // Cut off before its end: the body still goes, a bare mention stays.
  const line = 'MIIEvQIBADANBgkqhkiG9w0BAQEF'
  for (const gap of ['\n', '\r\n', '\\n'])
    assert.equal(redact('a -----BEGIN ' + 'PRIVATE KEY-----' + gap + line + gap + line), 'a [gizlendi]')
  assert.equal(redact(block('') + '\n-----BEGIN ' + 'PRIVATE KEY-----\n' + line), '[gizlendi]\n[gizlendi]')
  assert.equal(redact('starts with -----BEGIN PRIVATE KEY----- and more'), 'starts with -----BEGIN PRIVATE KEY----- and more')
  // A dotted user name is not a web address with a port.
  assert.equal(redact('https://john.doe:' + '1234,x@host/a'), 'https://john.doe:[gizlendi]@host/a')
})
test('PAO-58A: an encrypted key cut off before its end is hidden too', () => {
  const body = 'MIIEowIBAAKCAQEA7' + 'aB3dE5fG7h'.repeat(20)
  for (const nl of ['\n', '\r\n', '\\n'])
    assert.ok(!redact(['-----BEGIN RSA PRIVATE KEY-----', 'Proc-Type: 4,ENCRYPTED', 'DEK-Info: AES-256-CBC,AB12', '', body].join(nl)).includes(body))
  const began = Date.now()
  redact('-----BEGIN RSA PRIVATE KEY-----' + '\nA-B: x'.repeat(30_000))
  redact('-----BEGIN RSA PRIVATE KEY-----' + ' '.repeat(200_000))
  assert.ok(Date.now() - began < 1500)
})

// docs/karar-PAO-59A.md, found by Sonnet: headers that could be split in many ways froze the filter.
test('an open key with many header-like words is read once, and encrypted keys stay hidden', () => {
  const begin = ['-----BEGIN', 'PRIVATE KEY-----'].join(' ')
  const key = 'QUJD'.repeat(12)
  for (const gap of [' ', '\n', '\\n', '\r\n'])
    for (const unit of ['a: ', 'a: a', 'a:  ', 'a: b\n', ' ', '\n']) {
      const text = begin + gap + unit.repeat(4000) + '!'
      const start = performance.now()
      redact(text)
      assert.ok(performance.now() - start < 1000, JSON.stringify([gap, unit]))
    }
  for (const eol of ['\n', '\r\n', '\\n', ' ']) {
    const text = [begin, 'Proc-Type: 4,ENCRYPTED', 'DEK-Info: AES-256-CBC,0011AABB', key].join(eol)
    assert.ok(!redact(text).includes(key), JSON.stringify(eol))
  }
  assert.ok(!redact([begin, 'Proc-Type: 4,ENCRYPTED', '', key].join('\n')).includes(key))
})
