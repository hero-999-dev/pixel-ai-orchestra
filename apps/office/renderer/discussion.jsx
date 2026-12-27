import { useState } from 'react'
import { ArrowUpRight, Check, ChevronDown, ChevronRight, MessagesSquare, Play, TriangleAlert, UserX } from 'lucide-react'
import { tx, say, countLabel } from '../lib/i18n.mjs'
import { distinctModels, estimateCalls } from '../lib/catalog.mjs'
import { planStamp, stanceNames, voiceRoute } from '../lib/discuss.mjs'
import { displayModel } from '../lib/model-labels.mjs'
import { useOffice, Avatar, accent, shortTime, Spinner } from './common.jsx'
import { Answer, CopyText } from './answer.jsx'
import './discussion.css'

// docs/karar-PAO-69A.md. What the owner sees of a team discussion: who said what, who
// agrees, what stayed open, the plan and one button that starts the work.
export const discussing = (p) => !p.direct && !p.smart && p.rules.discuss === true
export function discussionPlan(p, members) {
  const voices = distinctModels(members)
  const calls = estimateCalls(p.rules, false, voices)
  // Rule 3: more calls than the project allows only with the owner's yes to this number.
  return { voices, rounds: p.rules.discussRounds, calls, consent: calls > p.rules.maxCalls }
}
export const discussionHint = ({ voices, rounds, calls }) =>
  voices < 2
    ? tx('Tartışma için en az iki farklı model seç.')
    : [
        countLabel(voices, 'ses', 'voice'),
        countLabel(rounds, 'tur', 'round'),
        say('en fazla {calls}', { calls: countLabel(calls, 'çağrı', 'call') }),
        tx('dosya değişmez'),
      ].join(' · ')
// What Enter does in the message box. Rule 3: a number above the project limit is agreed
// to on the button that shows it, never by the key that ends a message.
export function enterKey(e, talk) {
  if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent?.isComposing) return null
  return talk?.consent ? 'button' : 'send'
}
export const roundText = (done, total, round) => say('{k}/{n} ses · {r}. tur', { k: done, n: total, r: round })
const opinionsOf = (j) => j.events.filter((m) => m.type === 'message' && m.stage === 'opinion')
export function discussionProgress(j) {
  const round = j.discuss.round || 1
  const done = new Set(opinionsOf(j).filter((m) => m.round === round).map((m) => m.voice))
  return roundText(done.size, j.discuss.voices.length, round)
}
// One divider before each round and one line for the voices that stayed silent in it.
export function discussionRows(events, j) {
  if (!j.discuss) return events.map((event) => ({ event }))
  const silent = j.discuss.absent
  const spoken = events.filter((m) => m.type === 'message' && m.stage === 'opinion')
  const rounds = [...new Set([...spoken, ...silent].map((m) => m.round))].sort((a, b) => a - b)
  const rows = []
  const shown = new Set()
  const divide = (round) => {
    if (shown.has(round)) return
    shown.add(round)
    rows.push({ round })
  }
  const left = new Map(rounds.map((r) => [r, spoken.filter((m) => m.round === r).length]))
  const close = (round) => {
    if (!left.has(round)) return
    left.delete(round)
    const gone = silent.filter((a) => a.round === round)
    if (!gone.length) return
    divide(round)
    rows.push({ absent: gone })
  }
  const closeBefore = (round) => {
    for (const r of [...left.keys()]) if (r < round) close(r)
  }
  for (const event of events) {
    // A failed call of a voice: the line of the absent voices names it and gives the reason.
    if (event.stage === 'opinion' && ['warning', 'sleep'].includes(event.type)) continue
    const said = event.type === 'message' && event.stage === 'opinion'
    if (said) {
      closeBefore(event.round)
      divide(event.round)
    } else if (event.type === 'message' && event.stage === 'joint') closeBefore(Infinity)
    rows.push({ event })
    if (said) {
      left.set(event.round, left.get(event.round) - 1)
      if (!left.get(event.round)) close(event.round)
    }
  }
  closeBefore(Infinity)
  return rows
}
const seatOf = (j, id) => j.team.find((a) => a.id === id)
// The seat that really spoke, otherwise the first seat of that model.
function voiceSeat(j, id) {
  const said = opinionsOf(j).findLast((m) => m.voice === id)
  return said?.route || voiceRoute(j, id, said?.actor)
}
const voiceName = (j, id) => displayModel(voiceSeat(j, id), { compact: true }) || id

