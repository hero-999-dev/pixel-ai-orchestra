import { useEffect, useEffectEvent, useState } from 'react'
import { ArrowRight, Check, ChevronRight, Clock3, Gauge, Route, Settings2, TriangleAlert } from 'lucide-react'
import { providers, periods, titles } from '../lib/catalog.mjs'
import { tx, say, percent, countLabel, intl } from '../lib/i18n.mjs'
import { displayModel } from '../lib/model-labels.mjs'
import { recentPerformance } from '../lib/efficiency.mjs'
import { duration } from '../lib/console.mjs'
import {
  Modal,
  Avatar,
  Empty,
  useOffice,
  dateTime,
  shortTime,
  Spinner,
  Dot,
  amount,
  Header,
} from './common.jsx'
import { discussing } from './discussion.jsx'
import './forecast.css'
import './call-estimates.css'

const groupLabel = (g) =>
  providers[g.pool]?.name +
  (g.id === 'google.external' ? ' · ' + tx('Diğer modeller') : g.id === 'google.argon' ? ' · Argon' : '')
const compactName = (a) => displayModel(a, { compact: true })
const focusTitle = (domain) =>
  ({
    code: tx('Kod'),
    agentic: tx('Ajan'),
    reasoning: tx('Muhakeme'),
    overall: tx('Genel'),
  })[domain]
