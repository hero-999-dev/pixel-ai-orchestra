import { labels } from './i18n.mjs'
import { ULTRACODE, ULTRA_READ_ARGS } from './ultracode.mjs'

// How far a CLI worker may reach into the project. 'answer' is the original
// behaviour: an empty single-use staging folder and no tools.
export const REACHES = ['answer', 'read', 'full']
export const reachOf = (value) => (REACHES.includes(value) ? value : 'answer')
export const reachNames = labels({ answer: 'Yalnız yanıt', read: 'Projeyi okur', full: 'Tam erişim' })
export const reachReasons = labels({
  demo: 'prova',
  project: 'proje klasörü yok',
  cli: 'CLI bu düzeyi desteklemiyor',
  api: 'API bağlantısı dosya okuyamaz',
  quality: 'kalite denetimi yalnız okur',
  lead: 'lider yalnız karar verir',
  writer: 'projede başka bir yazar çalışıyor',
  fits: 'denetlenecek dosyalar isteğe tam sığdı',
  delivery: 'yanıtta teslim istendi',
  discuss: 'tartışma yalnız okur',
})
// Browser-safe: the renderer imports the labels above.
const join = (dir, name, windows) => dir.replace(/[\\/]+$/, '') + (windows ? '\\' : '/') + name
const rank = (level) => REACHES.indexOf(reachOf(level))

// Highest level per CLI, each flag checked against --help of the installed CLI
// (codex-cli 0.157.1, Claude Code 2.1.353, agy 1.6.1, Cursor agent 2026.09.26,
// vibe 3.1.4, grok 1.0.116, unified Grok/Cursor CLI 2.0.25). A pool without a verified flag stays one level lower.
export const reachSupport = Object.freeze({
  codex: 'full',
  claude: 'full',
  google: 'full',
  cursor: 'full',
  mistral: 'full',
  grok: 'full',
})

// Decide the level a turn actually runs at. Never raises the requested level.
// docs/karar-PAO-30A.md rule 3: `fits` is known for an audit. Everything in the
// request -> answer; something missing -> read, unless the owner limited the
// seat to answer: that permission is never widened.
// docs/karar-PAO-43A.md rule 2: `delivery` is the owner's choice "do not write to the
// project". Nobody writes then; the mistral pool also works without tools, because
// it spends most of its tokens on trying the work out step by step.
export function reachLevel(pool, requested, { root, demo = false, stage, fits, delivery } = {}) {
  const want = reachOf(requested)
  let used = want,
    reason = ''
  const cap = (level, why) => {
    if (rank(level) >= rank(used)) return
    used = level
    reason = why
  }
  if (want === 'answer') return { requested: want, used, why: '' }
  if (stage === 'quality' && fits === true) cap('answer', 'fits')
  if (stage === 'lead') cap('answer', 'lead')
  if (demo) cap('answer', 'demo')
  if (!root) cap('answer', 'project')
  cap(reachSupport[pool] || 'answer', reachSupport[pool] ? 'cli' : 'api')
  // An auditor inspects the delivery. It must not change what it audits.
  if (stage === 'quality') cap('read', 'quality')
  if (DISCUSSING.includes(stage)) cap('read', 'discuss')
  if (delivery === true) cap(pool === 'mistral' ? 'answer' : 'read', 'delivery')
  return { requested: want, used, why: reason }
}

