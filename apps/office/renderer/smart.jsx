import { useState } from 'react'
import { writableFiles } from '../lib/decide.mjs'
import {
  Activity,
  CalendarRange,
  ChevronRight,
  FilePenLine,
  NotebookTabs,
  Pin,
  Plus,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trash2,
} from 'lucide-react'
import { tx, intl, countLabel, percent } from '../lib/i18n.mjs'
import { planPace } from '../lib/pace.mjs'
import { REST_BELOW } from '../lib/rest.mjs'
import { providers, periods, titles } from '../lib/catalog.mjs'
import { displayModel } from '../lib/model-labels.mjs'
import { duration } from '../lib/console.mjs'
import { kindName, reasonName, stepName, stepReasonName } from '../lib/smart.mjs'
import { memoryLabel, noteKinds, proposedDecision } from '../lib/memory.mjs'
import { auditFiles, qualityVerdict } from '../lib/quality.mjs'
import { firstTimeShare, acceptedTokens } from '../lib/performance.mjs'
import { useOffice, Modal, Toggle, Tabs, Icon, Avatar, dateTime, Progress, previousOK } from './common.jsx'

const fmt = (n, d = 0) => (Number.isFinite(n) ? n.toLocaleString(intl(), { maximumFractionDigits: d }) : '—')
const signed = (n) => (n > 0 ? '+' + fmt(n, 1) : fmt(n, 1))
export function DecisionSummary({ choice, blank = false, next = null }) {
  if (!choice) return null
  return (
    <section className="decision">
      <div className="row split">
        <b>
          <Sparkles size={14} />
          {tx('Akıllı')} · {kindName(choice.kind)}
        </b>
        <span>
          {countLabel(choice.expected, 'çağrı', 'call')} · {tx('Tavan')} {choice.ceiling}
        </span>
      </div>
      <p>
        {blank
          ? tx('Boş taslak için örnek. Görevi yazdığında dağılım güncellenir.')
          : choice.reasons.map(reasonName).filter(Boolean).join(' · ')}
      </p>
      {stepName(next?.step) && (
        <p className="next-step">
          {tx('Sonraki adım')} · <b>{stepName(next.step)}</b>
          {stepReasonName(next.reason) && ' · ' + stepReasonName(next.reason)}
        </p>
      )}
      {!blank && (!!choice.plannedParts || !!choice.requestedParts || !!choice.requestedVoters) && (
        <div className="branch-summary">
          {choice.requestedParts && (
            <span>
              {tx('İstenen kol')} <b>{choice.requestedParts}</b>
            </span>
          )}
          <span>
            {tx('Planlanan kol')} <b>{choice.plannedParts}</b>
          </span>
          {choice.parallel > 0 && (
            <span>
              {tx('Eşzamanlı')} <b>{choice.parallel}</b>
            </span>
          )}
          {choice.requestedVoters && (
            <span>
              {tx('İstenen oy')} <b>{choice.requestedVoters}</b>
            </span>
          )}
          {(!!choice.plannedVoters || !!choice.requestedVoters) && (
            <span>
              {tx('Planlanan oy')} <b>{choice.plannedVoters}</b>
            </span>
          )}
        </div>
      )}
      {choice.shortage ? (
        <strong className="warn">{tx('Çağrı tavanı bu planı tamamlamaya yetmiyor.')}</strong>
      ) : (
        <small>
          {choice.kind === 'solo'
            ? tx('Bağımsız denetim yok.')
            : choice.kind === 'pair'
              ? tx('Tek teslim ve bağımsız kontrol.')
              : choice.kind === 'squad'
                ? tx('Plan, iş kolları, birleştirme ve bağımsız kontrol.')
                : tx('Plan, iş kolları, tartışma, oylama, birleştirme ve bağımsız kontrol.')}{' '}
          {choice.baseline > choice.expected && (
            <>
              {tx('Kayıtlı ekip akışı')} · {countLabel(choice.baseline, 'çağrı', 'call')}
            </>
          )}
        </small>
      )}
    </section>
  )
}

