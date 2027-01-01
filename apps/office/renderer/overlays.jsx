import { tx, say, percent, countLabel } from '../lib/i18n.mjs'
import { displayModel } from '../lib/model-labels.mjs'
import {
  auditFiles,
  independentOfFinal,
  qualityLabel,
  qualityVerdict,
  revisionText,
} from '../lib/quality.mjs'
import { selectedNotes } from '../lib/memory.mjs'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import {
  ChartColumnIncreasing,
  MessageSquareReply,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileCheck,
  FileText,
  GitBranch,
  History,
  ListChecks,
  Minus,
  Moon,
  Paperclip,
  Play,
  Plus,
  Trash2,
  Undo2,
  Vote,
} from 'lucide-react'
import { titles, providers, periods } from '../lib/catalog.mjs'
import {
  useOffice,
  Avatar,
  activity,
  rehearsing,
  left,
  Icon,
  Tabs,
  Header,
  Empty,
  Status,
  Spinner,
  dateTime,
  shortTime,
  size,
  PreviewButton,
  Modal,
  Toggle,
  Field,
  Confirm,
  ProofRows,
} from './common.jsx'
import { Add, Team, Rules, Person, Limits, SettingsView } from './team.jsx'
import { FileShelf } from './floor.jsx'
import { RunUsage } from './analytics.jsx'
import { Forecast } from './forecast.jsx'
import { Answer } from './answer.jsx'
import { Standing, VoteBoard, discussionProgress } from './discussion.jsx'
import { AuditEvidence, JumpBar } from './evidence.jsx'
import { testHeld, testWarning } from '../lib/decide.mjs'
import { missed } from '../lib/steer.mjs'
const testLabel = (kind) =>
  kind === 'failed' ? tx('Yerel test geçmedi.') : tx('Yerel test sonuç vermedi. Teslim test edilmemiş sayılır.')
const nameOf = (j, id, row) =>
  id === 'owner'
    ? tx('Yerel düzeltme')
    : displayModel(row?.route || j.team.find((a) => a.id === id), { compact: true }) || tx('Ofis')
// The failed run in the owner's own draft: visible and editable before it is sent.
const failedTestText = (j) =>
  testHeld(j) && testWarning(j) === 'failed'
    ? tx('Yerel test geçmedi. Nedenini bul ve kodu düzelt; testi zayıflatma.') +
      (j.test?.output ? '\n\n' + (j.test.command || '') + '\n' + j.test.output.trim().slice(-1500) : '')
    : ''
// Instructions the job ended without, and one still being typed when it ended.
const lateText = (j, drafts) => {
  const typed = drafts?.get('steer|' + j.id)?.text?.trim()
  const rows = [...missed(j).map((s) => s.text), ...(typed ? [typed] : [])]
  return rows.length ? tx('Bu işe yetişmeyen talimatlar:') + '\n' + rows.join('\n') : ''
}
// An instruction that came during the audit makes it stale, but its findings still
// describe this delivery while no fix has answered them.
const openFindings = (j) =>
  qualityVerdict(j) === 'revise' ||
  (missed(j).length > 0 &&
    j.fix?.status !== 'done' &&
    !j.fix?.wrote &&
    !!j.quality &&
    qualityVerdict({ ...j, quality: { ...j.quality, superseded: false } }) === 'revise')
