import { titles, providers, visibleAccount } from './catalog.mjs'
import { tx } from './i18n.mjs'
import { tierOf } from './tiers.mjs'
import { qualityLabel } from './quality.mjs'
import { visibleEvents } from './response-shape.mjs'

// A one-seat CLI transcript belongs to a worker, not a new one-person
// project. Keep the floor and its director stable after a failed turn.
export function floorCast(s, p, j, active, replay) {
  const recorded = (active || replay) && j && !s.cliWork && !j.consoleSeat && (!j.revisionPair || replay)
  const roster = recorded
    ? j.team.filter((a) => a.enabled || (j.participants || []).includes(a.id) || a.id === (j.manager || j.boss))
    : s.roster.filter((a) => a.enabled)
  if (replay && j?.consoleSeat && !s.cliWork) {
    const speaker = j.team.find((a) => a.id === j.consoleSeat)
    if (speaker) {
      const i = roster.findIndex((a) => a.id === speaker.id)
      if (i < 0) roster.push(speaker)
      else roster[i] = speaker
    }
  }
  return { roster, boss: recorded ? j.manager || j.boss : p.boss }
}

// PAO-28A rules 1, 2, 5: everybody the floor does not cast still stands in the
// leisure corner. Drawing only: the roster above keeps its meaning (team, routing,
// counts); this list never gets work. Taken from today's roster, minus anyone the
// cast already draws (recorded or live), so nobody is drawn twice. Paid API seats
// (no CLI) and accounts the team dialog hides are not people waiting around: left
// out (rule 11), unless the scene needs them now (a call or the playing event).
export function floorBench(s, roster = [], needed = []) {
  const waits = (a) =>
    needed.includes(a.id) ||
    // PAO-81A rule 8: a listed model nobody chose is a row in the team window, not a person.
    (!a.listed && !(providers[a.pool] && !providers[a.pool].cli) && visibleAccount(a.pool, s))
  const seen = new Set(roster.map((a) => a.id))
  return (s?.roster || []).filter((a) => waits(a) && !seen.has(a.id) && seen.add(a.id))
}

// One floor (PAO-26A rule 1): the whole team, director first, at most 21 seats.
// Then the people the scene needs now (working or named, in team order), then
// the rest. A larger team keeps its full list in the rail; the scene shows 21.
export const FLOOR_SEATS = 21
export function floorPeople(all, boss, needed = []) {
  const want = new Set(needed)
  const lead = all.filter((a) => a.id === boss)
  const rest = all.filter((a) => a.id !== boss)
  return [...lead, ...rest.filter((a) => want.has(a.id)), ...rest.filter((a) => !want.has(a.id))].slice(
    0,
    FLOOR_SEATS,
  )
}
// docs/karar-PAO-71A.md rule 3: while the director rests, the strongest tier among
// the members who can work sits at the director's desk, in team order. Drawing only:
// the project's director and the routing stay as they are. `state` is activity().state.
export function floorLead(team, boss, state) {
  const lead = team.find((a) => a.id === boss)
  if (!lead || state(lead) !== 'sleep') return boss
  const able = team.filter(
    (a) => a.id !== boss && a.enabled !== false && providers[a.pool]?.cli && ['ok', 'done', 'busy'].includes(state(a)),
  )
  const seat = ['strong', 'mid', 'support', 'light'].map((tier) => able.find((a) => tierOf(a) === tier)).find(Boolean)
  return (seat || able[0])?.id || boss
}
// The new director changes places with the previous one; nobody else has to move.
export function seatSwap(current, lead) {
  const i = current.findIndex((a) => a.id === lead)
  if (i < 1) return current
  const next = [...current]
  ;[next[0], next[i]] = [next[i], next[0]]
  return next
}
// The floor with a stand-in: the usual order around the recorded director, then that
// one swap, so a fresh order (new job, replay) seats everybody else as before.
export function seatPlan(all, director, boss, needed = []) {
  const people = floorPeople(all, director, needed)
  if (boss === director) return people
  return seatSwap(people.some((a) => a.id === boss) ? people : floorPeople(all, director, [boss, ...needed]), boss)
}
// A job whose own cast is on the floor.
export const floorLive = (j) =>
  !!j && ['running', 'waiting', 'stopping', 'queued', 'paused', 'planReview', 'blocked', 'limit'].includes(j.status)
