import { assessTask, works } from './scope.mjs'
import { estimateCalls, normalizeRules, distinctModels } from './catalog.mjs'
import { taskDomain } from './benchmarks.mjs'
import { tx } from './i18n.mjs'
import { nextStep } from './next-step.mjs'
import { REST_BELOW } from './rest.mjs'

// A draft never has to leave the chat to get a forecast. Discard arbitrary strings
// before using its hints. Live work is classified again in the trusted process.
export const kinds = ['solo', 'pair', 'squad', 'crew']
const reasons = {
  simple: 'Kısa veya tek amaçlı görev',
  feature: 'Yeni özellik veya uygulama',
  risk_data: 'Veri kaybı veya taşıma riski',
  risk_security: 'Güvenlik veya erişim değişikliği',
  risk_payment: 'Ödeme veya faturalama',
  many_files: 'Çok sayıda kaynak',
  multi_component: 'Ayrılabilir iş kolları',
  multi_domain: 'Birden fazla uzmanlık alanı',
  full_team: 'Tam ekip isteği',
  one_model: 'Tek model istendi',
  parallel_work: 'Paralel çalışma istendi',
  review_floor: 'Bağımsız denetim korunuyor',
  review: 'Bağımsız inceleme istendi',
  revision: 'Önceki teslim düzeltiliyor',
  plan: 'Plan onayı açık',
  planned: 'Ekibin ortak planından başladı',
  ceiling: 'Çağrı tavanına uyarlandı',
  availability: 'Uygun modeller sınırlı',
  branches: 'İş kolu sayısı sınırlı',
  count_conflict: 'Farklı iş kolu sayılarından en küçüğü seçildi',
  no_vote: 'Bu planda oylama yok',
  voters: 'Oy sayısı ekip kurallarına uyarlandı',
  light_work: 'Hafif iş, destek model yazar',
  leader_light: 'Lider hafif buldu',
  leader_normal: 'Lider olağan buldu',
  leader_risky: 'Lider riskli buldu',
}
export const kindName = (kind) =>
  tx({ solo: 'Tek model', pair: 'Üret + denetle', squad: 'Küçük ekip', crew: 'Tam ekip' }[kind] || 'Akıllı')