function Resume({ close }) {
  const { j, api, safe } = useOffice()
  const [team, set] = useState(j.status === 'blocked'),
    [count, extra] = useState(j.smart ? Math.max(1, j.extraNeeded || 1) : Math.min(8, 96 - j.rules.maxCalls))
  // PAO-69A rule 3: the owner already agreed to the whole discussion, nothing to ask here.
  const limit = !j.discuss && (j.extraNeeded > 0 || (j.used >= j.rules.maxCalls && !j.final))
  return (
    <Modal
      title={tx('Görevi sürdür')}
      width={475}
      icon={<Play size={18} />}
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            {tx('Vazgeç')}
          </button>
          <button
            className="btn primary"
            disabled={
              limit &&
              (!(count >= (j.extraNeeded || 1)) || Number(count) > Math.min(24, 96 - j.rules.maxCalls))
            }
            onClick={() =>
              safe(async () => {
                await api('control', { op: 'resume', id: j.id, updateTeam: team, extra: limit ? count : 0 })
                close()
              })
            }
          >
            {tx('Devam et')}
          </button>
        </>
      }
    >
      <h3>{j.title}</h3>
      <p>
        {j.mode === 'demo' ? tx('Prova') : tx('Canlı')} · {j.used} /{' '}
        {countLabel(j.rules.maxCalls, 'çağrı', 'call')}
        {j.discuss && ' · ' + discussionProgress(j)}
        {!j.direct && !j.rules.pair && !j.discuss && (
          <>
            {' '}
            ·{' '}
            {countLabel(
              j.parts.filter((x) => x.output).length,
              'iş kolu tamamlandı.',
              'branch completed.',
              'branches completed.',
            )}
          </>
        )}
      </p>
      {j.problem && <div className="warningbox">{j.problem}</div>}
      {limit && (
        <Field
          type="number"
          label={tx('Ek çağrı hakkı')}
          value={count}
          min={j.extraNeeded || 1}
          max={Math.min(24, 96 - j.rules.maxCalls)}
          onChange={extra}
        />
      )}
      {!j.revisionPair && !j.consoleSeat && !j.qualityPending && (
        <Toggle
          label={tx('Güncel ekip ve yöneticiyle sürdür')}
          on={team}
          onChange={set}
          description={tx(
            'Kalan işler için güncel ekip ve API bütçe kuralları kullanılır. Önceki sonuçlar korunur.',
          )}
        />
      )}
      <p>
        {tx(
          'Kesinti sırasında yanıtı gelmeyen model çağrıları yeniden yapılabilir. Kullanım, sağlayıcının ölçümüne yansımış olabilir.',
        )}
      </p>
    </Modal>
  )
}
function Methods({ j }) {
  if (!j.plan?.approaches?.length) return null
  return (
    <section className="methods">
      <Header>{tx('Önerilen yöntemler')}</Header>
      {j.plan.approaches.map((m, i) => {
        const votes = j.tally?.rows.find((x) => x.id === m.id)?.count
        return (
          <div key={m.id} className={j.tally?.decision === m.id ? 'winner' : ''}>
            <span>{i + 1}</span>
            <div className="expand">
              <b>{m.label}</b>
              <p>{m.approach}</p>
            </div>
            {votes != null && <small>{countLabel(votes, 'oy', 'vote')}</small>}
          </div>
        )
      })}
    </section>
  )
}
function Plan({ close }) {
  const { j, api, safe } = useOffice()
  const [parts, set] = useState(j.parts)
  const patch = (i, k, v) => set((prev) => prev.map((x, n) => (n === i ? { ...x, [k]: v } : x)))
  return (
    <Modal
      title={tx('İş bölümünü onayla')}
      sub={j.title}
      icon={<GitBranch size={19} />}
      close={close}
      width={680}
      foot={
        <>
          <button className="btn" onClick={close}>
            {tx('Sonra')}
          </button>
          <button
            className="btn primary"
            onClick={() =>
              safe(async () => {
                await api('control', { id: j.id, op: 'resume', parts })
                close()
              })
            }
          >
            {tx('Onayla ve dağıt')}
          </button>
        </>
      }
    >
      <p>{tx('Öncelikli çalışanı değiştirebilirsin. Ofis, uygunluk ve kalan kapasiteyi de hesaba katar.')}</p>
      {parts.map((p, i) => (
        <div className="partedit" key={i}>
          <div className="row">
            <b>{i + 1}</b>
            <input className="expand" value={p.title} onChange={(e) => patch(i, 'title', e.target.value)} />
            <select value={p.prefer} onChange={(e) => patch(i, 'prefer', e.target.value)}>
              <option value="">{tx('Otomatik')}</option>
              {j.team
                .filter((a) => a.enabled)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {displayModel(a, { compact: true })}
                  </option>
                ))}
            </select>
          </div>
          <textarea rows={3} value={p.brief} onChange={(e) => patch(i, 'brief', e.target.value)} />
        </div>
      ))}
      <Methods j={j} />
    </Modal>
  )
}
function Feedback({ job, index }) {
  const rows = job.exchange
    .filter((x) => x.branch === index)
    .sort(
      (a, b) => a.round - b.round || Number(a.stage === 'reply') - Number(b.stage === 'reply') || a.at - b.at,
    )
  if (!rows.length) return null
  const count = rows.filter((x) => x.stage === 'review').length
  return (
    <details className="feedback">
      <summary>
        {countLabel(count, 'eleştiri', 'critique')} ·{' '}
        {countLabel(rows.length - count, 'yanıt', 'reply', 'replies')}
      </summary>
      {rows.map((x) => (
        <section key={x.stage + '-' + x.round + '-' + x.index}>
          <small>
            {say('{n}. tur', { n: x.round })} · {nameOf(job, x.agent)} →{' '}
            {nameOf(job, x.to)}
          </small>
          <Answer text={x.answer} />
          {x.suggestion && (
            <p>
              {tx('Öneri')} · {x.suggestion}
            </p>
          )}
        </section>
      ))}
    </details>
  )
}
// These ways of working have no branches and no ballots.
const noParts = (j) => j.direct || j.rules.pair || !!j.discuss || j.smart?.kind === 'solo'
function Details({ close }) {
  const { j, open, api } = useOffice(),
    [tab, go] = useState(noParts(j) ? 'usage' : 'parts')
  const rows = j.events
    .filter((e) => e.type !== 'user')
    .slice()
    .reverse()
  return (
    <Modal
      title={tx('Görev ayrıntıları')}
      sub={j.title}
      icon={<ListChecks size={20} />}
      close={close}
      width={700}
      foot={
        <>
          {['done', 'cancelled', 'review'].includes(j.status) && (
            <Icon
              title={tx('Bu görevin yerel kaydını sil')}
              onClick={() =>
                open('confirm', {
                  title: tx('Görev kaydı silinsin mi?'),
                  body: tx(
                    'Sohbet, ekli görseller ve geri alma kopyaları kaldırılır. Uygulanan proje dosyaları ve kota sayacı yerinde kalır.',
                  ),
                  confirm: tx('Kalıcı olarak sil'),
                  warning: true,
                  action: async () => {
                    await api('forget', { id: j.id })
                    close()
                  },
                })
              }
            >
              <Trash2 size={16} />
            </Icon>
          )}
          <div className="expand" />
          {j.final && (
            <button className="btn primary" onClick={() => open('delivery')}>
              <FileCheck size={16} />
              {j.final.vote ? tx('Oylama sonucunu aç') : j.discuss ? tx('Ortak planı aç') : tx('Teslimi aç')}
            </button>
          )}
          {j.status === 'planReview' && (
            <button className="btn primary" onClick={() => open('plan')}>
              {tx('Planı incele')}
            </button>
          )}
          <button className="btn" onClick={close}>
            {tx('Kapat')}
          </button>
        </>
      }
    >
      <div className="row split">
        <Status j={j} />
        <small>
          {dateTime(j.created)} · {j.mode === 'demo' ? tx('Prova') : tx('Canlı')} ·{say('{used} / {max} çağrı', { used: j.used, max: j.rules.maxCalls })}
        </small>
      </div>
      <div className="row split sectiongap">
        <h3>
          {say('{name} yönetiyor', { name: nameOf(j, j.manager || j.boss) })}
        </h3>
        {j.smart ? (
          <span>{kindName(j.smart.kind)}</span>
        ) : j.direct ? (
          <span>{tx('Doğrudan sohbet')}</span>
        ) : j.rules.pair ? (
          <span>{tx('Üret + denetle')}</span>
        ) : j.discuss ? (
          <span>
            {tx('Tartışma')} · {discussionProgress(j)}
          </span>
        ) : (
          <span>
            {countLabel(j.rules.parts, 'kol', 'branch', 'branches')} ·{' '}
            {countLabel(j.rules.rounds, 'tur', 'round')}
          </span>
        )}
      </div>
      <DecisionSummary choice={j.smart} />
      {j.lead?.status === 'done' && (
        <p>
          {tx('Lider kararı')} · {reasonName('leader_' + j.lead.load)}
          {j.lead.author ? ' · ' + tx('yazar') + ' ' + nameOf(j, j.lead.author) : ''}
          {j.lead.why ? ' · ' + j.lead.why : ''}
        </p>
      )}
      {!!j.memoryStats?.chosen && (
        <p>
          {tx('Seçilen not')} · {j.memoryStats.chosen} &nbsp; {tx('Not içeren çağrı')} ·{' '}
          {j.memoryStats.calls ?? '—'}
        </p>
      )}
      <p className="wrap">{j.request}</p>
      {!!j.context.length && (
        <div className="calc">
          {tx('Kaynaklar · ')}
          {j.context.map((x) => x.name + (x.masked ? tx(' (maskeli)') : '')).join(', ')}
        </div>
      )}
      <Tabs
        value={tab}
        onChange={go}
        tabs={[
          ...(noParts(j)
            ? []
            : [
                ['parts', tx('İş dağılımı'), GitBranch],
                ...(j.rules.rounds ? [['votes', tx('Oylama'), Vote]] : []),
              ]),
          ['events', tx('Olaylar'), History],
          ['usage', tx('Kullanım'), ChartColumnIncreasing],
        ]}
      />
      {tab === 'usage' && (j.used ? <RunUsage /> : <Empty>{tx('Henüz çağrı yok')}</Empty>)}
      {tab === 'parts' &&
        (j.parts.length ? (
          j.parts.map((a, i) => (
            <article className="package" key={i}>
              <div className="row split">
                <b>
                  {i + 1}. {a.title}
                </b>
                <span>
                  {a.agent ? nameOf(j, a.agent) : a.prefer ? nameOf(j, a.prefer) : tx('Sırada')} ·{' '}
                  {a.output ? tx('Bitti') : a.status === 'running' ? tx('Çalışıyor') : tx('Bekliyor')}
                </span>
              </div>
              <p>{a.brief}</p>
              {a.output && <Answer text={a.output.answer} />}
              <Feedback job={j} index={i} />
              {a.revised && <div className="revision">{a.revised.answer}</div>}
            </article>
          ))
        ) : (
          <Empty icon={<GitBranch size={23} />}>{tx('İş bölümü bekleniyor')}</Empty>
        ))}
      {tab === 'votes' && <Methods j={j} />}
      {tab === 'votes' &&
        (j.ballots.length ? (
          <>
            <h3 className="sectiongap">{j.tally?.description || tx('Oylama sürüyor')}</h3>
            {j.ballots.map((v, i) => (
              <article key={i} className="package">
                <b>
                  {nameOf(j, v.agent)} · {j.tally?.rows.find((x) => x.id === v.choice)?.label || v.choice}
                </b>
                <p>{v.answer}</p>
              </article>
            ))}
          </>
        ) : (
          <Empty icon={<Vote size={22} />}>{tx('Henüz oy verilmedi')}</Empty>
        ))}
      {tab === 'events' &&
        rows.map((e) => (
          <article className="eventline" key={e.id}>
            <small>{shortTime(e.at)}</small>
            <div className="expand">
              <b>
                {e.type === 'steer' ? tx('Sen') : nameOf(j, e.actor, e)}
                {e.to ? ' → ' + nameOf(j, e.to) : ''} ·{' '}
                {e.type === 'route'
                  ? tx('Atama')
                  : e.type === 'handoff'
                    ? tx('Devir')
                    : e.type === 'steer'
                      ? tx('Çalışırken eklenen talimat')
                      : titles[e.stage] || tx('Kayıt')}
              </b>
              <p>{e.text}</p>
              {e.why && <small>{e.why}</small>}
              {e.until && <small>{dateTime(e.until)}</small>}
              {e.alternatives?.length > 0 && (
                <details>
                  <summary>{tx('Uygun olmayanlar')}</summary>
                  <p>{e.alternatives.join('\n')}</p>
                </details>
              )}
            </div>
          </article>
        ))}
    </Modal>
  )
}
function DocumentPDF({ bytes }) {
  const ref = useRef(null),
    box = useRef(null)
  const [pdf, set] = useState(null),
    [page, go] = useState(1),
    [zoom, scale] = useState(1),
    [error, fail] = useState(''),
    [width, measure] = useState(700)
  useEffect(() => {
    let on = true,
      task
    const resize = new ResizeObserver(([entry]) => measure(Math.round(entry.contentRect.width)))
    resize.observe(box.current)
    ;(async () => {
      const lib = await import('./pdf.min.mjs')
      if (!on) return
      lib.GlobalWorkerOptions.workerSrc = new URL('./pdf.worker.min.mjs', location.href).href
      task = lib.getDocument({
        data: new Uint8Array(bytes),
        isEvalSupported: false,
        useWasm: false,
        useSystemFonts: true,
        disableFontFace: false,
        disableAutoFetch: true,
        disableStream: true,
        disableRange: true,
      })
      const doc = await task.promise
      if (on) set(doc)
    })().catch(() => {
      if (on) fail(tx('PDF açılamadı. Dosya şifreli veya bozuk olabilir.'))
    })
    return () => {
      on = false
      resize.disconnect()
      task?.destroy()
    }
  }, [bytes])
  useEffect(() => {
    if (!pdf || !width) return
    let run,
      on = true
    ;(async () => {
      const p = await pdf.getPage(page)
      if (!on) return
      const unit = p.getViewport({ scale: 1 }),
        dpr = Math.min(devicePixelRatio || 1, 2)
      const factor = Math.min(
        ((width - 48) / unit.width) * zoom * dpr,
        Math.sqrt(15000000 / (unit.width * unit.height)),
      )
      const viewport = p.getViewport({ scale: Math.max(0.05, factor) })
      const c = ref.current
      c.width = Math.round(viewport.width)
      c.height = Math.round(viewport.height)
      c.style.width = c.width / dpr + 'px'
      const context = c.getContext('2d', { alpha: false })
      run = p.render({ canvasContext: context, viewport })
      await run.promise
      if (on) box.current.scrollTop = 0
    })().catch((e) => {
      if (on && e.name !== 'RenderingCancelledException') fail(tx('Bu PDF sayfası çizilemedi.'))
    })
    return () => {
      on = false
      run?.cancel()
    }
  }, [pdf, page, zoom, width])
  return (
    <div className="pdf">
      <div className="row pdftools">
        <Icon title={tx('Önceki sayfa')} disabled={page <= 1} onClick={() => go(page - 1)}>
          <ChevronLeft size={16} />
        </Icon>
        {page} / {pdf?.numPages || '…'}
        <Icon
          title={tx('Sonraki sayfa')}
          disabled={!pdf || page >= pdf.numPages}
          onClick={() => go(page + 1)}
        >
          <ChevronRight size={16} />
        </Icon>
        <div className="divider" />
        <Icon title={tx('Küçült')} onClick={() => scale(Math.max(0.5, zoom - 0.2))}>
          <Minus size={16} />
        </Icon>
        {percent(Math.round(zoom * 100))}
        <Icon title={tx('Büyüt')} onClick={() => scale(Math.min(2.5, zoom + 0.2))}>
          <Plus size={16} />
        </Icon>
      </div>
      <div className="pdfcanvas scroll" ref={box}>
        {error ? <p>{error}</p> : <canvas ref={ref} />}
      </div>
    </div>
  )
}
function Preview({ args, close }) {
  const { j, p, api, safe, open, toast, drafts } = useOffice(),
    [file, set] = useState(null),
    [tab, go] = useState('show')
  const [loading, wait] = useState(true),
    [saving, busy] = useState(false),
    [reload, retry] = useState(0)
  const usage = args.kind === 'usage' || args.kind === 'usagePdf'
  const draftKey = 'proposal/' + args.id + '/' + args.file
  const [edited, edit] = useState(() => drafts?.get(draftKey) ?? null)
  const [find, search] = useState(''),
    [replacement, replace] = useState(''),
    [issue, showIssue] = useState('')
  const update = (value) => {
    edit(value)
    if (value === null || value === file.text) drafts.delete(draftKey)
    else drafts.set(draftKey, value)
    showIssue('')
  }
  const proposal = args.kind === 'proposal',
    paper = args.kind === 'proposalPdf' || args.kind === 'usagePdf'
  const loadPreview = useEffectEvent(() =>
    safe(() =>
      api(
        usage
          ? paper
            ? 'usagePdf'
            : 'usagePreview'
          : args.kind === 'pdf'
            ? 'reportPdf'
            : paper
              ? 'proposalPdf'
              : 'preview',
        args,
      ),
    ),
  )
  useEffect(() => {
    let on = true
    wait(true)
    loadPreview()
      .then((r) => {
        if (on && r) {
          set(r)
          if (r.diff && r.type !== 'html') go('diff')
        }
      })
      .finally(() => {
        if (on) wait(false)
      })
    return () => {
      on = false
    }
  }, [reload])
  const format = paper ? 'pdf' : file?.type === 'html' ? 'html' : 'txt'
  const save = () => {
    if (saving) return
    busy(true)
    safe(async () => {
      if (
        await api(usage ? 'saveUsage' : 'saveProposal', usage ? { id: file.id, format } : { ...args, format })
      )
        toast(tx('Kopya kaydedildi.'))
    }).finally(() => busy(false))
  }
  const options = [['show', file?.type === 'text' ? tx('Metin') : tx('Önizleme')]]
  if (file?.diff) options.push(['diff', tx('Değişiklikler')])
  if (file?.type === 'html') options.push(['text', tx('HTML kaynağı')])
  const apply =
    proposal &&
    file?.id &&
    args.id === j?.id &&
    j?.mode === 'live' &&
    j?.status === 'review' &&
    p.dir &&
    !file.restricted &&
    !file.applied
  const editing = tab === 'edit'
  const text = edited ?? file?.text ?? ''
  const changed = edited != null && edited !== file?.text
  const matches = find ? text.split(find).length - 1 : 0
  const submitEdit = async () => {
    if (!changed || saving) return
    busy(true)
    try {
      await api('editProposal', { id: j.id, file: file.id, text })
      drafts.delete(draftKey)
      close()
      toast(tx('Yeni öneri kaydedildi. Proje dosyası değişmedi.'))
    } catch (e) {
      showIssue(e?.message || tx('İşlem tamamlanamadı.'))
    } finally {
      busy(false)
    }
  }
  if (apply) options.push(['edit', changed ? tx('Düzenle') + ' *' : tx('Düzenle')])
  return (
    <Modal
      title={file?.name || tx('Önizleme')}
      sub={
        file?.notice ||
        (file?.type === 'html'
          ? tx('Çevrimdışı önizleme · Betikler ve dış kaynaklar kapalı')
          : file?.restricted
            ? tx('Önce kaynak dosyayı bağlama eklemelisin.')
            : undefined)
      }
      icon={<FileText size={19} />}
      close={close}
      width={1040}
      flat
      foot={
        <>
          <div className="expand">
            {options.length > 1 && <Tabs value={tab} onChange={go} tabs={options} />}
          </div>
          {editing && (
            <button
              className="btn primary"
              disabled={!changed || !text.trim() || saving}
              onClick={submitEdit}
            >
              {tx('Yeni öneri kaydet')}
            </button>
          )}
          {!editing && (proposal || usage) && file?.type === 'html' && (
            <button
              className="btn"
              onClick={() =>
                open('preview', {
                  args: usage ? { id: file.id, kind: 'usagePdf' } : { ...args, kind: 'proposalPdf' },
                })
              }
            >
              <FileText size={15} />
              {tx('PDF önizle')}
            </button>
          )}
          {!editing && file && (proposal || paper || usage) && (
            <button
              className="btn"
              disabled={saving}
              onClick={save}
              title={format === 'html' ? tx('Betiksiz HTML kopyası kaydet') : tx('Kopya kaydet')}
            >
              {saving ? <Spinner /> : <Download size={15} />}
              {say('{format} kaydet', { format: format.toUpperCase() })}
            </button>
          )}
          {apply && !editing && !changed && (
            <button
              className="btn primary"
              onClick={() =>
                open('confirm', {
                  title: tx('Dosya uygulansın mı?'),
                  body: say('{file} için gösterilen içerik proje klasörüne yazılacak.', { file: file.name }),
                  confirm: tx('Uygula'),
                  action: async () => {
                    await api('apply', { id: j.id, ids: [file.id] })
                    close()
                  },
                })
              }
            >
              {tx('Uygula')}
            </button>
          )}
          <button className="btn" onClick={close}>
            {tx('Kapat')}
          </button>
        </>
      }
    >
      <div className="preview">
        {loading ? (
          <Spinner />
        ) : !file ? (
          <button className="btn" onClick={() => retry((n) => n + 1)}>
            {tx('Tekrar dene')}
          </button>
        ) : editing ? (
          <div className="proposaledit">
            <div className="row">
              <input
                aria-label={tx('Bul')}
                placeholder={tx('Bul')}
                value={find}
                onChange={(e) => search(e.target.value)}
              />
              <input
                aria-label={tx('Yeni metin')}
                placeholder={tx('Yeni metin')}
                value={replacement}
                onChange={(e) => replace(e.target.value)}
              />
              <small>{matches}</small>
              <button
                className="btn"
                disabled={saving || matches !== 1 || find === replacement}
                onClick={() => update(text.replace(find, () => replacement))}
              >
                {tx('Değiştir')}
              </button>
            </div>
            <textarea
              spellCheck={false}
              aria-label={tx('Öneri metni')}
              value={text}
              readOnly={saving}
              onChange={(e) => update(e.target.value)}
            />
            <div className="row">
              <small className={issue ? 'warn' : 'expand'}>
                {issue ||
                  tx('Yerel düzenleme yeni bir öneri oluşturur. Taslak pencere kapanana kadar saklanır.')}
              </small>
              <button className="btn" disabled={saving || !changed} onClick={() => update(null)}>
                {tx('Özgün metne dön')}
              </button>
            </div>
          </div>
        ) : tab === 'diff' ? (
          <pre className="diff">
            {file.diff.split('\n').map((line, i) => (
              <div
                key={i}
                className={
                  line.startsWith('+')
                    ? 'add'
                    : line.startsWith('-')
                      ? 'del'
                      : line.startsWith('@@')
                        ? 'range'
                        : ''
                }
              >
                {line || ' '}
              </div>
            ))}
          </pre>
        ) : tab === 'text' || file.type === 'text' ? (
          <pre className="plaintext">{file.text}</pre>
        ) : file.type === 'image' ? (
          <img className="imageview" src={file.src} alt={file.name} />
        ) : file.type === 'pdf' ? (
          <DocumentPDF bytes={file.bytes} />
        ) : (
          <iframe referrerPolicy="no-referrer" sandbox="" title={file.name} srcDoc={file.staticHtml} />
        )}
      </div>
    </Modal>
  )
}

