import { tx } from './i18n.mjs'
import { readMeter, combineMeters, runMeter } from './meter.mjs'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'
import { providers, caps, levelsFor } from './catalog.mjs'
import { ULTRACODE, ultraEnv, ULTRA_BASE, ULTRA_FALLBACK, isUltra } from './ultracode.mjs'
import { EFFORTS } from './model-labels.mjs'
import { OfficeError } from './capacity.mjs'
import { failureText } from './failure-text.mjs'
const win = process.platform === 'win32'
export const cancelled = () => new OfficeError('cancelled', tx('İş durduruldu.'))
export function check(signal) {
  if (signal?.aborted) throw cancelled()
}
let storeRuntime
// The signed Windows app and an older PATH installation can see different catalogues.
// Only accept the exact Microsoft Store package under the protected install directory.
export function isStoreRuntime(bin, root) {
  if (!bin || !root || !path.win32.isAbsolute(bin) || !path.win32.isAbsolute(root)) return false
  const rel = path.win32.relative(path.win32.join(root, 'WindowsApps'), bin)
  return /^OpenAI\.Codex_\d+(?:\.\d+){3}_(?:x64|arm64)__2p2nqsd0c76g0\\app\\resources\\codex\.exe$/i.test(rel)
}
function desktopCodex() {
  if (!win) return null
  if (storeRuntime && fs.existsSync(storeRuntime)) return storeRuntime
  if (storeRuntime) retryStoreAfter = 0
  const root = process.env.ProgramW6432 || process.env.ProgramFiles
  const paths = (process.env.PATH || '')
    .split(path.delimiter)
    .map((s) => path.join(s.replace(/^"|"$/g, ''), 'codex.exe'))
  const valid = (bin) => isStoreRuntime(bin, root) && fs.existsSync(bin)
  storeRuntime = [process.env.CODEX_APP_RUNTIME_CLI_PATH, ...paths].find(valid) || null
  return storeRuntime
}

// Discovery can take several seconds after sign-in. Never freeze Electron
// or cache a transient timeout as proof that the Store app is absent.
let pendingStore,
  retryStoreAfter = 0