export function reasonName(key) {
  return Object.hasOwn(reasons, key) ? tx(reasons[key]) : ''
}
export function localScope(request, { files = 0, images = 0, revision = false, priorRisk, planned = false } = {}) {
  const hint = assessTask(request, { files, images })
  if (revision) {
    hint.reasons = ['revision', ...hint.reasons.filter((x) => x !== 'simple')]
    if (hint.kind === 'solo') hint.kind = 'pair'
    delete hint.work
    if (priorRisk) {
      hint.risk = true
      hint.reasons = [...new Set([...hint.reasons, ...priorRisk])]
    }
  }
  // PAO-69A: the team already discussed it, so it is never treated as light work.
  if (planned) {
    hint.reasons = ['planned', ...hint.reasons.filter((x) => x !== 'simple')]
    delete hint.work
  }
  const code = taskDomain({ request }, { stage: 'branch' }) === 'code'
  return {
    ...hint,
    code,
    proposal:
      code || files > 0 || /(?:\.([a-z0-9]{1,6})\b|dosya|file\b|rapor|pdf|html)/iu.test(request || ''),
  }
}
// PAO-30B rule 2: these reasons, like risk, always outrank a light work code.
const NOT_LIGHT = ['review', 'full_team', 'parallel_work', 'one_model', 'plan', 'planned', 'revision', 'multi_domain']
function safeWork(hint) {
  if (!works.includes(hint?.work) || hint.risk === true || ['squad', 'crew'].includes(hint.kind)) return null
  const why = Array.isArray(hint.reasons) ? hint.reasons : []
  return why.some((x) => NOT_LIGHT.includes(x) || String(x).startsWith('risk_')) ? null : hint.work
}
export function safeScope(hint) {
  const work = safeWork(hint)
  return {
    kind: kinds.includes(hint?.kind) ? hint.kind : 'solo',
    risk: hint?.risk === true,
    reasons: Array.isArray(hint?.reasons)
      ? [
          ...new Set(
            // `light_work` is decided below from the code, never taken from a hint.
            hint.reasons.filter(
              (x) => typeof x === 'string' && x !== 'light_work' && Object.hasOwn(reasons, x),
            ),
          ),
        ].slice(0, 8)
      : ['simple'],
    code: hint?.code === true,
    proposal: hint?.proposal === true,
    ...(work ? { work } : {}),
    ...(hint?.kind === 'crew' &&
    Number.isSafeInteger(hint.requestedVoters) &&
    hint.requestedVoters >= 2 &&
    hint.requestedVoters <= 99
      ? { requestedVoters: hint.requestedVoters }
      : {}),
    ...(['squad', 'crew'].includes(hint?.kind) &&
    Number.isSafeInteger(hint.requestedParts) &&
    hint.requestedParts >= 2 &&
    hint.requestedParts <= 99
      ? { requestedParts: hint.requestedParts }
      : {}),
  }
}
export function decide(project, raw, team, hint, available) {
  const rules = normalizeRules(raw)
  // A project that was last used for discussions keeps the setting; a smart plan never reads it.
  if (project.smart && !project.direct) rules.discuss = false
  if (project.direct || !project.smart) return { direct: !!project.direct, rules, smart: null }
  const base = safeScope(hint)
  // PAO-30B rules 2 and 9: a plan gate or a rehearsal never counts as light work.
  // Without benchmarks the tiers do not take part, so nothing could pick a lighter writer.
  if (rules.reviewPlan || rules.benchmarks === false || project.mode === 'demo') delete base.work
  const why = [...base.reasons]
  // Without automatic handover the manager still writes (rule 4).
  if (base.work && rules.autoHandoff) why.push('light_work')
  const count = distinctModels(team)
  const ready = Math.max(0, Math.min(count, Number.isInteger(available) ? available : count))
  const baseline = estimateCalls({ ...rules, pair: false })
  let kind = base.risk && base.kind === 'solo' ? 'pair' : base.kind
  const hard = rules.maxCalls
  const approve = rules.reviewPlan
  if (approve && ['solo', 'pair'].includes(kind)) {
    kind = 'squad'
    why.push('plan')
  }
  // Extra branches are opt-in. The saved branch limit and independent
  // review always take priority over a number mentioned in an instruction.
  const requested = base.requestedParts
  const capacity = Math.max(2, ready - 1)
  if (requested > rules.parts) why.push('branches')
  if (Math.min(requested ?? 0, rules.parts) > capacity) why.push('availability')
  const teamRules = {
    ...rules,
    pair: false,
    quality: true,
    reviewers: Math.min(rules.reviewers, base.requestedVoters ?? 2, Math.max(1, ready)),
    rounds: 1,
    parts: Math.min(requested ?? 3, rules.parts, capacity),
  }
  // Prefer reducing the number of branches over eliminating a requested review.
  if (kind === 'crew') {
    // Drop excess participants first when the user explicitly specified
    // work packages. Never enlarge the configured call or voting budget.
    while (estimateCalls(teamRules) > hard && teamRules.reviewers > 2) {
      teamRules.reviewers--
      why.push('ceiling')
    }
    while (estimateCalls(teamRules) > hard && teamRules.parts > 2) {
      teamRules.parts--
      why.push('ceiling')
    }
    if (estimateCalls(teamRules) > hard || ready < 4 || teamRules.parts < 2) {
      why.push(
        estimateCalls(teamRules) > hard ? 'ceiling' : teamRules.parts < 2 ? 'branches' : 'availability',
      )
      if (base.reasons.includes('full_team')) why.push('no_vote')
      kind = 'squad'
    }
  }
  let parts = Math.min(requested ?? 2, rules.parts, capacity)
  if (kind === 'squad' && parts > 2 && hard < parts + 3) {
    parts = Math.min(parts, Math.max(2, hard - 3))
    why.push('ceiling')
  }
  const smallCalls = 3 + parts // plan, packages, merge, independent check
  if (kind === 'squad' && !approve && (hard < smallCalls || ready < 3 || parts < 2)) {
    why.push(hard < smallCalls ? 'ceiling' : parts < 2 ? 'branches' : 'availability')
    kind = 'pair'
  }
  // Do not silently drop independent quality checks or the plan approval gate.
  // Never weaken a saved reserve or promote a disabled billing route.
  const effective = { ...teamRules }
  if (kind === 'squad') Object.assign(effective, { parts, reviewers: 1, rounds: 0, reviewAll: false })
  if (kind === 'pair' || kind === 'solo')
    Object.assign(effective, {
      pair: kind === 'pair',
      quality: kind === 'pair',
      parts: 1,
      reviewers: 1,
      rounds: 0,
      reviewAll: false,
      reviewPlan: false,
      parallel: 1,
    })
  const expected =
    kind === 'solo' ? 1 : kind === 'pair' ? 2 : kind === 'squad' ? smallCalls : estimateCalls(effective)
  // Multi-branch work can lose a delivery and a replacement in the same
  // round. Hold room for both without spending it on successful work.
  const calls = Math.min(
    hard,
    expected + (rules.autoHandoff ? (['squad', 'crew'].includes(kind) ? 2 : 1) : 0),
  )
  // PAO-30A rule 7: a pair may hold more calls, only for the fix after an
  // audit (workflow auditFix raises maxCalls to this ceiling). Producing and
  // handing over never use them. A team already has two spare calls.
  // PAO-62A rule 5: one for the fix and one for the second audit, on top of a handover.
  const ceiling = kind === 'pair' && !base.reasons.includes('one_model') ? Math.min(hard, calls + 2) : calls
  effective.maxCalls = calls
  effective.parallel = Math.min(effective.parallel, effective.parts)
  const direct = kind === 'solo' && (!project.dir || !base.proposal)
  const plannedParts = ['squad', 'crew'].includes(kind) ? effective.parts : 0
  const plannedVoters = kind === 'crew' ? effective.reviewers : 0
  if (plannedVoters && base.requestedVoters > plannedVoters) why.push('voters')
  return {
    rules: effective,
    direct,
    smart: {
      ...base,
      kind,
      requested: base.kind,
      expected,
      ceiling,
      baseline,
      plannedParts,
      plannedVoters,
      parallel: Math.min(plannedParts, effective.parallel),
      reasons: [...new Set(why)],
      ready,
      shortage: expected > hard,
    },
  }
}

