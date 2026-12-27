// docs/karar-PAO-70A.md. Ultracode is a thinking level of the Claude CLI: XHigh
// plus workflows, in which Claude runs its own sub-agents. Browser-safe, no I/O.
import { tx } from './i18n.mjs'

export const ULTRACODE = 'ultracode'
// What the CLI runs instead when workflows are impossible.
export const ULTRA_FALLBACK = 'xhigh'
// Beside the Codex levels, under a key that can never be a model id.
const CLAUDE = '@claude'
export const hasUltracode = (capabilities) => capabilities?.[CLAUDE]?.ultracode === true
export function withUltracode(capabilities = {}, supported) {
  if (hasUltracode(capabilities) === !!supported) return capabilities
  const { [CLAUDE]: _, ...rest } = capabilities
  return supported ? { ...rest, [CLAUDE]: { ultracode: true } } : rest
}

export const ULTRA_LIMIT = 60 * 60 * 1000
// The CLI stops waiting for its agents before the app stops the CLI.
export const ULTRA_ENV = Object.freeze({
  CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: String(45 * 60 * 1000),
  CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS: '4',
})
export const ULTRA_BRIEF =
  'Workflows are available for this task. Use one only if the work splits into parts worth doing in parallel; do a small task directly. Agents may work only in this project folder and must not edit the same file at the same time. Do not create worktrees, branches or commits. Wait until every agent has finished and check the combined result yourself. Your last message must contain only the answer in the format asked for above.'

// Why a call at this level cannot use workflows; '' when it can.
export function ultraBlock({ used, readOnly, capabilities }) {
  if (!hasUltracode(capabilities)) return 'cli'
  if (used !== 'full') return 'reach'
  return readOnly ? 'request' : ''
}
export const isUltra = (agent) => agent?.pool === 'claude' && agent.effort === ULTRACODE
export const ultraNote = (why) =>
  tx('Düşünme düzeyi') +
  ' · Ultracode → XHigh · ' +
  {
    cli: tx('Kurulu Claude Code sürümünde Ultracode yok.'),
    reach: tx('Bu adımda tam erişim yok.'),
    request: tx('İstek dosya değiştirmiyor.'),
    tool: tx('Claude bu çağrıda alt ajan aracını sunmadı.'),
  }[why]
