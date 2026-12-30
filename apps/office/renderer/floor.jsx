import { stepTitle } from '../lib/steer.mjs'
import { jobSteps } from '../lib/steps.mjs'
import { tx, say, percent, countLabel, language, LANGUAGES } from '../lib/i18n.mjs'
import { displayModel, hostLabel, deskLabels } from '../lib/model-labels.mjs'
import { listing } from '../lib/catalog.mjs'
import React, { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Analytics } from './analytics.jsx'
import { Terminal } from './console.jsx'
import { ProjectWork } from './queue.jsx'
import { discussionProgress } from './discussion.jsx'
import { ChevronDown, CircleHelp } from 'lucide-react'
import { RunHistory } from './history.jsx'
import { PixelStage, tones } from 'pomo-stage'
import { watchFloor } from '../lib/display.mjs'
import { stageCue, floorCast, floorActivity, seatPlan, floorNamed, floorNeeded, freeAction, floorBench, floorLead, floorLive, seatSwap } from '../lib/cues.mjs'
import {
  Activity,
  Check,
  Pause,
  ChartColumnIncreasing,
  SquareTerminal,
  MessagesSquare,
  ChartNoAxesColumn,
  ChevronRight,
  Columns3,
  Crown,
  FileCheck2,
  Folder,
  FolderKanban,
  FolderOpen,
  FolderPlus,
  Fullscreen,
  Gauge,
  History,
  Home,
  Layers,
  ListChecks,
  ListTodo,
  Maximize2,
  Minus,
  Moon,
  Coffee,
  PanelLeft,
  PanelRight,
  Plus,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Square,
  UserRoundCog,
  Users,
  Vote,
} from 'lucide-react'
import { providers, shortModel, teamSort } from '../lib/catalog.mjs'
import {
  useOffice,
  Avatar,
  Icon,
  Tabs,
  Header,
  Empty,
  Status,
  Dot,
  Spinner,
  accent,
  dateTime,
  shortTime,
  activity,
  rehearsing,
  size,
  PreviewButton,
} from './common.jsx'

// The scene draws Turkish and English by itself; every other language is handed over.
const sceneStates = {
  work: 'Çalışıyor',
  review: 'İnceliyor',
  sleep: 'Dinleniyor',
  think: 'Planlıyor',
  paper: 'Teslim ediyor',
  visit: 'Görüşme',
  meet: 'Toplantı',
  vote: 'Oy veriyor',
  wait: 'Bekliyor',
  idle: 'Hazır',
  write: 'Yazıyor',
  leisure: 'Boşta',
}
const scenePastimes = {
  read: 'Kitap okuyor',
  coffee: 'Kahve içiyor',
  music: 'Müzik dinliyor',
  news: 'Gazete okuyor',
  phone: 'Telefona bakıyor',
}
const translated = (source) => Object.fromEntries(Object.entries(source).map(([k, v]) => [k, tx(v)]))
export const sceneWords = () =>
  ['tr', 'en'].includes(language())
    ? null
    : { states: translated(sceneStates), pastimes: translated(scenePastimes), walking: tx('Yolda') }

