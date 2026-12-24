import { useState } from 'react'
import { History, ListChecks, ShieldCheck, NotebookPen, ChevronRight, ClipboardCheck } from 'lucide-react'
import { tx, countLabel, intl } from '../lib/i18n.mjs'
import {
  auditorRoute,
  auditVersions,
  exampleResult,
  qualityLabel,
  qualityVerdict,
  reviewStamp,
  testEvidence,
} from '../lib/quality.mjs'
import { displayModel } from '../lib/model-labels.mjs'
import { providers } from '../lib/catalog.mjs'
import { useOffice, Avatar, dateTime } from './common.jsx'
import { Answer } from './answer.jsx'

export function JumpBar({ anchors }) {
  const { j } = useOffice()
  const sections = [
    ['review', tx('Kalite kontrolü'), !!j.quality || !j.direct],
    ['answer', tx('Yanıt'), true],
    ['files', tx('Dosyalar') + ' · ' + j.files.length, !!j.files.length],
    ['test', tx('Test ve doğrulama'), !j.direct || !!j.test],
  ]
  return (
    <nav className="deliverynav" aria-label={tx('Teslim bölümleri')}>
      {sections
        .filter(([, , show]) => show)
        .map(([id, label]) => (
          <button
            type="button"
            className="btn quiet"
            key={id}
            onClick={() => {
              const el = anchors.current[id]
              if (!el) return
              el.scrollIntoView({ block: 'start' })
              el.focus({ preventScroll: true })
            }}
          >
            {label}
          </button>
        ))}
    </nav>
  )
}
function TestBadge({ e }) {
  if (!e) return null
  const word =
    e.status === 'stale'
      ? tx('Geçersiz · Dosyalar değişti')
      : e.status === 'empty'
        ? tx('Çalışan test bulunamadı')
        : e.status === 'passed'
          ? tx('Geçti')
          : tx('Başarısız veya durduruldu')
  return (
    <span className={'testbadge ' + e.status}>
      <ClipboardCheck size={15} />
      {e.count != null ? countLabel(e.count, 'test', 'test') + ' · ' : tx('Proje testi') + ' · '}
      {word}
      <small>{dateTime(e.at)}</small>
    </span>
  )
}
function Versions({ audit }) {
  const { j } = useOffice()
  const versions = auditVersions(j, audit)
  if (!audit?.checkedIds?.length || !versions.length) return null
  const v = (n) => (n ? 'v' + n : '—')
  return (
    <div className="versionlist" aria-label={tx('Denetlenen ve güncel sürümler')}>
      {versions.map((f) => (
        <span key={f.name} className={f.changed ? 'changed' : ''}>
          <span>{f.name}</span>{' '}
          <b>
            {v(f.previous)}
            {f.changed ? ' → ' + v(f.current) : ''}
          </b>
        </span>
      ))}
    </div>
  )
}
function Review({ audit }) {
  const { j } = useOffice()
  const route = auditorRoute(j, audit)
  return (
    <div className="auditbody">
      {audit.agent && (
        <div className="row">
          <Avatar a={j.team.find((a) => a.id === audit.agent)} size={27} />
          <b>{route ? displayModel(route) : audit.agent}</b>
          {route?.pool && <small>{providers[route.pool]?.name}</small>}
          {audit.at && <small>{dateTime(audit.at)}</small>}
        </div>
      )}
      <Versions audit={audit} />
      <Answer text={audit.answer} />
      {audit.contributor && (
        <p className="audit-warning">
          {tx('Denetçi teslimdeki dosyalardan birini yazdı. Bağımsız onay veremiyor.')}
        </p>
      )}
      {audit.conflict && (
        <p className="audit-warning">
          {tx('Onay ile bildirilen karşı örnekler çelişiyor. İkinci bir kontrol gerekli.')}
        </p>
      )}
      {!!audit.examples?.length && (
        <details className="audit-examples" open>
          <summary>
            <ListChecks size={15} />
            {tx('Tekrar denenecek örnekler')} · {audit.examples.length}
          </summary>
          {!audit.probed && <small>{tx('Denetçinin öngörüsü. Bu örnekler otomatik çalıştırılmadı.')}</small>}
          {audit.examples.map((row, i) => (
            <div className="audit-example" key={i}>
              <strong>
                #{i + 1}
                {row.path && ' · ' + row.path}
              </strong>
              <dl>
                <dt>{tx('Girdi')}</dt>
                <dd>{row.input}</dd>
                <dt>{tx('Beklenen')}</dt>
                <dd>{row.expected}</dd>
                <dt>{tx('Öngörülen')}</dt>
                <dd>{row.predicted}</dd>
                {audit.probed && (
                  <>
                    <dt>{tx('Yerel sonuç')}</dt>
                    <dd>{exampleResult(row)}</dd>
                  </>
                )}
              </dl>
            </div>
          ))}
        </details>
      )}
      {!!audit.checks?.length && (
        <ul>
          {audit.checks.map((v, i) => (
            <li key={i}>{v}</li>
          ))}
        </ul>
      )}
      {audit.incomplete && <p>{tx('Bazı içerikler eksik veya kısaltılmış. Tam onay verilemedi.')}</p>}
      {audit.versionMismatch && <p>{tx('Uygulanan öneri diskteki sürümle eşleşmedi.')}</p>}
      {audit.testProblem && <p>{tx('Denetim sırasında geçerli ve başarılı bir test sonucu yoktu.')}</p>}
    </div>
  )
}
function LocalNote() {
  const { j, api, safe, s } = useOffice()
  const note = j.validationNote
  const [edit, start] = useState(null)
  const [busy, wait] = useState(false)
  const editable = j.status === 'review' && !s.testing
  if (j.mode !== 'live' || (!note && !editable)) return null
  const save = () => {
    if (!edit || busy) return
    wait(true)
    safe(async () => {
      await api('control', { id: j.id, op: 'validationNote', ...edit })
      start(null)
    }).finally(() => wait(false))
  }
  return (
    <div className="notebox">
      <div className="row split">
        <b>
          <NotebookPen size={14} /> {tx('Yerel doğrulama notu')}
        </b>
        {editable && !edit && (
          <button
            type="button"
            className="btn"
            onClick={() => start({ text: note?.text || '', stamp: reviewStamp(j), previous: note?.at || 0 })}
          >
            {note ? tx('Düzenle') : tx('Not ekle')}
          </button>
        )}
      </div>
      {edit ? (
        <>
          <textarea
            autoFocus
            maxLength={2000}
            rows={4}
            aria-label={tx('Yerel doğrulama notu')}
            placeholder={tx('Doğrulanan bulguları ve varsa itiraz gerekçeni yaz.')}
            value={edit.text}
            onChange={(e) => start({ ...edit, text: e.target.value })}
          />
          <div className="row">
            <small>
              {edit.text.length} / {(2000).toLocaleString(intl())}
            </small>
            <span className="expand" />
            <button type="button" className="btn" disabled={busy} onClick={() => start(null)}>
              {tx('Vazgeç')}
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={!editable || busy || (!note && !edit.text.trim())}
              onClick={save}
            >
              {!edit.text.trim() && note ? tx('Notu kaldır') : tx('Notu kaydet')}
            </button>
          </div>
        </>
      ) : (
        note && (
          <>
            <p>{note.text}</p>
            <small className={note.stale ? 'agednote' : ''}>
              {dateTime(note.at)} · {note.stale ? tx('Önceki incelemeye ait') : tx('Güncel sürüm')}
            </small>
          </>
        )
      )}
      {(note || edit) && (
        <small>
          {tx(
            'Bu not yalnızca burada saklanır. Modele veya rapora eklenmez. Denetçinin kararını değiştirmez.',
          )}
        </small>
      )}
    </div>
  )
}
export function AuditEvidence() {
  const { j } = useOffice()
  const q = j.quality,
    old = [...(j.auditHistory || [])].reverse()
  const stale = qualityVerdict(j) === 'stale'
  const diff = q ? auditVersions(j, q).filter((f) => f.changed) : []
  return (
    <>
      {q && !stale && <Review audit={q} />}
      {stale && (
        <div className="staleinfo">
          <b>{tx('Denetimden sonra içerik veya test durumu değişti.')}</b>
          {!!diff.length && <Versions audit={q} />}
          {q.stale && <small>{tx('Uygulanan öneri diskteki sürümle eşleşmedi.')}</small>}
          <small>{tx('Önceki karar güncel sürüm için onay sayılmaz.')}</small>
        </div>
      )}
      {j.test && <TestBadge e={testEvidence(j.test)} />}
      {stale && q && (
        <details className="pastcheck">
          <summary>
            <ListChecks size={15} /> {tx('Son denetim')} · {qualityLabel(q.verdict)}{' '}
            <ChevronRight size={14} />
          </summary>
          <Review audit={q} />
        </details>
      )}
      {!!old.length && (
        <details className="pastcheck">
          <summary>
            <History size={15} /> {tx('Önceki denetimler')} · {old.length} <ChevronRight size={14} />
          </summary>
          {old.map((a, i) => (
            <details className="pastcheck" key={String(a.at) + i}>
              <summary>
                <ShieldCheck size={14} /> {a.at ? dateTime(a.at) + ' · ' : ''}
                {qualityLabel(a.verdict)}
                <ChevronRight size={14} />
              </summary>
              <Review audit={a} />
            </details>
          ))}
        </details>
      )}
      <LocalNote key={j.id} />
    </>
  )
}
