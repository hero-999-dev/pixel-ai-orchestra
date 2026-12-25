// Optional, offline scheduling stress test. No real workspaces, credentials,
// model calls or local usage files are required. Run from apps/office with
// node --test tests/forecast-matrix.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applicable, contributorIdentity, rules } from '../lib/catalog.mjs'
import { forecast } from '../lib/forecast.mjs'
import { agent, opts, windowOf } from './helpers.mjs'

const modes = ['solo', 'pair', 'squad', 'crew']
const stations = [
  'astra',
  'sol',
  'fable',
  'opus',
  'neon',
  'carbon',
  'mistral',
  'vibeGlm',
  'grok',
  'googleOpus',
].map(agent)
const byID = new Map(stations.map((a) => [a.id, a]))
const now = Date.UTC(2026, 11, 20, 10, 0)
const HOUR = 3600000
function nextNumber(seed) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

for (const [modeIndex, kind] of modes.entries()) {
  test('automatic capacity matrix · ' + kind, async (t) => {
    const random = nextNumber(20261220 + modeIndex * 111)
    const stats = { ready: 0, notReady: 0, calls: 0, checks: 0, votes: 0, independent: 0 }
    for (let i = 0; i < 128; i++) {
      const c = opts(now),
        active = new Set(stations.map((a) => a.pool))
      const mix = i % 16
      const settings = {
        ...rules,
        strict: true,
        apiRouting: 'off',
        parts: 2 + (i % 4),
        parallel: 1 + (i % 3),
        reviewers: 1 + (i % 4),
        reviewAll: i % 7 === 0,
        reviewPlan: i % 9 === 1,
        maxCalls: i % 10 === 1 ? 6 : 36,
        benchmarks: i % 3 !== 0,
      }
      const p = {
        id: 'isolated',
        dir: true,
        boss: stations[i % stations.length].id,
        smart: true,
        direct: false,
        rules: settings,
      }
      c.snapshot = { schema: 1, at: now, providers: {} }
      for (const pool of active) {
        if (!c.connections[pool]) throw Error('Missing fixture connection ' + pool)
        c.connections[pool].ready = mix !== 0 && (mix === 1 || random() > 0.1)
        const windows = ['h5', 'week', 'month'].map((period, n) => {
          const used = mix === 1 ? 2 : mix === 2 ? 100 : Math.round(random() * 1000) / 10
          const hours = [5, 168, 720][n]
          const reset =
            now + (mix > 2 && random() < 0.05 ? -HOUR : Math.max(1, Math.floor(random() * hours + 1)) * HOUR)
          return windowOf(used, { period, observed: now - 30000, reset })
        })
        c.snapshot.providers[pool] = { status: 'ok', windows }
      }
      const scope = {
        kind,
        code: i % 2 === 0,
        proposal: i % 3 === 0,
        requestedParts: 2 + Math.floor(random() * 5),
        requestedVoters: 2 + (i % 4),
      }
      const saved = JSON.stringify([p, stations, c])
      const f = await forecast(p, stations, c, { code: scope.code, scope }, now)
      const point = kind + ' scenario ' + i
      assert.equal(JSON.stringify([p, stations, c]), saved, point + ' changed source state')
      assert.equal(f.used, f.steps.length, point)
      assert.ok(f.used <= f.ceiling && f.ceiling <= settings.maxCalls, point)
      if (!mix || mix === 2) assert.equal(f.used, 0, point + ' all sources unavailable or used up')
      const occupied = new Map(),
        votes = new Set()
      let author
      for (const step of f.steps) {
        stats.calls++
        const a = byID.get(step.id)
        assert.ok(c.connections[a.pool].ready, point)
        assert.equal(a.pool, step.pool, point)
        const windows = applicable(c.snapshot, a)
        assert.ok(windows.length > 0, point)
        for (const window of windows) {
          stats.checks++
          assert.ok(window.reset > now, point + ' expired')
          occupied.set(window, (occupied.get(window) || 0) + 1)
          assert.ok(window.used < 100, point + ' used up')
        }
        const identity = contributorIdentity(a)
        if (step.stage === 'vote') {
          assert.ok(!votes.has(identity), point + ' duplicate vote')
          votes.add(identity)
          stats.votes++
        }
        if (step.stage === 'final') author = identity
        if (step.stage === 'quality') {
          assert.ok(author, point + ' missing author')
          assert.notEqual(author, identity, point + ' self review')
          stats.independent++
        }
      }
      if (f.status !== 'ready') {
        stats.notReady++
        continue
      }
      stats.ready++
      assert.equal(f.used, f.expected, point)
      assert.equal(f.steps.filter((x) => ['chat', 'final'].includes(x.stage)).length, 1, point)
      assert.equal(f.steps.filter((x) => x.stage === 'branch').length, f.smart.plannedParts, point)
      assert.equal(
        f.steps.filter((x) => x.stage === 'quality').length,
        f.smart.kind === 'solo' ? 0 : 1,
        point,
      )
      assert.equal(votes.size, f.smart.plannedVoters, point)
      assert.ok(votes.size <= settings.reviewers && f.smart.plannedParts <= settings.parts, point)
      if (settings.reviewPlan) assert.equal(f.steps[0].stage, 'plan', point + ' skipped plan approval')
    }
    assert.ok(stats.ready > 0 && stats.notReady > 0 && stats.checks > 0)
    t.diagnostic(JSON.stringify(stats))
  })
}

