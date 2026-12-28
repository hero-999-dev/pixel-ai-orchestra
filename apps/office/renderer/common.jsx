import { tx, say, labels, intl } from '../lib/i18n.mjs'
import { deliveryProof, testHeld } from '../lib/decide.mjs'
import { useEffect, useRef, useState, createContext, useContext } from 'react'
import { paintPortrait, tones } from 'pomo-stage'
import { freeAction } from '../lib/cues.mjs'
import {
  X,
  ChevronRight,
  Crown,
  LoaderCircle,
  AlertTriangle,
  FileCode2,
  FileText,
  CheckCircle2,
} from 'lucide-react'
export const AppContext = createContext(null)
export const useOffice = () => useContext(AppContext)
export const states = labels({
  queued: 'Sırada',
  running: 'Çalışıyor',
  waiting: 'Kota bekliyor',
  paused: 'Durduruldu',
  stopping: 'Durduruluyor',
  planReview: 'Plan onayı',
  review: 'İncelemende',
  done: 'Onaylandı',
  cancelled: 'İptal edildi',
  blocked: 'Müdahale gerekli',
  limit: 'Çağrı sınırı',
})
export const roleNames = labels({
  chat: 'Yanıtlıyor',
  plan: 'Planlıyor',
  branch: 'Çalışıyor',
  review: 'İnceliyor',
  reply: 'Yanıtlıyor',
  vote: 'Oy veriyor',
  final: 'Teslim hazırlıyor',
  quality: 'Kaliteyi denetliyor',
  repair: 'Testi düzeltiyor',
  fix: 'Denetim bulgusunu düzeltiyor',
  lead: 'Kimin yapacağına karar veriyor',
  opinion: 'Görüş bildiriyor',
  joint: 'Ortak planı yazıyor',
  options: 'Seçenekleri yazıyor',
  ballot: 'Oy veriyor',
})
export const shortTime = (stamp) =>
  stamp ? new Date(stamp).toLocaleTimeString(intl(), { hour: '2-digit', minute: '2-digit' }) : '—'
