import { tx, say, labels, percent, intl, countLabel, LANGUAGES } from '../lib/i18n.mjs'
import React, { Fragment, useEffect, useEffectEvent, useState } from 'react'
import { displayModel, effortLabel, hostedVariant, siblingEfforts, modelLabel } from '../lib/model-labels.mjs'
import { tones } from 'pomo-stage'
import { benchmark, benchmarkSources } from '../lib/benchmarks.mjs'
import { recentPerformance } from '../lib/efficiency.mjs'
import { accountPicks, dropAll, leastMembers, pickAll, toggleAccount } from '../lib/team-pick.mjs'
import { duration } from '../lib/console.mjs'
import { voicesOf } from '../lib/discuss.mjs'
import { isSpent, pickAsk, singleClick } from '../lib/rest.mjs'
import { discussing } from './discussion.jsx'
import { PersonFeed } from './person.jsx'
import { Unusual } from './forecast.jsx'
import { REACHES, reachNames, reachOf } from '../lib/reach.mjs'
import {
  Activity,
  AudioLines,
  Check,
  ChevronRight,
  Clock3,
  Crown,
  FolderOpen,
  FolderPlus,
  Gauge,
  GitBranch,
  LockKeyhole,
  Moon,
  Plus,
  RefreshCw,
  Search,
  ChevronDown,
  Settings,
  UsersRound,
  X,
} from 'lucide-react'
import {
  titles,
  providers,
  shortModel,
  periods,
  estimateCalls,
  distinctModels,
  supportedImage,
  isPaid,
  normalizeRules,
  levelsFor,
  keepsUltracode,
  seatName,
  listing,
  visibleAccount,
  seatFor,
} from '../lib/catalog.mjs'
import { ULTRACODE } from '../lib/ultracode.mjs'
import {
  useOffice,
  Avatar,
  Icon,
  Tabs,
  Header,
  Empty,
  Dot,
  Spinner,
  dateTime,
  left,
  activity,
  Progress,
  Modal,
  Toggle,
  Field,
  amount,
} from './common.jsx'
function Save({ close, action, label = tx('Kaydet'), disabled = false }) {
  const { safe } = useOffice()
  const [wait, set] = useState(false)
  return (
    <>
      <button className="btn" onClick={close}>
        {tx('Vazgeç')}
      </button>
      <button
        className="btn primary"
        disabled={disabled || wait}
        onClick={() => {
          set(true)
          safe(async () => {
            await action()
            close()
          }).finally(() => set(false))
        }}
      >
        {wait ? <Spinner /> : <Check size={15} />}
        {label}
      </button>
    </>
  )
}
export function Add({ close }) {
  const { s, api, safe, go, teamFor } = useOffice()
  const [name, set] = useState('')
  // A new project asks who works on it. A folder that is already connected only opens.
  const added = (id) => {
    if (!id) return
    go('office')
    if (!s.projects.some((x) => x.id === id)) teamFor(id)
  }
  return (
    <Modal title={tx('Proje ekle')} icon={<FolderPlus size={20} />} close={close} width={480}>
      <button
        className="callout row"
        onClick={() =>
          safe(async () => added(await api('pick')))
        }
      >
        <FolderOpen size={23} />
        <div className="expand">
          <b>{tx('Bilgisayarımdan klasör seç')}</b>
          <p>{tx('Dosyaları önizle, kaynak seç ve onayladığın değişiklikleri uygula.')}</p>
        </div>
        <ChevronRight size={17} />
      </button>
      <div className="rule" />
      <h3>{tx('Klasörsüz çalışma alanı')}</h3>
      <p>{tx('Fikir alışverişi ve raporlar için ayrı bir masa aç.')}</p>
      <div className="row addline">
        <input
          className="expand"
          placeholder={tx('Proje adı')}
          maxLength={70}
          value={name}
          onChange={(e) => set(e.target.value)}
        />
        <button
          disabled={!name.trim()}
          className="btn primary"
          onClick={() =>
            safe(async () => added(await api('new', { name })))
          }
        >
          <Plus size={16} />
          {tx('Oluştur')}
        </button>
      </div>
    </Modal>
  )
}
export function Team({ close, bossOnly = false }) {
  const { s, p, open, api, safe } = useOffice()
  const [ids, set] = useState(p.members),
    [boss, leader] = useState(p.boss),
    [name, rename] = useState(p.name)
  const [tab, go] = useState('all')
  const [query, search] = useState('')
  const [stuck, hold] = useState(false)
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const seats = listing(s.roster).filter((a) => visibleAccount(a.pool, s))
  const least = leastMembers(p)
  // The rows for listed models need the lists; a recent answer comes back at once.
  const readLists = useEffectEvent(() => {
    for (const pool of ['claude', 'mistral'])
      if (s.connections[pool]?.ready && !s.general.policies[pool]?.off) api('modelList', { pool }).catch(() => {})
  })
  useEffect(() => {
    readLists()
  }, [])
  const pick = (next) => {
    hold(false)
    set(next)
  }
  // Paid API seats join in bulk only from their own tab.
  const bulk = (list) => (tab === 'cost' ? list : list.filter((a) => !isPaid(a.pool)))
  const rows = seats
    .filter((a) =>
      bossOnly ? a.enabled : tab === 'all' || (tab === 'plans' ? !isPaid(a.pool) : isPaid(a.pool)),
    )
    .filter((a) =>
      terms.every((t) =>
        [displayModel(a), a.name, a.model, providers[a.pool].name, a.role]
          .join(' ')
          .toLowerCase()
          .includes(t),
      ),
    )
  const n = ids.filter((id) => s.limits[id].ready).length
  return (
    <Modal
      title={bossOnly ? tx('Yönetici seç') : tx('Proje ekibi')}
      icon={bossOnly ? <Crown size={20} /> : <UsersRound size={20} />}
      width={bossOnly ? 530 : 740}
      close={close}
      sub={
        bossOnly
          ? tx('Seçtiğin yönetici yeni görevi planlar ve teslimi derler.')
          : tx('Her projede farklı yönetici ve farklı çalışanlar kullanabilirsin.')
      }
      foot={
        bossOnly ? (
          <button className="btn" onClick={() => open('team')}>
            {tx('Ekibi düzenle')}
          </button>
        ) : (
          <>
            <span className="muted expand">
              {countLabel(ids.length, 'üye', 'member')}
              {' · '}
              {countLabel(n, 'uygun bağlantı', 'available', 'available')}
              {ids.length < least && (
                <b className="teamshort">
                  {' · '}
                  {say('Bu çalışma biçimi için en az {n} kişi seç.', { n: least })}
                </b>
              )}
            </span>
            <Save
              close={close}
              disabled={ids.length < least}
              action={() => api('project', { members: ids, boss, name })}
            />
          </>
        )
      }
    >
      {!bossOnly && (
        <>
          {p.kind !== 'chat' && <Field label={tx('Proje adı')} value={name} onChange={rename} />}
          {p.dir && <small className="path">{p.dir}</small>}
          <div className="row split sectiongap">
            <Tabs
              tabs={[
                ['all', tx('Tümü')],
                ['plans', tx('Abonelik ve CLI')],
                ['cost', tx('Ücretli API')],
              ]}
              value={tab}
              onChange={go}
            />
            <button className="link" onClick={() => open('limits')}>
              {tx('Limitler ')}
              <ChevronRight size={14} />
            </button>
          </div>
          <p>
            {tx(
              'Canlı modda görev metni ve seçtiğin kaynaklar bu ekipteki sağlayıcılara aktarılabilir. CLI varlığı oturum durumunu kesinleştirmez.',
            )}
          </p>
        </>
      )}
      <div className="row roster-search">
        <Search size={15} />
        <input
          aria-label={tx('Model veya bağlantı ara')}
          placeholder={tx('Model veya bağlantı ara')}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <button
          type="button"
          className={'link ' + (query === 'Gemini' ? 'active' : '')}
          aria-pressed={query === 'Gemini'}
          onClick={() => search(query === 'Gemini' ? '' : 'Gemini')}
        >
          Gemini
        </button>
        <small>{rows.length}</small>
      </div>
      {!bossOnly && (
        <div className="teampick">
          <div className="accountpicks" role="group" aria-label={tx('Hesaba göre seç')}>
            {accountPicks(rows, ids).map((g) => (
              <button
                key={g.pool}
                type="button"
                className={g.state}
                aria-pressed={g.state === 'all' ? true : g.state === 'some' ? 'mixed' : false}
                onClick={() => pick(toggleAccount(ids, g, boss))}
              >
                {providers[g.pool].name}{' '}
                <em>
                  {g.on}/{g.seats.length}
                </em>
              </button>
            ))}
          </div>
          <button type="button" className="link" disabled={!bulk(rows).length} onClick={() => pick(pickAll(ids, bulk(rows)))}>
            {tx('Listedekileri seç')}
          </button>
          <button type="button" className="link" onClick={() => pick(dropAll(ids, s.roster, boss))}>
            {tx('Yalnız yönetici kalsın')}
          </button>
        </div>
      )}
      {stuck && (
        <p className="teamstuck" role="status">
          {tx('Yönetici ekipten çıkarılamaz. Önce taç simgesiyle başka birini yönetici yap.')}
        </p>
      )}
      {!rows.length && <p>{tx('Eşleşen model yok.')}</p>}
      {[rows.filter((a) => a.listed), rows.filter((a) => !a.listed)].map((group, part) => !!group.length && (
        <Fragment key={part}>
          {!part && <h3 className="teamgroup">{tx('Hesabındaki diğer modeller')}</h3>}
          {!!part && rows.some((a) => a.listed) && <h3 className="teamgroup">{tx('Çalışanlar')}</h3>}
      <div className={'teamgrid ' + (bossOnly ? 'one' : '')}>
        {group.map((a) => {
          const q = s.limits[a.id],
            on = ids.includes(a.id),
            isBoss = boss === a.id
          const select = () => {
            if (bossOnly) {
              safe(async () => {
                await api('project', { boss: a.id })
                close()
              })
              return
            }
            if (isBoss) return hold(true)
            pick(on ? ids.filter((id) => id !== a.id) : [...ids, a.id])
          }
          return (
            <div key={a.id} className={'teammate ' + ((on && !bossOnly) || isBoss ? 'selected' : '')}>
              <button
                className="teamselect"
                aria-pressed={bossOnly ? isBoss : on}
                onClick={select}
                title={displayModel(a) + ' · ' + shortModel(a) + ' · ' + (q.reason || tx('Uygun'))}
              >
                {!bossOnly && (
                  <span className={'checkmark ' + (on ? 'checked' : '')}>{on && <Check size={12} />}</span>
                )}
                <Avatar a={a} size={33} />
                <div className="expand">
                  <b>{displayModel(a)}</b>
                  <small>
                    {providers[a.pool].name} {supportedImage(a) && tx('· Görsel')}
                  </small>
                  <small>{shortModel(a)}</small>
                </div>
                {bossOnly && (
                  <>
                    <Dot status={q.ready ? 'ok' : q.until ? 'sleep' : 'off'} />
                    {isBoss && <Crown className="gold" size={16} />}
                  </>
                )}
              </button>
              {!bossOnly && (
                <>
                  <Icon
                    title={isBoss ? tx('Yönetici') : tx('Yönetici yap')}
                    className={isBoss ? 'gold' : ''}
                    onClick={() => {
                      leader(a.id)
                      pick(on ? ids : [...ids, a.id])
                    }}
                  >
                    <Crown size={15} />
                  </Icon>
                  <Icon
                    title={say('{name} modelini ve görünümünü düzenle', { name: a.name })}
                    onClick={() => open('person', { id: a.id })}
                  >
                    <Settings size={15} />
                  </Icon>
                </>
              )}
            </div>
          )
        })}
      </div>
        </Fragment>
      ))}
    </Modal>
  )
}
export function ModelChoices({ person, model, select }) {
  const { s, safe, api } = useOffice()
  const pool = person.pool
  const available =
    ['cursor', 'google', 'grok', 'codex', 'claude', 'mistral'].includes(pool) &&
    s.connections[pool]?.ready &&
    !s.general.policies[pool]?.off
  // The list is open from the start: behind a link nobody found the new models.
  const [shown, show] = useState(available),
    [reading, load] = useState(false),
    [search, filter] = useState('')
  const [source, set] = useState(null)
  const base = seatFor(person.id)
  // A renewal that ends after the answer reaches the open picker through the state.
  const known = s.modelLists?.[pool] || source?.models || []
  const terms = search.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const nameFor = (name) => modelLabel({ model: name, effort: levelsFor(pool, name, s.capabilities).default })
  const found = known.filter((name) =>
    terms.every((t) => (name + ' ' + nameFor(name)).toLowerCase().includes(t)),
  )
  const read = async (refresh = false) => {
    if (reading) return
    load(true)
    const list = await safe(() => api('modelList', { pool, refresh }))
    if (list) set(list)
    load(false)
  }
  const readFirst = useEffectEvent(() => read())
  useEffect(() => {
    if (available) readFirst()
  }, [available, pool])
  const pick = (name) => {
    select(name)
    filter('')
  }
  const title =
    source?.access === 'catalogue'
      ? tx('CLI model listesi')
      : source?.access === 'local'
        ? tx('Yerel model listesi')
        : tx('Hazır kimlikler')
  if (!available && !base?.model) return null
  return (
    <section className="model-choices">
      <div className="row split">
        <button
          type="button"
          className="link"
          aria-expanded={shown}
          onClick={() => {
            if (!shown && !source) read()
            show(!shown)
          }}
        >
          {shown ? <ChevronDown size={14} /> : <Search size={14} />}
          {tx('Listeden seç')}
        </button>
        {base?.model && base.model !== model && (
          <button
            type="button"
            className="link model-default"
            title={base.model}
            onClick={() => pick(base.model)}
          >
            {tx('Varsayılana dön')}
          </button>
        )}
      </div>
      {shown && (
        <div className="choices-box">
          <div className="row split">
            <b>
              {title}
              {source || known.length ? ' · ' + found.length + ' / ' + known.length : ''}
            </b>
            {available && (
              <Icon title={tx('Listeyi yenile')} disabled={reading} onClick={() => read(true)}>
                <RefreshCw size={13} />
              </Icon>
            )}
          </div>
          {reading && !known.length ? (
            <div className="row">
              <Spinner />
              {tx('Model listesi okunuyor…')}
            </div>
          ) : (
            <>
              {available && source && !['catalogue', 'local'].includes(source.access) && (
                <small className="warn">
                  {tx('Hesap listesi alınamadı. Hazır kimlikleri kullanabilir veya elle girebilirsin.')}
                </small>
              )}
              {known.length > 4 && (
                <input
                  className="choices-search"
                  aria-label={tx('Model ara')}
                  placeholder={tx('Model ara')}
                  value={search}
                  onChange={(e) => filter(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && found.length === 1) {
                      e.preventDefault()
                      pick(found[0])
                    }
                  }}
                />
              )}
              <div className="choices-list scroll">
                {found.map((name) => (
                  <button type="button" aria-pressed={name === model} key={name} onClick={() => pick(name)}>
                    <span className="catalog-model">
                      <b>{nameFor(name)}</b>
                      <small>{name}</small>
                    </span>
                    {name === model && <Check size={14} />}
                  </button>
                ))}
                {!found.length && <small>{tx('Eşleşen model yok.')}</small>}
              </div>
              <small>{tx('Liste, anlık erişimi veya kalan kotayı doğrulamaz. Bağlantı aynı kalır.')}</small>
            </>
          )}
        </div>
      )}
    </section>
  )
}
function Scores({ agent }) {
  const { s } = useOffice()
  const r = recentPerformance(s.book, agent)
  const m = benchmark(agent)
  const text = (n) =>
    n == null ? '—' : new Intl.NumberFormat(intl(), { maximumFractionDigits: 1 }).format(n)
  return (
    <section className="benchpanel">
      <div className="row split">
        <b>{tx('Model ölçümleri')}</b>
        <small>{benchmarkSources.asOf}</small>
      </div>
      <div className="scoregrid">
        {[
          [tx('Genel'), m.overall],
          [tx('Ajan'), m.agentic],
          [tx('Kod'), m.code],
          [tx('Muhakeme'), m.reasoning],
        ].map(([label, n]) => (
          <div key={label} title={benchmarkSources.bench}>
            <small>{label}</small>
            <strong>{text(n)}</strong>
          </div>
        ))}
        <div title={benchmarkSources.cursor}>
          <small>CursorBench {benchmarkSources.version}</small>
          <strong>{m.cursor == null ? '—' : percent(m.cursor, 1)}</strong>
        </div>
      </div>
      <small>
        {m.family ? tx('BenchLM puanı model ailesine aittir.') : tx('İlk dört değer BenchLM puanıdır.')}{' '}
        {tx(
          'CursorBench kod başarısı tam düşünme düzeyiyle eşleşirse gösterilir. Çizgi, ölçüm olmadığını belirtir.',
        )}
      </small>
      <div className="row split">
        <b>{tx('Bu bilgisayarda canlı kullanım')}</b>
        <small>{tx('Son 150 deneme içinde')}</small>
      </div>
      {r.calls ? (
        <>
          <div className="scoregrid localscores">
            {[
              [tx('Başarılı çağrı'), r.ok + '/' + r.calls],
              [tx('Ortanca süre'), r.medianMs === null ? '—' : duration(r.medianMs)],
              [tx('Ortanca token'), text(r.medianTokens)],
              [tx('Son ölçüm'), text(r.recent)],
            ].map(([label, value]) => (
              <div key={label}>
                <small>{label}</small>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
          <small>
            {tx('Aynı abonelik, model ve düşünme düzeyi. Ortancalar başarılı çağrılara aittir.')}
            {!!r.ok && (
              <>
                {' '}
                {tx('Token bildiren')} {r.reported}/{r.ok}.
              </>
            )}
            {r.reasoning !== null && (
              <>
                {' '}
                {tx('Son ölçümdeki düşünme tokenı')} <b>{text(r.reasoning)}</b>.
              </>
            )}
          </small>
        </>
      ) : (
        <small>{tx('Bu abonelik, model ve düşünme düzeyinde tamamlanmış canlı çağrı yok.')}</small>
      )}
      <Unusual agent={agent} />
    </section>
  )
}
export function Person({ id, close, composeFor }) {
  const { s, p, j, open, api, now } = useOffice()
  const a = s.roster.find((a) => a.id === id)
  const [model, setModel] = useState(a.model),
    [requested, setEffort] = useState(s.general.overrides[id]?.effort || ''),
    [name, rename] = useState(s.general.overrides[id]?.name || ''),
    [look, dress] = useState(a.look),
    [reach, setReach] = useState(reachOf(s.general.overrides[id]?.reach))
  const base = seatFor(id)
  const cli = !!providers[a.pool]?.cli
  const levels = levelsFor(a.pool, model, s.capabilities)
  const change = (value) => {
    setModel(value)
    setEffort('')
  }
  // PAO-70A: a chosen Ultracode stays visible when the installed CLI lacks it.
  const lost = !levels.options.includes(ULTRACODE) && keepsUltracode(a.pool, model, requested, s.capabilities)
  const explicit = lost || levels.options.includes(requested) ? requested : ''
  const effort = explicit || levels.default
  const known = s.modelLists?.[a.pool] || s.connections[a.pool]?.models || []
  const variants = ['google', 'cursor', 'grok'].includes(a.pool) ? siblingEfforts(model, known) : []
  const q = s.limits[id]
  const current = activity(s, p, j, a, now)
  return (
    <Modal
      title={displayModel({ ...a, model, effort, alias: name.trim() }) || base.name}
      icon={<Avatar a={{ ...a, look }} size={44} />}
      sub={a.role + ' · ' + providers[a.pool].name}
      close={close}
      width={1140}
      flat
      foot={
        <Save
          close={close}
          action={() =>
            api('settings', { overrides: { [id]: { model, effort: explicit, look, name, reach: cli ? reach : 'answer' } } })
          }
        />
      }
    >
      <div className="person-room">
        <div className="person-config scroll">
          <div className="row split">
            <b>
              {a.id === p.boss ? tx('Proje yöneticisi') : a.enabled ? tx('Ekip üyesi') : tx('Ekipte kapalı')}
            </b>
            <span className="row">
              {cli && reach !== 'answer' && (
                <span className="chip">
                  <LockKeyhole size={13} />
                  {reachNames[reach]}
                </span>
              )}
              <span className="chip">
                <Dot status={current.state} />
                {current.text}
              </span>
            </span>
          </div>
          <div className="rule" />
          <label className="field">
            {tx('Model kimliği')}
            <input
              value={model}
              placeholder={tx('CLI varsayılanı')}
              maxLength={88}
              readOnly={!!a.listed}
              onChange={(e) => change(e.target.value)}
            />
          </label>
          {!a.listed && <ModelChoices person={a} model={model} select={change} />}
          <div className="thinking-control">
            <label htmlFor="thinking-level">{tx('Düşünme düzeyi')}</label>
            {levels.options.length ? (
              <select id="thinking-level" value={explicit} onChange={(e) => setEffort(e.target.value)}>
                <option value="">
                  {[tx('Varsayılan'), effortLabel(levels.default)].filter(Boolean).join(' · ')}
                </option>
                {[...levels.options, ...(lost ? [ULTRACODE] : [])].map((v) => (
                  <option key={v} value={v}>
                    {effortLabel(v)}
                  </option>
                ))}
              </select>
            ) : variants.length > 1 && variants.includes(model) ? (
              <select id="thinking-level" value={model} onChange={(e) => change(e.target.value)}>
                {variants.map((v) => (
                  <option key={v} value={v}>
                    {effortLabel(hostedVariant(v).effort)}
                  </option>
                ))}
              </select>
            ) : (
              <span className="chip">{effortLabel(effort) || tx('Sağlayıcı varsayılanı')}</span>
            )}
          </div>
          {explicit === ULTRACODE && (
            <p className="accountnote">
              {lost
                ? tx('Kurulu Claude Code sürümünde Ultracode yok.') + ' ' + tx('Bu kişi Medium ile çalışır.')
                : tx(
                    'Claude işi kendi alt ajanlarına böler. Daha uzun sürer ve limitini daha hızlı tüketir. Proje klasörünü okuyabilmesi gerekir; yoksa Medium çalışır.',
                  )}
            </p>
          )}
          <div className="thinking-control">
            <label htmlFor="reach-level">{tx('Erişim düzeyi')}</label>
            {cli ? (
              <select id="reach-level" value={reach} onChange={(e) => setReach(e.target.value)}>
                {REACHES.map((v) => (
                  <option key={v} value={v}>
                    {reachNames[v]}
                  </option>
                ))}
              </select>
            ) : (
              <span className="chip">{reachNames.answer}</span>
            )}
          </div>
          {cli && reach === 'full' && <div className="warningbox">{fullWarning()}</div>}
          <div className="rule" />
          <Scores agent={{ ...a, model, effort }} />
          <button className="btn cardjump" onClick={() => open('performance', { id })}>
            <Activity size={15} />
            {tx('Bu projedeki performans')}
            <span className="expand" />
            {countLabel(s.profiles?.[id]?.calls || 0, 'çağrı', 'call')}
            <ChevronRight size={14} />
          </button>
          <h3>{tx('Canlı bağlantı')}</h3>
          {a.pool === 'cursor' && s.snapshot?.providers?.cursor?.status === 'managed_login' && (
            <p className="accountnote">
              {tx(
                'Cursor oturumu sistem tarafından korunuyor. Aylık tutar doğrulanamadı. CLI erişimi ayrı denetlenir.',
              )}
            </p>
          )}
          <p>
            {q.reason ||
              (!q.known
                ? tx('Kullanım ölçümü yok. Yerel kurallar geçerli.')
                : tx('Güncel kullanım bilgisi var.'))}
          </p>
          {q.until > now && (
            <div className="warningbox">
              <Moon size={16} />
              {tx('Uyanış · ')}
              {dateTime(q.until)} · {left(q.until, now)}
            </div>
          )}
          <QuotaRows q={q} />
          <button className="link sectiongap" onClick={() => open('limits', { pool: a.pool })}>
            {tx('Bağlantıyı yönet ')}
            <ChevronRight size={14} />
          </button>
          <div className="rule" />
          <label className="field">
            {tx('Ofisteki ad')}
            <input
              value={name}
              maxLength={24}
              placeholder={seatName(base, model)}
              onChange={(e) => rename(e.target.value)}
            />
          </label>
          <p>
            {tx(
              'Sağlayıcının hesabında tanıdığı kimliği yaz. Bu değişiklik bu modelin kullanıldığı tüm projelerin yeni görevleri için geçerli.',
            )}
          </p>
          <Header>{tx('Karakter görünümü')}</Header>
          <div className="looks">
            {tones.map((_, i) => (
              <button
                key={i}
                title={tx('Görünüm ') + (i + 1)}
                className={look === i ? 'on' : ''}
                onClick={() => dress(i)}
              >
                <Avatar a={{ look: i }} size={32} />
              </button>
            ))}
          </div>
        </div>
        <PersonFeed key={p.id + ':' + p.mode + ':' + id} agent={a} composeFor={composeFor} />
      </div>
    </Modal>
  )
}
// PAO-69A rule 2: one voice per model. Further seats of it are only backup connections.
function Voices({ members, vote }) {
  const voices = voicesOf(members)
  const seat = (id) => members.find((a) => a.id === id)
  const twins = voices.filter((v) => v.seats.length > 1)
  return (
    <div className="decision">
      <b>
        {tx('Tartışma')} · {countLabel(voices.length, 'ses', 'voice')}
      </b>
      <p>
        {vote
          ? tx('Her model her turda bir kez konuşur. Yönetici seçenekleri yazar, her model bir oy verir. Kimse dosya değiştirmez.')
          : tx(
              'Her model her turda bir kez konuşur. Yönetici sonunda tek bir plan yazar. Kimse dosya değiştirmez.',
            )}
      </p>
      {!!twins.length && (
        <div className="voicelist">
          {twins.map((v) => (
            <div key={v.id}>
              <b>{displayModel(seat(v.seats[0]), { compact: true })}</b>
              <span>{v.seats.map((id) => providers[seat(id).pool]?.name).join(' + ')}</span>
              <small>{tx('aynı model, tek ses')}</small>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
export function Rules({ close }) {
  const { p, s, api } = useOffice(),
    [r, set] = useState(p.rules)
  const patch = (k, n) => set((x) => ({ ...x, [k]: n }))
  const next = normalizeRules(r),
    members = s.roster.filter((a) => p.members.includes(a.id)),
    talk = discussing(p),
    calls = estimateCalls(next, p.direct, talk ? distinctModels(members) : 0)
  const invalidCost = next.apiRouting !== 'off' && (Number(r.apiLimit) < 0 || Number(r.apiLimit) > 100000)
  // docs/karar-PAO-23A.md rule 1: empty, or a whole number in range. Never clamped.
  const invalidTarget = r.tokenTarget != null && r.tokenTarget !== '' && next.tokenTarget == null
  return (
    <Modal
      title={tx('İş akışı')}
      icon={<GitBranch size={19} />}
      sub={p.name + tx(' · Yeni görevler')}
      close={close}
      width={610}
      foot={
        <Save
          disabled={invalidCost || invalidTarget || (!p.smart && !p.direct && !next.pair && !talk && next.reviewers > p.members.length)}
          close={close}
          action={() => api('project', { rules: next })}
        />
      }
    >
      {p.smart && (
        <div className="decision">
          <b>{tx('Akıllı dağılım')}</b>
          <p>
            {tx(
              'Kısa görev bir çağrı kullanır. İkinci göz gerektiğinde iki çağrı planlanır. Küçük ekip işi böler, birleştirir ve denetler. Tam ekipte eleştiri ve oylama da var.',
            )}
          </p>
          <small>
            {tx(
              'İş kolu ve inceleyen sayıları üst sınırdır. Plan onayı açıksa kısa görevlerde de plan hazırlanır.',
            )}
          </small>
        </div>
      )}
      {talk && <Voices members={members} vote={next.discussEnd === 'vote'} />}
      {talk && (
        <div className="discussend">
          <b>{tx('Tartışmanın sonu')}</b>
          <Tabs
            value={next.discussEnd}
            onChange={(v) => patch('discussEnd', v)}
            tabs={[
              ['plan', tx('Planlama')],
              ['vote', tx('Oylama')],
            ]}
          />
          <p className="target-hint">
            {next.discussEnd === 'vote'
              ? tx('Yönetici 2-5 seçenek yazar. Modeller birbirinin oyunu görmeden seçer, oyları uygulama sayar. Eşitlikte seçimi sen yaparsın. Herkes önceden anlaşırsa oylama yerine ortak plan yazılır.')
              : tx('Yönetici tartışmadan tek bir ortak plan çıkarır.')}
          </p>
        </div>
      )}
      {!p.smart && !p.direct && !talk && (
        <Toggle
          label={tx('Üret ve denetle · 2 çağrı')}
          on={next.pair}
          onChange={(v) => patch('pair', v)}
          description={tx(
            'Yönetici doğrudan teslimi üretir. İkinci model denetler. Plan, ara turlar ve oylama atlanır. Her aşama en fazla bir çağrı kullanır.',
          )}
        />
      )}
      <div className="numbers">
        {[
          ['parts', tx('İş kolu'), 1, 5],
          ['parallel', tx('Eşzamanlı iş'), 1, 5],
          ['rounds', tx('Eleştiri turu'), 1, 3],
          ['reviewers', next.reviewAll ? tx('Bağımsız oy') : tx('İnceleyen ve oy'), 1, 4],
          ['discussRounds', tx('Tartışma turu'), 2, 3],
          ['maxCalls', tx('Çağrı tavanı'), 2, 96],
        ]
          .filter(([k]) =>
            talk
              ? ['discussRounds', 'parallel', 'maxCalls'].includes(k)
              : k === 'discussRounds'
                ? false
                : p.smart
                  ? k !== 'rounds'
                  : p.direct
                    ? k === 'maxCalls'
                    : !next.pair,
          )
          .map(([k, label, min, max]) => (
            <Field
              key={k}
              type="number"
              label={label}
              min={min}
              max={max}
              value={r[k]}
              onChange={(v) => patch(k, v)}
            />
          ))}
      </div>
      {!p.smart && (
        <div className={'calc ' + (calls > next.maxCalls ? 'caution' : '')}>
          <Activity size={17} />
          {say('Hatasız akışta {calls}', { calls: countLabel(calls, 'çağrı', 'call') })} ·{' '}
          {!p.direct && next.pair
            ? tx('Otomatik tekrar yok')
            : talk && calls > next.maxCalls
              ? tx('Göndermeden önce bu sayıyı onaylarsın')
              : calls > next.maxCalls
                ? tx('Tavan erken durduracak')
                : countLabel(next.maxCalls - calls, 'ek deneme payı', 'retry available', 'retries available')}
        </div>
      )}
      {!p.smart && !p.direct && !next.pair && !talk && next.reviewers > p.members.length && (
        <p className="warn">{tx('Bağımsız oy kullanabilecek ekip üyesi sayısı yetersiz.')}</p>
      )}
      {p.smart && !p.direct && (
        <Toggle
          label={tx('Önce lider karar versin')}
          on={next.leader}
          onChange={(v) => patch('leader', v)}
          description={
            next.autoHandoff && next.benchmarks
              ? tx(
                  'Yönetici isteği okur, işin hafif mi riskli mi olduğuna ve kimin yazacağına karar verir. İş başına bir kısa çağrı ekler. Denetim yalnız yerel test geçerse atlanır.',
                )
              : tx('Çalışması için "Otomatik devir" ve "Görev türüne göre model seçimi" açık olmalı.')
          }
        />
      )}
      <Toggle
        label={tx('Otomatik devir')}
        on={r.autoHandoff}
        onChange={(v) => patch('autoHandoff', v)}
        description={
          !p.direct && next.pair
            ? tx(
                'Yönetici çağrı öncesinde uygun değilse başka bir model seçilebilir. Çağrıdan sonra yeniden deneme yapılmaz.',
              )
            : tx(
                'Kota veya sağlayıcı hatasında uygun ekip arkadaşı devralır. Yönetici de gerekirse değişebilir.',
              )
        }
      />
      {!p.direct && !talk && (
        <Toggle
          label={tx('Aşırı tüketen çağrıyı durdur')}
          on={r.callCeiling}
          onChange={(v) => patch('callCeiling', v)}
          description={tx(
            'Yalnız GLM ve Mistral ekip adımlarını durdurur ve işi başka modele devreder. Sohbetlere dokunmaz. "Otomatik devir" açık olmalı.',
          )}
        />
      )}
      {!p.direct && !talk && (
        <Toggle
          label={tx('Küçük işi GLM yazsın')}
          on={r.smallWriter}
          onChange={(v) => patch('smallWriter', v)}
          description={tx(
            'Yalnız akıllı projelerde: tek dosyalık kısa işi GLM yazar, denetimi planlanır. GLM bitiremezse yönetici devralır. Lider açıksa önce o okur; riskli derse GLM yazmaz. "Otomatik devir" ve "Görev türüne göre model seçimi" açık olmalı.',
          )}
        />
      )}
      {!p.direct && !next.pair && !talk && (
        <Toggle
          label={tx('Önce planı göster')}
          on={r.reviewPlan}
          onChange={(v) => patch('reviewPlan', v)}
          description={tx(
            'İş bölümü hazırlanır. Paketin başlığını, kapsamını ve öncelikli çalışanını değiştirebilirsin.',
          )}
        />
      )}
      {!p.direct && !next.pair && !talk && (
        <Toggle
          label={tx('Her iş kolunu incele')}
          on={r.reviewAll}
          onChange={(v) => patch('reviewAll', v)}
          description={
            next.reviewAll
              ? tx('Her turda tüm iş kolları için eleştiri ve yanıt alınır. Bağımsız oy sayısı ayrı kalır.')
              : tx(
                  'Her turda sıradaki iş kolları incelenir. Açarsan her kol için bir eleştiri ve yanıt istenir.',
                )
          }
        />
      )}
      {!p.direct && (
        <>
          {!p.smart && !next.pair && !talk && (
            <Toggle
              label={tx('Bağımsız kalite kontrolü')}
              on={next.quality}
              onChange={(v) => patch('quality', v)}
              description={tx(
                'Teslimi başka bir model denetler. Bir çağrı planlanır. Gerekirse çağrı sınırı içinde bir kez devredilir.',
              )}
            />
          )}
          <Toggle
            label={tx('Görev türüne göre model seçimi')}
            on={next.benchmarks}
            onChange={(v) => patch('benchmarks', v)}
            description={tx(
              'Uygun modeller arasında BenchLM ve CursorBench sonuçlarını hesaba katar. Kota, bağlantı ve bütçe kuralları önceliklidir.',
            )}
          />
        </>
      )}
      {p.dir && !talk && (
        <Toggle
          label={tx('Yerel testleri sormadan çalıştır')}
          on={next.autoTest}
          onChange={(v) => patch('autoTest', v)}
          description={tx(
            'Bir iş proje klasöründe dosya değiştirdiğinde projenin kendi test komutu teslimden sonra bir kez çalışır. Akıllı modda düşük riskli ve testi geçen işte denetim çağrısı yapılmaz. Denetçinin bulduğu sorunlar, kapalı bir ortamda küçük örneklerle önceden denenir. Yeni yazılan test dosyası da orada denenir; kodun bilerek bozulmuş bütün kopyalarını yakalarsa denetim çağrısı yapılmaz. Paket kurulmaz, başka komut çalışmaz.',
          )}
        />
      )}
      {!p.direct && !talk && (
        <Toggle
          label={tx('Tam dosya kanıtı gönder')}
          on={!!r.fullEvidence}
          onChange={(v) => patch('fullEvidence', v)}
          description={tx(
            'Kapalıyken kaynağı istemde olan öneriler fark olarak gider, aynı öneri bir kez gider ve oylamaya dosya metni gitmez. Açarsan her aşamaya tam metinler eskisi gibi gider; token tüketimi artar.',
          )}
        />
      )}
      <Toggle
        label={tx('Proje sonuçlarından öğren')}
        on={next.learning}
        onChange={(v) => patch('learning', v)}
        description={tx(
          'Aynı iş ve rolde en az üç geçerli çağrıdan sonra kalite, geri bildirim, süre ve token ölçümlerini seçime kat. Seçtiğin yönetici korunur.',
        )}
      />
      <Toggle
        label={tx('Yenileme tarihine göre dağıt')}
        on={next.pacing}
        onChange={(v) => patch('pacing', v)}
        description={tx(
          'Haftalık ve aylık kullanım hızına göre tercihleri ayarla. Beş saatlik sınıra yaklaşan bir hesabı öne çıkarma.',
        )}
      />
      <Toggle
        label={tx('Yalnızca güncel ölçümü olan abonelikler')}
        on={r.strict}
        onChange={(v) => patch('strict', v)}
        description={tx(
          'Her geçerli kota için güncel ClaWus ölçümü gerekir. Süre dolduğunda yeni ölçüm beklenir. Ücretli API bütçeleri ayrıdır.',
        )}
      />
      <Toggle
        label={p.direct ? tx('Önceki mesajları ekle') : tx('Önceki teslimi bağlama ekle')}
        on={r.includeContext}
        onChange={(v) => patch('includeContext', v)}
        description={
          p.direct
            ? tx('Aynı konuşmadan en fazla sekiz mesaj ve yanıtı ekler. Yeni sohbet ile temiz başlarsın.')
            : tx(
                'Açık teslimin özeti bir sonraki aynı moddaki göreve eklenir. Yeni sohbet ile temiz başlarsın.',
              )
        }
      />
      <Field
        type="number"
        label={tx('İş başına token hedefi')}
        value={r.tokenTarget ?? ''}
        min={1000}
        max={5000000}
        step={1}
        placeholder={tx('Hedef yok')}
        onChange={(v) => patch('tokenTarget', v === '' ? null : v)}
      />
      {invalidTarget ? (
        <p className="warn">{tx('1.000 ile 5.000.000 arasında bir tam sayı gir ya da boş bırak.')}</p>
      ) : (
        <p className="target-hint">
          {tx(
            'Hedef kendi başına yalnız ölçüm ve gösterim içindir. İşi durdurmasını istersen aşağıdaki seçeneği aç. Boş bırakılırsa hedef yok.',
          )}
        </p>
      )}
      {next.tokenTarget != null && (
        <Toggle
          label={tx('Hedef aşılınca dur ve sor')}
          on={r.tokenStop}
          onChange={(v) => patch('tokenStop', v)}
          description={tx(
            'Süren çağrı biter, sonraki çağrıdan önce iş durur. Devam edersen bir hedef kadar daha harcayabilir, sonra yeniden sorar. Ölçülemeyen çağrılar sayılmaz.',
          )}
        />
      )}
      <label className="field">
        {tx('Aşamaya göre düşünme')}
        <select value={next.stageEffort || 'balanced'} onChange={(e) => patch('stageEffort', e.target.value)}>
          <option value="off">{tx('Kapalı')}</option>
          <option value="balanced">{tx('Dengeli')}</option>
          <option value="lean">{tx('Tutumlu')}</option>
        </select>
      </label>
      <p className="target-hint">
        {tx(
          'Kapalı: her aşama çalışanın kendi düzeyiyle çalışır. Dengeli: iş bölümü ve oylama düşük; eleştiri, yanıt, teslim ve kalite kontrolü orta; çalışma, sohbet ve düzeltme çalışanın düzeyinde. Riskli işte kalite kontrolü düşürülmez. Tutumlu: Dengeli ile aynı aşama düzeyleri. Düzey hiçbir zaman çalışanın kendi düzeyinin üstüne çıkmaz.',
        )}
      </p>
      <details className="api-rule">
        <summary>
          {tx('Ücretli API kullanımı')} ·{' '}
          {next.apiRouting === 'off'
            ? tx('Kapalı')
            : next.apiRouting === 'fallback'
              ? tx('Önce abonelikler')
              : tx('Dengeli')}
          {next.apiLimit > 0 && next.apiRouting !== 'off' ? ' · ' + amount(next.apiLimit) : ''}
        </summary>
        <div>
          <label className="field">
            {tx('Dağıtım kuralı')}
            <select value={next.apiRouting} onChange={(e) => patch('apiRouting', e.target.value)}>
              <option value="fallback">{tx('Önce abonelikler')}</option>
              <option value="balanced">{tx('Dengeli')}</option>
              <option value="off">{tx('Ücretli API kullanma')}</option>
            </select>
          </label>
          <Field
            type="number"
            label={tx('Görev başına tavan (USD)')}
            value={r.apiLimit ?? 0}
            step="any"
            min={0}
            max={100000}
            disabled={next.apiRouting === 'off'}
            onChange={(v) => patch('apiLimit', v)}
          />
        </div>
        {invalidCost && <p className="warn">{tx('0 ile 100.000 arasında bir tutar gir.')}</p>}
        {next.apiRouting === 'fallback' && (
          <p>
            {tx(
              'Seçtiğin yönetici ve yanıt verecek yazar önceliklidir. Diğer adımlarda uygun bir abonelik varsa ücretli API seçilmez.',
            )}
          </p>
        )}
        {next.apiRouting !== 'off' && (
          <p>
            {tx(
              'Tavan, tüm ücretli API’lerin tahmini kullanımını ve bekleyen rezervlerini birlikte sınırlar. Sıfır ek tavan koymaz. Aylık bütçe ve bağlantı izni her zaman gerekir.',
            )}
          </p>
        )}
      </details>
    </Modal>
  )
}

const sourceLabels = labels({
  snapshot: 'Kayıt',
  service: 'Sağlayıcı',
  header: 'Yanıt başlığı',
  local: 'Yerel sayaç',
  ledger: 'API bütçesi',
  manual: 'Elle',
})
// docs/karar-PAO-65A.md: the answer for a window under 5%, open to change until it
// renews or is used up (71A).
export function RestChoice({ w, ready }) {
  const { act } = useOffice()
  return (
    <div className="restchoice">
      <small>
        {isSpent(w)
          ? tx('Kota bitti, yenilenene kadar molada')
          : w.answer === 'rest'
            ? tx('Yenilenene kadar molada')
            : w.answer === 'use'
              ? tx('Kullanmaya devam, bitince mola')
              : ready
                ? tx('Kararını bekliyor, şimdilik çalışıyor')
                : tx('Henüz karar verilmedi')}
      </small>
      {!isSpent(w) && <RestButtons id={w.key} answer={w.answer} act={act} />}
    </div>
  )
}
function RestButtons({ id, answer, act }) {
  return (
    <>
      <button
        type="button"
        className="btn"
        disabled={answer === 'rest'}
        onClick={singleClick(() => act('rest', { key: id, answer: 'rest' }))}
      >
        <Moon size={14} />
        {tx('Molaya al')}
      </button>
      <button
        type="button"
        className="btn"
        disabled={answer === 'use'}
        onClick={singleClick(() => act('rest', { key: id, answer: 'use' }))}
      >
        {tx('Kullanmaya devam et')}
      </button>
    </>
  )
}
// Closed questions stay closed until that window is no longer asked about.
const closedAsks = new Set()
let shownAsk = ''
// docs/karar-PAO-73A.md: one quiet line above the page, one account at a time.
export function RestAsk() {
  const { s, act } = useOffice()
  const [, redraw] = useState(0)
  const all = s.asks || []
  for (const key of closedAsks) if (!all.some((x) => x.key === key)) closedAsks.delete(key)
  const { ask, count } = pickAsk(all, closedAsks, shownAsk)
  shownAsk = ask?.key || ''
  if (!ask) return null
  const close = () => {
    closedAsks.add(ask.key)
    redraw((n) => n + 1)
  }
  const name = [providers[ask.pool]?.name, periods[ask.period], ask.scope === 'all' ? '' : ask.scope]
    .filter(Boolean)
    .join(' · ')
  const question = tx('Kota %5’in altına indi. Molaya alalım mı?')
  const left = say('{value} kaldı', { value: percent(Math.floor(ask.left * 10) / 10, 1) })
  const more = [
    ask.reset ? tx('Yenileme') + ' ' + dateTime(ask.reset) : '',
    tx('Yanıt verene kadar çalışmaya devam eder.'),
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <div
      className="restask"
      role="alert"
      // A held Enter must not answer for the next account either.
      onKeyDown={(e) => e.repeat && e.key === 'Enter' && e.preventDefault()}
    >
      <p title={[name, left, question, more].join('\n')}>
        <b>{name}</b> <small>{left}</small> {question} <small>{more}</small>
      </p>
      {count > 1 && <small>1/{count}</small>}
      <RestButtons id={ask.key} answer="" act={act} />
      <Icon title={tx('Kapat')} onClick={singleClick(close)}>
        <X size={16} />
      </Icon>
    </div>
  )
}
export function QuotaRows({ q, decide }) {
  return (
    <div>
      {q.windows.map((w, i) => {
        const pct = Math.max(0, 100 - w.projected)
        return (
          <div key={i} className={'quota ' + (!w.fresh ? 'stale' : '')}>
            <div className="row split">
              <b>
                {periods[w.period]}
                {w.scope !== 'all'
                  ? ' · ' + (w.scope === 'api' ? 'API' : w.scope === 'auto' ? 'Auto' : w.scope)
                  : ''}{' '}
                <small>{sourceLabels[w.source]}</small>
              </b>
              <span>
                {w.fresh
                  ? w.maximum
                    ? say('{used} / {max} çağrı', { used: w.maximum - w.count, max: w.maximum })
                    : say('{value} kaldı', { value: percent(pct, 1) })
                  : w.expired
                    ? tx('Dönem bitti')
                    : tx('Eski ölçüm')}
              </span>
            </div>
            <Progress
              pct={pct}
              color={!w.fresh ? '#6a728b' : pct < 15 ? '#ed847a' : pct < 32 ? '#eabb72' : '#72daba'}
            />
            <small>
              {w.source === 'local' || w.source === 'ledger'
                ? tx('Bu ofis')
                : dateTime(w.observed) +
                  ' · ' +
                  say('Ölçülen kullanım {value}', { value: percent(w.used, 1) })}
              {w.forecast && ' · ' + tx('Tahmin') + ' ' + w.forecast.points + ' ' + tx('puan')}
              {w.money &&
                ' · ' +
                  w.money.used.toLocaleString(intl(), { maximumFractionDigits: 4 }) +
                  ' / ' +
                  w.money.cap.toLocaleString(intl()) +
                  ' ' +
                  w.money.currency}
              {w.reset ? tx(' · Yenilenme ') + dateTime(w.reset) : ''}
            </small>
            {decide && w.low && <RestChoice w={w} ready={q.ready} />}
          </div>
        )
      })}
    </div>
  )
}
// docs/karar-PAO-38A.md rule 8. This office's own calls; never a quota or money.
export function CursorUse({ total }) {
  if (!total) return null
  // A call still running is not an unmeasured one.
  const lacking = total.finished - total.reportedCalls
  return (
    <div className="calc">
      {tx('Bu ofis')} · {tx('Son 7 gün')} · {countLabel(total.calls, 'çağrı', 'call')}
      {total.reportedCalls > 0 &&
        ' · ' + (total.calls > total.reportedCalls ? tx('en az') + ' ' : '') + total.reported.toLocaleString(intl()) + ' ' + tx('token')}
      {lacking > 0 && ' · ' + countLabel(lacking, 'ölçülmedi', 'unmeasured', 'unmeasured')}
      <br />
      <small>{tx('Bu, Cursor kotası ya da tutarı değildir. Diğer uygulamaların kullanımı görünmez.')}</small>
    </div>
  )
}
function CursorWeek() {
  const { api, safe } = useOffice()
  const [total, set] = useState(null)
  const load = useEffectEvent(async (still) => {
    const data = await safe(() => api('analytics', { mode: 'live', period: 'week', filter: { pool: 'cursor' } }))
    if (still() && data) set(data.total)
  })
  useEffect(() => {
    let here = true
    load(() => here)
    return () => {
      here = false
    }
  }, [])
  return <CursorUse total={total} />
}
export function Limits({ pool, close }) {
  const { s, api, safe, open, now, toast } = useOffice()
  const [key, select] = useState(pool || 'codex')
  const [tab, go] = useState('limit')
  const [prefs, set] = useState(() => structuredClone(s.general.policies))
  const [secret, enter] = useState('')
  const [busy, work] = useState(false)
  const policy = prefs[key] || {}
  const agents = s.roster.filter((a) => a.pool === key)
  const a = agents.find((a) => a.enabled) || agents[0]
  const q = s.limits[a.id],
    account = providers[key],
    connection = s.connections[key]
  const state = s.snapshot.providers[key]?.status
  const reasons = {
    missing: tx('Ölçülebilir kullanım yok'),
    unavailable: tx('Son geçerli ölçüm tutuluyor'),
    signed_out: tx('ClaWus oturum bulamadı'),
    blocked: tx('Sağlayıcı erişimi durdurdu'),
    disabled: tx('ClaWus ölçümü kapalı'),
    ok: tx('Ölçüm alındı'),
  }
  const patch = (k, n) => set((x) => ({ ...x, [key]: { ...x[key], [k]: n } }))
  const field = (k, label, step = 1) => (
    <Field
      key={k}
      type="number"
      label={label}
      step={step}
      min={0}
      placeholder={k === 'perCall' ? '1' : tx('Kapalı')}
      value={policy[k] || ''}
      onChange={(v) => patch(k, v)}
    />
  )
  const groups = []
  const seen = new Set()
  for (const agent of agents) {
    const status = s.limits[agent.id]
    for (const window of status.windows) {
      const k = [window.period, window.source, window.scope].join('/')
      if (seen.has(k)) continue
      seen.add(k)
      groups.push(window)
    }
  }
  const time = s.snapshot.at
  const byCli = key === 'cursor' && s.snapshot.providers.cursor?.via === 'cli'
  return (
    <Modal
      title={tx('Limit ve bağlantılar')}
      sub={
        'ClaWus · ' +
        (time ? dateTime(time) : tx('Ölçüm bekleniyor')) +
        ' · ' +
        (s.snapshot.via === 'tray'
          ? tx('Tepsi aktarımı')
          : s.snapshot.via === 'bridge'
            ? tx('Yerel okuyucu')
            : tx('Yerel kayıtlar'))
      }
      icon={<Gauge size={20} />}
      close={close}
      width={875}
      flat
      foot={
        <>
          <button
            className="btn"
            disabled={busy}
            onClick={() => {
              work(true)
              safe(async () => {
                await api('refresh')
                toast(tx('Kullanım ölçümleri yeniden okundu.'))
              }).finally(() => work(false))
            }}
          >
            {busy ? <Spinner /> : <RefreshCw size={14} />}
            {tx('Yenile')}
          </button>
          <span className="expand" />
          <Save
            close={close}
            action={() => api('settings', { policies: prefs })}
            label={tx('Ayarları kaydet')}
          />
        </>
      }
    >
      <div className="limits">
        <div className="pools scroll">
          {Object.entries(providers).map(([id, c]) => {
            if (id !== key && !visibleAccount(id, s)) return null
            const conn = s.connections[id],
              linked = s.snapshot.providers[id]?.windows?.length
            return (
              <React.Fragment key={id}>
                {id === 'codex' && <Header>{tx('Abonelikler')}</Header>}
                {id === 'openaiApi' && <Header>{tx('Ücretli API')}</Header>}
                <button
                  className={'pool ' + (id === key ? 'on' : '')}
                  onClick={() => {
                    select(id)
                    enter('')
                  }}
                >
                  <Dot status={!conn?.ready ? 'off' : linked ? 'ok' : 'sleep'} />
                  <span className="expand">{c.name}</span>
                  {linked > 0 ? <span className="smallnum">{linked}</span> : null}
                </button>
              </React.Fragment>
            )
          })}
        </div>
        <div className="pooldetail scroll" key={key}>
          <div className="row split">
            <h2>{account.name}</h2>
            <span className="chip">
              <Dot status={connection?.ready ? 'ok' : 'off'} />
              {account.cli
                ? connection?.ready
                  ? tx('CLI bulundu')
                  : tx('CLI yok')
                : connection?.ready
                  ? tx('Anahtar var')
                  : tx('Anahtar yok')}
            </span>
          </div>
          {key === 'cursor' && connection?.access === 'catalogue' && (
            <p className="accountnote">
              {tx('Cursor CLI model listesine erişebiliyor.')}
              {state === 'signed_out'
                ? ' ' + tx('ClaWus bu hesabın kotasını okuyamıyor. Yerel sınırlar kullanılabilir.')
                : ''}
            </p>
          )}
          {key === 'cursor' && connection?.access === 'signed_out' && (
            <p className="warn">{tx('Cursor CLI oturumu gerekli.')}</p>
          )}
          {key === 'cursor' &&
            connection?.ready &&
            !['signed_out', 'catalogue'].includes(connection.access) && (
              <p className="accountnote">{tx('Cursor CLI bulundu. Model listesi henüz doğrulanmadı.')}</p>
            )}
          {key === 'cursor' && (
            <p className="accountnote">
              {tx('Grok 4.7 bu projede Cursor kotasını kullanır. Ayrı bir Grok aboneliği gerekmez.')}
            </p>
          )}
          {key === 'mistral' && (
            <p className="accountnote">
              {tx('GLM 5.3, Mistral Vibe üzerinden çalışır. İki model aynı abonelik limitlerini kullanır.')}
            </p>
          )}
          {key === 'glm' && (
            <p>
              {tx(
                'Bağımsız GLM Coding Plan bağlantısı isteğe bağlıdır. Mistral tarafından sunulan GLM 5.3 için gerekmez.',
              )}
            </p>
          )}
          <div className="modelinks">
            {agents.map((a) => (
              <button key={a.id} onClick={() => open('person', { id: a.id })}>
                <Avatar a={a} size={20} />
                {displayModel(a, { compact: true })}
                <ChevronRight size={11} />
              </button>
            ))}
          </div>
          <Tabs
            value={tab}
            onChange={go}
            tabs={[
              ['limit', tx('Kullanım')],
              ['prefs', tx('Kurallar')],
              ['conn', tx('Bağlantı')],
              ['log', tx('Çağrılar')],
            ]}
          />
          {tab === 'limit' && (
            <>
              <div className="row split sectiongap">
                <h3>
                  {isPaid(key)
                    ? tx('Aylık API hesabı')
                    : key === 'cursor' && state === 'managed_login'
                      ? tx('Cursor aylık ölçümü alınamadı')
                      : key === 'cursor' && state === 'signed_out'
                        ? tx('Cursor kota panelinde oturum yok')
                        : byCli && state === 'ok'
                          ? tx('Ölçüm Cursor CLI ile alındı')
                          : reasons[state] || tx('ClaWus bekleniyor')}
                </h3>
                <small>
                  {countLabel(q.recent, 'çağrı', 'call')} · {tx('Son 5 saat')}
                </small>
              </div>
              {isPaid(key) && (
                <div className="calc">
                  {amount(q.spent)} / {amount(q.budget)}
                  {tx(' · Tahmini kullanım ve ayrılan pay')}
                </div>
              )}
              {!!q.until && (
                <div className="warningbox">
                  <Moon size={16} />
                  {tx('Mola · ')}
                  {dateTime(q.until)} · {left(q.until, now)}
                </div>
              )}
              {groups.length ? (
                <QuotaRows q={{ windows: groups, ready: agents.some((a) => s.limits[a.id]?.ready) }} decide />
              ) : (
                <div className="blanknote">
                  <Gauge size={21} />
                  <p>
                    {key === 'cursor' && state === 'managed_login'
                      ? tx(
                          'Cursor oturumu sistem tarafından korunuyor. Aylık tutar doğrulanamadı. CLI erişimi ayrı denetlenir.',
                        )
                      : tx(
                          'Güncel oran bulunamadı. Bu bağlantı için yerel çağrı sınırları tanımlayabilirsin.',
                        )}
                  </p>
                </div>
              )}
              {key === 'cursor' && !s.snapshot.providers.cursor?.windows?.length && <CursorWeek />}
              <div className="rule" />
              {agents.map((a) => (
                <div key={a.id} className="agentq">
                  <b>{displayModel(a, { compact: true })}</b>
                  <span>{s.limits[a.id].reason || tx('Uygun')}</span>
                </div>
              ))}
              <p>
                {tx(
                  'Ölçülen oran ile son ölçümden sonraki ofis çağrılarının tahmini birlikte gösterilir. Mola bitince ofis yeniden kontrol eder.',
                )}
              </p>
              {s.snapshot.error && !byCli && <p className="warn">{s.snapshot.error}</p>}
            </>
          )}
          {tab === 'prefs' && (
            <>
              <Toggle
                label={tx('Bağlantıyı durdur')}
                on={policy.off}
                onChange={(v) => patch('off', v)}
                description={tx('Tüm projelerde yeni canlı çağrıları durdurur.')}
              />
              <h3 className="sectiongap">{tx('Yerel çağrı tavanları')}</h3>
              <div className="numbers">
                {field('h5', tx('5 saat'))}
                {field('week', tx('Son 7 gün'))}
                {field('month', tx('Takvim ayı'))}
              </div>
              <p>
                {tx(
                  'Boş bırakılan sayaç sınırlandırılmaz. Yerel sayılara diğer uygulamaların çağrıları dahil olmaz. Aylık dönem bu bilgisayarın takvimini izler.',
                )}
              </p>
              {!isPaid(key) ? (
                <>
                  <div className="numbers">{field('perCall', tx('Çağrı başına pay (%)'), 0.1)}</div>
                  <p>
                    {tx(
                      'Yeni ölçüme kadar her çağrı için ayrılacak yüzde puanı. Boş bırakırsan en az 1 puan ayrılır. Yeterli ölçüm oluştuğunda bu pay tüketim geçmişine göre artabilir.',
                    )}
                  </p>
                </>
              ) : (
                <>
                  <Toggle
                    label={tx('Ücretli API kullanımını aç')}
                    on={policy.useApi}
                    onChange={(v) => patch('useApi', v)}
                  />
                  <div className="numbers">
                    {field('budget', tx('Aylık üst sınır ($)'), 0.01)}
                    {field('inputRate', tx('Girdi ($ / 1M)'), 0.01)}
                    {field('outputRate', tx('Çıktı ($ / 1M)'), 0.01)}
                  </div>
                  <p>
                    {tx(
                      'Etkinleştirmek için anahtar, model, güncel birim fiyat ve aylık sınır girip ilgili kişiyi ekibe ekle. Çağrı öncesi tahmini bedel ayrılır. Resmî harcama sınırını sağlayıcıda da ayarla.',
                    )}
                  </p>
                </>
              )}
            </>
          )}
          {tab === 'conn' && (
            <>
              {account.cli ? (
                <>
                  <h3 className="sectiongap">{tx('Yerel komut satırı')}</h3>
                  <code>{account.cli}</code>
                  <p>
                    {tx(
                      'Kendi uygulamasında oturum açtıktan sonra Yenile düğmesini kullan. CLI’nin kurulu olması erişimi veya hangi planın kullanılacağını garanti etmez.',
                    )}
                  </p>
                </>
              ) : (
                <>
                  <h3 className="sectiongap">
                    {account.plan ? tx('Coding Plan anahtarı') : tx('API anahtarı')}
                  </h3>
                  <p>
                    {tx(
                      'Anahtar Windows korumasıyla bu kullanıcıya şifrelenir. Alternatif olarak {key} ortam değişkenini kullanabilirsin.',
                    )
                      .split('{key}')
                      .map((part, i) => (
                        <React.Fragment key={i}>
                          {i > 0 && <code>{account.key}</code>}
                          {part}
                        </React.Fragment>
                      ))}
                  </p>
                  <Field
                    label={tx('Yeni anahtar')}
                    value={secret}
                    type="password"
                    placeholder="••••••••"
                    onChange={enter}
                  />
                  <div className="row sectiongap">
                    <button
                      className="btn primary"
                      disabled={!s.secure || !secret.trim()}
                      onClick={() =>
                        safe(async () => {
                          await api('secret', { pool: key, value: secret })
                          enter('')
                          toast(tx('Anahtar korumalı olarak saklandı.'))
                        })
                      }
                    >
                      <LockKeyhole size={14} />
                      {tx('Anahtarı sakla')}
                    </button>
                    <button
                      className="btn"
                      onClick={() =>
                        open('confirm', {
                          title: tx('Kayıtlı anahtarı kaldır?'),
                          body: tx(
                            'Bu ofiste korunan anahtar silinir. Varsa ortam değişkeni kullanılmaya devam eder.',
                          ),
                          warning: true,
                          confirm: tx('Kaldır'),
                          action: () => api('secret', { pool: key, value: '' }),
                        })
                      }
                    >
                      {tx('Kaydı kaldır')}
                    </button>
                  </div>
                  {!s.secure && <p className="warn">{tx('Bu ortamda anahtar saklama kapalı.')}</p>}
                </>
              )}
              <p>{tx('Model kimliğini değiştirmek için üstteki karaktere tıkla.')}</p>
            </>
          )}
          {tab === 'log' && (
            <>
              <p>
                {tx('Ofisteki son 150 çağrıdan bu bağlantıya ait olanlar. Prova çağrıları ayrı sayılır.')}
              </p>
              {s.book
                .filter((t) => t.pool === key)
                .map((t) => (
                  <div className="logentry" key={t.id}>
                    <span>{dateTime(t.at)}</span>
                    <b title={t.model}>
                      {displayModel({ ...t, name: t.label }, { compact: true }) ||
                        agents.find((a) => a.id === t.agent)?.name}
                    </b>
                    <span>{titles[t.stage]}</span>
                    <span>
                      {t.mode === 'demo' ? tx('Prova') : t.cost ? amount(t.cost) : tx('Canlı')} ·{' '}
                      {t.outcome === 'ok' ? tx('Tamam') : t.busy ? tx('Sürüyor') : t.outcome}
                    </span>
                  </div>
                ))}
              {!s.book.some((t) => t.pool === key) && (
                <Empty icon={<Clock3 size={22} />}>{tx('Henüz çağrı yok')}</Empty>
              )}
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}

const fullWarning = () =>
  tx(
    'Tam erişim: çalışan proje klasöründe onay beklemeden dosya yazar ve komut çalıştırır. Değişiklikler iş kaydına uygulandı olarak düşer ve geri alınabilir.',
  )
export function SettingsView({ close }) {
  const { s, api, open } = useOffice()
  const [values, set] = useState({ ...s.general })
  const patch = (k, n) => set((x) => ({ ...x, [k]: n }))
  const levels = new Set(s.roster.filter((a) => !a.listed || a.enabled).map((a) => reachOf(s.general.overrides?.[a.id]?.reach)))
  const shared = levels.size === 1 ? [...levels][0] : ''
  const [reachAll, setReachAll] = useState(shared)
  return (
    <Modal
      title={tx('Ofis ayarları')}
      icon={<Settings size={19} />}
      width={550}
      close={close}
      foot={
        <Save
          close={close}
          action={() =>
            api('settings', {
              ...values,
              policies: undefined,
              overrides: undefined,
              reachAll: reachAll && reachAll !== shared ? reachAll : undefined,
            })
          }
        />
      }
    >
      <div className="row split">
        <b>{tx('Arayüz dili')}</b>
        <select
          className="langselect"
          aria-label={tx('Arayüz dili')}
          value={values.ui}
          onChange={(e) => patch('ui', e.target.value)}
        >
          {LANGUAGES.map(([id, name]) => (
            <option key={id} value={id} lang={id}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <div className="rule" />
      <Toggle
        label={tx('Ayrı hesap bağlantılarını göster')}
        on={!!values.separateAccounts}
        onChange={(v) => patch('separateAccounts', v)}
        description={tx(
          'GLM için Mistral, Grok için Cursor kullanılır. Ayrı hesabın varsa ek seçenekleri gösterebilirsin.',
        )}
      />
      <div className="rule" />
      <Toggle
        label={tx('Gelen kutusu')}
        on={values.inbox === true}
        onChange={(v) => patch('inbox', v)}
        description={tx(
          'Profil klasöründeki inbox klasörüne bırakılan görev dosyaları, eklenmiş projelerde olağan iş olarak başlar. Hiçbir ayarı değiştiremez.',
        )}
      />
      {s.general.inbox === true && (
        <p className={s.inbox === 'on' ? '' : 'warningbox'}>
          {s.inbox === 'on' ? tx('İzleniyor') : tx('İzlenmiyor')}
          {s.inboxFolder ? ' · ' + s.inboxFolder : ''}
        </p>
      )}
      <div className="rule" />
      <Toggle
        label={tx('Windows bildirimleri')}
        on={values.notifications !== false}
        onChange={(v) => patch('notifications', v)}
        description={tx(
          'Pencere önde değilken bir iş bitince, durunca veya onayını bekleyince haber verir. Yalnız işin ve projenin adı görünür.',
        )}
      />
      <div className="rule" />
      <Header>{tx('Çalışanların erişimi')}</Header>
      <div className="row split">
        <b>{tx('Tüm çalışanlar')}</b>
        <Tabs value={reachAll} onChange={setReachAll} tabs={REACHES.map((v) => [v, reachNames[v]])} />
      </div>
      <p>
        {shared
          ? tx('Seçim her çalışanın kartındaki erişim düzeyini değiştirir. API bağlantıları her zaman yalnız yanıt verir.')
          : tx('Çalışanların erişim düzeyleri farklı. Bir düzey seçersen hepsine uygulanır.')}
      </p>
      {reachAll === 'full' && <div className="warningbox">{fullWarning()}</div>}
      <div className="rule" />
      <Header>Pixel Pomo Engine</Header>
      <Toggle label={tx('İsim etiketleri')} on={values.labels} onChange={(v) => patch('labels', v)} />
      <Toggle
        label={tx('Görev animasyonları')}
        on={values.motion}
        onChange={(v) => patch('motion', v)}
        description={tx('Ziyaret, kâğıt teslimi, toplantı ve dinlenme hareketleri.')}
      />
      <div className="row split sectiongap">
        <b>{tx('Oynatma hızı')}</b>
        <Tabs
          value={values.speed}
          onChange={(v) => patch('speed', v)}
          tabs={[0.5, 1, 1.5, 2, 3].map((n) => [n, n + '×'])}
        />
      </div>
      <div className="rule" />
      <Header>{tx('Ses algılama')}</Header>
      <div className="row split">
        <b>{tx('Dil')}</b>
        <select
          className="langselect"
          aria-label={tx('Ses algılama') + ' · ' + tx('Dil')}
          value={values.language}
          onChange={(e) => patch('language', e.target.value)}
        >
          <option value="auto">{tx('Otomatik')}</option>
          {LANGUAGES.map(([id, name]) => (
            <option key={id} value={id} lang={id}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <Toggle
        label={tx('Konuşma bitince kaydı kapat')}
        on={values.voiceAuto}
        onChange={(v) => patch('voiceAuto', v)}
        description={tx(
          'Konuşma başladıktan sonra yaklaşık 5 saniyelik sessizliği algılar. Bir kaydın üst sınırı 15 dakika.',
        )}
      />
      <div className="calc">
        <AudioLines size={17} />
        {tx('Yerel Whisper · ')}
        {s.voice === 'unavailable' ? tx('Kullanılamıyor') : s.voice || tx('Kontrol ediliyor')}
      </div>
      <p>
        {tx(
          'Mikrofon düğmesiyle kayıt başlar. Kayıt bellekte işlenir ve yazı taslağa eklenir. Ses dosyası saklanmaz.',
        )}
      </p>
      <div className="rule" />
      <div className="row split">
        <b>Pixel AI Orchestra · {s.version}</b>
        <button className="link" onClick={() => open('limits')}>
          ClaWus <ChevronRight size={14} />
        </button>
      </div>
      <p>{tx('Ctrl + 1, 2, 3, 4 ile ofis, görevler, dosyalar ve analiz arasında geçiş yap.')}</p>
    </Modal>
  )
}
