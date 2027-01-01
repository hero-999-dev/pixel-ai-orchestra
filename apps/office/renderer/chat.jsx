import { tx, say, countLabel } from '../lib/i18n.mjs'
import { testHeld, testWarning } from '../lib/decide.mjs'
import { STEER_CHARS, STEER_MAX, canTake, jobTitle, missed, noSpare, stepTitle } from '../lib/steer.mjs'
import { displayModel, hostLabel } from '../lib/model-labels.mjs'
import {
  AbsentLine,
  BasePlanLink,
  Opinion,
  PlanActions,
  RoundLine,
  Standing,
  VoteBoard,
  discussing,
  discussionHint,
  discussionPlan,
  discussionProgress,
  discussionRows,
  enterKey,
} from './discussion.jsx'
import { taskDomain } from '../lib/benchmarks.mjs'
import { localScope, decide, kindName, reasonName } from '../lib/smart.mjs'
import { selectedNotes } from '../lib/memory.mjs'
import { DeliveryRating, NoteHint, useDecision, useWriteApprove } from './smart.jsx'
import { qualityVerdict } from '../lib/quality.mjs'
import { intl } from '../lib/i18n.mjs'
import React, { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import {
  ChartColumnIncreasing,
  NotebookTabs,
  Sparkles,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  CornerDownLeft,
  Crown,
  FileCheck2,
  GitBranch,
  History,
  ImagePlus,
  Info,
  ListChecks,
  MessageSquareQuote,
  MessagesSquare,
  Mic,
  Moon,
  Paperclip,
  Pause,
  Play,
  Repeat2,
  SlidersHorizontal,
  Square,
  SquarePen,
  TriangleAlert,
  Undo2,
  UsersRound,
  Vote,
  X,
} from 'lucide-react'
import { supportedImage, caps, distinctModels } from '../lib/catalog.mjs'
import {
  useOffice,
  Avatar,
  Icon,
  Tabs,
  states,
  Dot,
  Spinner,
  accent,
  dateTime,
  shortTime,
  left,
  PreviewButton,
  previousOK,
  ProofRows,
} from './common.jsx'
import { useVoice, VoiceBar } from './voice.jsx'
import { Answer, CopyText } from './answer.jsx'
import { FailureText } from './failure.jsx'
import { FormatNotice } from './response-shape.jsx'
import { JobTokens } from './token-target.jsx'
import { visibleEvents } from '../lib/response-shape.mjs'
import { draftKey, keepDraft, photoRoom, exhaustedCLI, reopenCLI, transitionChatDraft } from '../lib/drafts.mjs'
import { Route } from 'lucide-react'

const tryPrompt = 'İlk sürüm için görevleri, riskleri ve teslim kontrollerini belirleyin.'
function Welcome({ a, send, write, working }) {
  const { p, open } = useOffice()
  const demo = p.mode === 'demo'
  return (
    <div className="welcome">
      <div className="heroav">
        <Avatar a={a} size={62} mark />
      </div>
      <h2>
        {say('{name} ile başla', { name: displayModel(a, { compact: true }) })}
      </h2>
      <p>
        {p.smart
          ? tx(
              'Yönetici görevin kapsamına ve güncel kotalara göre ekibi seçer. Göndermeden önce dağılımı görebilirsin.',
            )
          : p.direct
            ? tx('Bağımsız bir sohbet aç. Ekip seçeneğiyle işi ofise dağıtabilirsin.')
            : p.rules.pair
              ? tx(
                  'Seçtiğin yönetici teslimi hazırlar. İkinci model dosyaları ve yanıtı bağımsız olarak denetler.',
                )
              : p.rules.discuss && p.rules.discussEnd === 'vote'
                ? tx(
                    'Her model kendi görüşünü bildirir, sonra birbirlerini eleştirirler. Yönetici seçenekleri yazar, her model oy verir. Hiçbir dosya değişmez. İşi seçtiğin seçenekle sen başlatırsın.',
                  )
              : p.rules.discuss
                ? tx(
                    'Her model kendi görüşünü bildirir, sonra birbirlerini eleştirirler. Yönetici tek bir plan yazar. Hiçbir dosya değişmez. İşi bu plandan sen başlatırsın.',
                  )
                : demo
                  ? tx('Ofiste bir görevin nasıl paylaşıldığını, devredildiğini ve oylamaya sunulduğunu izle.')
                  : say(
                      '{name} görevi ekibe dağıtacak. Eleştirileri, oylamayı ve teslimi buradan izleyebilirsin.',
                      { name: a.name },
                    )}
      </p>
      {demo ? (
        <>
          <button disabled={working} className="btn primary start" onClick={() => send(tx(tryPrompt), true)}>
            <Play size={15} fill="currentColor" />
            {p.direct ? tx('Sohbeti dene') : tx('Provayı başlat')}
          </button>
          <small>{tx('Örnek yanıtlar · Model çağrısı yapmaz')}</small>
        </>
      ) : (
        <div className="suggest">
          {[
            tx('Bu proje için bir geliştirme planı çıkar.'),
            tx('Seçili dosyaları incele ve hataları önceliklendir.'),
            tx('Bir HTML raporu hazırla.'),
          ].map((x) => (
            <button key={x} onClick={() => write(x)}>
              {x}
              <ArrowUpRight size={14} />
            </button>
          ))}
        </div>
      )}
      {!p.direct && p.rules.pair && (
        <div className="miniinfo">
          <button onClick={() => open('rules')}>
            <FileCheck2 size={15} />
            {tx('Üret ve denetle · 2 çağrı')}
          </button>
        </div>
      )}
      {p.smart && (
        <div className="miniinfo">
          <button onClick={() => open('rules')}>
            <Sparkles size={14} />
            {tx('Akıllı dağılım')}
          </button>
          <button onClick={() => open('memory')}>
            <NotebookTabs size={14} />
            {tx('Proje hafızası')}
          </button>
        </div>
      )}
      {!p.smart && !p.direct && !p.rules.pair && !p.rules.discuss && (
        <div className="miniinfo">
          <button onClick={() => open('rules')}>
            <GitBranch size={15} />
            {countLabel(p.rules.parts, 'kol', 'branch', 'branches')}
          </button>
          <button onClick={() => open('rules')}>
            <UsersRound size={15} />
            {countLabel(p.rules.reviewers, 'inceleyen', 'reviewer')}
          </button>
          <button onClick={() => open('rules')}>
            <Vote size={15} />
            {countLabel(p.rules.rounds, 'tur', 'round')}
          </button>
        </div>
      )}
    </div>
  )
}
const modeList = () => [
  ['smart', tx('Akıllı'), Sparkles],
  ['solo', tx('Tek model'), MessagesSquare],
  ['pair', tx('Üret + denetle'), FileCheck2],
  ['crew', tx('Ekip'), UsersRound],
  ['discuss', tx('Tartış'), MessageSquareQuote],
]
// The window's own list opens on top: every way of working stays one choice away,
// with the keyboard too, and no name is cut in any language.
function ModePick({ value, choose }) {
  const list = modeList()
  const [, name, I] = list.find(([id]) => id === value)
  return (
    <span className="modepick" title={tx('Çalışma biçimi')}>
      <I size={15} />
      <b>{name}</b>
      <ChevronDown size={14} />
      <select value={value} onChange={(e) => choose(e.target.value)} aria-label={tx('Çalışma biçimi')}>
        {list.map(([id, text]) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
      </select>
    </span>
  )
}
function dayName(at, now) {
  const day = new Date(at)
  return day.toDateString() === new Date(now).toDateString()
    ? tx('Bugün')
    : day.toLocaleDateString(intl(), { day: 'numeric', month: 'long' })
}
export function Message({ m, prior }) {
  const { s, j: current, open, choose } = useOffice()
  const j = prior ? { ...current, ...prior } : current
  const actor = (id) => j.team.find((a) => a.id === id) || s.roster.find((a) => a.id === id)
  const a = actor(m.actor)
  if (m.type === 'user')
    return (
      <div className="mine">
        <div className="saidby">
          <b>{tx('Sen')}</b>
          <time>{shortTime(m.at)}</time>
        </div>
        <div className="bubble">
          {m.text}
          {!!j.context.length && (
            <div className="attachments small">
              <Paperclip size={13} />
              {countLabel(j.context.length, 'kaynak dosya', 'source file')}
            </div>
          )}
          {!!j.attachments.length && (
            <div className="attachments">
              {j.attachments.map((f) => (
                <Thumb key={f.index} f={f} job={j} />
              ))}
            </div>
          )}
        </div>
      </div>
    )
  if (m.type === 'steer')
    return (
      <div className="mine steer">
        <div className="bubble">{m.text}</div>
        <time>
          {tx('Çalışırken eklenen talimat')} · {steerState(j, m.steer)} · {shortTime(m.at)}
        </time>
      </div>
    )
  if (m.type === 'proposal') {
    const f = j.files.find((f) => f.id === m.file)
    return f && <PreviewButton file={f} />
  }
  if (m.type === 'route') return null
  if (m.type === 'message' && ['opinion', 'ballot'].includes(m.stage)) return <Opinion m={m} />
  if (m.type === 'revision') return <RevisionLink revision={j.revisionOf} />
  if (m.type !== 'message')
    return (
      <div className={'note ' + m.type}>
        {m.type === 'handoff' ? (
          <Repeat2 size={15} />
        ) : m.type === 'sleep' ? (
          <Moon size={14} />
        ) : m.type === 'warning' ? (
          <TriangleAlert size={14} />
        ) : m.type === 'decision' ? (
          <Vote size={14} />
        ) : (
          <Info size={14} />
        )}
        <span>
          {m.type === 'sleep' && a ? displayModel(m.route || a, { compact: true }) + ' · ' : ''}
          {m.text}
          {m.until ? ' ' + dateTime(m.until) + (m.estimated ? tx(' tahmini') : '') : ''}
          <FailureText text={m.detail} />
        </span>
      </div>
    )
  const vote = m.choice && (j.tally?.rows.find((x) => x.id === m.choice)?.label || m.choice)
  return (
    <article className={'message ' + m.stage}>
      <div className="reply-heading">
        <button className="msghead" onClick={() => choose(a?.id)}>
          <Avatar a={a} size={32} />
          <b title={displayModel(m.route || a)} style={{ color: accent(a) }}>
            {displayModel(m.route || a, { compact: true })}
          </b>
          {m.to && (
            <>
              <ArrowRight size={12} />
              <b title={displayModel(actor(m.to))}>{displayModel(actor(m.to), { compact: true })}</b>
            </>
          )}
          <span>{stepTitle(m)}</span>
          <time>{shortTime(m.at)}</time>
        </button>
        <CopyText label={tx('Yanıtı kopyala')} text={m.text} />
      </div>
      {vote && (
        <div className="votechoice">
          <Vote size={14} />
          {vote}
        </div>
      )}
      {m.stage === 'joint' && <Standing />}
      <Answer text={m.text} key={s.general.ui} />
      {['chat', 'final'].includes(m.stage) && j.mode === 'live' && (
        <FormatNotice request={j.request} answer={m.text} />
      )}
      {m.stage === 'plan' && (
        <button className="planCard" onClick={() => open('details')}>
          {j.parts.map((a, i) => (
            <div key={i}>
              <span>{a.status === 'done' ? <Check size={13} /> : i + 1}</span>
              <b>{a.title}</b>
              <small>{displayModel(actor(a.agent || a.prefer), { compact: true }) || tx('Sırada')}</small>
            </div>
          ))}
        </button>
      )}
    </article>
  )
}
// docs/karar-PAO-73A.md: what a stopped chat had written. Not a delivery, so nothing to
// approve, rate or continue from here.
function Unfinished() {
  const { s, j } = useOffice()
  const u = j.unfinished
  if (!u || j.final || ['queued', 'running', 'waiting', 'stopping'].includes(j.status)) return null
  const a = j.team.find((x) => x.id === u.agent)
  if (!u.text)
    return (
      <div className="note">
        <Info size={14} />
        <span>
          {tx('Tamamlanmadı')} · {tx('Yarım kalan yanıttan metin saklanamadı.')}
        </span>
      </div>
    )
  return (
    <article className="message unfinished">
      <div className="reply-heading">
        <div className="msghead">
          <Avatar a={a} size={26} />
          <b title={displayModel(a)}>{displayModel(a, { compact: true })}</b>
          <span>{tx('Tamamlanmadı')}</span>
          <time>{shortTime(u.at)}</time>
        </div>
        <CopyText label={tx('Yanıtı kopyala')} text={u.text} />
      </div>
      <Answer text={u.text} key={s.general.ui} />
    </article>
  )
}
function RevisionLink({ revision }) {
  const { act } = useOffice()
  if (!revision) return null
  return (
    <button className="note revision" onClick={() => act('select', { job: revision.id })}>
      <History size={15} />
      <span>
        {tx('Önceki teslim')} · {revision.title}
      </span>
      <ChevronRight size={14} />
    </button>
  )
}
function Thumb({ f, job }) {
  const { safe, api, open } = useOffice(),
    [src, set] = useState('')
  const load = useEffectEvent(() => safe(() => api('preview', { kind: 'image', id: job.id, index: f.index })))
  useEffect(() => {
    let on = true
    load().then((r) => {
      if (on && r) set(r.src)
    })
    return () => {
      on = false
    }
  }, [job.id, f.index])
  return src ? (
    <button onClick={() => open('preview', { args: { kind: 'image', id: job.id, index: f.index } })}>
      <img alt={f.name} src={src} />
    </button>
  ) : (
    <Spinner size={13} />
  )
}
// docs/karar-PAO-63A.md rule 12: "given" says a step had it in its prompt, not that it obeyed.
const steerState = (j, number) =>
  number <= (j.steered || 0)
    ? tx('Adıma verildi')
    : j.qualityPending || ['review', 'done', 'cancelled'].includes(j.status)
      ? tx('Karşılanmadı')
      : tx('Sırada')
export const steerKey = (j) => 'steer|' + j.id
export function SteerBox({ close }) {
  const { j, api, safe, drafts } = useOffice()
  const key = steerKey(j)
  const [text, type] = useState(drafts.get(key)?.text || '')
  const [busy, wait] = useState(false)
  const open = canTake(j)
  const full = (j.steers?.length || 0) >= STEER_MAX
  const write = (value) => {
    type(value)
    if (value.trim()) drafts.set(key, { text: value, photos: [], names: [] })
    else drafts.delete(key)
  }
  const send = () => {
    if (busy || !open || full || !text.trim()) return
    wait(true)
    safe(async () => {
      await api('control', { id: j.id, op: 'steer', text })
      drafts.delete(key)
      close()
    }).finally(() => wait(false))
  }
  return (
    <div className="notebox steerbox">
      <textarea
        autoFocus
        maxLength={STEER_CHARS}
        rows={3}
        aria-label={tx('Çalışan işe talimat')}
        placeholder={tx('Ne değişsin ya da neye dikkat edilsin?')}
        value={text}
        disabled={busy}
        onChange={(e) => write(e.target.value)}
      />
      <small>
        {!open
          ? j.discuss
            ? tx('Bu tartışma artık talimat almıyor. Yeni bir mesajla sürdür.')
            : tx('Bu iş artık talimat almıyor. Bitince Düzeltme iste ile gönder.')
          : full
            ? j.discuss
              ? tx('Bir işe en çok 5 talimat eklenir. Kalanını yeni bir mesajla gönder.')
              : tx('Bir işe en çok 5 talimat eklenir. Kalanını Düzeltme iste ile gönder.')
            : noSpare(j)
              ? tx('Bu işte boş çağrı yok. Talimat yetişmezse uyarı görürsün ve düzeltme isteğine eklenir.')
              : tx('Çalışan adım bunu görmez, sonraki adım görür.')}
      </small>
      <div className="row">
        <small>
          {text.length} / {STEER_CHARS.toLocaleString(intl())}
        </small>
        <span className="expand" />
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => {
            // Given up on purpose: it must not come back in a revision request.
            drafts.delete(key)
            close()
          }}
        >
          {tx('Vazgeç')}
        </button>
        <button type="button" className="btn primary" disabled={busy || !open || full || !text.trim()} onClick={send}>
          {tx('Talimatı gönder')}
        </button>
      </div>
    </div>
  )
}
export function RunActions() {
  const { j, open, act, api, now, s, p, drafts } = useOffice()
  const decision = useDecision()
  const writing = useWriteApprove()
  const [steering, steer] = useState(null)
  if (!j) return null
  const spent = exhaustedCLI(j)
  const target = spent && s.roster.find((a) => a.id === j.consoleSeat)
  const retry = spent && reopenCLI(drafts, p, j, target)
  const control = (op, extra = {}) => act('control', { op, id: j.id, ...extra })
  const cancel = () =>
    open('confirm', {
      title: tx('Görev iptal edilsin mi?'),
      body: tx('Bu görev tekrar sürdürülemez. Tamamlanmış adımların kaydı korunur.'),
      warning: true,
      confirm: tx('İptal et'),
      action: () => api('control', { id: j.id, op: 'cancel' }),
    })
  const busy = ['running', 'stopping', 'queued'].includes(j.status)
  const activeNames = Object.values(j.inflight || {})
    .map((row) =>
      displayModel(
        j.team.find((a) => a.id === row.agent),
        { compact: true },
      ),
    )
    .filter(Boolean)
  if (busy)
    return (
      <>
      {steering === j.id && <SteerBox key={j.id} close={() => steer(null)} />}
      <div className={'runline' + (j.discuss ? ' talk' : '')}>
        <Spinner size={15} />
        <div className="expand">
          <b className="activeauthor" title={activeNames.join(', ')}>
            {j.status === 'running' ? jobTitle(j) : states[j.status]}
            {activeNames.length === 1 ? ' · ' + activeNames[0] : ''}
          </b>
          <small>
            {j.discuss && ['opinion', 'ballot'].includes(j.stage) ? discussionProgress(j) + ' · ' : ''}
            {say('{used} / {max} çağrı', { used: j.used, max: j.rules.maxCalls })}
            {' · '}
            {countLabel(Object.keys(j.inflight).length, 'çalışan', 'active', 'active')}
          </small>
        </div>
        <div className="runbuttons">
          {canTake(j) && steering !== j.id && (
            <button type="button" className="btn" onClick={() => steer(j.id)}>
              {tx('Talimat ekle')}
            </button>
          )}
          <Icon title={tx('Duraklat')} disabled={j.status === 'stopping'} onClick={() => control('pause')}>
            <Pause size={15} />
          </Icon>
          <Icon title={tx('İptal et')} onClick={cancel}>
            <Square size={14} />
          </Icon>
        </div>
      </div>
      </>
    )
  if (['waiting', 'paused', 'planReview', 'blocked', 'limit'].includes(j.status))
    return (
      <div className="blockedbar">
        <div className="row">
          <b>{spent && s.cliReplacement ? tx('Önceki deneme') : states[j.status]}</b>
          <span className="expand" />
          <Icon title={tx('İptal et')} onClick={cancel}>
            <X size={15} />
          </Icon>
        </div>
        {j.wake ? (
          <small>
            {tx('Uyanış · ')}
            {dateTime(j.wake)} · {left(j.wake, now)}
          </small>
        ) : (
          j.problem && <small>{j.problem}</small>
        )}
        <div className="row">
          {spent && s.cliReplacement ? (
            <button className="btn primary" onClick={() => act('select', { job: s.cliReplacement })}>
              <Repeat2 size={14} />
              {tx('Yeni denemeyi aç')}
            </button>
          ) : spent ? (
            retry ? (
              <button
                className="btn primary"
                onClick={() => {
                  if (reopenCLI(drafts, p, j, target, true))
                    open('person', { id: j.consoleSeat, composeFor: j.id })
                }}
              >
                <Repeat2 size={14} />
                {retry === 'existing' ? tx('Kayıtlı taslağı aç') : tx('İsteği yeniden düzenle')}
              </button>
            ) : (
              <small>{tx('Aynı modeli ve çalışma modunu seçerek yeni bir CLI mesajı yazabilirsin.')}</small>
            )
          ) : (
            <button
              className="btn primary"
              onClick={() => open(j.status === 'planReview' ? 'plan' : 'resume')}
            >
              <Play size={14} />
              {j.status === 'planReview' ? tx('Planı incele') : tx('Devam et')}
            </button>
          )}
          {j.status !== 'planReview' && (
            <button className="btn" onClick={() => open('limits')}>
              {tx('Limitler')}
            </button>
          )}
          <UndoJob />
        </div>
      </div>
    )
  // The plan has its own card at its end; there are no files to undo.
  if (j.discuss) return null
  if (!previousOK(j) || j.direct) return <UndoJob />
  const verdict = qualityVerdict(j)
  const late = missed(j).length > 0
  const warning = (verdict && verdict !== 'pass') || testWarning(j) || late
  const held = testHeld(j)
  const revise = verdict === 'revise' || held || late
  const write = !revise && !warning && writing.files.length > 0
  return (
    <>
      <button className="proof" title={tx('Teslimi incele')} onClick={() => open('delivery')}>
        <ProofRows j={j} />
      </button>
      {held && (
        <button className="auditstrip held" onClick={() => open('delivery')}>
          <TriangleAlert size={14} />
          {tx('Yerel test geçmedi. Teslim hazır değil.')}
        </button>
      )}
      {late && (
        <button className="auditstrip held" onClick={() => open('delivery')}>
          <TriangleAlert size={14} />
          {tx('Bir talimat bu işe yetişmedi.')}
        </button>
      )}
      {decision.preview}
      <div className={write ? 'deliver writes' : 'deliver'}>
        <button className="btn" onClick={() => open('delivery')}>
          <FileCheck2 size={15} />
          {tx('Teslimi incele')}
          {j.files.length ? ' · ' + j.files.length : ''}
        </button>
        {write && (
          <button
            className="btn"
            title={tx('Dosyalar öneri olarak kalır, proje klasörüne yazılmaz.')}
            onClick={() => control('accept', decision.fields)}
          >
            {tx('Yalnız onayla')}
          </button>
        )}
        {write ? (
          <button className="btn primary" onClick={() => writing.ask(writing.files.map((f) => f.id))}>
            <Check size={15} />
            {tx('Dosyaları yaz ve onayla')} · {writing.files.length}
          </button>
        ) : j.status === 'review' ? (
          <button
            className="btn primary"
            onClick={() =>
              revise
                ? open('revision')
                : warning
                  ? open('delivery')
                  : control('accept', decision.fields)
            }
          >
            <Check size={15} />
            {revise
              ? tx('Düzeltme iste')
              : warning
                ? tx('Kontrolü gör')
                : decision.remember
                  ? tx('Onayla ve kaydet')
                  : tx('Onayla')}
          </button>
        ) : (
          <button className="btn" onClick={() => control('reopen')}>
            {tx('Yeniden aç')}
          </button>
        )}
        <UndoJob />
      </div>
    </>
  )
}
const undoReasons = {
  between: 'iki yazım arasında başkası değiştirdi',
  changed: 'sonradan değişti',
  unreadable: 'okunamadı',
  unsaved: 'ilk hâli saklanamamıştı',
}
// docs/karar-PAO-59A.md: everything this job wrote, taken back in one step.
export function UndoJob() {
  const { j, p, s, open, api, safe, toast } = useOffice()
  if (
    j?.mode !== 'live' ||
    !p.dir ||
    !['review', 'done', 'blocked', 'cancelled'].includes(j.status) ||
    !j.files.some((f) => f.applied)
  )
    return null
  const ask = () =>
    safe(async () => {
      const plan = await api('undoList', { id: j.id })
      const rest = plan.blocked.map((f) => f.name + ' · ' + tx(undoReasons[f.reason])).join('\n')
      if (!plan.files.length) throw new Error(tx('Geri alınabilecek dosya yok.') + (rest ? '\n' + rest : ''))
      open('confirm', {
        title: tx('Bu işin bütün değişiklikleri geri alınsın mı?'),
        warning: !!(rest || plan.unrecorded),
        body: (
          <>
            {tx('Dosyalar bu işten önceki hâline döner.')}
            <p>{p.dir}</p>
            <p>
              {plan.files
                .map((f) => f.name + ' · ' + tx(f.act === 'delete' ? 'silinecek, bu iş oluşturmuştu' : 'eski hâline dönecek'))
                .join('\n')}
            </p>
            {rest && (
              <p>
                {tx('Bunlara dokunulmayacak:')}
                {'\n' + rest}
              </p>
            )}
            {plan.unrecorded && <p>{tx('Bu işin bazı değişiklikleri kaydedilememişti. Onlar geri alınamaz.')}</p>}
          </>
        ),
        confirm: tx('Geri al'),
        action: async () => {
          await api('undoJob', { id: j.id, names: plan.files.map((f) => f.name) })
          toast(tx('Değişiklikler geri alındı.'))
        },
      })
    })
  return (
    <button className="btn" disabled={s.testing} onClick={ask}>
      <Undo2 size={14} />
      {tx('Değişiklikleri geri al')}
    </button>
  )
}
const photoData = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve({ name: file.name, data: reader.result })
    reader.onerror = () => reject(new Error(tx('Görsel açılamadı.')))
    reader.readAsDataURL(file)
  })