export const dateTime = (stamp) =>
  stamp
    ? new Date(stamp).toLocaleString(intl(), {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : tx('Bilinmiyor')
export const left = (until, now = Date.now()) => {
  const n = Math.max(Math.ceil((until - now) / 60000), 0)
  return (
    (n >= 1440 ? say('{n}g', { n: Math.floor(n / 1440) }) + ' ' : '') +
    (n >= 60 ? say('{n}sa', { n: Math.floor((n % 1440) / 60) }) + ' ' : '') +
    say('{n}dk', { n: n % 60 })
  )
}
export const amount = (n) =>
  '$' + (n || 0).toLocaleString(intl(), { minimumFractionDigits: 2, maximumFractionDigits: 6 })
export const accent = (a) => tones[a?.look ?? 0]
export const size = (n) =>
  n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1024).toFixed(n < 10000 ? 1 : 0) + ' KB'
export const ready = (q) => (q.ready ? tx('Uygun') : q.until ? tx('Molada') : tx('Kapalı'))
export const previousOK = (j) => j?.final && ['done', 'review'].includes(j.status)
export function Avatar({ a, size = 32, mark = false }) {
  const cv = useRef(null)
  const look = a?.look ?? 0
  useEffect(() => {
    if (cv.current) paintPortrait(cv.current, look, tones[look])
  }, [look])
  return (
    <span className="portrait" style={{ width: size, height: size, '--accent': accent(a) }}>
      <canvas ref={cv} aria-hidden="true" />
      {mark && (
        <i>
          <Crown size={11} fill="currentColor" />
        </i>
      )}
    </span>
  )
}
export function Icon({
  title,
  children,
  onClick,
  active = false,
  className = '',
  disabled = false,
  ...props
}) {
  return (
    <button
      type="button"
      className={'icon ' + (active ? 'active ' : '') + className}
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
      {...props}
    >
      {children}
    </button>
  )
}
// Model review, local test and the owner's decision, side by side and never merged.
export function ProofRows({ j }) {
  return deliveryProof(j).map((x) => (
    <span key={x.key} className={x.tone}>
      <i aria-hidden="true" />
      <small>{x.title}</small> {x.text}
    </span>
  ))
}
export function Spinner({ size = 16 }) {
  return <LoaderCircle className="spin" size={size} />
}
export function Dot({ status = 'ok' }) {
  return <i className={'dot ' + status} />
}
export function Header({ children, end }) {
  return (
    <div className="subhead">
      <span>{children}</span>
      {end}
    </div>
  )
}
export function Empty({ icon, children, body, action }) {
  return (
    <div className="empty">
      <div className="emptyicon">{icon}</div>
      <h3>{children}</h3>
      {body && <p>{body}</p>}
      {action}
    </div>
  )
}
export function Status({ j }) {
  const held = testHeld(j)
  const status = held ? 'blocked' : j?.status
  return (
    <span className={'chip ' + status}>
      <Dot status={status} />
      {held ? tx('Test kaldı') : j?.direct && j.status === 'done' ? tx('Tamamlandı') : states[j?.status] || tx('Hazır')}
    </span>
  )
}
export function Modal({ title, sub, close, width = 620, children, foot, icon, flat = false }) {
  const ref = useRef(null)
  const { alert } = useOffice()
  useEffect(() => {
    const d = ref.current
    d.showModal()
    return () => {
      if (d.open) d.close()
    }
  }, [])
  return (
    <dialog
      className={'modal' + (flat ? ' flat' : '')}
      style={{ width }}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="modalin">
        <div className="modalhead">
          <span className="titlemark">{icon}</span>
          <div className="expand">
            <h2>{title}</h2>
            {sub && <p>{sub}</p>}
          </div>
          <Icon title={tx('Kapat')} onClick={close}>
            <X size={19} />
          </Icon>
        </div>
        <div className="modalbody">{children}</div>
        {alert && (
          <div className="dialogalert" role="alert">
            {alert}
          </div>
        )}
        {foot && <div className="modalfoot">{foot}</div>}
      </div>
    </dialog>
  )
}
export function Toggle({ on, onChange, label, description }) {
  return (
    <label className="toggleline">
      <span className="expand">
        {label}
        {description && <small>{description}</small>}
      </span>
      <button
        role="switch"
        aria-label={label}
        aria-checked={!!on}
        className={'toggle ' + (on ? 'on' : '')}
        type="button"
        onClick={() => onChange(!on)}
      >
        <i />
      </button>
    </label>
  )
}
export function Field({
  label,
  value,
  onChange,
  type = 'text',
  min,
  max,
  step,
  children,
  placeholder,
  disabled = false,
}) {
  return (
    <label className="field">
      {label}
      <input
        type={type}
        value={value ?? ''}
        onChange={(e) =>
          onChange(type === 'number' && e.target.value !== '' ? Number(e.target.value) : e.target.value)
        }
        min={min}
        max={max}
        step={step}
        autoComplete="off"
        disabled={disabled}
        placeholder={placeholder}
      />
      {children}
    </label>
  )
}
export function Tabs({ tabs, value, onChange, className = '' }) {
  return (
    <div className={'tabs ' + className}>
      {tabs.map(([id, text, Icon, label]) => (
        <button
          type="button"
          key={id}
          className={value === id ? 'active' : ''}
          onClick={() => onChange(id)}
          aria-pressed={value === id}
          aria-label={label}
          title={label}
        >
          {Icon && <Icon size={15} />}
          {text}
        </button>
      ))}
    </div>
  )
}
export function usePerson(id) {
  const { s, j } = useOffice()
  return j?.team.find((a) => a.id === id) || s.roster.find((a) => a.id === id)
}
export const Progress = ({ pct, color, base }) => (
  <div className="meter">
    <div style={{ width: Math.min(100, Math.max(0, pct)) + '%', background: color }} />
    {base != null && <i style={{ left: base + '%' }} />}
  </div>
)
export const rehearsing = (j) => j?.mode === 'demo' && !['done', 'cancelled', 'review'].includes(j.status)
export function activity(s, p, j, a, now, named = [], boss = p?.boss, bench = false) {
  const cli = s.cliWork?.agent === a.id
  const working = cli ? { stage: 'chat' } : Object.values(j?.inflight || {}).find((v) => v.agent === a.id)
  const demo = s.cliWork ? s.cliWork.mode === 'demo' : rehearsing(j)
  const q = (demo ? s.simulated : s.limits)[a.id]
  if (working)
    return {
      text: (cli ? 'CLI · ' : '') + roleNames[working.stage],
      state: 'busy',
      action: {
        chat: 'write',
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
        options: 'write',
        ballot: 'vote',
      }[working.stage],
    }
  // PAO-28A rule 3: not on the team -> the leisure corner whatever the account says
  // (break, not connected, unmeasured); no wake time, no break label. A live call or
  // a name in the playing event puts them at a desk.
  if (bench)
    return named.includes(a.id)
      ? { text: a.role, state: 'ok', action: 'idle' }
      : { text: tx('Ekipte değil · dinleniyor'), state: 'off', action: 'leisure', bench: true }
  if (q?.until > now) {
    const mark = q.estimated ? '≈' : ''
    const wake =
      new Date(q.until).toDateString() === new Date(now).toDateString()
        ? shortTime(q.until)
        : left(q.until, now)
    return {
      text: q.rechecking ? tx('Güncel ölçüm bekleniyor') : say('{time} mola', { time: mark + left(q.until, now) }),
      state: 'sleep',
      action: 'sleep',
      wakeDetail: (q.rechecking ? tx('Tekrar kontrol') + ' · ' : mark) + dateTime(q.until),
      wakeLabel: mark + wake,
    }
  }
  // Not connected / waiting for a measurement: the rail keeps 'off' and the reason;
  // on the floor only the director waits at the desk, everybody else is free.
  if (!q?.ready && !demo)
    return { text: q?.reason || tx('Ekipte kapalı'), state: 'off', action: a.id === boss ? 'wait' : 'leisure' }
  const part = j?.parts.find((x) => x.agent === a.id)
  const action = freeAction(a.id, boss, named)
  // "Boşta" is a free seat, never work: the state stays ok/done, never busy.
  const text = action === 'leisure' ? [tx('Boşta'), part?.title].filter(Boolean).join(' · ') : part?.title || a.role
  return { text, state: part?.output ? 'done' : 'ok', action }
}
export function PreviewButton({ file, fallback = false, jobId }) {
  const { j, open } = useOffice()
  const html = /\.html?$/i.test(file.name)
  return (
    <button
      className="artifact"
      onClick={() =>
        open('preview', {
          args: fallback
            ? { kind: 'source', name: file.name }
            : { kind: 'proposal', id: jobId || j.id, file: file.id },
        })
      }
    >
      <span className={'fileicon ' + (html ? 'html' : '')}>
        {html ? <FileCode2 size={20} /> : <FileText size={20} />}
      </span>
      <div className="expand">
        <b>{file.name}</b>
        <small>
          {file.downloadOnly
            ? tx('Önizle · HTML veya PDF kaydet')
            : file.applied
              ? tx('Uygulandı')
              : file.restricted
                ? tx('Yalnızca incele')
                : fallback
                  ? tx('Projede')
                  : tx('Öneri')}{' '}
          · {size(file.size)}
          {file.partialContext && ' · ' + tx('Kısmi bağlam')}
        </small>
      </div>
      <ChevronRight size={17} />
    </button>
  )
}
export function Confirm({ title, body, confirm = tx('Devam et'), action, close, warning = false }) {
  const [wait, set] = useState(false)
  const { safe } = useOffice()
  return (
    <Modal
      title={title}
      icon={warning ? <AlertTriangle size={20} /> : <CheckCircle2 size={20} />}
      width={450}
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            {tx('Vazgeç')}
          </button>
          <button
            className={'btn ' + (warning ? 'danger' : 'primary')}
            disabled={wait}
            onClick={() => {
              set(true)
              safe(async () => {
                await action()
                close()
              }).finally(() => set(false))
            }}
          >
            {wait ? <Spinner /> : confirm}
          </button>
        </>
      }
    >
      <div className="confirmtext">{body}</div>
    </Modal>
  )
}
