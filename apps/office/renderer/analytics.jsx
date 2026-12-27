import React, { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Activity, FileText } from 'lucide-react'
import {
  ChartColumnIncreasing,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Columns3,
  Download,
  FolderKanban,
  Gauge,
  Info,
  Layers3,
  Maximize2,
  MessagesSquare,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { tx, say, labels, intl, percent, countLabel } from '../lib/i18n.mjs'
import { titles, providers, periods } from '../lib/catalog.mjs'
import { duration } from '../lib/console.mjs'
import { RETRO_TEXT, RETRO_ROLE } from '../lib/retro.mjs'
import { chartMeasure, chartSelection, chartOrder } from '../lib/trends.mjs'
import { computerUse } from '../lib/computer-use.mjs'
import { tones, paintTerminal, pixelStack } from 'pomo-stage'
import { useOffice, Avatar, Empty, Tabs, Icon, Spinner, Dot, dateTime, shortTime } from './common.jsx'
const formats = labels({
  model: 'Modeller',
  project: 'Projeler',
  pool: 'Abonelikler',
  thread: 'Sohbetler',
  stage: 'Aşamalar',
})
const allOptions = labels({
  project: 'Tüm projeler',
  pool: 'Tüm abonelikler',
  model: 'Tüm modeller',
  thread: 'Tüm sohbetler',
  stage: 'Tüm aşamalar',
})
const basis = labels({
  reported: 'Sağlayıcı sayacı',
  estimated: 'Tahmin',
  demo: 'Prova',
  unknown: 'Ölçülmedi',
  partial: 'Ölçülmedi',
})
const outcomes = labels({
  ok: 'Tamamlandı',
  quota: 'Kota molası',
  invalid: 'Geçersiz yanıt',
  auth: 'Yetki gerekli',
  cancelled: 'İptal edildi',
  timeout: 'Zaman aşımı',
  budget: 'Token sınırı aşıldı',
  interrupted: 'Kesildi',
  network: 'Yanıt yok',
})
const nfmt = (n, d = 0) => (n == null ? '—' : Number(n).toLocaleString(intl(), { maximumFractionDigits: d }))
const tokensText = (n) => countLabel(nfmt(n), 'token', 'token')
const tokenTitle = () => tx('Token')
const usd = (n, currency = 'USD') =>
  n == null
    ? '—'
    : new Intl.NumberFormat(intl(), {
        style: 'currency',
        currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: n >= 1 ? 3 : 6,
      }).format(n)
const compact = (n) =>
  new Intl.NumberFormat(intl(), { notation: 'compact', maximumFractionDigits: 1 }).format(n)
const label = (t, r) => (t === 'stage' ? titles[r.id] || r.id : r.title)
const month = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
const monthDate = (id) => new Date(Number(id.slice(0, 4)), Number(id.slice(5, 7)) - 1, 1)
const monthName = (id) => monthDate(id).toLocaleDateString(intl(), { month: 'long', year: 'numeric' })
const niceDate = (cell, unit, short = false) =>
  new Date(cell.at).toLocaleString(
    intl(),
    unit === 'hour'
      ? { hour: '2-digit', hourCycle: 'h23', ...(short ? {} : { minute: '2-digit' }) }
      : unit === 'day'
        ? { day: 'numeric', ...(short ? {} : { month: 'short' }) }
        : { month: 'short', ...(short ? {} : { year: 'numeric' }) },
  )
const tag = (item, index) =>
  item.look != null ? tones[item.look % tones.length] : tones[index % tones.length]
const sumColor = '#8692b1'
function PeriodPicker({ period, change, bounds }) {
  const current = month(new Date())
  const monthly = period.includes('-')
  const advance = (step) => {
    const d = monthDate(period)
    d.setMonth(d.getMonth() + step)
    change(month(d))
  }
  const options = [
    [current, tx('Bu ay')],
    ['today', tx('Bugün')],
    ['week', tx('Son 7 gün')],
    ['all', tx('Tüm zamanlar')],
  ]
  const earliest = month(new Date(bounds?.first || Date.now()))
  const date = monthDate(current)
  do {
    date.setMonth(date.getMonth() - 1)
    const key = month(date)
    options.push([key, monthName(key)])
  } while (month(date) > earliest && options.length < 1200)
  if (monthly && !options.some((v) => v[0] === period)) options.push([period, monthName(period)])
  return (
    <div className="periodpicker">
      <Icon title={tx('Önceki ay')} disabled={!monthly || period <= '2000-01'} onClick={() => advance(-1)}>
        <ChevronLeft size={15} />
      </Icon>
      <div>
        <b>{monthly ? monthName(period) : options.find((x) => x[0] === period)?.[1]}</b>
        <ChevronDown size={13} />
        <select aria-label={tx('Tarih aralığı')} value={period} onChange={(e) => change(e.target.value)}>
          {options.map(([id, text]) => (
            <option key={id} value={id}>
              {text}
            </option>
          ))}
        </select>
      </div>
      <Icon title={tx('Sonraki ay')} disabled={!monthly || period >= current} onClick={() => advance(1)}>
        <ChevronRight size={15} />
      </Icon>
    </div>
  )
}

function Terminal({ series, look }) {
  const el = useRef(null)
  useEffect(() => {
    const values = series.map((x) => x.tokens)
    const end = values.findLastIndex((n) => n > 0)
    paintTerminal(el.current, values.slice(Math.max(0, end - 11), end + 1).reverse(), look ?? 0)
  }, [series, look])
  return <canvas aria-hidden="true" ref={el} className="usage-terminal" />
}

function MonthChange({ data }) {
  const { total, previous } = data
  if (!previous?.total.calls) return null
  const last = previous.total
  const delta = total.tokens - last.tokens
  const ratio =
    last.tokens > 0 && total.reportedCalls + total.estimatedCalls > 0 ? (delta / last.tokens) * 100 : null
  const complete = !last.estimatedCalls && !total.estimatedCalls && !last.unmeasured && !total.unmeasured
  return (
    <div className="month-change">
      <span>
        <Clock3 size={13} />
        {monthName(previous.range.id)} ·{' '}
        {previous.range.partial ? tx('Aynı tarih ve saate kadar') : tx('Tam ay')}
      </span>
      <span>
        {last.reportedCalls || last.estimatedCalls
          ? (last.estimatedCalls ? '≈ ' : '') + tokensText(last.tokens)
          : '—'}{' '}
        · {countLabel(last.calls, 'çağrı', 'call')}
      </span>
      {ratio != null && (
        <b title={tx('Önceki aya göre token değişimi')}>
          {complete ? '' : '≈ '}
          {delta > 0 ? '+' : ''}
          {percent(ratio, 1)}
        </b>
      )}
    </div>
  )
}
function UsageSummary({ data }) {
  const t = data.total
  const budget = t.amounts?.length === 1 && !t.priced ? t.amounts[0] : null
  return (
    <div className="usage-summary">
      <div>
        <span>{tx('Toplam token')}</span>
        <strong title={nfmt(t.tokens)}>
          {t.estimated > 0 ? '≈ ' : ''}
          {!t.reportedCalls && !t.estimatedCalls ? '—' : nfmt(t.tokens)}
        </strong>
        <small>
          {tx('Girdi')} <b>{nfmt(t.inputs ? t.input : null)}</b> · {tx('Çıktı')}{' '}
          <b>{nfmt(t.outputs ? t.output : null)}</b>
        </small>
      </div>
      <div>
        <span>{tx('Çağrılar')}</span>
        <strong>{nfmt(t.calls)}</strong>
        <small>
          {t.active > 0 ? (
            <>
              <Dot status="busy" /> {nfmt(t.active)} {tx('Aktif')}
            </>
          ) : (
            <>
              <em>
                {tx('Başarılı')} <b>{nfmt(t.ok)}</b>
              </em>{' '}
              ·{' '}
              <em>
                {tx('Sonuçsuz')} <b>{nfmt(t.failed)}</b>
              </em>
            </>
          )}
        </small>
      </div>
      <div>
        <span>{budget ? tx('Abonelik payı') : tx('API tahmini')}</span>
        <strong>{budget ? '≈ ' + usd(budget.amount, budget.currency) : t.priced ? usd(t.api) : '—'}</strong>
        <small>
          {t.held > 0 ? (
            <>
              {tx('Bütçe rezervi')} {usd(t.held)}
            </>
          ) : t.referenceCount ? (
            <>
              {tx('Referans tutarı')} {usd(t.reference)}
            </>
          ) : (
            <>
              {tx('Abonelikler')} <b>{data.groups.pool.length}</b>
            </>
          )}
        </small>
      </div>
      <Terminal series={data.series} look={data.groups.model[0]?.look} />
    </div>
  )
}
function EffortShare({ title, row, total, kind }) {
  if (!row?.calls) return null
  const measured = row.calls - row.missing
  const share = measured && total.tokens ? row.tokens / total.tokens : null
  return (
    <div className={'effshare ' + kind}>
      <strong>{title}</strong>
      <b>{share == null ? '—' : (total.estimatedCalls ? '≈ ' : '') + percent(share * 100, 1)}</b>
      <div className="effrail" aria-hidden="true">
        <i style={{ width: (share || 0) * 100 + '%' }} />
      </div>
      <small>
        {measured ? (row.estimated ? '≈ ' : '') + nfmt(row.tokens) + ' ' + tx('token') : tx('Ölçüm yok')}
        {' · '}
        {tx('Ölçülen çağrı')} {measured}/{row.calls}
      </small>
    </div>
  )
}
export function Performance({ data }) {
  const { performance: w, total: t } = data
  if (!w || !t.finished) return null
  const passed = t.ok / t.finished
  const q = w.audit
  const qCount = q.pass + q.revise + q.uncertain + q.failed
  return (
    <details className="perf">
      <summary>
        <Gauge size={16} />
        <b>{tx('Çalışma verimi')}</b>
        <span className="effpixels" aria-hidden="true">
          {Array.from({ length: 16 }, (_, i) => (
            <i key={i} className={i < Math.round(16 * passed) ? 'green' : ''} />
          ))}
        </span>
        <strong>{percent(passed * 100, 1)}</strong>
        <span>
          {say('{used} / {max} çağrı', { used: t.ok, max: t.finished })}
        </span>
        <ChevronDown size={14} />
      </summary>
      <div className="effbody">
        <div className="effvalues">
          <div>
            <small>{tx('Etkin süre')}</small>
            <strong>{duration(w.activeMs)}</strong>
          </div>
          <div>
            <small>{tx('Toplam işlem süresi')}</small>
            <strong>{duration(w.processMs)}</strong>
          </div>
          <div>
            <small>{tx('Ortanca çağrı')}</small>
            <strong>{w.medianMs == null ? '—' : duration(w.medianMs)}</strong>
          </div>
          <div>
            <small>{tx('Koordinasyon')}</small>
            <strong>{t.tokens ? percent((w.coordination / t.tokens) * 100, 1) : '—'}</strong>
          </div>
        </div>
        {[
          ['solo', tx('Tek model')],
          ['pair', tx('Üret + denetle')],
          ['squad', tx('Küçük ekip')],
          ['crew', tx('Ekip')],
          ['discuss', tx('Tartışma')],
        ].map(([key, title]) => {
          const x = w[key]
          if (!x.calls) return null
          return (
            <div key={key} className="effgroup">
              <strong>
                {title}
                {x.runs > 0 && <small>{countLabel(x.runs, 'görev', 'task')}</small>}
              </strong>
              <span>
                {x.ok}/{x.calls} {tx('başarılı')}
                <small>{countLabel(x.results, 'yanıt', 'answer')}</small>
              </span>
              <span>
                {x.unmeasured === x.calls ? '—' : nfmt(x.tokens)} {tx('token')}
                <small>
                  {x.unmeasured
                    ? countLabel(x.unmeasured, 'ölçülmedi', 'unmeasured', 'unmeasured')
                    : tx('Tümü kayıtlı')}
                </small>
              </span>
              <span>
                {duration(x.activeMs)}
                <small>{tx('Etkin süre')}</small>
              </span>
            </div>
          )
        })}
        {w.moved > 0 && (
          <small className="effnote">
            {say('Toplam {n} görev. Çalışırken akışı değişen {m} görev yalnızca son akışında sayılır.', { n: w.runs, m: w.moved })}
          </small>
        )}
        {qCount > 0 && (
          <div className="effgroup audit">
            <strong>{tx('Kalite kontrolü')}</strong>
            <span>
              {tx('Uygun bulundu')} · {q.pass}
            </span>
            <span>
              {tx('Düzeltme gerekiyor')} · {q.revise}
            </span>
            <span>
              {tx('Kararsız veya sonuçsuz')} · {q.uncertain + q.failed}
            </span>
          </div>
        )}
        <LocalChecks c={data.localChecks} />
        <TargetOutcomes c={data.tokenTargets} />
        <ChainCost c={data.chainCost} />
        {!!(w.auditCost?.calls || w.failedCost?.calls) && (
          <>
            <div className="effshares">
              <EffortShare title={tx('Denetim payı')} row={w.auditCost} total={t} kind="checks" />
              <EffortShare title={tx('Başarısız çağrı payı')} row={w.failedCost} total={t} kind="failures" />
            </div>
            <p>
              {tx(
                'Paylar seçili kayıtlardaki tokenlara göre hesaplanır. Ölçümsüz çağrılar dışarıda kalır. Başarısız denetimler iki göstergede de yer alır ve toplamda bir kez sayılır.',
              )}
            </p>
          </>
        )}
        <p>
          {tx(
            'Başarı oranı, tamamlanan çağrılarda geçerli yanıtların payıdır. İşin kalitesini ayrı değerlendir. Etkin süre eşzamanlı çağrıları bir kez sayar.',
          )}
        </p>
        <p>
          {tx(
            'Koordinasyon, planlama, eleştiri, oy ve kalite kontrolü için kaydedilen tokenların payıdır. Yanıt sayısı yalnızca teslim ve sohbeti kapsar.',
          )}
        </p>
        <p>
          {tx(
            'Yerel kontrol: bayat, boş, çalıştırılamayan ya da atlanan test kanıt sayılmaz. Atlanan denetimin token karşılığı, aynı seçimde ölçülmüş en az üç denetim çağrısının ortancasıyla tahmin edilir.',
          )}
          {' '}
          {tx('Bu ölçümden önceki işlerden yalnız son 31 günde açılan ya da biten işler kartta görünür.')}
        </p>
        {!!t.unmeasured && (
          <p>
            {countLabel(t.unmeasured, 'çağrı', 'call')} · {tx('Token bilgisi yok')}
          </p>
        )}
      </div>
    </details>
  )
}
// docs/karar-PAO-22D.md rules 1-3. Counts from the fixed check codes only.
// A skipped audit is a count; its token value is shown only as an estimate.
// docs/karar-PAO-23A.md rule 7. Live jobs with an owner-set target only.
export function TargetOutcomes({ c }) {
  if (!c) return null
  if (!c.jobs)
    return (
      <div className="effgroup audit">
        <strong>{tx('Token hedefi')}</strong>
        <span>{tx('Henüz token hedefi olan iş yok.')}</span>
      </div>
    )
  return (
    <div className="effgroup audit">
      <strong>
        {tx('Token hedefi')}
        <small>{countLabel(c.jobs, 'işte hedef var', 'job with a target', 'jobs with a target')}</small>
      </strong>
      <span>
        {tx('Hedef içinde biten')} · {c.within}
      </span>
      <span>
        {tx('Hedefi aşan')} · {c.over}
      </span>
      <span>
        {tx('Ölçülemeyen')} · {c.unmeasured}
      </span>
      {c.running > 0 && (
        <span>
          {tx('Tamamlanmadı')} · {c.running}
        </span>
      )}
    </div>
  )
}
// docs/karar-PAO-38A.md rules 5-7.
export function ChainCost({ c }) {
  if (!c) return null
  const least = c.atLeast ? tx('en az') + ' ' : ''
  return (
    <div className="effgroup audit">
      <strong>
        {tx('Başarılı iş başına token')}
        <small>{tx('Ekip işleri ve düzeltme görevleri')}</small>
      </strong>
      {c.each != null ? (
        <span>
          {least + nfmt(c.each)} {tx('token')}
          <small>{tx('Sonuçsuz işlerin tokenları dahil')}</small>
        </span>
      ) : (
        <span>
          —<small>{tx('En az üç onaylanan iş gerekir')}</small>
        </span>
      )}
      <span>
        {tx('Onaylanan')} · {c.accepted}
      </span>
      <span>
        {tx('Sonuçsuz')} · {c.unresolved}
      </span>
      {c.open > 0 && (
        <span>
          {tx('Karar bekleyen')} · {c.open}
        </span>
      )}
    </div>
  )
}
export function LocalChecks({ c }) {
  if (!c?.jobs && !c?.skippedQuality)
    return (
      <div className="effgroup audit">
        <strong>{tx('Yerel kontrol')}</strong>
        <span>{tx('Henüz yerel kontrol kaydı yok.')}</span>
      </div>
    )
  return (
    <div className="effgroup audit">
      <strong>
        {tx('Yerel kontrol')}
        <small>{countLabel(c.ran, 'işte otomatik test', 'job tested automatically', 'jobs tested automatically')}</small>
      </strong>
      <span>
        {tx('İlk koşuda geçti')} · {c.firstPass}
      </span>
      <span>
        {tx('Düzeltmeyle geçti')} · {c.repairedPass}
      </span>
      <span>
        {tx('Test kaldı')} · {c.failed}
      </span>
      <span>
        {tx('Kanıt yok')} · {c.noEvidence}
      </span>
      <span>
        {tx('Denetim çağrısı atlandı')} · {c.skippedQuality}
        {c.skippedQuality > 0 && (
          <small>
            {c.estimate == null ? tx('Ölçüm yok') : '≈ ' + tokensText(c.estimate) + ' · ' + tx('tahmini')}
          </small>
        )}
      </span>
    </div>
  )
}
function trendName(m) {
  if (m.kind === 'api') return tx('API tahmini') + ' · USD'
  if (m.kind === 'reference') return tx('Referans tutarı') + ' · USD'
  return [
    providers[m.pool]?.name,
    periods[m.period],
    m.scope === 'all' ? '' : m.scope,
    m.kind === 'points' ? tx('Yüzde puanı') : m.currency,
  ]
    .filter(Boolean)
    .join(' · ')
}
function trendText(value, metric) {
  if (value == null) return tx('Ölçülmedi')
  if (metric.kind === 'points') return '≈ ' + nfmt(value, 6) + ' ' + tx('puan')
  return (metric.kind === 'reference' ? '' : '≈ ') + usd(value, metric.currency)
}
export function MeterChart({ data, bucket, setBucket, colors, selection, onMetric, rest }) {
  const [hover, point] = useState(null)
  const { series, range } = data
  const unit = range.unit
  const names = { hour: tx('Saatlik kullanım'), day: tx('Günlük kullanım'), month: tx('Aylık kullanım') }
  const { active, options, tab, quotas, amounts } = selection
  const peak = Math.max(0, ...series.map((cell) => chartMeasure(cell, selection).value ?? 0)) || 1
  const axis = (n) => (n >= 10 ? compact(n) : n.toLocaleString(intl(), { maximumSignificantDigits: 3 }))
  const picked = series.find((c) => c.id === (hover || bucket))
  const metricFor = (c) => (active ? chartMeasure(c, selection) : c)
  const countsFor = (c) => {
    const m = metricFor(c)
    if (!m.calls) return tx('Çağrı yok')
    return (!active || m.measured ? tokensText(m.tokens) + ' · ' : '') + countLabel(m.calls, 'çağrı', 'call')
  }
  const tabs = [
    ['tokens', tokenTitle()],
    ['calls', tx('Çağrılar')],
  ]
  if (quotas.length) tabs.push(['quota', tx('Kota')])
  if (amounts.length) tabs.push(['amounts', tx('Tutar')])
  const switchChart = (k) =>
    onMetric(k === tab ? active?.id || k : k === 'quota' ? quotas[0].id : k === 'amounts' ? amounts[0].id : k)
  const visible = series.length > 45 ? Math.ceil(series.length / 9) : series.length > 20 ? 4 : 1
  const splitValues = (c) => {
    const entries = Object.entries(chartMeasure(c, selection).split)
    const known = entries
      .filter(([id]) => colors.has(id))
      .sort(([a], [b]) => colors.get(a).i - colors.get(b).i)
    const rest = entries.filter(([id]) => !colors.has(id)).reduce((n, [, v]) => n + v, 0)
    return rest ? [...known, ['rest', rest]] : known
  }
  return (
    <div className="plot">
      <div className="row split chart-controls">
        <h3>{names[unit]}</h3>
        <Tabs value={tab} onChange={switchChart} tabs={tabs} />
      </div>
      {active && (
        <div className="trend-metric">
          <select
            aria-label={tx('Grafik ölçümü')}
            value={active.id}
            onChange={(e) => onMetric(e.target.value)}
          >
            {options.map((m) => (
              <option key={m.id} value={m.id}>
                {trendName(m)}
              </option>
            ))}
          </select>
          <strong>
            {picked ? niceDate(picked, unit) : tx('Dönem toplamı')} ·{' '}
            {trendText(
              picked
                ? chartMeasure(picked, selection).value
                : series.reduce((sum, c) => sum + (chartMeasure(c, selection).value ?? 0), 0),
              active,
            )}
          </strong>
        </div>
      )}
      <div className="plotarea">
        <div className="yaxis">
          <span>{axis(peak)}</span>
          <span>{peak > 1 || active ? axis(peak / 2) : ''}</span>
          <span>0</span>
        </div>
        <div className="pxhist" onMouseLeave={() => point(null)} style={{ '--n': series.length }}>
          <div className="guides">
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>
          {series.map((c, i) => {
            const rows = splitValues(c),
              blocks = pixelStack(
                rows.map(([, v]) => v),
                peak,
                32,
              )
            const reveal =
              (i === 0 ||
                !(i % visible) ||
                (i === series.length - 1 && (i % visible >= 2 || visible === 1))) &&
              series.length <= 100
            const value = chartMeasure(c, selection).value
            const traffic = metricFor(c).calls
            const title =
              niceDate(c, unit) +
              ' · ' +
              (active && traffic ? trendText(value, active) + ' · ' : '') +
              countsFor(c)
            const selected = c.id === bucket
            return (
              <button
                key={c.id}
                onMouseEnter={() => point(c.id)}
                onFocus={() => point(c.id)}
                onBlur={() => point(null)}
                onClick={() => {
                  if (traffic || selected) setBucket(selected ? '' : c.id)
                }}
                aria-label={title}
                aria-pressed={selected}
                className={
                  (traffic ? 'has ' : '') +
                  (selected ? 'chosen ' : '') +
                  (traffic && active && value == null ? 'missing ' : '') +
                  (bucket && !selected ? 'dimmed' : '')
                }
              >
                <div className="pxbar">
                  {rows.map(([id], j) =>
                    blocks[j] > 0 ? (
                      <i
                        key={id}
                        style={{
                          '--paint': colors.get(id)?.color || sumColor,
                          height: (blocks[j] / 32) * 100 + '%',
                        }}
                      />
                    ) : null,
                  )}
                </div>
                {reveal && <time>{niceDate(c, unit, true)}</time>}
              </button>
            )
          })}
        </div>
      </div>
      <div className="legend">
        {picked ? (
          <>
            <b>{niceDate(picked, unit)}</b>
            <span>{countsFor(picked)}</span>
            {active
              ? metricFor(picked).calls > 0 && (
                  <span>{trendText(chartMeasure(picked, selection).value, active)}</span>
                )
              : picked.priced > 0 && <span>{usd(picked.api)}</span>}
            {bucket && (
              <button className="link" onClick={() => setBucket('')}>
                <X size={12} />
                {tx('Grafiği temizle')}
              </button>
            )}
          </>
        ) : (
          <>
            {[...colors.values()].slice(0, 5).map((v) => (
              <span key={v.i}>
                <i style={{ background: v.color }} />
                {v.label}
              </span>
            ))}
            {rest && (
              <span>
                <i style={{ background: sumColor }} />
                {tx('Diğer')}
              </span>
            )}
          </>
        )}
      </div>
      {active && (
        <small className="trend-help">
          {active.kind === 'points'
            ? tx('1 puan, örneğin %60’tan %61’e çıkıştır. ')
            : active.kind === 'reference'
              ? tx('Referans tutarı sağlayıcının bildirdiği karşılıktır. ')
              : ''}
          {tx('Çizgi, çağrı yapıldığı halde ölçüm bulunmadığını gösterir.')}
        </small>
      )}
    </div>
  )
}

function Filter({ kind, data, filter, change }) {
  const list = data.options[kind]
  const current = filter[kind] || ''
  const itemName = (row) =>
    label(kind, row) + (kind === 'model' ? ' · ' + (row.model || providers[row.pool]?.name || '') : '')
  return (
    <select
      value={current}
      aria-label={formats[kind]}
      onChange={(e) => change(kind, e.target.value)}
      className={current ? 'picked' : ''}
    >
      <option value="">{allOptions[kind]}</option>
      {current && !list.some((v) => v.id === current) && <option value={current}>{tx('Veri yok')}</option>}
      {list.map((row) => (
        <option value={row.id} key={row.id}>
          {itemName(row)}
        </option>
      ))}
    </select>
  )
}
export function RunUsage({ compact = false }) {
  const { s, j, analyze } = useOffice()
  const u = s.usage
  if (!j || !u?.total.calls) return null
  const t = u.total
  const known = t.estimatedCalls + t.reportedCalls
  const stack = pixelStack(
    u.models.map((row) => row.tokens),
    t.tokens,
    56,
  )
  return (
    <section className={'turnusage ' + (compact ? 'miniature' : '')}>
      <button className="turnsummary" onClick={() => analyze(j)} title={tx('Bu görevi analizde aç')}>
        <ChartColumnIncreasing size={16} />
        <div className="turncount">
          <small>
            {j.direct ? tx('Bu mesaj') : tx('Bu görev')} · {countLabel(t.calls, 'çağrı', 'call')}
          </small>
          <b>
            {known
              ? (t.estimated > 0 ? '≈ ' : '') + tokensText(t.tokens)
              : t.active
                ? tx('Çağrı sürüyor')
                : tx('Ölçülmedi')}
          </b>
        </div>
        {t.tokens > 0 && (
          <div className="turnstack" aria-hidden="true">
            {u.models.map((row, i) => (
              <i key={row.id} style={{ width: (100 * stack[i]) / 56 + '%', background: tag(row, i) }} />
            ))}
          </div>
        )}
        {!!t.priced && <span>≈ {usd(t.api)}</span>}
        <ChevronRight size={15} />
      </button>
      {!compact && (
        <div className="turnrows">
          {u.models.map((row) => (
            <div className="turnrow" key={row.id}>
              <Avatar a={row} size={27} />
              <div title={row.model}>
                <b>{row.title}</b>
                <small>{providers[row.pool]?.name || row.pool}</small>
              </div>
              <div>
                <b>
                  {row.estimatedCalls || row.reportedCalls
                    ? (row.estimated ? '≈ ' : '') + nfmt(row.tokens)
                    : '—'}
                </b>
                <small>{t.tokens ? percent((row.tokens / t.tokens) * 100, 1) : '—'}</small>
              </div>
              <div>
                {row.priced ? (
                  <b>≈ {usd(row.api)}</b>
                ) : row.held ? (
                  <small>
                    {tx('Ayrılan')} {usd(row.held)}
                  </small>
                ) : (
                  <LimitImpact row={row} />
                )}
              </div>
            </div>
          ))}
          <Retro r={s.retro} />
          <small className="turnnote">
            {j.mode === 'demo'
              ? tx('Prova sayıları örnektir. Aboneliğini ve canlı istatistiklerini etkilemez.')
              : tx(
                  'Yüzde, bu görevdeki token payıdır. Kota değişimi ayrı hesaplanır. ≈ tahmini, çizgi ölçülmeyen değeri gösterir.',
                )}
          </small>
        </div>
      )}
    </section>
  )
}
// docs/karar-PAO-27A.md rules 9, 10 and 12 with PAO-27B 1, 2 and 10: one
// sentence per note, the member role as text, never colour alone.
function Retro({ r }) {
  const { s, j } = useOffice()
  if (!r?.notes?.length) return null
  const name = (id) => (j?.team || []).find((a) => a.id === id)?.name || s.roster?.find((a) => a.id === id)?.name || id
  const sentence = (n) => {
    const text = tx(RETRO_TEXT[n.code] || '')
    if (n.code !== 'no-answer') return text
    const names = new Intl.ListFormat(intl()).format((n.agents || []).map(name))
    // A function replacement: `$` in a name is never read as a pattern.
    return text.replace(/\{(adlar|names)\}/, () => names)
  }
  const share = (m) => (m.share == null || (!m.tokens && m.unmetered > 0) ? '—' : percent(m.share * 100, 1))
  return (
    <div className="retro" aria-label={tx('Değerlendirme')}>
      <h4>{tx('Değerlendirme')}</h4>
      <ul className="retronotes">
        {r.notes.map((n) => (
          <li key={n.code}>{sentence(n)}</li>
        ))}
      </ul>
      <ul className="retromembers">
        {r.members.map((m) => (
          <li key={m.agent}>
            <b>{name(m.agent)}</b>
            <span>{share(m)}</span>
            <em className={'retrotag ' + m.role}>{tx(RETRO_ROLE[m.role] || '')}</em>
          </li>
        ))}
      </ul>
    </div>
  )
}
function LimitImpact({ row, full = false, compact = false }) {
  const windows = Object.values(row.limits)
  if (!full && !windows.length && (row.priced || row.held || row.referenceCount)) {
    const label = row.priced ? tx('API tahmini') : row.held ? tx('Bütçe rezervi') : tx('Referans tutarı')
    return (
      <>
        <span className={compact ? 'narrow-price' : 'quotaimpact'}>
          {label}{' '}
          <strong>
            {row.priced ? '≈ ' : ''}
            {usd(row.priced ? row.api : row.held || row.reference)}
          </strong>
        </span>
        {compact && <span className="wide-missing muted">—</span>}
      </>
    )
  }
  if (!windows.length)
    return (
      <span className="muted" title={tx('Ölçüm bekleniyor.')}>
        —
      </span>
    )
  return (
    <div className="quotaimpact">
      {windows.map((w) => (
        <span
          key={[w.pool, w.period, w.scope, w.currency].join('/')}
          title={tx('Tahmini limit değişimi') + ' · ' + dateTime(w.observed)}
        >
          {full && <b>{providers[w.pool]?.name} · </b>}
          {periods[w.period]}
          {w.scope !== 'all' && ' / ' + w.scope}
          <strong>
            {' '}
            ≈ {nfmt(w.points, 4)} {tx('puan')}
          </strong>
          {w.amount != null && ' · ≈ ' + usd(w.amount, w.currency)}
        </span>
      ))}
    </div>
  )
}
export function NestedUsage({ row, kind, focus }) {
  const [all, toggle] = useState(false)
  if (!row.children?.length) return null
  const items = all ? row.children : row.children.slice(0, 6)
  return (
    <div className="nested-usage">
      <div className="nested-top">
        <b>{formats[kind]}</b>
        <span>{tx('Bu gruptaki token payı')}</span>
      </div>
      {items.map((item, i) => {
        const share = row.tokens ? (item.tokens / row.tokens) * 100 : 0
        return (
          <button
            className="nested-row"
            key={item.id}
            title={tx('Filtrele') + ' · ' + item.title}
            onClick={() => focus(item)}
          >
            <span className="nested-who">
              {kind === 'model' ? <Avatar a={item} size={23} /> : <FolderKanban size={15} />}
              <span>
                <b>{item.title}</b>
                {item.pool && (
                  <small>
                    {providers[item.pool]?.name} · {item.model}
                  </small>
                )}
              </span>
            </span>
            <span className="pixeltrack">
              <i style={{ width: share + '%', background: tag(item, i) }} />
            </span>
            <span>
              {item.reportedCalls || item.estimatedCalls
                ? (item.estimatedCalls ? '≈ ' : '') + nfmt(item.tokens)
                : '—'}
            </span>
            <span>{row.tokens ? percent(share, 1) : '—'}</span>
            <span>
              <LimitImpact row={item} />
            </span>
            <ChevronRight size={13} />
          </button>
        )
      })}
      {row.children.length > 6 && (
        <button className="link" onClick={() => toggle(!all)}>
          {all ? tx('Daha az göster') : tx('Daha fazla göster')}
        </button>
      )}
    </div>
  )
}
function Details({ row, drill, canFilter, kind, focus }) {
  const values = [
    [tx('Girdi'), nfmt(row.inputs ? row.input : null)],
    [tx('Çıktı'), nfmt(row.outputs ? row.output : null)],
    [tx('Ölçülen'), nfmt(row.reportedCalls ? row.reported : null)],
    [tx('Tahmin'), nfmt(row.estimatedCalls ? row.estimated : null)],
    [tx('Önbellekten'), nfmt(row.reads ? row.cache : null)],
    [tx('Önbelleğe yazılan'), nfmt(row.writes ? row.cacheWrite : null)],
    [tx('Akıl yürütme'), nfmt(row.reasoningReports ? row.reasoning : null)],
    [tx('Ölçülmedi'), countLabel(row.unmeasured, 'çağrı', 'call')],
    [tx('API tahmini'), row.priced ? usd(row.api) : '—'],
    [tx('Bütçe rezervi'), row.held ? usd(row.held) : '—'],
    [tx('Referans tutarı'), row.referenceCount ? usd(row.reference) : '—'],
    [tx('Sonuçsuz'), nfmt(row.failed)],
    [tx('Geçerli yanıt oranı'), row.finished ? percent((100 * row.ok) / row.finished, 1) : '—'],
    [tx('Ortalama çağrı süresi'), row.finished ? duration(row.duration / row.finished) : '—'],
    [tx('Toplam işlem süresi'), row.finished ? duration(row.duration) : '—'],
  ]
  return (
    <div className="usage-detail">
      {row.model && <code>{row.model}</code>}
      {row.previous && (
        <div className="previous-group">
          {tx('Önceki ay')} · {row.previous.measured ? tokensText(row.previous.tokens) : '—'} ·{' '}
          {countLabel(row.previous.calls, 'çağrı', 'call')}
        </div>
      )}
      <div className="usage-fields">
        {values.map(([k, v]) => (
          <div key={k}>
            <span>{k}</span>
            <b>{v}</b>
          </div>
        ))}
      </div>
      <NestedUsage row={row} kind={kind} focus={focus} />
      <div className="row split">
        <div className="full-impact">
          <small>{tx('Tahmini limit değişimi')}</small>
          <LimitImpact row={row} full />
        </div>
        {canFilter && (
          <button className="btn" onClick={drill}>
            <SlidersHorizontal size={13} />
            {tx('Filtrele')}
          </button>
        )}
      </div>
    </div>
  )
}
export function Breakdown({ data, split, setSplit, colors, change, filter }) {
  const [detail, show] = useState(null),
    [count, more] = useState(12)
  const list = data.groups[split]
  const model = split === 'model',
    rows = list.slice(0, count)
  const icon = { project: FolderKanban, thread: MessagesSquare, pool: Gauge, stage: Layers3 }
  const Glyph = icon[split]
  const { s } = useOffice()
  const heading = (row) =>
    model
      ? providers[row.pool]?.name
      : split === 'thread'
        ? s.projects.find((p) => p.id === row.project)?.name
        : tx('Toplam token')
  const groups = Object.entries(formats).map(([k, v]) => [k, v])
  return (
    <section className="usage-breakdown">
      <Tabs
        tabs={groups}
        value={split}
        onChange={(k) => {
          show(null)
          more(12)
          setSplit(k)
        }}
        className="groupby"
      />
      <div className="us-grid usage-head">
        <span>{formats[split]}</span>
        <span>{tx('Token payı')}</span>
        <span>{tx('Çağrılar')}</span>
        <span>{tx('Kota etkisi')}</span>
        <span>{tx('Tutar')}</span>
        <span />
      </div>
      {rows.map((row) => {
        const open = detail === row.id
        const pct = data.total.tokens ? (100 * row.tokens) / data.total.tokens : 0
        const color = colors.get(row.id)?.color || sumColor
        const sub = heading(row)
        const money = row.amounts || []
        const divisor = money.length
          ? tx('Abonelik payı')
          : row.priced
            ? tx('API tahmini')
            : row.referenceCount
              ? tx('Referans tutarı')
              : tx('Ölçüm yok')
        const price = row.priced ? row.api : row.referenceCount ? row.reference : null
        return (
          <React.Fragment key={row.id}>
            <button
              className={'us-grid usage-row ' + (open ? 'open' : '')}
              onClick={() => show(open ? null : row.id)}
              aria-expanded={open}
            >
              <div className="usage-who">
                {model ? (
                  <Avatar a={row} size={33} />
                ) : (
                  <span className="tile-symbol" style={{ color }}>
                    <Glyph size={16} />
                  </span>
                )}
                <div title={row.model || label(split, row)}>
                  <b>{label(split, row)}</b>
                  {sub && split !== 'stage' && split !== 'pool' && split !== 'project' ? (
                    <small>{sub}</small>
                  ) : (
                    <small>
                      {row.active
                        ? countLabel(row.active, 'aktif', 'active', 'active')
                        : countLabel(row.ok, 'başarılı', 'successful', 'successful')}
                    </small>
                  )}
                </div>
              </div>
              <div className="share-cell">
                <div>
                  <b>
                    {row.estimated > 0 ? '≈ ' : ''}
                    {row.estimatedCalls || row.reportedCalls ? nfmt(row.tokens) : '—'}
                  </b>
                  <small>{data.total.tokens ? percent(pct, 1) : '—'}</small>
                </div>
                <div className="pixeltrack">
                  <i style={{ width: pct + '%', background: color }} />
                </div>
              </div>
              <div className="count-cell">
                {row.active > 0 && <Dot status="busy" />}
                {nfmt(row.calls)}
              </div>
              <div
                className={
                  'quota-cell ' +
                  (Object.keys(row.limits).length || row.priced || row.held || row.referenceCount
                    ? 'has-impact'
                    : '')
                }
              >
                <LimitImpact row={row} compact />
              </div>
              <div title={divisor} className="money-cell">
                {money.length ? (
                  <>
                    {money.map((m) => (
                      <b key={m.currency}>≈ {usd(m.amount, m.currency)}</b>
                    ))}
                    <small>{divisor}</small>
                  </>
                ) : price != null ? (
                  <>
                    <b>≈ {usd(price)}</b>
                    <small>{divisor}</small>
                  </>
                ) : (
                  <span className="muted">—</span>
                )}
              </div>
              <ChevronDown size={14} className="chev" />
            </button>
            {open && (
              <Details
                row={row}
                kind={data.childKey}
                canFilter={filter[split] !== row.id}
                focus={(item) => {
                  change(split, row.id)
                  change(data.childKey, item.id)
                  setSplit(split === 'stage' ? 'thread' : 'stage')
                  show(null)
                }}
                drill={() => {
                  change(split, row.id)
                  setSplit(model ? 'project' : 'model')
                  show(null)
                }}
              />
            )}
          </React.Fragment>
        )
      })}
      {count < list.length && (
        <button className="btn more" onClick={() => more(count + 30)}>
          {tx('Daha fazla göster')}
        </button>
      )}
    </section>
  )
}

function Recent({ data }) {
  const { s, act, go, setChat } = useOffice()
  const [count, more] = useState(6)
  return (
    <section className="recent-calls">
      <h3>{tx('Son çağrılar')}</h3>
      {data.recent.slice(0, count).map((t) => {
        const u = t.meter,
          project = s.projects.find((p) => p.id === t.project)
        const result = t.busy ? tx('Çağrı sürüyor') : outcomes[t.outcome] || t.outcome
        return (
          <button
            key={t.id}
            title={t.title || result}
            disabled={!project || !t.title}
            className="attempt"
            onClick={async () => {
              if ((await act('select', { project: t.project, job: t.run })) !== null) {
                setChat(true)
                go('office')
              }
            }}
          >
            <time>{dateTime(t.at)}</time>
            <div>
              <b>
                {t.modelTitle || t.label} · {titles[t.stage]}
              </b>
              <small>
                {providers[t.pool]?.name} · {project?.name || tx('Eski proje')}
              </small>
            </div>
            <span className="result">
              {t.busy ? <Spinner size={13} /> : <Dot status={t.outcome === 'ok' ? 'ok' : 'paused'} />}
              {result}
            </span>
            <div className="usage-count">
              <b>{u?.total != null ? tokensText(u.total) : '—'}</b>
              <small>{t.busy ? tx('Bekliyor') : basis[u?.source] || tx('Ölçülmedi')}</small>
            </div>
            <ChevronRight size={14} />
          </button>
        )
      })}
      {count < data.recent.length && (
        <button className="link more" onClick={() => more(count + 15)}>
          {tx('Daha fazla göster')}
        </button>
      )}
    </section>
  )
}

// Shown for a whole period only: ClaWus knows no projects, models or tasks.
export function ComputerUse({ data, tokens }) {
  const use = computerUse(tokens, data.range, data.groups.pool)
  if (!use?.rows.length) return null
  return (
    <section className="computer-use">
      <header>
        <h3>{tx('Bu bilgisayardaki tüm kullanım')}</h3>
        <span title={tx('Son güncelleme')}>
          <Clock3 size={12} />
          ClaWus · {dateTime(use.at)}
        </span>
      </header>
      {use.rows.map((row) => {
        const share = (100 * row.tokens) / use.total
        const own = Math.min(100, (100 * row.office) / row.tokens)
        const detail = [
          tx('Girdi') + ' ' + nfmt(row.input),
          tx('Önbellekten') + ' ' + nfmt(row.cache),
          tx('Çıktı') + ' ' + nfmt(row.output),
        ].join(' · ')
        return (
          <div key={row.pool} className="computer-row" title={detail}>
            <b>{providers[row.pool].name}</b>
            <div className="share-cell">
              <div>
                <b>{nfmt(row.tokens)}</b>
                <small>{percent(share, 1)}</small>
              </div>
              <div className="pixeltrack">
                <i style={{ width: share + '%' }}>
                  <i style={{ width: own + '%' }} />
                </i>
              </div>
            </div>
            <small>
              {tx('Orchestra ile')} <strong>{row.office ? nfmt(row.office) : '—'}</strong>
            </small>
          </div>
        )
      })}
      <p>{tx('ClaWus bu toplamlara Orchestra çağrılarını da katar. Önbellekten okunan tokenlar dahildir.')}</p>
    </section>
  )
}
function Method() {
  return (
    <details className="method">
      <summary>
        <Info size={14} />
        {tx('Veriler nasıl hesaplanıyor?')}
        <ChevronDown size={13} />
      </summary>
      <p>
        {tx(
          'Pixel AI Orchestra üzerinden başlatılan çağrılar listelenir. Bilgisayarın tüm kullanımı ayrı bir bölümde, ClaWus sayımıyla gösterilir. Tarihler bilgisayarın yerel saatine göredir.',
        )}
      </p>
      <p>
        {tx(
          'Sağlayıcı sayacı yoksa yalnızca gönderilen ve alınan metinlerin boyutundan tahmin yapılır. Görseller, araçlar ve gizli sistem iletileri tahmine dahil değildir.',
        )}{' '}
        {tx('Önbellek ve akıl yürütme sayıları toplamın içinde gösterilir.')}
      </p>
      <p>
        {tx(
          'Kota farkları yüzde puanı olarak gösterilir. Hesaptaki artış, aynı aralıkta çalışan modellerin token oranlarına göre tahmini dağıtılır. Diğer uygulamalar da bu artışa katkıda bulunabilir.',
        )}{' '}
        {tx(
          'Çağrılar bitene kadar paylaştırma bekler. Token bilgisi eksikse ilgili artış hiçbir modele yazılmaz.',
        )}{' '}
        {tx('Farklı limit pencereleri ayrı gösterilir. Çizgi, yeterli ölçüm olmadığı anlamına gelir.')}
      </p>
      <p>
        {tx(
          'API tahmini, çağrı sırasında kayıtlı birim fiyatlara dayanır. Rezerv henüz doğrulanmamış çağrılar için tutulan paydır. CLI referans tutarı abonelikten ayrı bir ödeme anlamına gelmez.',
        )}
      </p>
    </details>
  )
}
export function Analytics() {
  const {
    s,
    now,
    wide,
    setWide,
    safe,
    api,
    toast,
    open,
    analysisMemory,
    analysisTarget: target,
    analyze,
  } = useOffice()
  const remembered = analysisMemory.current
  const [mode, switchMode] = useState(target?.mode || remembered.mode || 'live')
  const previous = target ? {} : remembered[mode] || {}
  const [data, setData] = useState(null),
    [period, changePeriod] = useState(target ? 'all' : previous.period || '')
  const [split, setSplit] = useState(previous.split || 'model'),
    [filter, setFilter] = useState(previous.filter || {}),
    [bucket, setBucket] = useState(previous.bucket || '')
  const [metric, onMetric] = useState(previous.metric || 'tokens'),
    [error, setError] = useState(false),
    [reload, retry] = useState(0)
  const [advanced, setAdvanced] = useState(!!previous.advanced)
  useEffect(() => {
    remembered.mode = mode
    if (!target) remembered[mode] = { period, filter, split, metric, bucket, advanced }
  }, [remembered, mode, target, period, filter, split, metric, bucket, advanced])
  const current = month(new Date(now))
  const query = {
    mode,
    run: target?.run,
    thread: target?.thread,
    period: period || current,
    split,
    filter,
    bucket,
  }
  const key = JSON.stringify([s.current, s.general.ui, query])
  const projectNames = s.projects.map((x) => x.name).join(',')
  const date = new Date(now).toDateString()
  useEffect(() => {
    if (!period && bucket && !bucket.startsWith(current + '-')) setBucket('')
  }, [current, period, bucket])
  const loadUsage = useEffectEvent(() => safe(() => api('analytics', { ...query, interactive: true })))
  useEffect(() => {
    let on = true
    loadUsage().then((next) => {
      if (!on) return
      if (next) setData({ ...next, queryKey: key })
      setError(!next)
    })
    return () => {
      on = false
    }
  }, [key, s.meterRevision, date, projectNames, reload])
  const selection = chartSelection(data?.trends || [], metric)
  const chartRows = data?.groups[split] ? chartOrder(data.groups[split], data.series, selection) : []
  const colors = (() => {
    const map = new Map()
    chartRows.slice(0, 5).forEach((row, i) => {
      const used = [...map.values()].map((v) => v.color)
      const color = tag(row, i)
      map.set(row.id, {
        i,
        label: label(split, row),
        color: !used.includes(color) ? color : tones.find((v) => !used.includes(v)),
      })
    })
    return map
  })()
  const change = (k, id) => {
    setBucket('')
    setFilter((old) => ({ ...old, [k]: id }))
  }
  const reset = () => {
    setFilter({})
    setBucket('')
  }
  const filtered = !!bucket || Object.values(filter).some(Boolean)
  const setMode = (m) => {
    if (m === mode) return
    if (target) {
      analyze(null, m)
      return
    }
    const saved = remembered[m] || {}
    changePeriod(saved.period || '')
    setFilter(saved.filter || {})
    setBucket(saved.bucket || '')
    setSplit(saved.split || 'model')
    onMetric(saved.metric || 'tokens')
    setAdvanced(!!saved.advanced)
    switchMode(m)
  }
  const exportCsv = () =>
    safe(async () => {
      if (await api('exportUsage', query)) toast(tx('CSV kaydedildi.'))
    })
  const t = data?.total
  const working = data?.queryKey !== key
  return (
    <div className="analytics">
      <div className="analyticshead">
        <div className="row">
          <span className="mini">
            <ChartColumnIncreasing size={16} />
          </span>
          <h2>{tx('Kullanım analizi')}</h2>
        </div>
        <div className="row">
          <Tabs
            value={mode}
            onChange={setMode}
            tabs={[
              ['live', tx('Canlı')],
              ['demo', tx('Prova')],
            ]}
          />
          <Icon title={tx('Ekip performansı') + ' · Ctrl+7'} onClick={() => open('performance')}>
            <Activity size={16} />
          </Icon>
          <Icon
            title={tx('Kullanım raporu') + ' · HTML / PDF'}
            onClick={() => open('preview', { args: { kind: 'usage', query: { ...query, metric } } })}
            disabled={!t?.calls || working}
          >
            <FileText size={16} />
          </Icon>
          <Icon title={tx('CSV olarak kaydet')} onClick={exportCsv} disabled={!t?.calls || working}>
            <Download size={16} />
          </Icon>
          <Icon title={wide ? tx('Küçült') : tx('Genişlet')} onClick={() => setWide(!wide)}>
            {wide ? <Columns3 size={16} /> : <Maximize2 size={16} />}
          </Icon>
        </div>
      </div>
      {error ? (
        <Empty
          action={
            <button className="btn" onClick={() => retry((x) => x + 1)}>
              {tx('Tekrar dene')}
            </button>
          }
        >
          {tx('İşlem tamamlanamadı.')}
        </Empty>
      ) : !data || working ? (
        <div className="empty">
          <Spinner />
        </div>
      ) : (
        <div className="analyticsbody scroll">
          {target && (
            <div className="analysis-target">
              <Layers3 size={15} />
              <b>{target.thread ? tx('Tüm konuşma') : target.direct ? tx('Tek mesaj') : tx('Tek görev')}</b>
              <span title={target.title}>{target.title}</span>
              <button
                className="link"
                onClick={() => {
                  remembered[mode] = { split, metric }
                  analyze(null, mode)
                }}
              >
                {tx('Tüm kullanım')}
                <X size={14} />
              </button>
            </div>
          )}
          <div className="usage-filters">
            <PeriodPicker
              period={query.period}
              change={(v) => {
                changePeriod(v === current ? '' : v)
                setBucket('')
              }}
              bounds={data.bounds}
            />
            <Filter kind="project" data={data} filter={filter} change={change} />
            <Filter kind="pool" data={data} filter={filter} change={change} />
            <Icon
              title={tx('Filtrele')}
              active={advanced || !!filter.model || !!filter.stage || !!filter.thread}
              onClick={() => setAdvanced(!advanced)}
            >
              <SlidersHorizontal size={15} />
            </Icon>
            {filtered && (
              <Icon title={tx('Filtreleri temizle')} onClick={reset}>
                <X size={15} />
              </Icon>
            )}
          </div>
          {(advanced || filter.model || filter.stage || filter.thread) && (
            <div className="usage-filters extra">
              {['model', 'thread', 'stage'].map((k) => (
                <Filter key={k} kind={k} data={data} filter={filter} change={change} />
              ))}
            </div>
          )}
          {mode === 'demo' && (
            <div className="demo-strip">
              <Info size={14} />
              {tx('Prova sayıları örnektir. Aboneliğini ve canlı istatistiklerini etkilemez.')}
            </div>
          )}
          <section className="metricscreen">
            <UsageSummary data={data} />
            <MonthChange data={data} />
            {t.calls > 0 && (
              <MeterChart
                data={data}
                colors={colors}
                selection={selection}
                rest={chartRows.length > 5}
                bucket={bucket}
                setBucket={setBucket}
                onMetric={onMetric}
              />
            )}
            {t.calls > 0 && (
              <div className="source-strip">
                <span>
                  <i />
                  {tx('Ölçülen')} <b>{nfmt(t.reportedCalls ? t.reported : null)}</b>
                </span>
                <span>
                  <i />
                  {tx('Tahmin')} <b>{nfmt(t.estimatedCalls ? t.estimated : null)}</b>
                </span>
                {!!t.unmeasured && (
                  <span>
                    {tx('Ölçülmedi')} <b>{countLabel(t.unmeasured, 'çağrı', 'call')}</b>
                  </span>
                )}
                <span className="lastsync" title={tx('Son güncelleme')}>
                  <Clock3 size={12} />
                  {shortTime(data.updated)}
                </span>
              </div>
            )}
          </section>
          {mode === 'live' && !target && !filtered && <ComputerUse data={data} tokens={s.snapshot.tokens} />}
          {t.calls > 0 ? (
            <>
              <Performance data={data} />
              <Breakdown
                data={data}
                split={split}
                setSplit={setSplit}
                colors={colors}
                filter={filter}
                change={change}
              />
              <Method />
              <Recent data={data} />
            </>
          ) : (
            <>
              <Empty
                body={
                  filtered
                    ? tx('Seçili filtreleri veya dönemi değiştir.')
                    : tx('Bir görev veya sohbet başladığında çağrılar burada görünecek.')
                }
                icon={<ChartColumnIncreasing size={24} />}
                action={
                  filtered ? (
                    <button className="btn" onClick={reset}>
                      {tx('Filtreleri temizle')}
                    </button>
                  ) : mode === 'live' && s.book.some((t) => t.mode === 'demo') ? (
                    <button className="btn" onClick={() => setMode('demo')}>
                      {tx('Prova istatistiklerine bak')}
                    </button>
                  ) : null
                }
              >
                {filtered
                  ? tx('Sonuç bulunamadı')
                  : mode === 'live'
                    ? tx('Bu dönemde canlı kullanım yok')
                    : tx('Bu dönemde prova yok')}
              </Empty>
              <Method />
            </>
          )}
        </div>
      )}
    </div>
  )
}
