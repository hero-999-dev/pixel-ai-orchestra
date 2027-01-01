import { tx, say, countLabel, intl } from './i18n.mjs'
import { randomUUID } from 'node:crypto'
import {
  normalizeRules,
  quotaPool,
  titles,
  reviewTargets,
  modelIdentity,
  contributorIdentity,
  distinctModels,
  isPaid,
  estimateCalls,
} from './catalog.mjs'
import { supportedImage } from './catalog.mjs'
import { OfficeError, reserve, settle, statusOf, rank, withCapacity } from './capacity.mjs'
import { preparePrompt, readReply, choices, tally, rehearsal, voteResult } from './protocol.mjs'
import { realTurn, check } from './runner.mjs'
import { redact, proposal, appliedMatches, snapshotProject, projectChanges } from './workspace.mjs'
import { reachLevel, reachBrief, reachNames, reachReasons, takeWriter } from './reach.mjs'
import { messageHeadline } from './messages.mjs'
import { displayModel, routeSnapshot, hostLabel } from './model-labels.mjs'
import { auditFiles, auditSize, independentOfFinal, qualityLabel, authoredEvidence, soleAuthor, testEvidence } from './quality.mjs'
import { testWarning } from './decide.mjs'
import { decide, localScope, smartExplicit } from './smart.mjs'
import { nextStep } from './next-step.mjs'
import { tierOf, auditsSmall } from './tiers.mjs'
import { LEAD_LIMIT, leaderDue, leaderSeats, applyLeader, auditAfterHandover } from './leader.mjs'
import { smallRequest, smallWork, smallSeats, planSmallWriter, wroteSmall } from './small-writer.mjs'
import { deliveredErrors } from './syntax.mjs'
import { probeExamples, refuted } from './probe.mjs'
import { tryTests } from './proof.mjs'
import { publicStream } from './visible.mjs'
import { markTargetCrossing, jobCalls, targetPause, targetNote } from './token-target.mjs'
import { stageEffort, stageEffortLine } from './stage-effort.mjs'
import { ULTRACODE, ultraBrief, ULTRA_BASE, ULTRA_FALLBACK, ultraLimit, isUltra, ultraBlock, ultraNote } from './ultracode.mjs'
import { worktreeGuard } from './claude-hooks.mjs'
import { canCap, ceilingFor, spentOf } from './ceiling.mjs'
import { absentIn, agreed, answered, callsLeft, opinionKey, unseen, voiceSeats, voicesOf, voting, VOTE, voteLine } from './discuss.mjs'
import { callRoom, hasRoom, missed, stepTitle, stepWrote, uncovered } from './steer.mjs'

const label = (j, id) => {
  const seat = j.team.find((a) => a.id === id)
  return seat ? displayModel(seat, { compact: true }) + ' (' + hostLabel(seat.pool) + ')' : tx('Ekip')
}
const compact = (s, n = 120) => {
  const t = String(s || '')
    .replace(/\s+/g, ' ')
    .trim()
  if (t.length <= n) return t
  const head = t.slice(0, n - 1),
    sp = head.lastIndexOf(' ')
  return (sp > n * 0.54 ? head.slice(0, sp) : head.replace(/[\uD800-\uDBFF]$/, '')).trimEnd() + '…'
}
const unique = (a) => [...new Set(a.filter(Boolean))]
// docs/karar-PAO-35A.md rule 6: when do green tests speak for the change? Not for a
// test the author wrote or edited, not for text, not for anything the run did not see.
const TEST_WORDS = new Set(
  ('test tests testing testcase testcases testutils unittest unittests spec specs snap snapshots fixture fixtures mock mocks ' +
    'e2e cy cypress jest vitest playwright mocha mocharc karma pytest conftest tox').split(' '),
)
// Whole words only: "latest" and "contest" are ordinary names, "APITest" and "test2" are not.
const testish = (name) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .some((word) => TEST_WORDS.has(word) || TEST_WORDS.has(word.replace(/\d+$/, '')))
const PROSE = /\.(md|mdx|markdown|txt|rst|adoc)$/i
export function coveredByTests(j) {
  if (j.unrecorded || testEvidence(j.test)?.count == null) return false
  const files = auditFiles(j)
  if (j.files.some((f) => f.incomplete) || files.some((f) => !f.applied || f.deleted)) return false
  // A newer proposal that never reached the disk was not in the test run.
  const waiting = (f, i) =>
    !f.applied && !f.downloadOnly && !j.files.some((x, k) => k > i && x.applied && x.name.toLowerCase() === f.name.toLowerCase())
  if (j.files.some(waiting) || deliveredErrors(j).length) return false
  const names = changedFiles(j)
  return !names.some(testish) && names.some((name) => !PROSE.test(name))
}
export const statusNames = {
  queued: tx('Sırada'),
  running: tx('Çalışıyor'),
  waiting: tx('Kota bekliyor'),
  paused: tx('Durduruldu'),
  stopping: tx('Durduruluyor'),
  planReview: tx('Plan onayı'),
  review: tx('İncelemende'),
  done: tx('Onaylandı'),
  cancelled: tx('İptal edildi'),
  blocked: tx('Müdahale gerekli'),
  limit: tx('Çağrı sınırı'),
}
export const activeStatuses = ['running', 'stopping', 'queued']
export function event(job, type, fields) {
  const payload = { id: job.events.length + 1, at: Date.now(), type, ...fields }
  job.events.push(payload)
  return payload
}
export function createJob({
  project,
  mode,
  boss,
  team,
  request,
  rules,
  previous = '',
  attachments = [],
  context = [],
  rehearseLimit = true,
  parent = '',
  scope,
  available,
  revision = false,
  priorRisk,
  askLeader = true,
  smallTarget,
  callsOK,
  planned = false,
}) {
  if (!['live', 'demo'].includes(mode)) throw new OfficeError('setup', tx('Çalışma biçimi seç.'))
  const prompt = redact(String(request || '').trim())
  if (!prompt || Buffer.byteLength(prompt) > 10000 || Buffer.byteLength(JSON.stringify(prompt)) > 18000)
    throw new OfficeError('setup', tx('Görevi 1 ile 10.000 bayt arasında yaz.'))
  if (!team.some((a) => a.id === boss && a.enabled))
    throw new OfficeError('setup', tx('Yöneticiyi önce ekibe ekle.'))
  const choice =
    project.smart && !project.direct
      ? decide(
          { ...project, mode },
          rules,
          team,
          scope ?? localScope(prompt, { files: context.length, images: attachments.length, revision, priorRisk, planned }),
          available,
        )
      : null
  const normalized = choice?.rules || normalizeRules(rules)
  const smart = choice?.smart
  const direct = choice?.direct ?? !!project.direct
  if (smart?.shortage)
    throw new OfficeError('setup', tx('Plan onayı ve bağımsız kontrol için çağrı tavanını yükselt.'))
  // docs/karar-PAO-69A.md. A discussion only talks: one independent voice per model,
  // then one plan. A plain revision in such a project is ordinary work.
  const discuss = !direct && !smart && !revision && normalized.discuss
  normalized.discuss = discuss
  const voices = discuss ? voicesOf(team) : []
  if (discuss) {
    if (voices.length < 2)
      throw new OfficeError(
        'setup',
        tx('Tartışma için en az iki farklı model seç.'),
      )
    // One spare call lets another manager write the plan.
    const need = estimateCalls(normalized, false, voices.length)
    if (need + 1 > 96)
      throw new OfficeError('setup', tx('Bu tartışma bir işin çağrı sınırını aşıyor. Ekibi veya tur sayısını azalt.'))
    // Rule 3: more calls than the project allows only with the owner's yes to this number.
    if (need > normalized.maxCalls && callsOK !== need)
      throw new OfficeError(
        'setup',
        say('Bu tartışma en fazla {n} çağrı yapar. Bu projenin sınırı {m}.', { n: need, m: normalized.maxCalls }),
      )
    Object.assign(normalized, {
      maxCalls: need + 1,
      parts: 1,
      reviewers: 2,
      pair: false,
      quality: false,
      reviewPlan: false,
      reviewAll: false,
      autoTest: false,
      leader: false,
      smallWriter: false,
    })
  }
  // A pair is a bounded alternative to the full group workflow. Keep the
  // project's full workflow settings for the next time it is selected.
  if (!direct && normalized.pair)
    Object.assign(normalized, {
      maxCalls: smart ? normalized.maxCalls : 2,
      reviewers: 1,
      parts: 1,
      parallel: 1,
      quality: true,
      reviewPlan: false,
      reviewAll: false,
    })
  const requiresTeam = !direct && smart?.kind !== 'solo'
  if (requiresTeam && team.filter((a) => a.enabled).length < Math.max(2, normalized.reviewers))
    throw new OfficeError(
      'setup',
      tx('İncelemeler ve bağımsız oylar için ekibe daha fazla kişi ekle veya inceleyen sayısını azalt.'),
    )
  if (requiresTeam && distinctModels(team) < Math.max(2, normalized.reviewers)) {
    throw new OfficeError(
      'setup',
      tx(
        'Bağımsız inceleme ve oy için farklı model seç. Aynı model farklı aboneliklerde de tek kez sayılır.',
      ),
    )
  }
  const job = {
    id: randomUUID(),
    projectId: project.id,
    projectName: project.name,
    created: Date.now(),
    mode,
    request: prompt,
    title: compact(prompt, 130),
    parent,
    boss,
    direct,
    ...(smart ? { smart } : {}),
    team: structuredClone(team),
    previous,
    attachments,
    context,
    rules: normalized,
    used: 0,
    status: 'queued',
    stage: direct ? 'chat' : discuss ? 'opinion' : normalized.pair || smart?.kind === 'solo' ? 'final' : 'plan',
    plan: null,
    parts: [],
    exchange: [],
    ballots: [],
    tally: null,
    files: [],
    answers: {},
    events: [],
    handoffs: {},
    participants: [],
    final: null,
    rehearseLimit: mode === 'demo' && !!rehearseLimit,
    unavailable: {},
    poolsOff: {},
    inflight: {},
    ...(discuss
      ? { discuss: { rounds: normalized.discussRounds, round: 0, voices, absent: [], told: {}, ended: '', ...(normalized.discussEnd === 'vote' ? { vote: true } : {}) } }
      : {}),
  }
  const cap = normalizeRules(rules).maxCalls
  if (askLeader && leaderDue(job, cap)) job.lead = { status: 'due', cap }
  // PAO-49A rule 10: decided here, once, and kept with the job. A forecast has no
  // request to read and brings the answer of the same function (`smallTarget`).
  const fits = () =>
    smallTarget?.() ?? smallRequest({ request: prompt, sources: context.length, follows: revision || !!previous || planned }, project.dir)
  if (smallWork(job, cap) && fits()) job.smallWriter = { cap }
  event(job, 'user', { text: prompt })
  return job
}
// Count successful and in-flight work exactly once. Leave enough authorisation
// for all planned calls, especially the last independent review.
export function extraNeeded(j) {
  if (j.final || !Number.isInteger(j.used) || !Number.isInteger(j.rules?.maxCalls)) return 0
  if (j.discuss)
    return Math.max(0, j.used + callsLeft(j) - Object.keys(j.inflight || {}).length - j.rules.maxCalls)
  const left = j.smart
    ? j.smart.expected - Object.keys(j.answers || {}).length - Object.keys(j.inflight || {}).length
    : 1
  return Math.max(0, j.used + left - j.rules.maxCalls)
}
const shortReason = (e) =>
  e instanceof OfficeError
    ? redact(e.message).slice(0, 440)
    : tx('İşlem tamamlanamadı. Yerel bağlantı ve dosya izinlerini kontrol et.')
// docs/karar-PAO-31A.md: an audit of ordinary work may not run on for minutes.
export const AUDIT_LIMIT = 6 * 60 * 1000
export const auditLimit = (j, stage) =>
  stage === 'lead' ? LEAD_LIMIT : stage === 'quality' && j.smart && j.smart.risk !== true && !j.qualityPending ? AUDIT_LIMIT : undefined