function Revision({ close }) {
  const { s, p, j, api, safe, dismiss, go, setChat, drafts } = useOffice()
  const [request, type] = useState(() => {
      const tail = [lateText(j, drafts), failedTestText(j)].filter(Boolean).join('\n\n')
      return openFindings(j) ? revisionText(j.quality, tail) : tail
    }),
    [selected, set] = useState([]),
    [names, include] = useState([]),
    [skipNotes, skip] = useState(true),
    [pair, setPair] = useState(
      !!p.rules.pair || !!p.direct || (!!p.smart && openFindings(j) && !p.rules.reviewPlan),
    ),
    [writer, setWriter] = useState(''),
    [reviewer, setReviewer] = useState(''),
    [sending, wait] = useState(false)
  const quotas = j.mode === 'live' ? s.limits : s.simulated
  const people = s.roster.filter((a) => a.enabled && providers[a.pool]?.cli)
  const ready = (a) => !!a && !!quotas[a.id]?.ready
  const author =
    people.find((a) => a.id === writer) ||
    people.find((a) => a.id === j.final.agent && ready(a)) ||
    people.find(ready) ||
    people[0]
  const reviewers = people.filter((a) =>
    independentOfFinal({ team: people, final: { agent: author?.id } }, a),
  )
  const checker =
    reviewers.find((a) => a.id === reviewer) ||
    reviewers.find((a) => a.id === j.quality?.agent && ready(a)) ||
    reviewers.find(ready) ||
    reviewers[0]
  const options = (list) =>
    list.map((a) => (
      <option key={a.id} value={a.id} disabled={!ready(a)}>
        {displayModel(a)} · {providers[a.pool].name}
        {!ready(a) ? ' · ' + (quotas[a.id]?.reason || tx('Kullanılamıyor')) : ''}
      </option>
    ))
  const applied = [...new Set(j.files.filter((f) => f.applied).map((f) => f.name))]
  const disk = [...new Set([...applied, ...j.context.map((f) => f.name)])]
  const chooseDisk = (paths) => {
    const shared = new Set(paths.map((n) => n.toLowerCase()))
    set((prev) => prev.filter((id) => !shared.has(j.files.find((f) => f.id === id)?.name.toLowerCase())))
    include(paths)
  }
  const total = j.files.reduce((n, f) => n + (selected.includes(f.id) ? f.size : 0), 0)
  const matches =
    j.mode === 'live' && p.mode === j.mode && request.trim()
      ? selectedNotes(s.memory, p.id, request, [
          ...names,
          ...j.files.filter((f) => selected.includes(f.id)).map((f) => f.name),
        ])
      : []
  const bytes = new TextEncoder()
  const tooLong = bytes.encode(request).length > 10000 || bytes.encode(JSON.stringify(request)).length > 18000
  const change = (file, on) => {
    if (on) include((prev) => prev.filter((n) => n.toLowerCase() !== file.name.toLowerCase()))
    const match = j.files.filter((f) => f.name.toLowerCase() === file.name.toLowerCase()).map((f) => f.id)
    set((list) =>
      on ? [...list.filter((id) => !match.includes(id)), file.id] : list.filter((id) => id !== file.id),
    )
  }
  const submit = () => {
    if (sending) return
    wait(true)
    safe(async () => {
      await api('revise', {
        id: j.id,
        request,
        ids: selected,
        names,
        useNotes: !skipNotes && !!matches.length,
        memoryVersion: s.memory?.version,
        previewNotes: matches.map((n) => n.id),
        pair: pair ? { author: author.id, checker: checker.id } : undefined,
      })
      drafts.delete('steer|' + j.id)
      dismiss()
      setChat(true)
      go('office')
    }).finally(() => wait(false))
  }
  // PAO-74A: a single-model project corrects a checked message with two models, or not at all.
  const wrong = p.mode !== j.mode || (p.direct && !pair)
  return (
    <Modal
      title={tx('Düzeltme iste')}
      icon={<MessageSquareReply size={19} />}
      sub={j.title}
      width={640}
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            {tx('Vazgeç')}
          </button>
          <button
            className="btn primary"
            disabled={
              !request.trim() ||
              tooLong ||
              sending ||
              wrong ||
              s.testing ||
              selected.length > 8 ||
              total > 24000 ||
              names.length > 12 ||
              (pair && (!ready(author) || !ready(checker)))
            }
            onClick={submit}
          >
            {sending ? (
              <Spinner />
            ) : j.mode === 'demo' ? (
              tx('Düzeltme provası başlat')
            ) : (
              tx('Canlı düzeltmeyi başlat')
            )}
          </button>
        </>
      }
    >
      <p>
        {tx(
          'Önceki görev ve yanıtın özeti ekibe iletilir. İlk teslim korunur. Yalnızca seçtiğin dosyalar paylaşılır.',
        )}
      </p>
      <textarea
        className="feedback"
        autoFocus
        maxLength={10000}
        rows={5}
        value={request}
        onChange={(e) => type(e.target.value)}
        placeholder={tx('Neyi değiştirmelerini ve nasıl doğrulamalarını istediğini yaz…')}
        aria-label={tx('Düzeltme notu')}
      />
      {tooLong && <div className="calc">{tx('Görevi 1 ile 10.000 bayt arasında yaz.')}</div>}
      <NoteHint matches={matches} skipNotes={skipNotes} skip={skip} />
      {wrong && (
        <div className="calc">
          {tx('Düzeltme için teslimle aynı çalışma modunu ve ekip çalışmasını seç.')}
        </div>
      )}
      {p.mode === j.mode && (
        <>
          <Toggle
            label={tx('İki modelle düzelt · 2 çağrı')}
            on={pair}
            onChange={setPair}
            description={
              pair
                ? tx(
                    'Bir model düzeltir, diğeri inceler. API ve otomatik tekrar kapalı. Proje ayarları korunur.',
                  )
                : p.smart
                  ? tx('Akıllı dağılım')
                  : p.rules.pair
                    ? tx('Projenin otomatik üretim ve denetim ayarları kullanılır.')
                    : !p.direct && tx('Projenin ekip ayarları kullanılır.')
            }
          />
          {pair && (
            <div className="revisionpair">
              <label>
                {tx('Düzelten model')}
                <select
                  aria-label={tx('Düzelten model')}
                  value={author?.id || ''}
                  onChange={(e) => {
                    setWriter(e.target.value)
                    setReviewer('')
                  }}
                >
                  {options(people)}
                </select>
              </label>
              <label>
                {tx('Kalite denetçisi')}
                <select
                  aria-label={tx('Kalite denetçisi')}
                  value={checker?.id || ''}
                  onChange={(e) => setReviewer(e.target.value)}
                >
                  {options(reviewers)}
                </select>
              </label>
              {(!ready(author) || !ready(checker)) && (
                <small>{tx('Üretim ve denetim için iki farklı CLI modeli seç.')}</small>
              )}
            </div>
          )}
        </>
      )}
      {!!disk.length && (
        <>
          <Header
            end={
              applied.length > 0 && (
                <button className="btn" onClick={() => chooseDisk(applied)}>
                  {tx('Uygulananları seç')} · {applied.length}
                </button>
              )
            }
          >
            {tx('Diskten yeniden oku')}
          </Header>
          {disk.map((name) => (
            <label key={name} className="filechoice">
              <input
                type="checkbox"
                checked={names.includes(name)}
                onChange={(e) =>
                  chooseDisk(e.target.checked ? [...names, name] : names.filter((n) => n !== name))
                }
              />
              <b>{name}</b>
            </label>
          ))}
          <small>
            {names.length}/12 · {tx('Kaynak ve öneri toplamı en fazla 30 KB olabilir.')}
          </small>
        </>
      )}
      {!!j.files.length && (
        <>
          <Header
            end={
              <small>
                {selected.length}/8 · {size(total)} / 24 KB
              </small>
            }
          >
            {tx('Önceki öneriler')}
          </Header>
          {j.files.map((f) => (
            <label key={f.id} className="filechoice">
              <input
                type="checkbox"
                disabled={f.incomplete}
                checked={selected.includes(f.id)}
                onChange={(e) => change(f, e.target.checked)}
              />
              <b>{f.name}</b>
              <small>
                {nameOf(j, f.from, f)} · {size(f.size)}
              </small>
            </label>
          ))}
        </>
      )}
    </Modal>
  )
}
function QualityPanel() {
  const { j, s, api, safe, dismiss } = useOffice()
  const [chosen, pick] = useState('')
  const [pending, wait] = useState(false)
  const choices = s.roster.filter((a) => a.enabled && providers[a.pool]?.cli && independentOfFinal(j, a))
  const q = j.mode === 'live' ? s.limits : s.simulated
  const target = choices.find((a) => a.id === chosen) || choices.find((a) => q[a.id]?.ready) || choices[0]
  const verdict = qualityVerdict(j)
  const files = auditFiles(j)
  const send = () => {
    if (pending || !target) return
    wait(true)
    safe(async () => {
      await api('control', { id: j.id, op: 'quality', agent: target.id })
      dismiss()
    }).finally(() => wait(false))
  }
  return (
    <section className={'qualitypanel ' + (verdict || 'none')}>
      <div className="row split">
        <strong>
          <ListChecks size={17} /> {tx('Kalite kontrolü')}
        </strong>
        <b>{qualityLabel(verdict)}</b>
      </div>
      <AuditEvidence />
      {j.status === 'review' && j.used < 96 && (
        <>
          <small>
            {tx(
              'Denetçi, görevle birlikte her dosyanın uygulanan sürümünü veya son tam önerisini alır. İşaretli kutular yalnızca yazılacak dosyaları belirler.',
            )}{' '}
            {files.length > 0 && files.map((f) => f.name).join(' · ')}
          </small>
          <div className="row auditselect">
            <select
              aria-label={tx('Kalite denetçisi')}
              value={target?.id || ''}
              onChange={(e) => pick(e.target.value)}
            >
              {choices.map((a) => (
                <option key={a.id} value={a.id} disabled={!q[a.id]?.ready}>
                  {displayModel(a)} · {providers[a.pool].name}
                  {!q[a.id]?.ready ? ' · ' + q[a.id].reason : ''}
                </option>
              ))}
            </select>
            <button
              className="btn"
              disabled={pending || s.testing || !target || !q[target.id]?.ready}
              onClick={send}
            >
              {pending ? <Spinner /> : <ListChecks size={15} />}{' '}
              {j.mode === 'live' ? tx('Canlı denetim · 1 çağrı') : tx('Denetim provası')}
            </button>
          </div>
          {(!target || !q[target.id]?.ready) && <small>{tx('Bağımsız bir CLI modeli hazır değil.')}</small>}
          {j.used >= j.rules.maxCalls && <small>{tx('Bu denetim çağrı sınırını bir artırır.')}</small>}
        </>
      )}
    </section>
  )
}
function Delivery({ close }) {
  const { j, p, s, open, api, safe, toast, dismiss } = useOffice()
  const decision = useDecision()
  const writing = useWriteApprove()
  const anchors = useRef({})
  const mark = (id) => (
    <div
      className="jumpmark"
      tabIndex={-1}
      ref={(el) => {
        anchors.current[id] = el
      }}
    />
  )
  const accept = (write = null) => {
    const verdict = qualityVerdict(j)
    const approve = async (acknowledge) => {
      await api('control', { id: j.id, op: 'accept', acknowledge, ...decision.fields })
      dismiss()
    }
    const tested = testWarning(j)
    const late = missed(j)
    const warned = (verdict && verdict !== 'pass') || tested || late.length > 0
    const heading =
      verdict && verdict !== 'pass'
        ? qualityLabel(verdict)
        : tested
          ? testLabel(tested)
          : tx('Bir talimat bu işe yetişmedi.')
    const reasons = (
      <>
        {tested && <p>{testLabel(tested)}</p>}
        {!!late.length && <p>{tx('Bu işe yetişmeyen talimatlar:')}</p>}
        {late.map((row) => (
          <p key={row.id}>{row.text}</p>
        ))}
        {j.quality?.answer}
        <p>{tx('Bu uyarıyla birlikte teslimi kabul etmek istiyor musun?')}</p>
      </>
    )
    if (write)
      writing.ask(
        write,
        warned ? (
          <>
            {verdict && verdict !== 'pass' && <p>{heading}</p>}
            {reasons}
          </>
        ) : null,
      )
    else if (warned)
      open('confirm', {
        title: heading,
        body: reasons,
        warning: true,
        confirm: tx('Uyarıyı okudum, onayla'),
        action: () => approve(true),
      })
    else safe(() => approve(false))
  }
  // A fresh revision must never inherit an already checked, older proposal.
  const [choice, setChoice] = useState(null)
  const ids = choice && choice.job === j.id && choice.count === j.files.length ? choice.ids : []
  const set = (next) => setChoice({ job: j.id, count: j.files.length, ids: next })
  const editable = j?.mode === 'live' && j?.status === 'review' && !!p.dir
  // The ticked versions win; with nothing ticked, the newest version of every file.
  const toWrite = ids.length ? ids : writing.files.map((f) => f.id)
  const report = (kind) => open('preview', { args: { kind, id: j.id } })
  const save = (format) =>
    safe(async () => {
      if (await api('export', { id: j.id, format })) toast(tx('Rapor kaydedildi.'))
    })
  const confirm = (op, selected) =>
    open('confirm', {
      title: op === 'undo' ? tx('Değişiklik geri alınsın mı?') : tx('Seçili dosyalar uygulansın mı?'),
      body: (
        <>
          {op === 'undo'
            ? tx('Yalnızca son uygulamadan beri değişmediyse geri alınır.')
            : tx('Listelenen dosyalar proje klasörüne yazılacak.')}
          <p>{p.dir}</p>
          <p>
            {j.files
              .filter((f) => selected.includes(f.id))
              .map((f) => f.name + ' · ' + nameOf(j, f.from, f))
              .join('\n')}
          </p>
        </>
      ),
      confirm: op === 'undo' ? tx('Geri al') : tx('Uygula'),
      action: async () => {
        await api(op, { ids: selected, id: j.id })
        set([])
      },
    })
  return (
    <Modal
      title={j.final?.vote ? tx('Oylama sonucu') : j.discuss ? tx('Ortak plan') : tx('Teslim ve inceleme')}
      icon={<FileCheck size={19} />}
      sub={j.title}
      width={790}
      close={close}
      foot={
        <>
          <Status j={j} />
          <div className="expand" />
          {!j.direct && !j.discuss && ['done', 'review'].includes(j.status) && (
            <button className="btn" disabled={s.testing} onClick={() => open('revision')}>
              <MessageSquareReply size={15} />
              {tx('Düzeltme iste')}
            </button>
          )}
          {editable && ids.length > 0 && (
            <button className="btn" onClick={() => confirm('apply', ids)}>
              {tx('Seçilenleri uygula · ')}
              {ids.length}
            </button>
          )}
          {j.status === 'review' && (
            <button
              className={editable && toWrite.length ? 'btn' : 'btn primary'}
              disabled={s.testing}
              title={
                editable && toWrite.length
                  ? tx('Dosyalar öneri olarak kalır, proje klasörüne yazılmaz.')
                  : undefined
              }
              onClick={() => accept()}
            >
              {!(editable && toWrite.length) && <Check size={15} />}
              {editable && toWrite.length
                ? tx('Yalnız onayla')
                : decision.remember
                  ? tx('Onayla ve kaydet')
                  : j.discuss
                    ? tx('Onayla')
                    : tx('Teslimi onayla')}
            </button>
          )}
          {editable && toWrite.length > 0 && (
            <button className="btn primary" disabled={s.testing} onClick={() => accept(toWrite)}>
              <Check size={15} />
              {tx('Dosyaları yaz ve onayla')} · {toWrite.length}
            </button>
          )}
          <button className="btn" onClick={close}>
            {tx('Kapat')}
          </button>
        </>
      }
    >
      {!j.direct && !j.discuss && <JumpBar anchors={anchors} />}
      {decision.preview}
      {j.mode === 'demo' && (
        <div className="calc">{tx('Prova · Örnek yanıtlar ve dosyalar. Projeye yazma kapalı.')}</div>
      )}
      {mark('review')}
      {!j.direct && !j.discuss && (
        <div className="proof">
          <ProofRows j={j} />
        </div>
      )}
      {!j.direct && !j.discuss && <QualityPanel />}
      {mark('answer')}
      <h3>
        {nameOf(j, j.final.agent, j.final)}
        {j.tally?.description ? ' · ' + j.tally.description : ''}
      </h3>
      {j.final?.vote && <VoteBoard />}
      {j.discuss && <Standing />}
      <Answer text={j.final?.answer} />
      <RunUsage compact />
      <div className="rule" />
      <Header>{tx('Raporlar')}</Header>
      <div className="reports">
        {[
          ['HTML', 'report'],
          ['PDF', 'pdf'],
        ].map(([label, kind]) => (
          <div key={kind} className="row">
            <button className="btn expand" onClick={() => report(kind)}>
              <FileText size={16} />
              {say('{format} görüntüle', { format: label })}
            </button>
            <Icon
              title={say('{format} kaydet', { format: label })}
              onClick={() => save(label.toLowerCase())}
            >
              <Download size={16} />
            </Icon>
          </div>
        ))}
      </div>
      {!!j.files.length && (
        <>
          <div className="rule" />
          {mark('files')}
          <Header>
            {tx('Dosya önerileri · ')}
            {j.files.length}
          </Header>
          {j.files.map((f) => (
            <div className="row filepick" key={f.id}>
              {editable && (
                <input
                  type="checkbox"
                  aria-label={f.name + (f.editedFrom ? ' · ' + tx('Yerel düzeltme') : '')}
                  disabled={f.restricted || !!f.applied}
                  checked={ids.includes(f.id)}
                  onChange={(e) =>
                    set(
                      e.target.checked
                        ? [
                            ...ids.filter(
                              (id) =>
                                !j.files.find(
                                  (x) => x.id === id && x.name.toLowerCase() === f.name.toLowerCase(),
                                ),
                            ),
                            f.id,
                          ]
                        : ids.filter((id) => id !== f.id),
                    )
                  }
                />
              )}
              <PreviewButton file={f} />
              <small>
                {nameOf(j, f.from, f)}
                <br />
                {f.editedFrom ? tx('Yeni sürüm') : titles[f.stage]}
              </small>
              {!!f.applied && editable && (
                <Icon title={tx('Bu değişikliği geri al')} onClick={() => confirm('undo', [f.id])}>
                  <Undo2 size={16} />
                </Icon>
              )}
            </div>
          ))}
          <p>
            {tx(
              'Her dosya için bir sürüm seç. Kutu işaretlemezsen her dosyanın en yeni sürümü yazılır. Kaynağı seçilmemiş mevcut dosyalar yalnızca incelenebilir.',
            )}
          </p>
        </>
      )}
      {((!j.direct && !j.discuss) || j.test) && (
        <>
          <div className="rule" />
          {mark('test')}
          <Header>{tx('Test ve doğrulama')}</Header>
          {editable && s.testSpec && (
            <button
              className="btn"
              onClick={() =>
                s.testing
                  ? safe(() => api('stopTest', { id: j.id }))
                  : open('confirm', {
                      title: tx('Proje testini çalıştır?'),
                      warning: true,
                      body: (
                        <>
                          <p>{p.dir}</p>
                          <code>{s.testSpec.command}</code>
                          <p>
                            {tx(
                              'Projenin test kodu bilgisayarında çalışacak. Yalnızca güvendiğin projelerde devam et.',
                            )}
                          </p>
                        </>
                      ),
                      confirm: tx('Çalıştır'),
                      action: () => {
                        safe(() =>
                          api('test', {
                            id: j.id,
                            command: s.testSpec.command,
                            signature: s.testSpec.signature,
                          }),
                        )
                      },
                    })
              }
            >
              {s.testing ? (
                <>
                  <Spinner />
                  {tx('Durdur')}
                </>
              ) : (
                <>
                  <Play size={14} />
                  {s.testSpec.command}
                </>
              )}
            </button>
          )}
          {!j.test ? (
            <p>
              {tx('Proje testi çalıştırılmadı.')}
              {!s.testSpec ? tx(' Tanınan bir npm veya Python testi bulunamadı.') : ''}
            </p>
          ) : (
            <>
              <p>
                {j.test.command} ·{' '}
                {j.test.stale
                  ? tx('Geçersiz · Dosyalar değişti')
                  : j.test.empty
                    ? tx('Çalışan test bulunamadı')
                    : j.test.code === 0
                      ? tx('Geçti')
                      : tx('Başarısız veya durduruldu')}{' '}
                · {dateTime(j.test.at)}
              </p>
              <pre className="testout">{j.test.output}</pre>
            </>
          )}
          {editable && s.testSpec && p.rules.autoTest !== true && (
            <button
              className="link"
              onClick={() =>
                open('confirm', {
                  title: tx('Test her teslimden sonra çalışsın mı?'),
                  warning: true,
                  body: (
                    <>
                      <code>{s.testSpec.command}</code>
                      <p>
                        {tx(
                          'Bu projede dosya değiştiren her işten sonra bu komut sormadan çalışır. Test kalırsa teslim hazır sayılmaz. İş akışı ayarlarından kapatabilirsin.',
                        )}
                      </p>
                      <p>
                        {tx(
                          'Akıllı modda düşük riskli ve testi geçen işte denetim çağrısı yapılmaz. Denetçinin örnekleri ve yeni yazılan testler kapalı bir ortamda denenir.',
                        )}
                      </p>
                    </>
                  ),
                  confirm: tx('Otomatik çalıştır'),
                  action: () => api('project', { rules: { autoTest: true } }),
                })
              }
            >
              {tx('Her teslimden sonra otomatik çalıştır')}
            </button>
          )}
        </>
      )}
    </Modal>
  )
}
function Resting({ close }) {
  const { s, p, j, now, choose, act } = useOffice()
  const demo = s.cliWork ? s.cliWork.mode === 'demo' : rehearsing(j)
  const rows = (j && !['review', 'done', 'cancelled'].includes(j.status) ? j.team : s.roster)
    .filter((a) => a.enabled && activity(s, p, j, a, now).state === 'sleep')
    .map((a) => ({ a, q: (demo ? s.simulated : s.limits)[a.id] }))
    .sort((l, r) => l.q.until - r.q.until)
  // Several models share one account, so its button appears once.
  const wakes = new Map()
  // PAO-71A: nothing wakes a member while one of its windows is used up.
  for (const { a, q } of rows)
    for (const w of q.windows.some(isSpent) ? [] : q.windows)
      if (restsNow(w))
        wakes.set(w.key, [providers[a.pool].name, periods[w.period], w.scope === 'all' ? '' : w.scope].filter(Boolean).join(' · '))
  return (
    <Modal
      title={tx('Moladaki ekip')}
      sub={[p.name, demo ? tx('Prova') : tx('Tüm ekip')].join(' · ')}
      close={close}
      icon={<Moon size={19} />}
      width={580}
    >
      {rows.length === 0 ? (
        <p>{tx('Tüm molalar bitti.')}</p>
      ) : (
        <p>
          {tx(
            'Aynı model farklı aboneliklerde çalışabilir. Her bağlantının dönüş saati kendi kotasına bağlıdır.',
          )}
        </p>
      )}
      {[...wakes].map(([key, window]) => (
        <button
          type="button"
          key={key}
          className="btn"
          onClick={() => act('rest', { key, answer: 'use' })}
        >
          <Play size={14} />
          {say('Uyandır · {window}', { window })}
        </button>
      ))}
      {rows.map(({ a, q }) => {
        const windows = q.windows.filter(restsNow)
        return (
          <button key={a.id} type="button" className="rest-card" onClick={() => choose(a.id)}>
            <Avatar a={a} size={34} />
            <div>
              <b>{displayModel(a)}</b>
              <small>{providers[a.pool].name}</small>
              <small>
                {windows.length
                  ? windows
                      .map((w) =>
                        [
                          periods[w.period],
                          w.scope === 'all' ? tx('Ortak') : w.scope,
                          say('{value} kullanıldı', { value: percent(w.used, 2) }),
                        ].join(' · '),
                      )
                      .join(' / ')
                  : q.reason}
              </small>
            </div>
            <div>
              <b>
                {q.rechecking ? tx('Tekrar kontrol') + ' · ' : q.estimated ? '≈ ' : ''}
                {dateTime(q.until)}
              </b>
              <small>{left(q.until, now)}</small>
            </div>
          </button>
        )
      })}
    </Modal>
  )
}
import { isSpent, restsNow } from '../lib/rest.mjs'
import { Guide } from './guide.jsx'
import { ProjectMemory, Performance, DecisionSummary, useDecision, useWriteApprove, NoteHint } from './smart.jsx'
import { kindName, reasonName } from '../lib/smart.mjs'
export function Overlays({ name, ...props }) {
  const views = {
    memory: ProjectMemory,
    performance: Performance,
    resting: Resting,
    guide: Guide,
    forecast: Forecast,
    team: Team,
    add: Add,
    settings: SettingsView,
    rules: Rules,
    limits: Limits,
    person: Person,
    plan: Plan,
    resume: Resume,
    revision: Revision,
    delivery: Delivery,
    preview: Preview,
    details: Details,
    confirm: Confirm,
  }
  if (name === 'boss') return <Team {...props} bossOnly />
  if (name === 'sources')
    return (
      <Modal
        title={tx('Kaynak dosyaları')}
        sub={tx('Yalnızca seçtiklerin bu görev için ekiple paylaşılır.')}
        icon={<Paperclip size={18} />}
        close={props.close}
        width={645}
        flat
      >
        <FileShelf pick initial={props.selected} done={props.done} />
      </Modal>
    )
  const Component = views[name]
  return Component ? <Component {...props} /> : null
}
