// docs/karar-PAO-23A.md rules 2-4. Kept apart from analytics.jsx so the job
// view does not load the chart code.
import { tx, labels, intl, countLabel } from '../lib/i18n.mjs'
import { useOffice } from './common.jsx'

const nfmt = (n) => (n == null ? '—' : Number(n).toLocaleString(intl()))
// One line in the job view; the four stage
// groups when opened. The target never stops, delays or reroutes a call.
export const targetGroups = labels({ plan: 'Planlama', build: 'Geliştirme', review: 'İnceleme', repair: 'Düzeltme' })
export function TokenTarget({ b }) {
  if (!b || (!b.calls && b.target == null)) return null
  const value = (n, atLeast) => (atLeast ? tx('en az') + ' ' : '') + nfmt(n)
  return (
    <details className={'token-target' + (b.over ? ' over' : '')}>
      <summary>
        <b>
          {/* PAO-23B item 4: nothing measured is "unmeasured", not "at least 0". */}
          {tx('Token')} · {b.calls > 0 && b.unmeasured === b.calls ? tx('Ölçülmedi') : value(b.used, b.atLeast)}
          {b.target != null && ' / ' + nfmt(b.target)}
        </b>
        {b.unmeasured > 0 && (
          <small>{countLabel(b.unmeasured, 'çağrı ölçülmedi', 'unmeasured call', 'unmeasured calls')}</small>
        )}
      </summary>
      <div className="token-groups">
        {Object.keys(targetGroups).map((k) => {
          const g = b.groups[k]
          return (
            <div key={k}>
              <span>{targetGroups[k]}</span>
              <b>{!g.calls ? '—' : g.unmeasured === g.calls ? tx('Ölçülmedi') : value(g.used, g.unmeasured > 0)}</b>
              <small>{countLabel(g.calls, 'çağrı', 'call')}</small>
            </div>
          )
        })}
      </div>
    </details>
  )
}
export function JobTokens() {
  const { s, j } = useOffice()
  if (!j || j.mode !== 'live') return null
  return <TokenTarget b={s.usage?.budget} />
}
