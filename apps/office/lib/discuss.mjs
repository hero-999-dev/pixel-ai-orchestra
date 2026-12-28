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
export const PLAN_BYTES = 8000
const bytes = (s) => new TextEncoder().encode(s).length
// What a job started from this plan is told. For the models, so in English around
// the plan's own words. The owner's answers and instructions are never cut.
export function basePlan(j, said = '', option = '') {
  const f = option ? optionPlan(j.final, option) : j.final
  const part = (title, rows) => (rows.length ? [title + ':', ...rows] : [])
  const flat = (s) => String(s).replace(/\s*\n\s*/g, ' ')
  const clip = (s, n) => (s.length > n ? s.slice(0, n).trimEnd() + '…' : s)
  // `brief` and `row` are the letters a step and any other line may keep.
  const body = (brief, row, sections) =>
    [
      ...part(
        'Steps',
        f.steps.map((s, i) => i + 1 + '. ' + clip(flat(s.title), row) + ': ' + clip(flat(s.brief), brief) + (s.who ? ' [suggested seat: ' + s.who + ']' : '')),
      ),
      ...sections.flatMap(([title, rows]) => part(title, rows.map((r) => '- ' + clip(r, row)))),
    ].join('\n')
  const sections = [
    ...(option ? [['Team vote', [voteLine(j.final.vote)]]] : []),
    ['Decisions', f.decisions.map((d) => flat(d.text) + (d.why ? ' Reason: ' + flat(d.why) : ''))],
    ['Risks', f.risks.map(flat)],
    ['Open disagreements', f.disagreements.map((d) => flat(d.text))],
    ['Questions to the owner', f.questions.map(flat)],
  ]
  const tail = [
    ...(said ? ["Owner's answers to the questions: " + said] : []),
    ...part("Owner's instructions during the discussion", (j.steers || []).map((s) => '- ' + s.text)),
  ].join('\n')
  // Long owner texts leave the plan itself a fixed smaller room instead of none.
  const room = Math.max(3000, PLAN_BYTES - (tail ? bytes(tail) + 1 : 0))
  let text = body(Infinity, Infinity, sections)
  if (bytes(text) > room) {
    // Long briefs give way first, then long lines. Every step stays, and so does each
    // section as long as it fits; what is left out is named for the next team.
    const left = new Map()
    const cut = () => '(plan shortened' + (left.size ? '; left out: ' + [...left].map(([k, n]) => k + ' ' + n).join(', ') : '') + ')'
    let brief = Infinity,
      row = Infinity
    const fits = () => bytes((text = body(brief, row, sections) + '\n' + cut())) <= room
    // Objections the app added give way before the steps do.
    const open = sections.find(([title]) => title === 'Open disagreements')
    for (const n of [160, 100])
      if (!fits()) open[1] = f.disagreements.map((d) => clip(flat(d.text), d.added ? n : Infinity))
    const sizes = [
      [Infinity, Infinity],
      ...[900, 600, 400, 300, 200, 120].map((n) => [n, Infinity]),
      ...[400, 250, 160, 100, 60].map((n) => [60, n]),
      [30, 60],
    ]
    if (!sizes.some((size) => (([brief, row] = size), fits())))
      for (const title of ['Risks', 'Decisions', 'Questions to the owner', 'Open disagreements']) {
        const rows = sections.find(([name]) => name === title)[1]
        while (rows.length && !fits()) {
          rows.pop()
          left.set(title, (left.get(title) || 0) + 1)
        }
      }
    fits()
  }
  return {
    id: j.id,
    title: j.title,
    text: [text, tail].filter(Boolean).join('\n'),
    steps: f.steps.map(({ title, brief, who }) => ({ title, brief, who })),
  }
}
