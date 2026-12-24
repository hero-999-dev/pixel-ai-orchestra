import { randomUUID } from 'node:crypto'
import { tx, intl, isEnglish, language, percent } from './i18n.mjs'
import { periods, providers, titles } from './catalog.mjs'
import { OfficeError } from './capacity.mjs'
import { chartMeasure, chartSelection } from './trends.mjs'
import { staticPage } from './artifacts.mjs'
import { esc } from './workspace.mjs'

// A receipt contains scoped aggregates only. Do not copy run titles, paths, prompts,
// raw CLI replies, model notes or task IDs, even when the scope is one conversation.
const css = `
*{box-sizing:border-box}
body{margin:0;background:#f2f4f8;color:#20283d;font-family:"Segoe UI",sans-serif;font-size:13px;font-variant-numeric:tabular-nums}
main{max-width:970px;background:white;margin:auto;padding:28px 32px}
header{display:flex;align-items:center;gap:12px;border-bottom:3px solid #182136;padding:0 0 15px}
header svg{flex:none}header strong{letter-spacing:1.6px;font:700 12px Consolas,monospace;text-transform:uppercase}
h1{font-size:25px;margin:2px 0 0;letter-spacing:-.7px}h2{font-size:16px;margin:22px 0 9px;break-after:avoid}
p{margin:5px 0;line-height:1.5}small{font-size:11px;color:#516073}
time{text-align:right;margin-left:auto;font-size:12px;line-height:1.8}
.scope{color:#39455c;margin:12px 0;overflow-wrap:anywhere}
.stats{display:grid;grid-template-columns:1.55fr 1fr 1fr 1fr;background:#182136;color:#c8d2ea;break-inside:avoid}
.stats>div{padding:14px 13px;border-left:1px solid #37405b;min-width:0}
.stats>div:first-child{border:0}.stats b{font-size:clamp(16px,2.4vw,25px);display:block;letter-spacing:-.5px;color:#fff;overflow-wrap:anywhere}
.stats>div:first-child b{color:#93ebc1}.stats small,.track small{color:#c8d2ea}
.track{background:#242d44;color:#fff;padding:14px 16px;break-inside:avoid}
.legend{display:flex;justify-content:space-between;gap:10px;align-items:baseline}
.spark{display:flex;gap:3px;height:95px;align-items:end;justify-content:space-around;margin:12px 0 4px;border-bottom:1px solid #aeb9d1;
background:repeating-linear-gradient(to top,#384563 0 1px,transparent 1px 24px)}
.spark span{flex:1;background:repeating-linear-gradient(to top,#8fddc1 0 4px,transparent 4px 6px);max-width:52px;min-width:0}
.spark .peak{background:repeating-linear-gradient(to top,#c1acff 0 4px,transparent 4px 6px)}
.spark .unknown{background:#96a0b6;height:2px}
.note{padding:8px 0;color:#526078;font-size:12px;line-height:1.5;break-inside:avoid}
.warning{border-left:3px solid #b37921;background:#fff2da;padding:9px 13px;margin:12px 0;break-inside:avoid}
table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:12px}
th,td{text-align:right;padding:8px 7px;border-bottom:1px solid #dae1eb;overflow-wrap:anywhere;vertical-align:middle}
th{font-size:11px;background:#edf2f7;font-weight:650}th:first-child,td:first-child{text-align:left}
tbody tr:nth-child(even){background:#f8fafc}td small,td em{display:block;font-style:normal;line-height:1.4;margin-top:3px}
tr{break-inside:avoid}
td em{color:#4a3c7f;font-size:11px}thead{display:table-header-group}
.bar{margin-top:5px;width:100%;display:block;height:5px;background:#e4e9f2}
.bar i{display:block;height:100%;background:repeating-linear-gradient(to right,#297b6c 0 6px,#fff 6px 8px)}
footer{color:#536075;border-top:2px solid #dfe4f0;margin-top:20px;padding-top:12px;break-inside:avoid;font-size:11px}
td .line{line-height:1.55}td .line small{display:inline;margin-right:6px}
td .alias{display:inline;margin-left:6px}.bar i{min-width:0}
@page{@bottom-left{content:"PIXEL AI ORCHESTRA";font:10px Consolas,monospace;color:#59667a}@bottom-right{content:counter(page) " / " counter(pages);font:10px Consolas,monospace;color:#59667a}}
@media print{body{background:white}main{padding:4px 12px}h1{font-size:22px}h2{font-size:15px;margin:17px 0 7px}th,td{padding:6px}
.note{padding:7px 0}.stats b{font-size:19px}.details{break-before:page}.details h2:first-child{margin-top:0}
footer{margin-top:14px;padding-top:7px}footer p{margin:4px 0;line-height:1.4}}
@media screen and (max-width:640px){main{padding:15px 9px}.stats{grid-template-columns:1fr 1fr}table{font-size:11px}th,td{padding:5px 3px}header{flex-wrap:wrap}time{text-align:left;margin-left:0}}
`
const logo =
  '<svg width="40" height="40" viewBox="0 0 40 40"><path fill="#19223b" d="M4 0H36V4H40V36H36V40H4V36H0V4H4Z"/><path fill="#87e1b5" d="M7 21H13V31H7ZM17 14H23V31H17ZM27 8H33V31H27Z"/></svg>'
