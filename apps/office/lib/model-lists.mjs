// docs/karar-PAO-81A.md. The model lists of the Claude and Vibe CLIs, read without a
// model call. Both answers also describe the account; only model ids, their other
// names and their thinking levels leave this file.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { EFFORTS } from './model-labels.mjs'
import { killTree, publicEnv, runProcess, which } from './runner.mjs'

const ID = /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,87}$/
const isId = (value) => typeof value === 'string' && ID.test(value)
const known = (levels) => EFFORTS.filter((e) => Array.isArray(levels) && levels.includes(e))
const unique = (rows) => rows.filter((row, i) => rows.findIndex((r) => r.id === row.id) === i).slice(0, 200)

export const CLAUDE_LIST = Object.freeze([
  '-p',
  '--input-format',
  'stream-json',
  '--output-format',
  'stream-json',
  '--verbose',
  '--no-session-persistence',
  '--disable-slash-commands',
  '--strict-mcp-config',
  '--setting-sources',
  '',
])
// The handshake an SDK client opens with. No user message follows, so no turn starts.
const HELLO =
  JSON.stringify({
    type: 'control_request',
    request_id: 'models',
    request: { subtype: 'initialize' },
  }) + '\n'

export function claudeRows(text) {
  for (const line of String(text || '').split('\n')) {
    let data
    try {
      data = JSON.parse(line)
    } catch {
      continue
    }
    const models = data?.type === 'control_response' && data.response?.response?.models
    if (Array.isArray(models))
      return unique(
        models
          .filter((m) => isId(m?.resolvedModel) && m.resolvedModel.startsWith('claude-'))
          .map((m) => ({
            id: m.resolvedModel,
            aliases: [],
            levels: m.supportsEffort === false ? [] : known(m.supportedEffortLevels),
          })),
      )
  }
  return []
}
export async function claudeModels(signal, probe = runProcess, spec = which('claude')) {
  if (!spec) return []
  try {
    const r = await probe(spec.bin, [...spec.baseArgs, ...CLAUDE_LIST], {
      signal,
      input: HELLO,
      cwd: os.tmpdir(),
      timeout: 30000,
      maxBytes: 1000000,
    })
    return claudeRows(r.stdout)
  } catch {
    return []
  }
}

export const vibeFile = () =>
  path.join(process.env.VIBE_HOME || path.join(os.homedir(), '.vibe'), 'model_catalog_cache.json')
// One entry per account that ever signed in; the newest belongs to the current one.
export function vibeRows(text) {
  let data
  try {
    data = JSON.parse(text)
  } catch {
    return { at: 0, rows: [] }
  }
  const entry = Object.values(data && typeof data === 'object' ? data : {})
    .filter((e) => Array.isArray(e?.payload?.models) && Number.isFinite(e.stored_at_timestamp))
    .sort((a, b) => b.stored_at_timestamp - a.stored_at_timestamp)[0]
  if (!entry) return { at: 0, rows: [] }
  return {
    at: entry.stored_at_timestamp * 1000,
    rows: unique(
      entry.payload.models
        // The rules Vibe's own picker uses: another plan's model is not offered.
        .filter((m) => isId(m?.id) && m.requires == null && m.capabilities?.function_calling !== false)
        .filter((m) => m.provider == null || m.provider === 'mistral')
        .map((m) => ({
          id: m.id,
          aliases: Array.isArray(m.aliases) ? m.aliases.filter(isId).slice(0, 12) : [],
          // null: the list says nothing, so the measured family levels stay.
          levels: Array.isArray(m.parameters?.reasoning) ? known(m.parameters.reasoning) : null,
        })),
    ),
  }
}
export function vibeModels(file = vibeFile()) {
  try {
    if (fs.statSync(file).size > 2000000) return { at: 0, rows: [] }
    return vibeRows(fs.readFileSync(file, 'utf8'))
  } catch {
    return { at: 0, rows: [] }
  }
}
// Vibe renews that file itself while one of its processes runs. Its app server does so
// when a picker asks for the configuration; no session is opened and nothing is sent to
// a model. Resolves to true once a newer list is on disk.
const PICKER = { refreshModelCatalog: true }
export function renewVibe(
  signal,
  { spec = which('vibe-app-server'), file = vibeFile(), timeout = 75000 } = {},
) {
  if (!spec || signal?.aborted) return Promise.resolve(false)
  const before = vibeModels(file).at
  // Vibe leaves a list younger than ten minutes alone.
  if (Date.now() - before < 10 * 60000) return Promise.resolve(false)
  return new Promise((resolve) => {
    let child
    try {
      child = spawn(spec.bin, [...spec.baseArgs, '--no-target-preload', '--disable-external-monitoring'], {
        cwd: os.tmpdir(),
        env: publicEnv(),
        windowsHide: true,
        detached: process.platform !== 'win32',
        stdio: ['pipe', 'pipe', 'ignore'],
      })
    } catch {
      return resolve(false)
    }
    let done = false,
      buffer = '',
      last = 1,
      watch,
      wait
    const end = (renewed) => {
      if (done) return
      done = true
      clearTimeout(limit)
      clearTimeout(wait)
      clearInterval(watch)
      signal?.removeEventListener('abort', stop)
      killTree(child)
      resolve(renewed)
    }
    const stop = () => end(false)
    const limit = setTimeout(stop, timeout)
    signal?.addEventListener('abort', stop, { once: true })
    const send = (message) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
    child.stdin.on('error', () => {})
    child.once('error', stop)
    child.once('close', () => end(vibeModels(file).at > before))
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (text) => {
      buffer += text
      let at
      while ((at = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, at)
        buffer = buffer.slice(at + 1)
        let message
        try {
          message = JSON.parse(line)
        } catch {
          continue
        }
        // The first read only loads the stored list; the one after this event renews it.
        if (message.method === 'config/changed') send({ id: ++last, method: 'config/read', params: PICKER })
        if (message.id !== 1 || watch) continue
        if (!message.result) return stop()
        send({ method: 'initialized', params: {} })
        send({ id: ++last, method: 'config/subscribe', params: {} })
        send({ id: ++last, method: 'config/read', params: PICKER })
        wait = setTimeout(stop, 20000)
        watch = setInterval(() => vibeModels(file).at > before && end(true), 500)
      }
      if (buffer.length > 4000000) stop()
    })
    send({
      id: 1,
      method: 'initialize',
      params: {
        clientInfo: { name: 'pixel-ai-orchestra', version: '1' },
        capabilities: {},
      },
    })
  })
}

// The office's own ids stay first in their form: a seat keeps 'glm-5-3' although the
// account lists the same model as 'zai-glm-5-3'. `same` tells how the CLI is given an id.
export function joinModels(fixed, rows, same = (id) => id) {
  const models = [],
    levels = {}
  const own = (row) => fixed.filter((id) => [row.id, ...row.aliases].includes(same(id)) || id === row.id)
  for (const row of rows) {
    const mine = own(row)
    models.push(...(mine.length ? mine : [row.id]))
    if (row.levels) for (const id of [row.id, ...row.aliases, ...mine]) levels[id] = row.levels
  }
  models.push(...fixed)
  return { models: [...new Set(models)], levels }
}
