import { withUltracode, hasUltracode } from './ultracode.mjs'
import { tx, setLanguage, language, isLanguage } from './i18n.mjs'
import { sameEndpoint, exhaustedCLI } from './drafts.mjs'
import pkg from '../package.json' with { type: 'json' }
import { AsyncLocalStorage } from 'node:async_hooks'
import { attachLanguage } from './i18n.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { analytics, csvReport, runUsage } from './analytics.mjs'
import { jobRetro } from './retro.mjs'
import { AnalysisService } from './analysis-service.mjs'
import { forecast } from './forecast.mjs'
import { routeProfile } from './performance.mjs'
import { recentJobs, personLog, personPulse } from './person.mjs'
import { loadMemory, changeNotes, withdrawDecision, compactDecision } from './project-notes.mjs'
import { DECIDE_MAX, decideRequest, decideRow, decideState, testHeld, testWarning } from './decide.mjs'
import { memoryRefs, resolveNotes, proposedDecision } from './memory.mjs'
import { Repository, legacyProjects } from './repository.mjs'
import { createJob, Workflow, event, extraNeeded } from './workflow.mjs'
import { smallRequest } from './small-writer.mjs'
import { answered, carryPlan, planStamp, voiceSeats, VOTE } from './discuss.mjs'
import { assessTask } from './scope.mjs'
import { STEER_BYTES, STEER_CHARS, STEER_MAX, canTake, missed, steerBytes, steerTexts, stepWrote, uncovered } from './steer.mjs'
import {
  cast,
  providers,
  rules,
  normalizeRules,
  withRoster,
  caps,
  distinctModels,
  previousMembers,
  listedSeats,
  seatFor,
  levelsFor,
  keepsUltracode,
  MORE_MODELS,
  learnLevels,
  listedLevels,
  withLevels,
} from './catalog.mjs'
import { REACHES, cliModel } from './reach.mjs'
import { claudeModels, joinModels, renewVibe, vibeModels } from './model-lists.mjs'
import { isLow, isSpent, restAsks, restEnd, restKey, tidyRests } from './rest.mjs'
import { auditFiles, independentOfFinal, qualityVerdict, reviewStamp } from './quality.mjs'
import {
  OfficeError,
  blankBook,
  statusOf,
  normalizeSnapshot,
  withCapacity,
  withCursorQuota,
  cursorReadDue,
} from './capacity.mjs'
import {
  availability,
  localCatalog,
  activeCodexModels,
  accountModels,
  cursorQuota,
  which,
  vibeFlags,
  probeVibe,
  claudeStamp,
  claudeUltracode,
} from './runner.mjs'
import {
  capture,
  canonical,
  commitChanges,
  decodePhoto,
  inventory,
  proposal,
  renderReport,
  testSpec,
  under,
  redact,
  undoChanges,
  undoPlan,
  markReverted,
  changeJournal,
  reconcileChanges,
  trackedDigest,
  manifestDigest,
  appliedMatches,
} from './workspace.mjs'
import { collectUsage, projectTest, speech, watchUsage } from './services.mjs'

const locales = new AsyncLocalStorage()
attachLanguage(() => locales.getStore())
const fail = (msg) => {
  throw new OfficeError('state', msg)
}
const clip = (s, n) =>
  String(s || '')
    .trim()
    .slice(0, n)
const appLabel = (s, n) =>
  clip(s, n)
    .replace(/[\x00-\x1f<>]/g, '')
    .trim()
const stablePath = (s) => (process.platform === 'win32' ? s.toLowerCase() : s)
const defaultMembers = cast.filter((a) => a.enabled).map((a) => a.id)
const newProject = (name, dir) => ({
  id: randomUUID(),
  name,
  dir,
  boss: 'astra',
  mode: 'demo',
  members: [...defaultMembers],
  rosterVersion: 2,
  rules: { ...rules },
  created: Date.now(),
  selected: null,
})
// The open job is checked against the disk; its list row says the same.
const sameHeld = (row, job) => (job && row.id === job.id ? { ...row, held: testHeld(job) || undefined } : row)
const projectLabel = (p) => (p.kind === 'chat' ? tx('Projesiz sohbet') : p.generated ? tx('Çalışma masası') : p.name)
// docs/karar-PAO-74A.md: one message of a single-model project, written by the chosen model
// and checked by a different one. The saved project never changes.
const secondCheck = (p, asked) =>
  asked === true && p.direct && p.mode === 'live'
    ? { ...p, direct: false, smart: false, rules: { ...p.rules, discuss: false, pair: true } }
    : p