export async function probeStore(probe, system, root, exists = fs.existsSync) {
  if (!system || !root) return null
  const shell = path.win32.join(system, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  try {
    const r = await probe(
      shell,
      [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '(Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1 -ExpandProperty InstallLocation)',
      ],
      { cwd: os.tmpdir(), maxBytes: 16384, timeout: 45000 },
    )
    if (r.code !== 0 || !r.stdout.trim() || /[\r\n\x00]/.test(r.stdout.trim())) return null
    const bin = path.win32.join(r.stdout.trim(), 'app', 'resources', 'codex.exe')
    return isStoreRuntime(bin, root) && exists(bin) ? bin : null
  } catch {
    return null
  }
}
export async function resolveCodex(signal) {
  check(signal)
  if (win && !desktopCodex() && Date.now() >= retryStoreAfter) {
    pendingStore ??= probeStore(
      runProcess,
      process.env.SystemRoot,
      process.env.ProgramW6432 || process.env.ProgramFiles,
    )
      .then((bin) => {
        if (bin) storeRuntime = bin
        else retryStoreAfter = Date.now() + 60000
      })
      .finally(() => {
        pendingStore = null
      })
    await pendingStore
    check(signal)
  }
  return which('codex')
}
// A relocated Windows profile can leave two working Cursor launchers in
// PATH. Prefer the newer complete distribution, pairing node and JS from
// the same release. A separate Grok installation also ships "agent.exe".
export function cursorRuntime(dirs) {
  let best,
    rank = 0
  const seen = new Set()
  for (const dir of dirs) {
    const root = dir.replace(/^"|"$/g, '')
    if (
      !root ||
      !path.isAbsolute(root) ||
      /[\\/]\.grok[\\/]/i.test(root) ||
      path.basename(root).toLowerCase() !== 'cursor-agent'
    )
      continue
    try {
      if (
        !fs.statSync(path.join(root, 'agent.cmd')).isFile() ||
        !fs.statSync(path.join(root, 'cursor-agent.cmd')).isFile()
      )
        continue
      const versions = fs.realpathSync.native(path.join(root, 'versions'))
      if (seen.has(versions)) continue
      seen.add(versions)
      for (const d of fs.readdirSync(versions, { withFileTypes: true })) {
        if (!d.isDirectory()) continue
        const m = /^(\d{4})\.(\d{1,2})\.(\d{1,2})(?:-(\d{2})-(\d{2})-(\d{2}))?-[a-f0-9]{6,40}$/i.exec(d.name)
        if (!m) continue
        const [, year, month, day, hour = 0, min = 0, sec = 0] = m
        const stamp = Date.UTC(+year, +month - 1, +day, +hour, +min, +sec)
        const date = new Date(stamp)
        if (
          stamp <= rank ||
          date.getUTCMonth() !== +month - 1 ||
          date.getUTCDate() !== +day ||
          +hour > 23 ||
          +min > 59 ||
          +sec > 59
        )
          continue
        const bin = path.join(versions, d.name, 'node.exe')
        const lib = path.join(versions, d.name, 'index.js')
        if (![bin, lib].every((p) => fs.lstatSync(p, { throwIfNoEntry: false })?.isFile())) continue
        best = { bin, baseArgs: [lib] }
        rank = stamp
      }
    } catch {
      /* A missing or unreadable installation cannot shadow another one. */
    }
  }
  return best || null
}
// Since December 2026 the Grok and Cursor CLIs are one program, signed in to
// the Cursor account. The public Grok CLI also ships "agent"; only the unified
// build has "agent-host" beside it. docs/karar-PAO-41A.md
export function unifiedRuntime(dirs, windows = win) {
  const ext = windows ? '.exe' : ''
  const file = (p) => {
    try {
      return fs.statSync(p).isFile()
    } catch {
      return false
    }
  }
  for (const dir of dirs) {
    const root = dir.replace(/^"|"$/g, '')
    if (!root || !path.isAbsolute(root)) continue
    const bin = path.join(root, 'grok' + ext)
    if (!file(bin)) continue
    // A link on PATH may point into the real installation folder.
    const homes = [root]
    try {
      homes.push(path.dirname(fs.realpathSync(bin)))
    } catch {}
    if (homes.some((h) => file(path.join(h, 'agent-host' + ext)))) return { bin, baseArgs: [], unified: true }
  }
  return null
}
// The separate Cursor CLI. Other vendors also ship an "agent", so the
// cursor-agent name beside it is required on every platform. A folder that
// holds the unified program belongs to unifiedRuntime.
export function separateCursor(dirs, windows = win) {
  const ext = windows ? '.exe' : ''
  for (const dir of dirs) {
    const root = dir.replace(/^"|"$/g, '')
    if (!root || !path.isAbsolute(root) || /\.grok[\\/]bin/i.test(root)) continue
    const own = path.join(root, 'cursor-agent' + ext)
    const bin = windows ? path.join(root, 'agent.exe') : own
    try {
      if (![own, bin].every((p) => fs.statSync(p).isFile())) continue
      const homes = [root, ...[own, bin].map((p) => path.dirname(fs.realpathSync(p)))]
      if (homes.some((h) => /\.grok[\\/]bin/i.test(h) || fs.existsSync(path.join(h, 'agent-host' + ext)))) continue
      return { bin, baseArgs: [] }
    } catch {
      /* Not in this folder. */
    }
  }
  return null
}
export function which(name) {
  if (name === 'codex') {
    const bin = desktopCodex()
    if (bin) return { bin, baseArgs: [] }
  }
  const dirs = (process.env.PATH || '').split(path.delimiter)
  // docs/karar-PAO-73A.md: the folders its own installer uses, for an app started before
  // PATH knew them.
  if (name === 'agy')
    dirs.push(
      process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'agy', 'bin') : '',
      path.join(os.homedir(), '.local', 'bin'),
    )
  if (name === 'agent') return (win && cursorRuntime(dirs)) || separateCursor(dirs) || unifiedRuntime(dirs)
  const filename = win ? name + '.exe' : name
  for (const dir of dirs) {
    const base = dir.replace(/^"|"$/g, '')
    if (!base || !path.isAbsolute(base)) continue
    const p = path.join(base, filename)
    if (fs.existsSync(p)) return { bin: p, baseArgs: [] }
  }
  return null
}
const codexHome = () => process.env.CODEX_HOME || path.join(os.homedir(), '.codex')
export function configuredLevel(home = codexHome()) {
  try {
    const config = fs.readFileSync(path.join(home, 'config.toml'), 'utf8').split(/^\s*\[/m, 1)[0]
    const value = /^\s*model_reasoning_effort\s*=\s*['"]([a-z]+)['"]\s*(?:#.*)?$/m.exec(config)?.[1]
    return EFFORTS.includes(value) ? value : ''
  } catch {
    return ''
  }
}
export function codexCatalog(data, preferred = '') {
  const models = [],
    capabilities = {}
  for (const row of Array.isArray(data?.models) ? data.models : []) {
    if (
      !/^gpt-[a-zA-Z0-9.-]{1,48}$/.test(row?.slug) ||
      models.includes(row.slug) ||
      row.visibility === 'hide' ||
      row.supported_in_api === false
    )
      continue
    const options = EFFORTS.filter(
      (e) =>
        Array.isArray(row.supported_reasoning_levels) &&
        row.supported_reasoning_levels.some((v) => v?.effort === e),
    )
    capabilities[row.slug] = {
      options,
      default: options.includes(preferred)
        ? preferred
        : options.includes(row.default_reasoning_level)
          ? row.default_reasoning_level
          : '',
    }
    models.push(row.slug)
    if (models.length === 200) break
  }
  return { models, capabilities }
}
export function localCatalog(home = codexHome()) {
  for (const name of ['models_cache.json', 'models_cache.codex_work_desktop.json']) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(home, name), 'utf8'))
      const catalog = codexCatalog(data, configuredLevel(home))
      if (catalog.models.length) return catalog
    } catch {}
  }
  return { models: [], capabilities: {} }
}
export const localModels = () => localCatalog().models
export async function activeCodexModels(signal, probe = runProcess, spec) {
  if (spec === undefined) spec = await resolveCodex(signal)
  if (!spec) return null
  try {
    const res = await probe(spec.bin, [...spec.baseArgs, 'debug', 'models'], {
      signal,
      cwd: os.tmpdir(),
      maxBytes: 4000000,
      timeout: 35000,
    })
    if (res.code !== 0) return null
    const info = codexCatalog(JSON.parse(res.stdout), configuredLevel())
    return info.models.length ? info : null
  } catch {
    return null
  }
}
// docs/karar-PAO-70A.md rule 1. Does the installed Claude CLI know the level?
// Its help text does not list it. Without any input the CLI checks the level and
// then stops for want of a prompt, so no model can be reached. The arguments hold
// no prompt and stdin is always empty.
export const ULTRACODE_PROBE = Object.freeze([
  '-p',
  '--effort',
  ULTRACODE,
  '--no-session-persistence',
  '--disable-slash-commands',
  '--strict-mcp-config',
  '--setting-sources',
  '',
])
// Changes when the program file does.
export function claudeStamp(spec = which('claude')) {
  try {
    return spec ? stampOf(spec.bin) : ''
  } catch {
    return ''
  }
}
export async function claudeUltracode(signal, probe = runProcess, spec = which('claude')) {
  if (!spec) return 'unknown'
  try {
    const r = await probe(spec.bin, [...spec.baseArgs, ...ULTRACODE_PROBE], {
      signal,
      input: '',
      cwd: os.tmpdir(),
      timeout: 20000,
      maxBytes: 100000,
    })
    const said = (r.stdout || '') + '\n' + (r.stderr || '')
    if (/Unknown --effort value/i.test(said)) return 'no'
    return r.code !== 0 && /Input must be provided/i.test(said) ? 'yes' : 'unknown'
  } catch {
    return 'unknown'
  }
}
export function availability(secret) {
  const result = {}
  for (const [key, p] of Object.entries(providers)) {
    const auth = p.key && !!secret(key)
    result[key] = { ready: p.cli ? !!which(p.cli) : auth, kind: p.cli ? 'cli' : p.plan ? 'plan' : 'api' }
  }
  return result
}
// docs/karar-PAO-45A.md rule 3e: which limits does this copy of vibe know? Asked
// outside any job and kept per program file. No answer means no limits.
const vibeProbes = new Map(),
  vibeTries = new Map()