// People named in the event the scene is playing right now.
export function floorNamed(cut) {
  if (!cut) return []
  return [...new Set([cut.actor, ...(cut.others || []), cut.to, ...(cut.participants || [])].filter(Boolean))]
}
// Rule 10: on a call or named in the playing event -> a desk. The scene seats the
// first nine of this list (rule 12); the host never invents a desk for the rest.
export function floorNeeded(s, j, cut) {
  const working = s.cliWork ? [s.cliWork.agent] : Object.values(j?.inflight || {}).map((x) => x.agent)
  return [...new Set([...working, ...floorNamed(cut)].filter(Boolean))]
}
// Rule 10 for a person who is neither on a call nor resting: the director keeps the
// desk, so does anyone named in the playing event; everybody else is free.
// 'leisure' is drawing only: it never counts as work anywhere.
export function freeAction(id, boss, named = []) {
  return id === boss || named.includes(id) ? 'idle' : 'leisure'
}

const publicTypes = new Set([
  'message',
  'handoff',
  'route',
  'warning',
  'sleep',
  'decision',
  'note',
  'meeting',
  'test',
  'wake',
])
export function floorActivity(j) {
  if (!j) return []
  const events = visibleEvents(j)
  const rows = events.filter((e) => publicTypes.has(e.type))
  // Keep the reason once when the chat is collapsed.
  if (events.length < j.events.length) rows.push(j.events[events.length])
  return rows.slice(-3).reverse()
}

// Use the public summary only. The canvas never receives a model's full answer,
// a task description, a CLI stream, file contents or unfiltered diagnostics.
function excerpt(value) {
  const text =
    typeof value === 'string'
      ? value
          .slice(0, 200)
          .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
      : ''
  if (
    !text ||
    /(?:[<>{}]|https?:\/\/|[A-Za-z]:[\\/]|@|^(?:\x60|~){3}|(?:api[_-]?key|token|password|secret|parola|şifre)\s*[:=])/i.test(
      text,
    )
  )
    return ''
  return Array.from(text).slice(0, 64).join('')
}
export function stageCue(job, e, replay = false) {
  if (!e?.action || !e.actor || e.action === 'stop' || (e.type === 'route' && e.stage !== 'plan')) return null
  const response = e.type === 'message'
  if (!response && !['meeting', 'route', 'handoff', 'sleep'].includes(e.type)) return null
  const cue = {
    kind: e.action,
    actor: e.actor,
    to: e.to,
    participants: e.participants,
    replay,
    response,
    text: response ? excerpt(e.short) || titles[e.stage] : titles[e.stage],
  }
  if (e.type === 'handoff') cue.text = tx('Görevi devralıyorum')
  if (e.type === 'sleep') cue.text = tx('Molada')
  if (e.type === 'meeting') {
    cue.text = e.stage === 'opinion' ? tx('Tartışma başladı.') : tx('Toplantı başladı. Oylar bağımsız veriliyor.')
    cue.progress = e.progress
  }
  if (response && e.stage === 'ballot' && e.chosen) cue.text = excerpt(e.chosen)
  if (response && e.stage === 'vote') {
    // Older recordings omitted progress. Count only votes up to this frame.
    cue.progress = e.progress || {
      done: job.events.filter((x) => x.type === 'message' && x.stage === 'vote' && x.id <= e.id).length,
      total: job.rules.reviewers,
    }
    const option =
      job.tally?.rows.find((x) => x.id === e.choice) || job.plan?.approaches?.find((x) => x.id === e.choice)
    const label =
      e.choice === 'combine'
        ? tx('Birleştir')
        : e.choice === 'revise'
          ? tx('Düzeltme iste')
          : excerpt(option?.label)
    if (label) cue.text = label
  }
  if (response && e.stage === 'quality') {
    // Never paint a later check over an older pass.
    const first = !job.auditHistory?.length && job.quality?.agent === e.actor
    const verdict = e.feedback || (first ? job.quality.verdict : null)
    if (['revise', 'uncertain', 'pass'].includes(verdict)) {
      cue.feedback = verdict
      cue.text = qualityLabel(verdict)
      if (verdict === 'revise' && e.actor !== job.final?.agent) {
        cue.kind = 'paper'
        cue.to = e.to || job.final?.agent
      }
    } else cue.text = titles.quality
  }
  return cue
}
