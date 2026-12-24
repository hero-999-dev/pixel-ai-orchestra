import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { ListChecks, Search } from 'lucide-react'
import { tx, countLabel, intl } from '../lib/i18n.mjs'
import { useOffice, Empty, Spinner, dateTime } from './common.jsx'
import './decide.css'

const filters = ['all', 'pass', 'unchecked', 'warn']

function filterLabel(key) {
  return {
    all: tx('Tümü'),
    pass: tx('Denetimden geçti'),
    unchecked: tx('Denetlenmedi'),
    warn: tx('Uyarı var'),
  }[key]
}

function stateLabel(state) {
  return state === 'pass' ? tx('Denetimden geçti') : state === 'warn' ? tx('Uyarı var') : tx('Denetlenmedi')
}

function projectName(s, id) {
  return s.projects.find((p) => p.id === id)?.name || ''
}

function confirmBody(rows, note) {
  const extra = rows.length - 8
  return (
    <>
      <p>{countLabel(rows.length, 'iş', 'job')}</p>
      <ul className="decide-confirm">
        {rows.slice(0, 8).map((row) => (
          <li key={row.id}>{row.title}</li>
        ))}
      </ul>
      {extra > 0 && <p>{'+' + extra}</p>}
      <p>{note}</p>
    </>
  )
}

function DecideRow({ row, project, checked, disabled, onToggle }) {
  const { act, go, setChat } = useOffice()
  const reveal = async () => {
    const result = await act('select', { project: row.projectId, job: row.id })
    if (result !== null) {
      setChat(true)
      go('office')
    }
  }
  const author = row.author ? row.author.name || row.author.model : ''
  const boxId = 'decide-' + row.id
  return (
    <div className="decide-row">
      <label className="decide-check" htmlFor={boxId}>
        <input id={boxId} type="checkbox" checked={checked} disabled={disabled} onChange={onToggle} />
        <span>{tx('Seç') + ': ' + row.title}</span>
      </label>
      <div className="decide-text">
        <small>{project}</small>
        <button type="button" className="decide-title" onClick={reveal} title={row.title}>
          {row.title}
        </button>
        <small>
          {dateTime(row.created)}
          {author ? ' · ' + author : ''}
          {' · ' + countLabel(row.files, 'dosya', 'file')}
        </small>
      </div>
      <span className={'decide-badge ' + row.state}>{stateLabel(row.state)}</span>
    </div>
  )
}