test('a used-up week blocks both Codex seats, including the selected manager', async () => {
  const people = ['astra', 'sol', 'opus', 'vibeGlm', 'neon'].map(agent)
  const project = {
    id: 'week',
    dir: true,
    boss: 'astra',
    smart: true,
    direct: false,
    rules: { ...rules, strict: true, autoHandoff: true, apiRouting: 'off' },
  }
  for (const used of [73, 92, 99.9, 100]) {
    for (const alternative of [true, false]) {
      const c = opts(now)
      c.snapshot = { schema: 1, at: now, providers: {} }
      for (const pool of ['codex', 'claude', 'mistral', 'google']) {
        const points = pool === 'codex' ? used : alternative ? 2 : 100
        c.snapshot.providers[pool] = {
          status: 'ok',
          windows: [
            windowOf(3, { period: 'h5', observed: now - 1000, reset: now + HOUR }),
            windowOf(points, { period: 'week', observed: now - 1000, reset: now + 24 * HOUR }),
          ],
        }
      }
      const f = await forecast(project, people, c, { scope: { kind: 'pair', code: true }, code: true }, now)
      const count = f.steps.filter((step) => step.pool === 'codex').length
      assert.equal(count, used === 100 ? 0 : alternative ? 1 : 2)
      if (alternative) {
        assert.equal(f.status, 'ready')
        assert.deepEqual(
          f.steps.map((step) => step.stage),
          ['final', 'quality'],
        )
      } else if (used === 100) {
        assert.equal(f.status, 'waiting')
        assert.equal(f.used, 0)
      }
      assert.equal(c.book.calls.length, 0)
    }
  }
})

test('hosted accounts use only their actual subscription windows, including managed Cursor sessions', async () => {
  const { normalizeSnapshot } = await import('../lib/capacity.mjs')
  const people = ['grok', 'mistral', 'vibeGlm', 'neon', 'opus'].map(agent)
  const project = {
    id: 'hosts',
    dir: true,
    boss: 'grok',
    smart: true,
    direct: false,
    rules: { ...rules, strict: true, autoHandoff: true, apiRouting: 'off' },
  }
  const row = (used) => ({
    status: 'ok',
    windows: [windowOf(used, { period: 'month', observed: now - 1000, reset: now + 24 * HOUR })],
  })
  for (const managed of [true, false]) {
    for (const cursor of [5, 75, 99, 100]) {
      for (const mistral of [5, 75, 99, 100]) {
        const c = opts(now)
        const providers = {
          mistral: row(mistral),
          cursor: row(cursor),
          google: row(34),
          claude: row(55),
          grok: row(1),
          glm: row(1),
        }
        if (managed) providers.cursor.status = 'managed_login'
        c.snapshot = normalizeSnapshot({ schema: 1, at: now, providers })
        const scope = { kind: 'squad', requestedParts: 3 }
        const f = await forecast(project, people, c, { scope }, now)
        const calls = (pool) => f.steps.filter((step) => step.pool === pool).length
        assert.equal(calls('grok') + calls('glm'), 0)
        for (const step of f.steps) {
          if (step.id === 'grok') assert.equal(step.pool, 'cursor')
          if (step.id === 'vibeGlm') assert.equal(step.pool, 'mistral')
        }
        if (mistral === 100) assert.equal(calls('mistral'), 0)
        if (managed || cursor === 100) assert.equal(calls('cursor'), 0)
        assert.equal(f.status, 'ready')
        assert.equal(c.book.calls.length, 0)
      }
    }
  }
})