// PAO-45A rule 13: shown for every pool, stops nothing. Counted over the whole
// ledger, unlike the measurements beside it, so the line names its own scope.
export function Unusual({ agent, name }) {
  const { s } = useOffice()
  // A model or level only being picked in the seat editor has no count here.
  const seat = s.roster.find((a) => a.id === agent.id)
  if (seat?.model !== agent.model || (seat.effort || '') !== (agent.effort || '')) return null
  const n = s.unusual?.[agent.id]
  if (!n) return null
  return (
    <small className="unusual-usage">
      {name && name + ' · '}
      {tx('Alışılmışın çok üstünde')} · {countLabel(n, 'çağrı', 'call')} · {tx('tüm canlı kayıtlar')}
    </small>
  )
}
function PriorUsage({ seats }) {
  const { s } = useOffice()
  const known = seats.map((a) => [a, recentPerformance(s.book, a)]).filter(([, r]) => r.calls > 0)
  if (!known.length) return null
  const integer = (n) => (n == null ? '—' : Math.round(n).toLocaleString(intl()))
  return (
    <section className="estimate-prior">
      <header>
        <b>{tx('Bu bilgisayarda canlı kullanım')}</b>
        <small>{tx('Son 150 deneme içinde')}</small>
      </header>
      <div className="estimate-line">
        <small>{tx('Model')}</small>
        <small>{tx('Başarılı çağrı')}</small>
        <small>{tx('Ortanca süre')}</small>
        <small>{tx('Ortanca token')}</small>
        <small>{tx('Son ölçüm')}</small>
      </div>
      {known.map(([a, r]) => (
        <div key={a.id} className="estimate-line">
          <span>{compactName(a)}</span>
          <span>
            {r.ok}/{r.calls}
          </span>
          <span>{r.medianMs === null ? '—' : duration(r.medianMs)}</span>
          <span>{integer(r.medianTokens)}</span>
          <span>{integer(r.recent)}</span>
        </div>
      ))}
      {seats.map((a) => (
        <Unusual key={a.id} agent={a} name={compactName(a)} />
      ))}
      <small>
        {tx('Aynı abonelik, model ve düşünme düzeyi. Ortancalar başarılı çağrılara aittir.')}{' '}
        {tx('Son ölçüm token sayısıdır. Bu değerler geçmiş kullanımı gösterir.')}
      </small>
    </section>
  )
}
export function PoolPreview({ group }) {
  const { s } = useOffice()
  const seats = group.agents.map((x) => ({ ...s.roster.find((a) => a.id === x.id), calls: x.calls }))
  const tight = group.windows[0]
  return (
    <details className="estimate-pool">
      <summary>
        <span className="estimate-portraits">
          {seats.slice(0, 3).map((a) => (
            <Avatar key={a.id} a={a} size={29} />
          ))}
        </span>
        <div className="expand">
          <b>{groupLabel(group)}</b>
          <small>{seats.map((a) => compactName(a) + ' × ' + a.calls).join(' · ')}</small>
        </div>
        <div
          className={'estimate-bar ' + (!tight ? 'unknown' : tight.projected >= 80 ? 'high' : '')}
          title={tight ? periods[tight.period] + ' · ' + percent(tight.projected, 1) : tx('Ölçüm yok')}
        >
          {tight && <span style={{ width: Math.max(0, Math.min(100, tight.projected)) + '%' }} />}
        </div>
        <div className="estimate-total">
          <b>{countLabel(group.calls, 'çağrı', 'call')}</b>
          <small>
            {group.paid
              ? amount(group.reserve)
              : !tight
                ? tx('Ölçüm yok')
                : tight.maximum
                  ? tight.count + ' / ' + tight.maximum + ' ' + tx('Yerel')
                  : percent(tight.start, 1) + ' → ' + percent(tight.projected, 1)}
          </small>
        </div>
        <ChevronRight size={14} />
      </summary>
      {group.unmetered && (
        <p>{tx('Bu bağlantının güncel abonelik ölçümü yok. Yerel sınırlar varsa uygulanır.')}</p>
      )}
      {group.windows.map((w) => (
        <div key={[w.period, w.scope, w.source].join('/')} className="estimate-window">
          <b>
            {periods[w.period]}
            {w.scope !== 'all' && ' · ' + w.scope}
          </b>
          <span>
            {w.source === 'local'
              ? tx('Yerel sayaç')
              : w.source === 'ledger'
                ? tx('API bütçesi')
                : w.source === 'manual'
                  ? tx('Elle')
                  : w.samples
                    ? tx('Geçmişe dayalı')
                    : tx('Planlama payı')}
          </span>
          <strong>
            {percent(w.start, 1)} <ArrowRight size={12} /> {percent(w.projected, 1)}
          </strong>
          <time>{w.reset ? dateTime(w.reset) : '—'}</time>
        </div>
      ))}
      <PriorUsage seats={seats} />
    </details>
  )
}
function PlanReference({ value }) {
  if (!value?.total) return null
  const { total, covered, complete, linked, subtotal } = value
  const clean = Number.isFinite(subtotal) && subtotal > 0
  return (
    <section className="plan-tokens">
      <div className="row split">
        <b>{tx('Projedeki benzer işler')}</b>
        <span>
          {covered} / {total} {tx('adım')}
        </span>
      </div>
      <div
        className="plan-coverage"
        role="img"
        aria-label={tx('Yeterli ölçümü olan adım sayısı') + ' ' + covered + ' / ' + total}
      >
        {Array.from({ length: total }, (_, i) => (
          <i key={i} className={i < covered ? 'enough' : i < linked ? 'some' : ''} />
        ))}
      </div>
      {clean && (
        <div className="plan-numbers">
          <strong>≈ {subtotal.toLocaleString(intl())} token</strong>
          <span>
            {complete
              ? tx('Planlanan adımların ortancaları toplamı')
              : tx('Yalnızca yeterli verisi olan adımlar')}
          </span>
        </div>
      )}
      <p>
        {!clean
          ? tx('Henüz yeterli örnek yok. İlk ölçümleri adımlarda görebilirsin.')
          : !complete
            ? tx('Eksik adımlar sıfır sayılmadı. Planın tamamı için tahmin yok.')
            : tx('Yeniden denemeler ve devirler dahil değildir. Gerçek kullanım göreve göre değişir.')}
      </p>
      <small>
        {tx(
          'Son 30 günde aynı proje, iş türü, aşama, abonelik, model ve düşünme düzeyinde en az 3 başarılı, ölçülmüş çağrı gerekir.',
        )}
      </small>
    </section>
  )
}
// docs/karar-PAO-23A.md rule 6. Only a complete plan reference is compared.
export function PlanTarget({ value }) {
  if (!value) return null
  return (
    <section className={'plan-tokens plan-target' + (value.over ? ' over' : '')}>
      <div className="row split">
        <b>{tx('Token hedefi')}</b>
        <span>{value.target.toLocaleString(intl())} token</span>
      </div>
      <p>
        {value.none ? (
          tx('Tahmin yok')
        ) : (
          <>
            {tx('Plan referansı')} · ≈ {value.typical.toLocaleString(intl())} token
            {value.over && (
              <>
                {' · '}
                <strong className="warn">{tx('Bu plan hedefi aşabilir')}</strong>
              </>
            )}
          </>
        )}
      </p>
    </section>
  )
}
export function ForecastResult({ plan }) {
  const { s } = useOffice()
  const ready = plan.status === 'ready'
  const first = plan.steps[0]
  const actor = (id) => s.roster.find((a) => a.id === id)
  const missing = plan.groups.filter((g) => g.unmetered)
  const measured = ready && !missing.length
  const unavailable = plan.unavailable || []
  return (
    <>
      <div className={'estimate-head ' + (measured ? 'ok' : ready ? 'partial' : '')}>
        <div className="row">
          {measured ? <Dot status="ok" /> : <TriangleAlert size={16} />}
          <b>
            {measured
              ? tx('Mevcut koşullarda tamamlanabilir')
              : ready
                ? tx('Dağılım hazır, bazı limitler bilinmiyor')
                : plan.status === 'waiting'
                  ? tx('Kota yenilenmeli')
                  : plan.status === 'limit'
                    ? tx('Çağrı tavanı yetersiz')
                    : tx('Planı kontrol et')}
          </b>
          <time>{shortTime(plan.at)}</time>
        </div>
        <div className="estimate-summary">
          <div>
            <small>{tx('İlk adım')}</small>
            <strong className="estimate-agent">{first ? compactName(actor(first.id)) : '—'}</strong>
          </div>
          <div>
            <small>{tx('Uygun çalışan')}</small>
            <strong>
              {plan.eligible} / {plan.workers}
            </strong>
          </div>
          <div>
            <small>{tx('Atanan / gereken')}</small>
            <strong>
              {plan.used} / {plan.expected}
            </strong>
          </div>
          <div>
            <small>{tx('API rezervi')}</small>
            <strong>{plan.reserve ? amount(plan.reserve) : '—'}</strong>
            {plan.apiRouting !== 'off' && plan.apiLimit > 0 && (
              <small>
                {tx('Tavan')} · {amount(plan.apiLimit)}
              </small>
            )}
          </div>
        </div>
        {plan.needsConsent && (
          <p>{say('Bu tartışma proje sınırını aşar. Gönderirken {n} çağrıyı ayrıca onaylarsın.', { n: plan.expected })}</p>
        )}
        {!!missing.length && (
          <p>
            {tx('Güncel ölçümü olmayan hesaplar')} · {missing.map(groupLabel).join(', ')}
          </p>
        )}
        {first && first.id !== plan.leader && (
          <p>
            {compactName(actor(plan.leader))} → {compactName(actor(first.id))} ·{' '}
            {tx('İlk adımı uygun bir ekip arkadaşı devralır.')}
          </p>
        )}
        {!ready && (
          <p>
            {titles[plan.stage] && titles[plan.stage] + ' · '}
            {plan.reason}
          </p>
        )}
        {!!plan.wake && (
          <p className="row">
            <Clock3 size={15} />
            {tx('Bir sonraki kontrol')} · {dateTime(plan.wake)}
          </p>
        )}
      </div>
      <PlanReference value={plan.reference} />
      <PlanTarget value={plan.targetCheck} />
      {!!plan.groups.length && (
        <>
          <Header end={<small>{tx('Tahmini kullanım değişimi')}</small>}>{tx('Aboneliklere dağılım')}</Header>
          {plan.groups.map((g) => (
            <PoolPreview key={g.id} group={g} />
          ))}
        </>
      )}
      {!!plan.steps.length && (
        <details className="estimate-detail">
          <summary>
            {tx('Adımları göster')} · {plan.used}
          </summary>
          {plan.steps.map((v, i) => (
            <div className="estimate-step" key={i}>
              <div className="row">
                <small>{i + 1}</small>
                <span className="expand">
                  {titles[v.stage]}
                  {v.index != null ? ' ' + (v.index + 1) : ''}
                </span>
                <Avatar size={24} a={actor(v.id)} />
                <b>{compactName(actor(v.id))}</b>
                <small>{providers[v.pool]?.name}</small>
              </div>
              {!!v.why && (
                <small>
                  {v.domain ? focusTitle(v.domain) + ' · ' : ''}
                  {v.why}
                </small>
              )}
              {v.reference && (
                <div className="plan-ref-row">
                  <b>{v.reference.middle.toLocaleString(intl())} token</b>
                  <span>
                    {v.reference.typical ? tx('Ortanca') : tx('İlk ölçümler')} ·{' '}
                    {countLabel(v.reference.samples, 'örnek', 'sample')}
                  </span>
                  {v.reference.typical && v.reference.low !== v.reference.high && (
                    <span>
                      {tx('Orta %50')} · {v.reference.low.toLocaleString(intl())}–
                      {v.reference.high.toLocaleString(intl())}
                    </span>
                  )}
                </div>
              )}
            </div>
          ))}
        </details>
      )}
      {!!unavailable.length && (
        <details className="estimate-detail">
          <summary>
            {tx('Şu an kullanılamıyor')} · {unavailable.length}
          </summary>
          {unavailable.map((v) => (
            <div className="row" key={v.id}>
              <Avatar size={24} a={actor(v.id)} />
              <b>
                {compactName(actor(v.id))}
                <small>{providers[v.pool]?.name}</small>
              </b>
              <span className="expand">{v.reason}</span>
              <small>
                {v.until
                  ? (v.rechecking ? tx('Tekrar kontrol') + ' · ' : v.estimated ? '≈ ' : '') +
                    dateTime(v.until)
                  : '—'}
              </small>
            </div>
          ))}
        </details>
      )}
      <p className="estimate-help">
        {tx(
          'Bu tahmin canlı limitlere ve kurallarına dayanır. Taslak ve görseller paylaşılmaz. Yalnızca ek sayısı ve yerel görev sınıfı kullanılır. Yönetici planı, yeni ölçümler ve tekrar denemeleri sonucu değiştirebilir.',
        )}
      </p>
      <p className="estimate-help">
        {tx(
          'Yüzdeler, çağrılar için ayrılan planlama payını da içeren tahmini kullanımdır. Ayrıntı için aboneliği aç. Bu kontrol hiçbir hesapta pay ayırmaz.',
        )}
      </p>
    </>
  )
}
import { DecisionSummary } from './smart.jsx'
export function Forecast({ close, photos = 0, code = false, scope, request = '', sources = 0, follows = false, blank = true, secondCheck = false }) {
  const { s, p, api, safe, open } = useOffice()
  const [plan, show] = useState(null),
    [error, fail] = useState(false)
  const [changes, edit] = useState({})
  const strict = changes.strict ?? p.rules.strict,
    reviewAll = changes.reviewAll ?? !!p.rules.reviewAll
  const changed = strict !== p.rules.strict || reviewAll !== !!p.rules.reviewAll
  const calculate = useEffectEvent(() =>
    safe(() => api('forecast', { photos, strict, reviewAll, code, scope, request, sources, follows, secondCheck })),
  )
  const apply = () =>
    safe(async () => {
      await api('project', { rules: { strict, reviewAll } })
      edit({})
    })
  const signature = JSON.stringify([
    p.id,
    p.smart,
    scope,
    p.direct,
    p.boss,
    p.members,
    p.rules,
    s.general.policies,
    s.general.overrides,
    s.connections,
    s.snapshot.at,
    s.snapshot.providers?.cursor?.windows?.[0]?.observed,
    s.meterRevision,
    photos,
    code,
    strict,
    reviewAll,
    request,
    sources,
    follows,
    secondCheck,
    s.general.ui,
  ])
  useEffect(() => {
    let on = true
    calculate().then((x) => {
      if (on) {
        fail(!x)
        show(x ? { ...x, signature } : null)
      }
    })
    return () => {
      on = false
    }
  }, [signature])
  return (
    <Modal
      title={tx('Canlı dağılım tahmini')}
      sub={[p.name, code ? tx('Kod') : tx('Genel'), tx('Model çağrısı yapmaz')].join(' · ')}
      icon={<Route size={19} />}
      width={720}
      close={close}
      foot={
        <>
          <button className="btn" onClick={() => open('limits')}>
            <Gauge size={14} />
            {tx('Limitler')}
          </button>
          <button className="btn" onClick={() => open('rules')}>
            <Settings2 size={14} />
            {tx('İş akışı')}
          </button>
          <div className="expand" />
          <button className="btn" onClick={() => open('performance', { section: 'pace' })}>
            {tx('Kota planı')}
          </button>
          {changed && (
            <button
              className="btn primary"
              disabled={!plan || plan.signature !== signature || plan.status !== 'ready'}
              onClick={apply}
            >
              <Check size={14} />
              {tx('Yeni işler için uygula')}
            </button>
          )}
          <button className={'btn ' + (changed ? '' : 'primary')} onClick={close}>
            {tx('Kapat')}
          </button>
        </>
      }
    >
      <div className="estimate-switches">
        <button className="btn" aria-pressed={strict} onClick={() => edit({ ...changes, strict: !strict })}>
          <i>{strict && <Check size={12} />}</i>
          {tx('Güncel ölçüm şartı')}
        </button>
        {!p.direct && !p.rules.pair && !discussing(p) && (!p.smart || plan?.smart?.requested === 'crew') && (
          <button
            className="btn"
            aria-pressed={reviewAll}
            onClick={() => edit({ ...changes, reviewAll: !reviewAll })}
          >
            <i>{reviewAll && <Check size={12} />}</i>
            {tx('Her iş kolunu incele')}
          </button>
        )}
        {changed && (
          <button className="link" onClick={() => edit({})}>
            {tx('Kayıtlı ayarlara dön')}
          </button>
        )}
      </div>
      {changed && (
        <p className="estimate-experiment">
          {tx('Deneme ayarları yalnızca bu tahmini değiştirir. Uygularsan yeni görevlerde kullanılır.')}
        </p>
      )}
      {error ? (
        <Empty>{tx('İşlem tamamlanamadı.')}</Empty>
      ) : plan?.signature !== signature ? (
        <Spinner />
      ) : (
        <>
          <DecisionSummary choice={plan.smart} blank={blank} next={plan.next} />
          {plan.asksLeader && <p>{tx('Önce lider isteği okur ve kimin yazacağına karar verir · +1 çağrı. Bu dağılım değişebilir.')}</p>}
          <ForecastResult plan={plan} />
        </>
      )}
    </Modal>
  )
}