export function DecideList() {
  const { s, api, safe, open, toast } = useOffice()
  const [query, search] = useState('')
  const [bucket, filter] = useState('all')
  const [pack, setPack] = useState(null)
  const [reload, retry] = useState(0)
  const [picked, setPicked] = useState({})
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState([])
  const lock = useRef(false)
  const load = useEffectEvent(() => safe(() => api('decideList')))
  useEffect(() => {
    let on = true
    setPack((old) => (old?.status === 'ok' ? old : { status: 'load' }))
    load().then((data) => {
      if (!on) return
      setPack(data ? { status: 'ok', data } : { status: 'err' })
    })
    return () => {
      on = false
    }
  }, [s.historyRevision, s.unsaved, reload])
  const data = pack?.status === 'ok' ? pack.data : null
  useEffect(() => {
    if (!data) return
    const live = new Map(data.rows.map((row) => [row.id, row.stamp]))
    setPicked((old) => {
      const next = {}
      for (const [id, stamp] of Object.entries(old)) {
        if (live.get(id) === stamp) next[id] = stamp
      }
      return next
    })
  }, [data])
  const undo = data?.closed || []
  const names = new Map(s.projects.map((p) => [p.id, p.name]))
  const needle = query.trim().toLocaleLowerCase(intl())
  const scoped = (data?.rows || []).filter(
    (row) => !needle || (projectName(s, row.projectId) + ' ' + row.title).toLocaleLowerCase(intl()).includes(needle),
  )
  const visible = scoped.filter((row) => bucket === 'all' || row.state === bucket)
  const chosen = visible.filter((row) => picked[row.id] === row.stamp)
  const warn = chosen.some((row) => row.state === 'warn')
  const n = chosen.length
  const refresh = () => retry((x) => x + 1)
  const titlesOf = (items, rows) => {
    const map = new Map(rows.map((row) => [row.id, row.title]))
    return items.map((item) => ({ id: item.id, title: map.get(item.id) || item.id, error: item.error }))
  }
  const run = async (action, items, rows) => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    try {
      const result = await api('decide', { action, items })
      const done = result?.done || []
      const bad = result?.failed || []
      setFailed(titlesOf(bad, rows))
      const ok =
        action === 'accept'
          ? countLabel(done.length, 'iş onaylandı', 'job approved')
          : action === 'close'
            ? countLabel(done.length, 'iş kapatıldı', 'job closed')
            : countLabel(done.length, 'iş geri açıldı', 'job reopened')
      toast(bad.length ? ok + ' · ' + countLabel(bad.length, 'iş işlenemedi', 'job failed') : ok)
      refresh()
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  const ask = (action) => {
    if (!n || busy || lock.current) return
    if (action === 'accept' && warn) return
    const items = chosen.map((row) => ({ id: row.id, projectId: row.projectId, stamp: row.stamp }))
    const rows = chosen
    open('confirm', {
      title: action === 'accept' ? tx('Seçilen işleri onayla?') : tx('Seçilen işleri kapat?'),
      body: confirmBody(
        rows,
        action === 'accept'
          ? tx('Dosyalar uygulanmaz. Yalnız teslim onaylanır ve uygulama bundan öğrenir.')
          : tx('Dosyalara dokunulmaz, kayıt silinmez. Öğrenmede sayılmaz.'),
      ),
      confirm: action === 'accept' ? tx('Onayla') : tx('Kapat'),
      warning: action === 'close',
      action: () => run(action, items, rows),
    })
  }
  const undoClose = () => {
    if (!undo.length || busy || lock.current) return
    safe(() =>
      run(
        'reopen',
        undo.map((item) => ({ id: item.id, projectId: item.projectId })),
        undo.map((item) => ({ id: item.id, title: item.title || item.id })),
      ),
    )
  }
  return (
    <div className="decide">
      <div className="decide-tools">
        <label className="find expand">
          <Search size={16} />
          <input
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder={tx('Proje veya başlık ara')}
            aria-label={tx('Proje veya başlık ara')}
          />
        </label>
        <div className="decide-filters" role="group" aria-label={tx('Durum')}>
          {filters.map((key) => {
            const count = key === 'all' ? scoped.length : scoped.filter((row) => row.state === key).length
            return (
              <button key={key} type="button" aria-pressed={key === bucket} onClick={() => filter(key)} className={key}>
                {filterLabel(key)}
                <b>{count}</b>
              </button>
            )
          })}
        </div>
        <div className="decide-picks">
          <button
            type="button"
            className="btn"
            disabled={busy || !visible.length}
            onClick={() =>
              setPicked((old) => {
                const next = { ...old }
                for (const row of visible) next[row.id] = row.stamp
                return next
              })
            }
          >
            {tx('Görünenleri seç')}
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy || !Object.keys(picked).length}
            onClick={() => setPicked({})}
          >
            {tx('Seçimi temizle')}
          </button>
        </div>
      </div>
      {data && data.total > data.rows.length && (
        <small className="decide-total">
          {tx('Toplam')} {data.total}
        </small>
      )}
      {undo.length > 0 && (
        <div className="decide-undo" role="status">
          <span title={undo.map((item) => item.title).join('\n')}>
            {tx('Son kapatma') + ' · ' + countLabel(undo.length, 'iş', 'job')}
          </span>
          <button type="button" className="link" disabled={busy} onClick={undoClose}>
            {tx('Geri al')}
          </button>
        </div>
      )}
      {failed.length > 0 && (
        <div className="decide-failed" role="alert">
          {failed.map((row) => (
            <p key={row.id}>
              {row.title} · {row.error}
            </p>
          ))}
        </div>
      )}
      <div className="list scroll" aria-busy={pack?.status === 'load'}>
        {!pack || pack.status === 'load' ? (
          <div className="empty">
            <Spinner />
          </div>
        ) : pack.status === 'err' ? (
          <Empty
            action={
              <button type="button" className="btn" onClick={refresh}>
                {tx('Tekrar dene')}
              </button>
            }
          >
            {tx('İşlem tamamlanamadı.')}
          </Empty>
        ) : visible.length ? (
          visible.map((row) => (
            <DecideRow
              key={row.id}
              row={row}
              project={names.get(row.projectId)}
              checked={picked[row.id] === row.stamp}
              disabled={busy}
              onToggle={() =>
                setPicked((old) => {
                  const next = { ...old }
                  if (next[row.id] === row.stamp) delete next[row.id]
                  else next[row.id] = row.stamp
                  return next
                })
              }
            />
          ))
        ) : (
          <Empty
            icon={<ListChecks size={22} />}
            body={
              data.rows.length
                ? tx('Aramayı veya durum filtresini değiştir.')
                : tx('İnceleme bekleyen ekip işleri burada görünür.')
            }
          >
            {data.rows.length ? tx('Eşleşen görev yok') : tx('Onay bekleyen iş yok')}
          </Empty>
        )}
      </div>
      <div className="decide-foot">
        {warn && <small className="decide-warn">{tx('Uyarılı işler tek tek açılıp onaylanır.')}</small>}
        <button type="button" className="btn primary" disabled={busy || !n || warn} onClick={() => ask('accept')}>
          {tx('Seçilenleri onayla') + ' · ' + n}
        </button>
        <button type="button" className="btn" disabled={busy || !n} onClick={() => ask('close')}>
          {tx('Onaylamadan kapat') + ' · ' + n}
        </button>
      </div>
    </div>
  )
}
