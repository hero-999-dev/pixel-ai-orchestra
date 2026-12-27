import { tx, say, intl, percent, countLabel, language } from './i18n.mjs'
// Windowed, project-independent reservations. JS runs this entire path synchronously before any await.
import { fitEvidence, taskDomain } from './benchmarks.mjs'
import { tierRow, tierFit, tierReasons, auditsSmall, auditsSmallWriter } from './tiers.mjs'
import { planPace } from './pace.mjs'
import { trackFor } from './performance.mjs'
import { captureMeter } from './meter.mjs'
import { sameRoute } from './efficiency.mjs'
import {
  applicable,
  caps,
  hours,
  isPaid,
  modelPool,
  quotaPool,
  periods,
  providers,
  supportedImage,
} from './catalog.mjs'
import { REST_BELOW, isLow, isSpent, restAnswer, restEnd, restKey, restsNow } from './rest.mjs'
const H = 3600000,
  life = { h5: H, week: 12 * H, month: 24 * H }
const bounded = (n, a, b) => Math.max(a, Math.min(b, n))
export const blankBook = () => ({ calls: [], sleeps: {}, rates: {}, rests: {}, asked: {} })
export function nextMonth(at) {
  const d = new Date(at)
  return new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime()
}
export const monthStart = (at) => {
  const d = new Date(at)
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime()
}
export class OfficeError extends Error {
  constructor(code, message, until = null) {
    super(message)
    this.code = code
    this.until = until
  }
}
function moneyFor(w, name) {
  if (w.source !== 'service' || w.scope !== 'all' || !['cursor', 'mistral'].includes(name)) return
  const { used, cap, currency } = w.money || {}
  if (!['USD', 'EUR', 'GBP', 'TRY', 'PLN', 'CNY', 'CAD', 'AUD', 'JPY', 'INR', 'CHF'].includes(currency))
    return
  if (!Number.isFinite(used) || !Number.isFinite(cap) || used < 0 || used > 1e9 || cap <= 0 || cap > 1e9)
    return
  return { currency, used, cap }
}
// Token totals per local day that ClaWus counts for the whole computer, office calls
// included. Numbers only. They inform the analysis and never decide a routing.
const HOSTS = ['claude', 'codex', 'google', 'cursor', 'mistral']
const isDay = (id) => {
  if (typeof id !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(id)) return false
  const time = Date.parse(id + 'T00:00:00Z')
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === id
}
function tokenCounts(rows) {
  const out = {}
  for (const name of HOSTS) {
    const three = rows && Object.hasOwn(rows, name) ? rows[name] : null
    if (!Array.isArray(three) || three.length !== 3) continue
    if (three.every((n) => Number.isSafeInteger(n) && n >= 0 && n < 1e13) && three.some(Boolean))
      out[name] = [...three]
  }
  return out
}
function tokenDays(data) {
  if (!data || !(Number(data.at) > 0) || !isDay(data.since)) return
  if (!data.days || typeof data.days !== 'object' || Array.isArray(data.days)) return
  const days = {}
  const ids = Object.keys(data.days).filter((id) => isDay(id) && id >= data.since)
  for (const id of ids.sort().slice(-400)) {
    const counts = tokenCounts(data.days[id])
    if (Object.keys(counts).length) days[id] = counts
  }
  return { at: Number(data.at), since: data.since, days, before: tokenCounts(data.before) }
}
export function normalizeSnapshot(data) {
  const out = { providers: {}, schema: 1, at: Number(data?.at) || 0 }
  if (data?.schema !== 1) return out
  const tokens = tokenDays(data.tokens)
  if (tokens) out.tokens = tokens
  // ClaWus measures the five host accounts only. Discard retired provider
  // entries in snapshots created before 2.1.4, never reassign their usage.
  for (const name of HOSTS) {
    const row = data.providers?.[name]
    if (!row) continue
    const managed = name === 'cursor' && row.status === 'managed_login'
    const list = !managed && Array.isArray(row.windows) ? row.windows : []
    const sanitize = (w) => ({
      scope: w.scope,
      period: w.period,
      used: w.used,
      money: moneyFor(w, name),
      reset: Number.isFinite(w.reset) ? w.reset : null,
      observed: w.observed,
      source: ['header', 'service', 'manual', 'snapshot'].includes(w.source) ? w.source : 'snapshot',
    })
    out.providers[name] = {
      manual: row.manual === true,
      status: managed
        ? 'managed_login'
        : ['ok', 'missing', 'unavailable', 'disabled', 'signed_out', 'blocked'].includes(row.status)
          ? row.status
          : 'missing',
      windows: list
        .filter(
          (w) =>
            w &&
            Object.hasOwn(hours, w.period) &&
            (['all', 'fable', 'haiku', 'opus', 'sonnet', 'argon', 'gemini', 'neon', 'external'].includes(
              w.scope,
            ) ||
              (name === 'cursor' &&
                w.period === 'month' &&
                w.source === 'service' &&
                ['auto', 'api'].includes(w.scope))) &&
            Number.isFinite(w.used) &&
            w.used >= 0 &&
            w.used <= 100 &&
            w.observed > 0 &&
            Number.isFinite(w.observed),
        )
        .slice(0, 32)
        .map(sanitize),
    }
  }
  return out
}
// ClaWus may be unable to read the Cursor plan, or keep an old reading for weeks.
// Then the CLI's own reading fills the gap. A manual, deliberately disabled or
// current ClaWus row wins; between two old readings the newer one stays.
export function withCursorQuota(snapshot, w, now = Date.now()) {
  const row = snapshot.providers.cursor
  const base = row?.via === 'cli' ? row.under : row
  const current = (x) => x.observed <= now + 120000 && now - x.observed < life.month && !(x.reset && x.reset <= now)
  const months = (base?.windows || []).filter((x) => x.period === 'month')
  const keep =
    !w ||
    base?.manual ||
    base?.status === 'disabled' ||
    months.some(current) ||
    (!current(w) && months.some((x) => x.observed >= w.observed))
  if (keep) {
    if (base === row) return snapshot
    const providers = { ...snapshot.providers, cursor: base }
    if (!base) delete providers.cursor
    return { ...snapshot, providers }
  }
  const cursor = { manual: false, status: current(w) ? 'ok' : 'unavailable', windows: [w], via: 'cli', under: base }
  return { ...snapshot, providers: { ...snapshot.providers, cursor } }
}
// The CLI share is read with the model list every 15 minutes. A failed reading or
// a passed reset is retried sooner, but not forever.
export function cursorReadDue({ checked = 0, share, misses = 0 }, now = Date.now()) {
  const age = now - checked
  if (age > 15 * 60000) return true
  if (age < 2 * 60000) return false
  const passed = share?.reset && share.reset <= now && now - share.reset < H / 2
  return !!passed || (misses > 0 && misses < 4)
}
export function costBound(config, inputBytes = caps.input, images = 0) {
  // Conservative estimate, not the vendor's invoice. Unknown usage keeps this amount reserved.
  const dollars =
    (inputBytes + 1024 + images * 8192) * Number(config.inputRate) + caps.output * Number(config.outputRate)
  return Math.ceil(dollars) / 1e6
}
export function measuredCost(config, usage, estimate) {
  if (!(usage?.in > 0 && Number.isFinite(usage.out) && usage.out >= 0)) return estimate
  return Math.ceil(usage.in * config.inputRate + usage.out * config.outputRate) / 1e6
}
export function pressureEstimate(book, a, w, stage, now = Date.now()) {
  // Use account deltas only as a conservative tie-breaker / reserve increase. The measured
  // window remains authoritative. Ignore isolated jumps from another program on the account.
  const key = [a.pool, w.period, w.scope].join('/')
  const samples = (book.rates?.[key] || []).filter((s) => s.at > now - 28 * 86400000 && s.at <= now + 120000)
  if (samples.length < 3) return null
  const costs = samples.map((s) => s.points / s.tokens).sort((a, b) => a - b)
  const median = costs[Math.floor(costs.length / 2)]
  const samplesForPlan = book.history ? [...book.history, ...book.calls].slice(-500) : book.calls.slice(-500)
  const relevant = samplesForPlan.filter(
    (c) =>
      c.mode === 'live' &&
      sameRoute(c, a) &&
      c.outcome === 'ok' &&
      c.meter?.source === 'reported' &&
      c.meter.total > 0,
  )
  const similar = stage ? relevant.filter((c) => c.stage === stage) : []
  const sizes = (similar.length >= 3 ? similar : relevant)
    .slice(-25)
    .map((c) => c.meter.total)
    .sort((a, b) => a - b)
  if (sizes.length < 3) return null
  const likely = sizes[Math.floor(sizes.length * 0.65)]
  return {
    samples: samples.length,
    typical: likely,
    points: bounded(Math.ceil(likely * median * 100) / 100, 0.01, 20),
  }
}
const allowedName = /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,87}$/
// Summarize the same account only once per synchronous scheduling decision. The
// index deliberately does not survive a booking, settlement or clock change.
export function withCapacity(ctx, now = ctx.now ?? Date.now()) {
  if (ctx.index && ctx.now === now) return ctx
  const index = new Map(),
    month = monthStart(now)
  const start = { h5: now - 5 * H, week: now - 168 * H, month }
  const since = now - 32 * 24 * H
  for (const c of ctx.book.calls) {
    if (c.at <= since) continue
    const key = c.mode + '/' + c.pool
    let account = index.get(key)
    if (!account) {
      const prefs = ctx.policies?.[c.pool] || {}
      const windows = c.mode === 'demo' ? [] : ctx.snapshot?.providers?.[c.pool]?.windows || []
      const local = Object.keys(hours)
        .filter((id) => prefs[id] > 0)
        .map((id) => ({ id, from: start[id], count: 0, oldest: Infinity }))
      account = {
        spent: 0,
        groups: new Map(),
        local,
        windows,
        pending: new Map(),
        perCall: Number(prefs.perCall) || 1,
      }
      index.set(key, account)
    }
    if (c.at >= month) account.spent += c.cost || 0
    if (c.busy || c.at > start.h5) {
      const pool = c.quotaPool || c.pool
      let group = account.groups.get(pool)
      if (!group) {
        group = { active: 0, recent: 0 }
        account.groups.set(pool, group)
      }
      if (c.at > start.h5) group.recent++
      if (c.busy) group.active++
    }
    for (const slot of account.local)
      if (c.busy || c.at > slot.from || (slot.id === 'month' && c.at === slot.from)) {
        slot.count++
        slot.oldest = Math.min(slot.oldest, c.at)
      }
    for (const w of account.windows) {
      if (!c.busy && (c.finished || c.at) <= w.observed) continue
      if (w.scope !== 'all' && w.scope !== c.scope && !(w.scope === 'gemini' && c.scope === 'neon')) continue
      const units = c.units?.[w.period + '/' + w.scope] || account.perCall
      account.pending.set(w, (account.pending.get(w) || 0) + units)
    }
  }
  return { ...ctx, now, index }
}
export function statusOf(a, ctx) {
  const { book, snapshot, connections, policies = {}, mode, now = Date.now(), rules = {} } = ctx
  const prefs = policies[a.pool] || {}
  const practice = mode === 'demo'
  const account = connections?.[a.pool]
  const paid = isPaid(a.pool)
  const key = mode + '/' + a.pool
  const current = withCapacity(ctx, now).index.get(key)
  const previous = ctx.history?.get(key)
  const spent = (current?.spent || 0) + (previous?.spent || 0)
  const windows = [],
    reasons = []
  const block = (message, until = 0) => reasons.push({ message, until })
  if (!a.enabled) block(tx('Ekipte kapalı'))
  if (!practice) {
    if (!account?.ready) block(providers[a.pool]?.key ? tx('Anahtar tanımlı değil') : tx('CLI bulunamadı'))
    if (!allowedName.test(a.model) && !(!a.model && ['mistral', 'grok'].includes(a.pool)))
      block(tx('Model kimliği gerekli'))
    const state = snapshot.providers[a.pool]?.status
    // The local Cursor agent and the editor's billing dashboard use distinct sessions.
    // A dashboard error provides no evidence about CLI sign-in. Strict mode below
    // still requires a current measurement even when the CLI has a model catalogue.
    if (account?.access === 'signed_out' || (state === 'signed_out' && a.pool !== 'cursor'))
      block(tx('Oturum açılmalı'))
    if (state === 'blocked') block(tx('Sağlayıcı erişimi durdurdu'))
    if (prefs.off) block(tx('Bağlantı kapalı'))
  }
  const group = quotaPool(a)
  const ongoing = current?.groups.get(group),
    baseline = previous?.groups.get(group)
  const recent = (ongoing?.recent || 0) + (baseline?.recent || 0)
  const active = (ongoing?.active || 0) + (baseline?.active || 0)
  const cooldown = book.sleeps[mode + ':' + group]
  if (cooldown?.until > now)
    block(cooldown.estimated ? tx('Kota molası · tahmini') : tx('Kota molası'), cooldown.until)
  const budget = Number(prefs.budget) || 0
  let amount = 0
  if (paid && !practice) {
    if (rules.apiRouting === 'off') block(tx('Bu projede ücretli API kapalı'))
    if (!prefs.useApi || !budget || !(prefs.inputRate > 0) || !(prefs.outputRate > 0))
      block(tx('API bütçesi ve birim fiyat gerekiyor'))
    else {
      amount = costBound(prefs, ctx.inputBytes, ctx.images)
      if (Math.round((spent + amount) * 1e6) > Math.floor(budget * 1e6))
        block(tx('Aylık API bütçesi'), amount <= budget ? nextMonth(now) : 0)
      if (
        rules.apiLimit > 0 &&
        (ctx.taskMicros || 0) + Math.round(amount * 1e6) > Math.round(rules.apiLimit * 1e6)
      )
        block(tx('Görevin API tavanı'))
      windows.push({
        period: 'month',
        scope: 'all',
        used: Math.min(100, (spent / budget) * 100),
        source: 'ledger',
        projected: Math.min(100, ((spent + amount) / budget) * 100),
        observed: now,
        reset: nextMonth(now),
        fresh: true,
      })
    }
  }
  let hasReported = false
  const pendingWindows = []
  for (const w of practice ? [] : applicable(snapshot, a)) {
    const expired = w.reset && w.reset <= now
    const fresh = !expired && now >= w.observed - 120000 && now - w.observed < life[w.period]
    if (fresh) hasReported = true
    // A current short window cannot confirm the renewal of a separate weekly
    // limit. Give the tray a bounded chance to publish its next reading.
    else if (rules.strict && !paid) pendingWindows.push(w)
    // Include in-flight calls even if a new measurement arrived after they started.
    const forecast = pressureEstimate(book, a, w, ctx.stage, now)
    const reserveUnits = Number(prefs.perCall) || Math.max(1, forecast?.points || 0)
    const extra = (current?.pending.get(w) || 0) + (previous?.pending.get(w) || 0)
    const projected = Math.min(100, w.used + extra)
    // PAO-65A and 71A: the measured share decides, and only the owner's answer or
    // a quota that is entirely used puts the account to rest.
    const restId = restKey(a.pool, w)
    const low = isLow(w, now)
    const answer = low ? restAnswer(book, restId, now) : ''
    const row = { ...w, fresh, expired: !!expired, projected, forecast, reserveUnits, key: restId, low, answer }
    windows.push(row)
    if (restsNow(row))
      block(
        (isSpent(row)
          ? say('{window} kotası bitti', { window: periods[w.period] })
          : say('{window} · senin kararınla molada', { window: periods[w.period] })) +
          (w.scope === 'all' ? '' : ' · ' + w.scope),
        restEnd(w),
      )
  }
  // Manual local call limits are independent constraints, never made-up provider percentages.
  for (const [key, n] of Object.entries(hours)) {
    const maximum = Number(prefs[key] || 0)
    if (!maximum || practice) continue
    const present = current?.local.find((v) => v.id === key),
      prior = previous?.local.find((v) => v.id === key)
    const count = (present?.count || 0) + (prior?.count || 0)
    const oldest = Math.min(present?.oldest ?? Infinity, prior?.oldest ?? Infinity)
    const reset = key === 'month' ? nextMonth(now) : count ? oldest + n * H : null
    const used = bounded((count / maximum) * 100, 0, 100)
    windows.push({
      period: key,
      used,
      projected: used,
      reset,
      scope: 'all',
      fresh: true,
      source: 'local',
      count,
      maximum,
    })
    if (count >= maximum) block(say('Yerel {window} sınırı', { window: language() === 'de' ? periods[key] : periods[key].toLocaleLowerCase(intl()) }), reset)
  }
  let recheckAt = 0
  // PAO-71A: a known rest already decides and has its own end; a missing reading would
  // only hide that end. The strict rule is asked again when the rest is over.
  const resting = windows.some(restsNow)
  if (pendingWindows.length && !resting) {
    const automatic = pendingWindows.every(
      (w) => w.source !== 'manual' && w.reset && w.reset <= now && now < w.reset + 600000,
    )
    if (automatic) recheckAt = now + 60000
    const missing = [...new Set(pendingWindows.map((w) => periods[w.period]))]
    block(tx('Güncel ölçüm bekleniyor') + ' · ' + missing.join(', '), recheckAt)
  } else if (!practice && rules.strict && !paid && !hasReported && !resting) {
    block(tx('Güncel ölçüm yok'))
    reasons.at(-1).unmeasured = true
  }
  const known = windows.filter((w) => w.fresh)
  // Never encourage spending a paid API budget or a local call ceiling before reset.
  const pace =
    !paid && !practice && rules.pacing !== false
      ? planPace(
          windows.filter((w) => w.source !== 'local' && w.source !== 'ledger'),
          now,
        )
      : null
  const rest = known.length ? Math.min(...known.map((w) => 100 - w.projected)) : practice ? 100 : 43
  const density = known.length
    ? Math.min(
        ...known.map((w) => {
          const f = w.reset ? bounded((w.reset - now) / (hours[w.period] * H), 0.02, 1) : 1
          return 100 - w.projected - f * 100
        }),
      )
    : 0
  const pressure =
    active * 32 + Math.min(recent, 40) * 1.8 + Math.max(0, ...known.map((w) => w.forecast?.points || 0)) * 0.9
  // Keep the full cost of low headroom and heavy use. A completely unused
  // monthly plan should not win every branch over a healthy shorter window
  // solely because its reset is further along in the billing cycle.
  const healthy = (REST_BELOW + 100) / 2
  const surplus = known.length ? Math.max(0, rest - healthy) * 0.63 + Math.max(0, density - 10) * 0.23 : 0
  const readyAt =
    reasons.length && reasons.every((r) => r.until > now) ? Math.max(...reasons.map((r) => r.until)) : 0
  return {
    id: a.id,
    pool: a.pool,
    windows,
    known: hasReported && !pendingWindows.length,
    rest,
    spent,
    budget,
    amount,
    active,
    recent,
    ready: !reasons.length,
    // Blocked only because strict mode has no current reading: missing
    // evidence, not a full quota. Does not change the ready decision.
    unmeasured: reasons.length > 0 && reasons.every((r) => r.unmeasured === true),
    until: readyAt,
    rechecking: !!recheckAt && readyAt === recheckAt,
    estimated: !!(readyAt && cooldown?.estimated && cooldown.until === readyAt),
    reason: reasons.map((r) => r.message).join(' · '),
    surplus,
    pace: pace?.period ? pace : null,
    score: rest * 0.63 + density * 0.23 - pressure - (paid ? 12 : 0),
  }
}
export function rank(ctx, job, call) {
  const scan = withCapacity(ctx)
  const candidates = job.team.filter(
    (a) => a.enabled && !call.exclude?.includes(a.id) && (!call.force || a.id === call.force),
  )
  const thisRun = ctx.book.calls.filter((c) => c.run === job.id)
  const taskMicros = thisRun.reduce((sum, c) => sum + Math.round((c.cost || 0) * 1e6), ctx.pastMicros || 0)
  const subscriptionsFirst = job.mode === 'live' && job.rules.apiRouting === 'fallback'
  const domain = taskDomain(job, call)
  const row = tierRow(job, call)
  const scored = candidates.map((a) => {
    const q = statusOf(a, {
      ...scan,
      taskMicros,
      mode: job.mode,
      rules: job.rules,
      stage: call.stage,
      images: call.usePhotos ? job.attachments.length : 0,
    })
    const n = thisRun.filter((c) => (c.quotaPool || c.pool) === quotaPool(a)).length,
      own = thisRun.filter((c) => c.agent === a.id).length
    if (call.usePhotos && job.attachments.length && !supportedImage(a)) {
      q.ready = false
      q.reason = tx('Görsel desteği yok')
      q.until = 0
    }
    const fit = (a.id === call.prefer ? 13 : 0) + (a.role === call.role ? 7 : 0)
    const evidence = job.mode === 'live' && job.rules.benchmarks !== false ? fitEvidence(a, domain) : null
    const tier = tierFit(a, row)
    if (tier && evidence) evidence.tier = tier.tier
    const record =
      job.mode === 'live' && !call.force && job.rules.learning !== false
        ? trackFor(ctx.profiles, job.projectId, a, job.request, call.stage)
        : null
    const learned =
      record?.eligible >= 3 && record.points ? { points: record.points, count: record.eligible } : null
    const score =
      q.score +
      (learned?.points || 0) +
      (tier?.points || 0) +
      (call.force ? 0 : q.pace?.points || 0) +
      fit -
      n * 8 -
      own * 4 -
      (call.already?.includes(quotaPool(a)) ? 44 : 0) -
      (call.usedIds?.includes(a.id) ? 90 : 0) -
      // The manager is saved for its own delivery. A lighter manager writing light
      // work is that delivery (PAO-30B rule 4).
      (a.id === job.boss && !call.force && !(row?.reason === 'light' && ['chat', 'final'].includes(call.stage) && ['support', 'light'].includes(tier?.tier))
        ? 22
        : 0)
    return { agent: a, q, score, evidence, learned, tier }
  })
  // Only soften the surplus bonus when there is applicable evidence for a
  // real choice. Never alter the reserve, active holds or explicit selection.
  const hasEvidence =
    !call.force && scored.some((x) => x.q.ready && (x.evidence?.bench != null || x.evidence?.cursor != null))
  if (hasEvidence) {
    const weight = call.stage === 'quality' ? 1.5 : call.stage === 'branch' ? 1.2 : 1
    for (const x of scored) x.score += (x.evidence?.points || 0) * weight - x.q.surplus * 0.85
  }
  // PAO-47A rules 2 and 3: below the paid and independence order, above the score.
  // PAO-49A rule 6: Sonnet takes that place when GLM wrote the small job.
  const lifts = call.sonnet ? auditsSmallWriter : auditsSmall
  const lifted = (x) => x.q.ready && !isPaid(x.agent.pool) && lifts(x.agent)
  const order = (small) => (a, b) => {
    // Explicit manager/author choices reduce the candidate set before sorting.
    // Otherwise an available subscription wins over even a high-scoring paid API.
    if (subscriptionsFirst && isPaid(a.agent.pool) !== isPaid(b.agent.pool))
      return isPaid(a.agent.pool) ? 1 : -1
    if (call.stage === 'quality' && call.usedIds?.length) {
      const prior = Number(call.usedIds.includes(a.agent.id)) - Number(call.usedIds.includes(b.agent.id))
      if (prior) return prior
    }
    return (small && Number(lifted(b)) - Number(lifted(a))) || b.score - a.score
  }
  scored.sort(order(false))
  if ((call.small || call.sonnet) && call.stage === 'quality' && !call.force) {
    const usual = scored.find((x) => x.q.ready)
    scored.sort(order(true))
    const first = scored.find((x) => x.q.ready)
    // Rule 6: named only when the order changed who audits.
    if (first !== usual) first.small = call.sonnet ? 'sonnet' : 'small'
  }
  // PAO-49A rule 9: only the GLM seats are left to choose from here.
  if (call.small && call.stage === 'final') for (const x of scored) x.small = 'writer'
  return scored
}
export function reserve(ctx, job, call) {
  if (job.used >= job.rules.maxCalls)
    throw new OfficeError('limit', tx('Çağrı tavanına ulaşıldı. Kaldığı yerden sürdürmek için ek hak ver.'))
  const list = rank(ctx, job, call)
  const selected = list.find((v) => v.q.ready)
  if (!selected) {
    const timed = list.filter((v) => v.q.until)
    const until = timed.length ? Math.min(...timed.map((v) => v.q.until)) : null
    const details = list
      .slice(0, 4)
      .map((v) => v.agent.name + ' · ' + v.q.reason)
      .join(' / ')
    throw new OfficeError(until ? 'waiting' : 'blocked', details || tx('Uygun çalışan kalmadı.'), until)
  }
  const { agent, q, evidence, learned, tier } = selected
  const reason = selected.small || tier?.reason
  const at = ctx.now ?? Date.now()
  const attempt = job.used + 1
  const ticket = {
    id: job.id + '-' + attempt,
    agent: agent.id,
    run: job.id,
    workflow: job.discuss ? 'discuss' : job.smart?.kind || (job.direct ? 'solo' : job.rules.pair ? 'pair' : 'crew'),
    pool: agent.pool,
    quotaPool: quotaPool(agent),
    scope: modelPool(agent),
    at,
    project: job.projectId,
    thread: job.thread || job.id,
    model: agent.model,
    effort: agent.effort || undefined,
    label: agent.name,
    look: agent.look,
    busy: true,
    mode: job.mode,
    stage: call.stage,
    cost: q.amount,
    units: Object.fromEntries(
      q.windows.filter((w) => w.reserveUnits).map((w) => [w.period + '/' + w.scope, w.reserveUnits]),
    ),
  }
  if (q.amount) {
    const prefs = ctx.policies[agent.pool]
    ticket.pricing = { inputRate: prefs.inputRate, outputRate: prefs.outputRate, budget: prefs.budget }
    ticket.hold = true
  }
  const why = call.force
    ? tx('Sabit seçim')
    : job.mode === 'demo'
      ? tx('Prova dağılımı')
      : (q.known
          ? say('Kalan en dar pencere {left}', { left: percent(q.rest) })
          : tx('Yerel dağıtım')) +
        ' · ' +
        say('5 saatte {calls}', { calls: countLabel(q.recent, 'çağrı', 'call') })
  const preferred = call.prefer ? list.find((v) => v.agent.id === call.prefer && !v.q.ready) : null
  const allocation = {
    agent,
    ticket,
    why:
      why +
      (!call.force && evidence?.bench != null ? ' · BenchLM ' + evidence.bench.toLocaleString(intl()) : '') +
      (!call.force && evidence?.cursor != null ? ' · CursorBench ' + percent(evidence.cursor, 1) : '') +
      (!call.force && q.pace?.points
        ? ' · ' +
          (q.pace.points > 0 ? tx('Yenileme avantajı') + ' +' : tx('Kota koruması') + ' ') +
          q.pace.points
        : '') +
      (learned
        ? ' · ' +
          tx('Proje deneyimi') +
          ' ' +
          (learned.points > 0 ? '+' : '') +
          learned.points.toLocaleString(intl()) +
          ' (' +
          learned.count +
          ')'
        : '') +
      (reason ? ' · ' + tx(tierReasons[reason]) : ''),
    evidence: !call.force ? evidence : undefined,
    skipped: preferred?.q.reason,
    alternatives: list
      .filter((v) => !v.q.ready)
      .slice(0, 5)
      .map((v) => v.agent.name + ' · ' + v.q.reason),
  }
  ctx.book.calls.push(ticket)
  job.used = attempt
  return allocation
}
export function settle(ctx, ticket, usage, error, prompt = '', answer = '') {
  const now = ctx.now ?? Date.now()
  ticket.busy = false
  ticket.finished = now
  ticket.outcome = error?.code || 'ok'
  ticket.meter = captureMeter(ticket, usage, prompt, answer)
  // PAO-45A rule 12: kept beside the meter, never added to its total.
  if (Number.isSafeInteger(usage?.steps) && usage.steps >= 0) ticket.steps = usage.steps
  if (usage?.sub) ticket.sub = usage.sub
  // PAO-70A: did the CLI offer the workflow tool at all?
  if (typeof usage?.workflows === 'boolean') ticket.workflows = usage.workflows
  if (ticket.cost) {
    const rates = ticket.pricing || ctx.policies?.[ticket.pool]
    if (rates && ticket.meter.source === 'reported' && ticket.meter.in > 0 && ticket.meter.out != null) {
      ticket.cost = measuredCost(rates, ticket.meter, ticket.cost)
      ticket.hold = false
    }
  }
  if (error?.code === 'quota') {
    const key = ticket.mode + ':' + (ticket.quotaPool || ticket.pool)
    const previous = ctx.book.sleeps[key]
    const exact = Number.isFinite(error.until) && error.until > now && error.until <= now + 32 * 24 * H
    // Concurrent GLM and Mistral calls can finish in either order. Never let
    // an uncertain cooldown supersede a provider's dated reset, or shorten it.
    const until = exact ? Math.max(now + 1000, error.until) : now + 15 * 60000
    if (
      previous?.until > now &&
      (!previous.estimated || !exact) &&
      ((!previous.estimated && !exact) || previous.until >= until)
    )
      return
    ctx.book.sleeps[key] = {
      until,
      reason: exact ? tx('Kota molası') : tx('Kota molası · tahmini'),
      estimated: !exact,
    }
  }
}
