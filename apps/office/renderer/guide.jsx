import { useState } from 'react'
import { BookOpen, ChevronRight, Search, ArrowRight } from 'lucide-react'
import { lessons } from '../guide/topics.mjs'
import { tx, intl } from '../lib/i18n.mjs'
import { Avatar, Modal, Empty, useOffice } from './common.jsx'
import './guide.css'

export function Guide({ close }) {
  const { s, open, dismiss, go, analyze } = useOffice()
  const entries = lessons(s.general.ui)
  const [chapter, select] = useState('start'),
    [query, search] = useState('')
  const clean = (text) =>
    text.toLocaleLowerCase(intl()).normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i')
  const visible = entries.filter(
    (entry) =>
      !query.trim() ||
      clean([entry.title, entry.intro, ...entry.steps.flat()].join(' ')).includes(clean(query.trim())),
  )
  const current = visible.find((x) => x.id === chapter) || visible[0]
  const index = entries.indexOf(current)
  const labels = {
    team: tx('Ekibi düzenle'),
    settings: tx('Ofis ayarları'),
    rules: tx('İş akışı'),
    limits: tx('Limit ve bağlantılar'),
    history: tx('Görevler'),
    analytics: tx('Analiz'),
    memory: tx('Ortak hafıza'),
    performance: tx('Bu projedeki performans'),
  }
  function visit() {
    if (current.action === 'analytics') return analyze()
    if (current.action === 'history') {
      dismiss()
      go('history')
      return
    }
    open(current.action)
  }
  return (
    <Modal
      title={tx('Pixel AI Orchestra kılavuzu')}
      sub={'Pixel Pomo Engine · ' + s.version}
      close={close}
      width={835}
      flat
      icon={<BookOpen size={19} />}
      foot={
        <>
          <small>F1 · {tx('Kılavuz')}</small>
          <div className="expand" />
          {current && (
            <button className="btn" onClick={visit}>
              {labels[current.action]}
              <ArrowRight size={14} />
            </button>
          )}
          <button className="btn primary" onClick={close}>
            {tx('Kapat')}
          </button>
        </>
      }
    >
      <div className="reader">
        <aside className="scroll">
          <label className="find">
            <Search size={15} />
            <input
              aria-label={tx('Kılavuzda ara')}
              placeholder={tx('Kılavuzda ara')}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          {visible.map((x) => (
            <button key={x.id} aria-pressed={x === current} onClick={() => select(x.id)}>
              <span>{String(entries.indexOf(x) + 1).padStart(2, '0')}</span>
              {x.title}
              {x === current && <ChevronRight size={14} />}
            </button>
          ))}
        </aside>
        {current ? (
          <article key={current.id} className="scroll">
            <header>
              <Avatar size={44} a={s.roster.find((a) => a.look === index) || s.roster[index]} />
              <div>
                <h2>{current.title}</h2>
                <p>{current.intro}</p>
              </div>
            </header>
            {current.steps.map(([name, body]) => (
              <section key={name}>
                <h3>{name}</h3>
                <p>{body}</p>
              </section>
            ))}
            {visible.indexOf(current) + 1 < visible.length && (
              <button className="link" onClick={() => select(visible[visible.indexOf(current) + 1].id)}>
                {visible[visible.indexOf(current) + 1].title}
                <ChevronRight size={14} />
              </button>
            )}
          </article>
        ) : (
          <Empty icon={<BookOpen size={24} />} body={tx('Farklı bir arama deneyebilirsin.')}>
            {tx('Konu bulunamadı')}
          </Empty>
        )}
      </div>
    </Modal>
  )
}