const stampOf = (bin) => {
  const s = fs.statSync(bin)
  return [bin, s.size, s.mtimeMs].join('|')
}
export function vibeFlags(spec = which('vibe')) {
  try {
    return (spec && vibeProbes.get(stampOf(spec.bin))) || null
  } catch {
    return null
  }
}
export async function probeVibe(probe = runProcess, spec = which('vibe')) {
  try {
    if (!spec || vibeFlags(spec)) return
    const stamp = stampOf(spec.bin),
      tries = vibeTries.get(stamp) || 0
    // The office refreshes every minute. A copy that never answers is left alone.
    if (tries >= 3) return
    vibeTries.set(stamp, tries + 1)
    const r = await probe(spec.bin, [...spec.baseArgs, '--help'], { cwd: os.tmpdir(), timeout: 10000 })
    if (r.code !== 0) return
    vibeProbes.set(stamp, {
      tokens: /--max-tokens(?![\w-])/.test(r.stdout),
      time: /--time-limit(?![\w-])/.test(r.stdout),
    })
  } catch {}
}
// A dead process may have given its number to another one: never signal it.
const alive = (child) => !!child.pid && child.exitCode === null && child.signalCode === null
export function killTree(child) {
  if (!alive(child)) return
  if (win) {
    const killer = spawn(
      path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'),
      ['/pid', String(child.pid), '/T', '/F'],
      { windowsHide: true, stdio: 'ignore' },
    )
    killer.once('error', () => {
      try {
        child.kill()
      } catch {}
    })
  } else {
    try {
      process.kill(-child.pid, 'SIGTERM')
    } catch {
      child.kill()
    }
  }
}
export function publicEnv() {
  const env = { ...process.env }
  for (const name of Object.keys(env))
    if (
      /(?:^CODEX_(?!HOME$)|KEY|TOKEN|PASSWORD|SECRET|ELECTRON_RUN_AS_NODE|NODE_OPTIONS|AWS_|AZURE_|COOKIE|BEARER|AUTH_TOKEN|_API_BASE|_BASE_URL|_CREDENTIALS|_ENDPOINT|USE_BEDROCK|USE_VERTEX)/i.test(
        name,
      )
    )
      delete env[name]
  return {
    ...env,
    NO_COLOR: '1',
    DISABLE_TELEMETRY: '1',
    DISABLE_AUTOUPDATER: '1',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    PYTHONUTF8: '1',
  }
}
const TURN_LIMIT = 15 * 60 * 1000
export async function runProcess(
  bin,
  args,
  {
    cwd,
    signal,
    input = '',
    timeout = TURN_LIMIT,
    grace = 5000,
    maxBytes = 3000000,
    env = publicEnv(),
    progress,
    reader,
    // Gets the output of a run that was stopped here, just before the refusal.
    cut,
  } = {},
) {
  check(signal)
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd,
      env,
      windowsHide: true,
      detached: !win,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let stdout = '',
      stderr = '',
      fault = null,
      received = 0
    // Expose process metadata only. The raw output may include hidden model
    // events, session identifiers or credentials and never reaches the console.
    let packets = 0,
      last = 0,
      firstOutput = 0,
      lastOutput = 0
    let forced
    const inputBytes = Buffer.byteLength(input)
    const pulse = (phase, code) => {
      if (!progress) return
      const now = Date.now()
      if (phase === 'reading' && now - last < 300 && packets > 1) return
      last = now
      try {
        progress({
          phase,
          pid: child.pid,
          bytes: received,
          packets,
          at: now,
          code,
          inputBytes,
          firstOutput,
          lastOutput,
          timeout,
        })
      } catch {}
    }
    if (progress) child.once('spawn', () => pulse('spawned'))
    const halt = (err) => {
      if (fault) return
      fault = err
      killTree(child)
      // PAO-31A rule 5: a launcher that already exited, or a process that ignores
      // the first signal, must not keep a stopped call open.
      forced = setTimeout(() => {
        try {
          if (alive(child)) win ? child.kill() : process.kill(-child.pid, 'SIGKILL')
        } catch {}
        child.stdout.destroy()
        child.stderr.destroy()
      }, grace)
    }
    const stop = () => halt(cancelled())
    signal?.addEventListener('abort', stop, { once: true })
    const t = setTimeout(() => halt(new OfficeError('timeout', tx('Süre sınırı aşıldı.'))), timeout)
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (s) => {
      if (fault) return
      received += Buffer.byteLength(s)
      lastOutput = Date.now()
      firstOutput ||= lastOutput
      packets++
      pulse('reading')
      stdout += s
      // Parsing is independent of payment and delivery. A display error
      // must never kill or resubmit an otherwise valid call.
      if (reader)
        try {
          reader.feed(s)
        } catch {}
      if (received > maxBytes) halt(new OfficeError('size', tx('Araç çıktısı sınırı aştı.')))
    })
    child.stderr.on('data', (s) => {
      stderr = (stderr + s).slice(-96000)
    })
    child.stdin.on('error', () => {})
    child.stdin.end(input)
    child.on('error', () => {
      fault = new OfficeError('setup', tx('Yardımcı program başlatılamadı.'))
    })
    child.once('close', (code) => {
      pulse('closed', code)
      clearTimeout(t)
      clearTimeout(forced)
      signal?.removeEventListener('abort', stop)
      if (signal?.aborted || fault) {
        cut?.(stdout, stderr)
        return reject(signal?.aborted ? cancelled() : fault)
      }
      resolve({ code, stdout, stderr })
    })
  })
}
import { resetHint, resetStamp } from './reset.mjs'
import { cliModel, reachOf, reachArgs } from './reach.mjs'
export { retryAt } from './reset.mjs'
// PAO-73A: money, not a quota that comes back by itself.
const SPEND_LIMIT = /spend(?:ing)?[ _-](?:limit|cap)/i
const MODEL_LIMIT = /\b(?:opus|sonnet|haiku|fable)(?: [\d.]+)?(?: (?:weekly|usage))? limit\b/i
export function providerFailure(code, diagnostic = '', retry = null, refusal = null) {
  // Only inspect a failed call, never classify a successful answer by topic.
  if (Number.isInteger(code) && [0xc0000409, 0xc0000005, 0xc0000374, 0xc000001d].includes(code >>> 0))
    return new OfficeError(
      'setup',
      tx('Windows, CLI işlemini beklenmedik biçimde sonlandırdı. Uygulama sürümünü kontrol et.') +
        ' (0x' +
        (code >>> 0).toString(16).toUpperCase() +
        ')',
    )
  if (
    /\b(?:workspace trust required|workspace trust|workspace is not trusted|untrusted workspace)\b/i.test(
      diagnostic,
    )
  )
    return new OfficeError(
      'setup',
      tx('CLI izole çalışma klasörünü açamadı. Proje klasörüne güven izni verilmedi.'),
    )
  if (
    /(?:sandbox.{0,36}(?:not supported|not available|unavailable|requires macos or linux)|unsupported sandbox|failed to (?:start|create).{0,14}sandbox)/i.test(
      diagnostic,
    )
  )
    return new OfficeError('setup', tx('CLI yalıtılmış oturumu başlatamadı. Korumalı mod açık kaldı.'))
  if (
    /\b(?:unknown option|unrecognized argument|invalid option|unexpected argument)\b.{0,24}--/i.test(
      diagnostic,
    )
  )
    return new OfficeError('setup', tx('Kurulu CLI, istenen çalıştırma seçeneklerinden birini tanımıyor.'))
  const refused = refusal && !SPEND_LIMIT.test(diagnostic)
  if (
    refused ||
    code === 429 ||
    /(rate[ _-]?limit|quota.{0,25}(exceed|exhaust|limit|reached)|usage limit|hit your (?:\w+ )?limit|too many requests|insufficient_quota|out of credits|resource_exhausted|\b429\b)/i.test(
      diagnostic,
    )
  ) {
    // A limit of one model must not rest its whole account for days: no time means a short rest.
    const one = refusal?.model || MODEL_LIMIT.test(diagnostic)
    const until = one ? null : ((refused ? resetStamp(refusal.resetsAt) : null) ?? resetHint(diagnostic, retry))
    return new OfficeError('quota', tx('Sağlayıcı limit bildirdi.'), until)
  }
  if (
    code === 401 ||
    code === 403 ||
    /not logged in|authentication required|unauthorized|sign in|invalid api key|login required|please log in/i.test(
      diagnostic,
    )
  )
    return new OfficeError('auth', tx('Bu bağlantıda oturum veya erişim gerekli.'))
  if (code === 402) return new OfficeError('billing', tx('Hesap ücretlendirme nedeniyle kapalı.'))
  if (/\b(?:ETIMEDOUT|deadline[_ ]exceeded|request timed out|timeout exceeded)\b/i.test(diagnostic))
    return new OfficeError('timeout', tx('Sağlayıcı zaman aşımı bildirdi.'))
  if (
    [502, 503, 504].includes(code) ||
    /\b(?:ECONNRESET|ENETUNREACH|EAI_AGAIN|ENOTFOUND|connection (?:reset|refused)|service unavailable|bad gateway|temporarily unavailable|fetch failed)\b/i.test(
      diagnostic,
    )
  )
    return new OfficeError('provider', tx('Sağlayıcıya erişilemedi veya bağlantı kesildi.'))
  if (
    /model.{0,48}(not found|not supported|unavailable|invalid|unknown)|invalid model|unknown model/i.test(
      diagnostic,
    )
  )
    return new OfficeError('model', tx('Bu model hesabında kullanılamıyor. Model kimliğini kontrol et.'))
  return new OfficeError(
    'provider',
    tx('Sağlayıcı isteği tamamlamadı (') + code + tx('). Bağlantı ve model ayarını kontrol et.'),
  )
}
export function contentClaude(prompt, photos) {
  return [
    ...photos.map((p) => ({
      type: 'image',
      source: { type: 'base64', media_type: p.mime, data: p.bytes.toString('base64') },
    })),
    { type: 'text', text: prompt },
  ]
}
// PAO-70A rule 4: only a call the workflow marked runs with workflows. Any other
// way here falls back to Medium (PAO-78A), never to the CLI's own default.
function claudeEffort(a, ultra = false) {
  if (!isUltra(a)) return levelsFor('claude', a.model).options.includes(a.effort) ? a.effort : ''
  const { options } = levelsFor('claude', a.model)
  if (ultra && options.includes(ULTRA_BASE)) return ULTRACODE
  return options.includes(ULTRA_FALLBACK) ? ULTRA_FALLBACK : ''
}
// Vibe's word for no thinking is 'off'; its model list says 'none'.
const vibeEffort = (a) =>
  !levelsFor('mistral', a.model).options.includes(a.effort) ? '' : a.effort === 'none' ? 'off' : a.effort
