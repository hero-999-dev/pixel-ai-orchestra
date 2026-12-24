import { useEffect, useEffectEvent, useState } from 'react'
import {
  ChartColumnIncreasing,
  ChevronLeft,
  ChevronRight,
  History,
  Layers,
  ListChecks,
  MessagesSquare,
  Plus,
  Search,
  X,
} from 'lucide-react'
import { useOffice, Icon, Tabs, Empty, Status, states, Spinner, dateTime } from './common.jsx'
import { OfficeQueue } from './queue.jsx'
import { DecideList } from './decide.jsx'
import { draftKey } from '../lib/drafts.mjs'
import { tx, countLabel, intl } from '../lib/i18n.mjs'
import './history.css'

export function HistoryEntry({ entry: r, grouped, onThread }) {
  const { p, j, drafts, act, go, setChat, analyze } = useOffice()
  const linked = grouped && r.turns > 1
  const draft = drafts.has(draftKey(p.id, r.id))
  const show = async () => {
    if ((await act('select', { job: r.id })) !== null) {
      setChat(true)
      go('office')
    }
  }
  return (
    <div
      className={'history-row ' + (j?.id === r.id || (linked && j?.thread === r.thread) ? 'selected' : '')}
    >
      <button className="listItem" onClick={show} title={linked ? r.firstTitle + '\n' + r.title : r.title}>
        <div className="expand">
          <b>{linked ? r.firstTitle : r.title}</b>
          {linked && <span className="last-message">{r.title}</span>}
          <small>
            {draft && <span className="draftlabel">{tx('Taslak')} · </span>}
            {dateTime(r.created)} · {r.mode === 'demo' ? tx('Prova') : tx('Canlı')} ·{' '}
            {countLabel(r.calls, 'çağrı', 'call')}
          </small>
        </div>
        <Status j={r} />
      </button>
      {linked && (
        <button
          className="thread-count"
          title={tx('Konuşmadaki mesajları göster')}
          onClick={() => onThread(r.thread)}
        >
          <MessagesSquare size={13} />
          {r.turns}
        </button>
      )}
      <Icon
        title={linked ? tx('Konuşmanın kullanımını incele') : tx('Bu görevin kullanımını incele')}
        onClick={() => analyze({ ...r, grouped: linked })}
      >
        <ChartColumnIncreasing size={16} />
      </Icon>
    </div>
  )
}
function SearchHistory() {
  const { s, safe, api, p } = useOffice()
  const [values, set] = useState({
    query: '',
    mode: '',
    status: '',
    kind: '',
    thread: '',
    grouped: p.kind === 'chat',
    page: 0,
  })
  const [result, display] = useState(null),
    [reload, retry] = useState(0)
  const { query, mode, status, kind, thread, grouped } = values
  const filter = (fields) => set((old) => ({ ...old, ...fields, page: 0 }))
  const key = JSON.stringify(values),
    wait = query ? 140 : 0
  const search = useEffectEvent(() => safe(() => api('history', values)))
  useEffect(() => {
    let on = true
    const handle = setTimeout(() => {
      search().then((data) => {
        if (on) display({ key, data })
      })
    }, wait)
    return () => {
      on = false
      clearTimeout(handle)
    }
  }, [key, wait, s.historyRevision, s.unsaved, reload])
  const ready = result?.key === key
  const data = ready ? result.data : null
  const active = !!(query || mode || kind || status || thread)
  const reset = () => filter({ query: '', mode: '', kind: '', status: '', thread: '' })
  const groupVisible = !(query.trim() || kind || status || thread)
  const page = (n) => set((old) => ({ ...old, page: n }))
  const number = (n) => n.toLocaleString(intl())
  return (
    <>
      <div className="history-tools">
        <label className="find">
          <Search size={16} />
          <input
            maxLength={160}
            value={query}
            onChange={(e) => filter({ query: e.target.value })}
            placeholder={tx('Tüm başlıklarda ara')}
          />
        </label>
        <select
          aria-label={tx('Çalışma biçimi')}
          value={mode}
          onChange={(e) => filter({ mode: e.target.value })}
        >
          <option value="">{tx('Tüm modlar')}</option>
          <option value="live">{tx('Canlı')}</option>
          <option value="demo">{tx('Prova')}</option>
        </select>
        <select
          aria-label={tx('Çalışma türü')}
          value={kind}
          onChange={(e) => filter({ kind: e.target.value })}
        >
          <option value="">{tx('Tüm türler')}</option>
          <option value="chat">{tx('Tek model')}</option>
          <option value="team">{tx('Ekip çalışması')}</option>
        </select>
        <select
          aria-label={tx('Görev durumu')}
          value={status}
          onChange={(e) => filter({ status: e.target.value })}
        >
          <option value="">{tx('Tüm durumlar')}</option>
          {Object.keys(states).map((k) => (
            <option key={k} value={k}>
              {k === 'done' ? tx('Tamamlandı') : states[k]}
            </option>
          ))}
        </select>
        {active && (
          <Icon title={tx('Filtreleri temizle')} onClick={reset}>
            <X size={15} />
          </Icon>
        )}
      </div>
      <div className="history-scope">
        {thread ? (
          <button className="link" onClick={() => filter({ thread: '' })}>
            <ChevronLeft size={15} />
            {tx('Tüm konuşmalara dön')}
          </button>
        ) : groupVisible ? (
          <Tabs
            tabs={[
              [true, tx('Konuşmalar'), MessagesSquare],
              [false, tx('Tek tek'), History],
            ]}
            value={grouped}
            onChange={(v) => filter({ grouped: v })}
          />
        ) : (
          <small>{tx('Eşleşen mesajlar ve görevler')}</small>
        )}
        {data && <small>{countLabel(number(data.total), 'sonuç', 'result')}</small>}
      </div>
      <div className="list scroll" key={key} aria-busy={!ready}>
        {!ready ? (
          <div className="empty">
            <Spinner />
          </div>
        ) : !data ? (
          <Empty
            action={
              <button className="btn" onClick={() => retry((x) => x + 1)}>
                {tx('Tekrar dene')}
              </button>
            }
          >
            {tx('İşlem tamamlanamadı.')}
          </Empty>
        ) : data.rows.length ? (
          data.rows.map((r) => (
            <HistoryEntry
              key={r.id}
              entry={r}
              grouped={data.grouped}
              onThread={(id) => filter({ thread: id })}
            />
          ))
        ) : (
          <Empty
            icon={<History size={22} />}
            body={
              active
                ? tx('Farklı bir arama deneyebilirsin.')
                : tx('Sohbette bir görev başlat. Tamamlanan ve bekleyen işleri burada bulabilirsin.')
            }
          >
            {tx('Görev bulunamadı')}
          </Empty>
        )}
      </div>
      {data?.pages > 1 && (
        <div className="history-paging">
          <small>
            {number(data.offset + 1)}–{number(data.offset + data.rows.length)} / {number(data.total)}
          </small>
          <Icon title={tx('Önceki sayfa')} disabled={!data.page} onClick={() => page(data.page - 1)}>
            <ChevronLeft size={16} />
          </Icon>
          <b>
            {number(data.page + 1)} / {number(data.pages)}
          </b>
          <Icon
            title={tx('Sonraki sayfa')}
            disabled={data.page >= data.pages - 1}
            onClick={() => page(data.page + 1)}
          >
            <ChevronRight size={16} />
          </Icon>
        </div>
      )}
    </>
  )
}
export function RunHistory() {
  const { s, p, act, go, setChat, tab } = useOffice()
  const undecided = s.work.filter((x) => x.status === 'review' && !x.testing).length
  return (
    <div className="pages taskpages">
      <div className="listhead">
        <Tabs
          tabs={[
            ['history', p.kind === 'chat' ? tx('Sohbet geçmişi') : tx('Bu proje')],
            ['queue', tx('Ofis sırası') + ' · ' + s.work.length, Layers],
            ['decide', tx('Onayını bekleyen') + ' · ' + undecided, ListChecks],
          ]}
          value={tab}
          onChange={go}
        />
        <button
          className="btn primary"
          onClick={async () => {
            if ((await act('select', { job: null })) !== null) {
              setChat(true)
              go('office')
            }
          }}
        >
          <Plus size={16} />
          {p.kind === 'chat' ? tx('Yeni sohbet') : tx('Yeni görev')}
        </button>
      </div>
      {tab === 'queue' ? <OfficeQueue /> : tab === 'decide' ? <DecideList /> : <SearchHistory key={p.id} />}
    </div>
  )
}
