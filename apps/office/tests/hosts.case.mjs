import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { withRoster, quotaPool, visibleAccount, applicable } from '../lib/catalog.mjs'
import { normalizeSnapshot } from '../lib/capacity.mjs'
import { hostLabel } from '../lib/model-labels.mjs'
import { probeStore, resolveCodex } from '../lib/runner.mjs'
import { checkArtwork, checkRenderer, runtimeFiles } from '../studio.mjs'

test('only subscribed hosts appear by default even if a separate Grok CLI exists', () => {
  const roster = withRoster()
  const state = { roster, connections: { grok: { ready: true } }, general: {} }
  for (const id of ['glm', 'grok', 'glmApi', 'grokApi']) {
    assert.equal(visibleAccount(id, state), false)
    assert.equal(visibleAccount(id, { ...state, general: { separateAccounts: true } }), true)
  }
  for (const [id, pool, label] of [
    ['grok', 'cursor', 'Cursor'],
    ['vibeGlm', 'mistral', 'Mistral'],
  ]) {
    const a = roster.find((a) => a.id === id)
    assert.ok(a.enabled)
    assert.equal(quotaPool(a), pool)
    assert.equal(hostLabel(a.pool), label)
    assert.equal(visibleAccount(pool, state), true)
  }
  assert.ok(visibleAccount('glm', { roster: [{ pool: 'glm', enabled: true }] }))
  assert.ok(visibleAccount('glmApi', { connections: { glmApi: { ready: true } } }))
})
test('a protected login cannot become a logout or carry over a stale Cursor billing window', () => {
  const group = {
    status: 'managed_login',
    windows: [{ period: 'month', source: 'service', scope: 'all', used: 0, observed: Date.now() }],
  }
  const data = normalizeSnapshot({ schema: 1, providers: { cursor: group, google: group } })
  assert.equal(data.providers.cursor.status, 'managed_login')
  assert.equal(data.providers.google.status, 'missing')
  assert.deepEqual(data.providers.cursor.windows, [])
})
test('a stale standalone account cannot reduce a hosted model budget or add a source', () => {
  const now = Date.now()
  const row = (used) => ({
    status: 'ok',
    windows: [
      { period: 'month', source: 'service', scope: 'all', used, observed: now, reset: now + 3600000 },
    ],
  })
  const snap = normalizeSnapshot({
    schema: 1,
    at: now,
    providers: { grok: row(100), glm: row(99), mistral: row(8), cursor: row(12) },
  })
  assert.deepEqual(Object.keys(snap.providers).sort(), ['cursor', 'mistral'])
  for (const a of withRoster().filter((a) => ['grok', 'vibeGlm', 'mistral'].includes(a.id))) {
    assert.deepEqual(
      applicable(snap, a).map((w) => w.used),
      [a.id === 'grok' ? 12 : 8],
    )
  }
})
const here = fileURLToPath(new URL('../', import.meta.url))
const engine = path.resolve(
  process.env.PIXEL_POMO_ROOT || path.resolve(here, '../../../../Pixel Pomo'),
  'Engine/app/web/office',
)
test('slow Codex discovery is asynchronous, only trusts the Store installation and handles cancellation', async () => {
  const folder = 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.12.3.0_x64__2p2nqsd0c76g0'
  let timer
  const probe = async (bin, args, options) => {
    timer = options.timeout
    assert.ok(bin.startsWith('C:\\Windows\\System32\\'))
    assert.ok(args.includes('-NoProfile'))
    assert.ok(args.includes('-NonInteractive'))
    assert.ok(!args.includes('exec'))
    return { code: 0, stdout: '  ' + folder + '\n' }
  }
  const verify = (r, exists = () => true) => probeStore(r, 'C:\\Windows', 'C:\\Program Files', exists)
  assert.equal(await verify(probe), folder + '\\app\\resources\\codex.exe')
  assert.ok(timer > 4500)
  assert.equal(await verify(probe, () => false), null)
  for (const stdout of [
    '',
    folder + '\n' + folder,
    'D:\\Temp\\OpenAI.Codex',
    folder.replace('2p2nqsd0c76g0', 'wrong'),
  ])
    assert.equal(await verify(async () => ({ code: 0, stdout })), null)
  assert.equal(await verify(async () => ({ code: 1, stdout: folder })), null)
  assert.equal(
    await verify(async () => {
      throw new Error('timeout')
    }),
    null,
  )
  await assert.rejects(resolveCodex(AbortSignal.abort()), (e) => e.code === 'cancelled')
})
test('renderer uses approved drawing routines and original app icons only', () => {
  const manifest = JSON.parse(readFileSync(path.join(engine, 'engine.json'), 'utf8'))
  checkArtwork(manifest, engine, here)
  assert.equal(manifest.artwork.externalImages, 0)
  const inputs = Object.fromEntries(['art.js', 'scene.js'].map((name) => [path.join(engine, name), {}]))
  checkRenderer(inputs, here, engine)
  assert.throws(
    () => checkRenderer({ ...inputs, [path.join(here, 'renderer/brand.svg')]: {} }, here, engine),
    /Unexpected artwork/,
  )
  assert.throws(() => checkRenderer({}, here, engine), /reviewed scene/)
  for (const action of [
    (m) => {
      delete m.artwork
    },
    (m) => {
      m.artwork.externalImages = 1
    },
    (m) => {
      m.artwork.reviewed['art.js'] = 'unknown'
    },
    (m) => {
      m.sources['untracked.png'] = 'unknown'
    },
    (m) => {
      m.outputs['unknown.json'] = 'unknown'
    },
  ]) {
    const variant = structuredClone(manifest)
    action(variant)
    assert.throws(() => checkArtwork(variant, engine, here), /manifest|review mismatch/)
  }
  assert.deepEqual(runtimeFiles.filter((f) => /\.(?:png|ico|svg|jpe?g|avif|webp|gif)$/i.test(f)).sort(), [
    'brand.svg',
    'office.ico',
    'office.png',
  ])
  assert.ok(!runtimeFiles.includes('glm_meter.py'))
})
