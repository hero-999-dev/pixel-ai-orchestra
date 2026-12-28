import { useState } from 'react'
import { tx, intl, countLabel } from '../lib/i18n.mjs'
import { titles } from '../lib/catalog.mjs'
import { ChevronRight, CircleCheck, Clock3, FlaskConical, Layers, Moon, Pause, Search } from 'lucide-react'
import { useOffice, Avatar, Empty, Status, states, dateTime, Spinner, left } from './common.jsx'
import { ballotText, roundText } from './discussion.jsx'
import './queue.css'
const categories = ['all', 'active', 'queued', 'sleep', 'decision', 'paused']
// `.decision` is the frame of a decision card; a small icon with that class got the frame too.
const tone = (bucket) => (bucket === 'decision' ? 'awaits' : bucket)
function buckets() {
  return {
    all: tx('Tümü'),
    active: tx('Çalışıyor'),
    queued: tx('Sırada'),
    sleep: tx('Kota bekliyor'),
    decision: tx('Seni bekliyor'),
    paused: tx('Durduruldu'),
  }
}
export function ProjectWork({ id, active }) {
  const { s } = useOffice()
  const items = s.work.filter((x) => x.projectId === id)
  const first = items[0]
  if (!first) return active ? <ChevronRight size={14} /> : null
  const label = items
    .slice(0, 5)
    .map(
      (x) =>
        (x.testing ? tx('Test sürüyor') : x.held ? tx('Test kaldı') : states[x.status]) +
        ' · ' +
        x.title +
        (x.wake ? ' · ' + dateTime(x.wake) : ''),
    )
    .join('\n')
  return (
    <span className={'work-icon ' + tone(first.bucket)} title={label} aria-label={label}>
      {first.testing ? (
        <FlaskConical size={13} />
      ) : first.bucket === 'active' ? (
        <Spinner size={13} />
      ) : first.bucket === 'sleep' ? (
        <Moon size={13} />
      ) : first.bucket === 'decision' ? (
        <CircleCheck size={14} />
      ) : first.bucket === 'paused' ? (
        <Pause size={13} />
      ) : (
        <Clock3 size={13} />
      )}
      {items.length > 1 && <small>{items.length}</small>}
    </span>
  )
}
function QueueRow({ row, project }) {
  const { act, go, setChat, now } = useOffice()
  const reveal = async () => {
    const result = await act('select', { project: row.projectId, job: row.id })
    if (result !== null) {
      setChat(true)
      go('office')
    }
  }
  const texts = [
    row.mode === 'demo' ? tx('Prova') : tx('Canlı'),
    row.via === 'inbox' ? tx('Gelen kutusu') + (row.from ? ' · ' + row.from : '') : '',
    row.testing ? tx('Test sürüyor') : titles[row.stage],
    // A discussion counts voices, not branches.
    row.round > 0 && ['opinion', 'joint', 'options'].includes(row.stage)
      ? roundText(row.complete, row.parts, row.round)
      : row.round > 0 && row.stage === 'ballot'
      ? ballotText(row.complete, row.parts)
      : row.parts > 0
        ? row.complete + '/' + row.parts + ' ' + tx('iş kolu')
        : '',
    countLabel(row.steps, 'çağrı', 'call'),
  ].filter(Boolean)
  const due = row.wake ? dateTime(row.wake) + ' · ' + left(row.wake, now) : ''
  return (
    <button
      className="workrow"
      onClick={reveal}
      title={row.title + '\n' + project + ' · ' + dateTime(row.created)}
    >
      <div className="worktext expand">
        <div className="worktitle">
          {row.position ? <span className="position">#{row.position}</span> : null}
          <small>{project}</small>
          <b>{row.title}</b>
        </div>
        <div className="workinfo">
          <small>{texts.join(' · ')}</small>
          {!!due && (
            <time>
              <Moon size={11} />
              {due}
            </time>
          )}
        </div>
      </div>
      {row.actors.length > 0 && (
        <div className="workactors" title={row.actors.map((x) => x.name).join(' · ')}>
          {row.actors.map((a) => (
            <Avatar key={a.id} a={a} size={27} />
          ))}
        </div>
      )}
      {row.testing ? (
        <span className="chip running">
          <Spinner size={12} />
          {tx('Test sürüyor')}
        </span>
      ) : (
        <Status j={row} />
      )}
      <ChevronRight size={15} />
    </button>
  )
}
export function OfficeQueue() {
  const { s } = useOffice()
  const [bucket, filter] = useState('all')
  const [query, search] = useState('')
  const [mode, pickMode] = useState('')
  const label = buckets()
  const names = new Map(s.projects.map((p) => [p.id, p.name]))
  const scoped = s.work.filter(
    (r) =>
      (!mode || r.mode === mode) &&
      (!query ||
        (names.get(r.projectId) + ' ' + r.title + ' ' + r.actors.map((x) => x.name).join(' '))
          .toLocaleLowerCase(intl())
          .includes(query.trim().toLocaleLowerCase(intl()))),
  )
  const rows = scoped.filter((r) => bucket === 'all' || r.bucket === bucket)
  return (
    <>
      <div className="workfilters">
        <label className="find expand">
          <Search size={16} />
          <input
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder={tx('Proje, görev veya çalışan ara')}
          />
        </label>
        <select aria-label={tx('Çalışma modu')} value={mode} onChange={(e) => pickMode(e.target.value)}>
          <option value="">{tx('Tüm modlar')}</option>
          <option value="live">{tx('Canlı')}</option>
          <option value="demo">{tx('Prova')}</option>
        </select>
      </div>
      <div className="worktabs">
        {categories.map((key) => {
          const count = key === 'all' ? scoped.length : scoped.filter((r) => r.bucket === key).length
          if (!count && key !== 'all' && bucket !== key) return null
          return (
            <button key={key} aria-pressed={key === bucket} onClick={() => filter(key)} className={tone(key)}>
              {label[key]}
              <b>{count}</b>
            </button>
          )
        })}
      </div>
      <div className="list scroll">
        {rows.map((r) => (
          <QueueRow key={r.id} row={r} project={names.get(r.projectId)} />
        ))}
        {!rows.length && (
          <Empty
            icon={<Layers size={24} />}
            body={
              s.work.length
                ? tx('Aramayı veya durum filtresini değiştir.')
                : tx('Tüm projelerdeki açık işler ve projesiz sohbetler burada görünür.')
            }
          >
            {s.work.length ? tx('Eşleşen görev yok') : tx('Ofis sırası boş')}
          </Empty>
        )}
      </div>
      <small className="queuehelp">
        {tx(
          'En fazla üç proje aynı anda çalışır. Aynı projedeki görevler sırayla ilerler. Kota bekleyen işler çalışma yeri tutmaz.',
        )}
      </small>
    </>
  )
}
