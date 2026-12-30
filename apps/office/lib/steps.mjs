// docs/karar-PAO-80A.md: the numbered steps under the office. Pure: it reads the job,
// so a step is only named when this job really has it.
import { titles } from './catalog.mjs'
import { countLabel, tx } from './i18n.mjs'

const at = {
  reply: 'review',
  repair: 'final',
  options: 'ballot',
}
function idsOf(j) {
  if (j.discuss)
    return ['opinion', ...(j.discuss.rounds > 1 ? ['talk'] : []), j.discuss.vote && j.discuss.ended !== 'agreed' ? 'ballot' : 'joint', 'approve']
  const single = j.rules.pair || j.smart?.kind === 'solo'
  const checked = (j.rules.quality || j.qualityPending || j.answers?.quality || j.quality) && !j.checks?.skippedQuality
  return [
    ...(single
      ? []
      : [
          'plan',
          'branch',
          ...(j.rules.rounds > 0 && j.rules.reviewers > 0 ? ['review'] : []),
          ...(j.rules.reviewers > 0 && j.smart?.kind !== 'squad' ? ['vote'] : []),
        ]),
    'final',
    ...(checked ? ['quality'] : []),
    'approve',
  ]
}
const nameOf = (id, j) =>
  ({
    talk: () => tx('Tartışma'),
    opinion: () => tx('Görüşler'),
    ballot: () => titles.vote,
    approve: () => tx('Senin onayın'),
    branch: () => countLabel(j.parts?.length || j.rules.parts, 'iş kolu', 'branch', 'branches'),
  })[id]?.() || titles[id]

export function jobSteps(j) {
  if (!j || j.direct) return []
  const ids = idsOf(j)
  let now
  if (j.status === 'done') now = ids.length
  else if (j.status === 'review') now = ids.length - 1
  else {
    let id = at[j.stage] ?? j.stage
    // An audit fix follows the audit; an instruction may be carried out before it.
    if (id === 'fix') id = j.quality && ids.includes('quality') ? 'quality' : 'final'
    if (id === 'opinion' && j.discuss?.round > 1) id = 'talk'
    now = Math.max(0, ids.indexOf(id))
  }
  return ids.map((id, i) => ({
    id,
    label: nameOf(id, j),
    state: i < now ? 'done' : i === now ? 'now' : 'next',
  }))
}