// docs/karar-PAO-55A.md: long coding work was cut at the general 15 minutes.
const ASKS_ITSELF = new Set(['lead', 'repair', 'fix'])
export const WRITE_LIMIT = 30 * 60 * 1000
// docs/karar-PAO-73A.md: what a stopped chat had written so far, never a delivery. The next
// seat's answer drops it. An empty text says that nothing could be kept.
const STOPPED = ['cancelled', 'timeout', 'size']
function keepUnfinished(j, call, agent, err, out, reader) {
  let text = ''
  try {
    text = readReply(err.finished || out?.text, call, j).answer
  } catch {
    text = reader?.kept() || ''
  }
  if (text || !j.unfinished?.text) j.unfinished = { text, agent, at: Date.now(), why: err.code }
}
const WRITING = ['chat', 'branch', 'final', 'fix', 'repair', 'syntax']
// "Change no file" for the whole job. "Nothing outside this folder" or "nothing else" is still coding.
const NO_WRITE = [
  /(?<!\p{L})(?<!(?:d[ıi]ş[ıi]nda|d[ıi]ş[ıi]ndaki|haricinde|haricindeki|hariç|başka|diğer|öteki|kalan),? (?:(?:olmak üzere|kalmak üzere),? )?)hiç ?bir (?:dosya|şey)[yıi]* değiştirme(?:yin|yiniz)?(?!\p{L})/iu,
  /(?<!\p{L} |\p{L})dosya değiştirme(?:yin(?:iz)?(?!\p{L})|(?= ?(?:[.,;:!)]|$)))/iu,
  /(?<!\p{L})(?<!(?:except|apart from|aside from|other than|besides|outside|excluding|with the exception)(?: for| of)? [^\n;:!?]{1,300}, ?)(?:do not|don't) (?:change|edit|modify) any(?:thing| files?)(?= ?(?:[.,;:!)]|$))/iu,
  // As the name of the task itself, not of a feature to build.
  /(?:^|[.:;] )(?:salt okunur (?:denetim|inceleme)|read-only (?:audit|review))(?= ?(?:[.,;:!)]|$))/iu,
]
export const readOnlyRequest = (text) => {
  const plain = String(text || '').replaceAll('İ', 'i').replaceAll('’', "'").replace(/\s+/g, ' ').trim()
  return NO_WRITE.some((rule) => rule.test(plain))
}
export const callLimit = (j, stage, used) =>
  (['opinion', 'ballot'].includes(stage) ? AUDIT_LIMIT : auditLimit(j, stage)) ??
  (used === 'full' && WRITING.includes(stage) && !readOnlyRequest(j.request) ? WRITE_LIMIT : undefined)
const recoverable = [
  'quota',
  'auth',
  'provider',
  'network',
  'timeout',
  'setup',
  'model',
  'billing',
  'invalid',
  'budget',
]
// The same model on another connection can still answer after these.
const CONNECTION = recoverable.filter((code) => !['invalid', 'budget'].includes(code))
// The provider turned the call away: no work was done for it.
const REFUSED = ['quota', 'auth', 'billing', 'setup', 'model']
const actionFor = {
  chat: 'think',
  plan: 'think',
  branch: 'work',
  review: 'review',
  reply: 'write',
  vote: 'vote',
  final: 'write',
  quality: 'review',
  repair: 'work',
  fix: 'work',
  lead: 'think',
  opinion: 'think',
  joint: 'write',
}
// Evidence from a local test, docs/karar-PAO-22A.md rule 5: only a test the
// app ran itself, neither stale nor empty, is trusted. Anything else is no evidence.
export function localEvidence(test) {
  const e = testEvidence(test)
  if (!e) return null
  return { status: e.status, trusted: e.status === 'passed' || e.status === 'failed' }
}
// docs/karar-PAO-30B.md rule 4: light work is not pinned to the manager, so
// ranking may pick a lighter model. Without automatic handover nothing changes.
// PAO-36A rule 6: the leader's choice comes first; capacity still releases a seat
// that is not ready.
const writer = (j) => (j.lead?.status === 'done' && j.lead.author) || (j.mode === 'live' && j.smart?.work && j.rules.autoHandoff ? undefined : j.boss)
const stageOfRisk = (j, call) =>
  j.lead?.status === 'done' && j.lead.load === 'risky' && call.stage === 'final' && !call.force && j.rules.autoHandoff
// Files this job really changed in the project folder (applied, full access included).
const changedFiles = (j) => unique(j.files.filter((f) => f.applied && !f.downloadOnly).map((f) => f.name))

// PAO-45A rule 10: a stopped worker may have left half a file behind.
const halfDone = (j) => !!j.unrecorded || j.files.some((f) => f.interrupted)
// PAO-45A rule 3c: is there a call for the heir and for every stage still owed?
// A smart job gets the stopped call back instead (rule 7), up to the hard limit.
// Answers outside the plan pay for no planned stage, finished or in flight.
const UNPLANNED = new Set(['syntax', 'repair', 'fix', 'recheck'])
export function roomForHeir(j) {
  if (j.smart) return j.rules.maxCalls < 96
  const parts = j.parts.length || j.rules.parts
  const planned = (o) => Object.keys(o).filter((key) => !UNPLANNED.has(key) && !key.startsWith('steer-')).length
  const left = Math.max(0, estimateCalls({ ...j.rules, parts }) - planned(j.answers) - planned(j.inflight))
  const room = j.rules.maxCalls - j.used - 1 - left
  return Number.isFinite(room) && room >= 0
}

// All mutations of the same book happen in this process, synchronously, including the durable
// write before the provider starts. A saved answer, rather than a UI position, is the checkpoint.

// PAO-25C item 5: one note line per stage. A later worker of the same stage is
// merged into that line instead of adding another.
export function noteStageEffort(j, stage, id, key, level, name) {
  if (!level.lowered && !level.unverified) return
  let note = j.events.find((e) => e.type === 'note' && e.effortStage === stage)
  if (note?.effortWorkers?.some((w) => w.id === id)) return
  const worker = { id, name, from: level.from, to: level.effort, lowered: level.lowered }
  if (!note) note = event(j, 'note', { stage, actor: id, key, text: '', effortStage: stage, effortWorkers: [] })
  note.effortWorkers.push(worker)
  note.text = stageEffortLine(stage, note.effortWorkers)
}

// docs/karar-PAO-30A.md rule 3: does the request carry everything to audit, in
// full or as the changed lines? A disk write the change log could not record
// (too large, private-looking, unreadable) is not in the request either.
export function auditFits(j, prepared) {
  if (prepared.partial.length || prepared.omitted.length || prepared.shortened || j.unrecorded) return false
  // PAO-45A rule 10: the auditor is told to read a stopped worker's files on disk.
  if (auditFiles(j).some((f) => f.interrupted)) return false
  const seen = new Set(auditFiles(j).map((f) => f.name.toLowerCase()))
  return !j.files.some((f) => f.incomplete && !seen.has(f.name.toLowerCase()))
}

// docs/karar-PAO-47A.md rule 1. In doubt a job is not small.
export const SMALL_AUDIT = 8000
export function smallAudit(j, source) {
  if (j.mode !== 'live' || !j.smart || j.rules.benchmarks === false || source.force) return false
  if (j.smart.risk === true || j.lead?.load === 'risky' || !['solo', 'pair'].includes(j.smart.kind)) return false
  if (j.attachments?.length || j.cut || halfDone(j) || j.files.some((f) => f.incomplete)) return false
  // A rejected file, one rebuilt from an excerpt, or a disk version that moved on.
  if (j.rejected || j.files.some((f) => f.partialContext)) return false
  if (Object.values(source.appliedMatches || {}).includes(false)) return false
  // The same step ran twice with full access: the first try may have left unrecorded files.
  const full = (j.reaches || []).filter((r) => r.used === 'full').map((r) => r.key)
  if (new Set(full).size !== full.length) return false
  const size = auditSize(j)
  if (size === null || size > SMALL_AUDIT) return false
  // Large sources can still push a small delivery out of the request.
  // Measured with the auditors it would go to: their names and roles take room too.
  const auditors = j.team.filter(auditsSmall)
  try {
    return auditors.length > 0 && auditors.every((a) => auditFits(j, preparePrompt(j, source, a)))
  } catch {
    return false
  }
}