export function cliCommand(a, prompt, photos, cwd, incremental = false) {
  const model = a.model ? ['--model', cliModel(a)] : []
  let args = [],
    input = ''
  if (a.pool === 'codex') {
    const paths = photos.map((p, i) => {
      const f = path.join(cwd, 'ref-' + i + '.' + p.mime.split('/')[1])
      fs.writeFileSync(f, p.bytes, { mode: 0o600 })
      return f
    })
    args = [
      'exec',
      '--json',
      '--skip-git-repo-check',
      '--ephemeral',
      '--sandbox',
      'read-only',
      ...model,
      ...(EFFORTS.includes(a.effort) ? ['-c', 'model_reasoning_effort=' + JSON.stringify(a.effort)] : []),
      '--output-last-message',
      'answer.txt',
      ...paths.flatMap((f) => ['--image', f]),
      '-',
    ]
    input = prompt
  } else if (a.pool === 'claude') {
    args = [
      '-p',
      '--tools',
      '',
      '--disable-slash-commands',
      '--strict-mcp-config',
      '--no-session-persistence',
      ...model,
      ...(claudeEffort(a) ? ['--effort', claudeEffort(a)] : []),
    ]
    if (incremental || photos.length) {
      args.push('--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose')
      if (incremental) args.push('--include-partial-messages')
      input =
        JSON.stringify({ type: 'user', message: { role: 'user', content: contentClaude(prompt, photos) } }) +
        '\n'
    } else {
      args.push('--output-format', 'json')
      input = prompt
    }
  } else if (a.pool === 'google') {
    // A single user event reaches the model without relying on a plan-mode file read.
    args = [
      '--mode',
      'plan',
      '--sandbox',
      '--disable-slash-commands',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      ...model,
    ]
    input = JSON.stringify({ event: 'user', message: { content: prompt } }) + '\n'
  } else {
    fs.writeFileSync(path.join(cwd, 'brief.md'), prompt, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    const brief =
      'Read the entire file brief.md in this directory. Answer the request using the format specified there. Do not edit files.'
    switch (a.pool) {
      case 'cursor':
        args = [
          '--print',
          '--mode',
          'ask',
          '--sandbox',
          'enabled',
          '--skip-worktree-setup',
          '--output-format',
          ...(incremental ? ['stream-json', '--stream-partial-output'] : ['json']),
          ...model,
          brief,
        ]
        break
      case 'mistral':
        args = [
          '--prompt-file',
          'brief.md',
          '--output',
          'text',
          '--output-dir',
          'meter',
          '--max-turns',
          '3',
          '--enabled-tools',
          'read_file',
          '--approval-policy',
          'ask',
          ...(vibeEffort(a) ? ['--thinking', vibeEffort(a)] : []),
          ...model,
        ]
        break
      case 'grok':
        args = [
          '--prompt-file',
          'brief.md',
          '--permission-mode',
          'plan',
          '--disable-web-search',
          '--no-subagents',
          '--tools',
          'Read',
          '--output-format',
          'json',
          ...model,
        ]
        break
      default:
        throw new OfficeError('setup', tx('CLI tanımlı değil.'))
    }
  }
  return { args, input }
}
function smallFile(cwd, name) {
  try {
    const file = path.join(cwd, name),
      st = fs.lstatSync(file)
    if (
      !st.isFile() ||
      st.size > 2000000 ||
      !fs.realpathSync(file).startsWith(fs.realpathSync(cwd) + path.sep)
    )
      return
    return fs.readFileSync(file, 'utf8').trim()
  } catch {}
}
const parse = (value) => {
  try {
    return JSON.parse(value)
  } catch {}
}
function incomplete(usage) {
  return Object.assign(
    new OfficeError(
      'invalid',
      tx('Sağlayıcının yanıtı yarıda kesildi. Tamamlanmamış çıktı teslim edilmedi.'),
    ),
    { usage },
  )
}
// PAO-45A. `bounds` = { tokens?: number, time?: true }, set by the workflow. Vibe
// stops itself just before the app would, so its usage record survives.
export function boundArgs(bounds, limit) {
  const args = []
  if (bounds?.tokens > 0) args.push('--max-tokens', String(bounds.tokens))
  if (bounds?.time)
    args.push('--time-limit', String(Math.max(30, Math.floor((limit > 0 ? limit : TURN_LIMIT) / 1000) - 20)))
  return args
}
// Only a limit this app set has its own code. Any other cut stays 'invalid'.
function stopped(outcome, bounds, usage) {
  if (outcome === 'token_limit' && bounds?.tokens)
    return Object.assign(new OfficeError('budget', tx('Token sınırı aşıldı')), { usage })
  if (outcome === 'deadline' && bounds?.time)
    return Object.assign(new OfficeError('timeout', tx('Süre sınırı aşıldı.')), { usage })
  return incomplete(usage)
}
// The run's own steps, and its sub-agents' usage: Vibe leaves those out of the total.
function vibeMeter(data) {
  const usage = readMeter('mistral', data)
  if (!usage) return usage
  if (Number.isSafeInteger(data.steps) && data.steps >= 0) usage.steps = data.steps
  const sub = combineMeters(
    (Array.isArray(data.subagents) ? data.subagents : []).map((s) => readMeter('mistral', { usage: s?.usage })),
  )
  if (sub) usage.sub = { in: sub.in, out: sub.out, total: sub.total, cached: sub.cached }
  return usage
}
// PAO-70A rule 7. A run with a workflow writes two inits and two results. Both
// results may arrive together at the end. `open` = it stopped before its last turn
// or while a workflow was still at work.
function claudeRun(stdout) {
  const run = { results: 0, workflows: undefined, open: false }
  let turn = false,
    working = false
  for (const line of stdout.split(/\r?\n/)) {
    if (!/"(?:system|result)"/.test(line)) continue
    const row = parse(line)
    if (row?.type === 'result') {
      run.results++
      turn = false
    } else if (row?.type === 'system' && row.subtype === 'init') {
      turn = true
      if (Array.isArray(row.tools)) run.workflows = row.tools.includes('Workflow')
    } else if (row?.type === 'system' && row.subtype === 'background_tasks_changed' && Array.isArray(row.tasks))
      working = row.tasks.some((task) => task?.task_type === 'local_workflow')
  }
  run.open = turn || working
  return run
}
// docs/karar-PAO-73A.md: what the Claude CLI itself says about a refused request. Asked
// only after a call failed. A shape it does not know leaves the text to providerFailure.
function claudeRefusal(stdout, env) {
  const status = env?.api_error_status
  // The last request failed for another reason than a limit.
  if (Number.isInteger(status) && status !== 429) return null
  let info
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.includes('"rate_limit_event"')) continue
    const row = parse(line)
    if (row?.type === 'rate_limit_event' && typeof row.rate_limit_info?.status === 'string')
      info = row.rate_limit_info
  }
  // Extra usage that is still allowed carries the work on, and its own reset is not the quota's.
  if (
    info?.status === 'rejected' &&
    info.rateLimitType !== 'overage' &&
    !['allowed', 'allowed_warning'].includes(info.overageStatus)
  )
    return { resetsAt: info.resetsAt, model: /^seven_day_(?:opus|sonnet|haiku|fable)/.test(info.rateLimitType) }
  return status === 429 ? {} : null
}
function resultEnvelope(stdout) {
  const parsed = parse(stdout)
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
  const lines = stdout.split(/\r?\n/)
  for (let i = lines.length - 1; i >= 0; i--) {
    const row = parse(lines[i])
    if (
      row?.type === 'result' ||
      row?.event === 'result' ||
      row?.type === 'error' ||
      row?.event === 'error' ||
      (row?.status && row?.response != null)
    )
      return row
  }
}
// A CLI can echo the original brief, file names and partial replies before
// exiting. Only a diagnostic is allowed to put an entire quota pool to sleep.
function diagnosticFields(data, depth = 0) {
  if (depth > 4 || data == null) return ''
  if (typeof data === 'string' || typeof data === 'number') return String(data).slice(0, 6000)
  if (Array.isArray(data))
    return data
      .slice(0, 5)
      .map((x) => diagnosticFields(x, depth + 1))
      .join('\n')
  if (typeof data !== 'object') return ''
  return [
    'error',
    'errors',
    'code',
    'message',
    'detail',
    'reason',
    'status',
    'type',
    'subtype',
    'description',
    'error_message',
    'retry_after',
    'retryAfter',
    'reset_at',
    'resetAt',
  ]
    .filter((k) => Object.hasOwn(data, k))
    .map((k) => k + ' ' + diagnosticFields(data[k], depth + 1))
    .join('\n')
    .slice(0, 8000)
}
function plainFailure(stdout) {
  const lines = stdout.trim().split(/\r?\n/)
  if (lines.length > 8 || stdout.length > 2000 || /^\s*[{[]/.test(stdout)) return ''
  return /^(?:error\b|failed\b|quota\b|rate.limit\b|authenticat|not logged in|unknown model\b|please log in|invalid model\b|(?:http[ /\d.]*\s+)?(?:401|402|403|429|502|503|504)\b)/i.test(
    stdout,
  )
    ? stdout
    : ''
}
export function cliResponse(a, r, cwd, bounds, ultra = false) {
  const stdout = r.stdout.trim()
  const pool = a.pool
  let text = '',
    usage,
    diagnostic = '',
    bad = false,
    refusal = null
  if (pool === 'codex') {
    const events = stdout.split(/\r?\n/).map(parse).filter(Boolean)
    const turns = events.filter((e) => e.type === 'turn.completed')
    usage = combineMeters(turns.map((e) => readMeter(pool, e)))
    text =
      smallFile(cwd, 'answer.txt') ||
      events.findLast((e) => e.type === 'item.completed' && e.item?.type === 'agent_message')?.item?.text
    const failure = events.findLast((e) => e.type === 'turn.failed')
    if (failure) {
      bad = true
      diagnostic = diagnosticFields(failure.error)
    } else if (r.code !== 0) {
      diagnostic = diagnosticFields(events.findLast((e) => e.type === 'error'))
    }
  } else if (pool === 'mistral') {
    text = stdout
    const exportData = parse(smallFile(cwd, path.join('meter', 'export.json')))
    usage = vibeMeter(exportData)
    if (['turn_limit', 'token_limit', 'length', 'price_limit', 'deadline'].includes(exportData?.outcome))
      throw stopped(exportData.outcome, bounds, usage)
    if (exportData?.error) {
      bad = true
      diagnostic = diagnosticFields(exportData.error)
    }
    if (!bad && exportData?.outcome && exportData.outcome !== 'finished') {
      bad = true
      diagnostic = String(exportData.outcome)
    }
  } else {
    let env = resultEnvelope(stdout)
    if (pool === 'google' && env?.event === 'result') env = env.result
    if (
      env?.is_error ||
      env?.type === 'error' ||
      env?.event === 'error' ||
      env?.error ||
      ['ERROR', 'FAILED', 'CANCELLED'].includes(env?.status)
    ) {
      bad = true
      diagnostic =
        diagnosticFields(env) +
        (env.is_error && typeof env.result === 'string' ? '\n' + env.result.slice(0, 4000) : '')
    }
    if (pool === 'claude' && (r.code !== 0 || bad)) refusal = claudeRefusal(stdout, env)
    const run = pool === 'claude' ? claudeRun(stdout) : null
    usage = run && (ultra || run.results > 1) ? runMeter(env) : readMeter(pool, env)
    if (ultra && run?.workflows != null) usage = { ...usage, workflows: run.workflows }
    if (!bad && ultra && run?.open && r.code === 0) throw incomplete(usage)
    if (!bad && ['max_tokens', 'length', 'token_limit'].includes(env?.stop_reason)) throw incomplete(usage)
    if (typeof env?.result === 'string') text = env.result
    else if (typeof env?.response === 'string') text = env.response
    else if (typeof env?.output === 'string') text = env.output
    else if (typeof env?.text === 'string') text = env.text
    else if (Array.isArray(env?.content))
      text = env.content
        .filter((c) => c.type === 'text')
        .map((c) => c.text)
        .join('\n')
    else if (pool === 'grok' && typeof env?.message?.content === 'string') text = env.message.content
    else if (pool === 'grok' && typeof env?.answer === 'string') text = env.answer
  }
  if (r.code !== 0 || bad)
    throw Object.assign(
      providerFailure(r.code || 1, (r.stderr || '') + '\n' + (diagnostic || plainFailure(stdout)), null, refusal),
      {
        usage,
        // docs/karar-PAO-82A.md: kept beside the error, never in its message.
        ...(pool === 'mistral' ? { detail: failureText(diagnostic || plainFailure(stdout), r.stderr) } : {}),
      },
    )
  if (!text?.trim()) throw Object.assign(new OfficeError('invalid', tx('CLI boş cevap döndürdü.')), { usage })
  return { text, usage }
}
// docs/karar-PAO-73A.md: a chat stopped before its program had exited may already have
// written its whole result. Only the line that closes the answer counts as one. A result
// that reports an error gives its usage alone.
function finishedRun(a, stdout, cwd, ultra) {
  const env = resultEnvelope(stdout.trim())
  if (env?.type !== 'result' && env?.event !== 'result' && !(env?.status && env.response != null)) return
  if (a.pool === 'claude' && claudeRun(stdout).open) return
  try {
    return cliResponse(a, { code: 0, stdout, stderr: '' }, cwd, undefined, ultra)
  } catch (e) {
    return { usage: e.usage }
  }
}
// Did this run use any tool? undefined = the CLI does not tell. Only for a reading run,
// where a tool means reading. Codex may read through a tool of its own instead of a
// command, so any tool counts: false must be certain (PAO-72A).
const SPOKEN = ['agent_message', 'reasoning', 'error', 'todo_list']
export function lookedAround(pool, stdout, usage) {
  if (pool === 'codex')
    return stdout
      .split(/\r?\n/)
      .map(parse)
      .some((e) => /^item\./.test(e?.type) && e.item?.type && !SPOKEN.includes(e.item.type))
  if (pool === 'mistral') return usage?.steps == null ? undefined : usage.steps > 1
  if (pool === 'claude') {
    // After a workflow the last result counts only its own turn (PAO-77A).
    if (claudeRun(stdout).results > 1) return true
    const turns = resultEnvelope(stdout)?.num_turns
    return Number.isSafeInteger(turns) ? turns > 1 : undefined
  }
}
// Cursor rejects a fresh headless workspace before it reads the task. Limit
// the launcher's decision about trust to our single-use, verified staging
// folder. Never pass a project path, the temp root, user config or --force.
function rejectStaging() {
  throw new OfficeError('setup', tx('Cursor için boş bir geçici çalışma alanı doğrulanamadı.'))
}
function stagingDir(cwd) {
  const dir = path.resolve(cwd)
  if (
    !/^px-turn-[a-zA-Z0-9]{6}$/.test(path.basename(dir)) ||
    path.dirname(dir) !== path.resolve(os.tmpdir()) ||
    fs.lstatSync(dir).isSymbolicLink() ||
    path.dirname(fs.realpathSync.native(dir)) !== fs.realpathSync.native(os.tmpdir())
  )
    rejectStaging()
  return dir
}
export function cursorWorkspace(cwd, prompt) {
  const dir = stagingDir(cwd)
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  if (entries.length !== 1 || entries[0].name !== 'brief.md' || !entries[0].isFile()) rejectStaging()
  const file = path.join(dir, 'brief.md')
  if (fs.lstatSync(file).nlink !== 1 || fs.readFileSync(file, 'utf8') !== prompt) rejectStaging()
  return ['--workspace', dir, '--trust']
}
// The native Windows launcher rejects Cursor's macOS/Linux sandbox.
// Use its read-only Ask mode with per-workspace denials, never a global
// configuration change. Pass only text via stdin, no paths to a real project.
export function windowsCursorAsk(a, prompt, cwd, incremental) {
  const dir = stagingDir(cwd)
  if (
    a.pool !== 'cursor' ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,88}$/.test(a.model || '') ||
    typeof prompt !== 'string' ||
    !prompt.trim() ||
    fs.readdirSync(dir).length
  )
    rejectStaging()
  const rules = JSON.stringify({
    permissions: {
      allow: [],
      deny: ['Shell(*)', 'Read(**/*)', 'Read(*)', 'Write(**/*)', 'Write(*)', 'Mcp(*:*)', 'WebFetch(*)'],
    },
  })
  const config = path.join(dir, '.cursor'),
    filename = path.join(config, 'cli.json')
  fs.mkdirSync(config, { mode: 0o700 })
  fs.writeFileSync(filename, rules, { mode: 0o600, flag: 'wx' })
  if (
    stagingDir(dir) !== dir ||
    fs.readdirSync(dir).length !== 1 ||
    fs.lstatSync(config).isSymbolicLink() ||
    fs.readdirSync(config).length !== 1 ||
    !fs.lstatSync(filename).isFile() ||
    fs.lstatSync(filename).nlink !== 1 ||
    fs.readFileSync(filename, 'utf8') !== rules
  )
    rejectStaging()
  const args = [
    '--workspace',
    dir,
    '--trust',
    '--print',
    '--mode',
    'ask',
    '--skip-worktree-setup',
    '--output-format',
    ...(incremental ? ['stream-json', '--stream-partial-output'] : ['json']),
    '--model',
    a.model,
  ]
  return {
    args,
    input: 'Use only the supplied text. Never use tools, MCP, files, shell, or the web.\n' + prompt + '\n',
  }
}
// The unified CLI reads the request from a file and has no print-only mode. An
// empty tool list is ignored, so the answer level allows the to-do list alone.
export function unifiedCursorAsk(a, prompt, cwd, incremental = false) {
  fs.writeFileSync(path.join(cwd, 'brief.md'), prompt, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
  return {
    args: [
      '--prompt-file',
      'brief.md',
      '--permission-mode',
      'plan',
      '--tools',
      'todo_write',
      '--no-memory',
      '--disable-web-search',
      '--no-subagents',
      '--output-format',
      ...(incremental ? ['stream-json', '--include-partial-messages'] : ['json']),
      ...(a.model ? ['--model', cliModel(a)] : []),
    ],
    input: '',
  }
}
// Read and full turns work in the project folder. The staging folder still
// holds brief.md, photos and the CLI's own result files, never project data.
export function reachCommand(a, prompt, photos, staging, incremental, scope, unified = false) {
  const level = reachOf(scope?.reach)
  if (level === 'answer') return null
  const root = scope.root
  if (typeof root !== 'string' || !path.isAbsolute(root) || !fs.statSync(root, { throwIfNoEntry: false })?.isDirectory())
    throw new OfficeError('setup', tx('Proje klasörü bulunamadı.'))
  const images =
    a.pool === 'codex'
      ? photos.map((p, i) => {
          const f = path.join(staging, 'ref-' + i + '.' + p.mime.split('/')[1])
          fs.writeFileSync(f, p.bytes, { mode: 0o600 })
          return f
        })
      : []
  const effort =
    a.pool === 'codex'
      ? EFFORTS.includes(a.effort)
        ? a.effort
        : ''
      : a.pool === 'claude'
        ? claudeEffort(a, scope.ultra === true)
        : a.pool === 'mistral'
          ? vibeEffort(a)
          : ''
  const plan = reachArgs(a, level, {
    root,
    staging,
    incremental,
    windows: win,
    images,
    photos: photos.length,
    effort,
    stage: scope.stage,
    unified,
  })
  if (!plan) throw new OfficeError('setup', tx('CLI tanımlı değil.'))
  let input = prompt
  if (plan.input === 'claude-json')
    input =
      JSON.stringify({ type: 'user', message: { role: 'user', content: contentClaude(prompt, photos) } }) + '\n'
  else if (plan.input === 'google-json') input = JSON.stringify({ event: 'user', message: { content: prompt } }) + '\n'
  else if (plan.input === 'brief') {
    fs.writeFileSync(path.join(staging, 'brief.md'), prompt, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    input = ''
  }
  return { args: plan.args, input, cwd: plan.cwd }
}
// docs/karar-PAO-79A.md rule 5. A program that has just ended can still hold its folder
// on Windows. That never replaces a finished answer or the real error: the folder is
// tried again in the background, and only a lasting lock is written to the app's log.
export async function clearTurn(dir, { remove = fs.promises.rm, waits = [2000, 15000, 60000, 300000], warn = console.warn } = {}) {
  const attempt = async () => {
    try {
      // rmSync does not wait between its retries on Windows.
      await remove(dir, { force: true, recursive: true, maxRetries: 3 })
      return null
    } catch (e) {
      return e
    }
  }
  let error = await attempt()
  if (!error) return true
  const again = async () => {
    for (const ms of waits) {
      await new Promise((done) => setTimeout(done, ms).unref())
      error = await attempt()
      if (!error) return true
    }
    warn('Temporary folder kept: ' + path.basename(dir), error.code || error.message)
    return false
  }
  again()
  return false
}
// `program` replaces the installed CLI in tests.
export async function cliTurn(a, prompt, photos, signal, progress, reader, scope, program) {
  check(signal)
  const spec = program || (a.pool === 'codex' ? await resolveCodex(signal) : which(providers[a.pool].cli))
  if (!spec) throw new OfficeError('setup', tx('CLI bulunamadı.'))
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'px-turn-'))
  try {
    const unified = a.pool === 'cursor' && !!spec.unified
    const native = win && a.pool === 'cursor' && !unified
    // A model id becomes an argument. It must never read as an option.
    if (unified && a.model && !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,87}$/.test(a.model))
      throw new OfficeError('model', tx('Bu model hesabında kullanılamıyor. Model kimliğini kontrol et.'))
    if ((native || unified) && photos?.length) throw new OfficeError('setup', tx('Bu bağlantı görsel kabul etmiyor.'))
    // Only the stream shows the second turn of a workflow and the offered tools.
    const ultra = scope?.ultra === true && isUltra(a) && reachOf(scope.reach) !== 'answer'
    const plan = reachCommand(a, prompt, photos, cwd, !!reader || ultra, scope, unified)
    const { args, input } =
      plan ||
      (unified
        ? unifiedCursorAsk(a, prompt, cwd, !!reader)
        : native
          ? windowsCursorAsk(a, prompt, cwd, !!reader)
          : cliCommand(a, prompt, photos, cwd, !!reader))
    if (!plan && a.pool === 'cursor' && !native && !unified) args.unshift(...cursorWorkspace(cwd, prompt))
    if (a.pool === 'mistral') args.push(...boundArgs(scope?.bounds, scope?.limit))
    const chat = scope?.stage === 'chat' && ['claude', 'cursor', 'google'].includes(a.pool)
    let last = '',
      printed = ''
    const result = await runProcess(spec.bin, [...spec.baseArgs, ...args], {
      cwd: plan?.cwd || cwd,
      input,
      signal,
      progress,
      reader,
      ...(chat ? { cut: (stdout) => (last = stdout) } : {}),
      ...(a.pool === 'mistral' ? { cut: (_, stderr) => (printed = stderr) } : {}),
      ...(scope?.limit > 0 ? { timeout: scope.limit } : {}),
      ...(ultra ? { env: { ...publicEnv(), ...ultraEnv(scope.reach) } } : {}),
      maxBytes: ultra
        ? 64_000_000
        : a.pool === 'google' || (reader && ['claude', 'cursor'].includes(a.pool))
          ? 12_000_000
          : 3_000_000,
    }).catch((e) => {
      // A program that hung may have said why before its time ran out.
      if (printed && ['timeout', 'size'].includes(e.code)) e.detail = failureText('', printed)
      const done = last && finishedRun(a, last, cwd, ultra)
      // The raw output ends here. The owner's stop stays a stop, with the text and the
      // real usage beside it. A limit of the app does not throw away a finished answer.
      if (done?.text && ['timeout', 'size'].includes(e.code)) return { code: 0, stdout: last, stderr: '' }
      throw done ? Object.assign(e, { usage: done.usage, finished: done.text }) : e
    })
    check(signal)
    const answer = cliResponse(a, result, cwd, scope?.bounds, ultra)
    return scope?.reach === 'read'
      ? { ...answer, looked: lookedAround(a.pool, result.stdout.trim(), answer.usage) }
      : answer
  } finally {
    await clearTurn(cwd)
  }
}

