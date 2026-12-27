// PAO-26A stage 4: one floor, no "Kat" button, free people in the leisure corner.
// No real model, no window: activity() is bundled from the renderer and run in node.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import { agent, temp } from './helpers.mjs'
import english from '../lib/en.mjs'
import { FLOOR_SEATS, floorPeople, floorNamed, floorNeeded, freeAction, floorCast, floorLead, seatPlan, seatSwap } from '../lib/cues.mjs'

const here = fileURLToPath(new URL('../', import.meta.url))
const engine = path.join(here, 'engine/scene.js')
// A Windows checkout may carry CRLF; the checks below look at the code only.
const read = (f) => fs.readFileSync(path.join(here, f), 'utf8').replaceAll('\r\n', '\n')

function load(t) {
  const outfile = path.join(temp(t), 'activity.cjs')
  buildSync({
    stdin: {
      contents:
        "export { activity } from './common.jsx'\nexport { setLanguage } from '../lib/i18n.mjs'",
      resolveDir: path.join(here, 'renderer'),
      loader: 'jsx',
    },
    format: 'cjs',
    platform: 'node',
    bundle: true,
    target: 'node24',
    outfile,
    alias: { 'pomo-stage': engine },
    loader: { '.css': 'empty' },
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  return createRequire(import.meta.url)(outfile)
}

const now = new Date(2026, 11, 21, 12).getTime()
const ids = ['boss', 'w', 'z', 'f1', 'f2']
function world({ inflight = {}, until = {} } = {}) {
  const limits = Object.fromEntries(ids.map((id) => [id, { ready: true, windows: [], until: until[id] || 0 }]))
  return {
    s: { cliWork: null, limits, simulated: {} },
    p: { boss: 'boss' },
    j: { mode: 'live', status: 'running', inflight, parts: [] },
    team: ids.map((id) => ({ id, role: 'Rol ' + id })),
  }
}

test('rule 10: a call takes a desk, a quota break sleeps, the rest is free; the director never is', (t) => {
  const { activity, setLanguage } = load(t)
  setLanguage('tr')
  const { s, p, j, team } = world({
    inflight: { c1: { agent: 'w', stage: 'branch' } },
    until: { z: now + 3600e3 },
  })
  const role = Object.fromEntries(team.map((a) => [a.id, activity(s, p, j, a, now, [], 'boss')]))
  assert.equal(role.w.action, 'work')
  assert.equal(role.w.state, 'busy')
  assert.equal(role.z.action, 'sleep')
  assert.equal(role.z.state, 'sleep')
  assert.ok(role.z.wakeLabel && role.z.wakeDetail)
  assert.equal(role.boss.action, 'idle')
  for (const id of ['f1', 'f2']) {
    assert.equal(role[id].action, 'leisure')
    // "Boşta" is never work: not busy, so no counter, analysis or log treats it as a call.
    assert.notEqual(role[id].state, 'busy')
    assert.equal(role[id].text, 'Boşta')
  }
  // Named in the event being played -> desk, not the corner.
  assert.equal(activity(s, p, j, team[3], now, ['f1'], 'boss').action, 'idle')
  setLanguage('en')
  assert.equal(activity(s, p, j, team[4], now, [], 'boss').text, 'Free')
  setLanguage('tr')
})

test('rule 10: with no work the director sits at the desk and everybody else is free', (t) => {
  const { activity } = load(t)
  const { s, p, team } = world()
  for (const j of [null, { mode: 'live', status: 'done', inflight: {}, parts: [] }]) {
    const actions = team.map((a) => activity(s, p, j, a, now).action)
    assert.deepEqual(actions, ['idle', 'leisure', 'leisure', 'leisure', 'leisure'])
  }
  // A sleeping director still sleeps; otherwise never 'leisure'.
  const tired = world({ until: { boss: now + 60e3 } })
  assert.equal(activity(tired.s, tired.p, null, tired.team[0], now).action, 'sleep')
  assert.equal(freeAction('boss', 'boss', []), 'idle')
})

test('rules 1 and 3: the whole team goes to the scene at once, director first, at most 21', () => {
  const team = Array.from({ length: 25 }, (_, i) => ({ id: 'a' + i }))
  const people = floorPeople(team, 'a7')
  assert.equal(FLOOR_SEATS, 21)
  assert.equal(people.length, 21)
  assert.equal(people[0].id, 'a7')
  assert.deepEqual(
    people.slice(1).map((a) => a.id),
    team.filter((a) => a.id !== 'a7').slice(0, 20).map((a) => a.id),
  )
  assert.equal(floorPeople(team.slice(0, 12), 'a0').length, 12)
  // Working and named ids are passed on as they are; more than nine is the scene's call.
  const inflight = Object.fromEntries(team.slice(0, 11).map((a, i) => ['c' + i, { agent: a.id }]))
  const cut = { actor: 'a20', others: ['a21'], to: 'a22' }
  assert.deepEqual(floorNamed(cut), ['a20', 'a21', 'a22'])
  const needed = floorNeeded({ cliWork: null }, { inflight }, cut)
  assert.equal(needed.length, 14)
  assert.deepEqual(needed.slice(-3), ['a20', 'a21', 'a22'])
  assert.deepEqual(floorNeeded({ cliWork: { agent: 'a3' } }, { inflight }, null), ['a3'])
  assert.deepEqual(floorNeeded({ cliWork: null }, null, null), [])
})

test('the stage hands the full roster and the needed list to setRoster, no floor pages remain', () => {
  const floor = read('renderer/floor.jsx')
  assert.match(floor, /scene\.setRoster\(actors, needed, previous\)/)
  assert.match(floor, /seatPlan\(all, director, boss, needed\)/)
  assert.doesNotMatch(floor, /setPage|page\?\.|scene\.setActors/)
  assert.doesNotMatch(floor, /tx\('Kat|Diğer ekip üyelerine geç|Tüm katlar/)
  assert.doesNotMatch(read('renderer/overlays.jsx'), /Tüm katlar/)
  for (const key of ['Kat', 'Kat ', 'Diğer ekip üyelerine geç', 'Tüm katlar']) assert.ok(!(key in english), key)
})

test('rule 18: the new Turkish texts have English', () => {
  assert.equal(english['Boşta'], 'Free')
  assert.equal(english['Tüm ekip'], 'Whole team')
  for (const f of ['renderer/floor.jsx', 'lib/cues.mjs'])
    for (const [, key] of read(f).matchAll(/tx\('([^']+)'\)/g))
      assert.ok(key in english || key.trim() in english || /^ | $/.test(key), f + ': ' + key)
})

test('bulgu 6: a person who is not ready rests in the corner; the rail keeps off and the reason', (t) => {
  const { activity } = load(t)
  const { s, p, j, team } = world()
  s.limits.f1 = { ready: false, windows: [], until: 0, reason: 'Bağlantı yok' }
  s.limits.boss = { ready: false, windows: [], until: 0, reason: 'Ölçüm bekleniyor' }
  const f1 = activity(s, p, j, team[3], now, [], 'boss')
  assert.equal(f1.action, 'leisure')
  assert.equal(f1.state, 'off')
  assert.equal(f1.text, 'Bağlantı yok')
  const lead = activity(s, p, j, team[0], now, [], 'boss')
  assert.equal(lead.action, 'wait')
  assert.equal(lead.state, 'off')
  assert.equal(lead.text, 'Ölçüm bekleniyor')
  // Still a quota break before anything else.
  s.limits.f2 = { ready: false, windows: [], until: now + 60e3 }
  assert.equal(activity(s, p, j, team[4], now, [], 'boss').action, 'sleep')
})

test('bulgu 7: director, then the needed people in team order, then the rest; at most 21', () => {
  const team = Array.from({ length: 25 }, (_, i) => ({ id: 'a' + i }))
  const people = floorPeople(team, 'a7', ['a24', 'a22', 'a7', 'ghost'])
  assert.equal(people.length, 21)
  assert.deepEqual(
    people.slice(0, 4).map((a) => a.id),
    ['a7', 'a22', 'a24', 'a0'],
  )
  assert.equal(new Set(people.map((a) => a.id)).size, 21)
  // A needed person beyond the first 21 of the team still gets a seat.
  assert.ok(floorPeople(team, 'a0', ['a23']).some((a) => a.id === 'a23'))
  assert.deepEqual(floorPeople(team.slice(0, 3), 'a1').map((a) => a.id), ['a1', 'a0', 'a2'])
})

test('empty and one-person teams', () => {
  assert.deepEqual(floorPeople([], 'boss'), [])
  assert.deepEqual(floorPeople([], 'boss', ['x']), [])
  assert.deepEqual(floorPeople([{ id: 'solo' }], 'solo', ['solo']).map((a) => a.id), ['solo'])
  assert.deepEqual(floorPeople([{ id: 'solo' }], undefined).map((a) => a.id), ['solo'])
  assert.deepEqual(floorNeeded({ cliWork: null }, { inflight: {} }, null), [])
  assert.deepEqual(floorNeeded({ cliWork: null }, { inflight: { c: { agent: 'solo' } } }, { actor: 'solo' }), ['solo'])
})

test('bulgu 8: meeting participants count as named', () => {
  assert.deepEqual(floorNamed({ actor: 'a', participants: ['b', 'c', 'a'] }), ['a', 'b', 'c'])
  assert.deepEqual(floorNamed({ actor: 'a', to: 'b', others: ['c'], participants: ['d'] }), ['a', 'c', 'b', 'd'])
  assert.deepEqual(floorNamed(null), [])
})

test('bulgu 13: a recorded job leads with j.manager, then j.boss; no director does not crash', () => {
  const team = [
    { id: 'm', enabled: false },
    { id: 'b', enabled: false },
    { id: 'w', enabled: true },
  ]
  const s = { cliWork: null, roster: team }
  const p = { boss: 'w' }
  const j = { team, participants: [], boss: 'b', manager: 'm' }
  const withManager = floorCast(s, p, j, true, false)
  assert.equal(withManager.boss, 'm')
  assert.deepEqual(withManager.roster.map((a) => a.id), ['m', 'w'])
  const onlyBoss = floorCast(s, p, { ...j, manager: undefined }, true, false)
  assert.equal(onlyBoss.boss, 'b')
  assert.deepEqual(onlyBoss.roster.map((a) => a.id), ['b', 'w'])
  const none = floorCast(s, p, { team, participants: [] }, true, false)
  assert.equal(none.boss, undefined)
  assert.deepEqual(none.roster.map((a) => a.id), ['w'])
  assert.deepEqual(floorPeople(none.roster, none.boss).map((a) => a.id), ['w'])
})

test('bulgu 5 and 12: same project flushes (no teleport), replay is not live', () => {
  const floor = read('renderer/floor.jsx')
  assert.match(floor, /cursor\.current\.project === p\.id && typeof stage\.flush === 'function'\) stage\.flush\(\)\s+else stage\.clear\(\)/)
  assert.match(floor, /scene\.live = false\s+queue\(j\.events, true\)/)
})

test('PAO-32A: a new floor clears after its first cast, a replay settles its cast', () => {
  const floor = read('renderer/floor.jsx')
  assert.match(floor, /cursor = useRef\(\{ key: '', n: 0, project: null \}\)/)
  assert.match(floor, /if \(replay && rosterKey\.current !== place\) scene\.settle\?\.\(\)\s+rosterKey\.current = place/)
  assert.ok(floor.indexOf('supplyActors(scene)') < floor.indexOf('receiveEvents()\n'))
})

test('no floor paging text in the floor, panels or guide', () => {
  for (const f of ['renderer/floor.jsx', 'renderer/common.jsx', 'renderer/overlays.jsx', 'guide/topics.mjs', 'README.md']) {
    const text = read(f)
    assert.doesNotMatch(text, /Kat |katlar|floors/i, f)
  }
})

// ---- PAO-28A: the people left out rest in the leisure corner ----
import { floorBench } from '../lib/cues.mjs'

// Same order the stage builds: the team first, then the bench, through floorPeople.
function floorOf(s, p, j, active, replay, needed = []) {
  const { roster, boss } = floorCast(s, p, j, active, replay)
  const bench = floorBench(s, roster)
  return { roster, boss, bench, people: floorPeople([...roster, ...bench], boss, needed) }
}

test('PAO-28A rule 1: a person taken off the team stays on the floor, after the team; back on, back in the team', () => {
  const roster = ['boss', 'w', 'z', 'f1'].map((id) => ({ id, enabled: id !== 'z' }))
  const s = { cliWork: null, roster }
  const p = { boss: 'boss' }
  const off = floorOf(s, p, null, false, false)
  assert.deepEqual(off.roster.map((a) => a.id), ['boss', 'w', 'f1'])
  assert.deepEqual(off.bench.map((a) => a.id), ['z'])
  assert.deepEqual(off.people.map((a) => a.id), ['boss', 'w', 'f1', 'z'])
  const back = floorOf({ ...s, roster: roster.map((a) => ({ ...a, enabled: true })) }, p, null, false, false)
  assert.deepEqual(back.bench, [])
  assert.deepEqual(back.roster.map((a) => a.id), ['boss', 'w', 'z', 'f1'])
})

test('PAO-28A rule 3: off the team -> leisure whatever the account says, no wake label; a call or a name -> desk', (t) => {
  const { activity, setLanguage } = load(t)
  setLanguage('tr')
  const { s, p, j, team } = world({ until: { z: now + 3600e3 } })
  s.limits.f1 = { ready: false, windows: [], until: 0, reason: 'Bağlantı yok' }
  delete s.limits.f2 // unmeasured
  for (const a of [team[2], team[3], team[4]]) {
    const r = activity(s, p, j, a, now, [], 'boss', true)
    assert.equal(r.action, 'leisure', a.id)
    assert.equal(r.bench, true)
    assert.equal(r.wakeLabel, undefined)
    assert.equal(r.wakeDetail, undefined)
    assert.notEqual(r.state, 'busy')
    assert.notEqual(r.state, 'sleep')
    assert.equal(r.text, 'Ekipte değil · dinleniyor')
  }
  setLanguage('en')
  assert.equal(activity(s, p, j, team[3], now, [], 'boss', true).text, 'Not on the team · resting')
  setLanguage('tr')
  // Still on a call (the team changed mid-run): at the desk like the team.
  const live = world({ inflight: { c: { agent: 'f1', stage: 'review' } } })
  const call = activity(live.s, live.p, live.j, live.team[3], now, [], 'boss', true)
  assert.equal(call.action, 'review')
  assert.equal(call.state, 'busy')
  assert.ok(!call.bench)
  // Named in the playing event: at the desk like the team.
  assert.equal(activity(s, p, j, team[1], now, ['w'], 'boss', true).action, 'idle')
  // Without the flag nothing changes for the team.
  assert.equal(activity(s, p, j, team[2], now, [], 'boss').action, 'sleep')
})

test('PAO-28A rule 4: director, needed, rest of the team, the bench last; the bench drops first at 21', () => {
  const roster = Array.from({ length: 26 }, (_, i) => ({ id: 'a' + i, enabled: i < 20 }))
  const s = { cliWork: null, roster }
  const { people, bench } = floorOf(s, { boss: 'a3' }, null, false, false, ['a24'])
  assert.equal(bench.length, 6)
  assert.equal(people.length, FLOOR_SEATS)
  assert.deepEqual(people.slice(0, 3).map((a) => a.id), ['a3', 'a24', 'a0'])
  // The whole team is seated; the needed bench person too; the other bench people drop.
  for (let i = 0; i < 20; i++) assert.ok(people.some((a) => a.id === 'a' + i), 'a' + i)
  assert.deepEqual(people.filter((a) => !a.enabled).map((a) => a.id), ['a24'])
  const quiet = floorOf(s, { boss: 'a3' }, null, false, false)
  assert.deepEqual(quiet.people.filter((a) => !a.enabled).map((a) => a.id), ['a20'])
  assert.equal(new Set(people.map((a) => a.id)).size, people.length)
  // A full team of 21 leaves no seat for the bench.
  const full = Array.from({ length: 24 }, (_, i) => ({ id: 'b' + i, enabled: i < 21 }))
  const f = floorOf({ cliWork: null, roster: full }, { boss: 'b0' }, null, false, false)
  assert.ok(f.people.every((a) => a.enabled))
})

test('PAO-28A rule 5: recorded jobs keep their own cast; replay puts the unrecorded in the corner; no duplicates', () => {
  const old = { id: 'w', enabled: true, model: 'old' }
  const j = { team: [{ id: 'm', enabled: false }, old, { id: 'gone', enabled: false }], participants: [], manager: 'm' }
  const s = {
    cliWork: null,
    roster: [
      { id: 'm', enabled: true, model: 'new' },
      { id: 'w', enabled: false, model: 'new' },
      { id: 'x', enabled: false },
      { id: 'y', enabled: true },
    ],
  }
  for (const [active, replay] of [
    [true, false],
    [false, true],
  ]) {
    const f = floorOf(s, { boss: 'y' }, j, active, replay)
    assert.equal(f.boss, 'm')
    // The recorded worker comes from the record, not today's roster.
    assert.equal(f.roster.find((a) => a.id === 'w'), old)
    assert.deepEqual(f.bench.map((a) => a.id), ['x', 'y'])
    const ids = f.people.map((a) => a.id)
    assert.equal(new Set(ids).size, ids.length)
    assert.deepEqual(ids, ['m', 'w', 'x', 'y'])
  }
  const floor = read('renderer/floor.jsx')
  // Replay: no record -> leisure only, never the live account state.
  assert.match(floor, /replay && benched\.has\(a\.id\)\s+\? \{ action: 'leisure', bench: true \}/)
  // Duplicated ids in today's roster are drawn once.
  assert.deepEqual(floorBench({ roster: [{ id: 'q' }, { id: 'q' }] }, []).map((a) => a.id), ['q'])
  assert.deepEqual(floorBench({}, []), [])
})

test('PAO-28A rules 2, 6, 8: counts use the team only, the detail says so, a cast change walks', () => {
  const floor = read('renderer/floor.jsx')
  assert.match(floor, /const sleeping = team\.filter\(/)
  assert.match(floor, /tx\('Proje ekibi '\)\}\s+<small>\{team\.length\}<\/small>/)
  assert.match(floor, /\(resting \? ' · ' \+ tx\('Ekipte değil · dinleniyor'\) : ''\)/)
  assert.equal(english['Ekipte değil · dinleniyor'], 'Not on the team · resting')
  // The walking order resets only for another project, job or replay; never for the cast.
  assert.match(floor, /const place = p\.id \+ '\/' \+ \(j\?\.id \|\| ''\) \+ '\/' \+ replay/)
  assert.match(floor, /rosterKey\.current !== place \? \[\] : scene\.roster/)
  assert.doesNotMatch(floor, /rosterKey\.current !== key/)
})

test('PAO-28A rule 7: the rail line in Turkish and English, absent when everybody is on the team', async (t) => {
  const { office } = await import('./helpers.mjs')
  const outfile = path.join(temp(t), 'views.cjs')
  buildSync({
    entryPoints: [path.join(here, 'tests/views.jsx')],
    format: 'cjs',
    platform: 'node',
    bundle: true,
    target: 'node24',
    outfile,
    alias: { 'pomo-stage': engine },
    loader: { '.css': 'empty' },
    jsx: 'automatic',
    external: ['./pdf.min.mjs'],
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const { draw } = createRequire(import.meta.url)(outfile)
  const s = office(t).state()
  const all = { ...s, roster: s.roster.map((a) => ({ ...a, enabled: true })) }
  for (const ui of ['tr', 'en']) assert.doesNotMatch(draw('office', all, { ui }), /benchrow/)
  const out = s.roster.slice(-2).map((a) => a.id)
  const some = { ...s, roster: s.roster.map((a) => ({ ...a, enabled: !out.includes(a.id) })) }
  const tr = draw('office', some, { ui: 'tr' })
  assert.match(tr, /class="railfiles benchrow"[^>]*>.*?Dinlenenler<span>2<\/span>/)
  assert.match(tr, new RegExp('Proje ekibi <small>' + (s.roster.length - 2) + '</small>'))
  const en = draw('office', some, { ui: 'en' })
  assert.match(en, /Off the team<span>2<\/span>/)
})

test('PAO-28A rule 11: a paid API seat off the team is not drawn; on the team it is cast as before', () => {
  const roster = [
    { id: 'boss', pool: 'claude', enabled: true },
    { id: 'cli', pool: 'codex', enabled: false },
    { id: 'api', pool: 'openaiApi', enabled: false },
  ]
  const off = floorOf({ cliWork: null, roster }, { boss: 'boss' }, null, false, false)
  assert.deepEqual(off.bench.map((a) => a.id), ['cli'])
  const on = floorOf({ cliWork: null, roster: roster.map((a) => ({ ...a, enabled: true })) }, { boss: 'boss' }, null, false, false)
  assert.deepEqual(on.roster.map((a) => a.id), ['boss', 'cli', 'api'])
})

test('PAO-28A review: hidden accounts stay out, a needed API seat stays in', () => {
  const roster = [
    { id: 'boss', pool: 'claude', enabled: true },
    { id: 'grokCli', pool: 'grok', enabled: false },
    { id: 'api', pool: 'openaiApi', enabled: false },
  ]
  const ids = (s, needed) => floorBench(s, [roster[0]], needed).map((a) => a.id)
  assert.deepEqual(ids({ roster, general: {} }), [])
  assert.deepEqual(ids({ roster, general: { separateAccounts: true } }), ['grokCli'])
  assert.deepEqual(ids({ roster, general: {} }, ['api']), ['api'])
})

test('PAO-28A review: a named bench person sits at a desk whatever the account says', (t) => {
  const { activity } = load(t)
  const { s, p, j, team } = world({ until: { z: now + 3600e3 } })
  s.limits.f1 = { ready: false, windows: [], until: 0, reason: 'x' }
  for (const a of [team[2], team[3]]) {
    const r = activity(s, p, j, a, now, [a.id], 'boss', true)
    assert.equal(r.action, 'idle', a.id)
    assert.equal(r.state, 'ok')
    assert.equal(r.wakeLabel, undefined)
    assert.ok(!r.bench)
  }
  const floor = read('renderer/floor.jsx')
  assert.match(floor, /team\.filter\(\(a\) => a\.enabled !== false && activity/)
  assert.match(floor, /benched\.has\(a\.id\) \|\| left\(a\)/)
  assert.match(floor, /const left = \(a\) => !replay && a\.enabled === false\s/)
  assert.match(floor, /floorBench\(s, roster, replay \? \[\] : needed\)/)
  assert.match(floor, /deskLabels\(a, benched\.has\(a\.id\) \? drawn : team\)/)
})

// docs/karar-PAO-71A.md
test('PAO-71A: a resting director is replaced at the desk by the strongest member who can work', () => {
  const team = ['opus', 'vibeGlm', 'terra', 'neon', 'apiClaude'].map((id) => ({ ...agent(id) }))
  const by = (o) => (a) => o[a.id] || 'ok'
  assert.equal(floorLead(team, 'opus', by({})), 'opus')
  assert.equal(floorLead(team, 'opus', by({ opus: 'off' })), 'opus')
  assert.equal(floorLead(team, 'opus', by({ opus: 'sleep' })), 'neon')
  assert.equal(floorLead(team, 'opus', by({ opus: 'sleep', neon: 'sleep' })), 'terra')
  const small = [agent('opus'), agent('haiku'), agent('googleSonnet')]
  assert.equal(floorLead(small, 'opus', by({ opus: 'sleep' })), 'googleSonnet')
  // Working does not cost the seat; resting, being off or leaving the team does.
  assert.equal(floorLead(team, 'opus', by({ opus: 'sleep', neon: 'sleep', terra: 'off', vibeGlm: 'busy' })), 'vibeGlm')
  assert.equal(floorLead(team, 'opus', by({ opus: 'sleep', neon: 'sleep', terra: 'off', vibeGlm: 'off' })), 'opus')
  assert.equal(floorLead([team[0], { ...team[1], enabled: false }], 'opus', by({ opus: 'sleep' })), 'opus')
  assert.equal(floorLead(team, undefined, by({})), undefined)
})
test('PAO-71A: the stand-in and the director change places, nobody else moves', () => {
  const now = ['opus', 'a', 'b', 'grok', 'c'].map((id) => ({ id }))
  const next = seatSwap(now, 'grok')
  assert.deepEqual(next.map((x) => x.id), ['grok', 'a', 'b', 'opus', 'c'])
  assert.deepEqual(seatSwap(next, 'opus').map((x) => x.id), now.map((x) => x.id))
  assert.equal(seatSwap(now, 'opus'), now)
  assert.equal(seatSwap(now, 'new'), now)
  assert.deepEqual(seatSwap([], 'opus'), [])
  // A fresh order equals the live one, and the 21-seat cut never drops the stand-in.
  assert.deepEqual(seatPlan(now, 'opus', 'grok').map((x) => x.id), next.map((x) => x.id))
  assert.deepEqual(seatPlan(now, 'opus', 'opus'), now)
  const crowd = ['opus', ...Array.from({ length: 24 }, (_, i) => 'm' + i)].map((id) => ({ id }))
  const seats = seatPlan(crowd, 'opus', 'm23').map((x) => x.id)
  assert.equal(seats.length, 21)
  assert.equal(seats[0], 'm23')
  assert.ok(seats.includes('opus'))
})
