import { useState, useRef, useEffect, useLayoutEffect, useMemo, useEffectEvent } from 'react'
import {
  SquareTerminal,
  ChevronDown,
  ChartColumnIncreasing,
  ArrowDown,
  SendHorizontal,
  History,
  Copy,
  Check,
  Pause,
  Square,
  FolderOpen,
  Activity,
} from 'lucide-react'
import { tx, intl, countLabel } from '../lib/i18n.mjs'
import { providers, listing } from '../lib/catalog.mjs'
import { displayModel } from '../lib/model-labels.mjs'
import { selectedNotes } from '../lib/memory.mjs'
import { terminalKey, sameEndpoint, retryOrigin } from '../lib/drafts.mjs'
import { NoteHint } from './smart.jsx'
import { consoleRows, duration, lineLabel, processClock, followInboxJob, terminalChoice } from '../lib/console.mjs'
import { Avatar, Icon, Dot, Spinner, dateTime, size, states, useOffice, ready } from './common.jsx'
import './console.css'

const when = (t) =>
  new Date(t).toLocaleTimeString(intl(), {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
const symbols = {
  input: '›',
  route: '$',
  message: '↳',
  unfinished: '↳',
  result: '■',
  handoff: '→',
  decision: '◆',
  warning: '!',
  sleep: 'z',
  context: '…',
  test: '✓',
}
function LogLine({ row: r, process: proc }) {
  const { act } = useOffice()
  const [copied, mark] = useState(false)
  const [read, expand] = useState(false)
  const text = lineLabel(r) || ''
  const long = text.length > 280 || text.split('\n').length > 4
  const label =
    r.type === 'input'
      ? tx('Sen')
      : r.type === 'handoff'
        ? tx('Devir')
        : r.type === 'result'
          ? r.service
          : r.type === 'route'
            ? r.service
            : r.label || tx('Ofis')
  const bad = r.type === 'result' && r.attempt.outcome !== 'ok'
  return (
    <article className={'ttyline type-' + r.type + (bad ? ' bad' : '')}>
      <time title={dateTime(r.at)}>{when(r.at)}</time>
      <div>
        <span className="ttywho">
          {symbols[r.type] || '·'} {label}{' '}
        </span>
        <span className="ttybody">
          {long && !read ? text.slice(0, 245).split('\n').slice(0, 3).join('\n') + '…' : text}
        </span>
        {r.type === 'handoff' && r.reason && <small> · {r.reason}</small>}
        {long && (
          <button className="ttyexpand" aria-expanded={read} onClick={() => expand(!read)}>
            {read ? tx('Daralt') : tx('Tümünü aç')} <ChevronDown size={12} />
          </button>
        )}
        {r.type === 'result' && proc && (
          <small>
            {' '}
            · PID {proc.pid || '—'} · {size(proc.bytes)} {proc.code != null ? ' · exit ' + proc.code : ''}
          </small>
        )}
        {r.type === 'message' && (
          <button
            className="ttycopy"
            title={tx('Yanıtı kopyala')}
            onClick={async () => {
              await act('copyText', { text })
              mark(true)
            }}
          >
            {copied ? <Check size={12} /> : <Copy size={12} />}
          </button>
        )}
      </div>
    </article>
  )
}
function LiveProcess({ ticket, proc, now, mode }) {
  const t = ticket
  const clock = processClock(proc, now)
  return (
    <div className={'ttyactivity' + (clock?.quiet ? ' quiet' : '')}>
      <div className="ttyproc">
        <i />
        <b>{mode === 'demo' ? tx('Prova') : providers[t.pool]?.cli || 'API'}</b>
        <span title={t.model}>{displayModel({ ...t, name: t.label }, { compact: true })}</span>
        {proc?.pid > 0 && <small>PID {proc.pid}</small>}
        <strong>{duration(now - t.at)}</strong>
        <small>
          {!proc
            ? mode === 'demo'
              ? tx('Prova')
              : tx('Başlatılıyor…')
            : proc.phase === 'closed'
              ? tx('Çıktı işleniyor')
              : proc.bytes
                ? size(proc.bytes)
                : tx('Yanıt bekliyor')}
        </small>
      </div>
      {clock && (
        <div className="ttypulse">
          {proc.inputBytes > 0 && (
            <span>
              {tx('Girdi')} {size(proc.inputBytes)}
            </span>
          )}
          {proc.packets > 0 && <span>{countLabel(proc.packets, 'veri paketi', 'chunk')}</span>}
          <span>
            {proc.bytes ? tx('Son çıktı') : tx('İlk çıktı bekleniyor')} · {duration(clock.idle)}
          </span>
          {clock.remaining != null && (
            <span>
              {tx('Süre sınırına')} · {duration(clock.remaining)}
            </span>
          )}
        </div>
      )}
    </div>
  )
}
export function MessageBox({ seat, change, heads, inspect, run, locked = false, composeFor }) {
  const { s, p, j, api, safe, drafts, open } = useOffice()
  const team = listing(s.roster.filter((a) => a.enabled && providers[a.pool]?.cli))
  const live = p.mode === 'live',
    limits = live ? s.limits : s.simulated
  const selected =
    team.find((a) => a.id === seat) ||
    team.find((a) => a.id === p.boss && limits[a.id]?.ready) ||
    team.find((a) => limits[a.id]?.ready) ||
    team[0]
  const target = selected?.id
  const key = terminalKey(p, selected)
  const [text, update] = useState(() => drafts.get(key) || '')
  const [skipNotes, updateSkip] = useState(() => !!drafts.get('skip|' + key))
  const skip = (v) => {
    updateSkip(v)
    if (v) drafts.set('skip|' + key, true)
    else drafts.delete('skip|' + key)
  }
  const matches = live && text.trim() ? selectedNotes(s.memory, p.id, text) : []
  const [fresh, reset] = useState(() => !!drafts.get('fresh|' + key))
  const separate = (value) => {
    reset(value)
    if (value) drafts.set('fresh|' + key, true)
    else drafts.delete('fresh|' + key)
  }
  const [sending, send] = useState(false)
  const edit = (v) => {
    update(v)
    if (v) drafts.set(key, v)
    else {
      drafts.delete(key)
      drafts.delete('retry|' + key)
    }
  }
  useLayoutEffect(() => {
    update(drafts.get(key) || '')
    updateSkip(!!drafts.get('skip|' + key))
    reset(!!drafts.get('fresh|' + key))
  }, [key, drafts])
  const h = heads?.find((x) => sameEndpoint({ ...x, id: x.seat }, selected))
  const previous = !fresh && p.rules.includeContext && h && (!locked || run?.id === h.job) ? h : null
  const retryOf =
    locked && !s.cliReplacement ? retryOrigin(drafts, key, composeFor, j?.id, previous) : undefined
  const available = limits[target]?.ready
  const active = s.busy.find((t) => t.projectId === p.id)
  const canSend = !sending && available && text.trim().length > 0
  const submit = () => {
    if (!canSend) return
    send(true)
    safe(async () => {
      const next = await api('cliSend', {
        mode: p.mode,
        seat: target,
        pool: selected.pool,
        retryOf,
        model: selected.model,
        effort: selected.effort,
        request: text,
        parent: previous?.job,
        useNotes: !skipNotes && !!matches.length,
        memoryVersion: s.memory?.version,
        previewNotes: matches.map((n) => n.id),
      })
      drafts.delete(key)
      drafts.delete('retry|' + key)
      skip(false)
      update('')
      separate(false)
      inspect(next)
    }).finally(() => send(false))
  }
  if (!selected || (locked && selected.id !== seat))
    return (
      <button className="btn" onClick={() => open('team')}>
        {tx('Ekibe CLI modeli ekle')}
      </button>
    )
  const q = limits[target]
  return (
    <footer className="ttycomposer">
      {!locked && (
        <div className="ttycontrols">
          <Avatar a={selected} size={29} />
          <select
            aria-label={tx('Mesaj gönderilecek CLI')}
            disabled={sending}
            value={target}
            onChange={(e) => change(e.target.value)}
          >
            {team.map((a) => (
              <option key={a.id} value={a.id}>
                {providers[a.pool].cli} · {displayModel(a, { compact: true })} · {ready(limits[a.id])}
              </option>
            ))}
          </select>
          <button
            className={'ttymode ' + (live ? 'live' : '')}
            disabled={sending}
            title={tx('Projenin çalışma modu')}
            onClick={() => safe(() => api('project', { mode: live ? 'demo' : 'live' }))}
          >
            <Dot status={live ? 'ok' : 'idle'} />
            {live ? tx('Canlı') : tx('Prova')}
          </button>
          {h && (
            <Icon title={tx('Son CLI konuşmasını göster')} onClick={() => inspect(h.job)}>
              <History size={15} />
            </Icon>
          )}
        </div>
      )}
      <NoteHint matches={matches} skipNotes={skipNotes} skip={skip} />
      <div className="ttyprompt">
        <span>›</span>
        <textarea
          aria-label={tx('CLI mesajı')}
          maxLength={10000}
          rows={2}
          value={text}
          disabled={sending}
          placeholder={tx('Seçili modele yaz…  Ctrl + Enter')}
          onChange={(e) => edit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            }
          }}
        />
        <button
          className="btn primary"
          disabled={!canSend}
          onClick={submit}
          title={tx('Yalnız bu CLI ile tek çağrı')}
        >
          {sending ? <Spinner /> : <SendHorizontal size={15} />}{' '}
          {active ? tx('Sıraya al') : live ? tx('Gönder') : tx('Prova')}
        </button>
      </div>
      <div className="ttyhelp">
        {!available ? (
          <button onClick={() => open('limits', { pool: selected.pool })}>
            {q?.reason || tx('Limitler')} ›
          </button>
        ) : (
          <span>
            {retryOf && tx('Yeni deneme') + ' · '}
            {live ? tx('Tek CLI çağrısı · Devir kapalı') : tx('Prova · Gerçek çağrı yapılmaz')}
            {active && run?.id === active.job ? ' · ' + tx('Çalışan işten sonra') : ''}
          </span>
        )}
        {h && p.rules.includeContext && (!locked || run?.id === h.job) && (
          <label>
            <input type="checkbox" checked={!fresh} onChange={(e) => separate(!e.target.checked)} />
            {tx('Son konuşmayı sürdür')}
          </label>
        )}
      </div>
    </footer>
  )
}