export function RoundLine({ round }) {
  const { j } = useOffice()
  const n = new Set(opinionsOf(j).filter((m) => m.round === round).map((m) => m.voice)).size
  return (
    <div className="roundline">
      <b>{say('{n}. tur', { n: round })}</b>
      <span>{round === 1 ? tx('bağımsız görüşler') : tx('karşılıklı eleştiri')}</span>
      <small>
        {n}/{j.discuss.voices.length}
      </small>
    </div>
  )
}
export function AbsentLine({ rows }) {
  const { j } = useOffice()
  return (
    <div className="note absent">
      <UserX size={14} />
      <span>
        {tx('Katılmadı')}: {rows.map((a) => voiceName(j, a.voice) + (a.reason ? ' (' + a.reason + ')' : '')).join(', ')}
      </span>
    </div>
  )
}
export function Stance({ value }) {
  return value ? <span className={'stance ' + value}>{stanceNames[value]}</span> : null
}
export function Opinion({ m }) {
  const { s, j } = useOffice()
  const [open, expand] = useState(false)
  const a = seatOf(j, m.actor) || s.roster.find((x) => x.id === m.actor)
  return (
    <article className={'opinion ' + (open ? 'open' : '')}>
      <button type="button" className="opinion-head" aria-expanded={open} onClick={() => expand(!open)}>
        <Avatar a={a} size={24} />
        <span className="opinion-text">
          <span className="opinion-name">
            <b title={displayModel(m.route || a)} style={{ color: accent(a) }}>
              {displayModel(m.route || a, { compact: true })}
            </b>
            <Stance value={m.stance} />
            {m.unread && (
              <span className="stance unread" title={tx('Bu görüş proje dosyaları açılmadan yazıldı.')}>
                {tx('Dosya açmadı')}
              </span>
            )}
          </span>
          {/* A one-sentence opinion is not shown twice when it is opened. */}
          {!(open && m.text === m.summary) && <span className="opinion-summary">{m.summary || m.short}</span>}
        </span>
        <ChevronDown size={15} />
      </button>
      {open && (
        <div className="opinion-body">
          {m.changed && (
            <p className="opinion-changed">
              <b>{tx('Fikrini değiştirdi')}</b> · {m.changed}
            </p>
          )}
          <Answer text={m.text} key={s.general.ui} />
          {!!m.objections?.length && (
            <>
              <b className="opinion-label">{tx('İtirazları')}</b>
              <ul>
                {m.objections.map((o, i) => (
                  <li key={i}>
                    {o.to && <b>{voiceName(j, o.to)}: </b>}
                    {o.text}
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="opinion-foot">
            <small>
              {m.voice} · {shortTime(m.at)}
            </small>
            <CopyText label={tx('Yanıtı kopyala')} text={m.text} />
          </div>
        </div>
      )}
    </article>
  )
}
// Where everybody stood at the end. A voice that never judged the others has no stance,
// and a position from an earlier round says so.
export function Standing() {
  const { j } = useOffice()
  if (!j.final) return null
  const last = new Map(opinionsOf(j).map((m) => [m.voice, m]))
  const group = (stance) => [...last.values()].filter((m) => m.stance === stance)
  const open = j.final.disagreements?.length || 0
  const name = (id) => {
    const round = last.get(id)?.round
    return voiceName(j, id) + (round && round < j.discuss.round ? ' (' + say('{n}. tur', { n: round }) + ')' : '')
  }
  const none = j.discuss.voices.filter((v) => !last.get(v.id)?.stance)
  return (
    <div className="standing">
      {['agree', 'partly', 'disagree'].map((stance) => {
        const rows = group(stance)
        if (!rows.length) return null
        return (
          <div key={stance}>
            <Stance value={stance} />
            <b>{rows.length}</b>
            <span>{rows.map((m) => name(m.voice)).join(', ')}</span>
          </div>
        )
      })}
      {!!none.length && (
        <div key="none">
          <span className="stance none">{tx('Tavır bildirmedi')}</span>
          <b>{none.length}</b>
          <span>{none.map((v) => name(v.id)).join(', ')}</span>
        </div>
      )}
      <div className={open ? 'open' : 'closed'}>
        {open ? <TriangleAlert size={13} /> : <Check size={13} />}
        <span>
          {open
            ? countLabel(open, 'açık görüş ayrılığı', 'open disagreement')
            : tx('Açık görüş ayrılığı kalmadı')}
        </span>
      </div>
    </div>
  )
}
export function BasePlanLink({ plan }) {
  const { s, act } = useOffice()
  // A revision only carries the plan on; its own link leads to the job it corrects.
  if (!plan || plan.inherited) return null
  const text = (
    <>
      <MessagesSquare size={15} />
      <span>
        {tx('Ekibin ortak planından başladı')} · {plan.title}
      </span>
    </>
  )
  // The discussion may be deleted later. Then there is nothing left to open.
  if (s.planGone) return <div className="note">{text}</div>
  return (
    <button className="note revision" onClick={() => act('select', { job: plan.id })}>
      {text}
      <ChevronRight size={14} />
    </button>
  )
}
const planKey = (id) => 'plan|' + id
// Rule 10. Starting is one press; the way of working applies to that one job only.
export function PlanActions() {
  const { j } = useOffice()
  return <PlanStart key={j.id} />
}
function PlanStart() {
  const { j, p, act, api, safe, go, tab, drafts } = useOffice()
  const [mode, choose] = useState('smart')
  const [answers, type] = useState(drafts.get(planKey(j.id))?.text || '')
  const [busy, wait] = useState(false)
  const questions = j.final.questions || []
  const write = (value) => {
    type(value)
    if (value.trim()) drafts.set(planKey(j.id), { text: value, photos: [], names: [] })
    else drafts.delete(planKey(j.id))
  }
  if (j.startedJob)
    return (
      <div className="planstart">
        <button className="btn primary" onClick={() => act('select', { job: j.startedJob })}>
          {tx('Başlayan işi aç')}
          <ArrowUpRight size={15} />
        </button>
      </div>
    )
  const start = async () => {
    if (busy) return
    wait(true)
    await safe(async () => {
      await api('startPlan', { id: j.id, stamp: planStamp(j), mode, answers: questions.length ? answers : '' })
      drafts.delete(planKey(j.id))
      if (tab !== 'analytics') go('office')
    })
    wait(false)
  }
  return (
    <div className="planstart">
      {!!questions.length && (
        <div className="planquestions">
          <label htmlFor={'plan-' + j.id}>{tx('Sorulara yanıtın')}</label>
          <ol>
            {questions.map((q, i) => (
              <li key={i}>{q}</li>
            ))}
          </ol>
          <textarea
            id={'plan-' + j.id}
            rows={2}
            maxLength={2000}
            placeholder={tx('Yanıtın işe eklenir. Boş bırakabilirsin.')}
            value={answers}
            disabled={busy}
            onChange={(e) => write(e.target.value)}
          />
        </div>
      )}
      <label className="planmode">
        <span>{tx('Çalışma biçimi')}</span>
        <select value={mode} disabled={busy} onChange={(e) => choose(e.target.value)}>
          <option value="smart">{tx('Akıllı')}</option>
          <option value="solo">{tx('Tek model')}</option>
          <option value="pair">{tx('Üret + denetle')}</option>
          <option value="crew">{tx('Ekip')}</option>
        </select>
      </label>
      <div className="row planbuttons">
        <button className="btn primary" disabled={busy || p.mode !== j.mode} onClick={start}>
          {busy ? <Spinner size={14} /> : <Play size={14} fill="currentColor" />}
          {tx('Bu planla işe başla')}
        </button>
        {j.status === 'review' && (
          <button
            className="btn"
            disabled={busy}
            title={tx('Planı onaylar, iş başlatmaz.')}
            onClick={() => act('control', { op: 'accept', id: j.id })}
          >
            {tx('Onayla')}
          </button>
        )}
      </div>
      {p.mode !== j.mode && <small>{tx('Bu planı başlatmak için sohbeti planın çalıştığı moda al.')}</small>}
    </div>
  )
}
