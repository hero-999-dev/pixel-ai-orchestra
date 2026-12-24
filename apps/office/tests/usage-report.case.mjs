import assert from 'node:assert/strict'
import { test } from 'node:test'
import { office } from './helpers.mjs'
import { sampleLedger } from './usage-sample.mjs'
import { analytics } from '../lib/analytics.mjs'
import { renderUsageReport, UsageReports } from '../lib/usage-report.mjs'
import { setLanguage } from '../lib/i18n.mjs'
const now = new Date(2026, 11, 20, 13, 30).getTime()
const dashboard = (t) => {
  const c = office(t)
  const main = sampleLedger(c, now)
  const query = { filter: { project: main }, mode: 'live', period: '2026-12', split: 'pool' }
  setLanguage('en')
  const view = (q) => analytics(c.ledger, c.projects, q, now)
  return { c, main, query, view, data: view(query) }
}
test('monthly receipt reconciles grouped totals, shared Vibe, individual quota and native currencies', (t) => {
  const { query, data } = dashboard(t)
  const html = renderUsageReport(data, query)
  assert.ok(html.includes('Usage report') && html.includes('1,000,000'))
  for (const amount of [
    '280,000',
    '220,000',
    '200,000',
    '100,000',
    '120,000',
    '80,000',
    '320,000',
    '4.00 EUR',
    '2.50 EUR',
    '1.50 EUR',
    '2.5 pp',
    '1.5 pp',
    '3.00 USD',
  ]) {
    assert.ok(html.includes(amount), amount)
  }
  assert.ok(html.includes('glm-5-3'))
  assert.ok(html.includes('Content-Security-Policy'))
  assert.doesNotMatch(html, /fixture-|<script|<iframe|http:|https:|data:image/i)
  assert.ok(!html.includes('Orbit') && !html.includes('58,000'))
})
test('selected time and metric are honoured in a translated, script-free receipt', (t) => {
  const { query, data, view } = dashboard(t)
  setLanguage('tr')
  const metric = data.trends.find((r) => r.pool === 'mistral' && r.kind === 'amount').id
  const filter = { ...query, bucket: data.series[0].id, metric }
  const scoped = view(filter)
  assert.ok(scoped.total.tokens > 0 && scoped.total.tokens < 1000000)
  const html = renderUsageReport(scoped, filter)
  assert.match(html, /Kullanım raporu/)
  assert.match(html, /2026-12-01/)
  assert.match(html, /Vibe.+EUR/)
  assert.equal((html.match(/<span [^>]+title="2026-/g) || []).length, 1)
  assert.ok(html.includes(scoped.total.tokens.toLocaleString('tr-TR')))
  assert.ok(!html.includes('1.000.000'))
})
test('the report includes project and model labels without user questions or markup injection', (t) => {
  const { data, query } = dashboard(t)
  data.groups.project[0].title = '<script>escaped-project</script>'
  data.groups.model[0].model = '</td><img src=x>'
  data.recent[0].title = 'sensitive brief'
  data.groups.thread[0].title = 'sensitive talk'
  data.runTitle = 'sensitive task'
  const html = renderUsageReport(data, query)
  assert.doesNotMatch(html, /<script|<img|sensitive|fixture-/)
  assert.ok(html.includes('&lt;script&gt;escaped-project') && html.includes('&lt;img src=x&gt;'))
})
test('a PDF reuses one frozen report, old receipts expire, empty reports are rejected', (t) => {
  const { data, query, view } = dashboard(t)
  const reports = new UsageReports()
  const file = reports.create(data, query)
  assert.match(file.name, /live-2026-12\.html$/)
  assert.equal(file.text, file.staticHtml)
  data.total.tokens = 9123456
  assert.ok(reports.get(file.id).text.includes('1,000,000'))
  assert.throws(() => reports.get('<body>'), { code: 'report' })
  for (let i = 0; i < 3; i++) reports.create(data, query)
  assert.throws(() => reports.get(file.id), { code: 'report' })
  assert.throws(() => reports.create(view({ mode: 'demo' }), { mode: 'demo' }), { code: 'report' })
})
test('a selected model or stage does not reveal other project aggregates', (t) => {
  const { query, view } = dashboard(t)
  const opts = { ...query, filter: { stage: 'chat' }, metric: 'calls' }
  const data = view(opts)
  const html = renderUsageReport(data, opts)
  assert.ok(html.includes('58,000') && html.includes('General chat'))
  assert.doesNotMatch(html, /Mistral|glm-5-3|1,000,000/)
})