const poolName = (key) => providers[key]?.name || key
const n = (x, places = 0) => Number(x).toLocaleString(intl(), { maximumFractionDigits: places })
const money = (value, code = 'USD') => {
  if (value > 0 && value < 0.000001) return '&lt;' + money(0.000001, code)
  return (
    value.toLocaleString(intl(), { minimumFractionDigits: 2, maximumFractionDigits: 6 }) + ' ' + esc(code)
  )
}
const units = (value) => (value > 0 && value < 0.001 ? '&lt;' + n(0.001, 3) : n(value, 3))
const stamp = (time, clock = false) =>
  new Date(time).toLocaleString(intl(), { dateStyle: 'medium', ...(clock ? { timeStyle: 'short' } : {}) })
const periodName = (x) => esc(periods[x.period] || x.period) + (x.scope !== 'all' ? ' · ' + esc(x.scope) : '')
const titleOf = (x) =>
  x.kind === 'reference'
    ? tx('CLI referansı')
    : x.kind === 'api'
      ? tx('API tahmini')
      : esc(poolName(x.pool)) + ' · ' + periodName(x)
function pointText(value) {
  return units(value) + ' ' + (isEnglish() ? 'pp' : 'puan')
}
function quotaText(row) {
  const entries = []
  const line = (name, value) =>
    entries.push('<div class="line"><small>' + name + '</small><b>' + value + '</b></div>')
  for (const item of Object.values(row.limits || {})) {
    const usage = [
      item.points > 0 ? pointText(item.points) : '',
      item.amount != null ? money(item.amount, item.currency) : '',
    ].filter(Boolean)
    if (!usage.length) continue
    line(periodName(item), usage.join(' · '))
  }
  if (row.priced) line(tx('API tahmini'), money(row.api))
  if (row.held) line(tx('Ayrılan pay'), money(row.held))
  if (row.referenceCount) line(tx('CLI referansı'), money(row.reference))
  return entries.join('') || '—'
}
function renderChart(data, query) {
  const selection = chartSelection(data.trends, query.metric)
  const { active } = selection
  const set = data.series.filter((bin) => !query.bucket || bin.id === query.bucket)
  const label = active
    ? titleOf(active) + ' · ' + (active.kind === 'points' ? tx('Kota etkisi') : esc(active.currency))
    : selection.tab === 'calls'
      ? tx('Çağrılar')
      : tx('Token kullanımı')
  // Adjacent bins may be combined on very long histories. All calls still contribute.
  const stride = Math.max(1, Math.ceil(set.length / 60))
  const cells = []
  for (let i = 0; i < set.length; i += stride) {
    const part = set.slice(i, i + stride)
    const metrics = part.map((c) => chartMeasure(c, selection).value).filter(Number.isFinite)
    const first = part[0].id,
      last = part.at(-1).id
    cells.push({
      label: first === last ? first : first + ' – ' + last,
      value: metrics.length ? metrics.reduce((a, b) => a + b, 0) : null,
    })
  }
  if (!cells.length) return ''
  const peak = Math.max(0, ...cells.map((c) => c.value || 0))
  const fmt = (v) =>
    v == null
      ? '—'
      : active?.kind === 'points'
        ? pointText(v)
        : active?.currency
          ? money(v, active.currency)
          : n(v)
  const bars = cells
    .map((c) => {
      const height = peak && c.value ? Math.max(4, Math.round((c.value / peak) * 15) * 6) : 0
      const style =
        c.value == null
          ? 'class="unknown"'
          : 'class="' + (c.value === peak ? 'peak' : '') + '" style="height:' + height + 'px"'
      return '<span ' + style + ' title="' + esc(c.label) + ' · ' + fmt(c.value) + '"></span>'
    })
    .join('')
  const top = cells.find((c) => c.value === peak)
  const caption = top && peak ? tx('En yüksek') + ' · ' + esc(top.label) + ' · ' + fmt(peak) : '—'
  return (
    '<div class="track"><div class="legend"><b>' +
    label +
    '</b><small>' +
    caption +
    '</small></div><div class="spark">' +
    bars +
    '</div><div class="legend"><small>' +
    esc(cells[0].label) +
    '</small><small>' +
    esc(cells.at(-1).label) +
    '</small></div></div>'
  )
}
function rowsFor(data, kind) {
  const rows = data.groups[kind]
  if (!rows.length) return ''
  const title = {
    pool: tx('Abonelikler'),
    model: tx('Modeller'),
    project: tx('Projeler'),
    stage: tx('Aşamalar'),
  }[kind]
  const count = rows.length
  const limit = 120
  const moneyView = kind === 'pool' || kind === 'model'
  const lastHeaders = moneyView
    ? '<th>' + tx('Tahmini kota ve tutar') + '</th>'
    : '<th>' + tx('Giriş') + '</th><th>' + tx('Çıkış') + '</th>'
  const body = rows
    .slice(0, limit)
    .map((row) => {
      const share = data.total.tokens ? (100 * row.tokens) / data.total.tokens : 0
      const name = kind === 'stage' ? titles[row.id] || row.title : row.title
      const model =
        kind === 'model'
          ? '<small class="alias">' + esc(poolName(row.pool)) + '</small><em>' + esc(row.model) + '</em>'
          : ''
      const note =
        (row.estimated ? '<small>' + tx('Tahmin') + ' · ' + n(row.estimated) + '</small>' : '') +
        (row.unmeasured ? '<small>' + tx('Ölçülmedi') + ' · ' + n(row.unmeasured) + '</small>' : '')
      const bar = data.total.tokens
        ? percent(share, 1) + '<span class="bar"><i style="width:' + Math.min(100, share) + '%"></i></span>'
        : '—'
      const last = moneyView
        ? '<td>' + quotaText(row) + '</td>'
        : '<td>' +
          (row.inputs ? n(row.input) : '—') +
          '</td><td>' +
          (row.outputs ? n(row.output) : '—') +
          '</td>'
      return (
        '<tr><td><b>' +
        esc(name) +
        '</b>' +
        model +
        '</td><td>' +
        n(row.calls) +
        '</td><td><b>' +
        (row.estimatedCalls + row.reportedCalls ? n(row.tokens) : '—') +
        '</b>' +
        note +
        '</td><td>' +
        bar +
        '</td>' +
        last +
        '</tr>'
      )
    })
    .join('')
  return (
    '<h2>' +
    title +
    ' · ' +
    n(count) +
    '</h2><table><thead><tr><th style="width:28%">' +
    title +
    '</th><th style="width:10%">' +
    tx('Çağrı') +
    '</th><th style="width:18%">' +
    (isEnglish() ? 'Tokens' : 'Token') +
    '</th><th style="width:13%">' +
    tx('Pay') +
    '</th>' +
    lastHeaders +
    '</tr></thead><tbody>' +
    body +
    '</tbody></table>' +
    (count > limit
      ? '<p class="note">' + tx('İlk 120 satır gösteriliyor. Bütün çağrılar için CSV kullan.') + '</p>'
      : '')
  )
}
function scopeOf(data, query) {
  const filters = []
  if (data.thread || query.filter?.thread) filters.push(tx('Tek konuşma'))
  if (data.run) filters.push(tx('Tek görev'))
  for (const kind of ['project', 'model', 'pool', 'stage']) {
    if (!query.filter?.[kind]) continue
    const row = data.groups[kind][0]
    if (row) filters.push(kind === 'stage' ? titles[row.id] || row.title : row.title)
  }
  if (query.bucket) filters.push(data.series.find((c) => c.id === query.bucket)?.id || '')
  return filters.length ? filters.map(esc).join(' · ') : tx('Tüm kullanım')
}
export function renderUsageReport(data, query = {}) {
  const t = data.total
  if (!t.calls) throw new OfficeError('report', tx('Bu seçimde kayıt yok.'))
  const prev = data.previous
  const mode = data.mode === 'demo' ? tx('Prova') : tx('Canlı')
  const stat = (label, value, sub = '') =>
    '<div>' + label + '<b>' + value + '</b><small>' + sub + '</small></div>'
  const delta = prev
    ? tx('Önceki ay') + ' · ' + n(prev.total.tokens) + (prev.range.partial ? ' · ' + tx('Aynı süre') : '')
    : ''
  const warning =
    data.mode === 'demo'
      ? '<p class="warning">' +
        tx('Prova sayıları örnektir. Aboneliğini ve canlı istatistiklerini etkilemez.') +
        '</p>'
      : ''
  const title = tx('Kullanım raporu')
  const details =
    data.groups.model.length >= 4 || data.groups.pool.length >= 4 || data.groups.project.length >= 4
      ? ' class="details"'
      : ''
  const html = `<!doctype html><html lang="${language()}"><head><title>Pixel AI Orchestra · ${title}</title><style>${css}</style></head>
  <body><main><header>${logo}<div><strong>Pixel AI Orchestra · ${mode}</strong><h1>${title}</h1></div>
  <time>${stamp(data.range.from)} – ${stamp(data.range.to - 1)}<br><small>${tx('Oluşturuldu')} · ${stamp(data.updated, true)}</small></time></header>
  <p class="scope">${scopeOf(data, query)}</p>${warning}
  <section class="stats">
  ${stat(tx('Toplam token'), t.reportedCalls + t.estimatedCalls ? n(t.tokens) : '—', delta)}
  ${stat(tx('Sağlayıcı sayacı'), t.reportedCalls ? n(t.reported) : '—', tx('Çağrı') + ' · ' + n(t.reportedCalls))}
  ${stat(tx('Tahmin'), t.estimatedCalls ? n(t.estimated) : '—', tx('Çağrı') + ' · ' + n(t.estimatedCalls))}
  ${stat(tx('Çağrılar'), n(t.calls), tx('Sürüyor') + ' · ' + n(t.active))}
  </section>
  ${renderChart(data, query)}
  <div class="note">${tx('Giriş')} · ${t.inputs ? n(t.input) : '—'} &nbsp; ${tx('Çıkış')} · ${t.outputs ? n(t.output) : '—'} &nbsp;
  ${tx('Ölçülmedi')} · ${n(t.unmeasured)} &nbsp; ${tx('Başarısız')} · ${n(t.failed)}</div>
  ${rowsFor(data, 'pool')}${rowsFor(data, 'project')}
  <section${details}>${rowsFor(data, 'model')}${rowsFor(data, 'stage')}</section>
  <footer><p>${tx('Pay, seçilen kapsamdaki token toplamına göredir. Rapor yalnızca Pixel AI Orchestra çağrılarını kapsar. Tüm tarihler yerel saattedir.')}</p>
  <p>${tx('Kota farkları yüzde puanı olarak gösterilir. Hesaptaki artış, aynı aralıkta çalışan modellerin token oranlarına göre tahmini dağıtılır. Diğer uygulamalar da bu artışa katkıda bulunabilir.')}</p>
  <p>${tx('Süreler ve para birimleri ayrı tutulur. API tahmininde kaydedilen fiyatlar kullanılır. Ayrılan paylar ve CLI referansları ek ücret değildir. Çizgi eksik ölçümü gösterir.')}</p></footer>
  </main></body></html>`
  return staticPage(html)
}

// Printing and saving use the same local snapshot the user opened even while new
// telemetry arrives. A renderer cannot pass arbitrary HTML into the print process.
export class UsageReports {
  constructor() {
    this.cache = new Map()
  }
  create(data, query) {
    const text = renderUsageReport(data, query)
    const id = randomUUID()
    const base = 'Pixel-AI-Orchestra-' + (data.mode === 'demo' ? 'demo' : 'live') + '-' + data.range.id
    if (this.cache.size >= 3) this.cache.delete(this.cache.keys().next().value)
    this.cache.set(id, { text, base })
    return { id, name: base + '.html', type: 'html', text, staticHtml: text }
  }
  get(id) {
    const value = this.cache.get(id)
    if (!value) throw new OfficeError('report', tx('Raporu Analiz ekranından yeniden aç.'))
    return value
  }
}
