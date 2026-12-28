import { createJob, Workflow } from './workflow.mjs'
import { estimateCalls, isPaid, normalizeRules, quotaPool, distinctModels, supportedImage } from './catalog.mjs'
import { safeScope, previewStep, quotaSummary } from './smart.mjs'
import { stepReference, summarizeReferences } from './call-estimates.mjs'
import { planTarget } from './token-target.mjs'
import { statusOf, withCapacity } from './capacity.mjs'
import { leaderDue } from './leader.mjs'
import { planSmallWriter } from './small-writer.mjs'
import { tierOf } from './tiers.mjs'
import { tx } from './i18n.mjs'

// A private scheduling exercise runs through the same stage and reservation
// code as a real turn. It has no project content, persistent store or provider.
async function scheduleOnly({ job, call }) {
  let reply = { answer: 'ok' }
  if (call.stage === 'plan') {
    reply = {
      summary: 'ok',
      vision: 'ok',
      parts: Array.from({ length: job.rules.parts }, (_, i) => ({ title: String(i + 1), brief: 'ok' })),
    }
  } else if (call.stage === 'quality') {
    reply.verdict = 'pass'
    reply.checks = ['ok']
  } else if (call.stage === 'vote') {
    reply.choice = call.choices[0].id
  } else if (call.stage === 'opinion') {
    // Never the early end: the forecast shows the most a discussion can use.
    reply.stance = 'partly'
    reply.objections = [{ text: 'ok' }]
  } else if (call.stage === 'options') {
    reply.options = ['1', '2'].map((title) => ({ title, steps: [{ title: 'ok', brief: 'ok' }] }))
  } else if (call.stage === 'ballot') {
    reply.choice = 'O1'
  } else if (call.stage === 'joint') {
    reply.steps = [{ title: 'ok', brief: 'ok' }]
  }
  return { text: JSON.stringify(reply) }
}
function reading(w) {
  return [w.period, w.scope, w.source].join('/')
}
function projectedGroup(rows, before, after) {
  const list = new Map()
  for (const a of rows) {
    const pre = before.get(a.id)
    for (const w of after.get(a.id).windows) {
      if (!w.fresh || list.has(reading(w))) continue
      const start = pre.windows.find((v) => reading(v) === reading(w))
      if (!start) continue
      list.set(reading(w), {
        period: w.period,
        scope: w.scope,
        source: w.source,
        reset: w.reset,
        start: start.projected,
        projected: w.projected,
        count: w.count,
        maximum: w.maximum,
        samples: w.forecast?.samples || 0,
      })
    }
  }
  return [...list.values()].sort((a, b) => b.projected - a.projected)
}
export async function forecast(project, team, source, options = {}, now = Date.now(), smallTarget = () => false) {
  const enabled = team.filter((a) => a.enabled)
  const pools = new Set(enabled.map((a) => a.pool))
  const rules = normalizeRules({
    ...project.rules,
    strict: typeof options.strict === 'boolean' ? options.strict : project.rules.strict,
    reviewAll: typeof options.reviewAll === 'boolean' ? options.reviewAll : !!project.rules.reviewAll,
    reviewPlan: project.smart && !!project.rules.reviewPlan,
  })
  const photos = Math.max(0, Math.min(4, Math.trunc(Number(options.photos) || 0)))
  const discuss = !project.direct && !project.smart && rules.discuss
  rules.discuss = discuss
  const expected = estimateCalls(rules, project.direct, discuss ? distinctModels(enabled) : 0)
  // Keep the historical index read-only. Only a short tail is needed for model
  // sizing, and every forecast ticket lives in its own empty book.
  const calls = source.book.calls.filter(
    (c) => c.mode === 'live' && pools.has(c.pool) && (c.busy || c.at > now - 32 * 86400000),
  )
  const history = withCapacity({ ...source, book: { calls } }, now + 1).index
  const book = structuredClone({ ...source.book, calls: [], history: calls.slice(-500) })
  const ctx = {
    book,
    mode: 'live',
    forecast: true,
    rules,
    now: now + 1,
    snapshot: source.snapshot,
    connections: source.connections,
    policies: source.policies,
    profiles: source.profiles,
    capabilities: source.capabilities,
    history,
  }
  const scan = () => {
    const indexed = withCapacity(ctx)
    return new Map(enabled.map((a) => [a.id, statusOf(a, indexed)]))
  }
  const before = scan()
  const base = {
    at: now,
    code: options.code === true || (!!project.smart && options.scope?.code === true),
    benchmarks: rules.benchmarks,
    expected,
    strict: rules.strict,
    reviewAll: rules.reviewAll,
    photos,
    apiLimit: rules.apiLimit,
    apiRouting: rules.apiRouting,
    // docs/karar-PAO-23A.md rule 6. Shown only; never an input to the plan.
    tokenTarget: rules.tokenTarget,
    eligible: [...before.values()].filter((q) => q.ready).length,
    workers: enabled.length,
    ceiling: discuss ? expected + 1 : !project.direct && rules.pair ? 2 : rules.maxCalls,
    leader: project.boss,
    // PAO-69A rule 3: the owner agrees to this many calls before the discussion starts.
    ...(discuss ? { needsConsent: expected > rules.maxCalls } : {}),
  }
  let job
  try {
    job = createJob({
      project: { id: project.id, name: '', direct: project.direct, smart: project.smart, dir: !!project.dir },
      mode: 'live',
      boss: project.boss,
      team: enabled,
      rules,
      // Only fixed classifications and counts are accepted. Never read or
      // propagate the user's draft, project content or attachments.
      request: base.code ? 'code' : 'check',
      attachments: Array(photos).fill({}),
      available: distinctModels(enabled.filter((a) => before.get(a.id).ready)),
      scope: project.smart ? safeScope(options.scope) : undefined,
      askLeader: false,
      // PAO-49A rule 10: a yes or no from the caller, never the draft itself.
      smallTarget,
      callsOK: discuss ? expected : undefined,
    })
  } catch (e) {
    // PAO-23B item 5: no plan, so no reference: "no estimate" next to the target.
    return {
      ...base,
      status: 'blocked',
      reason: e.message,
      used: 0,
      steps: [],
      groups: [],
      reserve: 0,
      targetCheck: planTarget(null, rules.tokenTarget),
    }
  }
  if (job.smart) {
    // Before the plan is shown: a GLM writer brings an audit with it.
    planSmallWriter({ ...ctx, rules: job.rules }, job)
    base.smart = job.smart
    base.expected = job.smart.expected
    const lead = enabled.find((a) => a.id === project.boss)
    const able = enabled.filter((a) => before.get(a.id).ready && !isPaid(a.pool) && tierOf(a) && (!photos || supportedImage(a)))
    if (leaderDue(job, rules.maxCalls) && able.includes(lead) && distinctModels(able) > 1) base.asksLeader = true
    base.ceiling = job.smart.ceiling
    base.next = previewStep(job.smart, {
      reviewPlan: rules.reviewPlan,
      strict: rules.strict,
      // Only accounts that could take the first call: image capable when
      // images are attached, and only the manager without automatic handoff.
      quota: quotaSummary(
        enabled
          .filter((a) => (rules.autoHandoff || a.id === project.boss) && (!photos || supportedImage(a)))
          .map((a) => before.get(a.id)),
      ),
    })
    // Exercise the post-approval path without recording a real approval.
    job.approvedPlan = true
  }
  const steps = []
  const wf = new Workflow({
    context: () => ctx,
    save: () => {},
    photos: () => [],
    turn: (req) => {
      // PAO-25C item 2: the reference is the seat's, not the stage-lowered copy.
      const { call } = req
      const agent = req.job.team.find((a) => a.id === req.agent.id) || req.agent
      const step = req.job.events.findLast(
        (e) => e.type === 'route' && e.actor === agent.id && e.stage === call.stage,
      )
      steps.push({
        id: agent.id,
        reference: stepReference(source.profiles, project.id, agent, req.job.request, call.stage),
        why: step?.why,
        domain: step?.evidence?.domain,
        stage: call.stage,
        index: call.branch ?? call.index,
        round: call.round,
        pool: agent.pool,
        from: call.handover?.from,
      })
      return scheduleOnly(req)
    },
  })
  await wf.run(job, new AbortController().signal)
  const tickets = book.calls
  const after = scan(),
    groups = []
  for (const key of new Set(tickets.map((t) => t.quotaPool))) {
    const items = tickets.filter((t) => t.quotaPool === key)
    const agents = enabled.filter((a) => quotaPool(a) === key && items.some((t) => t.agent === a.id))
    const { pool } = items[0]
    groups.push({
      id: key,
      pool,
      calls: items.length,
      paid: isPaid(pool),
      agents: agents.map((a) => ({ id: a.id, calls: items.filter((x) => x.agent === a.id).length })),
      unmetered: !isPaid(pool) && agents.some((a) => !before.get(a.id).known),
      reserve: items.reduce((sum, t) => sum + (t.cost || 0), 0),
      windows: projectedGroup(agents, before, after),
    })
  }
  const unavailable = enabled
    .filter((a) => !before.get(a.id).ready)
    .map((a) => {
      const q = before.get(a.id)
      return {
        id: a.id,
        pool: a.pool,
        reason: q.reason,
        until: q.until,
        estimated: q.estimated,
        rechecking: q.rechecking,
      }
    })
  const missingAudit = job.quality?.verdict === 'unavailable'
  const complete = ['review', 'done'].includes(job.status) && !missingAudit
  const status = complete ? 'ready' : missingAudit ? job.quality.code || 'blocked' : job.status
  // A blocked forecast never recommends production: keep only a wait step.
  if (status === 'blocked' && base.next && base.next.step !== 'wait') delete base.next
  const reference = summarizeReferences(steps, complete && steps.length === tickets.length)
  return {
    ...base,
    used: tickets.length,
    reference,
    targetCheck: planTarget(reference, rules.tokenTarget),
    steps,
    groups,
    unavailable,
    reserve: groups.reduce((sum, g) => sum + g.reserve, 0),
    status,
    stage: job.stage,
    wake: job.wake,
    reason: complete ? '' : job.quality?.answer || job.problem || tx('Uygun çalışan kalmadı.'),
  }
}