export function Top() {
  const { s, open, tab, go, rail, setRail, chat, setChat, act, analyze } = useOffice()
  const measured = Object.entries(s.snapshot.providers).filter(([, v]) => v.windows?.length).length
  return (
    <header className="top">
      <div className="brand">
        <img src="./brand.svg" alt="" width="33" />
        <strong>Pixel AI Orchestra</strong>
      </div>
      <div className="row navleft">
        <Icon title={rail ? tx('Sol paneli gizle') : tx('Projeleri göster')} onClick={() => setRail(!rail)}>
          <PanelLeft size={17} />
        </Icon>
        <Tabs
          value={['queue', 'decide'].includes(tab) ? 'history' : tab}
          onChange={(v) => (v === 'analytics' ? analyze() : go(v))}
          className="navtabs"
          tabs={[
            ['office', tx('Ofis'), Home],
            ['history', tx('Görevler'), ListChecks],
            ['files', tx('Dosyalar'), FolderOpen],
            ['analytics', tx('Analiz'), ChartColumnIncreasing],
            ['cli', 'CLI', SquareTerminal],
          ]}
        />
      </div>
      <div className="topright">
        {/* The left panel carries the limits; closed, they stay one click away here. */}
        {!rail && (
          <button
            className="bridge"
            onClick={() => open('limits')}
            title={tx('Kullanım ölçümlerini ve bağlantıları aç')}
          >
            <span className="bridgeicon">
              <ChartNoAxesColumn size={15} />
            </span>
            <b>ClaWus</b>
            <span>{measured ? countLabel(measured, 'kaynak', 'source') : tx('Ölçüm yok')}</span>
            <Dot status={measured ? 'ok' : 'sleep'} />
          </button>
        )}
        <span className="langbutton" title={tx('Arayüz dili')}>
          <span aria-hidden="true">{s.general.ui.toUpperCase()}</span>
          <select
            value={s.general.ui}
            onChange={(e) => act('settings', { ui: e.target.value })}
            aria-label={tx('Arayüz dili')}
          >
            {LANGUAGES.map(([id, name]) => (
              <option key={id} value={id} lang={id}>
                {name}
              </option>
            ))}
          </select>
        </span>
        <Icon title={tx('Kılavuz') + ' · F1'} onClick={() => open('guide')}>
          <CircleHelp size={18} />
        </Icon>
        <Icon title={tx('Ofis ayarları')} onClick={() => open('settings')}>
          <Settings size={18} />
        </Icon>
        <Icon title={chat ? tx('Sohbeti gizle') : tx('Sohbeti aç')} onClick={() => setChat(!chat)}>
          <PanelRight size={17} />
        </Icon>
      </div>
    </header>
  )
}
export function Rail() {
  const { s, p, j, now, open, act, go, focused, choose, tab } = useOffice()
  const measured = Object.values(s.snapshot.providers).filter((v) => v.windows?.length).length
  const team = teamSort(listing(s.roster.filter((a) => a.enabled)), p.boss)
  // PAO-28A rule 7: one line under the team, only when somebody is left out.
  const resting = floorBench(s, s.roster.filter((a) => a.enabled)).length
  // PAO-71A: the same stand-in as on the floor.
  const cast = floorCast(s, p, j, floorLive(j), false)
  const acting = floorLead(teamSort(listing(cast.roster), cast.boss), cast.boss, (a) => activity(s, p, j, a, now).state)
  return (
    <aside className="rail">
      <Header
        end={
          <Icon title={tx('Proje ekle')} onClick={() => open('add')}>
            <Plus size={16} />
          </Icon>
        }
      >
        {tx('Projeler')}
      </Header>
      <div className="projects scroll">
        {s.projects
          .filter((x) => x.kind !== 'chat')
          .map((x, i) => {
            const active = x.id === p.id
            return (
              <button
                key={x.id}
                title={x.dir || x.name}
                className={'project ' + (active ? 'active' : '')}
                onClick={() => {
                  act('select', { project: x.id })
                  go('office')
                }}
              >
                <span className="folder" style={{ '--project': tones[(i * 3 + 2) % tones.length] }}>
                  {active ? <FolderOpen size={17} /> : <Folder size={17} />}
                </span>
                <b>{x.name}</b>
                <ProjectWork id={x.id} active={active} />
              </button>
            )
          })}
        <button
          className={'project generalchat ' + (p.kind === 'chat' ? 'active' : '')}
          onClick={() => {
            act('select', { project: 'chat' })
            go('office')
          }}
        >
          <span className="folder">
            <MessagesSquare size={17} />
          </span>
          <b>{tx('Projesiz sohbet')}</b>
          <ProjectWork id="chat" active={p.kind === 'chat'} />
        </button>
      </div>
      <button className={'railfiles ' + (tab === 'history' ? 'selected' : '')} onClick={() => go('history')}>
        <History size={15} />
        {p.kind === 'chat' ? tx('Sohbet geçmişi') : tx('Görev geçmişi')}
        <span>{s.runCount ?? s.runs.length}</span>
      </button>
      {!!s.work.length && (
        <button
          className={'railfiles worklink ' + (tab === 'queue' ? 'selected' : '')}
          onClick={() => go('queue')}
        >
          <Layers size={15} />
          {tx('Ofis sırası')}
          <span>{s.work.length}</span>
        </button>
      )}
      <div className="railine" />
      <Header
        end={
          <Icon title={tx('Ekibi düzenle')} onClick={() => open('team')}>
            <UserRoundCog size={16} />
          </Icon>
        }
      >
        <button type="button" className="teamtitle" onClick={() => open('team')} title={tx('Ekibi düzenle')}>
          {p.kind === 'chat' ? tx('Sohbet ekibi') + ' ' : tx('Proje ekibi ')}
          <small>{team.length}</small>
        </button>
      </Header>
      <div className="roster scroll">
        {team.map((a) => {
          const role = activity(s, p, j, a, now)
          const q = s.limits[a.id],
            measured = q.windows.filter((x) => x.fresh && x.source !== 'local' && x.source !== 'ledger')
          return (
            <button
              key={a.id}
              onClick={() => choose(a.id)}
              className={'row person ' + (focused === a.id ? 'selected' : '')}
              title={
                displayModel(a) +
                ' · ' +
                providers[a.pool].name +
                ' · ' +
                shortModel(a) +
                '\n' +
                (q.reason || tx('Bağlantı bulundu'))
              }
            >
              <div className="avbox">
                <Avatar a={a} size={34} />
              </div>
              <div className="personinfo">
                <b>
                  <span>{displayModel(a, { compact: true })}</span>
                  {a.id === p.boss && <Crown size={12} />}
                </b>
                <small className="persondetail">
                  <span>{a.id === acting && acting !== cast.boss && a.id !== p.boss && ['ok', 'done'].includes(role.state)
                      ? tx('Yönetici vekili')
                      : role.state === 'ok' && a.id === p.boss
                        ? tx('Yönetici')
                        : role.text}</span>
                  <em title={providers[a.pool]?.name}>{hostLabel(a.pool)}</em>
                </small>
              </div>
              {role.state === 'sleep' ? (
                <Moon size={14} color={accent(a)} />
              ) : role.state === 'busy' ? (
                <Spinner size={13} />
              ) : measured.length ? (
                <span
                  className={'pct ' + (q.rest < 20 ? 'low' : '')}
                  title={tx('Gerçek hesapta en dar taze pencerede tahmini kalan')}
                >
                  {percent(Math.max(0, q.rest))}
                </span>
              ) : (
                <span className="muted dots">···</span>
              )}
              {role.state !== 'busy' && <Dot status={role.state} />}
            </button>
          )
        })}
      </div>
      {resting > 0 && (
        <button type="button" className="railfiles benchrow" onClick={() => open('team')} title={tx('Ekibi düzenle')}>
          <Coffee size={15} />
          {tx('Dinlenenler')}
          <span>{resting}</span>
        </button>
      )}
      <div className="railfoot">
        <button className="sidebutton" onClick={() => open('limits')}>
          <span className="gauge">
            <Gauge size={17} />
          </span>
          <span className="footname">
            <b>{tx('Limit ve bağlantılar')}</b>
            <small>ClaWus · {measured ? countLabel(measured, 'kaynak', 'source') : tx('Ölçüm yok')}</small>
          </span>
          <ChevronRight size={14} />
        </button>
      </div>
    </aside>
  )
}
function Stage() {
  const { s, p, j, now, focused, choose, open, wide, setWide, painted, go } = useOffice()
  const cv = useRef(null),
    engine = useRef(null),
    cursor = useRef({ key: '', n: 0, project: null }),
    cb = useRef(choose)
  cb.current = choose
  const [cut, setCut] = useState(null)
  const [replay, setReplay] = useState(false)
  const g = s.general
  const jActive = floorLive(j)
  const { roster, boss: director } = floorCast(s, p, j, jActive, replay)
  const team = teamSort(listing(roster), director)
  // PAO-71A: somebody else directs while the director rests. A replay shows its record.
  const boss = replay ? director : floorLead(team, director, (a) => activity(s, p, j, a, now).state)
  // PAO-28A: the people left out stand in the leisure corner, after the whole team,
  // so the 21-seat cut drops them first. Counts below use the team only.
  const named = floorNamed(cut)
  const needed = floorNeeded(s, replay ? null : j, cut)
  const bench = floorBench(s, roster, replay ? [] : needed)
  const benched = new Set(bench.map((a) => a.id))
  // Taken off the team while the job goes on: recorded, but resting like the bench.
  const left = (a) => !replay && a.enabled === false
  const all = [...team, ...listing(bench)]
  const sleeping = team.filter((a) => a.enabled !== false && activity(s, p, j, a, now).state === 'sleep')
  const rosterKey = useRef(null)
  const playbackSleep = useRef(new Set())
  const key = p.id + '/' + boss + '/' + all.map((a) => a.id).join('-') + '/' + (j?.id || '') + '/' + replay
  // PAO-28A rule 8: a cast change in the same project and job walks people over;
  // only another project, job or replay starts the order afresh.
  const place = p.id + '/' + (j?.id || '') + '/' + replay
  // One floor: the whole team at once, director first, at most 21 (PAO-26A).
  const people = seatPlan(all, director, boss, needed)
  // The bench never changes a team member's desk label; a bench label is told apart
  // from everybody drawn.
  const drawn = people.map((a) => ({ ...a, enabled: true, bench: benched.has(a.id) }))
  const actors = people.map((a) => {
    // Replay: someone without a record only rests in the corner (rule 5).
    const { action, wakeLabel, wakeDetail, bench: resting } =
      replay && benched.has(a.id)
        ? { action: 'leisure', bench: true }
        : replay
          ? { action: playbackSleep.current.has(a.id) ? 'sleep' : freeAction(a.id, boss, named) }
          : activity(s, p, j, a, now, named, boss, benched.has(a.id) || left(a))
    const detailName =
      displayModel(a) + ' · ' + providers[a.pool].name + (resting ? ' · ' + tx('Ekipte değil · dinleniyor') : '')
    return { ...a, ...deskLabels(a, benched.has(a.id) ? drawn : team), color: tones[a.look], action, wakeLabel, wakeDetail, detailName }
  })
  const ids = JSON.stringify([
    key,
    needed,
    actors.map((a) => [a.id, a.name, a.restName, a.look, a.action, a.wakeLabel, a.detailName, a.wakeDetail]),
  ])
  function queue(events, recorded = false) {
    const scene = engine.current
    for (const e of events) {
      const cue = stageCue(j, e, recorded)
      if (cue) scene.play(cue)
    }
  }
  const notifyFrame = useEffectEvent(() => painted())
  useEffect(() => {
    const stage = (engine.current = new PixelStage(cv.current, (id) => cb.current(id)))
    stage.onPaint = notifyFrame
    stage.onAction = (e) => {
      if (!stage.live && e?.kind === 'sleep') playbackSleep.current.add(e.actor)
      if (e?.replay && e.response)
        for (const id of [e.actor, ...(e.others || [])]) playbackSleep.current.delete(id)
      setCut(e)
      if (!e && !stage.queue.length) {
        playbackSleep.current.clear()
        setReplay(false)
      }
    }
    return () => {
      stage.dispose()
      engine.current = null
    }
  }, [])
  const busy = !!(s.cliWork || replay || cut || j?.status === 'running' || j?.status === 'queued')
  const actions = actors.map((a) => a.action).join('/')
  // Wake before supplying a changed roster or enqueuing the next live event.
  // A changing countdown label alone should not restart an unattended floor.
  useEffect(
    () => watchFloor(window, engine.current, { paused: s.displayPaused, active: busy }),
    [s.displayPaused, busy, key, actions, j?.events.length, g.motion, g.labels, g.ui],
  )
  const supplyActors = useEffectEvent((scene) => {
    const previous = seatSwap(rosterKey.current !== place ? [] : scene.roster || [], actors[0]?.id)
    scene.setRoster(actors, needed, previous)
    // PAO-32A: a replay opens with its recorded cast already in place.
    if (replay && rosterKey.current !== place) scene.settle?.()
    rosterKey.current = place
  })
  useEffect(() => {
    const scene = engine.current
    scene.language = g.ui
    scene.words = sceneWords()
    scene.labels = g.labels
    scene.speed = g.speed
    scene.motion = g.motion
    scene.live = !replay
    if (!g.motion) {
      scene.clear()
      setReplay(false)
      setCut(null)
    }
    scene.focus = focused
    supplyActors(scene)
  }, [ids, g.ui, g.labels, g.speed, g.motion, focused, replay])
  const receiveEvents = useEffectEvent(() => {
    const k = j?.id || p.id
    if (cursor.current.key !== k) {
      // Same project, new job: drop the queue and the running cut, keep everyone where
      // they stand (no teleport). A new project resets the floor. Older engines lack flush.
      const stage = engine.current
      if (cursor.current.project === p.id && typeof stage.flush === 'function') stage.flush()
      else stage.clear()
      cursor.current = { key: k, n: 0, project: p.id }
      setCut(null)
      setReplay(false)
      cursor.current.n =
        jActive && j?.status === 'running' ? Math.max(0, (j?.events.length || 0) - 3) : j?.events.length || 0
    }
    const arr = j?.events || []
    if (!replay) queue(arr.slice(cursor.current.n))
    cursor.current.n = arr.length
  })
  useEffect(() => {
    receiveEvents()
  }, [j?.id, p.id, j?.events.length])
  useEffect(() => {
    engine.current.fit()
  }, [p.id])
  const tool = (title, icon, fn, active) => (
    <Icon title={title} onClick={fn} active={active}>
      {icon}
    </Icon>
  )
  const scene = engine.current
  return (
    <div className="stage">
      <canvas
        ref={cv}
        role="img"
        aria-label={tx('Pixel AI Orchestra ofisi, karakterin ayrıntısını açmak için üzerine tıkla')}
      />
      <div className="float tools">
        {tool(tx('Uzaklaştır'), <Minus size={16} />, () => scene?.scale(scene.zoom / 1.22))}
        {tool(tx('Yakınlaştır'), <Plus size={16} />, () => scene?.scale(scene.zoom * 1.22))}
        <i />
        {tool(tx('Ekrana sığdır'), <Fullscreen size={16} />, () => scene?.fit())}
        {tool(
          wide ? tx('Panelleri aç') : tx('Ofisi büyüt'),
          wide ? <Columns3 size={16} /> : <Maximize2 size={15} />,
          () => setWide(!wide),
        )}
      </div>
      <div className="float floorgroup">
        {s.cliWork && (
          <button className="floortoggle" onClick={() => go('cli')}>
            <SquareTerminal size={13} />
            CLI ·{' '}
            {displayModel(
              all.find((a) => a.id === s.cliWork.agent),
              { compact: true },
            )}
          </button>
        )}
        {!replay && sleeping.length > 0 && (
          <button
            type="button"
            className="floortoggle sleep-toggle"
            title={sleeping
              .map(
                (a) =>
                  displayModel(a) +
                  ' · ' +
                  providers[a.pool].name +
                  ' · ' +
                  dateTime(
                    ((s.cliWork ? s.cliWork.mode === 'demo' : rehearsing(j)) ? s.simulated : s.limits)[a.id]
                      ?.until,
                  ),
              )
              .join('\n')}
            onClick={() => open('resting')}
          >
            <Moon size={13} />
            {tx('Molada')} · {sleeping.length}
          </button>
        )}
        {j?.events.some((e) => e.action) && !jActive && (!s.cliWork || replay) && g.motion && (
          <button
            className="floortoggle"
            onClick={() => {
              scene.clear()
              setCut(null)
              playbackSleep.current.clear()
              if (!replay) {
                // Replay is recorded playback: not live until it ends (the scene
                // effect sets live back to true once replay turns false).
                scene.live = false
                queue(j.events, true)
              } else scene.live = true
              const playing = !replay && !!scene.queue.length
              if (!playing) scene.live = true
              setReplay(playing)
            }}
          >
            {replay ? <Square size={12} /> : <RotateCcw size={12} />}
            {replay ? tx('Bitir') : tx('Tekrar izle')}
          </button>
        )}
      </div>
      {cut && (
        <div className="float caption">
          {replay ? tx('Tekrar · ') : ''}
          {[cut.actor, ...(cut.others || [])]
            .map((id) => people.find((a) => a.id === id)?.name)
            .filter(Boolean)
            .join(', ')}{' '}
          {cut.to && !cut.others?.length && people.find((a) => a.id === cut.to)
            ? ' → ' + people.find((a) => a.id === cut.to).name + ' '
            : ''}
          ·{' '}
          {cut.kind === 'vote' && cut.progress?.total
            ? cut.progress.done + '/' + cut.progress.total + ' · '
            : ''}
          {cut.others?.length ? tx('Evrak teslimi') : cut.text?.slice(0, 72)}
        </div>
      )}
    </div>
  )
}
function ActivityPanel() {
  const { p, j, open, go } = useOffice()
  const actor = (id) => j?.team.find((a) => a.id === id)
  const list = floorActivity(j)
  const n = j?.parts.filter((x) => x.output).length || 0
  if (!j && p.direct)
    return (
      <div className="under solo">
        <div className="underhead">
          <span className="title">
            <MessagesSquare size={15} />
            {tx('Tek modelle sohbet')}
          </span>
          <button className="link" onClick={() => go('analytics')}>
            <ChartColumnIncreasing size={14} />
            {tx('Analiz')}
          </button>
        </div>
        <p>
          {p.kind === 'chat'
            ? tx('Projesiz konuşmaların burada. Bağlı bir proje klasörü kullanılmaz.')
            : tx('Tek modelle yanıt al veya bir ekip kur.')}
        </p>
      </div>
    )
  if (!j)
    return (
      <div className="under">
        <div className="underhead">
          <span className="title">
            <Activity size={15} />
            {tx('İş akışı')}
          </span>
          <button className="link" onClick={() => open('rules')}>
            <SlidersHorizontal size={13} />
            {tx('Düzenle')}
          </button>
        </div>
        <div className="flowline">
          {(p.smart
            ? [
                [tx('Görev'), ListTodo],
                [tx('Kota planı'), Activity],
                [tx('Ekip'), Users],
                [tx('Teslim'), FileCheck2],
              ]
            : p.rules.pair
              ? [
                  [tx('Teslim'), FileCheck2],
                  [tx('Kalite kontrolü'), ListTodo],
                ]
              : p.rules.discuss
                ? [
                    [tx('Görüşler'), MessagesSquare],
                    [tx('Tartışma'), Users],
                    p.rules.discussEnd === 'vote' ? [tx('Oylama'), Vote] : [tx('Ortak plan'), ListTodo],
                    [tx('Senin onayın'), FileCheck2],
                  ]
                : [
                    ['Plan', ListTodo],
                    [countLabel(p.rules.parts, 'iş kolu', 'branch', 'branches'), Layers],
                    [tx('Eleştiri'), Users],
                    [tx('Oylama'), Vote],
                    [tx('Teslim'), FileCheck2],
                  ]
          ).map(([label, I], i) => (
            <React.Fragment key={label}>
              {i !== 0 && <div className="dash" />}
              <div className="step next">
                <span>
                  <I size={14} />
                </span>
                <em title={label}>{label}</em>
              </div>
            </React.Fragment>
          ))}
        </div>
      </div>
    )
  const steps = jobSteps(j)
  const calls = say('{used} / {max} çağrı', { used: j.used, max: j.rules.maxCalls })
  const rows = steps.length ? list.slice(0, 1) : list
  return (
    <div className="under">
      <div className="underhead">
        <span className="title">
          <Activity size={15} />
          {tx('İş akışı')}
          {j.discuss && <span className="muted">{discussionProgress(j)}</span>}
          {!j.direct && !j.rules.pair && !j.discuss && j.smart?.kind !== 'solo' && (
            <span className="muted">{say('{done}/{total} kol', { done: n, total: j.rules.parts })}</span>
          )}
        </span>
        <button className="link" onClick={() => open('details')} title={tx('Görev ayrıntıları')}>
          {calls} <ChevronRight size={13} />
        </button>
      </div>
      {!!steps.length && (
        <ol className={'flowline' + (steps.length > 5 ? ' many' : '') + (j.status === 'cancelled' ? ' ended' : '')}>
          {steps.map((x, i) => (
            <React.Fragment key={x.id}>
              {i !== 0 && <li aria-hidden="true" className={'dash' + (x.state === 'next' ? '' : ' passed')} />}
              <li className={'step ' + x.state} title={x.label} aria-current={x.state === 'now' ? 'step' : undefined}>
                <span>{x.state === 'done' ? <Check size={13} strokeWidth={3} /> : x.state === 'now' ? <i /> : i + 1}</span>
                <em>{x.label}</em>
              </li>
            </React.Fragment>
          ))}
        </ol>
      )}
      <div className={'streams' + (steps.length ? ' one' : '')}>
        {rows.map((e) => {
          const who = actor(e.actor)
          return (
            <button
              className="stream"
              key={e.id}
              onClick={() => open('details')}
              title={j.direct && e.short ? e.short : e.text}
            >
              {steps.length && who ? <Avatar a={who} size={22} /> : <time>{shortTime(e.at)}</time>}
              <span style={{ color: accent(who) }}>{who?.name || tx('Ofis')}</span>
              <small>
                {e.type === 'route' && stepTitle(e) !== e.text ? stepTitle(e) + ' · ' : ''}
                {e.short || e.text}
                {e.until ? ' · ' + dateTime(e.until) : ''}
              </small>
              {!!steps.length && <ChevronRight size={14} />}
            </button>
          )
        })}
      </div>
    </div>
  )
}
export function FileShelf({ pick = false, done, initial = [] }) {
  const { p, j, open, safe, api } = useOffice()
  const [rows, set] = useState(null),
    [query, filter] = useState(''),
    [selected, setSelected] = useState(initial)
  const [kind, choose] = useState('all')
  const fetchShelf = useEffectEvent(() => safe(() => api('files')))
  useEffect(() => {
    let on = true
    set(null)
    fetchShelf().then((rows) => {
      if (on) set(rows || [])
    })
    return () => {
      on = false
    }
  }, [p.id])
  const list = rows?.filter(
    (r) =>
      (!pick || (r.size <= 30000 && !/\.pdf$/i.test(r.name))) &&
      (kind === 'all' || r.media) &&
      r.name.toLocaleLowerCase('tr').includes(query.toLocaleLowerCase('tr')),
  )
  const total = selected.reduce((sum, n) => sum + (rows?.find((r) => r.name === n)?.size || 0), 0)
  return (
    <div className="pages">
      {!pick && (
        <div className="listhead">
          <h2>{tx('Proje dosyaları')}</h2>
          <button className="btn" onClick={() => open('add')}>
            <FolderPlus size={16} />
            {tx('Klasör bağla')}
          </button>
        </div>
      )}
      {!pick && !!j?.files.length && (
        <div className="offers">
          <Header>{tx('Bu görevde önerilenler')}</Header>
          {j.files.map((f) => (
            <PreviewButton key={f.id} file={f} />
          ))}
        </div>
      )}
      {p.dir && (
        <>
          <label className="find">
            <Search size={16} />
            <input
              value={query}
              onChange={(e) => filter(e.target.value)}
              placeholder={tx('Ad veya dizinle ara')}
            />
          </label>
          <div className="row split">
            <Tabs
              tabs={[
                ['all', tx('Hepsi')],
                ['media', pick ? 'HTML' : tx('HTML ve PDF')],
              ]}
              value={kind}
              onChange={choose}
            />
            <small>{countLabel(list?.length || 0, 'dosya', 'file')}</small>
          </div>
        </>
      )}
      <div className="list scroll">
        {!p.dir ? (
          <Empty
            icon={<FolderOpen size={23} />}
            body={tx('Dosya eklemek ve değişiklikleri uygulamak için sol panelden bir proje klasörü bağla.')}
          >
            {tx('Klasör bağlanmadı')}
          </Empty>
        ) : !rows ? (
          <Spinner />
        ) : list.length ? (
          list.map((f) =>
            pick ? (
              <label key={f.name} className="filechoice">
                <input
                  type="checkbox"
                  checked={selected.includes(f.name)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked ? [...selected, f.name] : selected.filter((n) => n !== f.name),
                    )
                  }
                />
                <b>{f.name}</b>
                <small>{size(f.size)}</small>
              </label>
            ) : (
              <PreviewButton key={f.name} file={f} fallback />
            ),
          )
        ) : (
          <Empty icon={<Folder size={24} />}>{tx('Uygun dosya bulunamadı')}</Empty>
        )}
      </div>
      {pick && (
        <div className="row split">
          <span className="muted">
            {selected.length}/12 {tx('dosya')} · {size(total)} / 30 KB
          </span>
          <button
            className="btn primary"
            disabled={selected.length > 12 || total > 30000}
            onClick={() => done(selected)}
          >
            {tx('Seçimi ekle')}
          </button>
        </div>
      )}
    </div>
  )
}
export function Floor() {
  const { p, j, tab, wide, open, act, analysisTarget } = useOffice()
  const job = tab === 'office' ? j : null
  const folder = p.dir ? p.dir.split(/[\\/]/).filter(Boolean).slice(-2).join(' / ') : ''
  return (
    <main className="floor">
      {tab === 'cli' ? (
        <Terminal key={p.id} />
      ) : tab === 'analytics' ? (
        <Analytics key={analysisTarget?.run || 'thread-' + (analysisTarget?.thread || 'all')} />
      ) : (
        <>
          <div className="floorhead">
            <div className="projecttitle">
              <small className="where" title={p.dir || p.name}>
                {p.kind === 'chat' ? <MessagesSquare size={13} /> : <FolderKanban size={13} />}
                <span>{job ? p.name : folder || tx(p.kind === 'chat' ? 'Sohbet' : 'Klasör bağlanmadı')}</span>
              </small>
              <div className="heading">
                <h2 title={job?.title || p.name}>{job?.title || p.name}</h2>
                {j && <Status j={j} />}
              </div>
            </div>
            <div className="row headtools">
              {job?.status === 'running' && (
                <button type="button" className="btn pause" onClick={() => act('control', { op: 'pause', id: job.id })}>
                  <Pause size={14} />
                  {tx('Duraklat')}
                </button>
              )}
              <button type="button" className="chip teamchip" onClick={() => open('team')} title={tx('Ekibi düzenle')}>
                {!j && <Dot />}
                {countLabel(p.members.length, 'kişilik ekip', 'team member')}
                <ChevronDown size={13} />
              </button>
              <Icon title={tx('İş akışı ayarları')} onClick={() => open('rules')}>
                <SlidersHorizontal size={16} />
              </Icon>
            </div>
          </div>
          {tab === 'office' ? (
            <>
              <Stage />
              {!wide && <ActivityPanel />}
            </>
          ) : ['history', 'queue', 'decide'].includes(tab) ? (
            <RunHistory />
          ) : (
            <FileShelf />
          )}
        </>
      )}
    </main>
  )
}