const urls = {
  glm: 'https://api.z.ai/api/coding/paas/v4/chat/completions',
  glmApi: 'https://api.z.ai/api/paas/v4/chat/completions',
  openaiApi: 'https://api.openai.com/v1/responses',
  anthropicApi: 'https://api.anthropic.com/v1/messages',
  geminiApi: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
  mistralApi: 'https://api.mistral.ai/v1/chat/completions',
  grokApi: 'https://api.x.ai/v1/chat/completions',
}
export function apiRequest(a, prompt, photos, key) {
  const url = urls[a.pool]
  if (!url || !key) throw new OfficeError('auth', tx('Bu bağlantıda API anahtarı tanımlı değil.'))
  const headers = { 'content-type': 'application/json' }
  const body = { model: a.model }
  const images = photos.map((p) => 'data:' + p.mime + ';base64,' + p.bytes.toString('base64'))
  if (a.pool === 'anthropicApi') {
    headers['x-api-key'] = key
    headers['anthropic-version'] = '2023-06-01'
    body.max_tokens = caps.output
    body.messages = [{ role: 'user', content: contentClaude(prompt, photos) }]
  } else {
    headers.authorization = 'Bearer ' + key
    if (a.pool === 'openaiApi') {
      body.store = false
      body.max_output_tokens = caps.output
      body.input = [
        {
          role: 'user',
          content: [
            { type: 'input_text', text: prompt },
            ...images.map((image_url) => ({ type: 'input_image', image_url })),
          ],
        },
      ]
    } else {
      body.max_tokens = caps.output
      body.messages = [
        {
          role: 'user',
          content: images.length
            ? [
                { type: 'text', text: prompt },
                ...images.map((url) => ({ type: 'image_url', image_url: { url } })),
              ]
            : prompt,
        },
      ]
    }
  }
  return { url, headers, body }
}
// Limit decoded bytes as well as advertised Content-Length. A response can be
// chunked, compressed, truncated or interrupted after receiving its headers.
async function responseData(response, signal) {
  const maximum = 4 * 1024 * 1024
  const reader = response.body?.getReader()
  if (!reader) return {}
  const chunks = []
  let bytes = 0
  const stop = () => {
    reader.cancel().catch(() => {})
  }
  const tooLarge = () => new OfficeError('invalid', tx('API yanıtı boyut sınırını aştı.'))
  signal.addEventListener('abort', stop, { once: true })
  try {
    if (Number(response.headers.get('content-length')) > maximum) {
      stop()
      throw tooLarge()
    }
    while (!signal.aborted) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > maximum) {
        stop()
        throw tooLarge()
      }
      chunks.push(value)
    }
    if (signal.aborted) throw signal.reason
    try {
      return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, bytes)))
    } catch {
      return {}
    }
  } finally {
    signal.removeEventListener('abort', stop)
    reader.releaseLock()
  }
}
export async function apiTurn(a, prompt, photos, signal, key, transport = fetch, timeoutMs = 600000) {
  check(signal)
  const { url, headers, body } = apiRequest(a, prompt, photos, key)
  const timeout = AbortSignal.timeout(timeoutMs),
    sig = signal ? AbortSignal.any([signal, timeout]) : timeout
  let r, d
  try {
    r = await transport(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: sig,
      redirect: 'error',
    })
    d = await responseData(r, sig)
  } catch (e) {
    check(signal)
    if (r && !r.ok) throw providerFailure(r.status, '', r.headers.get('retry-after'))
    if (e instanceof OfficeError) throw e
    throw new OfficeError(
      timeout.aborted ? 'timeout' : 'network',
      timeout.aborted ? tx('API yanıt süresi doldu.') : tx('API bağlantısı kurulamadı.'),
    )
  }
  check(signal)
  const usage = readMeter(a.pool, d)
  if (!r.ok || d?.error || ['failed', 'cancelled'].includes(d?.status))
    throw Object.assign(
      providerFailure(r.status, JSON.stringify(d?.error || {}), r.headers.get('retry-after')),
      { usage },
    )
  if (
    d?.status === 'incomplete' ||
    ['max_tokens', 'length', 'model_context_window_exceeded'].includes(d?.stop_reason) ||
    ['length', 'max_tokens'].includes(d?.choices?.[0]?.finish_reason)
  )
    throw incomplete(usage)
  const output = Array.isArray(d?.output) ? d.output : []
  const content = Array.isArray(d?.content) ? d.content : []
  const text =
    d?.output_text ||
    output
      .filter((x) => x?.type === 'message')
      .flatMap((x) => x.content || [])
      .filter((x) => x?.type === 'output_text')
      .map((x) => x.text)
      .join('\n') ||
    content
      .filter((x) => x?.type === 'text')
      .map((x) => x.text)
      .join('\n') ||
    d?.choices?.[0]?.message?.content
  if (typeof text !== 'string' || !text.trim())
    throw Object.assign(new OfficeError('invalid', tx('API kullanılabilir bir cevap döndürmedi.')), { usage })
  return { text, usage }
}
export async function realTurn({ agent, prompt, photos, signal, progress, reader, reach, root, call, limit, bounds, ultra }, secret) {
  return providers[agent.pool].cli
    ? cliTurn(agent, prompt, photos, signal, progress, reader, { reach, root, stage: call?.stage, limit, bounds, ultra })
    : apiTurn(agent, prompt, photos, signal, await secret(agent.pool))
}

