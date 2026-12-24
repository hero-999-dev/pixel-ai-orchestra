// Deterministic data for local chart tests. Never call this outside an isolated
// in-memory repository. No providers, account credentials or picture data.
export function sampleLedger(c, today = Date.now()) {
  const db = c.repo.db
  if (
    db
      .prepare('PRAGMA database_list')
      .all()
      .some((r) => r.file) ||
    db.prepare('SELECT count(*) n FROM attempts').get().n
  )
    throw Error('A new, in-memory test office is required')
  const d = new Date(today),
    year = d.getFullYear(),
    month = d.getMonth()
  const at = (day, hour = 8) => new Date(year, month, day, hour).getTime()
  const end = Math.min(d.getDate(), 21),
    main = c.current
  const side = c.add(null, 'Orbit')
  c.current = main
  const cast = c.roster(c.project())
  let seq = 0
  const shares = Array.from({ length: end }, (_, i) => 1 + ((i * 19 + 5) % 13))
  const weights = shares.reduce((a, b) => a + b, 0)
  const allocation = (total, i) =>
    Math.floor((total * shares.slice(0, i + 1).reduce((a, b) => a + b, 0)) / weights) -
    Math.floor((total * shares.slice(0, i).reduce((a, b) => a + b, 0)) / weights)
  const add = (id, tokens, project, stamp, stage, extra = {}) => {
    const a = cast.find((x) => x.id === id),
      run = 'fixture-' + ++seq
    const input = Math.floor(tokens * 0.76)
    const meter = { source: 'reported', in: input, out: tokens - input, total: tokens }
    if (id === 'opus') meter.referenceUsd = (tokens * 13) / 1e6
    const ticket = {
      id: run + '-1',
      run,
      thread: run,
      project,
      label: a.name,
      look: a.look,
      stage,
      agent: a.id,
      pool: a.pool,
      model: a.model || 'api-test',
      quotaPool: a.pool,
      scope: 'all',
      mode: 'live',
      at: stamp,
      finished: stamp + 5000,
      busy: false,
      outcome: 'ok',
      meter,
      ...extra,
    }
    c.book.calls.push(ticket)
    return ticket
  }
  add('astra', 560000, main, new Date(year, month - 1, 1).getTime(), 'plan')
  const snapshots = []
  for (let i = 0; i < end; i++) {
    const stamp =
      i === end - 1 ? Math.max(at(end, 0), Math.min(today - 600000, at(end))) : at(i + 1, 8 + (i % 6))
    const snapshot = (n) => {
      const observed = stamp - 300000 + n * 600000
      const meter = (period, used, other = {}) => ({
        period,
        scope: 'all',
        used,
        source: 'service',
        observed,
        reset: at(35),
        ...other,
      })
      const row = (...windows) => ({ status: 'ok', windows })
      const f = shares[i] / weights
      return {
        at: observed,
        schema: 1,
        providers: {
          codex: row(meter('week', 10 + i + n * f * 2)),
          mistral: row(
            meter('month', 10 + i + n * f * 4, {
              money: { currency: 'EUR', cap: 100, used: 10 + i + n * f * 4 },
            }),
          ),
          google: row(meter('h5', 20 + n * f * 18), meter('week', 33 + i + n * f * 5)),
          claude: row(meter('week', 25 + i + n * f * 3)),
          cursor: row(
            meter('month', 2 + i + n * f * 10, {
              money: { currency: 'USD', cap: 30, used: (2 + i + n * f * 10) * 0.3 },
            }),
          ),
        },
      }
    }
    const before = snapshot(0),
      after = snapshot(1)
    snapshots.push(before, after)
    for (const [a, n, stage] of [
      ['astra', 280000, 'plan'],
      ['vibeGlm', 200000, 'branch'],
      ['opus', 220000, 'review'],
      ['neon', 100000, 'branch'],
      ['mistral', 120000, 'reply'],
      ['grok', 80000, 'vote'],
    ]) {
      add(a, allocation(n, i), main, stamp + seq * 5, stage)
    }
    add('sol', allocation(58000, i), 'chat', stamp + 720000, 'chat')
    const cost = allocation(34000, i)
    add('apiGem', cost, side, stamp + 180000, 'branch', {
      pricing: { budget: 50, inputRate: 1, outputRate: 5 },
      cost: (cost * 2) / 1e6,
      hold: false,
    })
  }
  c.repo.saveBook(c.book)
  for (const snapshot of snapshots) c.ledger.observe(snapshot, snapshot.at, c.book)
  return main
}