// Smart preview: the next step before anything is produced (docs/karar-PAO-21B.md).
// Only fixed codes and counts from the plan and capacity scan reach nextStep.
// No model call and no reservation happen here.
export const stepLabels = Object.freeze({
  keep: 'Seçimin korunur',
  produce: 'Tek model üretir',
  fix: 'Düzeltme',
  specialist: 'Uzmana danış',
  review: 'Bağımsız denetim',
  council: 'Kurul topla',
  stop: 'Dur',
  wait: 'Bekle',
  ask: 'Sana sorulur',
})
export const stepReasons = Object.freeze({
  user_choice: 'Açık ekip, oylama veya plan onayı seçimin geçerli',
  start_single: 'Henüz teslim yok, tek üretimle başlar',
  fix_part: 'Hatalı kısım düzeltilir',
  repeat_failure: 'Aynı hata tekrarlandı',
  unresolved: 'Sorun çözülmedi',
  method_split: 'Yöntem ayrılığı var',
  ambiguity: 'Açık belirsizlik var',
  reviewed: 'Bağımsız denetim geçti',
  review_uncertain: 'Denetim kararsız kaldı',
  review_floor: 'Risk veya inceleme isteği denetim gerektiriyor',
  checks_passed: 'Güvenilir yerel test geçti',
  baseline_solo: 'Başlangıç planı tek model',
  test_permission: 'Proje testi onayını bekliyor',
  no_evidence: 'Güvenilir kanıt yok',
  user_solo: 'Tek model istedin',
  quota: 'Uygun hesapların kotası dolu',
  unmeasured: 'Güncel ölçüm yok',
  no_calls: 'Çağrı tavanı yetmiyor',
  reserve: 'Kotanın %5’inden azı kaldı',
  budget: 'Token bütçesi yetmiyor',
})
export const stepName = (step) => (Object.hasOwn(stepLabels, step) ? tx(stepLabels[step]) : '')
export const stepReasonName = (reason) => (Object.hasOwn(stepReasons, reason) ? tx(stepReasons[reason]) : '')

const ledgerMeasured = (q) =>
  Array.isArray(q.windows) && q.windows.some((w) => w?.source === 'ledger' && w.fresh === true)
// Summary of the accounts that could take the first call. None ready is
// blocked, unless at least one waits only for a strict reading (unknown).
// No measured ready account is unknown. Every measured one under REST_BELOW is
// low, unless the owner chose to keep using it. A paid API measured by the ledger counts.
export function quotaSummary(statuses) {
  const list = (Array.isArray(statuses) ? statuses : []).filter((q) => q && typeof q === 'object')
  const ready = list.filter((q) => q.ready === true)
  if (!ready.length) return list.some((q) => q.unmeasured === true) ? 'unknown' : 'blocked'
  const measured = ready.filter((q) => (q.known === true || ledgerMeasured(q)) && Number.isFinite(q.rest))
  if (!measured.length) return 'unknown'
  // The measured share decides, as in the question itself. Estimates and this
  // office's own call limits do not count; only a paid budget goes by `rest`.
  const low = (q) =>
    !Array.isArray(q.windows) || ledgerMeasured(q)
      ? q.rest < REST_BELOW
      : q.windows.some((w) => w?.low === true && w.answer !== 'use')
  return measured.every(low) ? 'low' : 'ok'
}

// The owner's explicit choices recorded on a smart plan. Shared by the preview
// and the local-check decision (docs/karar-PAO-22A.md rule 7).
export function smartExplicit(smart, reviewPlan = false) {
  const why = Array.isArray(smart?.reasons) ? smart.reasons : []
  return {
    team: why.includes('full_team') || why.includes('parallel_work'),
    vote: Number.isSafeInteger(smart?.requestedVoters) && smart.requestedVoters >= 2,
    plan: reviewPlan === true,
    review: why.includes('review'),
    solo: why.includes('one_model'),
  }
}
export function previewStep(smart, { reviewPlan = false, strict = false, quota = 'unknown' } = {}) {
  if (!smart || typeof smart !== 'object' || Array.isArray(smart)) return null
  const { step, reason } = nextStep({
    risk: smart.risk,
    planned: smart.kind,
    explicit: smartExplicit(smart, reviewPlan),
    attempts: 0,
    proposal: smart.proposal === true,
    modules: Number.isSafeInteger(smart.plannedParts) && smart.plannedParts >= 1 ? smart.plannedParts : 1,
    callsLeft: smart.ceiling,
    quota,
    strict: strict === true,
  })
  return { step, reason }
}