export class Workflow {
  constructor({
    context,
    save,
    turn,
    photos = () => [],
    notes = () => [],
    root = null,
    fast = false,
    secret = () => null,
    progress,
    readers,
    localTest = null,
    attempts = null,
  }) {
    // docs/karar-PAO-23A.md rule 5 (PAO-23B item 1): every stored attempt of a
    // job, read only for the target note. Never a routing input.
    this.attempts = attempts
    // { allowed(job): boolean, run(job, signal): Promise<test record | null> }
    this.localTest = localTest
    this.progress = progress
    this.readers = readers
    this.context = context
    this.save = save
    this.photos = photos
    this.notes = notes
    this.root = root
    this.turn =
      turn || ((req) => (req.job.mode === 'demo' ? rehearsal({ ...req, fast }) : realTurn(req, secret)))
  }
  ctx(j) {
    return { ...this.context(), mode: j.mode, rules: j.rules }
  }
  // Decide the access level of one turn and record requested and used levels.
  // A full turn holds the project's single writer lock until it settles.
  reach(j, agent, stage, key, fits) {
    const level = reachLevel(agent.pool, agent.reach, {
      root: this.root,
      demo: j.mode !== 'live',
      stage,
      fits,
      delivery: j.answerDelivery === true,
    })
    let release = null
    if (level.used === 'full') {
      release = takeWriter(this.root, j.id + ':' + key)
      if (!release) Object.assign(level, { used: 'read', why: 'writer' })
    }
    if (level.requested !== 'answer') {
      j.reaches = [
        ...(j.reaches || []),
        { key, agent: agent.id, stage, requested: level.requested, used: level.used, why: level.why, at: Date.now() },
      ].slice(-200)
      event(j, 'note', {
        stage,
        actor: agent.id,
        key,
        reach: { requested: level.requested, used: level.used },
        text:
          tx('Erişim · ') +
          (level.used === level.requested
            ? reachNames[level.used]
            : tx('istenen ') +
              reachNames[level.requested] +
              tx(' · kullanılan ') +
              reachNames[level.used] +
              (level.why ? ' (' + reachReasons[level.why] + ')' : '')),
      })
    }
    return { ...level, release }
  }
  // Files a full-access worker changed, added or deleted are already on disk.
  // Record them as applied changes with the previous content for undo and review.
  // `lost` collects what the record misses: file names, or `unknown` without a name.
  wrote(j, agent, call, key, before, lost = {}) {
    try {
      const { files, skipped, truncated } = projectChanges(this.root, before, agent.id)
      const kept = []
      for (const f of files) {
        if (j.files.length >= 240) {
          skipped.push(f.name)
          continue
        }
        f.stage = call.stage
        f.route = routeSnapshot(agent)
        f.key = key
        if (call.stage === 'branch' || call.stage === 'reply') f.branch = call.index
        j.files.push(f)
        kept.push(f.name)
      }
      if (kept.length)
        event(j, 'note', {
          stage: call.stage,
          actor: agent.id,
          key,
          text: tx('Tam erişimle uygulandı · ') + kept.join(', '),
        })
      if (skipped.length)
        event(j, 'warning', {
          stage: call.stage,
          actor: agent.id,
          key,
          text: tx('Kaydedilemeyen değişiklikler, uygulama geri alamaz · ') + skipped.slice(0, 20).join(', '),
        })
      if (truncated)
        event(j, 'warning', {
          stage: call.stage,
          actor: agent.id,
          key,
          text: tx('Proje çok büyük. Değişikliklerin hepsi izlenemedi.'),
        })
      if (skipped.length || truncated) j.unrecorded = true
      lost.names = skipped
      lost.unknown = !!truncated
      return !!(files.length || skipped.length || truncated)
    } catch (e) {
      event(j, 'warning', { stage: call.stage, actor: agent.id, key, text: tx('Değişiklik kaydı alınamadı. ') + shortReason(e) })
      j.unrecorded = true
      lost.unknown = true
      return true
    }
  }
  mark(j, type, fields) {
    event(j, type, fields)
    this.save(j)
  }
  roster(j) {
    const ctx = withCapacity(this.ctx(j))
    return j.team
      .filter((a) => a.enabled)
      .map((a) => {
        const q = statusOf(a, ctx)
        return {
          id: a.id,
          model: a.model,
          effort: a.effort,
          role: a.role,
          pool: a.pool,
          available: q.ready,
          active: q.active,
          why: q.reason,
          remaining: q.known ? Math.floor(q.rest) : null,
          windows: q.windows
            .filter((w) => w.fresh)
            .map((w) => ({ type: w.period, remaining: Math.floor(100 - w.projected), reset: w.reset })),
        }
      })
  }
  receive(j, call, key, agent, result) {
    const id = agent.id,
      stage = call.stage
    const saved = {
      agent: id,
      sourceModel: modelIdentity(agent),
      stage,
      index: call.index,
      branch: call.branch,
      round: call.round,
      ...(call.voice ? { voice: call.voice } : {}),
      to: call.to,
      at: Date.now(),
      ...result,
    }
    const cards = []
    for (const entry of result.files || []) {
      try {
        // A chat attachment is generated by chatDocuments, outside the project write/diff pipeline.
        const f =
          stage === 'chat'
            ? {
                id: randomUUID(),
                name: entry.path,
                content: entry.content,
                from: id,
                beforeHash: null,
                downloadOnly: true,
                restricted: true,
                diff: '',
              }
            : proposal(this.root, entry, j.context, id)
        if (call.omitted?.some((name) => name.toLowerCase() === f.name.toLowerCase())) {
          f.restricted = true
          f.incomplete = true
        }
        // The delivery may go back to an earlier version, and that is then the one to audit:
        // only a repeat of the current one is dropped. Elsewhere any repeat is.
        const known = ['final', 'fix'].includes(stage) ? auditFiles(j) : j.files.filter((x) => !x.incomplete)
        if (known.some((x) => x.name.toLowerCase() === f.name.toLowerCase() && x.content === f.content)) continue
        if (j.files.filter((x) => !x.reach).length >= 40)
          throw new OfficeError('file', tx('En fazla 40 ayrı öneri saklanır.'))
        f.stage = stage
        f.route = routeSnapshot(agent)
        f.key = key
        if (stage === 'branch' || stage === 'reply') f.branch = call.index
        if (call.partial?.includes(f.name)) f.partialContext = true
        j.files.push(f)
        cards.push(f)
      } catch (e) {
        // PAO-47A rule 1: part of a delivery was lost, so its size is unknown.
        j.rejected = true
        event(j, 'warning', { actor: id, stage, text: tx('Öneri alınamadı. ') + shortReason(e) })
      }
    }
    delete saved.files
    j.answers[key] = saved
    // A decision is not a delivery: the lead step writes its own line.
    if (stage === 'lead') return
    let to = call.to,
      action
    if (stage === 'plan') {
      j.plan = structuredClone(saved)
      j.parts = result.parts
      j.manager = id
      action = 'write'
    } else if (stage === 'branch') {
      Object.assign(j.parts[call.index], { status: 'done', agent: id, output: saved })
      to = j.manager
      action = 'paper'
    } else if (stage === 'review' || stage === 'reply') {
      j.exchange.push(saved)
      action = stage === 'review' ? 'visit' : 'paper'
      if (stage === 'reply') j.parts[call.index].revised = saved
    } else if (stage === 'vote') {
      j.ballots.push(saved)
      action = 'vote'
    } else if (stage === 'quality') {
      saved.route = routeSnapshot(agent)
      if (j.qualityPending) saved.manual = true
      // PAO-30A rule 8: the second audit keeps the first one on record.
      if (key === 'recheck' && j.quality) (j.auditHistory ??= []).push(j.quality)
      j.quality = saved
      action = saved.verdict === 'revise' ? 'paper' : 'visit'
    } else if (stage === 'opinion') {
      action = 'visit'
    } else if (stage === 'options') {
      saved.route = routeSnapshot(agent)
      action = 'write'
    } else if (stage === 'ballot') {
      action = 'vote'
    } else if (['final', 'chat', 'joint'].includes(stage)) {
      saved.route = routeSnapshot(agent)
      j.final = saved
      delete j.unfinished
      action = 'write'
    } else if (stage === 'repair' || stage === 'fix') {
      saved.route = routeSnapshot(agent)
      action = 'write'
    }
    j.participants = unique([...j.participants, id])
    const text =
      stage === 'plan' ? result.summary + (result.vision ? '\n' + result.vision : '') : result.answer
    const headline = stage === 'chat' ? messageHeadline(text, cards[0]?.name) : result.summary || text
    event(j, 'message', {
      actor: id,
      route: routeSnapshot(agent),
      to: to === id ? null : to,
      action: to === id ? 'write' : action,
      stage,
      key,
      index: call.index,
      round: call.round,
      text,
      short: compact(headline, 56),
      choice: result.choice,
      feedback: stage === 'quality' ? saved.verdict : undefined,
      progress: stage === 'vote' ? { done: j.ballots.length, total: j.rules.reviewers } : undefined,
      participants: stage === 'vote' ? unique([...j.participants, id]) : undefined,
      ...(stage === 'opinion'
        ? {
            voice: call.voice,
            stance: saved.stance,
            changed: saved.changed,
            ...(saved.unread ? { unread: true } : {}),
            objections: saved.objections,
            // The collapsed row in the chat; the whole answer is in text.
            summary: compact(result.summary, 220),
          }
        : {}),
      ...(stage === 'ballot' ? {
            voice: call.voice,
            // The name of the option, or empty for an abstention.
            chosen: j.answers.options.options.find((o) => o.id === result.choice)?.title || '',
            summary: compact(text, 220),
          } : {}),
    })
    for (const f of cards) event(j, 'proposal', { actor: id, stage, file: f.id, text: f.name })
  }
  // Who may take this step now? The one place that applies the selection rules:
  // the call loop and the PAO-45A check for an heir (with a pretended cut) share it.
  choose(ctx, j, key, source, tried, cut = j.cut) {
    const equivalents = (ids, known = [], identity = modelIdentity) => {
      const keys = new Set(known.filter(Boolean).map(contributorIdentity))
      for (const a of j.team) if (ids.includes(a.id)) keys.add(identity(a))
      return j.team.filter((a) => keys.has(identity(a))).map((a) => a.id)
    }
    const blocked = j.team.filter((a) => j.unavailable[a.id] || j.poolsOff[a.pool]).map((a) => a.id)
    const peers = source.group
      ? Object.entries({ ...j.answers, ...j.inflight })
          .filter(([k]) => k !== key && k.startsWith(source.group))
          .map(([, v]) => v)
      : []
    const independent = equivalents(
      [...(source.exclude || []), ...peers.map((v) => v.agent)],
      [...(source.excludedModels || []), ...peers.map((v) => v.sourceModel)],
      contributorIdentity,
    )
    // PAO-45A rule 8: the stopped model never repeats its step by itself. Only
    // the owner may name it again, for a requested audit.
    const spent = cut?.key === key && !source.single ? equivalents([cut.agent], [cut.model], contributorIdentity) : []
    // PAO-69A: `only` names the connections of one voice. Nobody else may take this step.
    const outside = source.only ? j.team.filter((a) => !source.only.includes(a.id)).map((a) => a.id) : []
    const unavailable = unique([...equivalents(blocked), ...independent, ...spent, ...outside])
    const other = j.team.filter((a) => a.enabled && !unavailable.includes(a.id))
    const call = {
      ...source,
      exclude: unique([...unavailable, ...equivalents(tried)]),
      handover: j.handoffs[key],
      // PAO-47A rule 4: only the first try. A handoff also remembers a failure over a restart.
      small: !!source.small && !tried.length && !j.handoffs[key],
    }
    if (call.stage === 'final' && call.small) {
      // PAO-49A rule 3. Nobody ready any more: today's writer below.
      const seats = smallSeats(ctx, j, call.exclude)
      if (seats.length) {
        delete call.force
        call.exclude = unique([...call.exclude, ...j.team.filter((a) => !seats.includes(a.id)).map((a) => a.id)])
      } else call.small = false
    }
    // PAO-49A rule 4: GLM was asked and did not finish, so the manager takes over,
    // whoever the leader had named.
    if (call.stage === 'final' && !call.small && j.smallWriter?.agent && j.mode === 'live') {
      // A manager who is not ready leaves today's order, the leader's author first.
      if (rank(ctx, j, { ...call, force: j.boss }).some((x) => x.agent.id === j.boss && x.q.ready)) call.force = j.boss
    }
    if (cut?.key === key) {
      // Names only. What has no name here, or no room, is still announced.
      const names = unique([...j.files.filter((f) => f.interrupted).map((f) => f.name), ...(cut.lost?.names || [])])
      call.unfinished = names.slice(0, 20)
      call.unfinishedMore = !!cut.lost?.unknown || names.length > 20
    }
    // PAO-59A rule 1: a step that ended for any other reason may leave half a file too.
    const halt = j.halts?.[key]
    if (halt) {
      const names = unique([...(call.unfinished || []), ...halt.names])
      call.unfinished = names.slice(0, 20)
      call.unfinishedMore = !!call.unfinishedMore || halt.unknown || names.length > 20
    }
    if (call.stage === 'plan') call.team = this.roster(j)
    if (call.stage === 'branch') {
      call.already = j.parts
        .filter((p, i) => i !== call.index && p.agent)
        .map((p) => j.team.find((a) => a.id === p.agent))
        .filter(Boolean)
        .map(quotaPool)
      call.usedIds = j.parts.filter((p, i) => i !== call.index && p.agent).map((p) => p.agent)
    }
    if (call.usedIds?.length) call.usedIds = equivalents(call.usedIds, [], contributorIdentity)
    if (spent.includes(call.force) && j.rules.autoHandoff) delete call.force
    let release = null
    const forced = call.force && j.rules.autoHandoff && !call.single ? rank(ctx, j, call) : null
    if (forced && !forced.some((x) => x.q.ready)) {
      const old = call.force
      delete call.force
      if (rank(ctx, j, call).some((x) => x.q.ready)) {
        if (!call.handover) {
          release = call.handover = {
            from: old,
            reason:
              forced.find((x) => x.agent.id === old)?.q.reason ||
              tx('Seçilen bağlantı şu anda kullanılamıyor.'),
            finished: Object.keys(j.answers),
          }
        }
      }
    }
    if (stageOfRisk(j, call)) {
      // PAO-36A rule 6: a replaced author of risky work is strong, or the manager.
      const open = rank(ctx, j, call).filter((x) => x.q.ready).map((x) => x.agent)
      const strong = open.filter((a) => tierOf(a) === 'strong')
      const keep = strong.length ? strong : open.filter((a) => a.id === j.boss)
      if (keep.length)
        call.exclude = unique([...call.exclude, ...j.team.filter((a) => !keep.includes(a)).map((a) => a.id)])
    }
    return { call, unavailable, other, release }
  }
  // docs/karar-PAO-45A.md rules 3-5. The ceiling of one Vibe call and, when it is
  // only recorded, the first reason why it is not enforced.
  ceiling(ctx, j, key, source, call, agent, tried, access) {
    if (j.mode !== 'live' || j.rules.callCeiling !== true || !canCap(agent, call, key)) return null
    const { tokens, samples, tripped } = ceilingFor(ctx.book.calls, agent, call.stage)
    const heir = () => {
      const next = this.choose(ctx, j, key, source, [...tried, agent.id], {
        key,
        agent: agent.id,
        model: modelIdentity(agent),
      })
      const ready = rank(ctx, j, next.call).filter((x) => x.q.ready).map((x) => x.agent)
      const first = ready[0]
      if (!first || isPaid(first.pool)) return false
      // Rule 3b: risky work is not cut in favour of a weak seat, even the only one.
      if (stageOfRisk(j, next.call) && tierOf(first) !== 'strong' && first.id !== j.boss) return false
      // The heir needs the same access to finish half-written files. The writer
      // lock is held by this very call and is free again before the heir starts.
      if (
        access === 'full' &&
        reachLevel(first.pool, first.reach, {
          root: this.root,
          stage: call.stage,
          delivery: j.answerDelivery === true,
        }).used !== 'full'
      )
        return false
      // Every vote still to come needs an independent model of its own. This
      // call is already in flight, so it is not among them.
      if (source.group) {
        const begun = Object.keys({ ...j.answers, ...j.inflight }).filter((k) => k.startsWith(source.group))
        if (new Set(ready.map(contributorIdentity)).size <= j.rules.reviewers - begun.length) return false
      }
      return true
    }
    const why = !j.rules.autoHandoff
      ? 'handoff'
      : j.cut
        ? 'cut'
        : Object.entries(j.inflight).some(([k, v]) => k !== key && v.ceiling)
          ? 'active'
          : !ctx.flags?.tokens
            ? 'flag'
            : tripped
              ? 'history'
              : !roomForHeir(j)
                ? 'calls'
                : access === 'full' && !j.rules.quality && !j.qualityPending
                  ? 'audit'
                  : // A second attempt at the audit has nobody after it.
                    (call.stage === 'quality' && tried.length) || !heir()
                    ? 'heir'
                    : ''
    return { tokens, samples, enforced: !why, why }
  }
  // Rule 7. Saved in the same write as the settled ticket, so a restart knows it.
  cutCall(j, key, agent, ticket, lost = {}) {
    j.cut = {
      key,
      agent: agent.id,
      model: modelIdentity(agent),
      ticket: ticket.id,
      spent: spentOf(ticket),
      ceiling: ticket.ceiling.tokens,
      at: Date.now(),
      // Rule 9: files the change log could not keep. Names only, never content.
      ...(lost.names?.length || lost.unknown
        ? { lost: { names: (lost.names || []).slice(0, 20), unknown: !!lost.unknown || lost.names?.length > 20 } }
        : {}),
    }
    if (!j.smart) return
    j.rules.maxCalls++
    // The fix round is paid from the smart ceiling, which must not shrink either.
    if (Number.isInteger(j.smart.ceiling)) j.smart = { ...j.smart, ceiling: j.smart.ceiling + 1 }
  }
  // docs/karar-PAO-58A.md: the job keeps every finished step and waits for the owner.
  askTarget(j) {
    if (j.rules?.tokenStop !== true) return
    const over = targetPause(j, jobCalls(this.attempts?.(j), this.ctx(j).book.calls, j.id))
    if (!over) return
    j.tokenStop = { used: over.used, target: over.target }
    const e = new OfficeError(
      'limit',
      targetNote(over.used, over.target, over.atLeast) + '. ' + tx('Sonraki çağrı için onayın gerekiyor.'),
    )
    e.ask = true
    throw e
  }
  async call(j, key, source, signal) {
    if (j.answers[key]) return j.answers[key]
    const tried = []
    for (;;) {
      check(signal)
      // The repair steps ask before they write their own checkpoint; the leader comes first.
      if (!ASKS_ITSELF.has(source.stage)) this.askTarget(j)
      const ctx = this.ctx(j)
      const { call, unavailable, other, release } = this.choose(ctx, j, key, source, tried)
      if (release) j.handoffs[key] = release
      let allocation
      try {
        allocation = reserve(ctx, j, call)
      } catch (e) {
        if (e.code === 'blocked' && tried.length) {
          // All alternative seats may be exhausted, but the original provider can return.
          const retry = rank(ctx, j, {
            ...call,
            exclude: unavailable,
          })
          const times = retry.filter((x) => x.q.until).map((x) => x.q.until)
          if (times.length)
            throw new OfficeError(
              'waiting',
              tx('Bağlantılar dinleniyor. İlk uygun modelde sürecek.'),
              Math.min(...times),
            )
        }
        if (e.code === 'blocked' && !other.length)
          throw new OfficeError(
            'blocked',
            tx('Bu aşamaya uygun bağımsız bir ekip üyesi kalmadı. Bağlantıları ve ekip seçimini denetle.'),
          )
        throw e
      }
      const { ticket, agent, why, alternatives } = allocation,
        id = agent.id,
        stage = call.stage
      const eventCount = j.events.length
      if (stage === 'final' && call.small) j.smallWriter.agent = id
      j.inflight[key] = {
        ticket: ticket.id,
        agent: id,
        sourceModel: modelIdentity(agent),
        stage,
        index: call.index,
        round: call.round,
        at: ticket.at,
        key,
      }
      const part = stage === 'branch' ? j.parts[call.index] : null
      const previousAgent = part?.agent
      if (part) Object.assign(part, { status: 'running', agent: id })
      if (
        !call.handover &&
        call.stage === 'branch' &&
        call.prefer &&
        allocation.skipped &&
        call.prefer !== id &&
        j.rules.autoHandoff
      ) {
        j.handoffs[key] = call.handover = {
          from: call.prefer,
          reason: allocation.skipped,
          finished: Object.keys(j.answers),
          package: part?.brief,
        }
      }
      if (call.handover && call.handover.from !== id) {
        const h = call.handover
        event(j, 'handoff', {
          actor: id,
          to: h.from,
          from: h.from,
          stage,
          action: 'visit',
          key,
          text:
            label(j, h.from) +
            ' → ' +
            label(j, id) +
            ' · ' +
            say('{work} devredildi.', { work: part?.title || titles[stage] }) +
            ' ' +
            countLabel(
              h.finished.length,
              'tamamlanmış adım korundu.',
              'completed step preserved.',
              'completed steps preserved.',
            ),
          reason: h.reason,
        })
      }
      const routed = event(j, 'route', {
        ticket: ticket.id,
        actor: id,
        route: routeSnapshot(agent),
        action: actionFor[stage],
        stage,
        key,
        index: call.index,
        round: call.round,
        text: part?.title || stepTitle({ key, stage }),
        why,
        evidence: allocation.evidence,
        alternatives,
      })
      // docs/karar-PAO-25A.md: only the process gets the capped level. Routing,
      // quota, prompt and the stored route keep the seat (rules 1, 6, 7, 8).
      const level = stageEffort(agent, stage, j.rules?.stageEffort, ctx.capabilities, {
        risk: j.smart?.risk === true,
      })
      // PAO-25C: `effort` is the level used; `seatEffort` keeps the seat's own
      // level so every profile, reference and analytics key stays on the seat.
      if (level.lowered) {
        ticket.seatEffort = agent.effort || ''
        ticket.effort = level.effort
      }
      noteStageEffort(j, stage, id, key, level, agent.name)
      // PAO-70A rule 4: a call that does not run at Ultracode never carries the name.
      // The seat's own level stays in seatEffort, so profiles keep their key.
      let shown = agent,
        ultra = false
      const ranAt = (effort) => {
        ticket.seatEffort = ULTRACODE
        ticket.effort = effort
        shown = { ...agent, effort, seatEffort: ULTRACODE }
        routed.route = routeSnapshot(shown)
      }
      const notUltra = (why) => {
        ranAt(why === 'tool' ? ULTRA_BASE : ULTRA_FALLBACK)
        if (j.mode === 'live' && !j.events.some((e) => e.ultracode === why && e.actor === id && e.stage === stage))
          event(j, 'note', { stage, actor: id, key, ultracode: why, text: ultraNote(why) })
      }
      const checkTool = (usage) => {
        if (ultra && usage?.workflows === false) notUltra('tool')
      }
      if (level.lowered && isUltra(agent)) ranAt(level.effort)
      let out,
        err,
        prompt = '',
        priorStats,
        access,
        before,
        submitted = false
      try {
        const notes = j.noteRefs?.length && !j.qualityPending ? this.notes(j) : []
        const prepared = preparePrompt(j, call, agent, notes)
        // PAO-63A: what this very prompt holds. An instruction sent later waits for the next one.
        const told = j.steers?.length || 0
        if (prepared.shared && j.memoryStats) {
          priorStats = { ...j.memoryStats }
          j.memoryStats.uses += prepared.shared
          j.memoryStats.calls = (j.memoryStats.calls || 0) + 1
          j.memoryStats.characters += prepared.characters
          ticket.notesUsed = prepared.shared
        }
        prompt = prepared.text
        call.omitted = prepared.omitted
        call.partial = prepared.partial
        call.shortened = prepared.shortened
        if (prepared.partial.length) {
          event(j, 'context', {
            stage,
            key,
            actor: id,
            text: tx('İncelemeye tam sığmayan öneriler · ') + prepared.partial.join(', '),
            partial: prepared.partial,
          })
        }
        if (prepared.omitted.length || prepared.shortened) {
          const details = prepared.omitted.length
            ? tx('İsteğe sığmayan dosyalar · ') + prepared.omitted.join(', ')
            : tx('Uzun yanıtlar kısaltıldı. İstek ve karar seçenekleri korundu.')
          event(j, 'context', {
            stage,
            key,
            actor: id,
            text: details,
            omitted: prepared.omitted,
            shortened: prepared.shortened,
          })
        }
        const photos = call.usePhotos ? this.photos(j) : []
        access = this.reach(j, agent, stage, key, stage === 'quality' ? auditFits(j, prepared) : undefined)
        ticket.reach = access.used
        // Saved with the call: after a crash the app knows who could write (PAO-59A rule 2).
        j.inflight[key].reach = access.used
        const ceiling = this.ceiling(ctx, j, key, source, call, agent, tried, access.used)
        if (ceiling) ticket.ceiling = ceiling
        if (ceiling?.enforced) {
          j.inflight[key].ceiling = ceiling.tokens
          routed.why = [routed.why, tx('Token sınırı') + ' ' + ceiling.tokens.toLocaleString(intl())].filter(Boolean).join(' · ')
        }
        // Rule 11: Vibe ends itself in time to report what it used.
        const bounds =
          j.mode === 'live' && j.rules.callCeiling === true && agent.pool === 'mistral'
            ? {
                ...(ceiling?.enforced ? { tokens: ceiling.tokens } : {}),
                ...(ctx.flags?.time ? { time: true } : {}),
              }
            : {}
        prompt = reachBrief(prompt, access.used, { stage, pool: agent.pool })
        let worker = level.agent
        if (isUltra(worker)) {
          const blocked = ultraBlock({
            used: access.used,
            readOnly: readOnlyRequest(j.request),
            // A vote is short; the audit of ordinary work keeps its six minutes (PAO-31A).
            short: ['ballot', 'vote'].includes(stage) || auditLimit(j, stage) !== undefined,
            guarded: access.used === 'read' && worktreeGuard(this.root),
            capabilities: ctx.capabilities,
          })
          ultra = !blocked
          if (ultra) prompt += '\n' + ultraBrief(access.used)
          else {
            worker = { ...worker, effort: ULTRA_FALLBACK }
            notUltra(blocked)
          }
        }
        if (access.used === 'full') before = snapshotProject(this.root)
        // All local preparation, the booking and its checkpoint are synchronous.
        // Once committed, even an uncertain provider failure consumes an attempt.
        check(signal)
        this.save(j)
        submitted = source.sent = true
        source.seat = id
        const reader = j.mode === 'live' && this.readers ? publicStream(agent.pool, stage) : undefined
        if (reader) this.readers.set(ticket.id, reader)
        out = await this.turn({
          reader,
          agent: worker,
          job: j,
          call,
          prompt,
          photos,
          signal,
          ...(access.used === 'answer' ? {} : { reach: access.used, root: this.root }),
          limit: ultra ? ultraLimit(access.used) : callLimit(j, stage, access.used),
          ...(ultra ? { ultra: true } : {}),
          ...(Object.keys(bounds).length ? { bounds } : {}),
          progress:
            j.mode === 'live' && this.progress
              ? (pulse) => {
                  if (j.inflight[key]?.ticket === ticket.id && !signal.aborted)
                    this.progress(j, ticket, pulse)
                }
              : undefined,
        })
        check(signal)
        checkTool(out.usage)
        const answer = readReply(out.text, call, j)
        if (stage === 'quality') {
          if (authoredEvidence(j, agent)) {
            answer.contributor = true
            if (answer.verdict === 'pass') answer.verdict = 'uncertain'
          }
          ticket.verdict = answer.verdict
        }
        // PAO-72A: only a voice that surely never saw a project file is marked.
        if (stage === 'opinion' && access.used === 'read' && out.looked === false && unseen(j, call)) answer.unread = true
        this.receive(j, call, key, shown, answer)
        if (told) {
          // The delivery and the audit are this same record (receive).
          j.answers[key].told = told
          if (key === 'final' || key === 'fix') j.steered = told
        }
        if (j.halts?.[key]) {
          j.halts = { ...j.halts }
          delete j.halts[key]
        }
      } catch (e) {
        err = signal.aborted ? new OfficeError('cancelled', tx('İş durduruldu.')) : e
        if (stage === 'chat' && err !== e) Object.assign(err, { usage: e?.usage, finished: e?.finished })
        checkTool(e?.usage)
        if (part) part.status = 'queued'
      } finally {
        // The caller learns that the folder may have changed, also on an error (PAO-22B).
        const known = j.files.length,
          cut = err?.code === 'budget' && !!ticket.ceiling?.enforced,
          lost = {}
        if (before && submitted && this.wrote(j, shown, call, key, before, lost)) {
          if (err) {
            const fresh = j.files.slice(known)
            for (const f of fresh) f.interrupted = true
            const old = j.halts?.[key]
            if (!cut)
              j.halts = {
                ...j.halts,
                [key]: {
                  names: unique([...(old?.names || []), ...fresh.map((f) => f.name), ...(lost.names || [])]),
                  unknown: !!(old?.unknown || lost.unknown),
                },
              }
          }
          source.wrote = true
          // Saved with the change log below, so a restart still knows it.
          if (stage === 'fix' && j.fix) j.fix.wrote = true
        }
        if (source.steer) this.steerSettled(j, key, source)
        access?.release?.()
        if (submitted && stage === 'chat' && j.mode === 'live' && STOPPED.includes(err?.code))
          keepUnfinished(j, call, id, err, out, this.readers?.get(ticket.id))
        this.readers?.delete(ticket.id)
        delete j.inflight[key]
        if (submitted) {
          settle(this.ctx(j), ticket, out?.usage || err?.usage, err, prompt, out?.text)
          if (cut) this.cutCall(j, key, agent, ticket, lost)
          // PAO-59A rule 3: a refused call is given back, so the next seat takes over
          // without a question. Every refusal rests or closes a connection first.
          else if (
            REFUSED.includes(err?.code) &&
            !['in', 'out', 'total', 'reasoning'].some((k) => err.usage?.[k] > 0) &&
            j.smart &&
            j.rules.autoHandoff &&
            !source.single &&
            !source.noRetry &&
            stage !== 'quality' &&
            j.rules.maxCalls < 96
          ) {
            j.rules.maxCalls++
            if (Number.isInteger(j.smart.ceiling)) j.smart = { ...j.smart, ceiling: j.smart.ceiling + 1 }
          }
          // docs/karar-PAO-23A.md rules 5 and 8: a single note, nothing else.
          const passed =
            j.mode === 'live' &&
            j.rules?.tokenTarget != null &&
            !j.tokenTargetNoted &&
            markTargetCrossing(j, jobCalls(this.attempts?.(j), this.ctx(j).book.calls, j.id))
          if (passed) event(j, 'note', { text: passed })
          this.save(j)
        } else {
          if (priorStats) j.memoryStats = priorStats
          const index = ctx.book.calls.indexOf(ticket)
          if (index >= 0) ctx.book.calls.splice(index, 1)
          j.used--
          j.events.length = eventCount
          if (part) part.agent = previousAgent
        }
      }
      if (!err) return j.answers[key]
      check(signal)
      const reason =
        err.code === 'budget' && j.cut?.ticket === ticket.id
          ? tx('Token sınırı aşıldı · en az') +
            ' ' +
            [j.cut.spent ?? j.cut.ceiling, j.cut.ceiling].map((n) => n.toLocaleString(intl())).join(' / ')
          : shortReason(err)
      const sleep = this.ctx(j).book.sleeps[j.mode + ':' + quotaPool(agent)]
      // PAO-36A rule 11: the leader runs with its own effort and access, so a setup or
      // model error there says nothing about the seats that do the work.
      const leadOnly = stage === 'lead' && ['setup', 'model'].includes(err.code)
      if (!leadOnly && ['auth', 'billing', 'setup'].includes(err.code)) j.poolsOff[agent.pool] = reason
      else if (!leadOnly && err.code === 'model') j.unavailable[id] = reason
      this.mark(j, err.code === 'quota' ? 'sleep' : 'warning', {
        stage,
        actor: id,
        route: routeSnapshot(shown),
        key,
        text: reason,
        ...(err.detail ? { detail: err.detail } : {}),
        action: err.code === 'quota' ? 'sleep' : 'stop',
        until: sleep?.until,
        estimated: sleep?.estimated,
      })
      // Retain a slot for each outstanding stage. Parallel calls that have
      // already started are counted once. Never rerun a completed branch.
      const noRoom = j.smart && (extraNeeded(j) > 0 || j.used >= j.rules.maxCalls)
      if (noRoom && !j.final && submitted && recoverable.includes(err.code)) {
        j.handoffs[key] = {
          from: id,
          reason,
          finished: Object.keys(j.answers),
          package: part?.brief || call.focus?.title,
        }
        throw new OfficeError('limit', tx('Kalan aşamaları korumak için ek çağrı hakkı gerekli.'))
      }
      if (
        !j.rules.autoHandoff ||
        call.single ||
        call.noRetry ||
        noRoom ||
        (stage === 'quality' && tried.length >= 1) ||
        !recoverable.includes(err.code)
      ) {
        if (err.code === 'quota' && sleep) throw new OfficeError('waiting', reason, sleep.until)
        throw err
      }
      j.handoffs[key] = {
        from: id,
        reason,
        finished: Object.keys(j.answers),
        package: part?.brief || call.focus?.title,
      }
      tried.push(id)
    }
  }
  async batch(j, items, fn, signal) {
    let next = 0
    const errors = []
    const worker = async () => {
      while (!errors.length && next < items.length) {
        check(signal)
        const i = next++
        try {
          await fn(items[i], i)
        } catch (e) {
          errors.push(e)
        }
      }
    }
    await Promise.allSettled(Array.from({ length: Math.min(items.length, j.rules.parallel) }, worker))
    check(signal)
    if (errors.length) {
      const error = errors.find((e) => e.code !== 'waiting') || errors.sort((a, b) => a.until - b.until)[0]
      throw error
    }
  }
  // PAO-22B: did the test command change since this job started? The change
  // log may skip package.json (size, private-looking content, 240 records),
  // so compare fingerprints from the disk. Unknown counts as changed.
  testGuard(j) {
    const base = j.checkBase,
      now = this.localTest?.base?.(j)
    if (!base || base.unknown || !now) return 'unknown'
    if (base.manifest !== now.manifest || changedFiles(j).some((name) => name.toLowerCase() === 'package.json'))
      return 'manifest'
    if (base.kind !== now.kind || base.command !== now.command) return 'command'
    return null
  }
  // Never run a command this job may have introduced. Recorded, so a resume
  // neither repeats the note nor runs the test.
  guardSkip(j, guard) {
    j.checks.status = 'skipped'
    j.checkSteps = { ...(j.checkSteps || {}), tested: true, ...(j.checkSteps?.fixed ? { retested: true } : {}) }
    this.mark(j, 'note', {
      text:
        guard === 'manifest'
          ? tx('Yerel test atlandı · package.json bu işte değişti')
          : guard === 'command'
            ? tx('Yerel test atlandı · test komutu bu işte değişti')
            : tx('Yerel test atlandı · test komutu doğrulanamadı'),
    })
  }
  // The repair may have written the folder. The earlier result no longer describes it.
  staleTest(j) {
    if (j.test) j.test.stale = true
    if (j.checks) j.checks.status = 'stale'
  }
  // docs/karar-PAO-35A.md. Free check first: a delivered file that cannot be parsed
  // goes straight back to its author, once, before anyone is paid to review it.
  // `j.syntax` is the checkpoint: a started call is never sent again after a stop.
  async syntaxCheck(j, signal) {
    if (j.mode !== 'live' || j.direct || !j.final || j.qualityPending || j.answers.quality || j.fix || j.checkSteps?.tested) return
    if (!j.syntax) {
      const errors = deliveredErrors(j)
      if (!errors.length) return
      const author = j.team.find((a) => a.id === j.final.agent && a.enabled)
      const audit = j.rules.quality ? 1 : 0
      const able = author && !j.unavailable[author.id] && !j.poolsOff[author.pool]
      // Not saved on its own: call() stores it in the same write that books the call.
      j.syntax = { status: 'skipped', at: Date.now(), files: errors.map((x) => x.path) }
      const room = Math.max(j.rules.maxCalls, j.smart?.ceiling || 0)
      if (able && j.used + 1 + audit <= room) {
        delete j.syntax
        this.askTarget(j)
        j.syntax = { status: 'skipped', at: Date.now(), files: errors.map((x) => x.path) }
        const prior = j.stage,
          limit = j.rules.maxCalls
        // A smart job keeps one call for a fix round; a file that cannot run needs it first.
        if (j.used + 1 + audit > j.rules.maxCalls) j.rules.maxCalls = room
        const source = { stage: 'fix', force: author.id, single: true, noRetry: true, syntax: errors }
        j.syntax.status = 'running'
        j.stage = 'fix'
        try {
          await this.call(j, 'syntax', source, signal)
          j.syntax.status = 'done'
        } catch (e) {
          const stop = signal.aborted || !(e instanceof OfficeError)
          if (!source.sent && stop) delete j.syntax
          else j.syntax.status = !source.sent ? 'skipped' : signal.aborted ? 'interrupted' : 'failed'
          // The kept call was not used here, so it stays kept.
          if (!source.sent) j.rules.maxCalls = limit
          if (stop) throw e
          this.mark(j, 'warning', { stage: 'fix', text: tx('Söz dizimi düzeltmesi yapılamadı. ') + shortReason(e) })
        } finally {
          j.stage = prior
          this.save(j)
        }
      }
    } else if (j.syntax.status === 'running') {
      j.syntax.status = j.answers.syntax ? 'done' : 'interrupted'
      // Stopped during the call: a full-access author may have written unrecorded files.
      if (!j.answers.syntax && (j.reaches || []).some((r) => r.key === 'syntax' && r.used === 'full')) j.unrecorded = true
      this.save(j)
    }
    this.syntaxNote(j)
  }
  // docs/karar-PAO-63A.md rule 5: the author follows the instructions no producing
  // call has seen, inside the calls the job already has.
  canSteer(j) {
    if (j.discuss) return null
    if (j.mode !== 'live' || j.direct || !j.final || j.qualityPending || j.quality || j.fix) return null
    if ((j.steers?.length || 0) <= Math.max(j.steered || 0, j.steerTried || 0) || !hasRoom(j)) return null
    const author = j.team.find((a) => a.id === j.final.agent && a.enabled)
    return author && !j.unavailable[author.id] && !j.poolsOff[author.pool] ? author : null
  }
  // True when a step was tried. `steerTried` is the checkpoint: it is stored in the
  // write that books the call, and a sent step is never sent again after a stop.
  async steerStep(j, signal) {
    const author = this.canSteer(j)
    if (!author) return false
    this.askTarget(j)
    const before = { tried: j.steerTried, maxCalls: j.rules.maxCalls, stage: j.stage }
    const source = {
      stage: 'fix',
      steer: true,
      force: author.id,
      single: true,
      noRetry: true,
      usePhotos: supportedImage(author),
    }
    const number = Object.keys(j.answers).filter((k) => k.startsWith('steer-')).length + (j.steerLost || 0) + 1
    j.steerTried = j.steers.length
    j.rules.maxCalls = Math.max(j.rules.maxCalls, Math.min(callRoom(j), j.used + 1 + (j.rules.quality ? 1 : 0)))
    j.stage = 'fix'
    try {
      await this.call(j, 'steer-' + number, source, signal)
    } catch (e) {
      // A step whose booking could not be saved was never sent: it stays due.
      const stop = signal.aborted || !(e instanceof OfficeError) || (!source.sent && e.code === 'storage')
      if (!source.sent) j.rules.maxCalls = before.maxCalls
      else j.steerLost = (j.steerLost || 0) + 1
      if (!source.sent && stop) j.steerTried = before.tried
      if (stop) throw e
      this.mark(j, 'warning', { stage: 'fix', text: tx('Talimat adımı yapılamadı.') + ' ' + shortReason(e) })
    } finally {
      j.stage = before.stage
      this.save(j)
    }
    return true
  }
  // Runs in the write that ends the call, so a restart finds the job consistent.
  steerSettled(j, key, source) {
    const done = j.answers[key],
      offered = j.files.some((f) => f.key === key)
    if (offered && j.checks) delete j.checks.proof
    if (source.wrote) stepWrote(j)
    // PAO-73A: a note written before this step describes an older delivery.
    if ((source.wrote || offered || done) && j.final) delete j.final.projectNote
    if (!done) return
    // A delivery without files is the answer itself.
    if (!source.wrote && !auditFiles(j).length) j.final = { ...j.final, answer: done.answer }
    if (!this.unselected(j, key)) j.steered = done.told
  }
  // Did this step offer a file while another version is applied? That needs the owner's choice.
  unselected(j, key) {
    const current = new Set(auditFiles(j).map((f) => f.id))
    // The same content written to disk by the same step is not a pending choice.
    const written = (f) =>
      j.files.some((x) => x.key === key && x.applied && x.name.toLowerCase() === f.name.toLowerCase() && x.content === f.content)
    return j.files.some((f) => f.key === key && !f.applied && !current.has(f.id) && !written(f))
  }
  // The owner must not read "ready" over a file that cannot run.
  syntaxNote(j) {
    const text = deliveredErrors(j)
      .map((x) => x.path + ':' + x.line + ' · ' + x.message)
      .join('\n')
    if (!text || j.syntaxNoted === text) return
    j.syntaxNoted = text
    this.mark(j, 'warning', { stage: 'fix', text: tx('Söz dizimi hatası · dosya bu hâliyle çalışmaz') + '\n' + text })
  }
  // docs/karar-PAO-22A.md rules 3, 4, 6 and 9. After the delivery and before
  // the quality phase: run the project's own test at most once, plus a single
  // rerun after one repair call by the full-access author (or manager, PAO-30B).
  async localCheck(j, signal) {
    const hook = this.localTest
    if (!hook || j.mode !== 'live' || !this.root || !j.final || j.qualityPending || j.fix) return
    const steps = j.checkSteps || {}
    if (!steps.tested) {
      if (!hook.allowed(j)) return
      const files = changedFiles(j)
      // Fixed codes only: none, skipped, passed, failed, stale, empty, error.
      j.checks = { auto: false, status: !files.length ? 'none' : 'error', repaired: false, skippedQuality: false }
      if (!files.length) {
        j.checkSteps = { tested: true }
        this.save(j)
        return
      }
      const guard = this.testGuard(j)
      if (guard) return this.guardSkip(j, guard)
      const test = await hook.run(j, signal)
      j.checkSteps = { tested: true }
      Object.assign(j.checks, { auto: !!test, status: test ? testEvidence(test).status : 'error' })
      this.save(j)
    }
    check(signal)
    const evidence = localEvidence(j.checkSteps.tested && j.test?.auto ? j.test : null)
    if (j.checkSteps.fixed) {
      // A saved repair answer is a repair, also when the restart came before the mark.
      if (j.answers.repair && !j.checks.repaired) {
        j.checks.repaired = true
        delete j.final.projectNote
        if (!j.checkSteps.retested) this.staleTest(j)
        this.save(j)
      }
      // A repair answer needs exactly one more run, also after a restart.
      // So does an instruction step that wrote after the repair, even a failed one.
      if ((j.answers.repair ? !j.checkSteps.retested : j.checkSteps.retested === false) && hook.allowed(j)) {
        // Stopped during the repair: its writes may be unrecorded.
        if (!j.answers.repair && !j.checkSteps.repairFailed) j.unrecorded = true
        const guard = this.testGuard(j)
        if (guard) return this.guardSkip(j, guard)
        const test = await hook.run(j, signal)
        j.checkSteps.retested = true
        j.checks.status = test ? testEvidence(test).status : 'error'
        this.save(j)
      } else if (!j.answers.repair && !j.checkSteps.repairFailed && j.test && !j.test.stale) {
        // Stopped during the repair: its writes may be unrecorded.
        j.unrecorded = true
        this.staleTest(j)
        this.save(j)
      }
      return
    }
    if (evidence?.status !== 'failed' || !evidence.trusted) return
    const author = j.team.find((a) => a.id === j.final.agent)
    const wroteFull = (j.reaches || []).some((r) => r.agent === j.final.agent && r.used === 'full')
    const full = (a) =>
      !!a &&
      reachLevel(a.pool, a.reach, { root: this.root, demo: false, stage: 'repair', delivery: j.answerDelivery === true }).used === 'full'
    // PAO-30B rule 7: on light work the manager makes the one repair, if able to.
    const boss = j.smart?.work ? j.team.find((a) => a.id === j.boss && a.enabled) : null
    // A manager resting on its quota leaves the repair to the author.
    const ready = (a) =>
      rank(this.context(), j, { stage: 'repair', force: a.id }).some((x) => x.agent.id === a.id && x.q.ready)
    const lead =
      boss && !j.unavailable[boss.id] && !j.poolsOff[boss.pool] && full(boss) && ready(boss) ? boss : null
    const fixer = lead || author
    const still = full(fixer)
    // Keep the call the quality phase still needs inside the ceiling. A chat has no quality phase.
    const audit = !j.direct && (j.rules.quality || j.qualityPending) && !j.answers.quality ? 1 : 0
    if (!wroteFull || !still || j.used + 1 + audit > j.rules.maxCalls) return
    this.askTarget(j)
    j.checkSteps.fixed = true
    const prior = j.stage
    j.stage = 'repair'
    this.save(j)
    const test = j.test
    const source = {
      stage: 'repair',
      force: fixer.id,
      single: true,
      noRetry: true,
      focus: { command: test.command, exitCode: test.code, output: test.output, files: changedFiles(j) },
    }
    try {
      await this.call(j, 'repair', source, signal)
    } catch (e) {
      if (signal.aborted || !(e instanceof OfficeError)) throw e
      j.stage = prior
      j.checkSteps.repairFailed = true
      if (source.wrote) {
        this.staleTest(j)
        delete j.final.projectNote
      }
      this.mark(j, 'warning', { stage: 'repair', text: tx('Test düzeltmesi yapılamadı. ') + shortReason(e) })
      return
    }
    j.stage = prior
    j.checks.repaired = true
    delete j.final.projectNote
    this.staleTest(j)
    this.save(j)
    check(signal)
    if (!hook.allowed(j)) return
    const guard = this.testGuard(j)
    if (guard) return this.guardSkip(j, guard)
    const again = await hook.run(j, signal)
    j.checkSteps.retested = true
    j.checks.status = again ? testEvidence(again).status : 'error'
    this.save(j)
  }
  // docs/karar-PAO-22A.md rules 7 and 8. Only smart mode, only when nextStep
  // stops on a trusted passing local test, never after an owner request.
  skipsQuality(j) {
    if (!j.smart || j.qualityPending || !j.checks?.auto || !j.test?.auto) return false
    // PAO-22B: the stored result may be old (a restart, a project revision
    // during the run). Read the disk again; a stale result is no evidence.
    if (j.checks.status !== 'passed' || j.test.stale) return false
    if (!this.localTest?.fresh?.(j)) {
      this.staleTest(j)
      this.save(j)
      return false
    }
    if (halfDone(j) || !coveredByTests(j)) return false
    const evidence = localEvidence(j.test)
    const { step, reason } = nextStep({
      risk: j.smart.risk,
      explicit: smartExplicit(j.smart, j.rules.reviewPlan),
      attempts: 1,
      test: evidence ? { status: evidence.status, trusted: evidence.trusted } : null,
      review: null,
    })
    return step === 'stop' && reason === 'checks_passed'
  }
  // docs/karar-PAO-40A.md. A low-risk job that delivered one new test file: the
  // file is tried here, and only a complete result replaces the audit call.
  async provesTests(j, signal) {
    // The files may have changed since: an old result never speaks for them.
    const before = JSON.stringify(j.checks?.proof)
    if (j.checks) delete j.checks.proof
    const explicit = smartExplicit(j.smart, j.rules.reviewPlan)
    if (!j.smart || j.smart.risk !== false || halfDone(j) || j.mode !== 'live' || !j.final) return false
    if (explicit.review || explicit.team || explicit.vote || explicit.plan) return false
    if (j.smart.work !== 'tests') return false
    if (!this.localTest?.probe?.(j)) return false
    // A project test that failed, saw nothing or is out of date is not overruled.
    const known = testEvidence(j.test)?.status
    if (known && (known !== 'passed' || this.localTest.fresh?.(j) !== true)) return false
    const whole = () => auditFiles(j).every((f) => !f.applied || appliedMatches(this.root, f))
    if (!whole()) return false
    const proof = await tryTests(j, signal, { root: this.root })
    check(signal)
    if (!proof || !whole() || (!proof.ran && !proof.failing?.length)) return false
    // An audit the owner asked for always runs; the trial only informs it.
    const complete = !j.qualityPending && !j.steers?.length && proof.ran && proof.caught === proof.total
    j.checks ??= { auto: false, status: 'none', repaired: false, skippedQuality: false }
    j.checks.proof = { ran: proof.ran, tests: proof.tests, caught: proof.caught, total: proof.total, ...(proof.failing?.length ? { failing: proof.failing } : {}) }
    if (before !== JSON.stringify(j.checks.proof))
      this.mark(j, 'note', {
        stage: 'quality',
        text: !proof.ran
          ? tx('Teslim edilen testler yerel denemede geçmedi · denetim sürüyor')
          : [
              tx('Teslim edilen testler yerelde geçti'),
              tx('yakalanan bozuk kopya') + ' ' + proof.caught + '/' + proof.total,
              complete ? tx('denetim çağrısı yapılmadı') : tx('denetim sürüyor'),
            ].join(' · '),
      })
    return complete
  }
  auditSource(j, manual, recheck = false) {
    const force = manual?.id || j.revisionPair?.checker
    const source = {
      stage: 'quality',
      to: j.final.agent,
      role: 'review',
      prefer: j.lead?.status === 'done' && j.lead.reviewer ? j.lead.reviewer : undefined,
      usePhotos: !!((j.rules.pair || j.smart) && j.attachments.length),
      noRetry: !!j.rules.pair && !j.smart,
      exclude: j.team.filter((a) => !independentOfFinal(j, a)).map((a) => a.id),
      // PAO-49A rule 7: nobody audits a delivery it wrote alone, unless the owner says so.
      excludedModels: [j.final.sourceModel, force ? null : soleAuthor(j)].filter(Boolean),
      // Prefer someone who neither drafted nor revised a workstream.
      // For small teams the final-author exclusion still applies.
      usedIds: unique([
        ...auditFiles(j).map((f) => f.from),
        ...j.parts.flatMap((p) => [p.agent, p.revised?.agent]).filter(Boolean),
      ]),
      appliedMatches: Object.fromEntries(
        auditFiles(j)
          .filter((f) => f.applied)
          .map((f) => [f.id, appliedMatches(this.root, f)]),
      ),
      force,
      single: !!manual,
      // PAO-62A rule 4: set before the size check below, which measures the whole request.
      ...(recheck ? { recheck: true } : {}),
    }
    // PAO-47A rule 7: a forecast has no real delivery to measure.
    // PAO-49A rule 6: Sonnet first when GLM wrote the small job; that order replaces this one.
    source.sonnet = !force && wroteSmall(j)
    source.small = !source.sonnet && !this.context().forecast && smallAudit(j, source)
    return source
  }
  // docs/karar-PAO-30A.md rules 6 and 7. The author who may answer one audit
  // finding round, or null when today's behaviour stays. Any author can offer
  // proposal files, so a missing full access alone does not stop the fix.
  fixAuthor(j) {
    if (!j.smart || j.smart.kind === 'solo' || j.direct || j.mode !== 'live' || !j.final) return null
    // PAO-63A rule 9: an instruction sent during the audit rides on the same one fix.
    const late = uncovered(j).length && ['pass', 'uncertain'].includes(j.quality?.verdict)
    if ((j.quality?.verdict !== 'revise' && !late) || j.quality.manual || smartExplicit(j.smart, j.rules.reviewPlan).solo) return null
    if (j.used + 1 > Math.max(j.rules.maxCalls, j.smart.ceiling || 0)) return null
    const author = j.team.find((a) => a.id === j.final.agent && a.enabled)
    return author && !j.unavailable[author.id] && !j.poolsOff[author.pool] ? author : null
  }
  // The audit describes an earlier version. It stays readable, never as current.
  supersede(j) {
    if (j.quality) j.quality.superseded = true
    if (j.fix.wrote || j.fix.changed) {
      if (j.checks) delete j.checks.proof
      // PAO-73A: the proposed note describes the delivery before the fix. A later pass must not bring it back.
      if (j.final) delete j.final.projectNote
    }
    if (j.fix.wrote && j.test) j.test.stale = true
    if (j.fix.wrote && j.test && j.checks) j.checks.status = 'stale'
  }
  // docs/karar-PAO-37A.md. A free look at the auditor's own examples before the
  // paid fix. True when none of the reported defects happened. The verdict stays.
  async probeAudit(j, signal) {
    const q = j.quality
    if (!q?.examples?.length || !this.localTest?.probe?.(j)) return false
    if (!q.probed) {
      const results = await probeExamples(j, signal, { root: this.root })
      check(signal)
      q.examples = q.examples.map((row, i) => ({ ...row, local: results[i] }))
      q.probed = true
      const count = (kind) => results.filter((r) => r.result === kind).length
      if (count('matches') + count('differs'))
        this.mark(j, 'note', {
          stage: 'quality',
          text: [
            tx('Denetçinin örnekleri yerelde denendi'),
            tx('doğrulanan') + ' ' + count('differs'),
            tx('görülmeyen') + ' ' + count('matches'),
            tx('denenemeyen') + ' ' + count('unknown'),
          ].join(' · '),
        })
      else this.save(j)
    }
    // The audit took minutes and a stop may lie between: look at the disk again.
    if (j.test && !j.test.stale && !this.localTest.fresh?.(j)) {
      this.staleTest(j)
      this.save(j)
    }
    if (!refuted(j)) return false
    if (auditFiles(j).some((f) => f.applied && !appliedMatches(this.root, f))) return false
    if (!q.refuted) {
      q.refuted = true
      this.mark(j, 'note', { stage: 'quality', text: tx(
        uncovered(j).length && !j.fix
          ? 'Bildirilen sorunlar yerelde görülmedi · düzeltme yalnız talimat için yapılıyor'
          : j.fix
          ? 'İkinci denetimin bildirdiği sorunlar yerelde görülmedi · karar sende'
          : 'Bildirilen sorunlar yerelde görülmedi · düzeltme çağrısı yapılmadı, karar sende',
      ) })
    }
    return true
  }
  // PAO-30A rules 6 to 9. One fix call by the delivery author, one test rerun,
  // and one more independent audit of what the fix changed (PAO-62A). `j.fix`
  // is the checkpoint: a started call is never sent again after a stop.
  async auditFix(j, signal) {
    const prior = j.stage
    if (!j.fix) {
      const author = this.fixAuthor(j)
      if (!author) return
      if ((await this.probeAudit(j, signal)) && !uncovered(j).length) return
      this.askTarget(j)
      // An author without image support delivered from the plan's description, and can fix from it.
      const source = {
        stage: 'fix',
        force: author.id,
        single: true,
        noRetry: true,
        to: j.quality.agent,
        usePhotos: supportedImage(author),
      }
      // Not saved on its own: call() stores it in the same write that books the call.
      j.fix = { status: 'running', at: Date.now(), agent: author.id }
      j.stage = 'fix'
      // The call kept for this fix opens only now (rule 7).
      j.rules.maxCalls = Math.max(j.rules.maxCalls, j.smart.ceiling || 0)
      try {
        await this.call(j, 'fix', source, signal)
      } catch (e) {
        j.stage = prior
        const stop = signal.aborted || !(e instanceof OfficeError)
        if (!source.sent && stop) {
          delete j.fix
          throw e
        }
        j.fix.status = !source.sent ? 'skipped' : signal.aborted ? 'interrupted' : 'failed'
        if (j.fix.wrote) this.supersede(j)
        this.save(j)
        if (stop) throw e
        this.mark(j, 'warning', { stage: 'fix', text: tx('Denetim düzeltmesi yapılamadı. ') + shortReason(e) })
      }
      j.stage = prior
    }
    const fix = j.fix
    if (fix.status === 'running') {
      if (j.answers.fix) {
        const offered = j.files.some((f) => f.key === 'fix')
        const text = j.answers.fix.answer
        // A delivery without files is the answer itself.
        const rewritten = !fix.wrote && !auditFiles(j).length && text !== j.final.answer
        if (rewritten) j.final = { ...j.final, answer: text }
        Object.assign(fix, { status: 'done', changed: !!(fix.wrote || offered || rewritten) })
        if (fix.changed) this.supersede(j)
      } else {
        // The app stopped during the call. A full-access author may have written
        // files that nobody recorded, so nothing earlier counts as current.
        fix.status = 'interrupted'
        if ((j.reaches || []).some((r) => r.key === 'fix' && r.used === 'full')) {
          fix.wrote = j.unrecorded = true
          this.supersede(j)
        }
      }
      this.save(j)
    }
    check(signal)
    if (fix.status !== 'done' && !(fix.status === 'failed' && fix.wrote)) return
    const hook = this.localTest
    if (fix.wrote && !fix.tested && hook && this.root && hook.allowed(j)) {
      j.checks ??= { auto: false, status: 'error', repaired: false, skippedQuality: false }
      const guard = this.testGuard(j)
      if (guard) {
        fix.tested = true
        this.guardSkip(j, guard)
      } else {
        const test = await hook.run(j, signal)
        fix.tested = true
        Object.assign(j.checks, { auto: !!test, status: test ? testEvidence(test).status : 'error' })
        this.save(j)
      }
      check(signal)
    }
    // PAO-62A rule 2: ordinary work pays for a second look only when something changed.
    const ordinary = !j.smart.risk && !smartExplicit(j.smart, j.rules.reviewPlan).review
    // PAO-63A rule 9: an audit that never saw an instruction is not current either.
    if (ordinary && !fix.wrote && !fix.changed && (j.quality.told || 0) >= (j.steers?.length || 0)) return
    if (fix.recheck) {
      if (fix.recheck === 'running') {
        fix.recheck = j.answers.recheck ? 'done' : 'interrupted'
        this.save(j)
      }
      // Free and done once: a stop may lie between the audit and its trial.
      if (fix.recheck === 'done' && j.quality?.verdict === 'revise') await this.probeAudit(j, signal)
      return
    }
    const skipped = (code, text) => {
      fix.recheck = code
      this.supersede(j)
      this.mark(j, 'note', { stage: 'quality', text })
    }
    // An applied file stays the version to audit. A proposal beside it needs the
    // owner's choice first, so a second audit would only read the old text again.
    if (this.unselected(j, 'fix'))
      return skipped('unselected', tx('İkinci denetim yapılmadı · düzeltme önerisi henüz seçilmedi'))
    // PAO-62A rule 3: the failed test already holds the delivery, a model adds nothing yet.
    if (ordinary && fix.tested && testEvidence(j.test)?.status === 'failed')
      return skipped('tests', tx('İkinci denetim yapılmadı · yerel test geçmedi'))
    if (j.used + 1 > j.rules.maxCalls)
      return skipped('limit', tx('İkinci denetim için çağrı kalmadı · eski denetim güncel değil'))
    // PAO-58A: ask before the checkpoint, so consent still leads to this audit.
    this.askTarget(j)
    const source = { ...this.auditSource(j, null, true), noRetry: true }
    fix.recheck = 'running'
    j.stage = 'quality'
    try {
      await this.call(j, 'recheck', source, signal)
      fix.recheck = 'done'
    } catch (e) {
      const stop = signal.aborted || !(e instanceof OfficeError)
      if (!source.sent && stop) delete fix.recheck
      else {
        fix.recheck = signal.aborted ? 'interrupted' : 'failed'
        this.supersede(j)
      }
      this.save(j)
      if (stop) throw e
      this.mark(j, 'warning', { stage: 'quality', text: tx('İkinci denetim yapılamadı. ') + shortReason(e) })
      return
    }
    this.mark(j, 'note', { stage: 'quality', actor: j.quality.agent, text: qualityLabel(j.quality.verdict) })
    // PAO-62A rule 6: its examples are tried here too. No fix follows, the owner sees the result.
    if (j.quality.verdict === 'revise') await this.probeAudit(j, signal)
  }
  // docs/karar-PAO-36A.md: one short decision before any work. It never blocks the job.
  async askLeader(j, signal) {
    const lead = j.lead
    if (!lead || !['due', 'running'].includes(lead.status)) return
    // Rules 10-12: `running` here means the app closed during or just after the call.
    const finish = () => {
      const reply = j.answers.lead
      applyLeader(j, reply, lead.seats)
      lead.status = 'done'
      const name = (id) => label(j, id)
      this.mark(j, 'note', {
        stage: 'lead',
        actor: reply.agent,
        text: [
          tx('Lider kararı') + ' · ' + tx({ light: 'hafif iş', normal: 'olağan iş', risky: 'riskli iş' }[lead.load]),
          lead.author && tx('yazar') + ' ' + name(lead.author),
          lead.reviewer && tx('denetçi önerisi') + ' ' + name(lead.reviewer),
          lead.why,
        ]
          .filter(Boolean)
          .join(' · '),
      })
    }
    const failed = (status) => {
      lead.status = status
      j.smart.expected--
    }
    if (lead.status === 'running') {
      if (j.answers.lead) return finish()
      failed('interrupted')
      this.save(j)
      return
    }
    if (j.final || j.plan) {
      lead.status = 'skipped'
      return
    }
    // PAO-43A rule 4: the owner's level decides who may be chosen, so no `delivery` here.
    const full = (a) => reachLevel(a.pool, a.reach, { root: this.root, stage: 'final' }).used === 'full'
    const ranked = rank(this.ctx(j), j, { stage: 'final', usePhotos: true }).filter(
      (x) => !j.unavailable[x.agent.id] && !j.poolsOff[x.agent.pool],
    )
    lead.seats = leaderSeats(ranked, j.boss, full)
    if (!lead.seats.length) {
      lead.status = 'skipped'
      this.save(j)
      return
    }
    const before = { maxCalls: j.rules.maxCalls, ceiling: j.smart.ceiling }
    const source = { stage: 'lead', force: j.boss, single: true, noRetry: true, seats: lead.seats }
    j.rules.maxCalls = Math.min(lead.cap, before.maxCalls + 1)
    j.smart.ceiling = Math.min(lead.cap, before.ceiling + 1)
    j.smart.expected++
    lead.status = 'running'
    const prior = j.stage
    j.stage = 'lead'
    try {
      await this.call(j, 'lead', source, signal)
      finish()
    } catch (e) {
      const stop = signal.aborted || !(e instanceof OfficeError)
      if (j.answers.lead) throw e
      failed(source.sent ? (signal.aborted ? 'interrupted' : 'failed') : stop ? 'due' : 'skipped')
      if (!source.sent) {
        j.rules.maxCalls = before.maxCalls
        j.smart.ceiling = before.ceiling
      }
      if (stop) throw e
      this.mark(j, 'note', { stage: 'lead', text: tx('Lider karar veremedi · olağan kurallar geçerli') })
    } finally {
      j.stage = prior
      this.save(j)
    }
  }
  // docs/karar-PAO-69A.md rules 4-8. Every answer is its own checkpoint, so a restart
  // asks only the voices that are still missing. No answer of a running round is shown.
  async discussion(j, phase, signal) {
    const d = j.discuss
    if (!j.final) {
      // Fewer than two opinions stopped it earlier: those voices are asked again.
      if (answered(j, 1).length < 2) d.absent = d.absent.filter((a) => a.round !== 1)
      for (let round = Math.max(1, d.round); round <= d.rounds && !d.ended; round++) {
        d.round = round
        // Rule 7: an instruction newer than this keeps the discussion open.
        d.told[round] ??= j.steers?.length || 0
        phase('opinion', round)
        this.save(j)
        await this.batch(j, d.voices, (v, index) => this.askVoice(j, v, index, round, signal), signal)
        if (round === 1 && answered(j, 1).length < 2) {
          const open = tx('Tartışma için en az iki görüş gerekli. Bağlantı açılınca sürecek.')
          this.tooFew(j, 1, open, tx('Tartışma için en az iki görüş gerekli. Bağlantıları denetle.'))
        }
        if (agreed(j, round)) d.ended = 'agreed'
      }
      d.ended ||= 'rounds'
      if (voting(j)) await this.ballot(j, phase, signal)
      else {
        // Everybody agreed on the way: there is nothing left to choose between.
        if (d.vote) this.mark(j, 'note', { text: tx('Herkes aynı yönde. Oylamaya gerek kalmadı, ortak plan yazılıyor.') })
        phase('joint')
        this.save(j)
        await this.call(j, 'final', { stage: 'joint', force: j.boss, usePhotos: false }, signal)
      }
    }
    check(signal)
    const { vote } = j.final
    j.manager = j.final.agent
    j.status = 'review'
    j.finished = Date.now()
    this.mark(j, 'note', {
      text: !vote
        ? tx('Plan hazır, onayını bekliyor.')
        : (vote.winner ? tx('Oylama bitti, onayını bekliyor.') : tx('Oylamada kazanan çıkmadı. Seçimi sen yap.')) +
          ' ' + voteLine(vote),
    })
  }
  // docs/karar-PAO-75A.md. The manager writes the options, every voice casts one ballot
  // without seeing another, and the app counts. Options and ballots are checkpoints too.
  async ballot(j, phase, signal) {
    const d = j.discuss
    if (!j.answers.options) {
      phase('options')
      this.save(j)
      await this.call(j, 'options', { stage: 'options', force: j.boss, usePhotos: false }, signal)
    }
    if (answered(j, VOTE).length < 2) d.absent = d.absent.filter((a) => a.round !== VOTE)
    phase('ballot')
    this.save(j)
    await this.batch(j, d.voices, (v, index) => this.askVoice(j, v, index, VOTE, signal), signal)
    if (answered(j, VOTE).length < 2) {
      const open = tx('Oylama için en az iki oy gerekli. Bağlantı açılınca sürecek.')
      this.tooFew(j, VOTE, open, tx('Oylama için en az iki oy gerekli. Bağlantıları denetle.'))
    }
    check(signal)
    j.final = { ...voteResult(j), at: Date.now() }
    delete j.unfinished
  }
  // Rule 6. Too few voices to go on: more calls, a later time or the owner can change that.
  tooFew(j, round, open, blocked) {
    const gone = absentIn(j, round)
    if (gone.some((a) => a.noCall))
      throw new OfficeError('limit', tx('Çağrı tavanına ulaşıldı. Kaldığı yerden sürdürmek için ek hak ver.'))
    const times = gone.map((a) => a.until).filter((t) => t > Date.now())
    throw times.length ? new OfficeError('waiting', open, Math.min(...times)) : new OfficeError('blocked', blocked)
  }
  // One voice of one round. A voice that cannot answer is absent, never an error of the round.
  async askVoice(j, v, index, round, signal) {
    const d = j.discuss
    if (j.answers[opinionKey(round, v.id)] || d.absent.some((a) => a.voice === v.id && a.round === round)) return
    const absent = (reason, more = {}) => {
      d.absent.push({ voice: v.id, round, reason, ...more })
      this.save(j)
    }
    // Rule 2: only connections that still run this very model speak for it.
    let seats = voiceSeats(v, j.team)
    if (!seats.length) return absent(tx('modeli değişti ya da ekipten çıktı'))
    // The last call belongs to the plan, otherwise everything said so far is lost. A vote
    // needs the options and two ballots; its own ballots need nothing after them.
    const kept = round === VOTE ? 0 : d.vote ? 3 : 1
    if (j.rules.maxCalls - j.used < kept + 1) return absent(tx('çağrı hakkı kalmadı'), { noCall: true })
    let first
    for (;;) {
      const source = {
        stage: round === VOTE ? 'ballot' : 'opinion',
        ...(round === VOTE ? {} : { round }),
        voice: v.id,
        index,
        single: true,
        noRetry: true,
        only: seats.map((a) => a.id),
        usePhotos: j.attachments.length > 0 && seats.some(supportedImage),
      }
      try {
        await this.call(j, opinionKey(round, v.id), source, signal)
        return
      } catch (e) {
        if (signal.aborted || !(e instanceof OfficeError) || e.ask || ['limit', 'cancelled', 'storage'].includes(e.code))
          throw e
        // The voice is named beside it, so its own name and the full stop are left out.
        const own = seats.find((a) => shortReason(e).startsWith(a.name + ' · '))
        const reason = shortReason(e).slice(own ? own.name.length + 3 : 0).replace(/\.$/, '')
        const times = [first?.until, e.until].filter(Boolean)
        const until = times.length ? { until: Math.min(...times) } : {}
        // Rule 2: another connection of the same model takes over once, in this round,
        // if the agreed calls still cover everybody else and the plan.
        const rest = seats.filter((a) => a.id !== source.seat)
        const again =
          !first &&
          source.sent &&
          rest.length &&
          j.rules.autoHandoff &&
          ['waiting', ...CONNECTION].includes(e.code) &&
          extraNeeded(j) === 0
        if (!again) return absent(first?.reason || reason, until)
        first = { reason, ...until }
        seats = rest
      }
    }
  }
  async run(j, signal) {
    try {
      check(signal)
      j.status = 'running'
      j.problem = null
      j.wake = null
      // PAO-22B: what decides the test command, before any worker may change it.
      // A job resumed after its delivery cannot know it any more.
      if (!j.checkBase && j.mode === 'live' && this.root && this.localTest?.base)
        j.checkBase = j.final ? { unknown: true } : this.localTest.base(j) || { unknown: true }
      if (j.smart && extraNeeded(j) > 0)
        throw new OfficeError('limit', tx('Kalan aşamaları korumak için ek çağrı hakkı gerekli.'))
      this.save(j)
      const phase = (stage, round) => {
        j.stage = stage
        j.round = round
        if (stage === 'vote' && !j.met) {
          j.met = true
          this.mark(j, 'meeting', {
            stage,
            actor: j.manager,
            participants: unique([...j.participants, j.manager]),
            action: 'meet',
            progress: { done: j.parts.filter((p) => p.output).length, total: j.parts.length },
            text: tx('Toplantı başladı. Oylar bağımsız veriliyor.'),
          })
        }
        if (stage === 'opinion' && !j.met) {
          j.met = true
          this.mark(j, 'meeting', {
            stage,
            actor: j.boss,
            participants: j.discuss.voices.map((v) => v.seats[0]),
            action: 'meet',
            progress: { done: 0, total: j.discuss.voices.length },
            text: tx('Tartışma başladı.'),
          })
        }
      }
      if (j.lead) {
        await this.askLeader(j, signal)
        check(signal)
      }
      if (j.direct) {
        phase('chat')
        await this.call(j, 'chat', { stage: 'chat', force: writer(j), usePhotos: true }, signal)
        check(signal)
        await this.localCheck(j, signal)
        check(signal)
        j.status = 'done'
        j.finished = Date.now()
        j.manager = j.final.agent
        this.save(j)
        return
      }
      if (j.discuss) return await this.discussion(j, phase, signal)
      if (!j.final && (j.rules.pair || j.smart?.kind === 'solo')) {
        phase('final')
        const small = planSmallWriter(this.ctx(j), j)
        await this.call(
          j,
          'final',
          { stage: 'final', force: writer(j), usePhotos: true, noRetry: !j.smart, small },
          signal,
        )
        j.manager = j.final.agent
        auditAfterHandover(j)
        this.save(j)
      } else if (!j.final) {
        if (!j.plan) {
          phase('plan')
          await this.call(j, 'plan', { stage: 'plan', force: j.boss, usePhotos: true }, signal)
        }
        if (j.rules.reviewPlan && !j.approvedPlan) {
          j.status = 'planReview'
          this.mark(j, 'note', { text: tx('Plan incelemende. İş bölümü onayından sonra ekip başlayacak.') })
          return
        }
        if (j.parts.some((p) => !p.output)) {
          phase('branch')
          await this.batch(
            j,
            j.parts,
            (p, index) =>
              this.call(
                j,
                'branch-' + index,
                {
                  stage: 'branch',
                  index,
                  focus: { number: index + 1, title: p.title, brief: p.brief },
                  role: p.role,
                  prefer: p.prefer,
                },
                signal,
              ),
            signal,
          )
        }
        const reviewers = Array.from({ length: j.rules.reviewers }, (_, i) => i)
        for (let r = 1; r <= j.rules.rounds; r++) {
          const reviewed = reviewTargets(j.rules, r, j.parts.length)
          const reviewKeys = reviewed.map((_, i) => 'review-' + r + '-' + i)
          if (reviewKeys.some((k) => !j.answers[k])) {
            phase('review', r)
            await this.batch(
              j,
              reviewed,
              (index, i) => {
                const p = j.parts[index],
                  author = p.revised?.agent || p.agent
                return this.call(
                  j,
                  reviewKeys[i],
                  {
                    stage: 'review',
                    round: r,
                    index: i,
                    branch: index,
                    to: author,
                    exclude: [author],
                    excludedModels: [(p.revised || p.output)?.sourceModel],
                    role: tx('Eleştiri'),
                    usedIds: Object.values({ ...j.answers, ...j.inflight })
                      .filter((x) => x.stage === 'review' && x.round === r)
                      .map((x) => x.agent),
                    focus: {
                      number: index + 1,
                      title: p.title,
                      brief: p.brief,
                      answer: (p.revised || p.output).answer,
                    },
                  },
                  signal,
                )
              },
              signal,
            )
          }
          const authors = [...new Set(reviewed)]
          if (authors.some((index) => !j.answers['reply-' + r + '-' + index])) {
            phase('reply', r)
            await this.batch(
              j,
              authors,
              (index) => {
                const p = j.parts[index],
                  reviews = reviewKeys.filter((_, i) => reviewed[i] === index).map((k) => j.answers[k])
                return this.call(
                  j,
                  'reply-' + r + '-' + index,
                  {
                    stage: 'reply',
                    round: r,
                    index,
                    branch: index,
                    force: p.revised?.agent || p.agent,
                    to: reviews[0].agent,
                    exclude: reviews.map((u) => u.agent),
                    excludedModels: reviews.map((u) => u.sourceModel),
                    focus: {
                      title: p.title,
                      number: index + 1,
                      brief: p.brief,
                      answer: (p.revised || p.output).answer,
                      feedback: reviews.map((u) => ({
                        from: u.agent,
                        review: u.answer,
                        suggestion: u.suggestion,
                      })),
                    },
                  },
                  signal,
                )
              },
              signal,
            )
          }
        }
        if (!j.tally && j.smart?.kind !== 'squad') {
          phase('vote')
          await this.batch(
            j,
            reviewers,
            (i) =>
              this.call(
                j,
                'vote-' + i,
                {
                  stage: 'vote',
                  index: i,
                  group: 'vote-',
                  choices: choices(j),
                  prefer: j.exchange.filter((x) => x.stage === 'review')[i]?.agent,
                },
                signal,
              ),
            signal,
          )
          j.tally = tally(j)
          this.mark(j, 'decision', { stage: 'vote', actor: j.manager, text: j.tally.description })
        }
        check(signal)
        phase('final')
        await this.call(j, 'final', { stage: 'final', force: j.boss }, signal)
      }
      check(signal)
      let covered, skip
      for (;;) {
        // Instructions first: the checks below then look at the version that follows them.
        while (await this.steerStep(j, signal)) check(signal)
        await this.syntaxCheck(j, signal)
        check(signal)
        await this.localCheck(j, signal)
        check(signal)
        if (this.canSteer(j)) continue
        const due = (j.rules.quality || j.qualityPending) && !j.answers.quality
        // PAO-63A rule 8: local tests do not speak for an instruction.
        covered = due && !j.steers?.length && this.skipsQuality(j)
        skip = covered || (due && (await this.provesTests(j, signal)))
        // One may have arrived during the trial.
        if (this.canSteer(j)) continue
        skip &&= !j.steers?.length
        break
      }
      if (skip && !j.checks.skippedQuality) {
        j.checks.skippedQuality = true
        if (!covered) this.save(j)
        else this.mark(j, 'note', { stage: 'quality', text: tx('Yerel test geçti · denetim çağrısı yapılmadı') })
      }
      if (!skip && (j.rules.quality || j.qualityPending) && !j.answers.quality) {
        phase('quality')
        const manual = j.qualityPending
        try {
          if (manual && j.used >= manual.ceiling)
            throw new OfficeError('limit', tx('Kontrol için ayrılan çağrı kullanıldı.'))
          await this.call(
            j,
            'quality',
            this.auditSource(j, manual),
            signal,
          )
        } catch (e) {
          if (
            signal.aborted ||
            !(e instanceof OfficeError) ||
            e.ask ||
            ![...recoverable, 'limit', 'blocked', 'waiting', 'context'].includes(e.code)
          )
            throw e
          j.quality = { verdict: 'unavailable', at: Date.now(), answer: shortReason(e), code: e.code }
        }
        this.mark(j, 'note', {
          stage: 'quality',
          actor: j.quality.agent,
          text:
            qualityLabel(j.quality.verdict) +
            (j.quality.verdict === 'unavailable' ? ' · ' + j.quality.answer : ''),
        })
      }
      const manual = !!j.qualityPending
      delete j.qualityPending
      check(signal)
      if (!manual) await this.auditFix(j, signal)
      check(signal)
      if (j.mode === 'live' && !j.direct && j.final) this.syntaxNote(j)
      // PAO-63A rule 10. Nothing is awaited from here on, so no instruction slips in between.
      if (j.quality && (j.quality.told || 0) < (j.steers?.length || 0)) j.quality.superseded = true
      j.status = 'review'
      j.finished = Date.now()
      if (missed(j).length)
        this.mark(j, 'warning', {
          text: tx('Talimat bu işe yetişmedi. Düzeltme iste: metin hazır gelir.') + '\n' + missed(j).map((s) => s.text).join('\n'),
        })
      const tested = testWarning(j)
      this.mark(j, 'note', {
        text:
          tested === 'failed'
            ? tx('Teslim hazır değil: yerel test geçmedi. Düzeltme iste veya uyarıyı okuyup karar ver.')
            : tested
              ? tx('İş bitti ama yerel test sonuç vermedi. Karar vermeden önce kontrol et.')
              : missed(j).length
                ? tx('İş bitti ama verilemeyen talimat var. Karar vermeden önce kontrol et.')
                : tx('Teslim hazır. Dosyalar ve testler için karar sende.'),
      })
    } catch (error) {
      if (signal.aborted || error.code === 'cancelled') j.status = j.cancelRequested ? 'cancelled' : 'paused'
      else j.status = ['waiting', 'limit'].includes(error.code) ? error.code : 'blocked'
      j.wake = j.status === 'waiting' ? error.until : null
      j.problem = signal.aborted
        ? j.cancelRequested
          ? tx('Görev iptal edildi.')
          : tx('Tamamlanan adımlar kaydedildi.')
        : shortReason(error)
      this.mark(j, 'note', { text: j.problem, until: j.wake })
    }
  }
}