const controls = ['paused', 'limit', 'waiting', 'blocked', 'planReview']
const sealed = ['review', 'done', 'cancelled']
const writeIssue = () => tx('Kayıt sırasında işlem kesildi. Disk alanını denetle.')
function policyFor(x) {
  const value = { useApi: x?.useApi === true, off: x?.off === true }
  for (const [key, max] of Object.entries({
    h5: 10000,
    week: 100000,
    month: 1000000,
    perCall: 100,
    budget: 100000,
    inputRate: 10000,
    outputRate: 10000,
  })) {
    let n = Number(x?.[key])
    if (!Number.isFinite(n)) n = 0
    n = Math.max(0, Math.min(n, max))
    value[key] = ['h5', 'week', 'month'].includes(key) ? Math.floor(n) : n
  }
  return value
}
function checkedProject(dir, name = '') {
  const root = canonical(dir)
  return newProject(appLabel(name, 70) || path.basename(root), root)
}
export function publicJob(j) {
  if (!j) return null
  // Keep the transport explicit. New checkpoint fields must be reviewed before
  // they're available to the renderer. Full documents are requested on demand.
  const keys = [
    'id',
    'projectId',
    'projectName',
    'created',
    'mode',
    'request',
    'title',
    'parent',
    'thread',
    'boss',
    'manager',
    'direct',
    'smart',
    'lead',
    'team',
    'attachments',
    'rules',
    'used',
    'status',
    'stage',
    'plan',
    'parts',
    'exchange',
    'ballots',
    'tally',
    'events',
    'participants',
    'final',
    'unfinished',
    'quality',
    'auditHistory',
    'validationNote',
    'qualityPending',
    'fix',
    'consoleSeat',
    'inflight',
    'test',
    'revisionOf',
    'revisionPair',
    'language',
    'wake',
    'problem',
    'rehearseLimit',
    'round',
    'finished',
    'accepted',
    'rating',
    'memoryStats',
    'suggestNote',
    'reaches',
    'answerDelivery',
    'steers',
    'steered',
    'steerAudit',
    'via',
    'from',
    'discuss',
    'basePlan',
    'startedJob',
  ]
  const fields = Object.fromEntries(keys.filter((k) => Object.hasOwn(j, k)).map((k) => [k, j[k]]))
  return {
    ...fields,
    extraNeeded: extraNeeded(j),
    context: j.context.map(({ name, masked }) => ({ name, masked })),
    files: j.files.map(
      ({
        id,
        name,
        from,
        stage,
        restricted,
        applied,
        content,
        beforeHash,
        incomplete,
        key,
        branch,
        partialContext,
        editedFrom,
        route,
        downloadOnly,
        deleted,
        reach,
      }) => ({
        id,
        name,
        from,
        stage,
        restricted,
        applied,
        incomplete: !!incomplete,
        key,
        branch,
        partialContext: !!partialContext,
        editedFrom,
        route,
        downloadOnly: !!downloadOnly,
        size: Buffer.byteLength(content),
        existing: !!beforeHash,
        ...(deleted ? { deleted: true } : {}),
        ...(reach ? { reach } : {}),
      }),
    ),
  }
}
export class OfficeController {
  constructor(options = {}) {
    this.options = options
    this.repo = new Repository(options.folder)
    if (this.repo.file) this.reports = new AnalysisService(this.repo.file)
    this.secret = options.secret || (() => null)
    this.hasSecret = options.hasSecret || this.secret
    const catalog = options.models ? { models: options.models, capabilities: {} } : localCatalog()
    this.models = catalog.models
    // PAO-70A rule 1: the last positive answer counts until the CLI denies it.
    this.capabilities = withUltracode(
      options.capabilities || catalog.capabilities,
      this.repo.get('claudeUltracode', false) || hasUltracode(options.capabilities),
    )
    // PAO-81A rule 4: the last lists count until a newer one is read.
    this.lists = new Map()
    for (const [pool, list] of Object.entries(this.repo.get('modelLists', {})))
      if (['claude', 'mistral'].includes(pool) && Array.isArray(list?.rows)) this.useList(pool, list.rows, 0)
    this.connections = options.connections || availability(this.hasSecret)
    this.snapshot = options.snapshot || normalizeSnapshot(null)
    this.ledger = this.repo.ledger
    this.book = this.ledger.loadBook(this.repo.get('book', blankBook()))
    // Books saved before PAO-65A hold no answers.
    this.book.rests ??= {}
    this.book.calls = this.book.calls.filter((x) => x.busy || x.at > Date.now() - 34 * 86400000)
    this.general = this.repo.get('general', {
      overrides: {},
      policies: {},
      ui: isLanguage(this.options.locale) ? this.options.locale : 'tr',
      language: isLanguage(this.options.locale) ? this.options.locale : 'tr',
      labels: true,
      motion: true,
      speed: 1,
      voiceAuto: true,
    })
    this.general.ui = setLanguage(this.general.ui)
    this.projects = this.repo.get('projects', [])
    if (!this.projects.length) {
      for (const row of legacyProjects(options.legacy))
        try {
          const p = checkedProject(row.path, row.name)
          if (!this.projects.some((a) => stablePath(a.dir) === stablePath(p.dir))) this.projects.push(p)
        } catch {}
      if (!this.projects.length) this.projects.push({ ...newProject(tx('Çalışma masası'), null), generated: true })
    }
    if (!this.projects.some((p) => p.kind === 'chat'))
      this.projects.push({ ...newProject('', null), id: 'chat', kind: 'chat', direct: true })
    for (const project of this.projects) {
      project.rules = normalizeRules(project.rules)
      if (!project.rosterVersion) {
        // Migrate only the exact old seed. Existing jobs retain their immutable team snapshots.
        if (
          project.members?.length === previousMembers.length &&
          previousMembers.every((id, i) => project.members[i] === id)
        )
          project.members = [...defaultMembers]
        project.rosterVersion = 2
      }
    }
    const last = this.repo.get('current', '')
    this.current = this.projects.find((p) => p.id === last)?.id || this.projects[0].id
    this.tasks = new Map()
    this.waiting = new Map()
    // Changes with every "keep using" answer; a run compares it when it falls asleep.
    this.restTurn = 0
    // Restored waits were timed by an earlier reading, maybe by an earlier rule.
    this.restored = new Set()
    this.tests = new Map()
    this.unsaved = new Map()
    this.saveSettings(false)
    this.stopping = false
    this.recoverWrites()
    for (const c of this.book.calls)
      if (c.busy) {
        c.busy = false
        c.finished = Date.now()
        c.outcome = 'interrupted'
      }
    this.repo.saveBook(this.book)
    this.ledger.observe(this.snapshot, Date.now(), this.book)
    // PAO-67A rule 5: right after the data folder was copied, nothing continues by itself.
    const copied = this.repo.get('copiedProfile', false)
    for (const j of this.repo.active()) {
      if (j.status === 'waiting' && j.wake && !copied) {
        this.waiting.set(j.id, j)
        this.restored.add(j.id)
        continue
      }
      // PAO-59A rule 2: a writer was at work, and its change record died with the app.
      for (const [key, v] of Object.entries(j.inflight || {}))
        if (v.reach === 'full') {
          j.unrecorded = true
          if (key.startsWith('steer-')) stepWrote(j)
          // PAO-73A: the note describes the delivery before this half-done step.
          if (j.final) delete j.final.projectNote
          j.halts = { ...j.halts, [key]: { names: j.halts?.[key]?.names || [], unknown: true } }
          event(j, 'warning', {
            stage: v.stage,
            actor: v.agent,
            key,
            text: tx('Uygulama kapanırken model dosya yazıyordu. Bu adımın değişiklikleri kaydedilemedi, uygulama geri alamaz.'),
          })
        }
      j.inflight = {}
      j.status = 'paused'
      j.wake = null
      j.problem = tx(
        'Önceki oturum kapandı. Tamamlanmış adımlar korundu. Devam etmeden önce bağlantılarını kontrol et.',
      )
      for (const p of j.parts) if (p.status === 'running') p.status = 'queued'
      event(j, 'note', { text: j.problem })
      this.repo.checkpoint(j, this.book)
    }
    if (copied) this.repo.set('copiedProfile', false)
    this.queue = []
    this.alarm = undefined
    this.arm()
    this.listenToTray()
  }
  recoverWrites() {
    const record = this.repo.get('pendingWrite', null)
    if (!record) return
    const j = this.repo.load(record.id),
      project = this.projects.find((p) => p.id === record.project)
    if (!j || !project?.dir || project.id !== j.projectId) fail(tx('Bekleyen dosya işlemi için proje bulunamadı.'))
    const { matched, conflicts } = reconcileChanges(project.dir, j, record)
    if (matched.length || conflicts.length) this.invalidateTests(project.id)
    if (j.test) j.test.stale = true
    if (matched.length)
      event(j, 'note', { text: tx('Önceki dosya işlemi diskle karşılaştırıldı. ') + matched.join(', ') })
    if (conflicts.length)
      event(j, 'warning', { text: tx('Dosyalar farklı. Değişikliği gözden geçir. ') + conflicts.join(', ') })
    this.repo.checkpoint(j, this.book)
    this.repo.set('pendingWrite', null)
  }
  invalidateTests(projectId) {
    const key = 'revision:' + projectId
    this.repo.set(key, this.repo.get(key, 0) + 1)
  }
  project(id = this.current) {
    return this.projects.find((p) => p.id === id) || fail(tx('Proje bulunamadı.'))
  }
  getJob(id, projectId = this.current) {
    const j =
      this.tasks.get(id)?.j ||
      this.unsaved.get(id) ||
      this.waiting.get(id) ||
      this.queue.find((j) => j.id === id) ||
      this.repo.load(id)
    if (!j || j.projectId !== projectId) fail(tx('Bu projede ilgili görev bulunamadı.'))
    // A superseded audit is already out of date through the office's own fix,
    // not through an outside change on disk.
    if (j.quality?.checkedIds?.length && !j.quality.superseded) {
      const applied = j.files.filter((f) => f.applied && j.quality.checkedIds.includes(f.id))
      j.quality.stale = applied.some((f) => !appliedMatches(this.project(projectId).dir, f))
    }
    if (j.test && !j.test.stale) {
      const root = this.project(projectId).dir
      j.test.stale =
        j.test.revision !== this.repo.get('revision:' + projectId, 0) ||
        j.test.signature !== testSpec(root)?.signature ||
        j.test.tracked !== trackedDigest(root, j)
    }
    if (j.validationNote) {
      j.validationNote.stale =
        j.validationNote.stamp !== reviewStamp(j) ||
        auditFiles(j).some((f) => f.applied && !appliedMatches(this.project(projectId).dir, f))
    }
    return j
  }
  roster(p) {
    return withRoster(this.general.overrides, this.models, this.capabilities, this.moreSeats()).map((a) => ({
      ...a,
      enabled: p.members.includes(a.id),
    }))
  }
  // PAO-81A rule 8: the lists the CLIs gave, and the seats any project already uses.
  moreSeats() {
    return listedSeats(
      Object.fromEntries([...(this.lists || [])].map(([pool, list]) => [pool, list?.models || []])),
      this.general.overrides,
      this.projects.flatMap((p) => p.members || []),
    )
  }
  seats() {
    return [...cast, ...this.moreSeats()]
  }
  notify() {
    if (!this.stopping) this.options.changed?.()
  }
  saveSettings(push = true) {
    this.repo.atomic(() => {
      this.repo.set('projects', this.projects)
      this.repo.set('general', this.general)
      this.repo.set('current', this.current)
    })
    if (push) this.notify()
  }
  profiles(projectId) {
    return this.repo.performance.get(projectId, this.book.calls, this.repo.historyRevision)
  }
  context(projectId) {
    return {
      ...(projectId ? { profiles: this.profiles(projectId) } : {}),
      snapshot: this.snapshot,
      connections: this.connections,
      policies: this.general.policies,
      book: this.book,
      // PAO-25A rule 4: the Codex levels a model accepts. Never a routing input.
      capabilities: this.capabilities,
    }
  }
  persist(j, onCommit) {
    this.repo.checkpoint(j, this.book, undefined, onCommit)
    this.unsaved.delete(j.id)
    this.notify()
  }
  saveWork(j) {
    try {
      this.persist(j)
    } catch (e) {
      this.options.log?.('checkpoint', e.code)
      throw new OfficeError('storage', writeIssue())
    }
  }
  retain(j) {
    // Keep completed answers in memory if a write fails even when saving the
    // blocked status. The persisted state may still say "running".
    j.status = 'blocked'
    j.problem = writeIssue()
    j.wake = null
    this.unsaved.set(j.id, j)
    this.notify()
  }
  retryWrites() {
    for (const j of this.unsaved.values()) this.saveWork(j)
    this.arm()
    this.pump()
  }
  summaryRow(row) {
    const j = this.unsaved.get(row.id)
    return j ? { ...row, status: j.status, steps: j.used } : row
  }
  fixedModels(pool) {
    return [
      ...new Set([...cast.filter((a) => a.pool === pool && a.model).map((a) => a.model), ...(MORE_MODELS[pool] || [])]),
    ]
  }
  // Rules 1-4 of docs/karar-PAO-81A.md.
  useList(pool, rows, checked) {
    const { models, levels } = joinModels(this.fixedModels(pool), rows, (model) => cliModel({ pool, model }))
    this.lists.set(pool, { access: 'catalogue', models, checked })
    const all = Object.fromEntries(
      Object.entries(listedLevels(this.capabilities)).filter(([key]) => !key.startsWith(pool + '|')),
    )
    for (const [id, options] of Object.entries(levels)) all[pool + '|' + id] = options
    this.capabilities = withLevels(this.capabilities, all)
    learnLevels(all)
  }
  keepList(pool, rows) {
    if (this.stopping || !rows.length) return false
    const saved = this.repo.get('modelLists', {})
    this.useList(pool, rows, Date.now())
    if (JSON.stringify(saved[pool]?.rows) !== JSON.stringify(rows))
      this.repo.set('modelLists', { ...saved, [pool]: { rows } })
    this.notify()
    return true
  }
  // `every`: how old the last answer may be. Only a picker or the owner's refresh waits.
  async readCliModels(pool, force = false, every = 15 * 60000) {
    const io = this.options.modelLists || { claude: claudeModels, mistral: vibeModels, renew: renewVibe }
    const last = this.lists.get(pool)
    const answer = () => this.lists.get(pool) || { access: 'presets', models: this.fixedModels(pool) }
    if (
      this.options.noLive ||
      this.stopping ||
      (!this.options.modelLists && (this.options.connections || this.options.models)) ||
      !this.connections[pool]?.ready ||
      this.general.policies[pool]?.off
    )
      return answer()
    this.reads ??= new Map()
    this.asked ??= new Map()
    if (this.reads.has(pool)) return this.reads.get(pool)
    if (!force && Date.now() - Math.max(last?.checked || 0, this.asked.get(pool) || 0) < every) return answer()
    this.asked.set(pool, Date.now())
    const read = (async () => {
      if (pool === 'claude') {
        if (this.keepList(pool, await io.claude(this.options.signal))) return answer()
      } else {
        // The file is there at once; a renewal starts a slow program.
        const local = io.mistral()
        const had = this.keepList(pool, local.rows)
        const old = Date.now() - local.at > 6 * 3600000
        if (force || old || !had) {
          const renewal = Promise.resolve(io.renew(this.options.signal)).then(
            (renewed) => renewed && this.keepList(pool, io.mistral().rows),
          )
          if (force || !had) await renewal
          else renewal.catch(() => {})
        }
        if (had || this.lists.has(pool)) return answer()
      }
      return { ...answer(), access: 'unknown' }
    })().finally(() => this.reads.delete(pool))
    this.reads.set(pool, read)
    return read
  }
  async readModels(pool, force = false) {
    if (!Object.hasOwn(providers, pool)) fail(tx('Bağlantı bulunamadı.'))
    if (['claude', 'mistral'].includes(pool)) return this.readCliModels(pool, force)
    const fixed = this.fixedModels(pool)
    const fallback = { access: 'presets', models: fixed }
    if (pool === 'codex') {
      if (
        !this.options.noLive &&
        !this.options.connections &&
        !this.options.models &&
        !this.general.policies.codex?.off &&
        (force || Date.now() - (this.codexAt || 0) > 15 * 60000)
      ) {
        this.codexAt = Date.now()
        this.codexRead ??= activeCodexModels(this.options.signal)
          .then((result) => {
            if (result && !this.stopping) {
              this.useCodex(result)
              this.connections.codex = { ...this.connections.codex, ready: true, kind: 'cli' }
              this.notify()
            }
          })
          .finally(() => {
            this.codexRead = null
          })
      }
      if (this.codexRead) await this.codexRead
      return this.models.length ? { access: 'local', models: this.models } : fallback
    }
    if (
      !['cursor', 'google', 'grok'].includes(pool) ||
      !this.connections[pool]?.ready ||
      this.general.policies[pool]?.off
    )
      return fallback
    this.reads ??= new Map()
    const cache = pool === 'cursor' ? this.cursor : this.lists.get(pool)
    if (!force && cache?.access === 'catalogue' && Date.now() - cache.checked < 15 * 60000) return cache
    if (this.options.noLive || this.options.connections) return fallback
    if (this.reads.has(pool)) return this.reads.get(pool)
    const read = accountModels(pool, this.options.signal)
      .then((result) => {
        if (!this.stopping) {
          if (pool === 'cursor') {
            // A failed check is no evidence of a new sign-in.
            if (result.access === 'unknown')
              result = {
                ...result,
                failed: true,
                access: this.cursor?.access === 'signed_out' ? 'signed_out' : 'unknown',
                ...(this.cursor?.models?.length && { models: this.cursor.models }),
              }
            // A new sign-in: the next refresh reads the plan's share as well.
            if (result.access === 'catalogue' && this.cursor?.access !== 'catalogue' && !this.probing)
              this.cursorChecked = 0
            this.cursor = result
            this.connections.cursor = { ...this.connections.cursor, ...result, models: result.models || [] }
            this.notify()
          } else {
            this.lists.set(pool, result)
            this.notify()
          }
        }
        return result.models ? result : { ...result, models: fixed }
      })
      .finally(() => this.reads.delete(pool))
    this.reads.set(pool, read)
    return read
  }
  // The Codex list replaces its own levels only; the other CLIs' answers stay.
  useCodex({ models, capabilities }) {
    this.models = models
    this.capabilities = withLevels(
      withUltracode(capabilities, hasUltracode(this.capabilities)),
      listedLevels(this.capabilities),
    )
  }
  // PAO-70A rule 1: asked once per program file, outside any job and without a prompt.
  async readUltracode(force = false) {
    const ask = this.options.ultracode || claudeUltracode
    if (this.claudeRead) return this.claudeRead
    if (
      this.options.noLive ||
      this.stopping ||
      (!this.options.ultracode && (this.options.connections || this.options.models)) ||
      !this.connections.claude?.ready ||
      this.general.policies.claude?.off
    )
      return
    const stamp = claudeStamp()
    if (this.claudeSeen?.stamp !== stamp) this.claudeSeen = { stamp, tries: 0, known: false }
    const seen = this.claudeSeen
    // A copy that never answers is left alone until the owner refreshes.
    if (!force && (seen.known || seen.tries >= 3)) return
    seen.tries++
    this.claudeRead = Promise.resolve(ask(this.options.signal))
      .then((answer) => {
        // Unknown says nothing about the CLI: the last clear answer stays.
        if (this.stopping || !['yes', 'no'].includes(answer)) return
        seen.known = true
        const next = withUltracode(this.capabilities, answer === 'yes')
        if (next === this.capabilities) return
        this.capabilities = next
        this.repo.set('claudeUltracode', answer === 'yes')
        this.notify()
      })
      .finally(() => {
        this.claudeRead = null
      })
    return this.claudeRead
  }
  async verifyCursor() {
    if (
      this.options.noLive ||
      this.options.connections ||
      this.probing ||
      !this.connections.cursor?.ready ||
      this.general.policies.cursor?.off
    )
      return
    this.probing = true
    try {
      this.cursorChecked = Date.now()
      const { access, failed } = await this.readModels('cursor', true)
      const share = access === 'catalogue' ? await cursorQuota(this.options.signal) : null
      if (this.stopping) return
      const gone = access === 'signed_out' || access === 'missing'
      this.cursorMisses = share || (gone && !failed) || !which('agent')?.unified ? 0 : (this.cursorMisses || 0) + 1
      if (!share && !gone) return
      this.cursorShare = share
      this.applyUsage(this.snapshot)
    } finally {
      this.probing = false
    }
  }
  listenToTray() {
    if (this.detachTray || this.stopping || this.options.noLive || !this.options.usage?.file) return
    this.detachTray = watchUsage(
      this.options.usage.file,
      (snap) => {
        try {
          this.applyUsage(snap)
        } catch (e) {
          this.options.log?.('quota-update', e.code)
        }
      },
      () => {
        this.detachTray = null
      },
    )
  }
  applyUsage(incoming) {
    if (this.stopping) return false
    const now = Date.now(),
      previous = this.snapshot
    if (incoming.at > now + 120000 || (incoming.at < previous.at && previous.at <= now + 120000)) return false
    const snap = withCursorQuota({ ...incoming, providers: { ...incoming.providers } }, this.cursorShare)
    this.ledger.observe(snap, now, this.book)
    this.snapshot = snap
    const rests = this.book.rests
    this.book.rests = tidyRests(rests, snap, now)
    const asked = this.book.asked
    this.book.asked = tidyRests(asked, snap, now)
    if (this.book.rests !== rests || (asked && this.book.asked !== asked)) this.keepRests()
    // A newer reading may confirm an early reset.
    this.reopen({ snapshot: previous, book: { ...this.book, rests } }, now, true)
    for (const id of this.restored) {
      const j = this.waiting.get(id)
      if (!j || this.recheck(j, now)) this.restored.delete(id)
    }
    this.announceRests()
    this.notify()
    return true
  }
  // Wakes tasks whose account opened since `earlier`. Never bypasses an explicit
  // cooldown and never wakes a paused or manually blocked task.
  reopen(earlier, now, measured) {
    if (!this.waiting.size || this.unsaved.size) return
    const before = withCapacity({ ...this.context(), ...earlier, mode: 'live' }, now)
    const after = withCapacity({ ...this.context(), mode: 'live' }, now)
    let sooner = false
    for (const j of this.waiting.values()) {
      if (j.mode !== 'live' || j.wake <= now + 300) continue
      for (const a of j.team) {
        const until = a.enabled && statusOf(a, { ...before, rules: j.rules }).until
        if (!until) continue
        const next = statusOf(a, { ...after, rules: j.rules })
        if (measured && !next.known) continue
        // Still blocked, but for a shorter time: a cooldown may outlive the rest.
        const wake = next.ready ? now + 200 : next.until < until ? next.until : 0
        if (wake && wake < j.wake) {
          j.wake = wake
          sooner = true
        }
      }
    }
    if (sooner) this.arm()
  }
  // Judges one sleeping task by the present state instead of by a change. Callers
  // use it once per answer or start, so a wait statusOf cannot see never loops.
  recheck(j, now) {
    if (j.mode !== 'live' || !(j.wake > now + 300) || this.unsaved.size) return false
    const ctx = withCapacity({ ...this.context(), mode: 'live' }, now)
    const wakes = j.team
      .filter((a) => a.enabled)
      .map((a) => statusOf(a, { ...ctx, rules: j.rules }))
      .filter((q) => q.known)
      .map((q) => (q.ready ? now + 200 : q.until || Infinity))
    const wake = Math.min(...wakes)
    if (!(wake < j.wake)) return false
    j.wake = wake
    this.arm()
    return true
  }
  // An answer that could not be written still holds until the office closes.
  keepRests() {
    try {
      this.repo.saveBook(this.book)
    } catch (e) {
      this.options.log?.('rest', e?.code)
    }
  }
  // PAO-65A: the open project's team and every live task that is not over yet.
  restAsks() {
    const p = this.project()
    const ctx = withCapacity({ ...this.context(), mode: 'live' })
    const rows = this.roster(p).map((a) => [a, p.rules])
    for (const j of [...[...this.tasks.values()].map((t) => t.j), ...this.waiting.values(), ...this.queue])
      if (j?.mode === 'live') for (const a of j.team) rows.push([a, j.rules])
    return restAsks(rows.filter(([a]) => a.enabled).map(([a, rules]) => [a, statusOf(a, { ...ctx, rules })]))
  }
  // One notice for each window and renewal, not one for each reading.
  announceRests() {
    if (!this.options.asked) return
    const asked = this.book.asked || {}
    const fresh = this.restAsks().filter((x) => !(asked[x.key]?.until > Date.now()))
    if (!fresh.length) return
    this.book.asked = { ...asked, ...Object.fromEntries(fresh.map((x) => [x.key, { until: x.until }])) }
    this.keepRests()
    try {
      this.options.asked(fresh)
    } catch (e) {
      this.options.log?.('notice', e?.code)
    }
  }
  rest({ key, answer }) {
    if (!['rest', 'use'].includes(answer)) fail(tx('İşlem tanınmıyor.'))
    const now = Date.now()
    const pool = String(key || '').split('/')[0]
    const list = Object.hasOwn(this.snapshot.providers, pool) ? this.snapshot.providers[pool]?.windows : null
    const w = list?.find((x) => restKey(pool, x) === key)
    if (!w || !isLow(w, now)) fail(tx('Bu kota artık %5’in altında değil.'))
    if (isSpent({ ...w, low: true })) fail(tx('Kota bitti, yenilenene kadar molada'))
    const rests = this.book.rests
    this.book.rests = { ...rests, [key]: { answer, until: restEnd(w), at: now } }
    if (answer === 'use') this.restTurn++
    this.keepRests()
    this.reopen({ book: { ...this.book, rests } }, now, false)
    this.notify()
  }
  async refresh(manual = false) {
    this.listenToTray()
    this.readModels('codex', manual).catch(() => {})
    if (!this.options.connections) probeVibe()
    this.readUltracode(manual).catch(() => {})
    for (const pool of ['claude', 'mistral']) this.readCliModels(pool, manual, 6 * 3600000).catch(() => {})
    // A CLI installed or removed while the office is open counts from this
    // refresh on, without the previous program's account state.
    if (!this.options.connections) {
      const found = availability(this.hasSecret).cursor
      if (found.ready !== !!this.connections.cursor?.ready) {
        this.connections.cursor = found
        this.cursor = this.cursorShare = null
        this.cursorChecked = this.cursorMisses = 0
      }
    }
    const reading = { checked: this.cursorChecked, share: this.cursorShare, misses: this.cursorMisses }
    if (manual || cursorReadDue(reading)) this.verifyCursor().catch(() => {})
    if (this.refreshing) return this.refreshing
    this.refreshing = (async () => {
      try {
        const snap = await (this.options.collect || collectUsage)(this.options.usage || {}, manual, this.options.signal)
        if (!this.stopping) {
          this.connections = this.options.connections || availability(this.hasSecret)
          if (this.cursor) Object.assign(this.connections.cursor, this.cursor)
          if (!this.applyUsage(snap)) this.notify()
        }
      } finally {
        this.refreshing = null
      }
    })()
    return this.refreshing
  }
  workItems() {
    // The global queue carries titles and scheduling metadata only. Downloading
    // job packets or all project histories on every call would be wasteful.
    const queued = new Map(this.queue.map((job, index) => [job.id, { job, position: index + 1 }]))
    const sections = { active: 0, queued: 1, sleep: 2, decision: 3, paused: 4 }
    return this.repo
      .workItems()
      .map((saved) => {
        const row = this.summaryRow(saved)
        const testing = this.tests.has(row.id)
        const pending = queued.get(row.id)
        const j = this.tasks.get(row.id)?.j || this.unsaved.get(row.id) || this.waiting.get(row.id) || pending?.job
        const bucket =
          testing || ['running', 'stopping'].includes(row.status)
            ? 'active'
            : row.status === 'queued'
              ? 'queued'
              : row.status === 'waiting'
                ? 'sleep'
                : row.status === 'paused'
                  ? 'paused'
                  : 'decision'
        const actors = j
          ? [...new Set(Object.values(j.inflight).map((x) => x.agent))].map((id) => {
              const { look, name } = j.team.find((a) => a.id === id) || {}
              return { id, look, name }
            })
          : []
        const { via: savedVia, from: savedFrom, ...base } = row
        const via = j?.via || savedVia || ''
        const from = j?.from || savedFrom || ''
        return {
          ...base,
          bucket,
          testing,
          position: pending?.position,
          actors,
          stage: j?.stage,
          round: j?.round,
          maxCalls: j?.rules.maxCalls,
          wake: j?.wake,
          complete: j?.discuss
            ? answered(j, j.stage === 'ballot' ? VOTE : j.discuss.round || 1).length
            : j?.parts.filter((p) => p.output).length,
          parts: j?.discuss ? j.discuss.voices.length : j?.parts.length,
          ...(via ? { via, ...(from ? { from } : {}) } : {}),
        }
      })
      .sort(
        (a, b) =>
          sections[a.bucket] - sections[b.bucket] ||
          (a.position || 0) - (b.position || 0) ||
          (a.wake || 0) - (b.wake || 0) ||
          b.created - a.created,
      )
  }
  state() {
    const p = this.project(),
      roster = this.roster(p),
      job = p.selected ? this.getJob(p.selected) : null
    const ctx = withCapacity(this.context())
    const profiles = this.profiles(p.id)
    const limits = Object.fromEntries(roster.map((a) => [a.id, statusOf(a, { ...ctx, rules: p.rules, mode: 'live' })]))
    const simulated = Object.fromEntries(
      roster.map((a) => [a.id, statusOf(a, { ...ctx, rules: p.rules, mode: 'demo' })]),
    )
    const busy = [...this.tasks.values()].map(({ j }) => ({
      projectId: j.projectId,
      job: j.id,
      title: j.title,
      mode: j.mode,
    }))
    const history = job?.direct ? this.chatHistory(job, 21) : []
    // The floor follows the local terminal without replacing the open conversation.
    const activeCLI = [...this.tasks.values()].find(({ j }) => j.projectId === p.id && j.consoleSeat)?.j
    const cliWork =
      activeCLI && Object.keys(activeCLI.inflight).length
        ? {
            id: activeCLI.id,
            agent: activeCLI.consoleSeat,
            mode: activeCLI.mode,
          }
        : null
    const moreHistory = history.length > 20
    if (moreHistory) history.shift()
    return {
      projects: this.projects.map((x) => ({ ...x, name: projectLabel(x) })),
      history,
      current: p.id,
      roster,
      profiles: Object.fromEntries(roster.map((a) => [a.id, routeProfile(profiles, a)])),
      memory: loadMemory(this.repo, p.id),
      general: this.general,
      connections: this.connections,
      snapshot: this.snapshot,
      limits,
      simulated,
      meterRevision: this.ledger.revision,
      models: this.models,
      capabilities: this.capabilities,
      modelLists: Object.fromEntries(
        [...(this.lists || [])].filter(([, v]) => v?.models?.length).map(([k, v]) => [k, v.models]),
      ),
      busy,
      cliWork,
      book: this.book.calls.slice(-150).reverse(),
      // PAO-45A rule 13: counted over the whole ledger, not these 150 rows.
      unusual: Object.fromEntries(roster.map((a) => [a.id, this.ledger.unusual(a)])),
      sleeps: this.book.sleeps,
      asks: this.restAsks(),
      moreHistory,
      runCount: this.repo.count(p.id),
      historyRevision: this.repo.historyRevision,
      unsaved: this.unsaved.size,
      runs: this.repo.list(p.id, 30).map((row) => this.summaryRow(row)),
      work: this.workItems().map((row) => sameHeld(row, job)),
      cliReplacement: exhaustedCLI(job) ? this.repo.replacement(job.id) : undefined,
      job: publicJob(job),
      planGone: !!job?.basePlan && !this.repo.has(job.basePlan.id),
      usage: runUsage(this.ledger, job),
      // docs/karar-PAO-27A.md rule 11: computed per state, never saved. PAO-27B 9:
      // the ledger is read only for a finished live team task.
      retro:
        job?.status === 'done' && job.mode === 'live' && !job.direct
          ? jobRetro(job, [...this.ledger.rows(job.mode, 0, Number.MAX_SAFE_INTEGER, job.id)], {
              revised: this.revisedLater(job),
            })
          : null,
      attempts: job ? this.ledger.attempts(job.id) : [],
      testing: !!job && this.tests.has(job.id),
      testSpec: testSpec(p.dir),
      engine: this.options.engine || {},
      voice: this.options.voice || '',
      secure: this.options.secure?.() || false,
      version: pkg.version,
      inbox: this.inboxWatch || 'off',
      inboxFolder: this.inboxFolder || '',
    }
  }
  // PAO-27C 2: has another task been opened as a revision of this one? Reads the
  // small workSignals row (signals() keeps `revisionOf`) through its project
  // index, only for tasks saved since this one; a revision still in memory and
  // not yet saved is checked too. Job text is never read here.
  revisedLater(job) {
    const pending = [
      ...[...this.tasks.values()].map((t) => t.j),
      ...this.unsaved.values(),
      ...this.waiting.values(),
      ...this.queue,
    ]
    if (pending.some((j) => j?.id !== job.id && j?.revisionOf?.id === job.id)) return true
    this.revisedQuery ??= this.repo.db.prepare(
      "SELECT 1 FROM workSignals WHERE project=? AND created>=? AND job<>? AND instr(data,?)>0 AND json_valid(data) AND json_extract(data,'$.revisionOf')=? LIMIT 1",
    )
    return !!this.revisedQuery.get(
      job.projectId,
      Number.isFinite(job.created) ? job.created : 0,
      job.id,
      '"revisionOf":' + JSON.stringify(job.id),
      job.id,
    )
  }
  report(job) {
    return renderReport(job, runUsage(this.ledger, job))
  }
  chatHistory(job, limit = 20) {
    const history = []
    let cursor = job.parent
    while (cursor && history.length < limit) {
      const parent = this.repo.load(cursor)
      if (
        !parent ||
        parent.projectId !== job.projectId ||
        parent.mode !== job.mode ||
        parent.consoleSeat !== job.consoleSeat ||
        (job.consoleSeat && !sameEndpoint(parent.team[0], job.team[0])) ||
        !parent.direct ||
        !parent.final
      )
        break
      history.unshift({
        id: parent.id,
        request: parent.request,
        created: parent.created,
        at: parent.final.at,
        agent: parent.final.agent,
        answer: parent.final.answer,
        attachments: parent.attachments,
        context: [],
        files: parent.files
          .filter((f) => f.downloadOnly)
          .map((f) => ({
            id: f.id,
            name: f.name,
            downloadOnly: true,
            restricted: true,
            size: Buffer.byteLength(f.content),
          })),
      })
      cursor = parent.parent
    }
    return history
  }
  add(dir, name, smart = false) {
    const p = dir ? checkedProject(dir, name) : newProject(appLabel(name, 70) || tx('Yeni proje'), null)
    const exists = p.dir && this.projects.find((x) => x.dir && stablePath(x.dir) === stablePath(p.dir))
    if (exists) this.current = exists.id
    else {
      if (smart && !p.kind) p.smart = true
      this.projects.unshift(p)
      this.current = p.id
    }
    this.saveSettings()
    return this.current
  }
  updateProject(o) {
    const p = this.project()
    const members = Array.isArray(o.members) ? this.seats().map((a) => a.id).filter((id) => o.members.includes(id)) : p.members
    const boss = o.boss || p.boss
    // PAO-69A: single chat, smart, pair and discussion exclude each other; the last choice wins.
    const talk = o.rules?.discuss === true
    const direct = talk ? false : typeof o.direct === 'boolean' ? o.direct : !!p.direct
    if (!members.includes(boss) || (!direct && members.length < 2))
      fail(direct ? tx('Sohbet modelini ekibe ekle.') : tx('Bir yönetici ve en az bir ekip arkadaşı seç.'))
    if (p.kind !== 'chat' && o.name && appLabel(o.name, 70) && o.name !== projectLabel(p)) {
      p.name = appLabel(o.name, 70)
      p.generated = false
    }
    if (['demo', 'live'].includes(o.mode)) p.mode = o.mode
    if (typeof o.direct === 'boolean') p.direct = o.direct
    if (typeof o.smart === 'boolean') p.smart = o.smart
    if (talk) {
      p.direct = false
      p.smart = false
    }
    if (p.direct || o.rules?.pair === true) p.smart = false
    p.members = members
    p.boss = boss
    const other = p.smart ? { pair: false, discuss: false } : talk ? { pair: false } : {}
    if (o.rules || p.smart) p.rules = normalizeRules({ ...p.rules, ...o.rules, ...other })
    this.saveSettings()
  }
  settings(o) {
    const g = structuredClone(this.general)
    if (o.policies)
      for (const key of Object.keys(providers))
        if (Object.hasOwn(o.policies, key)) {
          g.policies[key] = policyFor(o.policies[key])
        }
    if (o.reachAll !== undefined && !REACHES.includes(o.reachAll)) fail(tx('Erişim düzeyi geçersiz.'))
    if (o.overrides)
      for (const a of this.seats())
        if (Object.hasOwn(o.overrides, a.id) && o.overrides[a.id]?.reach !== undefined)
          if (!REACHES.includes(o.overrides[a.id].reach)) fail(tx('Erişim düzeyi geçersiz.'))
    if (o.overrides)
      for (const a of this.seats())
        if (Object.hasOwn(o.overrides, a.id)) {
          const item = o.overrides[a.id] || {}
          const model = a.listed ? a.model : clip(item.model ?? g.overrides[a.id]?.model ?? a.model, 88)
          const previous = g.overrides[a.id]
          const effort = item.effort ?? (model === previous?.model ? previous.effort : '')
          const levels = levelsFor(a.pool, model, this.capabilities)
          // PAO-70A: a level the CLI lost for now is kept, but cannot be chosen anew.
          const kept =
            model === (previous?.model ?? a.model) &&
            previous?.effort === effort &&
            keepsUltracode(a.pool, model, effort, this.capabilities)
          if (item.effort && !kept && !levels.options.includes(item.effort))
            fail(tx('Bu model bu düşünme düzeyini desteklemiyor.'))
          if (model && !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,87}$/.test(model))
            fail(tx('Model kimliğinde beklenmeyen karakter var.'))
          g.overrides[a.id] = {
            model,
            effort: kept || levels.options.includes(effort) ? effort : '',
            name: appLabel(item.name ?? g.overrides[a.id]?.name, 24).replace(/[\u202a-\u202e\u2066-\u2069]/g, ''),
            look:
              Number.isInteger(item.look) && item.look >= 0 && item.look < 12
                ? item.look
                : (g.overrides[a.id]?.look ?? a.look),
          }
          const reach = item.reach ?? previous?.reach
          if (reach && reach !== 'answer') g.overrides[a.id].reach = reach
        }
    // One control sets every worker. 'answer' removes the key, so the stored
    // settings stay exactly as they were before access levels existed.
    if (o.reachAll !== undefined)
      for (const a of this.seats()) {
        const item = { ...g.overrides[a.id] }
        delete item.reach
        if (o.reachAll !== 'answer') item.reach = o.reachAll
        if (Object.keys(item).length) g.overrides[a.id] = item
        else delete g.overrides[a.id]
      }
    if (isLanguage(o.ui)) g.ui = setLanguage(o.ui)
    if (o.language === 'auto' || isLanguage(o.language)) g.language = o.language
    for (const k of ['labels', 'motion', 'voiceAuto', 'separateAccounts', 'inbox', 'notifications'])
      if (typeof o[k] === 'boolean') g[k] = o[k]
    if ([0.5, 1, 1.5, 2, 3].includes(o.speed)) g.speed = o.speed
    this.general = g
    this.saveSettings()
  }
  requestRevision(o) {
    const p = this.project(),
      prior = this.getJob(o.id)
    if (prior.discuss) fail(tx('Tartışma için bu işlem yok. Yeni bir mesajla sürdür.'))
    if (!['review', 'done'].includes(prior.status) || prior.direct || !prior.final || this.tests.has(o.id))
      fail(tx('İncelemeye hazır bir ekip teslimi seç.'))
    // PAO-74A: a single-model project has no team of its own, so a correction names its two models.
    if (p.mode !== prior.mode || (p.direct && !o.pair))
      fail(tx('Düzeltme için teslimle aynı çalışma modunu ve ekip çalışmasını seç.'))
    const ids = o.ids || [],
      names = o.names || []
    if (
      !Array.isArray(ids) ||
      ids.length > 8 ||
      !Array.isArray(names) ||
      names.some((n) => !prior.context.some((f) => f.name === n) && !prior.files.some((f) => f.applied && f.name === n))
    )
      fail(tx('Önceki teslimden geçerli dosyalar seç.'))
    const files = prior.files.filter((f) => ids.includes(f.id))
    const paths = new Set(files.map((f) => f.name.toLowerCase()))
    if (
      paths.size !== ids.length ||
      names.some((n) => paths.has(n.toLowerCase())) ||
      new Set(names.map((n) => n.toLowerCase())).size !== names.length ||
      files.some((f) => f.incomplete || redact(f.content) !== f.content)
    )
      fail(tx('Her dosya için tek ve tam bir sürüm seç.'))
    if (files.reduce((sum, f) => sum + Buffer.byteLength(f.content), 0) > 24000)
      fail(tx('En fazla 24 KB öneri paylaşabilirsin.'))
    let pair
    if (o.pair) {
      const { author, checker } = o.pair
      const members = this.roster(p).filter(
        (a) => a.enabled && providers[a.pool]?.cli && [author, checker].includes(a.id),
      )
      const audit = members.find((a) => a.id === checker)
      if (members.length !== 2 || !audit || !independentOfFinal({ team: members, final: { agent: author } }, audit))
        fail(tx('Üretim ve denetim için iki farklı CLI modeli seç.'))
      if (p.mode === 'live') {
        const ctx = withCapacity({ ...this.context(), mode: p.mode, rules: p.rules })
        for (const a of members) {
          const q = statusOf(a, { ...ctx, stage: a.id === author ? 'final' : 'quality' })
          if (!q.ready) fail(a.name + ' · ' + q.reason)
        }
      }
      pair = { author, checker }
    }
    return this.newRun(
      {
        request: o.request,
        names,
        parent: prior.id,
        answerOnly: prior.answerDelivery === true,
        rehearseLimit: false,
        projectId: o.projectId,
        memoryVersion: o.memoryVersion,
        previewNotes: o.previewNotes,
        useNotes: o.useNotes === true && Array.isArray(o.previewNotes),
      },
      {
        id: prior.id,
        title: prior.title,
        basePlan: prior.basePlan,
        // Correcting risky work stays risky, whatever the correction says.
        risk: prior.smart?.risk === true ? prior.smart.reasons.filter((x) => x.startsWith('risk_')) : undefined,
        pair,
        files: files.map(({ name, content }) => ({ name, content })),
      },
    )
  }
  // origin is internal only (dispatch never passes it): the inbox names the
  // registered project and marks the job. Every check below runs unchanged.
  // docs/karar-PAO-69A.md rule 10: the owner starts exactly the plan that was shown.
  // The way of working is chosen for this one job; the project keeps its own.
  startPlan(o) {
    const j = this.getJob(o.id)
    if (!j.discuss || !j.final || !['review', 'done'].includes(j.status) || this.tasks.has(j.id))
      fail(tx('Bu aşamada seçilen işlem kullanılamıyor.'))
    if (j.startedJob || this.repo.startedFrom(j.projectId, j.id)) fail(tx('Bu planla iş zaten başlatıldı.'))
    if (planStamp(j) !== o.stamp) fail(tx('İnceleme değişti. Güncel sürümü kontrol et.'))
    if (!['smart', 'solo', 'pair', 'crew'].includes(o.mode)) fail(tx('Çalışma biçimi seç.'))
    if (this.project().mode !== j.mode)
      fail(tx('Proje, model veya çalışma modu değişti. Bağlantıyı yeniden seç.'))
    // PAO-75A rule 7: after a vote the owner names the option, also when one has won.
    const option = j.final.vote ? j.final.vote.options.find((x) => x.id === o.option)?.id : ''
    if (option === undefined) fail(tx('Başlatılacak seçeneği seç.'))
    const said = typeof o.answers === 'string' ? o.answers.trim() : ''
    if (said.length > 2000 || redact(said) !== said) fail(tx('Yanıtın çok uzun ya da gizli bilgi içeriyor.'))
    // PAO-79A rule 2: a start never drops part of a step in silence.
    const carried = carryPlan(j, said, option)
    if (carried.tooLong) fail(tx('Plan tek işe sığmıyor. Yanıtını kısalt ya da ekipten planı ikiye bölmesini iste.'))
    const photos = this.repo.photos(j.id).map((p, i) => ({
      name: j.attachments[i]?.name,
      data: 'data:' + p.mime + ';base64,' + p.bytes.toString('base64'),
    }))
    // The project notes the owner approved for the discussion go on with its plan, in
    // exactly the versions that were shown. Anything newer stays out.
    const memory = j.noteRefs?.length ? loadMemory(this.repo, j.projectId) : null
    const held =
      memory?.enabled && memory.epoch === j.memoryEpoch
        ? j.noteRefs.filter((ref) => memory.notes.some((n) => n.id === ref.id && n.updated === ref.updated))
        : []
    // Nothing of the discussion changes before the new job is saved.
    const id = this.newRun(
      {
        request: j.request,
        suggestNote: true,
        names: j.context.map((f) => f.name),
        photos,
        rehearseLimit: false,
        projectId: j.projectId,
        answerOnly: j.answerDelivery === true,
        ...(held.length
          ? { useNotes: true, memoryVersion: memory.version, previewNotes: held.map((ref) => ref.id) }
          : {}),
      },
      null,
      null,
      null,
      { id: j.id, mode: o.mode, thread: j.thread || j.id, previous: j.previous || null, base: carried.base },
    )
    j.startedJob = id
    if (j.status === 'review') this.approve(j)
    this.persist(j)
    return id
  }
  newRun(o, revision = null, consoleSeat = null, origin = null, plan = null) {
    if (this.unsaved.size) fail(writeIssue())
    const home = origin ? this.project(origin.projectId) : this.project()
    const p = revision?.pair
      ? {
          ...home,
          direct: false,
          boss: revision.pair.author,
          smart: false,
          members: [revision.pair.author, revision.pair.checker],
          rules: { ...home.rules, pair: true, autoHandoff: false, apiRouting: 'off', apiLimit: 0 },
        }
      : consoleSeat
        ? {
            ...home,
            direct: true,
            boss: consoleSeat,
            smart: false,
            rules: { ...home.rules, autoHandoff: false, apiRouting: 'off', apiLimit: 0 },
          }
        : plan
          ? {
              ...home,
              direct: plan.mode === 'solo',
              smart: plan.mode === 'smart',
              rules: { ...home.rules, discuss: false, pair: plan.mode === 'pair' },
            }
          : origin || revision
            ? home
            : secondCheck(home, o.secondCheck)
    if (this.queue.length > 60) fail(tx('Çok sayıda bekleyen görev var.'))
    if (!Array.isArray(o.photos || []) || (o.photos?.length || 0) > caps.photos)
      fail(tx('En fazla dört görsel seçebilirsin.'))
    if (!Array.isArray(o.names || []) || (o.names?.length || 0) > 12) fail(tx('En fazla on iki kaynak seçebilirsin.'))
    const photos = (o.photos || []).map(decodePhoto)
    const attachments = photos.map(({ mime, bytes }, i) => ({
      name: appLabel(o.photos[i].name || tx('Görsel ') + (i + 1), 90),
      size: bytes.length,
      mime,
      index: i,
    }))
    const context = capture(p.dir, o.names || [])
    const team = this.roster(p).filter(
      (a) => a.enabled && (!consoleSeat || (a.id === consoleSeat && providers[a.pool]?.cli)),
    )
    const last = o.parent ? this.getJob(o.parent) : null
    let retry
    if (consoleSeat) {
      if (
        o.projectId !== home.id ||
        o.mode !== p.mode ||
        team.length !== 1 ||
        (o.pool !== undefined && o.pool !== team[0].pool) ||
        o.model !== team[0].model ||
        (o.effort || '') !== (team[0].effort || '')
      )
        fail(tx('Proje, model veya çalışma modu değişti. Bağlantıyı yeniden seç.'))
      if (o.retryOf !== undefined) {
        if (typeof o.retryOf !== 'string' || !o.retryOf || o.retryOf !== home.selected || last)
          fail(tx('Yeniden denenecek çağrı değişti. Geçmişi kontrol et.'))
        const source = this.getJob(o.retryOf, home.id)
        if (
          !exhaustedCLI(source) ||
          source.mode !== p.mode ||
          source.consoleSeat !== consoleSeat ||
          !['blocked', 'paused', 'limit'].includes(source.status) ||
          !sameEndpoint(source.team[0], team[0]) ||
          this.repo.replacement(source.id) ||
          this.tasks.has(source.id) ||
          this.waiting.has(source.id)
        )
          fail(tx('Yeniden denenecek çağrı değişti. Geçmişi kontrol et.'))
        retry = source.id
      }
      if (
        last &&
        (last.consoleSeat !== consoleSeat ||
          !last.direct ||
          last.status !== 'done' ||
          last.mode !== p.mode ||
          last.final?.agent !== consoleSeat ||
          !sameEndpoint(
            last.team.find((a) => a.id === consoleSeat),
            team[0],
          ))
      )
        fail(tx('Bu CLI konuşması seçili modele ait değil. Yeni bir konuşma başlat.'))
      if (p.mode === 'live') {
        const q = statusOf(team[0], withCapacity({ ...this.context(), mode: p.mode, rules: p.rules, stage: 'chat' }))
        if (!q.ready) fail(q.reason || tx('Seçilen bağlantı şu anda kullanılamıyor.'))
      }
    } else if (last?.consoleSeat) fail(tx('CLI konuşmasını CLI sekmesinden sürdür.'))
    const previous = plan
      ? plan.previous
      : last && last.final && last.mode === p.mode && (p.rules.includeContext || revision)
        ? {
            request: last.request.slice(0, 1400),
            ...(last.steers?.length ? { instructions: steerTexts(last).join('\n').slice(0, 1400) } : {}),
            // A plan is the whole result of a discussion and longer than a delivery note.
            result: last.final.answer.slice(0, last.discuss ? 9000 : 3400),
            changed: last.files.filter((f) => f.applied).map((f) => f.name),
          }
        : null
    const scan = p.smart && p.mode === 'live' ? withCapacity({ ...this.context(), mode: p.mode, rules: p.rules }) : null
    const j = createJob({
      project: { ...p, name: projectLabel(p) },
      available: scan ? distinctModels(team.filter((a) => statusOf(a, scan).ready)) : undefined,
      revision: !!revision,
      priorRisk: revision?.risk,
      mode: p.mode,
      team,
      boss: p.boss,
      rules: p.rules,
      request: o.request,
      context,
      attachments,
      previous,
      parent: previous && last ? last.id : '',
      rehearseLimit: o.rehearseLimit !== false,
      callsOK: o.callsOK,
      planned: !!plan,
    })
    j.thread = previous && last ? last.thread || last.id : j.id
    if (plan) {
      j.basePlan = plan.base
      j.parent = plan.id
      j.thread = plan.thread
    }
    // PAO-43A: chosen by the owner for this job, never guessed from the text.
    if (j.mode === 'live' && (o.answerOnly === true || (retry && this.getJob(retry).answerDelivery === true)))
      j.answerDelivery = true
    // Nothing is sent without a live, project-bound draft preview. A CLI
    // message has its own preview independent of the regular chat composer.
    if (j.mode === 'live' && o.useNotes === true) {
      const current = loadMemory(this.repo, p.id)
      if (o.projectId !== p.id || o.memoryVersion !== current.version)
        fail(tx('Proje notları değişti. Güncel listeyi aç.'))
      const candidates = memoryRefs(
        current,
        p.id,
        j.request,
        [...j.context, ...(revision?.files || [])].map((f) => f.name),
      )
      // The main process may redact or normalise the request before matching.
      // Do not admit a match the sender never saw in the draft preview.
      j.noteRefs = Array.isArray(o.previewNotes) ? candidates.filter((n) => o.previewNotes.includes(n.id)) : candidates
      j.memoryEpoch = current.epoch
      j.memoryStats = { chosen: j.noteRefs.length, uses: 0, calls: 0, characters: 0 }
    }
    if (
      !consoleSeat &&
      !j.direct &&
      j.mode === 'live' &&
      j.rules.quality &&
      p.id !== 'chat' &&
      o.suggestNote === true &&
      loadMemory(this.repo, p.id).enabled
    )
      j.suggestNote = true
    if (consoleSeat) {
      j.consoleSeat = consoleSeat
      j.rules.maxCalls = 1
      j.rehearseLimit = false
    }
    if (revision) {
      if (revision.pair) j.revisionPair = revision.pair
      // The plan the owner approved still holds for a correction of that work.
      if (revision.basePlan) j.basePlan = { ...revision.basePlan, inherited: true }
      j.revisionOf = { id: revision.id, title: revision.title, proposals: revision.files.map((f) => f.name) }
      j.revisionFiles = revision.files
      if (
        context.reduce((sum, f) => sum + Buffer.byteLength(f.text), 0) +
          revision.files.reduce((sum, f) => sum + Buffer.byteLength(f.content), 0) >
        30000
      )
        fail(tx('Kaynak ve öneri toplamı en fazla 30 KB olabilir.'))
      event(j, 'revision', { text: tx('Düzeltme · ') + revision.title })
    }
    if (j.direct && previous && last?.direct) {
      j.previous = this.chatHistory(j, 8).map((row) => ({
        request: row.request.slice(0, 1200),
        result: row.answer.slice(0, 2800),
      }))
    }
    if (p.mode === 'live' && this.options.noLive) fail(tx('Bu önizlemede canlı çağrı kapalı.'))
    if (p.mode === 'live') {
      const context = withCapacity({ ...this.context(), mode: p.mode, rules: p.rules })
      if (
        !team.some((a) => {
          const state = statusOf(a, context)
          return state.ready || state.until
        })
      )
        fail(tx('Ekipte kullanılabilen bir bağlantı yok. Limitler bölümünü kontrol et.'))
    }
    if (origin?.via === 'inbox') {
      j.via = 'inbox'
      if (origin.from) j.from = origin.from
      event(j, 'note', { text: tx('Gelen kutusundan geldi') + (origin.from ? ' · ' + origin.from : '') })
    }
    j.language = this.general.ui
    this.repo.checkpoint(j, this.book, photos, retry ? () => this.repo.linkRetry(retry, j.id) : undefined)
    if (!consoleSeat || retry || origin?.via === 'inbox') {
      home.selected = j.id
      this.saveSettings()
    }
    this.enqueue(j)
    return j.id
  }
  // PAO-21D: a task file from the inbox. Only a registered project, never a new
  // one; the project's own mode, roster, model and effort; then plain newRun.
  inboxRun(task) {
    if (this.stopping) fail(tx('Ofis kapatılıyor.'))
    const key = String(task?.project || '')
    let real = ''
    if (path.isAbsolute(key))
      try {
        real = fs.realpathSync.native(key)
      } catch {}
    const p = this.projects.find((x) => x.id === key || (real && x.dir && stablePath(x.dir) === stablePath(real)))
    if (!p) fail(tx('Gelen kutusu: proje bulunamadı. Yalnız eklenmiş projeler kabul edilir.'))
    const origin = { projectId: p.id, via: 'inbox', from: task.from || '' }
    let id
    if (task.seat !== undefined) {
      const a = this.roster(p).find((x) => x.id === task.seat && x.enabled && providers[x.pool]?.cli)
      if (!a) fail(tx('Gelen kutusu: çalışan bu projenin ekibinde bir CLI modeli değil.'))
      id = this.newRun(
        {
          projectId: p.id,
          mode: p.mode,
          request: task.request,
          model: a.model,
          effort: a.effort,
          pool: a.pool,
          answerOnly: task.answerOnly,
        },
        null,
        a.id,
        origin,
      )
    } else
      id = this.newRun(
        { request: task.request, answerOnly: task.answerOnly, suggestNote: true },
        null,
        null,
        origin,
      )
    return { job: id, stage: this.inboxJob(id)?.status || 'queued' }
  }
  inboxJob(id) {
    const j =
      this.tasks.get(id)?.j ||
      this.unsaved.get(id) ||
      this.waiting.get(id) ||
      this.queue.find((q) => q.id === id) ||
      this.repo.load(id)
    if (!j) return null
    return {
      status: j.status,
      answer: j.final?.answer || '',
      unfinished: j.final ? '' : j.unfinished?.text || '',
      problem: j.status === 'blocked' ? j.problem || '' : '',
      held: testHeld(j),
    }
  }
  enqueue(j) {
    if (this.tasks.has(j.id) || this.queue.some((q) => q.id === j.id)) return
    this.waiting.delete(j.id)
    j.status = 'queued'
    j.cancelRequested = false
    j.wake = null
    try {
      this.saveWork(j)
    } catch {
      this.retain(j)
      return
    }
    this.queue.push(j)
    this.pump()
  }
  pump() {
    if (this.stopping || this.unsaved.size) return
    for (const j of [...this.queue]) {
      if (this.tasks.size >= 3) break
      if (
        [...this.tasks.values()].some((t) => t.j.projectId === j.projectId) ||
        [...this.tests.values()].some((t) => t.project === j.projectId)
      )
        continue
      this.queue.splice(this.queue.indexOf(j), 1)
      const task = { j, c: new AbortController(), readers: new Map(), restTurn: this.restTurn }
      this.tasks.set(j.id, task)
      // The routing cache covers the last 34 days, but an interrupted project
      // may be resumed months later. Count any older holds exactly once.
      let pastMicros = 0
      if (j.mode === 'live' && j.rules.apiLimit > 0 && j.used && j.created <= Date.now() - 33 * 86400000) {
        const present = new Set(this.book.calls.filter((t) => t.run === j.id).map((t) => t.id))
        for (const t of this.ledger.attempts(j.id))
          if (!present.has(t.id)) pastMicros += Math.round((t.cost || 0) * 1e6)
      }
      const wf = new Workflow({
        readers: task.readers,
        progress: (
          job,
          ticket,
          { phase, at, pid, bytes, packets, code, inputBytes, firstOutput, lastOutput, timeout },
        ) => {
          if (!['spawned', 'reading', 'closed'].includes(phase) || !Number.isSafeInteger(at)) return
          const safeInt = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0)
          const map = (job.processes ??= {})
          map[ticket.id] = {
            phase,
            at,
            pid: safeInt(pid),
            bytes: safeInt(bytes),
            packets: safeInt(packets),
            inputBytes: safeInt(inputBytes),
            firstOutput: safeInt(firstOutput),
            lastOutput: safeInt(lastOutput),
            timeout: safeInt(timeout),
            started: map[ticket.id]?.started || at,
            code: phase === 'closed' && Number.isSafeInteger(code) ? code : null,
          }
        },
        context: () => ({
          ...this.context(j.projectId),
          pastMicros,
          // PAO-45A rule 3e: a cached answer only, never a probe inside a job.
          flags: this.options.vibeFlags || (this.options.connections ? null : vibeFlags()),
        }),
        notes: (job) => resolveNotes(loadMemory(this.repo, job.projectId), job),
        save: (j) => this.saveWork(j),
        turn: this.options.turn,
        secret: this.secret,
        root: this.project(j.projectId).dir,
        fast: this.options.fast,
        photos: (j) => this.repo.photos(j.id),
        attempts: (job) => this.ledger.attempts(job.id),
        localTest: {
          allowed: (job) => this.autoTestAllowed(job),
          run: (job, signal) => this.autoTest(job, signal),
          base: (job) => this.testBase(job),
          fresh: (job) => this.testFresh(job),
          probe: (job) => this.probeAllowed(job),
        },
      })
      task.done = locales
        .run(j.language || this.general.ui, () => wf.run(j, task.c.signal))
        .catch((e) => {
          this.options.log?.('workflow', e.code)
          this.retain(j)
        })
        .finally(() => {
          this.tasks.delete(j.id)
          if (j.status === 'waiting' && j.wake) {
            this.waiting.set(j.id, j)
            // The owner answered while another branch was still running.
            if (task.restTurn !== this.restTurn) this.recheck(j, Date.now())
          }
          this.arm()
          this.notify()
          // PAO-61A: the run is over and its status is final. A notice never affects the job.
          if (!this.stopping)
            try {
              const p = this.projects.find((x) => x.id === j.projectId)
              this.options.settled?.(j, p ? projectLabel(p) : '')
            } catch (e) {
              this.options.log?.('notice', e?.code)
            }
          this.pump()
        })
    }
  }
  arm() {
    clearTimeout(this.alarm)
    if (!this.waiting.size || this.stopping || this.unsaved.size) return
    const due = Math.min(...[...this.waiting.values()].map((j) => j.wake))
    this.alarm = setTimeout(
      async () => {
        if (this.stopping || this.unsaved.size) return
        try {
          await this.refresh(false)
        } catch {}
        if (this.stopping || this.unsaved.size) return
        for (const j of [...this.waiting.values()]) {
          if (j.wake && j.wake <= Date.now()) {
            event(j, 'wake', {
              text: tx('Bekleme bitti. Ölçümler ve çağrı hakları yeniden değerlendiriliyor.'),
            })
            this.enqueue(j)
          }
        }
        this.arm()
      },
      Math.min(2140000000, Math.max(300, due - Date.now())),
    )
    this.alarm.unref?.()
  }
  // docs/karar-PAO-63A.md: never touches the call that is running.
  steer(j, task, raw) {
    if (!task || task.c.signal.aborted || !canTake(j))
      fail(tx('Bu iş artık talimat almıyor. Bitince Düzeltme iste ile gönder.'))
    const text = typeof raw === 'string' ? raw.trim() : ''
    if (!text) fail(tx('Talimatı yaz.'))
    if (text.length > STEER_CHARS) fail(tx('Talimat en çok 2.000 karakter olabilir.'))
    const sent = steerTexts(j)
    if (sent.length >= STEER_MAX) fail(tx('Bir işe en çok 5 talimat eklenir. Kalanını Düzeltme iste ile gönder.'))
    if (uncovered(j).some((s) => s.text === text)) fail(tx('Bu talimat zaten sırada.'))
    if (redact(text) !== text) fail(tx('Talimatta gizli bilgiye benzeyen bir metin var. Çıkarıp yeniden gönder.'))
    if (steerBytes([...sent, text]) > STEER_BYTES) fail(tx('Bu işin talimatları toplam sınırı aşıyor. Kısalt.'))
    const before = { steers: j.steers, smart: j.smart, rules: j.rules, steerAudit: j.steerAudit },
      events = j.events.length
    j.steers = [...(j.steers || []), { id: randomUUID(), at: Date.now(), text }]
    // Rule 11: the wording can only tighten the job, never raise a limit.
    const found = j.smart ? assessTask(text) : null
    if (found?.risk && !j.smart.risk) {
      const codes = found.reasons.filter((code) => code.startsWith('risk_'))
      j.smart = { ...j.smart, risk: true, reasons: [...new Set([...(j.smart.reasons || []), ...codes])] }
      if (j.smart.kind === 'solo' && !j.rules.quality && !j.smart.reasons.includes('one_model')) {
        j.rules = { ...j.rules, quality: true }
        j.steerAudit = true
      }
    }
    event(j, 'steer', { text, steer: j.steers.length })
    try {
      this.persist(j)
    } catch (e) {
      Object.assign(j, before)
      for (const key of ['steers', 'steerAudit']) if (before[key] === undefined) delete j[key]
      j.events.length = events
      this.options.log?.('checkpoint', e.code)
      throw new OfficeError('storage', writeIssue())
    }
  }
  command(o) {
    const j = this.getJob(o.id),
      p = this.project(),
      op = o.op
    if (!this.tasks.has(j.id) && this.unsaved.size) this.retryWrites()
    const task = this.tasks.get(j.id)
    if (op === 'steer') return this.steer(j, task, o.text)
    if (task) {
      if (!['pause', 'cancel'].includes(op)) fail(tx('Önce işi durdur.'))
      j.cancelRequested = op === 'cancel'
      j.status = 'stopping'
      task.c.abort()
    } else if (op === 'cancel' && !sealed.includes(j.status)) {
      this.waiting.delete(j.id)
      this.queue = this.queue.filter((q) => q.id !== j.id)
      j.status = 'cancelled'
      j.wake = null
      event(j, 'note', { text: tx('Görev iptal edildi.') })
      this.arm()
    } else if (op === 'pause' && ['waiting', 'queued'].includes(j.status)) {
      this.queue = this.queue.filter((q) => q.id !== j.id)
      this.waiting.delete(j.id)
      j.status = 'paused'
      j.wake = null
      this.arm()
    } else if (op === 'resume' && controls.includes(j.status)) {
      if (j.mode === 'live' && this.options.noLive) fail(tx('Önizlemede canlı çalışma kapalı.'))
      if (j.status === 'planReview') {
        if (o.parts?.length === j.parts.length) {
          const updates = j.parts.map((a, i) => {
            const b = o.parts[i]
            const title = appLabel(b.title, 110),
              brief = redact(clip(b.brief, 2100))
            if (!title || !brief) fail(tx('Her iş kolu için başlık ve açıklama gerekli.'))
            return { ...a, title, brief, prefer: j.team.some((t) => t.id === b.prefer) ? b.prefer : '' }
          })
          j.parts = updates
        }
        j.approvedPlan = true
      }
      if (exhaustedCLI(j)) fail(tx('CLI sekmesinden yeni bir mesaj gönder.'))
      // PAO-69A rule 3: the owner already agreed to the whole discussion. Calls that failed
      // or were stopped must never keep it from being finished.
      if (j.discuss) {
        // Counted with the team it goes on with.
        const team = o.updateTeam && !j.final ? this.roster(p).filter((a) => a.enabled) : j.team
        const need = extraNeeded({ ...j, team })
        if (need > 0) {
          if (96 - j.rules.maxCalls < need) fail(tx('Ek çağrı hakkı gerekli. Görev başına üst sınır 96.'))
          const extra = Math.min(24, Math.floor(Number(o.extra)) || 0)
          j.rules.maxCalls = Math.min(96, j.rules.maxCalls + Math.max(need, extra))
        }
      } else if (extraNeeded(j) > 0) {
        const extra = Math.min(24, Math.floor(Number(o.extra)))
        if (!(extra >= extraNeeded(j)) || 96 - j.rules.maxCalls < extraNeeded(j))
          fail(tx('Ek çağrı hakkı gerekli. Görev başına üst sınır 96.'))
        j.rules.maxCalls = Math.min(96, j.rules.maxCalls + extra)
        if (j.smart)
          j.smart = {
            ...j.smart,
            // PAO-62A rule 5: a granted call never takes the kept ones away.
            ceiling: Math.max(j.rules.maxCalls, Math.min(96, (j.smart.ceiling || 0) + extra)),
            shortage: false,
            extension: (j.smart.extension || 0) + extra,
          }
      }
      if (o.updateTeam && !j.qualityPending && !j.consoleSeat && !j.revisionPair) {
        const members = this.roster(p).filter((a) => a.enabled)
        if (!j.direct && members.length < Math.max(2, j.rules.reviewers))
          fail(tx('İnceleme için daha fazla ekip üyesi gerekli.'))
        // The voices stay as they were; at least two of them must still have their model.
        if (j.discuss && !j.final && j.discuss.voices.filter((v) => voiceSeats(v, members).length).length < 2)
          fail(tx('Tartışma için en az iki farklı model seç.'))
        if (!j.direct && distinctModels(members) < Math.max(2, j.rules.reviewers))
          fail(tx('Bağımsız inceleme ve oy için farklı model seç. Aynı model farklı aboneliklerde de tek kez sayılır.'))
        j.team = [
          ...members,
          ...j.team.filter((a) => !members.some((x) => x.id === a.id)).map((a) => ({ ...a, enabled: false })),
        ]
        j.boss = p.boss
        j.rules.strict = p.rules.strict
        j.rules.autoHandoff = p.rules.autoHandoff
        j.rules.apiLimit = p.rules.apiLimit
        j.rules.apiRouting = p.rules.apiRouting
        event(j, 'note', { text: tx('Güncel ekip, yönetici ve limit kuralları kalan adımlara uygulandı.') })
      }
      // PAO-58A: going on allows one more target's worth, then the job asks again.
      if (j.tokenStop) {
        j.tokenAllow = j.tokenStop.used + j.tokenStop.target
        delete j.tokenStop
      }
      j.unavailable = {}
      j.poolsOff = {}
      event(j, 'note', { text: tx('Görev son kayıtlı adımdan sürüyor.') })
      this.enqueue(j)
      return
    } else if (
      op === 'validationNote' &&
      j.status === 'review' &&
      j.mode === 'live' &&
      j.final &&
      !j.direct &&
      !this.tests.has(j.id)
    ) {
      if (typeof o.text !== 'string' || o.text.length > 2000 || redact(o.text) !== o.text)
        fail(tx('Doğrulama notu en fazla 2.000 karakter olabilir ve gizli bilgi içeremez.'))
      if (o.stamp !== reviewStamp(j) || o.previous !== (j.validationNote?.at || 0))
        fail(tx('İnceleme değişti. Güncel sürümü kontrol et.'))
      const body = o.text.trim()
      if (!body) delete j.validationNote
      else {
        if (auditFiles(j).some((f) => f.applied && !appliedMatches(p.dir, f)))
          fail(tx('Uygulanan öneri diskteki sürümle eşleşmedi.'))
        // Local annotation only. The prompt, CLI feed, analytics and
        // saved HTML/PDF reports must never receive this text.
        j.validationNote = { at: Date.now(), text: body, stamp: o.stamp, stale: false }
      }
    } else if (op === 'quality' && j.discuss) {
      fail(tx('Tartışma için bu işlem yok. Yeni bir mesajla sürdür.'))
    } else if (op === 'quality' && j.status === 'review' && j.final && !j.direct && !this.tests.has(j.id)) {
      if (j.mode === 'live' && this.options.noLive) fail(tx('Önizlemede canlı çalışma kapalı.'))
      if (j.used >= 96) fail(tx('Çağrı sınırı'))
      const a = this.roster(p).find((a) => a.id === o.agent && a.enabled && providers[a.pool]?.cli)
      if (!a || !independentOfFinal(j, a)) fail(tx('Teslimi hazırlayandan farklı bir CLI modeli seç.'))
      const next = {
        ...j.rules,
        strict: p.rules.strict,
        benchmarks: p.rules.benchmarks,
        maxCalls: Math.max(j.rules.maxCalls, j.used + 1),
      }
      if (j.mode === 'live') {
        const q = statusOf(a, withCapacity({ ...this.context(), mode: j.mode, rules: next, stage: 'quality' }))
        if (!q.ready) fail(q.reason || tx('Seçilen bağlantı şu anda kullanılamıyor.'))
      }
      if (j.quality) (j.auditHistory ??= []).push(j.quality)
      delete j.quality
      delete j.answers.quality
      delete j.handoffs.quality
      delete j.unavailable[a.id]
      delete j.poolsOff[a.pool]
      j.qualityPending = { id: a.id, ceiling: j.used + 1 }
      j.rules = next
      j.team = [...j.team.filter((b) => b.id !== a.id), a]
      event(j, 'note', {
        stage: 'quality',
        actor: a.id,
        text: tx('Bağımsız kontrol istendi. En fazla bir çağrı.'),
      })
      this.enqueue(j)
      return
    } else if (
      op === 'rate' &&
      ['review', 'done'].includes(j.status) &&
      j.mode === 'live' &&
      j.final &&
      !this.tests.has(j.id)
    ) {
      if (!['useful', 'improve', null].includes(o.rating)) fail(tx('Geçerli bir değerlendirme seç.'))
      if (o.rating === null) delete j.rating
      else j.rating = o.rating
    } else if (op === 'accept' && j.status === 'review' && !this.tests.has(j.id)) {
      if (((j.quality && qualityVerdict(j) !== 'pass') || testWarning(j) || missed(j).length) && o.acknowledge !== true)
        fail(tx('Onaylamadan önce kalite uyarısını incele.'))
      if (o.remember) {
        const notes = loadMemory(this.repo, j.projectId)
        const candidate = proposedDecision(j, notes)
        if (
          !candidate ||
          candidate !== o.remember ||
          compactDecision(candidate) !== candidate ||
          o.memoryVersion !== notes.version
        )
          fail(tx('Proje notları değişti. Güncel listeyi aç.'))
      }
      // docs/karar-PAO-83A.md: every check above has passed, so write first. A failed
      // write throws here and the delivery stays open. The saved job is then approved.
      if (o.write !== undefined) {
        this.modify({ id: j.id, ids: o.write })
        return this.command({ ...o, write: undefined, acknowledge: true })
      }
      this.approve(j)
      if (o.remember) {
        event(j, 'note', { text: tx('Onayladığın karar bu projenin ortak hafızasına eklendi.') })
        return this.persist(j, () =>
          changeNotes(
            this.repo,
            j.projectId,
            {
              projectId: j.projectId,
              version: o.memoryVersion,
              action: 'save',
              kind: 'decision',
              enabled: true,
              text: o.remember,
            },
            j.id,
          ),
        )
      }
    } else if (op === 'reopen' && j.status === 'done' && !j.direct) {
      j.status = 'review'
      delete j.accepted
      // Rework signal for "Ekip performansı" (docs/karar-PAO-22D.md rule 4). A count only.
      j.reopened = (Number(j.reopened) || 0) + 1
      event(j, 'note', { text: tx('İnceleme yeniden açıldı.') })
    } else fail(tx('Bu aşamada seçilen işlem kullanılamıyor.'))
    if (op === 'reopen' || (op === 'rate' && o.rating === 'improve'))
      return this.persist(j, () => withdrawDecision(this.repo, j.projectId, j.id))
    this.persist(j)
  }
  approve(j) {
    j.status = 'done'
    j.accepted = Date.now()
    event(j, 'note', { text: j.discuss ? tx('Planı onayladın.') : tx('Teslimi onayladın. Seçilmemiş dosyalar öneri olarak kaldı.') })
  }
  // docs/karar-PAO-51A.md: every review the owner still has to decide on.
  decideList() {
    const rows = []
    let total = 0
    for (const { id, project } of this.repo.reviews()) {
      if (this.tests.has(id) || this.tasks.has(id) || !this.projects.some((p) => p.id === project)) continue
      if (this.unsaved.has(id)) continue
      total++
      if (rows.length < DECIDE_MAX) rows.push(decideRow(this.getJob(id, project)))
    }
    // The newest closing among projects that still exist, whole.
    const shut = this.repo.closed().filter(({ project }) => this.projects.some((p) => p.id === project))
    const closed = shut
      .filter(({ at }) => at === shut[0].at)
      .slice(0, DECIDE_MAX)
      .map(({ id, project, title }) => ({ id, projectId: project, title: title || '' }))
    return { rows, total, closed }
  }
  decide(o) {
    const request = decideRequest(o)
    if (!request) fail(tx('Seçim geçersiz. Listeyi yenile.'))
    if (this.unsaved.size) this.retryWrites()
    const done = []
    const failed = []
    // One time for the whole batch: undo brings the batch back together.
    const at = Date.now()
    for (const { id, projectId, stamp } of request.items) {
      try {
        if (!this.projects.some((p) => p.id === projectId)) fail(tx('Bu projede ilgili görev bulunamadı.'))
        if (this.tests.has(id) || this.tasks.has(id)) fail(tx('Önce işi durdur.'))
        const j = this.getJob(id, projectId)
        if (request.action === 'reopen') {
          if (j.status !== 'cancelled' || !j.closed || j.direct) fail(tx('Bu aşamada seçilen işlem kullanılamıyor.'))
          j.status = 'review'
          delete j.closed
          event(j, 'note', { text: tx('Kapatma geri alındı.') })
        } else {
          if (j.status !== 'review' || j.direct) fail(tx('Bu aşamada seçilen işlem kullanılamıyor.'))
          if (reviewStamp(j) !== stamp) fail(tx('İnceleme değişti. Güncel sürümü kontrol et.'))
          if (request.action === 'accept') {
            if (decideState(j) === 'warn') fail(tx('Onaylamadan önce kalite uyarısını incele.'))
            this.approve(j)
          } else {
            j.status = 'cancelled'
            j.closed = at
            event(j, 'note', { text: tx('İşi onaylamadan kapattın.') })
          }
        }
        this.repo.checkpoint(j, this.book)
        done.push(id)
      } catch (e) {
        if (!(e instanceof OfficeError)) this.options.log?.('decide', e.code)
        failed.push({ id, error: e instanceof OfficeError ? e.message : tx('İşlem tamamlanamadı.') })
      }
    }
    if (done.length) this.notify()
    return { done, failed }
  }
  editProposal(o) {
    const p = this.project(),
      j = this.getJob(o.id),
      source = j.files.find((f) => f.id === o.file)
    if (
      j.direct ||
      j.mode !== 'live' ||
      j.status !== 'review' ||
      !p.dir ||
      !source ||
      source.downloadOnly ||
      source.incomplete ||
      source.restricted ||
      source.applied
    )
      fail(tx('Tam ve uygulanmamış bir dosya önerisi seç.'))
    if (
      [...this.tests.values()].some((t) => t.project === p.id) ||
      [...this.tasks.values()].some((t) => t.j.projectId === p.id)
    )
      fail(tx('Çalışan proje bitince tekrar dene.'))
    if (
      typeof o.text !== 'string' ||
      !o.text.trim() ||
      Buffer.byteLength(o.text) > caps.maxText ||
      redact(o.text) !== o.text
    )
      fail(tx('Geçersiz veya hassas içerikli dosya önerisi.'))
    if (j.files.length >= 40) fail(tx('En fazla 40 ayrı öneri saklanır.'))
    const f = proposal(p.dir, { path: source.name, content: o.text }, j.context, 'owner')
    if (
      f.restricted ||
      f.beforeHash !== source.beforeHash ||
      j.files.some((other) => other.name.toLowerCase() === f.name.toLowerCase() && other.applied)
    )
      fail(tx('Bu öneri uygulanamaz.'))
    if (j.files.some((other) => other.name === f.name && other.content === f.content && !other.incomplete))
      fail(tx('Bu sürüm önerilerde zaten var.'))
    // Preserve the model response and its original attribution. No project
    // write or additional call is made when the owner saves a local version.
    Object.assign(f, { editedFrom: source.id, stage: 'local', key: 'local-' + f.id, branch: source.branch })
    j.files.push(f)
    event(j, 'note', { text: tx('Yerel düzeltme') + ' · ' + f.name })
    this.persist(j)
    return f.id
  }
  modify(o, revert = false) {
    const j = this.getJob(o.id),
      p = this.project()
    // Full-access changes are already on disk. Their undo also works on CLI
    // conversations and after approval.
    const written =
      revert &&
      Array.isArray(o.ids) &&
      o.ids.length > 0 &&
      o.ids.every((id) => j.files.some((f) => f.id === id && f.reach === 'full')) &&
      ['review', 'done'].includes(j.status)
    if ((!written && (j.direct || j.status !== 'review')) || j.mode !== 'live' || !p.dir)
      fail(tx('Canlı teslimi ve proje klasörünü kontrol et.'))
    if (
      this.tests.has(j.id) ||
      [...this.tests.values()].some((t) => t.project === p.id) ||
      [...this.tasks.values()].some((t) => t.j.projectId === p.id)
    )
      fail(tx('Çalışan proje bitince tekrar dene.'))
    const selected = j.files.filter((f) => o.ids?.includes(f.id))
    if (!Array.isArray(o.ids) || selected.length !== o.ids.length || !selected.length)
      fail(tx('Uygulanacak dosyaları seç.'))
    if (this.repo.get('pendingWrite', null)) this.recoverWrites()
    const record = changeJournal(p.dir, j, selected, revert)
    this.repo.set('pendingWrite', record)
    try {
      if (revert) undoChanges(p.dir, selected)
      else commitChanges(p.dir, selected)
      event(j, 'note', {
        text: (revert ? tx('Geri alındı · ') : tx('Uygulandı · ')) + selected.map((f) => f.name).join(', '),
      })
      if (j.test) j.test.stale = true
      this.invalidateTests(p.id)
      this.persist(j)
      this.repo.set('pendingWrite', null)
    } catch (error) {
      this.recoverWrites()
      throw error
    }
  }
  // docs/karar-PAO-59A.md. Everything one job wrote, in one step.
  undoable(o) {
    const j = this.getJob(o.id),
      p = this.project()
    if (j.projectId !== p.id || j.mode !== 'live' || !p.dir || !['review', 'done', 'blocked', 'cancelled'].includes(j.status))
      fail(tx('Canlı teslimi ve proje klasörünü kontrol et.'))
    if (
      [...this.tests.values()].some((t) => t.project === p.id) ||
      [...this.tasks.values()].some((t) => t.j.projectId === p.id)
    )
      fail(tx('Çalışan proje bitince tekrar dene.'))
    if (this.repo.get('pendingWrite', null)) this.recoverWrites()
    return { j, p, plan: undoPlan(p.dir, j) }
  }
  undoList(o) {
    const { j, plan } = this.undoable(o)
    return {
      files: plan.ready.map((f) => ({ name: f.name, act: f.saved === null ? 'delete' : 'restore' })),
      blocked: plan.blocked,
      unrecorded: !!j.unrecorded,
    }
  }
  undoJob(o) {
    const { j, p, plan } = this.undoable(o)
    const names = plan.ready.map((f) => f.name)
    if (!names.length) fail(tx('Geri alınabilecek dosya yok.'))
    // Only what the owner saw and confirmed.
    if (!Array.isArray(o.names) || JSON.stringify(o.names) !== JSON.stringify(names))
      fail(tx('Dosyalar bu arada değişti. Listeyi yeniden aç.'))
    this.repo.set('pendingWrite', changeJournal(p.dir, j, plan.ready, true))
    try {
      undoChanges(p.dir, plan.ready)
      const ids = new Set(plan.ready.flatMap((f) => f.ids))
      for (const f of j.files) if (ids.has(f.id)) markReverted(f)
      for (const [key, h] of Object.entries(j.halts || {}))
        j.halts = { ...j.halts, [key]: { ...h, names: h.names.filter((x) => !names.includes(x)) } }
      event(j, 'note', { text: tx('Geri alındı · ') + names.join(', ') })
      if (j.test) j.test.stale = true
      this.invalidateTests(p.id)
      this.persist(j)
      this.repo.set('pendingWrite', null)
    } catch (error) {
      this.recoverWrites()
      throw error
    }
    return { undone: names.length }
  }
  async test(o) {
    const p = this.project(),
      j = this.getJob(o.id)
    const spec = testSpec(p.dir)
    if (
      !spec ||
      o.command !== spec.command ||
      spec.signature !== o.signature ||
      j.status !== 'review' ||
      j.mode !== 'live' ||
      this.tests.has(j.id) ||
      this.options.noLive
    )
      fail(tx('Bu proje testi şu an çalıştırılamıyor.'))
    if (
      [...this.tasks.values()].some((t) => t.j.projectId === p.id) ||
      [...this.tests.values()].some((t) => t.project === p.id)
    )
      fail(tx('Önce çalışan görev tamamlanmalı.'))
    const tracked = trackedDigest(p.dir, j),
      revision = this.repo.get('revision:' + p.id, 0)
    const test = { project: p.id, c: new AbortController() }
    this.tests.set(j.id, test)
    this.notify()
    test.done = (async () => {
      try {
        j.test = await (this.options.test || projectTest)(p.dir, spec, test.c.signal)
      } catch (e) {
        j.test = {
          code: -1,
          command: spec.command,
          output: e instanceof OfficeError ? e.message : tx('Test çalıştırılamadı.'),
          at: Date.now(),
        }
      } finally {
        this.tests.delete(j.id)
        this.recordTest(p, j, spec, tracked, revision)
        this.persist(j)
        this.pump()
      }
    })()
    return test.done
  }
  // The same record and event for a manual and an automatic run (PAO-22A rule 4).
  recordTest(p, j, spec, tracked, revision, auto = false) {
    Object.assign(j.test, { revision, tracked, signature: spec.signature }, auto ? { auto: true } : {})
    // Only a bounded count and a known framework may leave the test log.
    const python = spec.kind === 'python' || spec.kind === 'python-root'
    const count = (python ? /^Ran\s+(\d{1,8})\s+tests?\s+in\b/im : /^(?:#|ℹ)\s+tests\s+(\d{1,8})\s*$/im).exec(
      j.test.output || '',
    )
    if (count) {
      j.test.count = Number(count[1])
      j.test.framework = python ? 'unittest' : 'node:test'
    }
    // A run that found no test proves nothing (PAO-22A rules 5 and 9).
    if (j.test.code === 0 && count && j.test.count === 0) j.test.empty = true
    if (
      j.test.code === 0 &&
      /\b(?:ran\s+0\s+tests?|no tests (?:found|specified)|0 tests? (?:collected|executed))\b/i.test(j.test.output || '')
    )
      j.test.empty = true
    j.test.stale = tracked !== trackedDigest(p.dir, j) || spec.signature !== testSpec(p.dir)?.signature
    event(j, 'test', {
      text:
        spec.command +
        ' · ' +
        (j.test.stale
          ? tx('Geçersiz · Dosyalar değişti')
          : j.test.empty
            ? tx('Çalışan test bulunamadı')
            : j.test.code === 0
              ? tx('Geçti')
              : tx('Başarısız veya durduruldu')) +
        (auto ? ' · ' + tx('Otomatik') : ''),
    })
  }
  // docs/karar-PAO-22A.md: may this running job test without asking?
  autoTestAllowed(j) {
    if (this.options.noLive || j.mode !== 'live') return false
    const p = this.projects.find((x) => x.id === j.projectId)
    return !!p?.dir && p.rules?.autoTest === true && !!testSpec(p.dir)
  }
  // PAO-37A: the same permission. It needs no test command of the project.
  probeAllowed(j) {
    const p = this.projects.find((x) => x.id === j.projectId)
    return !this.options.noLive && j.mode === 'live' && !!p?.dir && p.rules?.autoTest === true
  }
  // PAO-22B: what decides the test command, taken when a job starts and
  // compared before every automatic run.
  testBase(j) {
    const p = this.projects.find((x) => x.id === j.projectId)
    if (!p?.dir) return null
    const spec = testSpec(p.dir)
    return { manifest: manifestDigest(p.dir), kind: spec?.kind || null, command: spec?.command || null }
  }
  // The same checks as getJob, read from the disk now.
  testFresh(j) {
    const p = this.projects.find((x) => x.id === j.projectId)
    if (!p?.dir || !j.test) return false
    return (
      j.test.revision === this.repo.get('revision:' + p.id, 0) &&
      j.test.signature === testSpec(p.dir)?.signature &&
      j.test.tracked === trackedDigest(p.dir, j)
    )
  }
  // Runs inside the job's own task, so the project already has no other task
  // or test. Stopping the job stops the test. A runner that cannot start is no
  // evidence: no test record, only the test event (rule 9).
  async autoTest(j, signal) {
    const p = this.project(j.projectId),
      spec = testSpec(p.dir)
    if (!spec || !this.autoTestAllowed(j)) return null
    if ([...this.tests.values()].some((t) => t.project === p.id)) return null
    const tracked = trackedDigest(p.dir, j),
      revision = this.repo.get('revision:' + p.id, 0)
    const test = { project: p.id, c: new AbortController(), auto: true }
    this.tests.set(j.id, test)
    this.notify()
    let result
    try {
      result = await (this.options.test || projectTest)(p.dir, spec, AbortSignal.any([signal, test.c.signal]))
    } catch (e) {
      if (signal.aborted) throw new OfficeError('cancelled', tx('İş durduruldu.'))
      // The owner stopped only the test, or the runner failed: no evidence.
      event(j, 'test', {
        text:
          spec.command +
          ' · ' +
          (test.c.signal.aborted ? tx('Başarısız veya durduruldu') : tx('Test çalıştırılamadı.')) +
          ' · ' +
          tx('Otomatik'),
      })
      return null
    } finally {
      this.tests.delete(j.id)
      this.notify()
    }
    if (signal.aborted) throw new OfficeError('cancelled', tx('İş durduruldu.'))
    j.test = result
    this.recordTest(p, j, spec, tracked, revision, true)
    return j.test
  }
  preview(o) {
    if (o.kind === 'source') {
      const p = this.project()
      if (!p.dir) fail(tx('Proje klasörü bağlı değil.'))
      const file = under(p.dir, o.name, true)
      const st = fs.statSync(file)
      if (!st.isFile() || st.size > 24 * 1024 * 1024) fail(tx('Önizleme en fazla 24 MB.'))
      const raw = fs.readFileSync(file)
      if (/\.pdf$/i.test(o.name)) {
        if (raw.subarray(0, 5).toString() !== '%PDF-') fail(tx('Geçerli bir PDF seç.'))
        return { name: o.name, type: 'pdf', bytes: new Uint8Array(raw) }
      }
      return {
        name: o.name,
        type: /\.html?$/i.test(o.name) ? 'html' : 'text',
        text: redact(raw.toString('utf8')),
      }
    }
    const job = this.getJob(o.id)
    if (o.kind === 'report') return { name: tx('Teslim raporu.html'), type: 'html', text: this.report(job) }
    if (o.kind === 'image') {
      const img = this.repo.photos(o.id)[o.index]
      if (!img) fail(tx('Görsel bulunamadı.'))
      return {
        name: job.attachments[o.index].name,
        type: 'image',
        src: 'data:' + img.mime + ';base64,' + img.bytes.toString('base64'),
      }
    }
    const f = job.files.find((x) => x.id === o.file)
    if (!f) fail(tx('Öneri bulunamadı.'))
    return {
      name: f.name,
      type: /\.html?$/i.test(f.name) ? 'html' : 'text',
      text: f.content,
      diff: f.diff,
      restricted: f.restricted,
      applied: f.applied,
      id: f.id,
    }
  }
  async dispatch(op, o = {}) {
    if (this.stopping) fail(tx('Ofis kapatılıyor.'))
    // An unmounted chat can cancel only its own dictation, even after a project switch.
    if (op === 'cancelVoice') {
      if (this.recording && o.token === this.recording.token) {
        this.recording.c.abort()
        return true
      }
      return false
    }
    if (o.projectId && o.projectId !== this.current) fail(tx('Proje değişti. İşlem uygulanmadı.'))
    switch (op) {
      case 'state':
        return this.state()
      case 'cliSend': {
        const {
          seat,
          projectId,
          mode,
          request,
          parent,
          model,
          effort,
          pool,
          retryOf,
          useNotes,
          previewNotes,
          memoryVersion,
        } = o
        if (typeof seat !== 'string' || !seat) fail(tx('Bir CLI modeli seç.'))
        return this.newRun(
          {
            projectId,
            mode,
            request,
            parent,
            model,
            effort,
            pool,
            retryOf,
            useNotes: useNotes === true && Array.isArray(previewNotes),
            previewNotes,
            memoryVersion,
          },
          null,
          seat,
        )
      }
      case 'personPulse':
      case 'personLog': {
        const p = this.project(),
          seat = o.seat
        if (o.projectId !== p.id || !seatFor(seat)) fail(tx('Bu projede ilgili görev bulunamadı.'))
        if (op === 'personPulse') return p.mode === 'live' ? personPulse(this.tasks.get(o.id), seat, p.id) : []
        const choices = recentJobs(this.repo.db, p.id, seat, p.mode)
        const heads = this.repo.consoleHeads(p.id, p.mode).filter((h) => h.seat === seat)
        const active = [...this.tasks.values()].find((t) => t.j.projectId === p.id && t.j.mode === p.mode)?.j
        const live =
          active &&
          (active.consoleSeat === seat ||
            Object.values(active.inflight).some((r) => r.agent === seat) ||
            active.events.some((e) => e.actor === seat || e.to === seat || e.participants?.includes(seat)))
        const selected = p.selected && this.getJob(p.selected)
        const relevant =
          selected?.mode === p.mode &&
          (selected.consoleSeat === seat ||
            selected.events.some((e) => e.actor === seat || e.to === seat || e.participants?.includes(seat)))
        const id = o.id || (live ? active.id : relevant ? selected.id : choices[0]?.id)
        if (!id) return { choices, heads }
        const j = this.getJob(id)
        if (j.mode !== p.mode) return { choices }
        const history = j.direct && j.consoleSeat === seat ? this.chatHistory(j, 10) : []
        const run = personLog(j, seat, this.ledger.attempts(id), history)
        if (run?.rows.length && !choices.some((c) => c.id === id))
          choices.unshift({ id, title: j.title, mode: j.mode, created: j.created, status: j.status })
        return { choices, heads, run: run?.rows.length ? run : null }
      }
      case 'cliPulse': {
        const t = this.tasks.get(o.id)
        if (!t || t.j.projectId !== this.current) return {}
        return t.j.processes || {}
      }
      case 'cliLog': {
        const p = this.project(),
          heads = this.repo.consoleHeads(p.id, p.mode)
        const active = [...this.tasks.values()].find((t) => t.j.projectId === p.id)?.j.id
        const id = o.id || active || p.selected || this.repo.list(p.id, 1)[0]?.id
        if (!id) return { heads }
        const j = this.getJob(id)
        const attempts = this.ledger.attempts(j.id)
        const rows = j.events
          .filter((v) =>
            [
              'route',
              'message',
              'handoff',
              'decision',
              'warning',
              'sleep',
              'note',
              'context',
              'meeting',
              'test',
              'revision',
            ].includes(v.type),
          )
          .map(({ id, at, type, ticket, stage, key, actor, to, text, why, reason, until }) => ({
            id,
            at,
            type,
            ticket,
            stage,
            key,
            actor,
            to,
            text,
            why,
            reason,
            until,
          }))
        // Full project files, original prompts, process arguments, raw diagnostic
        // streams and provider event payloads are never part of this response.
        return {
          heads,
          run: {
            id: j.id,
            title: j.title,
            mode: j.mode,
            direct: j.direct,
            status: j.status,
            created: j.created,
            finished: j.finished,
            consoleSeat: j.consoleSeat,
            ...(j.via ? { via: j.via, ...(j.from ? { from: j.from } : {}) } : {}),
            request: j.request,
            ...(j.unfinished ? { unfinished: j.unfinished } : {}),
            team: j.team.map(({ id, name, model, pool, look, effort }) => ({
              id,
              name,
              model,
              pool,
              look,
              effort,
            })),
            rows,
            attempts,
            processes: j.processes || {},
            history: j.consoleSeat
              ? this.chatHistory(j, 8).map(({ id, request, agent, answer, at, created }) => ({
                  id,
                  request,
                  agent,
                  answer,
                  at,
                  created,
                }))
              : [],
          },
        }
      }
      case 'history': {
        const page = this.repo.history(this.current, o)
        const selected = this.project().selected,
          open = page.rows.some((row) => row.id === selected) ? this.getJob(selected) : null
        page.rows = page.rows.map((row) => sameHeld(this.summaryRow(row), open))
        return page
      }
      case 'olderChat': {
        const job = this.getJob(o.id),
          before = this.getJob(o.before)
        if (
          !job.direct ||
          !before.direct ||
          job.mode !== before.mode ||
          job.created < before.created ||
          (job.thread || job.id) !== (before.thread || before.id)
        )
          fail(tx('Bu sohbetteki bir mesajı seç.'))
        const rows = this.chatHistory(before, 21),
          more = rows.length > 20
        if (more) rows.shift()
        return { rows, more }
      }
      case 'retryWrites':
        return this.retryWrites()
      case 'forecast':
        // PAO-49A rule 10: the draft is read here, on this computer, for one yes or no.
        return forecast(
          secondCheck(this.project(), o.secondCheck),
          this.roster(this.project()),
          this.context(this.current),
          o,
          undefined,
          () =>
            smallRequest(
              {
                request: redact(String(o.request || '').trim()),
                sources: Number(o.sources) || 0,
                follows: o.follows === true,
              },
              this.project().dir,
            ),
        )
      case 'modelList':
        return this.readModels(o.pool, o.refresh === true)
      case 'analytics':
      case 'usageCsv': {
        const projectNames = this.projects.map((p) => ({ id: p.id, name: projectLabel(p), kind: p.kind }))
        if (this.reports)
          return this.reports.query({
            op,
            projectNames,
            query: o,
            language: language(),
            revision: this.ledger.revision,
            now: Date.now(),
          })
        const report = op === 'usageCsv' ? csvReport : analytics
        return report(this.ledger, projectNames, o)
      }
      case 'select': {
        const p = this.project(o.project || this.current)
        if (o.job !== undefined) p.selected = o.job ? this.getJob(o.job, p.id).id : null
        this.current = p.id
        this.saveSettings()
        return
      }
      case 'new':
        return this.add(null, o.name, true)
      case 'project':
        return this.updateProject(o)
      case 'memory': {
        const version = changeNotes(this.repo, this.current, o)
        this.notify()
        return version
      }
      case 'settings':
        return this.settings(o)
      case 'rest':
        return this.rest(o)
      case 'refresh':
        return this.refresh(true)
      case 'files':
        return inventory(this.project().dir)
      case 'run':
        return this.newRun(o)
      case 'startPlan':
        return this.startPlan(o)
      case 'revise':
        return this.requestRevision(o)
      case 'control':
        return this.command(o)
      case 'decideList':
        return this.decideList()
      case 'decide':
        return this.decide(o)
      case 'preview':
        return this.preview(o)
      case 'editProposal':
        return this.editProposal(o)
      case 'apply':
        return this.modify(o)
      case 'undo':
        return this.modify(o, true)
      case 'undoList':
        return this.undoList(o)
      case 'undoJob':
        return this.undoJob(o)
      case 'test':
        return this.test(o)
      case 'stopTest':
        this.getJob(o.id)
        this.tests.get(o.id)?.c.abort()
        return
      case 'voice': {
        const { token, audio } = o
        if (
          typeof token !== 'string' ||
          !/^[a-f0-9-]{36}$/i.test(token) ||
          !audio?.byteLength ||
          audio.byteLength > 48 * 1024 * 1024
        )
          fail(tx('Ses kaydı geçersiz.'))
        if (this.recording?.c.signal.aborted) await this.recording.done.catch(() => {})
        if (this.recording) fail(tx('Önceki kayıt henüz çözümleniyor.'))
        const project = this.current
        const c = new AbortController()
        const signal = this.options.signal ? AbortSignal.any([c.signal, this.options.signal]) : c.signal
        const transcribe = this.options.transcribe || speech
        const task = { token, c, done: null }
        this.recording = task
        try {
          const lang = o.language === 'auto' || isLanguage(o.language) ? o.language : this.general.language
          task.done = Promise.resolve(transcribe(this.options.speech, audio, lang, signal))
          const value = await task.done
          if (signal.aborted || project !== this.current) return { cancelled: true }
          return value
        } catch (error) {
          if (signal.aborted) return { cancelled: true }
          throw error
        } finally {
          if (this.recording === task) this.recording = null
        }
      }
      case 'secret': {
        if (!Object.hasOwn(providers, o.pool) || !providers[o.pool].key || !this.options.setSecret)
          fail(tx('Bağlantı seçimi geçersiz.'))
        if (
          typeof o.value !== 'string' ||
          o.value.length > 4096 ||
          (o.value && (!o.value.trim() || /[\r\n\x00]/.test(o.value)))
        )
          fail(tx('Anahtar geçersiz.'))
        await this.options.setSecret(o.pool, o.value.trim())
        this.connections = availability(this.hasSecret)
        if (this.cursor) Object.assign(this.connections.cursor, this.cursor)
        this.notify()
        return
      }
      case 'forget': {
        const j = this.getJob(o.id)
        if (!sealed.includes(j.status) || this.tests.has(o.id)) fail(tx('Önce işi bitir veya iptal et.'))
        this.repo.atomic(() => {
          withdrawDecision(this.repo, j.projectId, j.id)
          this.repo.forget(j.id)
        })
        if (this.project().selected === j.id) this.project().selected = null
        this.saveSettings()
        return
      }
      default:
        fail(tx('İşlem tanınmıyor.'))
    }
  }
  async close(discard = false) {
    if (this.stopping) return
    this.stopping = true
    clearTimeout(this.alarm)
    const work = [...this.tasks.values(), ...this.tests.values(), ...(this.recording ? [this.recording] : [])]
    for (const t of work) t.c.abort()
    await Promise.allSettled(work.map((t) => t.done))
    if (this.unsaved.size && !discard) {
      try {
        this.retryWrites()
      } catch (e) {
        this.stopping = false
        throw e
      }
    }
    this.detachTray?.()
    this.detachTray = null
    await this.reports?.close()
    this.repo.close()
  }
}
