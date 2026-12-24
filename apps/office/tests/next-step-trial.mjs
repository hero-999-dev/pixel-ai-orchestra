// Offline trial for lib/next-step.mjs (docs/karar-PAO-21B.md, Kabul ve deney 3).
// Walks fixed scenarios through nextStep until stop, ask, wait or keep and counts
// the model calls each walk would make. Counterfactual estimate, not a meter
// reading: no model is called, no file is touched, no token number is invented.
// Run: node apps/office/tests/next-step-trial.mjs
import { nextStep } from '../lib/next-step.mjs'

const PASS = { status: 'passed', trusted: true }
const FAIL = { status: 'failed', trusted: true }
const END = ['stop', 'ask', 'wait', 'keep']

// Starting plan calls per the convention in lib/smart.mjs (decide -> expected):
// solo 1, pair 2, squad 3 + parts. Crew depends on saved rules, so it stays unknown.
const planCalls = (kind, parts) =>
  kind === 'solo' ? 1 : kind === 'pair' ? 2 : kind === 'squad' ? 3 + parts : null

const start = {
  risk: false,
  planned: 'pair',
  explicit: {},
  attempts: 0,
  proposal: true,
  modules: 1,
  test: null,
  testable: false,
  failures: 0,
  uncertain: false,
  disagreement: false,
  review: null,
  specialist: false,
  council: false,
  callsLeft: 12,
  quota: 'ok',
  strict: false,
  tokensLeft: null,
  estimate: {},
}

// tests: check result of each new delivery (produce, fix, specialist, council).
// reviews: verdict of each review call. after: state patch after the first delivery.
const scenarios = [
  { name: 'low risk, tests pass first time', planned: 'pair', tests: [PASS] },
  { name: 'low risk, one failed test, then pass', planned: 'pair', tests: [FAIL, PASS] },
  { name: 'high risk, tests pass, review pass', planned: 'pair', state: { risk: true }, tests: [PASS], reviews: ['pass'] },
  {
    name: 'high risk, review asks revision once',
    planned: 'pair',
    state: { risk: true },
    tests: [PASS, PASS],
    reviews: ['revise', 'pass'],
  },
  {
    name: 'repeated failure up to council',
    planned: 'squad',
    parts: 2,
    state: { modules: 2 },
    tests: [FAIL, FAIL, FAIL, FAIL],
  },
  {
    name: 'method split, multi-module job',
    planned: 'squad',
    parts: 3,
    state: { modules: 3 },
    after: { disagreement: true },
    tests: [PASS, PASS],
  },
  { name: 'no tests, pair plan', planned: 'pair', tests: [null], reviews: ['pass'] },
  { name: 'tests exist, owner approval pending', planned: 'pair', state: { testable: true }, tests: [null] },
  {
    name: 'high risk, quota low after delivery',
    planned: 'pair',
    state: { risk: true },
    after: { quota: 'low' },
    tests: [PASS],
  },
  { name: 'owner picked the team', planned: 'crew', state: { explicit: { team: true } }, tests: [] },
]

// One delivery: a new version with a fresh test result and no review yet.
function deliver(s, sc, n) {
  const test = sc.tests[n] ?? null
  const failed = test?.status === 'failed'
  return { ...s, attempts: s.attempts + 1, test, review: null, failures: failed ? s.failures + 1 : 0 }
}

function walk(sc) {
  let s = { ...start, planned: sc.planned, ...sc.state }
  const path = []
  let calls = 0
  let unknown = false
  let delivered = 0
  let reviewed = 0
  for (let i = 0; i < 20; i++) {
    const r = nextStep(s)
    path.push(r.wanted ? r.step + '(' + r.wanted + ')' : r.step)
    if (END.includes(r.step)) return { path, calls, unknown, last: r }
    if (r.cost.calls === null) unknown = true
    else calls += r.cost.calls
    s = { ...s, callsLeft: Math.max(0, s.callsLeft - (r.cost.calls ?? 2)) }
    if (r.step === 'review') {
      const verdict = sc.reviews?.[reviewed++] ?? 'unavailable'
      s = { ...s, review: verdict, failures: verdict === 'revise' ? s.failures + 1 : s.failures }
      continue
    }
    // A specialist or the council advises and the next version is checked again.
    if (r.step === 'specialist') s = { ...s, specialist: true, uncertain: false }
    if (r.step === 'council') s = { ...s, council: true, disagreement: false }
    const first = delivered === 0
    s = deliver(s, sc, delivered++)
    if (first && sc.after) s = { ...s, ...sc.after }
  }
  return { path, calls, unknown, last: null }
}

const rows = scenarios.map((sc) => {
  const w = walk(sc)
  const plan = planCalls(sc.planned, sc.parts ?? 0)
  // keep hands the job back to the saved workflow, so its cost is the plan's.
  const keep = w.last?.step === 'keep'
  const walked = keep ? 'plan' : (w.unknown ? w.calls + '+?' : String(w.calls)) + (w.last?.wanted ? ' +held' : '')
  const diff =
    keep ? '0' : plan === null || w.unknown ? '?' : (w.calls - plan > 0 ? '+' : '') + (w.calls - plan)
  return {
    scenario: sc.name,
    plan: sc.planned + (sc.parts ? '/' + sc.parts : ''),
    planCalls: plan === null ? '?' : String(plan),
    walkCalls: walked,
    diff,
    end: w.last ? w.last.step + ' · ' + w.last.reason + (w.last.verified ? ' (verified)' : '') : 'no end in 20 steps',
    path: w.path.join(' > '),
  }
})

const cols = ['scenario', 'plan', 'planCalls', 'walkCalls', 'diff', 'end', 'path']
const width = cols.map((c) => Math.max(c.length, ...rows.map((r) => r[c].length)))
const line = (r) =>
  cols
    .map((c, i) => r[c].padEnd(width[i]))
    .join(' | ')
    .trimEnd()
console.log('COUNTERFACTUAL ESTIMATE - not a meter reading. No model was called.')
console.log('Model calls per walk vs the starting plan (smart.mjs: solo 1, pair 2, squad 3 + parts).')
console.log('Tokens: unknown (no measured estimates given). "?" = unknown, never zero; council calls are unknown.')
console.log('The plan count is one pass of the saved workflow; its own retries are not counted.')
console.log('"+held" = the walk ended on wait/ask with a call still owed (shown in path as step(wanted)).')
console.log('')
console.log(line(Object.fromEntries(cols.map((c) => [c, c]))))
console.log(width.map((w) => '-'.repeat(w)).join('-|-'))
for (const r of rows) console.log(line(r))