export function Terminal() {
  const { s, p, j, api, act, safe, open, now, analyze, go } = useOffice()
  const [view, setView] = useState('')
  const [data, setData] = useState(null)
  const [seat, change] = useState('')
  const [filter, selectFilter] = useState('')
  const [stats, pulse] = useState({})
  const [auto, stick] = useState(true)
  const viewport = useRef(null)
  const seenInbox = useRef(j?.via === 'inbox' ? j.id : '')
  useLayoutEffect(() => {
    const next = followInboxJob(seenInbox.current, j)
    seenInbox.current = next.seen
    if (next.follow) {
      setView('')
      selectFilter('')
      stick(true)
    }
  }, [j?.id, j?.via])
  const active = s.busy.find((t) => t.projectId === p.id)
  const run = data?.run
  const choices = s.runs.slice()
  if (j && !choices.some((v) => v.id === j.id)) choices.push(j)
  if (run && !choices.some((v) => v.id === run.id)) choices.push(run)
  const chosen = terminalChoice({ view, active, job: j, choices })
  const actions = useEffectEvent((op, arg) => api(op, arg))
  useEffect(() => {
    let disposed = false
    actions('cliLog', { id: chosen })
      .then((v) => {
        if (!disposed) setData(v)
      })
      .catch(() => {
        if (!disposed) {
          setData({ error: true })
          setView('')
        }
      })
    return () => {
      disposed = true
    }
  }, [chosen, s.historyRevision, s.unsaved, p.mode, s.general.ui])
  useEffect(() => {
    if (!active?.job || active.job !== run?.id) return
    let disposed = false,
      timer
    const update = async () => {
      try {
        const value = await actions('cliPulse', { id: run.id })
        if (!disposed) pulse(value)
      } catch {}
      if (!disposed) timer = setTimeout(update, 650)
    }
    update()
    return () => {
      disposed = true
      clearTimeout(timer)
    }
  }, [active?.job, run?.id])
  const lines = useMemo(() => consoleRows(run), [run])
  const ids = new Set(lines.flatMap((v) => [v.actor, v.to]).filter(Boolean))
  const visible = filter
    ? lines.filter((r) => r.actor === filter || r.to === filter || r.type === 'input')
    : lines
  const working = run?.attempts.filter((t) => t.busy) || []
  const tickets = run?.attempts || []
  const successful = tickets.filter((t) => t.outcome === 'ok').length
  const follow = () => {
    if (viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight
  }
  useLayoutEffect(() => {
    if (auto) follow()
  }, [auto, run?.id, visible.length, filter])
  useLayoutEffect(() => {
    selectFilter('')
    stick(true)
    pulse({})
  }, [run?.id])
  const inspect = (id) => {
    setView(id)
    selectFilter('')
    stick(true)
  }
  const proc = (id) =>
    run?.processes?.[id]?.phase === 'closed' ? run.processes[id] : stats[id] || run.processes[id]
  const cancel = () =>
    open('confirm', {
      title: tx('Görev iptal edilsin mi?'),
      warning: true,
      body: tx('Bu görev tekrar sürdürülemez. Tamamlanmış adımların kaydı korunur.'),
      confirm: tx('İptal et'),
      action: () => api('control', { id: run.id, op: 'cancel' }),
    })
  return (
    <section className="terminal">
      <header className="ttyhead">
        <SquareTerminal size={20} />
        <b title={p.dir || p.name}>{p.name}</b>
        <span className="expand" />
        {active && active.job !== run?.id && (
          <button className="link" onClick={() => inspect('')}>
            <Activity size={14} />
            {tx('Canlı akış')}
          </button>
        )}
        {run && (
          <Icon
            title={tx('Görevi aç')}
            onClick={() =>
              safe(async () => {
                await api('select', { job: run.id })
                go('office')
              })
            }
          >
            <FolderOpen size={16} />
          </Icon>
        )}
        {run && (
          <Icon title={tx('Analiz')} onClick={() => analyze(run)}>
            <ChartColumnIncreasing size={16} />
          </Icon>
        )}
      </header>
      <div className="ttyselect">
        <select aria-label={tx('Günlükteki görev')} value={view} onChange={(e) => inspect(e.target.value)}>
          <option value="">
            {tx('Otomatik takip')}
            {run && !view ? ' · ' + run.title : ''}
          </option>
          {choices.map((r) => (
            <option key={r.id} value={r.id}>
              {dateTime(r.created)} · {r.title}
            </option>
          ))}
        </select>
        <select
          aria-label={tx('Günlükteki çalışan')}
          value={filter}
          onChange={(e) => {
            const id = e.target.value
            selectFilter(id)
            if (s.roster.some((a) => a.id === id && a.enabled && providers[a.pool]?.cli)) change(id)
          }}
        >
          <option value="">{tx('Tüm çalışanlar')}</option>
          {run?.team
            .filter((a) => ids.has(a.id))
            .map((a) => (
              <option value={a.id} key={a.id}>
                {displayModel(a, { compact: true })} · {providers[a.pool]?.cli || 'API'}
              </option>
            ))}
        </select>
      </div>
      <div className="ttybox">
        <div className="ttystatus">
          <i className={working.length ? 'on' : ''} />
          {run ? (
            <>
              <b>{run.mode === 'live' ? tx('Canlı') : tx('Prova')}</b>
              {run.via === 'inbox' && (
                <span className="runmode inbox" title={run.from || ''}>
                  {tx('Gelen kutusu')}
                  {run.from ? ' · ' + run.from : ''}
                </span>
              )}
              <span>{states[run.status]}</span>
              <span className="expand" />
              <span>
                {successful}/{tickets.length} {tx('başarılı')}
              </span>
              {run.status === 'running' && (
                <Icon title={tx('Duraklat')} onClick={() => act('control', { id: run.id, op: 'pause' })}>
                  <Pause size={13} />
                </Icon>
              )}
              {['running', 'queued', 'waiting', 'paused'].includes(run.status) && (
                <Icon title={tx('İptal et')} onClick={cancel}>
                  <Square size={13} />
                </Icon>
              )}
            </>
          ) : (
            <span>Pixel AI Orchestra CLI</span>
          )}
        </div>
        {working.length > 0 && (
          <div className="ttyprocs">
            {working.map((t) => (
              <LiveProcess key={t.id} mode={run.mode} ticket={t} proc={proc(t.id)} now={now} />
            ))}
          </div>
        )}
        <div
          className="ttyviewport"
          ref={viewport}
          tabIndex={0}
          role="log"
          aria-live="off"
          aria-label={tx('CLI günlüğü')}
          onScroll={(e) => {
            const b = e.currentTarget
            stick(b.scrollHeight - b.scrollTop - b.clientHeight < 30)
          }}
        >
          {run ? (
            visible.map((r) => <LogLine key={run.id + '-' + r.id} row={r} process={proc(r.ticket)} />)
          ) : (
            <div className="ttyintro">
              {data?.error ? (
                tx('Günlük açılamadı.')
              ) : data ? (
                <>
                  <b>› {tx('Proje konsolu hazır.')}</b>
                  <p>
                    {tx(
                      'Burada gerçek çağrıları, devirleri ve yanıtları izleyebilirsin. Aşağıdan tek bir modele yaz.',
                    )}
                  </p>
                </>
              ) : (
                <Spinner />
              )}
            </div>
          )}
        </div>
        {!auto && (
          <button
            className="ttyfollow"
            onClick={() => {
              stick(true)
              follow()
            }}
          >
            <ArrowDown size={14} />
            {tx('Sona git')}
          </button>
        )}
      </div>
      <MessageBox seat={seat} change={change} heads={data?.heads} inspect={inspect} run={run} />
      <div className="ttynote">
        {countLabel(tickets.length, 'çağrı', 'call')} ·{' '}
        {tx('Yalnızca süreç bilgisi ve açık yanıtlar. Mesaj yeni bir tur başlatır.')}
      </div>
    </section>
  )
}
