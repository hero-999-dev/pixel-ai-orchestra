import { FormatNotice } from './response-shape.jsx'
import { useState, useLayoutEffect, useEffect, useEffectEvent, useRef } from 'react'
import {
  Activity,
  ArrowDown,
  ArrowLeftRight,
  ChevronDown,
  Clock3,
  FileCode2,
  FolderOpen,
  NotebookTabs,
  Radio,
  SquarePen,
  TriangleAlert,
  UsersRound,
  MessagesSquare,
} from 'lucide-react'
import { tx, intl, countLabel } from '../lib/i18n.mjs'
import { providers, titles } from '../lib/catalog.mjs'
import { displayModel } from '../lib/model-labels.mjs'
import { duration, followInboxJob } from '../lib/console.mjs'
import { qualityLabel } from '../lib/quality.mjs'
import { useOffice, Avatar, Icon, dateTime, size, states, shortTime, Dot, Spinner } from './common.jsx'
import { Answer, CopyText } from './answer.jsx'
import { FailureText } from './failure.jsx'
import { MessageBox } from './console.jsx'

function useActivity(agent, choice, choose) {
  const { s, p, j, api } = useOffice()
  const key = [agent.id, p.id, p.mode, choice].join('|')
  const [detail, show] = useState(null)
  const [pulses, refresh] = useState(null)
  const [error, setError] = useState(false)
  const active = s.busy.find((t) => t.projectId === p.id && t.mode === p.mode)?.job
  const get = useEffectEvent((op, args) => api(op, { seat: agent.id, ...args }))
  const reset = useEffectEvent(() => choose(''))
  useEffect(() => {
    let stopped = false
    get('personLog', { id: choice })
      .then((data) => {
        if (!stopped) {
          show({ ...data, key })
          setError(false)
        }
      })
      .catch(() => {
        if (stopped) return
        if (choice) reset()
        else {
          show(null)
          setError(true)
        }
      })
    return () => {
      stopped = true
    }
  }, [key, choice, active, j?.id, s.historyRevision, s.general.ui])
  const data = detail?.key === key ? detail : null
  const id = data?.run?.id
  const tickets = data?.run?.running?.map((x) => x.ticket).join('|') || ''
  useEffect(() => {
    if (!id || id !== active || !tickets || p.mode !== 'live') return
    let cancelled = false,
      timer
    async function read() {
      if (cancelled) return
      try {
        const items = await get('personPulse', { id })
        if (!cancelled) refresh({ id, items, now: Date.now() })
      } catch {
        if (!cancelled) refresh(null)
      }
      if (!cancelled) timer = setTimeout(read, document.hidden ? 1350 : 360)
    }
    read()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [id, active, tickets, p.mode])
  const live =
    data?.run?.running?.map((t) =>
      pulses?.id === id ? pulses.items.find((x) => x.ticket === t.ticket) || t : t,
    ) || []
  return { data, live, error, clock: pulses?.now || 0 }
}
function RequestCard({ row }) {
  const [more, set] = useState(false)
  const long = row.text.length > 260
  return (
    <section className="work-request">
      <small>
        {tx('Sen')} · {shortTime(row.at)}
      </small>
      <div>{long && !more ? row.text.slice(0, 250) + '…' : row.text}</div>
      {long && (
        <button className="link" onClick={() => set(!more)}>
          {more ? tx('Daralt') : tx('Tam isteği göster')}
          <ChevronDown size={12} />
        </button>
      )}
    </section>
  )
}

export function ActivityRow({ row: r, agent, run }) {
  const { open } = useOffice()
  if (r.type === 'input') return <RequestCard row={r} />
  const inbound = r.actor !== agent.id
  if (r.type === 'message')
    return (
      <article className={'work-answer' + (inbound ? ' received' : '')}>
        <header>
          {inbound ? <ArrowLeftRight size={14} /> : <Avatar a={agent} size={22} />}
          <b>
            {r.route
              ? displayModel(r.route, { compact: true })
              : inbound
                ? r.name
                : displayModel(run.agent, { compact: true })}
          </b>
          {r.recipient && <small>→ {r.recipient}</small>}
          <span>{titles[r.stage]}</span>
          <time>{shortTime(r.at)}</time>
          <CopyText label={tx('Yanıtı kopyala')} text={r.text} />
        </header>
        {r.feedback && <div className={'checkmark ' + r.feedback}>{qualityLabel(r.feedback)}</div>}
        <Answer text={r.text} />
        {r.checkRequest && <FormatNotice request={r.checkRequest} answer={r.text} />}
      </article>
    )
  if (r.type === 'assignment')
    return (
      <div className="work-assigned">
        {r.pending ? <Spinner size={13} /> : <ArrowLeftRight size={14} />}
        <b>{r.route ? displayModel(r.route, { compact: true }) : r.name}</b>
        <span>{r.text}</span>
        <time>{shortTime(r.at)}</time>
      </div>
    )
  if (r.type === 'route') {
    const a = r.attempt
    return (
      <details className="work-action">
        <summary>
          <Activity size={14} />
          <b>{titles[r.stage]}</b>
          {r.text !== titles[r.stage] && <span>{r.text}</span>}
          {!!a?.notes && (
            <small className="work-used">
              <NotebookTabs size={12} />
              {countLabel(a.notes, 'not', 'note')}
            </small>
          )}
          {!!a?.ceiling && (
            <small>
              {tx('Token sınırı')} {a.ceiling.toLocaleString(intl())}
            </small>
          )}
          {a?.finished && <small>{duration(a.finished - r.at)}</small>}
          {Number.isFinite(a?.total) && <small>{a.total.toLocaleString(intl())} token</small>}
          <ChevronDown size={12} />
        </summary>
        {r.brief && <p>{r.brief}</p>}
        <p>{r.why || dateTime(r.at)}</p>
        {!!a?.notes && (
          <p>
            {tx('Ortak hafıza')} · {countLabel(a.notes, 'not', 'note')}
          </p>
        )}
      </details>
    )
  }
  if (r.type === 'proposal')
    return (
      <button
        className="work-file"
        onClick={() => open('preview', { args: { kind: 'proposal', id: run.id, file: r.file } })}
      >
        <FileCode2 size={15} />
        <span>{r.text}</span>
        <small>{tx('Öneri')}</small>
      </button>
    )
  const warning = ['warning', 'sleep'].includes(r.type)
  const Glyph = warning
    ? TriangleAlert
    : r.type === 'handoff'
      ? ArrowLeftRight
      : r.type === 'meeting'
        ? UsersRound
        : SquarePen
  return (
    <div className={'work-event' + (warning ? ' warn' : '')}>
      <Glyph size={14} />
      <span>
        {r.text}
        <FailureText text={r.detail} />
      </span>
      <time>{shortTime(r.at)}</time>
    </div>
  )
}

export function LiveReply({ pulse, now, agent, demo = false }) {
  const preview = pulse.preview
  const working = preview?.answer || preview?.summary
  const status = demo
    ? tx('Prova')
    : pulse.phase === 'closed'
      ? tx('Yanıt doğrulanıyor')
      : preview?.activity === 'files'
        ? tx('Dosya önerisi hazırlanıyor')
        : preview?.activity === 'command_execution'
          ? tx('Komut çalışıyor')
          : preview?.activity === 'file_change'
            ? tx('Dosya işlemi')
            : working
              ? tx('Yanıt yazılıyor')
              : pulse.phase === 'reading'
                ? tx('Sağlayıcıdan veri geliyor')
                : tx('Yanıt bekleniyor')
  return (
    <section className="live-reply">
      {working && (
        <article className="work-answer partial">
          <header>
            <Avatar a={agent} size={22} />
            <b>{displayModel(agent, { compact: true })}</b>
            <small>{tx('Canlı taslak')}</small>
          </header>
          {preview.summary && <p className="work-intro">{preview.summary}</p>}
          {preview.answer && <div className="stream-text">{preview.answer}</div>}
        </article>
      )}
      <div className="work-signal">
        <Spinner size={13} />
        <b>{status}</b>
        {pulse.bytes > 0 && <small>{size(pulse.bytes)}</small>}
        <time>
          <Clock3 size={12} />
          {duration(now - pulse.at)}
        </time>
      </div>
      {!working && !demo && (
        <small className="work-wait">{tx('Model görünür bir mesaj gönderdiğinde burada belirecek.')}</small>
      )}
    </section>
  )
}

export function PersonFeed({ agent, composeFor }) {
  const { p, j, now, open, safe, api, dismiss, setChat, go } = useOffice()
  const [choice, choose] = useState(composeFor || '')
  const [writing, compose] = useState(!!composeFor)
  const [follow, stick] = useState(true)
  const inboxJob =
    !composeFor &&
    j?.via === 'inbox' &&
    j.mode === p.mode &&
    (j.consoleSeat === agent.id || j.team?.some((a) => a.id === agent.id))
      ? j
      : null
  const seenInbox = useRef(inboxJob ? inboxJob.id : '')
  useLayoutEffect(() => {
    const next = followInboxJob(seenInbox.current, inboxJob)
    seenInbox.current = next.seen
    if (next.follow) choose('')
  }, [inboxJob?.id])
  const { data, live, error, clock } = useActivity(agent, choice, choose)
  const run = data?.run
  const view = useRef(null)
  const scroll = () => {
    if (view.current) view.current.scrollTop = view.current.scrollHeight
  }
  const fingerprint = live.map((x) => [x.ticket, x.preview?.updates, x.phase].join(':')).join('|')
  useLayoutEffect(() => {
    stick(true)
    scroll()
  }, [run?.id])
  useLayoutEffect(() => {
    if (follow) scroll()
  }, [follow, run?.id, run?.rows.length, fingerprint, writing])
  const active = !!live.length
  const current = run?.agent
  const mode = p.mode === 'demo' ? tx('Prova') : tx('Canlı')
  return (
    <section className="work-feed" aria-label={tx('Modelin çalışma akışı')}>
      <div className="work-top">
        <div className="row">
          <Radio size={16} />
          <b>{tx('Çalışma akışı')}</b>
          <span className="work-project" title={p.name}>
            {p.name}
          </span>
          {run?.via === 'inbox' && (
            <span className="runmode inbox" title={run.from || ''}>
              {tx('Gelen kutusu')}
              {run.from ? ' · ' + run.from : ''}
            </span>
          )}
          <div className="expand" />
          <span className="work-mode">
            <Dot status={p.mode === 'live' ? 'ok' : 'idle'} />
            {mode}
          </span>
          {run && (
            <Icon
              title={tx('Ana sohbette göster')}
              onClick={() =>
                safe(async () => {
                  await api('select', { job: run.id })
                  dismiss()
                  go('office')
                  setChat(true)
                })
              }
            >
              <MessagesSquare size={15} />
            </Icon>
          )}
          <Icon title={tx('Ortak hafıza')} onClick={() => open('memory')}>
            <NotebookTabs size={15} />
          </Icon>
        </div>
        {!!data?.choices?.length && (
          <select
            value={choice}
            onChange={(e) => choose(e.target.value)}
            aria-label={tx('Modelin görev geçmişi')}
          >
            <option value="">
              {tx('Otomatik izle')} · {run?.title}
            </option>
            {data.choices.map((j) => (
              <option key={j.id} value={j.id}>
                {dateTime(j.created)} · {j.title}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="work-body">
        <div
          className="work-log scroll"
          ref={view}
          onScroll={(e) => {
            const el = e.currentTarget
            stick(el.scrollHeight - el.scrollTop - el.clientHeight < 56)
          }}
        >
          {!data && !error ? (
            <div className="work-empty">
              <Spinner />
            </div>
          ) : !run?.rows?.length && !active ? (
            <div className="work-empty">
              <Avatar a={agent} size={60} />
              <b>{error ? tx('İşlem tamamlanamadı.') : tx('Henüz bu projede çalışmadı.')}</b>
              <p>{tx('Görevler, modelin görünür yanıtları ve devirler bu alanda görünür.')}</p>
            </div>
          ) : (
            <>
              {run?.rows.map((r) => (
                <ActivityRow key={r.id} row={r} run={run} agent={agent} />
              ))}
              {live.map((t) => (
                <LiveReply
                  key={t.ticket}
                  pulse={t}
                  demo={p.mode === 'demo'}
                  now={Math.max(clock, now)}
                  agent={current || agent}
                />
              ))}
            </>
          )}
        </div>
        {!follow && (
          <button
            className="btn work-bottom"
            onClick={() => {
              stick(true)
              scroll()
            }}
          >
            <ArrowDown size={14} />
            {tx('En son mesaja git')}
          </button>
        )}
      </div>
      <div className="work-foot">
        {run ? (
          <span>
            <Dot status={active ? 'ok' : 'idle'} />
            {active
              ? tx('Çalışıyor')
              : run.status === 'running'
                ? tx('Ekip çalışıyor')
                : run.status === 'done'
                  ? tx('Tamamlandı')
                  : states[run.status]}
            {!active && run.finished && <small> · {shortTime(run.finished)}</small>}
          </span>
        ) : (
          <span>
            <FolderOpen size={13} /> {tx('Proje ekibi')}
          </span>
        )}
        <div className="expand" />
        {agent.enabled && providers[agent.pool]?.cli && (
          <button className="btn" aria-pressed={writing} onClick={() => compose(!writing)}>
            <SquarePen size={14} />
            {writing ? tx('Yazma alanını gizle') : tx('Modele yaz')}
          </button>
        )}
      </div>
      {writing && (
        <div className="work-editor">
          <span>
            {mode} · {displayModel(agent, { compact: true })} · {providers[agent.pool].name}
          </span>
          <MessageBox
            locked
            seat={agent.id}
            heads={data?.heads}
            inspect={choose}
            run={run}
            composeFor={choice === composeFor ? composeFor : undefined}
          />
        </div>
      )}
    </section>
  )
}
