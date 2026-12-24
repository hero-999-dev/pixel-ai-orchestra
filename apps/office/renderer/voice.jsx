import { tx } from '../lib/i18n.mjs'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Check, X } from 'lucide-react'
import { Icon, Spinner, useOffice } from './common.jsx'
import { VoiceDetector } from '../lib/voice-detection.mjs'

export function useVoice(append) {
  const { s, api, toast } = useOffice()
  const session = useRef(null),
    active = useRef(true)
  const [rec, set] = useState(null)
  const release = (r) => {
    cancelAnimationFrame(r.raf)
    clearTimeout(r.timer)
    clearInterval(r.watcher)
    r.stream?.getTracks().forEach((t) => {
      t.onended = null
      t.stop()
    })
    if (r.ctx && r.ctx.state !== 'closed') r.ctx.close().catch(() => {})
    if (!r.released) {
      r.released = true
      api('releaseMic', { token: r.token }).catch(() => {})
    }
  }
  function stop(cancel = false) {
    const r = session.current
    if (!r) return
    if (cancel) r.cancelled = true
    if (r.capture && r.capture.state !== 'inactive') r.capture.stop()
    release(r)
    if (cancel) {
      session.current = null
      r.chunks.length = 0
      api('cancelVoice', { token: r.token }).catch(() => {})
      if (active.current) set(null)
    }
  }
  const discard = useEffectEvent(() => stop(true))
  useEffect(() => {
    active.current = true
    const disconnect = window.office?.onVoiceInterrupted?.(() => discard())
    return () => {
      disconnect?.()
      active.current = false
      discard()
    }
  }, [])
  useEffect(() => {
    if (s.displayPaused) discard()
  }, [s.displayPaused])
  async function start() {
    if (session.current || s.displayPaused) return
    const token = crypto.randomUUID()
    const handle = (session.current = { token, chunks: [], language: s.general.language })
    const current = () => active.current && !handle.cancelled && session.current === handle
    const noSpeech = () => toast(tx('Konuşma algılanmadı. Kaydı yeniden deneyebilirsin.'))
    set({ status: 'opening' })
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
        throw new Error(tx('Bu cihazda mikrofon kullanılamıyor.'))
      await api('prepareVoice', { token })
      if (!current()) {
        release(handle)
        return
      }
      handle.stream = await navigator.mediaDevices.getUserMedia({
        audio: { autoGainControl: true, noiseSuppression: true, echoCancellation: true, channelCount: 1 },
        video: false,
      })
      if (!current()) {
        release(handle)
        return
      }
      api('releaseMic', { token }).catch(() => {})
      handle.released = true
      const recorder = (handle.capture = new MediaRecorder(
        handle.stream,
        MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 64000 }
          : undefined,
      ))
      const context = (handle.ctx = new AudioContext())
      await context.resume()
      if (!current()) {
        release(handle)
        return
      }
      const analyser = context.createAnalyser()
      analyser.fftSize = 1024
      context.createMediaStreamSource(handle.stream).connect(analyser)
      const data = new Float32Array(analyser.fftSize)
      recorder.ondataavailable = (e) => {
        if (e.data.size && current()) handle.chunks.push(e.data)
      }
      const interrupted = () => {
        if (current()) {
          stop(true)
          toast(tx('Ses kaydı yarıda kesildi.'))
        }
      }
      recorder.onerror = interrupted
      for (const track of handle.stream.getTracks()) track.onended = interrupted
      recorder.onstop = async () => {
        release(handle)
        if (!current()) return
        set({ status: 'transcribing' })
        try {
          const audio = await new Blob(handle.chunks).arrayBuffer()
          handle.chunks.length = 0
          if (!current()) return
          if (!audio.byteLength) {
            noSpeech()
            return
          }
          const result = await api('voice', { audio, token, language: handle.language })
          if (!current() || result.cancelled) return
          if (result.text?.trim()) append(result.text.trim())
          else noSpeech()
        } catch (e) {
          if (current()) toast(e.message || tx('Ses kaydı yarıda kesildi.'))
        } finally {
          if (session.current === handle) {
            session.current = null
            if (active.current) set(null)
          }
        }
      }
      recorder.start(500)
      const detector = new VoiceDetector(performance.now())
      handle.timer = setTimeout(
        () => {
          if (current()) stop(false)
        },
        15 * 60 * 1000,
      )
      function watch() {
        if (!current() || recorder.state !== 'recording') return
        analyser.getFloatTimeDomainData(data)
        const state = detector.observe(data, performance.now(), s.general.voiceAuto)
        if (state.end) {
          stop()
          return
        }
        if (state.silent) {
          stop(true)
          noSpeech()
          return
        }
        set({ status: 'recording', ...state })
      }
      // Timers continue at a reduced cadence when the window is minimized.
      handle.watcher = setInterval(watch, 70)
      watch()
    } catch (e) {
      release(handle)
      if (!current()) return
      session.current = null
      set(null)
      toast(
        e.name === 'NotAllowedError'
          ? tx('Mikrofon izni verilmedi. Windows mikrofon izinlerini kontrol et.')
          : e.message || tx('Mikrofon açılamadı.'),
      )
    }
  }
  return { rec, start, stop }
}
export function VoiceBar({ voice }) {
  const { rec, stop } = voice
  const working = rec.status === 'transcribing'
  if (rec.status !== 'recording')
    return (
      <div className="voicebar">
        <Spinner />
        {working ? tx('Bilgisayarda çözümleniyor…') : tx('Mikrofon açılıyor…')}
        <div className="expand" />
        <Icon title={tx('Vazgeç')} onClick={() => stop(true)}>
          <X size={15} />
        </Icon>
      </div>
    )
  const s = rec.sec
  return (
    <div className="voicebar">
      <i className="recording" />
      <span>
        {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}
      </span>
      <div className="waves">
        {Array.from({ length: 16 }, (_, i) => (
          <i key={i} style={{ height: 3 + (2 + Math.abs(Math.sin(i * 12)) * 20) * rec.level }} />
        ))}
      </div>
      <small>{rec.speech ? tx('Konuşuyorsun') : tx('Dinliyor')}</small>
      <div className="expand" />
      <Icon title={tx('Kaydı sil')} onClick={() => stop(true)}>
        <X size={16} />
      </Icon>
      <Icon title={tx('Bitir ve çözümle')} className="finish" onClick={() => stop(false)}>
        <Check size={17} />
      </Icon>
    </div>
  )
}
