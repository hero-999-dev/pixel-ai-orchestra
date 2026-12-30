import { contributorIdentity } from './catalog.mjs'
import { tx, say, labels } from './i18n.mjs'

// docs/karar-PAO-69A.md. The team discusses a request before any work starts.
// Pure helpers: the workflow, the prompts and the renderer share them.
export const stanceNames = labels({ agree: 'Katılıyor', partly: 'Kısmen', disagree: 'Karşı' })
// PAO-75A: the ballots are the last round of a discussion that ends with a vote.
export const VOTE = 'vote'
export const opinionKey = (round, id) => (round === VOTE ? 'ballot-' : 'opinion-' + round + '-') + id
// Early agreement leaves nothing to vote on, so such a discussion still ends with one plan.
export const voting = (j) => !!j.discuss?.vote && j.discuss.ended !== 'agreed'
// Rule 2: one voice per model. Further seats of the same model are backup connections.
export function voicesOf(team) {
  const by = new Map()
  for (const a of team.filter((x) => x.enabled)) {
    const k = contributorIdentity(a)
    by.set(k, [...(by.get(k) || []), a.id])
  }
  return [...by].map(([model, seats], i) => ({ id: 'V' + (i + 1), model, seats }))
}
// The team may be updated while the talk is paused. A seat that got another model no
// longer speaks for this voice, otherwise one model could answer as two voices.
export const voiceSeats = (v, team) =>
  team.filter((a) => a.enabled && v.seats.includes(a.id) && contributorIdentity(a) === v.model)
// The seat to name a voice by. After a change of model only the model itself is left.
export function voiceRoute(j, id, seat) {
  const v = j.discuss.voices.find((x) => x.id === id)
  if (!v) return undefined
  const a = j.team.find((x) => x.id === (seat || v.seats[0]))
  return a && contributorIdentity(a) === v.model ? a : { model: v.model }
}
export const answered = (j, round) => j.discuss.voices.filter((v) => j.answers[opinionKey(round, v.id)])
export const absentIn = (j, round) => j.discuss.absent.filter((a) => a.round === round)
// Latest position of every voice from the rounds before `before`.
export function latest(j, before = Infinity) {
  return j.discuss.voices.flatMap((v) => {
    for (let r = Math.min(before - 1, j.discuss.rounds); r >= 1; r--) {
      const a = j.answers[opinionKey(r, v.id)]
      if (a) return [{ ...a, voice: v.id, round: r }]
    }
    return []
  })
}
// Rule 7. An older position, an objection or a newer instruction keeps the talk open.
export function agreed(j, round) {
  if (round < 2 || (j.steers?.length || 0) > (j.discuss.told[round] || 0)) return false
  const now = latest(j)
  return now.length >= 2 && now.every((a) => a.round === round && a.stance === 'agree' && !a.objections.length)
}
// The most calls this discussion can still need, without a manager handover.
export function callsLeft(j) {
  if (j.final) return 0
  const d = j.discuss
  const here = d.voices.filter((v) => voiceSeats(v, j.team).length)
  if (d.ended) {
    if (!voting(j)) return 1
    // Fewer than two ballots: the absent voices are asked again, as in round 1.
    const off = answered(j, VOTE).length < 2 ? [] : absentIn(j, VOTE)
    const open = here.filter((v) => !j.answers[opinionKey(VOTE, v.id)] && !off.some((a) => a.voice === v.id))
    return (j.answers.options ? 0 : 1) + open.length
  }
  // Rule 6: with fewer than two opinions the absent voices of round 1 are asked again.
  const again = answered(j, 1).length < 2
  let n = 1 + (d.vote ? here.length : 0)
  for (let r = 1; r <= d.rounds; r++) {
    const gone = r === 1 && again ? [] : absentIn(j, r)
    for (const v of here) if (!j.answers[opinionKey(r, v.id)] && !gone.some((a) => a.voice === v.id)) n++
  }
  return n
}
// PAO-72A rule 3: files selected for the request reach every voice in round 1, and a
// voice that opened files in an earlier round still knows them.
export function unseen(j, call) {
  if (call.round === 1) return j.context.length <= (call.omitted?.length || 0)
  for (let r = 1; r < call.round; r++) {
    const a = j.answers[opinionKey(r, call.voice)]
    if (a && !a.unread) return false
  }
  return true
}
// Rule 9: open disagreement the manager left out, in the words of the voice itself.
export function openDissent(j, disagreements) {
  const named = new Set(disagreements.flatMap((d) => d.held))
  return latest(j)
    .filter((a) => a.round > 1 && a.stance !== 'agree' && !named.has(a.voice))
    .flatMap((a) =>
      (a.objections.length ? a.objections.map((o) => o.text) : [a.summary]).map((text) => ({
        text: text.slice(0, 400),
        held: [a.voice],
        added: true,
      })),
    )
}
// PAO-75A rules 5 and 6. The app counts; no model does. A tie or no valid choice has no winner.
export function countVotes(j) {
  const ballots = j.discuss.voices.flatMap((v) => {
    const a = j.answers[opinionKey(VOTE, v.id)]
    return a ? [{ voice: v.id, agent: a.agent, choice: a.choice, why: a.answer }] : []
  })
  const counts = j.answers.options.options.map((o) => ({
    id: o.id,
    votes: ballots.filter((b) => b.choice === o.id).length,
  }))
  const top = Math.max(...counts.map((c) => c.votes))
  const first = counts.filter((c) => c.votes === top)
  return { ballots, counts, winner: top > 0 && first.length === 1 ? first[0].id : '' }
}
// One option in the shape of a plan. `f` is the final record of a discussion with a vote.
export function optionPlan(f, id) {
  const o = f.vote.options.find((x) => x.id === id)
  return (
    o && {
      summary: o.title + ': ' + o.summary,
      decisions: [{ text: o.title, why: o.summary }],
      steps: o.steps,
      risks: o.risks,
      disagreements: f.disagreements,
      questions: f.questions,
    }
  )
}
export const voteLine = (vote) =>
  vote.counts.map((c) => vote.options.find((o) => o.id === c.id).title + ' ' + c.votes).join(' · ')