export function DeliveryRating() {
  const { s, j, act, open } = useOffice()
  // A plan is not a delivery: its use shows in the job that was started from it.
  if (j?.mode !== 'live' || !previousOK(j) || j.consoleSeat || j.discuss) return null
  return (
    <div className="rating">
      <span>{tx('Yanıtı değerlendir')}</span>
      {['useful', 'improve'].map((rating, i) => {
        const label = i ? tx('İyileştirilmeli') : tx('İşime yaradı')
        const selected = rating === j.rating
        const Glyph = i ? ThumbsDown : ThumbsUp
        return (
          <Icon
            key={rating}
            title={label}
            aria-pressed={selected}
            active={selected}
            disabled={s.testing}
            onClick={() => act('control', { id: j.id, op: 'rate', rating: selected ? null : rating })}
          >
            <Glyph size={14} />
          </Icon>
        )
      })}
      <div className="expand" />
      <button className="link" onClick={() => open('memory', { fromDelivery: true })}>
        <NotebookTabs size={13} />
        {tx('Not al')}
      </button>
    </div>
  )
}
export function useDecision() {
  const { s, j, skipDecision, setSkipDecision } = useOffice()
  const note = proposedDecision(j, s.memory)
  if (!note) return { fields: {}, remember: false, preview: null }
  // PAO-73A: nobody at this screen wrote an inbox job, so its note is saved only when ticked.
  const remember = !(skipDecision?.[j.id] ?? j.via === 'inbox')
  const preview = (
    <div className="remember-decision">
      <label>
        <input
          type="checkbox"
          checked={remember}
          onChange={() => setSkipDecision((state) => ({ ...state, [j.id]: remember }))}
        />
        <NotebookTabs size={13} />
        {tx('Onaylarken ortak hafızaya ekle')}
      </label>
      <p>{note}</p>
    </div>
  )
  return { remember, preview, fields: remember ? { remember: note, memoryVersion: s.memory.version } : {} }
}
// docs/karar-PAO-83A.md: writing and approving in one step, after the owner saw the list.
export function useWriteApprove() {
  const { j, p, api, open, dismiss } = useOffice()
  const decision = useDecision()
  const files = p?.dir ? writableFiles(j) : []
  const ask = (ids, warning = null) => {
    const chosen = j.files.filter((f) => ids.includes(f.id))
    const blocked = auditFiles(j).filter((f) => f.restricted && !f.applied)
    const line = (f) => f.name + (f.deleted ? ' · ' + tx('silinecek') : '')
    open('confirm', {
      title: tx('Yazılsın ve onaylansın mı?'),
      body: (
        <>
          {warning}
          {tx('Listelenen dosyalar proje klasörüne yazılacak.')}
          <p>{p.dir}</p>
          <p>{chosen.map(line).join('\n')}</p>
          {!!blocked.length && (
            <p>
              {tx('Kaynak olarak eklenmediği için yazılmayacak:')} {blocked.map((f) => f.name).join(', ')}
            </p>
          )}
        </>
      ),
      warning: !!warning,
      confirm: warning ? tx('Uyarıyı okudum, yaz ve onayla') : tx('Dosyaları yaz ve onayla'),
      action: async () => {
        await api('control', { id: j.id, op: 'accept', write: ids, acknowledge: !!warning, ...decision.fields })
        dismiss()
      },
    })
  }
  return { files, ask }
}
export function NoteHint({ matches, skipNotes, skip }) {
  const { open } = useOffice()
  if (!matches?.length) return null
  return (
    <div className="notehint">
      <button onClick={() => open('memory', { matches: matches.map((n) => n.id) })}>
        <NotebookTabs size={13} />
        {skipNotes ? tx('Notlar hariç') : countLabel(matches.length, 'ortak not', 'shared note')}
      </button>
      <button aria-pressed={!skipNotes} onClick={() => skip(!skipNotes)}>
        {skipNotes ? tx('Ekle') : tx('Bu kez çıkar')}
      </button>
    </div>
  )
}
const fresh = (enabled = false) => ({ text: '', kind: 'decision', enabled, pinned: false })
function fromJob(j) {
  const lesson = qualityVerdict(j) === 'revise'
  const answer = (lesson ? j.quality?.answer : j.final?.answer) || ''
  const files = (j.files || [])
    .filter((f) => f.applied)
    .map((f) => f.name)
    .join(', ')
  return {
    ...fresh(),
    kind: lesson ? 'lesson' : 'decision',
    text: [files.slice(0, 160), answer.replace(/\s+/g, ' ').trim()].filter(Boolean).join('\n').slice(0, 700),
  }
}
export function ProjectMemory({ close, fromDelivery = false, matches = [] }) {
  const { s, p, j, act, api, safe, dismiss } = useOffice()
  const memory = s.memory || { notes: [], version: 0, enabled: false }
  const canClip = j?.mode === 'live' && previousOK(j) && !j.consoleSeat
  const [draft, set] = useState(() => (fromDelivery && canClip ? fromJob(j) : null))
  const [discard, ask] = useState(false)
  const [view, change] = useState('notes')
  const [search, find] = useState('')
  const [busy, work] = useState(false)
  const patch = (property, value) => set((old) => ({ ...old, [property]: value }))
  const finish = () => {
    set(null)
    ask(false)
  }
  const edit = (item) => {
    set(item)
    ask(false)
  }
  async function commit(fields) {
    if (busy) return
    work(true)
    const result = await act('memory', { ...fields, version: memory.version })
    if (result != null && fields.action !== 'toggle') {
      finish()
      find('')
      change('notes')
    }
    work(false)
  }
  const visible = memory.notes
    .filter((n) =>
      [n.text, memoryLabel(n.kind)]
        .join(' ')
        .toLocaleLowerCase(intl())
        .includes(search.trim().toLocaleLowerCase(intl())),
    )
    .sort(
      (a, b) =>
        Number(matches.includes(b.id)) - Number(matches.includes(a.id)) ||
        Number(b.pinned) - Number(a.pinned) ||
        b.updated - a.updated,
    )
  const history = (s.runs || []).filter((r) => r.mode === 'live' && ['done', 'review'].includes(r.status))
  return (
    <Modal
      title={tx('Ortak hafıza')}
      icon={<NotebookTabs size={18} />}
      sub={p.name + ' · ' + countLabel(memory.notes.length, 'not', 'note')}
      width={665}
      close={draft ? finish : close}
      foot={
        draft ? (
          <>
            {draft.id && (
              <button
                className="btn"
                disabled={busy}
                onClick={() => (discard ? commit({ action: 'delete', id: draft.id }) : ask(true))}
              >
                <Trash2 size={14} />
                {discard ? tx('Silmeyi onayla') : tx('Sil')}
              </button>
            )}
            <div className="expand" />
            <button className="btn" onClick={finish}>
              {tx('Vazgeç')}
            </button>
            <button
              className="btn primary"
              disabled={busy || !draft.text.trim() || draft.text.length > 700}
              onClick={() => commit({ ...draft, action: 'save' })}
            >
              {tx('Notu kaydet')}
            </button>
          </>
        ) : (
          <>
            <button className="btn" onClick={close}>
              {tx('Kapat')}
            </button>
            <div className="expand" />
            {canClip && (
              <button className="btn" onClick={() => edit(fromJob(j))}>
                <FilePenLine size={14} />
                {tx('Teslimden not al')}
              </button>
            )}
            <button className="btn primary" onClick={() => edit(fresh(memory.enabled))}>
              <Plus size={14} />
              {tx('Yeni not')}
            </button>
          </>
        )
      }
    >
      {draft ? (
        <div className="memory-edit">
          <Tabs
            value={draft.kind}
            onChange={(v) => patch('kind', v)}
            tabs={noteKinds.map((k) => [k, memoryLabel(k)])}
          />
          <label className="field">
            {tx('Not')}
            <textarea
              maxLength={700}
              rows={7}
              value={draft.text}
              placeholder={tx('Projede geçerli bir kuralı, kararı veya öğrenilen dersi yaz.')}
              onChange={(e) => patch('text', e.target.value)}
            />
          </label>
          <div className="row split">
            <small>{tx('Gizli bilgi ekleme. Kaydetmeden önce metni kontrol et.')}</small>
            <small>{draft.text.length}/700</small>
          </div>
          {draft.origin && (
            <p>{tx('Bu karar onaylı teslime bağlı. Metni değiştirirsen bağımsız bir not olur.')}</p>
          )}
          <Toggle
            label={tx('Bu notun paylaşımına izin ver')}
            on={draft.enabled}
            onChange={(v) => patch('enabled', v)}
            description={
              memory.enabled
                ? tx('İlgili canlı görevlerde seçilebilir. Paylaşım izni olmayan tüm notlar yerelde kalır.')
                : tx('Proje paylaşımı kapalıyken notlar yalnızca bu cihazda kalır.')
            }
          />
          <Toggle
            label={tx('Sabitle')}
            on={draft.pinned}
            onChange={(v) => patch('pinned', v)}
            description={
              draft.kind === 'preference'
                ? tx('İzinli sabit tercihlere her görevde öncelik verilir.')
                : tx('Bu not yalnızca ilgili görevlerde öncelik kazanır.')
            }
          />
        </div>
      ) : (
        <>
          <Toggle
            label={tx('İlgili notları proje ekibiyle paylaş')}
            on={memory.enabled}
            onChange={(enabled) => commit({ action: 'toggle', enabled })}
            description={tx(
              'Bu projede her canlı görev veya model mesajı için en fazla 4 ortak not ve toplam 1.400 karakter. Göndermeden önce inceleyip çıkarabilirsin. Provalar ve sonradan başlatılan denetimler hariç.',
            )}
          />
          <div className="memory-head">
            <Tabs
              value={view}
              onChange={change}
              tabs={[
                ['notes', tx('Notlar')],
                ['runs', tx('Son teslimler')],
              ]}
            />
            {view === 'notes' && (
              <input
                type="search"
                value={search}
                placeholder={tx('Notlarda ara')}
                aria-label={tx('Notlarda ara')}
                onChange={(e) => find(e.target.value)}
              />
            )}
          </div>
          {view === 'runs' ? (
            <div className="notelist">
              <p>
                {tx('Bir teslimi açıp Not al ile düzenleyebilirsin. Geçmiş otomatik olarak paylaşılmaz.')}
              </p>
              {!history.length && <small>{tx('Henüz canlı teslim yok.')}</small>}
              {history.map((r) => (
                <button
                  key={r.id}
                  onClick={() =>
                    safe(async () => {
                      await api('select', { job: r.id })
                      dismiss()
                    })
                  }
                >
                  <span>
                    {dateTime(r.created)} · {r.status === 'done' ? tx('Tamamlandı') : tx('İncelemende')}
                  </span>
                  <strong>{r.title}</strong>
                </button>
              ))}
            </div>
          ) : (
            <div className="notelist">
              {!visible.length && (
                <div className="memory-empty">
                  <NotebookTabs size={28} />
                  <b>{memory.notes.length ? tx('Eşleşme yok') : tx('Projenin ilk notunu ekle')}</b>
                  <p>{tx('Mimari kararları, tercihleri ve geçmiş hataları burada tutabilirsin.')}</p>
                </div>
              )}
              {visible.map((n) => (
                <button key={n.id} onClick={() => edit(n)} className={matches.includes(n.id) ? 'picked' : ''}>
                  <span>
                    {n.pinned && <Pin size={12} />}
                    <b>{memoryLabel(n.kind)}</b> ·{' '}
                    {memory.enabled && n.enabled
                      ? matches.includes(n.id)
                        ? tx('Taslakla ilgili')
                        : tx('Ortak')
                      : tx('Yerel')}
                    {n.origin ? ' · ' + tx('Onaylı teslim') : ''}
                    <i className="expand" />
                    {dateTime(n.updated)} <FilePenLine size={13} />
                  </span>
                  <strong>{n.text}</strong>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </Modal>
  )
}

// docs/karar-PAO-22D.md rules 4 and 5. Display only.
export function performanceRows(data) {
  const out = []
  const first = firstTimeShare(data)
  if (first)
    out.push([
      tx('İlk seferde kabul'),
      first.rate == null
        ? first.ok + ' / ' + first.total
        : percent(first.rate) + ' · ' + first.ok + ' / ' + first.total,
    ])
  const cost = acceptedTokens(data)
  if (cost)
    out.push([
      tx('Kabul edilen iş başına token'),
      cost.tokens == null ? tx('Ölçüm yok') : (cost.atLeast ? tx('en az') + ' ' : '') + fmt(cost.tokens),
    ])
  return out
}
function Scoreboard({ a, data }) {
  const { p } = useOffice()
  const items = [
    [tx('Çağrı'), fmt(data?.calls || 0)],
    [tx('Yanıt alınan'), fmt(data?.ok || 0)],
    [tx('Bildirilen token'), fmt(data?.tokens)],
    [tx('Ölçümsüz çağrı'), fmt(data?.unmetered)],
    [tx('Onaylı teslim'), fmt(data?.accepted)],
    [tx('Uygulanan / önerilen'), data ? data.applied + ' / ' + data.proposed : '—'],
    [tx('Elle düzenlenen'), fmt(data?.edits)],
    [tx('Başka model devraldı'), fmt(data?.replaced)],
    [tx('Olumlu / olumsuz oy'), data ? data.approved + ' / ' + data.declined : '—'],
    [tx('Uygun / düzeltme'), data ? data.passes + ' / ' + data.fixes : '—'],
    [tx('Test geçti / kaldı'), data ? data.testsOk + ' / ' + data.testsBad : '—'],
    [tx('Medyan süre'), data?.medianMs ? duration(data.medianMs) : '—'],
    ...performanceRows(data),
  ]
  return (
    <section className="scoreboard">
      <div className="row">
        <Avatar a={a} size={48} />
        <div className="expand">
          <strong>{displayModel(a)}</strong>
          <small>
            {providers[a.pool]?.name} · {tx('Son 30 gün')}
          </small>
        </div>
        <span className="chip">{p.rules.learning !== false ? tx('Öğrenme açık') : tx('Öğrenme kapalı')}</span>
      </div>
      {!data ? (
        <div className="memory-empty">
          <Activity size={25} />
          <b>{tx('Bu model ve düşünme düzeyi için kayıt yok.')}</b>
          <p>{tx('Bu projedeki canlı çağrılar burada görünecek.')}</p>
        </div>
      ) : (
        <>
          <dl>
            {items.map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <div className="stage-scores">
            <div>
              <small>{tx('Görev ve rol')}</small>
              <small>{tx('Örnek')}</small>
              <small>{tx('Medyan token')}</small>
              <small>{tx('Medyan süre')}</small>
              <small>{tx('Etki')}</small>
            </div>
            {Object.values(data.categories).map((g) => (
              <div key={g.domain + g.stage}>
                <div>
                  <strong>{titles[g.stage] || g.stage}</strong>
                  <small>{g.domain === 'code' ? tx('Kod') : tx('Genel')}</small>
                </div>
                <span>{g.eligible}</span>
                <span>{fmt(g.medianTokens)}</span>
                <span>{g.medianMs ? duration(g.medianMs) : '—'}</span>
                <b
                  className={
                    !p.rules.learning || g.eligible < 3 ? 'muted' : g.points < 0 ? 'warn' : 'benefit'
                  }
                  title={tx('Güven') + ' · ' + percent(100 * g.confidence)}
                >
                  {!p.rules.learning ? '—' : g.eligible < 3 ? g.eligible + ' / 3' : signed(g.points)}
                </b>
              </div>
            ))}
          </div>
          <p>
            {tx(
              'Etki aynı görev türü ve rolde üç geçerli çağrıdan sonra devreye girer. En çok ±8 puan. Süre ve token medyanları yanıt alınan çağrılara aittir.',
            )}
          </p>
          <p>
            {tx(
              'Yanıt almak kalite garantisi vermez. Oylar senin değerlendirmen. Uygun ve düzeltme sayıları bağımsız kontrollerden gelir. Testler yalnızca tek yazara bağlanabiliyorsa sayılır.',
            )}
          </p>
          <p>
            {tx(
              'İlk seferde kabul: test düzeltmesi, yeniden çalışma ve "Düzeltme gerekiyor" kararı olmadan onaylanan teslimler. Üçten az teslimde oran yerine sayılar gösterilir. Kabul başına token yalnız bildirilen tokenları kullanır; ölçümsüz çağrı varsa "en az" yazılır. Bu sayılar model seçimini etkilemez.',
            )}
          </p>
        </>
      )}
    </section>
  )
}

function PaceTable() {
  const { p, s, open, now } = useOffice()
  const seen = new Set()
  const rows = []
  for (const a of s.roster) {
    if (!a.enabled || !p.members.includes(a.id)) continue
    const q = s.limits[a.id]
    for (const w of q?.windows || []) {
      if (!['week', 'month', 'h5'].includes(w.period) || ['local', 'ledger'].includes(w.source)) continue
      const k = [a.pool, w.period, w.scope].join('/')
      if (seen.has(k)) continue
      seen.add(k)
      const usable = w.fresh && Number.isFinite(w.projected)
      const pace = p.rules.pacing ? planPace([w], now) : null
      rows.push({ k, pool: a.pool, w, usable, pace })
    }
  }
  rows.sort((a, b) => a.pool.localeCompare(b.pool) || (a.w.reset || Infinity) - (b.w.reset || Infinity))
  return (
    <div className="paceview">
      <div className="decision">
        <div className="row split">
          <b>
            <CalendarRange size={15} />
            {tx('Yenileme takvimi')}
          </b>
          <span>
            {tx('Mola sınırı')} · {percent(REST_BELOW)}
          </span>
        </div>
        <p>
          {p.rules.pacing
            ? tx(
                'Günlük pay, son %5 ayrıldıktan sonra yenilemeye kalan sürede kullanılabilecek ortalama yüzde puandır. Bir günden az kaldığında kullanılabilir payın tamamı gösterilir.',
              )
            : tx('Yenilemeye göre model seçimi kapalı.')}
        </p>
        <small>
          {tx(
            'Beş saatlik sınıra yaklaşmak yenileme avantajını kaldırır. Aynı aboneliğin örtüşen kotaları toplanmaz.',
          )}
        </small>
      </div>
      {!rows.length && <div className="memory-empty">{tx('Henüz sağlayıcı ölçümü yok.')}</div>}
      {rows.map(({ k, pool, w, usable, pace }) => (
        <button key={k} className="pace-row" onClick={() => open('limits', { pool })}>
          <div>
            <b>{providers[pool]?.name}</b>
            <small>
              {periods[w.period]} · {w.scope === 'all' ? tx('Tümü') : w.scope}
            </small>
          </div>
          <div>
            <span>
              {usable ? percent(w.projected, 1) : '—'} ·{' '}
              {usable ? tx('Planlanan kullanım') : tx('Güncel değil')}
            </span>
            <Progress
              pct={usable ? w.projected : 0}
              base={100 - REST_BELOW}
              color={w.projected > 100 - REST_BELOW ? 'var(--warning)' : 'var(--mint)'}
            />
          </div>
          <div>
            <b>{!usable || !pace?.period ? '—' : fmt(pace.daily, 2)}</b>
            <small>{tx('Puan / gün')}</small>
          </div>
          <div>
            <span>{dateTime(w.reset)}</span>
            <small>{tx('Yenileme')}</small>
          </div>
          <ChevronRight size={14} />
        </button>
      ))}
      <h3>{tx('Model seçimindeki net etki')}</h3>
      <div className="pace-badges">
        {s.roster
          .filter((a) => a.enabled && p.members.includes(a.id) && s.limits[a.id]?.pace)
          .map((a) => {
            const q = s.limits[a.id]
            return (
              <button key={a.id} onClick={() => open('person', { id: a.id })}>
                <Avatar a={a} size={23} />
                {displayModel(a, { compact: true })}
                <b className={q.ready && q.pace.points > 0 ? 'benefit' : ''}>
                  {q.ready ? signed(q.pace.points) : tx('Kapalı')}
                </b>
              </button>
            )
          })}
      </div>
      <p>
        {tx(
          'Etki yalnızca uygun adaylar arasında geçerlidir. Eksik yenileme tarihinden günlük pay türetilmez.',
        )}
      </p>
    </div>
  )
}
export function Performance({ id, close, section = 'results' }) {
  const { p, s, open } = useOffice()
  const [view, change] = useState(section)
  const agents = s.roster.filter((a) => p.members.includes(a.id) || a.id === id || s.profiles?.[a.id])
  const [chosen, pick] = useState(id || agents.find((a) => s.profiles?.[a.id])?.id || p.boss)
  const selected = agents.find((a) => a.id === chosen) || agents[0]
  return (
    <Modal
      title={tx('Ekip performansı')}
      icon={<Activity size={18} />}
      sub={p.name + ' · ' + tx('Canlı')}
      width={845}
      close={close}
      foot={
        <>
          <button className="btn" onClick={() => open('rules')}>
            {tx('İş akışı')}
          </button>
          <div className="expand" />
          <button className="btn primary" onClick={close}>
            {tx('Kapat')}
          </button>
        </>
      }
    >
      <Tabs
        value={view}
        onChange={change}
        tabs={[
          ['results', tx('Sonuçlar'), Activity],
          ['pace', tx('Kota planı'), CalendarRange],
        ]}
      />
      {view === 'results' ? (
        <div className="performance-layout">
          <nav aria-label={tx('Ekip')}>
            {agents.map((a) => (
              <button key={a.id} aria-pressed={a.id === selected?.id} onClick={() => pick(a.id)}>
                <Avatar a={a} size={29} />
                <div>
                  <b>{displayModel(a, { compact: true })}</b>
                  <small>
                    {providers[a.pool]?.name} · {countLabel(s.profiles?.[a.id]?.calls || 0, 'çağrı', 'call')}
                  </small>
                </div>
              </button>
            ))}
          </nav>
          {selected && <Scoreboard a={selected} data={s.profiles?.[selected.id]} />}
        </div>
      ) : (
        <PaceTable />
      )}
    </Modal>
  )
}