// Read the identifier column only. Diagnostics, account properties, color escapes
// and free-form descriptions must not become choices or reach the renderer.
export function catalogIds(output) {
  const allowed =
    /^(?:auto|(?:composer|cursor|grok|gpt|gemini|claude|auto|muse|kimi|glm|deepseek|mistral)-[a-zA-Z0-9._-]{1,75})$/
  const ids = new Set()
  for (const raw of String(output || '')
    .replace(/\u001b\[[\d;]*m/g, '')
    .split(/\r?\n/)) {
    // The unified CLI prints a bulleted list: "- id", "* id (default)".
    const line = raw
      .trim()
      .replace(/^[-*]\s+/, '')
      .replace(/\s+\(default\)$/, '')
    if (!line || line.includes('@')) continue
    const first = line.split(/\s+/, 1)[0]
    if (!allowed.test(first)) continue
    ids.add(first)
    if (!line.includes(' - ') && !line.includes('\t')) {
      for (const token of line.split(/\s+/).slice(1))
        if (allowed.test(token) && token !== 'auto') ids.add(token)
    }
    if (ids.size >= 600) break
  }
  return [...ids].slice(0, 600)
}

// "grok models" prints base ids only. The CLI keeps the exact ids with an effort
// suffix in its own list. Take those ids and nothing else from that file.
function effortCache(home = os.homedir()) {
  try {
    return fs.readFileSync(path.join(home, '.grok', 'agent-host', 'models_cache.json'), 'utf8')
  } catch {
    return ''
  }
}
export function withEffortIds(listed, cache) {
  const models = parse(cache)?.models
  if (!models || typeof models !== 'object') return listed
  const extra = []
  for (const m of Object.values(models)) {
    if (!listed.includes(m?.name)) continue
    for (const id of [
      ...(Array.isArray(m.legacySlugs) ? m.legacySlugs : []),
      ...(Array.isArray(m.variants) ? m.variants.map((v) => v?.legacySlug) : []),
    ])
      if (typeof id === 'string' && id.startsWith(m.name + '-') && catalogIds(id)[0] === id) extra.push(id)
  }
  return [...new Set([...listed, ...extra])].slice(0, 600)
}
// The Cursor plan's monthly share, from the CLI's own usage command. Plan names
// and pay-as-you-go details are not kept.
export async function cursorQuota(signal, probe = runProcess, spec = which('agent')) {
  if (!spec?.unified) return null
  // Stamped before the call: usage that lands during the read keeps its reserve.
  const observed = Date.now()
  try {
    const r = await probe(spec.bin, [...spec.baseArgs, 'usage', '--json'], {
      signal,
      timeout: 40000,
      maxBytes: 100000,
      cwd: os.tmpdir(),
    })
    const data = r.code === 0 ? parse(r.stdout.slice(Math.max(0, r.stdout.indexOf('{')))) : null
    const used = data?.usedPercent,
      reset = Date.parse(data?.resetsAt)
    if (data?.status !== 'ok' || data.partialFailure || data.period !== 'monthly') return null
    if (!Number.isFinite(used) || used < 0) return null
    return {
      scope: 'all',
      period: 'month',
      used: Math.min(100, used),
      reset: Number.isFinite(reset) ? reset : null,
      observed,
      source: 'service',
    }
  } catch {
    return null
  }
}

// Only exact, non-generating subcommands supported by these three installed CLIs.
export async function accountModels(pool, signal, probe = runProcess, spec, efforts = effortCache) {
  if (!['cursor', 'google', 'grok'].includes(pool)) return { access: 'unsupported' }
  if (spec === undefined) spec = which(providers[pool].cli)
  if (!spec) return { access: 'missing' }
  try {
    const r = await probe(spec.bin, [...spec.baseArgs, 'models'], {
      signal,
      timeout: 22000,
      maxBytes: 500000,
      cwd: os.tmpdir(),
    })
    const data = (r.stdout + '\n' + r.stderr).replace(/\u001b\[[\d;]*m/g, '')
    if (
      /authentication required|not logged in|please (?:log|sign) in|login required|unauthorized|not authenticated|invalid api key/i.test(
        data,
      )
    )
      return { access: 'signed_out', checked: Date.now() }
    // The unified CLI can also be signed in to a Grok account. That login does
    // not reach the Cursor plan.
    const shared = pool === 'cursor' && spec.unified
    if (shared && /\blogged in with\b/i.test(data) && !/\blogged in with cursor\.com\b/i.test(data))
      return { access: 'signed_out', checked: Date.now() }
    // Without a positive line the account stays unverified.
    if (shared && !/\blogged in with cursor\.com\b/i.test(data)) return { access: 'unknown', checked: Date.now() }
    const listed = catalogIds(r.stdout)
    const known = shared ? withEffortIds(listed, efforts()) : listed
    if (r.code === 0 && known.length) return { access: 'catalogue', models: known, checked: Date.now() }
  } catch {}
  return { access: 'unknown', checked: Date.now() }
}
// Dashboard and CLI sessions are independent.
export function cursorHealth(signal, probe = runProcess, spec) {
  return accountModels('cursor', signal, probe, spec)
}
