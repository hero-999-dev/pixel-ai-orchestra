import { tx, setLanguage } from '../lib/i18n.mjs'
import React, { useEffect, useEffectEvent, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AlertCircle, RefreshCw, X } from 'lucide-react'
import { AppContext, Icon } from './common.jsx'
import { Top, Rail, Floor } from './floor.jsx'
import { Chat } from './chat.jsx'
import { Overlays } from './overlays.jsx'
import { RestAsk } from './team.jsx'
import './app.css'
class Boundary extends React.Component {
  state = { error: '' }
  static getDerivedStateFromError(e) {
    return { error: e.message }
  }
  render() {
    return this.state.error ? (
      <div className="loading">
        <h2>{tx('Ofis ekranı açılamadı')}</h2>
        <p>{this.state.error}</p>
        <button className="btn" onClick={() => location.reload()}>
          {tx('Tekrar dene')}
        </button>
      </div>
    ) : (
      this.props.children
    )
  }
}
import { draftKey } from '../lib/drafts.mjs'
import { bindWindow, liveWindows } from '../lib/windows.mjs'
function App() {
  const [s, set] = useState(null),
    [error, setError] = useState(''),
    [now, tick] = useState(Date.now)
  const [rail, setRail] = useState(true),
    [chat, setChat] = useState(true),
    [tab, go] = useState('office'),
    [wide, setWide] = useState(false)
  const [opened, dialogs] = useState([]),
    [alert, notify] = useState(''),
    [fresh, teamFor] = useState(null)
  const stack = liveWindows(opened, s?.job?.id)
  useEffect(() => {
    if (stack !== opened) dialogs(stack)
  }, [stack, opened])
  // Changing the project closes every window, so a new project's team opens after that.
  useEffect(() => {
    if (!fresh || s?.current !== fresh) return
    teamFor(null)
    dialogs([{ name: 'team', props: {} }])
  }, [fresh, s?.current])
  const drafts = useRef(new Map())
  const [skipDecision, setSkipDecision] = useState({})
  const [analysisTarget, setAnalysisTarget] = useState(null)
  const analysisMemory = useRef({ mode: 'live' })
  const analyze = (job, mode) => {
    dialogs([])
    if (mode) analysisMemory.current.mode = mode
    setAnalysisTarget(
      job
        ? {
            ...(job.grouped ? { thread: job.thread } : { run: job.id }),
            mode: job.mode,
            title: job.grouped ? job.firstTitle : job.title,
            created: job.created,
            direct: job.direct,
          }
        : null,
    )
    go('analytics')
  }
  const timeout = useRef(null),
    seq = useRef(0),
    last = useRef(''),
    reported = useRef(false)
  const toast = (msg) => {
    clearTimeout(timeout.current)
    notify(msg)
    timeout.current = setTimeout(() => notify(''), 6000)
  }
  const safe = async (fn) => {
    try {
      return await fn()
    } catch (e) {
      toast(e?.message || tx('İşlem tamamlanamadı.'))
      return null
    }
  }
  const sync = async () => {
    const version = ++seq.current
    try {
      const data = await window.office.call('state')
      if (version === seq.current) {
        if (last.current !== data.current) {
          last.current = data.current
          dialogs([])
        }
        const lang = setLanguage(data.general.ui)
        document.documentElement.classList.toggle('overlay', !!navigator.windowControlsOverlay?.visible)
        document.documentElement.lang = lang
        set(data)
        setError('')
        tick(Date.now())
      }
    } catch (e) {
      if (version === seq.current) setError(e.message)
    }
  }
  useEffect(() => {
    sync()
    const off = window.office?.onChange(sync)
    const updateChrome = () =>
      document.documentElement.classList.toggle('overlay', !!navigator.windowControlsOverlay?.visible)
    const visibility = navigator.windowControlsOverlay
    visibility?.addEventListener('geometrychange', updateChrome)
    updateChrome()
    const timer = setInterval(() => tick(Date.now()), 10000)
    return () => {
      off?.()
      visibility?.removeEventListener('geometrychange', updateChrome)
      clearInterval(timer)
      clearTimeout(timeout.current)
    }
  }, [])
  // A click on a Windows notification opens its job. An open dialog may hold
  // unsaved input or a decision about another job, so it is never replaced.
  const reveal = useEffectEvent(async (target) => {
    if (!s || !target) return
    if (stack.length) return toast(tx('Bildirimdeki işi açmak için önce açık pencereyi kapat.'))
    const done = await safe(async () => {
      await window.office.call('select', { project: target.project, job: target.job })
      await sync()
      return true
    })
    if (!done) return
    setWide(false)
    setChat(true)
    go('office')
  })
  useEffect(() => window.office?.onReveal?.((target) => reveal(target)), [])
  const painted = () => {
    if (!reported.current) {
      reported.current = true
      safe(() => window.office.call('rendered'))
    }
  }
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'F1') {
        e.preventDefault()
        if (!e.repeat && !stack.length) {
          notify('')
          dialogs([{ name: 'guide', props: {} }])
        }
        return
      }
      if (stack.length) return
      if (e.key === 'Escape') setWide(false)
      if (e.ctrlKey && !e.altKey && e.key === '1') go('office')
      if (e.ctrlKey && !e.altKey && e.key === '2') go('history')
      if (e.ctrlKey && !e.altKey && e.key === '3') go('files')
      if (e.ctrlKey && !e.altKey && e.key === '4') analyze()
      if (e.ctrlKey && !e.altKey && e.key === '5') go('cli')
      if (e.ctrlKey && !e.altKey && !e.repeat && (e.key === '6' || e.key === '7')) {
        notify('')
        dialogs([{ name: e.key === '6' ? 'memory' : 'performance', props: {} }])
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [stack.length])
  if (!s || error)
    return (
      <div className="loading">
        <img src="./brand.svg" width="50" />
        {error || tx('Ofis hazırlanıyor…')}
        {error && (
          <button className="btn" onClick={sync}>
            <RefreshCw size={16} />
            {tx('Tekrar dene')}
          </button>
        )}
      </div>
    )
  const p = s.projects.find((x) => x.id === s.current),
    j = s.job
  const open = (name, props = {}) => {
    notify('')
    dialogs((list) => [...list, bindWindow(name, props, j?.id)])
  }
  const close = () => {
    notify('')
    dialogs((list) => list.slice(0, -1))
  }
  const api = async (op, options = {}) => {
    const v = await window.office.call(op, { ...options, projectId: p.id })
    if (op === 'forget') drafts.current.delete(draftKey(p.id, options.id))
    if (
      ![
        'copyText',
        'history',
        'cliLog',
        'cliPulse',
        'personLog',
        'personPulse',
        'olderChat',
        'files',
        'preview',
        'proposalPdf',
        'saveProposal',
        'reportPdf',
        'prepareVoice',
        'voice',
        'cancelVoice',
        'releaseMic',
        'export',
        'analytics',
        'exportUsage',
        'forecast',
        'decideList',
        'undoList',
      ].includes(op)
    )
      await sync()
    return v
  }
  const act = (op, options) => safe(() => api(op, options))
  const dismiss = () => {
    notify('')
    dialogs([])
  }
  const choose = (id) => open('person', { id })
  const focused = stack.findLast((x) => x.name === 'person')?.props.id
  const showLeft = rail && !wide,
    showRight = chat && !wide
  return (
    <AppContext.Provider
      value={{
        s,
        p,
        j,
        drafts: drafts.current,
        skipDecision,
        setSkipDecision,
        analysisTarget,
        analysisMemory,
        analyze,
        open,
        close,
        dismiss,
        choose,
        focused,
        teamFor,
        api,
        act,
        safe,
        painted,
        toast,
        alert,
        now,
        rail: showLeft,
        chat: showRight,
        setRail: (v) => {
          setWide(false)
          setRail(v)
        },
        setChat: (v) => {
          setWide(false)
          setChat(v)
        },
        tab,
        go,
        wide,
        setWide,
      }}
    >
      <div
        className={
          'shell ' + (showLeft ? 'showleft ' : '') + (showRight ? 'showright ' : '') + (wide ? 'wide' : '')
        }
      >
        <Top />
        {!s.unsaved && <RestAsk />}
        <div className="body">
          {showLeft && <Rail />}
          <Floor />
          {showRight && <Chat key={p.id} />}
        </div>
      </div>
      {stack.map(({ name, props }, idx) => (
        <Overlays key={idx + name} name={name} {...props} close={close} top={idx === stack.length - 1} />
      ))}
      {!!s.unsaved && (
        <div className="toast storage-error" role="alert">
          <AlertCircle size={18} />
          <span>
            <b>{tx('Bazı yanıtlar yalnızca bellekte.')}</b>
            <br />
            {tx('Kayıt sırasında işlem kesildi. Disk alanını denetle.')}
          </span>
          <button className="btn" onClick={() => act('retryWrites')}>
            <RefreshCw size={15} />
            {tx('Yeniden kaydet')}
          </button>
        </div>
      )}
      {alert && !stack.length && (
        <div className="toast" role="alert">
          <AlertCircle size={16} />
          {alert}
          <Icon title={tx('Kapat')} onClick={() => notify('')}>
            <X size={15} />
          </Icon>
        </div>
      )}
    </AppContext.Provider>
  )
}
createRoot(document.getElementById('root')).render(
  <Boundary>
    <App />
  </Boundary>,
)
