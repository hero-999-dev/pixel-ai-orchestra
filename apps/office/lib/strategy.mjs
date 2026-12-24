// GLM 5.3 through Mistral Vibe, Akilli-Ofis. An explicit scope can
// choose a smaller team, but cannot remove a required second pair of eyes.
const LEVELS = ['solo', 'pair', 'squad', 'crew']
// Only the directives returned by teamIntent are valid overrides. A pair
// is a base level or a review floor, never a free-form instruction that
// could silently reduce a multi-branch job without the user's direction.
const DIRECTIVES = ['solo', 'squad', 'crew']

function isLevel(value) {
  return LEVELS.includes(value)
}

export function teamScope(base, intent, guarded) {
  if (!isLevel(base)) return 'pair'
  const result = DIRECTIVES.includes(intent) ? intent : base
  if (guarded === true && result === 'solo') return 'pair'
  return result
}
