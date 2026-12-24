import { useMemo } from 'react'
import { ScanText } from 'lucide-react'
import { tx, countLabel } from '../lib/i18n.mjs'
import { formatWarnings } from '../lib/response-shape.mjs'
import './response-shape.css'
export function FormatNotice({ request, answer }) {
  const issues = useMemo(() => formatWarnings(request, answer), [request, answer])
  if (!issues.length) return null
  const describe = (unit, n) =>
    unit === 'sentences'
      ? countLabel(n, 'cümle', 'sentence')
      : unit === 'words'
        ? countLabel(n, 'kelime', 'word')
        : unit === 'items'
          ? countLabel(n, 'madde', 'item')
          : countLabel(n, 'satır', 'line')
  return (
    <aside
      className="shape-warning"
      title={tx('Yerel sayım yaklaşık olabilir. Yanıt değiştirilmedi ve ek çağrı yapılmadı.')}
    >
      <ScanText size={14} />
      <div>
        <strong>{tx('Biçim kontrolü')}</strong>
        {issues.map(({ unit, limit, op, actual }) => (
          <span key={unit}>
            {tx('İstenen')} {op === 'max' ? '≤ ' : op === 'min' ? '≥ ' : ''}
            {describe(unit, limit)} · {tx('Algılanan')} {describe(unit, actual)}
          </span>
        ))}
      </div>
    </aside>
  )
}