// Process arguments for read and full. Pure: callers write brief.md and the
// photo files first and pass their paths. User text never becomes an
// argument; it goes through stdin or the staging brief.md file.
//   cwd: the process working directory, input: how stdin is filled.
// Vibe selects a model by its alias, which carries no patch number
// (mistral-large-4-0), while the roster keeps the full id (mistral-large-4-0-3).
export function cliModel(a) {
  const model = String(a?.model || '')
  return a?.pool === 'mistral' ? model.replace(/^(mistral-large-\d+-\d+)-\d+$/, '$1') : model
}
export function reachArgs(a, level, { root, staging, incremental = false, windows = false, images = [], photos = 0, effort, stage, unified = false } = {}) {
  const used = reachOf(level)
  if (used === 'answer') return null
  if (typeof root !== 'string' || !root || typeof staging !== 'string' || !staging) return null
  const full = used === 'full'
  const model = a.model ? ['--model', cliModel(a)] : []
  if (a.pool === 'codex')
    return {
      cwd: staging,
      input: 'text',
      args: [
        'exec',
        '--json',
        '--skip-git-repo-check',
        '--ephemeral',
        '--sandbox',
        full ? 'workspace-write' : 'read-only',
        '--cd',
        root,
        ...model,
        ...(effort ? ['-c', 'model_reasoning_effort=' + JSON.stringify(effort)] : []),
        '--output-last-message',
        join(staging, 'answer.txt', windows),
        ...images.flatMap((f) => ['--image', f]),
        '-',
      ],
    }
  if (a.pool === 'claude') {
    const reading = !full && effort === ULTRACODE
    const args = [
      '-p',
      '--tools',
      full ? 'default' : 'Read,Grep,Glob' + (reading ? ',Workflow' : ''),
      ...(reading ? ULTRA_READ_ARGS : []),
      ...(full ? ['--permission-mode', 'bypassPermissions'] : []),
      '--disable-slash-commands',
      '--strict-mcp-config',
      '--no-session-persistence',
      ...model,
      ...(effort ? ['--effort', effort] : []),
    ]
    if (incremental || photos) {
      args.push('--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose')
      if (incremental) args.push('--include-partial-messages')
      return { cwd: root, input: 'claude-json', args }
    }
    args.push('--output-format', 'json')
    return { cwd: root, input: 'text', args }
  }
  if (a.pool === 'google')
    return {
      cwd: root,
      input: 'google-json',
      args: [
        '--mode',
        full ? 'auto' : 'plan',
        '--sandbox',
        '--disable-slash-commands',
        '--input-format',
        'stream-json',
        '--output-format',
        'stream-json',
        ...model,
      ],
    }
  if (a.pool === 'cursor' && unified)
    return {
      cwd: staging,
      input: 'brief',
      args: [
        '--cwd',
        root,
        '--prompt-file',
        join(staging, 'brief.md', windows),
        '--permission-mode',
        full ? 'bypassPermissions' : 'plan',
        '--no-memory',
        '--disable-web-search',
        '--no-subagents',
        ...(full ? [] : ['--tools', 'Read,Grep,Glob']),
        '--output-format',
        ...(incremental ? ['stream-json', '--include-partial-messages'] : ['json']),
        ...model,
      ],
    }
  if (a.pool === 'cursor')
    return {
      cwd: root,
      input: 'text',
      args: [
        '--workspace',
        root,
        '--trust',
        '--print',
        ...(full ? ['--force'] : ['--mode', 'ask']),
        // The native Windows launcher rejects Cursor's macOS/Linux sandbox.
        ...(windows ? [] : ['--sandbox', 'enabled']),
        '--skip-worktree-setup',
        '--output-format',
        ...(incremental ? ['stream-json', '--stream-partial-output'] : ['json']),
        ...model,
      ],
    }
  if (a.pool === 'mistral')
    return {
      cwd: staging,
      input: 'brief',
      args: [
        '--workdir',
        root,
        '--trust',
        '--prompt-file',
        join(staging, 'brief.md', windows),
        '--output',
        'text',
        '--output-dir',
        join(staging, 'meter', windows),
        '--max-turns',
        // PAO-30A rule 4: an audit that reads the project gets at most 4 turns.
        // A discussion needs more: at 4 a voice spent them all on reading and lost its answer (PAO-72A).
        full ? '40' : stage === 'quality' ? '4' : String(READ_TURNS),
        ...(full ? ['--approval-policy', 'auto-approve'] : ['--enabled-tools', 'read_file', '--approval-policy', 'ask']),
        ...(effort ? ['--thinking', effort] : []),
        ...model,
      ],
    }
  if (a.pool === 'grok')
    return {
      cwd: staging,
      input: 'brief',
      args: [
        '--cwd',
        root,
        '--prompt-file',
        join(staging, 'brief.md', windows),
        '--permission-mode',
        full ? 'bypassPermissions' : 'plan',
        '--disable-web-search',
        '--no-subagents',
        ...(full ? [] : ['--tools', 'Read']),
        '--output-format',
        'json',
        ...model,
      ],
    }
  return null
}

// The shared protocol forbids tools. At read and full the worker gets the
// project folder, so the closing rule changes. 'answer' keeps the text as it is.
const lines = {
  read: 'Your working folder is the project. You may read its files with read-only tools. No shell, network or file writes. Never open secrets, keys or credentials.',
  full: 'Your working folder is the project. The owner allowed you to edit its files and run commands there, never outside it. Never open secrets, keys or credentials. Every file you change is recorded and can be undone. Describe what you changed in the JSON answer; do not repeat changed files in it.',
}
// Codex has no reading tool: it opens files with shell commands, and its sandbox stops
// writes and network. "No shell" kept it from reading anything (PAO-72A).
const codexRead =
  'Your working folder is the project. You may read files inside it with read-only shell commands, never files outside it. The sandbox stops writes and network. Never open secrets, keys or credentials.'
// Turns of a reading Vibe call. The model is told, so it keeps one for its answer.
export const READ_TURNS = 12
const DISCUSSING = ['opinion', 'joint', 'options', 'ballot']
const look = (stage, pool) =>
  (stage === 'opinion'
    ? '\nBefore you judge, open the files the request is about and base what you say on them, with file and line. If you opened none, say so in the answer.'
    : '') +
  (pool === 'mistral'
    ? '\nYou have at most ' + READ_TURNS + ' turns in all. Read several files in one turn and give your answer by turn ' + (READ_TURNS - 2) + '; without it everything you read is lost.'
    : '')
export function reachBrief(text, level, { stage, pool } = {}) {
  const used = reachOf(level)
  if (used === 'answer' || typeof text !== 'string') return text
  return (
    text
      .replaceAll('No shell, tools, network or file writes.', '')
      .replaceAll('No tool use, new files or private reasoning.', 'No new files or private reasoning.')
      .replaceAll(' Do not edit files.', '')
      // The chat brief forbids commands and edits; at full that is no longer true.
      .replaceAll(' Do not execute commands or change files.', used === 'full' ? '' : ' Do not execute commands or change files.') +
    '\nACCESS ' +
    (used === 'read' && pool === 'codex' ? codexRead : lines[used]) +
    (DISCUSSING.includes(stage) ? look(stage, pool) : '')
  )
}

// One writer per project folder at a time inside this process.
const writers = new Map()
const lockKey = (root) =>
  globalThis.process?.platform === 'win32' ? String(root).replace(/[\\/]+$/, '').toLowerCase() : String(root)
export function takeWriter(root, owner) {
  const key = lockKey(root)
  if (writers.has(key)) return null
  const token = { owner }
  writers.set(key, token)
  return () => {
    if (writers.get(key) === token) writers.delete(key)
  }
}
export const writerOf = (root) => writers.get(lockKey(root))?.owner ?? null