export function Chat() {
  const { s, p, j, now, open, close, api, act, safe, go, drafts, tab, analyze } = useOffice()
  const draft = useRef(null),
    pics = useRef(null),
    stream = useRef(null),
    stick = useRef(true)
  const [older, setOlder] = useState({ rows: [], more: s.moreHistory })
  const [loadingPast, setLoadingPast] = useState(false)
  const anchor = useRef(null)
  const currentJobId = useRef(j?.id || null)
  const past = older.rows.concat(s.history || [])
  const fetchOlder = async () => {
    if (loadingPast || !past.length || !j) return
    const target = j.id
    setLoadingPast(true)
    const result = await act('olderChat', { id: target, before: past[0].id })
    if (currentJobId.current !== target) return
    if (result && stream.current) {
      anchor.current = stream.current.scrollHeight - stream.current.scrollTop
      stick.current = false
      setOlder({ rows: result.rows.concat(older.rows), more: result.more })
    }
    setLoadingPast(false)
  }
  useLayoutEffect(() => {
    if (stream.current && anchor.current !== null) {
      stream.current.scrollTop = stream.current.scrollHeight - anchor.current
      anchor.current = null
    }
  }, [older])
  const key = draftKey(p.id, j?.id)
  const initial = drafts.get(key) || {}
  const [text, write] = useState(initial.text || ''),
    [photos, setPhoto] = useState(initial.photos || []),
    [names, setNames] = useState(initial.names || []),
    [working, setWorking] = useState(false),
    [skipNotes, skip] = useState(!!initial.skipNotes)
  // Part of the draft: it must never switch itself off under unsent text.
  const [only, setOnly] = useState(!!initial.answerOnly)
  const [check, setCheck] = useState(!!initial.secondCheck)
  const [linked, link] = useState(initial.linked !== false),
    [loading, load] = useState(false)
  const sending = useRef(false),
    reading = useRef(false),
    committedKey = useRef(key),
    synced = useRef(true)
  useLayoutEffect(() => {
    if (committedKey.current === key) return
    const prev = committedKey.current
    committedKey.current = key
    currentJobId.current = j?.id || null
    synced.current = false
    setOlder({ rows: [], more: s.moreHistory })
    setLoadingPast(false)
    anchor.current = null
    const next = transitionChatDraft(drafts, prev, key, { text, photos, names, linked, skipNotes, answerOnly: only, secondCheck: check }, j)
    if (next) {
      write(next.text)
      setPhoto(next.photos)
      setNames(next.names)
      link(next.linked)
      skip(next.skipNotes)
      setOnly(!!next.answerOnly)
      setCheck(!!next.secondCheck)
    }
  }, [key])
  useEffect(() => {
    if (!synced.current) {
      synced.current = true
      return
    }
    keepDraft(drafts, key, { text, photos, names, linked, skipNotes, answerOnly: only, secondCheck: check })
  }, [drafts, key, text, photos, names, linked, skipNotes, only, check])
  const [bottom, showBottom] = useState(false),
    [drop, drag] = useState(false)
  const demo = p.mode === 'demo'
  const a = s.roster.find((a) => a.id === p.boss)
  const voice = useVoice((t) => {
    write((x) => (x ? x.trimEnd() + ' ' : '') + t)
    draft.current?.focus()
  })
  const scroll = () => {
    if (stream.current) stream.current.scrollTop = stream.current.scrollHeight
    stick.current = true
    showBottom(false)
  }
  useEffect(() => {
    scroll()
  }, [j?.id])
  useEffect(() => {
    if (stick.current) scroll()
  }, [j?.events.length, j?.status])
  useEffect(() => {
    if (draft.current) {
      draft.current.style.height = 'auto'
      draft.current.style.height = Math.min(158, draft.current.scrollHeight) + 'px'
    }
  }, [text])
  const pickPhotos = (files) =>
    safe(async () => {
      if (reading.current || sending.current) return
      const list = Array.from(files).filter((f) => f.type.startsWith('image/'))
      if (!list.length) throw Error(tx('PNG, JPEG veya WebP seç.'))
      if (list.length + photos.length > 4) throw Error(tx('En fazla dört görsel seçebilirsin.'))
      if (
        list.some(
          (f) => !['image/png', 'image/jpeg', 'image/webp'].includes(f.type) || f.size > caps.photoBytes,
        )
      )
        throw Error(tx('PNG, JPEG, WebP · Görsel başına en fazla 4 MB.'))
      if (!photoRoom(drafts, key, photos, list))
        throw Error(
          tx('Taslak görselleri için ayrılan alan doldu. Diğer taslaklardaki görselleri kaldır veya gönder.'),
        )
      reading.current = true
      load(true)
      try {
        const results = await Promise.all(list.map(photoData))
        setPhoto((x) => [...x, ...results])
      } finally {
        reading.current = false
        load(false)
      }
    })
  const members = s.roster.filter((a) => p.members.includes(a.id))
  // PAO-69A: a discussion only reads, so the write switch has no meaning there.
  const talk = discussing(p) ? discussionPlan(p, members) : null
  const answerOnly = !demo && !!p.dir && only && !talk
  // PAO-74A: this one message as a pair, 2 calls. Left on with too few models it stays on
  // and the office refuses: a message meant to be checked is never sent unchecked.
  // A CLI conversation has no button of its own, but an inbox job can open one under a draft
  // that already carries the choice; that choice stays visible and stays in force.
  const canCheck = p.direct && !demo && (!j?.consoleSeat || check)
  const second = canCheck && check
  const twoModels = distinctModels(members) > 1
  const checkLabel = tx('İkinci model denetlesin') + (second ? ' · ' + countLabel(2, 'çağrı', 'call') : '')
  const tooFew = !!talk && talk.voices < 2
  const consent = useRef(null)
  async function send(txt, example = false) {
    if (sending.current || reading.current || working || voice.rec || tooFew) return
    if (!txt.trim() && !photos.length) return
    const request = txt.trim() || tx('Ekli görselleri inceleyip bulguları ve önerileri paylaş.')
    const prev =
      linked && previousOK(j) && !j.consoleSeat && p.rules.includeContext && j.mode === p.mode ? j.id : null
    sending.current = true
    setWorking(true)
    await safe(async () => {
      await api('run', {
        request,
        photos: example ? [] : photos,
        names: example ? [] : names,
        parent: prev,
        useNotes: !example && !demo && !skipNotes && !!matches.length,
        suggestNote: !example && !demo && !skipNotes && !!s.memory?.enabled,
        previewNotes: matches.map((n) => n.id),
        memoryVersion: s.memory?.version,
        rehearseLimit: demo,
        answerOnly: !example && answerOnly,
        secondCheck: !example && second,
        // The number is on the button; the office refuses any other one.
        ...(talk?.consent ? { callsOK: talk.calls } : {}),
      })
      if (!example) {
        drafts.delete(key)
        write('')
        setPhoto([])
        setNames([])
        setOnly(false)
        setCheck(false)
        skip(false)
      }
      stick.current = true
      if (tab !== 'analytics') go('office')
    })
    sending.current = false
    setWorking(false)
  }
  const goLive = (m) => act('project', { mode: m })
  const query =
    text.trim() || (photos.length ? tx('Ekli görselleri inceleyip bulguları ve önerileri paylaş.') : '')
  const scope = p.smart ? localScope(query, { files: names.length, images: photos.length }) : undefined
  const selection =
    scope &&
    decide(
      p,
      p.rules,
      members,
      scope,
      demo ? undefined : distinctModels(members.filter((a) => s.limits[a.id]?.ready)),
    ).smart
  const matches = !demo && query ? selectedNotes(s.memory, p.id, query, names) : []
  const forecast = () =>
    open('forecast', {
      photos: photos.length,
      scope,
      request: query,
      sources: names.length,
      follows: !!(linked && parent),
      secondCheck: second,
      blank: !query,
      code: taskDomain({ request: query }, { stage: 'branch' }) === 'code',
    })
  const available = p.members.filter((id) => s.limits[id]?.ready).length
  const attach = () =>
    open('sources', {
      selected: names,
      done: (v) => {
        setNames(v)
        close()
      },
    })
  const parent = previousOK(j) && !j.consoleSeat && p.rules.includeContext && j.mode === p.mode
  return (
    <aside
      className={'chat ' + (drop ? 'drag' : '')}
      data-drop={tx('Görselleri buraya bırak')}
      onDragOver={(e) => {
        e.preventDefault()
        drag(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) drag(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        drag(false)
        pickPhotos(e.dataTransfer.files)
      }}
    >
      <div className="chathead">
        <div className="row split">
          <button
            className="boss"
            title={p.direct ? tx('Modeli seç') : tx('Yönetici seç')}
            onClick={() => open('boss')}
          >
            <Avatar a={a} size={38} />
            <span className="bossname">
              <b title={displayModel(a)}>
                <span>{displayModel(a, { compact: true })}</span>
                {!p.direct && <Crown size={13} />}
                <ChevronDown size={14} />
              </b>
              <small>{(p.direct ? tx('Tek model') : tx('Yönetici')) + ' · ' + hostLabel(a.pool)}</small>
            </span>
          </button>
          <div className="row">
            <Icon
              title={tx('Proje hafızası') + ' · Ctrl+6'}
              onClick={() => open('memory', { matches: matches.map((n) => n.id) })}
              active={!!matches.length && !skipNotes}
            >
              <NotebookTabs size={16} />
            </Icon>
            <Icon title={j ? tx('Bu görevi analizde aç') : tx('Analiz')} onClick={() => analyze(j)}>
              <ChartColumnIncreasing size={17} />
            </Icon>
            <Icon title={tx('Görev ayrıntıları')} disabled={!j} onClick={() => open('details')}>
              <ListChecks size={17} />
            </Icon>
            <Icon
              title={tx('Yeni sohbet')}
              onClick={() => {
                if (j) act('select', { job: null })
                else draft.current?.focus()
              }}
            >
              <SquarePen size={16} />
            </Icon>
          </div>
        </div>
      </div>
      {talk && (
        <button className={'discusshint' + (tooFew ? ' short' : '')} onClick={() => open('rules')} title={tx('Çalışma kuralları')}>
          {discussionHint(talk)}
        </button>
      )}
      {!demo && (
        <button className="livehint" onClick={forecast} title={tx('Canlı dağılım tahmini')}>
          <Dot status={available ? 'ok' : 'sleep'} />
          {selection && query ? (
            <span className="routehint" title={selection.reasons.map(reasonName).join(' · ')}>
              {kindName(selection.kind)}
              {selection.plannedParts > 0
                ? ' · ' + countLabel(selection.plannedParts, 'kol', 'branch', 'branches')
                : ''}{' '}
              · {countLabel(selection.expected, 'çağrı', 'call')} · {tx('Dağılımı gör')}
            </span>
          ) : second ? (
            <span className="routehint">
              {tx('Üret ve denetle · 2 çağrı')} · {tx('Dağılımı gör')}
            </span>
          ) : (
            <>
              {tx('Canlı')} · {available}/{p.members.length} {tx('uygun')} · {tx('Dağılımı gör')}
            </>
          )}
          <ChevronRight size={14} />
        </button>
      )}
      {j && (
        <div className="runhead">
          <button onClick={() => open('details')}>
            <span className={'runmode ' + j.mode}>
              {j.mode === 'demo' ? tx('Prova') : tx('Canlı')}
              {j.smart
                ? ' · ' + kindName(j.smart.kind)
                : !j.direct && j.rules.pair
                  ? ' · ' + tx('Üret + denetle')
                  : j.discuss
                    ? ' · ' + tx('Tartışma')
                    : j.consoleSeat
                      ? ' · CLI'
                      : ''}
            </span>
            {j.via === 'inbox' && (
              <span className="runmode inbox" title={j.from || ''}>
                {tx('Gelen kutusu')}
                {j.from ? ' · ' + j.from : ''}
              </span>
            )}
            <b title={j.title}>{j.title}</b>
            <ChevronRight size={14} />
          </button>
        </div>
      )}
      <div className="threadwrap">
        <div
          className="thread scroll"
          ref={stream}
          onScroll={(e) => {
            const el = e.currentTarget
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 110
            showBottom(!stick.current)
          }}
        >
          {!j ? (
            <Welcome a={a} send={send} write={write} working={working || !!voice.rec} />
          ) : (
            <>
              <div className="daymark">{dayName(past[0]?.created || j.created, now)}</div>
              {older.more && (
                <button className="btn older-turns" disabled={loadingPast} onClick={fetchOlder}>
                  {loadingPast ? <Spinner size={14} /> : <History size={14} />}
                  {tx('Daha eski mesajları göster')}
                </button>
              )}
              {past.map((h) => (
                <React.Fragment key={h.id}>
                  <Message prior={h} m={{ type: 'user', text: h.request, at: h.created }} />
                  <Message
                    prior={h}
                    m={{ type: 'message', stage: 'chat', actor: h.agent, text: h.answer, at: h.at }}
                  />
                  {h.files?.map((f) => (
                    <PreviewButton key={f.id} file={f} jobId={h.id} />
                  ))}
                </React.Fragment>
              ))}
              {!!j.parent && !(s.planGone && j.parent === j.basePlan?.id) && !s.history?.length && (
                <button className="link" onClick={() => act('select', { job: j.parent })}>
                  <History size={13} />
                  {tx('Önceki teslim')}
                </button>
              )}
              {discussionRows(visibleEvents(j), j).map((row) =>
                row.event ? (
                  <React.Fragment key={row.event.id}>
                    <Message m={row.event} />
                    {row.event.type === 'user' && <BasePlanLink plan={j.basePlan} />}
                  </React.Fragment>
                ) : row.absent ? (
                  <AbsentLine key={'absent-' + row.absent[0].round} rows={row.absent} />
                ) : (
                  <RoundLine key={'round-' + row.round} round={row.round} />
                ),
              )}
              <Unfinished />
              <DeliveryRating />
              {j.final?.vote && (
                <>
                  <VoteBoard />
                  <Standing />
                </>
              )}
              {j.discuss && previousOK(j) && <PlanActions />}
            </>
          )}
        </div>
        {bottom && (
          <Icon className="float latest" title={tx('En son mesaja git')} onClick={scroll}>
            <ArrowDown size={17} />
          </Icon>
        )}
      </div>
      <JobTokens />
      <RunActions />
      <div className="compose">
        <NoteHint matches={matches} skipNotes={skipNotes} skip={skip} />
        <div className="choices">
          {parent && (
            <button
              className="parent"
              aria-pressed={linked}
              onClick={() => link(!linked)}
              title={linked ? tx('Önceki konuşmayı bu mesaja ekleme') : tx('Önceki konuşmayı ekle')}
            >
              <CornerDownLeft size={12} />
              {linked
                ? j.direct
                  ? tx('Sohbeti sürdür')
                  : tx('Önceki teslimle devam et')
                : tx('Bağımsız mesaj · Önceki konuşmayı ekle')}
              {linked && <X size={12} />}
            </button>
          )}
          {canCheck && (
            <button
              className="parent check"
              aria-pressed={second}
              disabled={!twoModels && !second}
              onClick={() => setCheck(!check)}
              aria-label={checkLabel}
              title={
                twoModels
                  ? tx('Açıkken seçtiğin model yanıtlar, farklı bir model denetler. İki çağrı yapar ve sonuç onayını bekler. Yalnız bu mesaj için geçerlidir.')
                  : tx('İkinci denetim için ekibe farklı bir model ekle.')
              }
            >
              <ListChecks size={12} />
              <span className="checkname">{tx('İkinci model denetlesin')}</span>
              {second && <span className="checkprice">{countLabel(2, 'çağrı', 'call')}</span>}
              {second && <span className="checkshort">2</span>}
              {second && <X size={12} />}
            </button>
          )}
          {!demo && !!p.dir && !talk && (
            <button
              className="parent"
              aria-pressed={answerOnly}
              onClick={() => setOnly(!only)}
              title={tx('Açıkken bu görevde kimse projeye yazmaz. Dosyalar yanıtta öneri olarak gelir. Var olan bir dosya değişecekse onu kaynak olarak ekle.')}
            >
              <FileCheck2 size={12} />
              {answerOnly ? tx('Projeye yazma, yanıtta ver') : tx('Çalışanların erişim ayarı geçerli')}
              {answerOnly && <X size={12} />}
            </button>
          )}
        </div>
        <div className="row split modes">
          <ModePick
            value={p.smart ? 'smart' : p.direct ? 'solo' : p.rules.pair ? 'pair' : talk ? 'discuss' : 'crew'}
            choose={(v) =>
              act('project', {
                direct: v === 'solo',
                smart: v === 'smart',
                rules: { pair: v === 'pair', discuss: v === 'discuss' },
              })
            }
          />
          <Tabs
            className={demo ? 'demo' : 'live'}
            tabs={[
              ['demo', tx('Prova')],
              ['live', tx('Canlı')],
            ]}
            value={p.mode}
            onChange={goLive}
          />
        </div>
        <div className="box">
          {(photos.length > 0 || names.length > 0) && (
            <div className="attachlist">
              {photos.map((img, i) => (
                <button
                  key={i}
                  title={tx('Görseli çıkar')}
                  onClick={() => setPhoto(photos.filter((_, k) => i !== k))}
                >
                  <img src={img.data} />
                  <X size={11} />
                </button>
              ))}
              {!!names.length && (
                <button onClick={attach}>
                  <Paperclip size={12} />
                  {countLabel(names.length, 'dosya', 'file')}
                </button>
              )}
            </div>
          )}
          {!!photos.length && !supportedImage(a) && (
            <small className="warn">
              {tx('Görseller için görsel destekli yönetici seçebilir veya otomatik devri kullanabilirsin.')}
            </small>
          )}
          {voice.rec ? (
            <VoiceBar voice={voice} />
          ) : (
            <textarea
              ref={draft}
              aria-label={tx('Görevini yaz')}
              placeholder={
                p.direct
                  ? tx('Sohbete bir mesaj yaz…')
                  : talk
                    ? tx('Ekibin tartışacağı konuyu yaz…')
                    : demo
                      ? tx('Prova için bir görev yaz…')
                      : say('{name} için bir görev yaz…', { name: a.name })
              }
              rows={2}
              maxLength={10000}
              value={text}
              onChange={(e) => write(e.target.value)}
              disabled={working}
              onPaste={(e) => {
                if (e.clipboardData.files?.length) {
                  e.preventDefault()
                  pickPhotos(e.clipboardData.files)
                }
              }}
              onKeyDown={(e) => {
                const press = enterKey(e, talk)
                if (press) e.preventDefault()
                if (press === 'send') send(text)
                else if (press) consent.current?.focus()
              }}
            />
          )}
          <input
            hidden
            ref={pics}
            type="file"
            multiple
            accept="image/png,image/webp,image/jpeg"
            onChange={(e) => {
              pickPhotos(e.target.files)
              e.target.value = ''
            }}
          />
          <div className={'row composebar' + (talk?.consent ? ' consent' : '')}>
            <Icon
              title={tx('Görsel ekle')}
              disabled={loading || working}
              onClick={() => pics.current.click()}
            >
              {loading ? <Spinner /> : <ImagePlus size={18} />}
            </Icon>
            {p.kind !== 'chat' && (
              <Icon title={tx('Projeden kaynak ekle')} onClick={p.dir ? attach : () => open('add')}>
                <Paperclip size={17} />
              </Icon>
            )}
            <Icon title={tx('Çalışma kuralları')} onClick={() => open('rules')}>
              <SlidersHorizontal size={17} />
            </Icon>
            <Icon title={tx('Canlı dağılım tahmini')} onClick={forecast}>
              <Route size={17} />
            </Icon>
            <div className="expand" />
            <Icon
              title={
                s.voice === 'unavailable'
                  ? tx('Yerel ses modeli bulunamadı')
                  : tx('Konuşarak yaz · ') + s.general.language
              }
              disabled={!!voice.rec || s.voice === 'unavailable'}
              onClick={voice.start}
            >
              <Mic size={18} />
            </Icon>
            <Icon
              ref={consent}
              className={'send' + (talk?.consent ? ' wide' : '')}
              // The Enter that led here must be released first; holding it is not a yes.
              onKeyDown={(e) => e.repeat && e.preventDefault()}
              disabled={tooFew || working || loading || !!voice.rec || (!text.trim() && !photos.length)}
              title={tooFew ? tx('Tartışma için en az iki farklı model seç.') : talk?.consent ? say('{n} çağrıyla başlat', { n: talk.calls }) : p.direct ? tx('Mesajı gönder') + (second ? ' · ' + tx('Üret ve denetle · 2 çağrı') : '') : demo ? tx('Provayı gönder') : tx('Canlı görevi gönder')}
              onClick={() => send(text)}
            >
              {working ? <Spinner /> : <ArrowUp size={19} strokeWidth={2.5} />}
              {talk?.consent && say('{n} çağrıyla başlat', { n: talk.calls })}
            </Icon>
          </div>
        </div>
        <div className="helper">
          {demo
            ? tx('Prova · Hesap kullanmaz')
            : selection
              ? query
                ? tx('Tavan') + ' · ' + countLabel(selection.ceiling, 'çağrı', 'call')
                : tx('Akıllı dağılım')
              : p.direct && !second
                ? tx('Sohbet')
                : second || p.rules.pair
                  ? tx('Üret ve denetle · 2 çağrı')
                  : talk
                    ? tx('Tartışma')
                    : say('{n} çağrı sınırı', { n: p.rules.maxCalls })}
          <span>{tx('Shift + Enter · Yeni satır')}</span>
        </div>
      </div>
    </aside>
  )
}
