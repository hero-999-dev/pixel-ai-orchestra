// docs/karar-PAO-70A.md. Ultracode is a thinking level of the Claude CLI: XHigh
// plus workflows, in which Claude runs its own sub-agents. Browser-safe, no I/O.
import { tx } from './i18n.mjs'

export const ULTRACODE = 'ultracode'
// What the app asks for instead when workflows are impossible (owner, PAO-78A).
export const ULTRA_FALLBACK = 'medium'
// What the CLI itself ran when it was asked for Ultracode but offered no workflow tool.
export const ULTRA_BASE = 'xhigh'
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
// docs/karar-PAO-77A.md: a call that only reads is shorter than coding work.
export const ULTRA_READ_LIMIT = 20 * 60 * 1000
export const ultraLimit = (reach) => (reach === 'full' ? ULTRA_LIMIT : ULTRA_READ_LIMIT)
export const ultraEnv = (reach) =>
  reach === 'full' ? ULTRA_ENV : { ...ULTRA_ENV, CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: String(15 * 60 * 1000) }
// Sub-agents get only the reading tools of the call. A worktree is the one thing an
// agent could still create in the project, so this hook refuses it. Hooks of other
// settings files run beside it: lib/claude-hooks.mjs looks at them first.
export const ULTRA_READ_ARGS = Object.freeze([
  '--allowedTools',
  'Workflow',
  '--settings',
  JSON.stringify({
    hooks: { WorktreeCreate: [{ hooks: [{ type: 'command', command: 'exit 1' }] }] },
  }),
])
export const ULTRA_READ_BRIEF =
  'Workflows are available for this task. Use one only if the reading splits into parts worth doing in parallel; do a small task directly. Agents can only read this project folder. Nobody can change a file, run a command or use worktree isolation. Wait until every agent has finished and check their findings yourself. Your last message must contain only the answer in the format asked for above.'
export const ultraBrief = (reach) => (reach === 'full' ? ULTRA_BRIEF : ULTRA_READ_BRIEF)
export const ULTRA_BRIEF =
  'Workflows are available for this task. Use one only if the work splits into parts worth doing in parallel; do a small task directly. Agents may work only in this project folder and must not edit the same file at the same time. Do not create worktrees, branches or commits. Wait until every agent has finished and check the combined result yourself. Your last message must contain only the answer in the format asked for above.'

// Why a call at this level cannot use workflows; '' when it can.
// `guarded`: the worktree guard of a reading call holds here.
export function ultraBlock({ used, readOnly, short, guarded, capabilities }) {
  if (!hasUltracode(capabilities)) return 'cli'
  if (used !== 'read' && used !== 'full') return 'reach'
  if (short) return 'short'
  if (used === 'read') return guarded ? '' : 'hooks'
  return readOnly ? 'request' : ''
}
export const isUltra = (agent) => agent?.pool === 'claude' && agent.effort === ULTRACODE
export const ultraNote = (why) =>
  tx('Düşünme düzeyi') +
  ' · Ultracode → ' +
  (why === 'tool' ? 'XHigh' : 'Medium') +
  ' · ' +
  {
    cli: tx('Kurulu Claude Code sürümünde Ultracode yok.'),
    reach: tx('Bu adımda proje klasörü okunamıyor.'),
    short: tx('Bu kısa adımda Ultracode açılmaz.'),
    hooks: tx('Claude Code kanca ayarları alt ajanların yalnız okumasını güvenceye almıyor.'),
    request: tx('İstek dosya değiştirmiyor.'),
    tool: tx('Claude bu çağrıda alt ajan aracını sunmadı.'),
  }[why]