export function optionsText(options) {
  return options
    .map((o, i) =>
      [
        '## ' + (i + 1) + '. ' + o.title,
        o.summary,
        o.steps.map((s, n) => n + 1 + '. **' + s.title + '** ' + s.brief).join('\n'),
        o.risks.map((r) => '- ' + tx('Risk') + ': ' + r).join('\n'),
      ]
        .filter(Boolean)
        .join('\n'),
    )
    .join('\n\n')
}
// The result of the vote for the owner: the count, every ballot, then the winning plan or,
// without a winner, all options.
export function voteText(j, f, nameOf, seatName) {
  const title = (id) => f.vote.options.find((o) => o.id === id)?.title || tx('Çekimser')
  const won = f.vote.winner && optionPlan(f, f.vote.winner)
  const gone = absentIn(j, VOTE)
  return [
    won ? say('Oylamayı kazanan: {title}', { title: title(f.vote.winner) }) : tx('Oylamada kazanan çıkmadı. Seçimi sen yap.'),
    '## ' + tx('Oylar') + '\n' + voteLine(f.vote) + '\n' +
      f.vote.ballots.map((b) => '- ' + nameOf(b.voice) + ' → ' + title(b.choice) + ': ' + b.why).join('\n'),
    gone.length ? '## ' + tx('Oy vermeyenler') + '\n' + gone.map((a) => '- ' + nameOf(a.voice) + ' · ' + a.reason).join('\n') : '',
    won ? planText(j, won, nameOf, seatName) : optionsText(f.vote.options),
  ]
    .filter(Boolean)
    .join('\n\n')
}
// The owner's version of the plan. `nameOf` gives a voice its display name, `seatName` a seat.
export function planText(j, plan, nameOf, seatName = (id) => id) {
  const part = (title, rows) => (rows.length ? '## ' + title + '\n' + rows.join('\n') : '')
  const missing = absentIn(j, j.discuss.round)
  return [
    plan.summary,
    part(
      tx('Kararlar'),
      plan.decisions.map((d) => '- ' + d.text + (d.why ? ' (' + d.why + ')' : '')),
    ),
    part(
      tx('Adımlar'),
      plan.steps.map(
        (s, i) => i + 1 + '. **' + s.title + '** ' + s.brief + (s.who ? ' (' + say('Öneri: {name}', { name: seatName(s.who) }) + ')' : ''),
      ),
    ),
    part(tx('Riskler'), plan.risks.map((r) => '- ' + r)),
    part(
      tx('Kalan görüş ayrılıkları'),
      plan.disagreements.map((d) => {
        const notes = [...d.held.map(nameOf), ...(d.added ? [tx('uygulama ekledi')] : [])]
        return '- ' + d.text + (notes.length ? ' (' + notes.join(', ') + ')' : '')
      }),
    ),
    part(tx('Sana sorular'), plan.questions.map((q) => '- ' + q)),
    part(
      tx('Katılmayanlar'),
      missing.map((a) => '- ' + nameOf(a.voice) + ' · ' + say('{n}. tur', { n: a.round }) + ' · ' + a.reason),
    ),
  ]
    .filter(Boolean)
    .join('\n\n')
}
// Changes with every plan. The owner starts exactly the plan that was shown.
export const planStamp = (j) => String(j.final.at)
// docs/karar-PAO-79A.md. The aim for the whole text, the least room the other lines
// get, and the most that steps and owner's words may take before a start is refused.
export const PLAN_BYTES = 12000
const EXTRA_BYTES = 3000
export const PLAN_LIMIT = 24000
const bytes = (s) => new TextEncoder().encode(s).length
// What a job started from this plan is told. For the models, so in English around
// the plan's own words. The steps and the owner's answers and instructions are never
// cut. When there is too much, the other lines give way and the text says so.
export function carryPlan(j, said = '', option = '') {
  const f = option ? optionPlan(j.final, option) : j.final
  const flat = (s) => String(s).replace(/\s*\n\s*/g, ' ')
  const clip = (s, n) => (s.length > n ? s.slice(0, n).trimEnd() + '…' : s)
  const part = (title, rows) => (rows.length ? [title + ':', ...rows] : [])
  const steps = part(
    'Steps',
    f.steps.map((s, i) => i + 1 + '. ' + flat(s.title) + ': ' + flat(s.brief) + (s.who ? ' [suggested seat: ' + s.who + ']' : '')),
  ).join('\n')
  const tail = [
    ...(said ? ["Owner's answers to the questions: " + said] : []),
    ...part("Owner's instructions during the discussion", (j.steers || []).map((s) => '- ' + s.text)),
  ].join('\n')
  // Letters kept of a reason, of an objection the app added and of any other line.
  let why = Infinity,
    added = Infinity,
    row = Infinity
  const left = new Map()
  const rows = (title, list, line) => part(title, list.slice(0, list.length - (left.get(title) || 0)).map((x) => '- ' + line(x)))
  const extras = () =>
    [
      ...(option ? part('Team vote', ['- ' + clip(voteLine(j.final.vote), row)]) : []),
      ...rows('Decisions', f.decisions, (d) => clip(flat(d.text), row) + (d.why && why ? ' Reason: ' + clip(flat(d.why), Math.min(why, row)) : '')),
      ...rows('Risks', f.risks, (r) => clip(flat(r), row)),
      ...rows('Open disagreements', f.disagreements, (d) => clip(flat(d.text), d.added ? Math.min(added, row) : row)),
      ...rows('Questions to the owner', f.questions, (q) => clip(flat(q), row)),
    ].join('\n')
  const fixed = bytes([steps, tail].filter(Boolean).join('\n'))
  const room = Math.max(EXTRA_BYTES, PLAN_BYTES - fixed - 2)
  let text = extras()
  const shortened = bytes(text) > room
  if (shortened) {
    const note = () => '(plan shortened: the steps above are complete' + (left.size ? '; left out: ' + [...left].map(([k, n]) => k + ' ' + n).join(', ') : '') + ')'
    const fits = () => bytes((text = [extras(), note()].filter(Boolean).join('\n'))) <= room
    const smaller = [
      () => (why = 160),
      () => (added = 160),
      () => (why = 80),
      () => (added = 100),
      () => (why = 0),
      ...[400, 250, 160, 100, 60].map((n) => () => (row = n)),
    ]
    if (!smaller.some((cut) => (cut(), fits()))) {
      // The longest list gives a line at a time, so a long one never empties the others.
      const lists = [
        ['Risks', f.risks.length],
        ['Open disagreements', f.disagreements.length],
        ['Questions to the owner', f.questions.length],
        ['Decisions', f.decisions.length],
      ]
      while (!fits()) {
        const most = lists.reduce((x, y) => (y[1] > x[1] ? y : x))
        if (!most[1]) break
        most[1]--
        left.set(most[0], (left.get(most[0]) || 0) + 1)
      }
    }
    fits()
  }
  return {
    tooLong: fixed > PLAN_LIMIT,
    shortened,
    base: {
      id: j.id,
      title: j.title,
      text: [steps, text, tail].filter(Boolean).join('\n'),
      steps: f.steps.map(({ title, brief, who }) => ({ title, brief, who })),
    },
  }
}
export const basePlan = (j, said, option) => carryPlan(j, said, option).base
