import { ChevronRight } from 'lucide-react'
import { tx } from '../lib/i18n.mjs'
import './failure.css'

// docs/karar-PAO-82A.md: closed until the owner opens it.
export function FailureText({ text }) {
  return text ? (
    <details className="failure-text">
      <summary>
        <ChevronRight size={12} /> {tx('Programın hata metni')}
      </summary>
      <pre>{text}</pre>
    </details>
  ) : null
}
