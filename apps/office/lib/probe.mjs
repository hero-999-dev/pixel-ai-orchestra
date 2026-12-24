// docs/karar-PAO-37A.md: try the auditor's examples before paying for a fix.
// Nothing here is a command. An example is read as one call with literal values,
// or as "does this module load", and anything else stays "unknown".
import fs from 'node:fs'
import path from 'node:path'
import { parse, parseExpression } from '@babel/parser'
import { auditFiles } from './quality.mjs'
import { deliveredErrors } from './syntax.mjs'
import { smartExplicit } from './smart.mjs'
import { runProcess, publicEnv } from './runner.mjs'

const SOURCE_LIMIT = 200000
// The sandbox has no host objects, no clock worth trusting and no random source.
// A module that mentions one could behave differently there, so it is not tried.
const LANGUAGE = new Set(
  (
    'Object Array Number parseFloat parseInt Infinity NaN undefined Boolean String Symbol RegExp Error AggregateError ' +
    'EvalError RangeError ReferenceError SyntaxError TypeError URIError SuppressedError JSON Math ArrayBuffer Uint8Array Int8Array ' +
    'Uint16Array Int16Array Uint32Array Int32Array Float16Array Float32Array Float64Array Uint8ClampedArray BigUint64Array ' +
    'BigInt64Array DataView Map BigInt Set WeakMap WeakSet Proxy Reflect Iterator decodeURI decodeURIComponent encodeURI ' +
    'encodeURIComponent escape unescape isFinite isNaN'
  ).split(' '),
)
const HOST = new Set(
  (
    'process require module exports global globalThis window self document navigator localStorage sessionStorage ' +
    'fetch URL URLSearchParams URLPattern Buffer TextEncoder TextDecoder structuredClone atob btoa crypto performance console ' +
    'setTimeout setInterval setImmediate clearTimeout clearInterval clearImmediate queueMicrotask AbortController AbortSignal ' +
    'Event EventTarget CustomEvent MessageChannel BroadcastChannel WebSocket Worker Blob File FormData Headers Request Response ' +
    'ReadableStream WritableStream TransformStream CompressionStream DOMException WebAssembly SharedArrayBuffer Atomics ' +
    'Date Temporal Intl random eval Function WeakRef FinalizationRegistry localeCompare import await async ' +
    'Promise fromAsync MessageEvent MessagePort CryptoKey Navigator'
  )
    .split(' ')
    .concat(Object.getOwnPropertyNames(globalThis).filter((name) => !LANGUAGE.has(name))),
)
export const outside = (t) => {
  const label = t.type?.label
  const value = label === 'template' && typeof t.value !== 'string' ? t.value?.cooked : t.value
  const word = ['name', 'string', 'template'].includes(label) ? value : label
  return typeof word === 'string' && (HOST.has(word) || word.startsWith('toLocale') || word.startsWith('__probe'))
}

// A literal value written again from its parsed form, or null. The auditor's own
// text is never pasted into a program: a comment in it could carry code.
// Object keys are sorted, as the sandbox does before it compares.
const literal = (n) => {
  switch (n?.type) {
    case 'StringLiteral':
      return JSON.stringify(n.value)
    case 'NumericLiteral':
    case 'BooleanLiteral':
      return String(n.value)
    case 'NullLiteral':
      return 'null'
    case 'BigIntLiteral':
      return BigInt(n.value) + 'n'
    case 'Identifier':
      return ['undefined', 'NaN', 'Infinity'].includes(n.name) ? n.name : null
    case 'TemplateLiteral':
      return n.expressions.length ? null : JSON.stringify(n.quasis[0].value.cooked)
    case 'UnaryExpression': {
      const number = n.argument.type === 'NumericLiteral' || (n.argument.type === 'Identifier' && n.argument.name === 'Infinity')
      return number && ['-', '+'].includes(n.operator) ? (n.operator === '-' ? '-' : '') + literal(n.argument) : null
    }
    case 'ArrayExpression': {
      const items = n.elements.map(literal)
      return items.includes(null) ? null : '[' + items.join(',') + ']'
    }
    case 'ObjectExpression': {
      const parts = n.properties.map((p) => {
        if (p.type !== 'ObjectProperty' || p.computed || p.shorthand) return null
        if (!['Identifier', 'StringLiteral', 'NumericLiteral'].includes(p.key.type)) return null
        const key = String(p.key.name ?? p.key.value)
        const value = literal(p.value)
        return key === '__proto__' || value === null ? null : JSON.stringify(key) + ':' + value
      })
      return parts.includes(null) ? null : '{' + parts.sort().join(',') + '}'
    }
  }
  return null
}
const expression = (text) => {
  try {
    const parsed = parseExpression(text, { sourceType: 'module' })
    // A comment may carry a condition ("on the second call") that would be lost.
    return parsed.comments?.length ? null : parsed
  } catch {
    return null
  }
}
const THROWS = /^(?:throws?\s+)?((?:[A-Z][a-z]+)*Error)(?:\s+(?:thrown|fırlatır|fırlatmalı|fırlatılır|atar|atmalı))?\.?$/
const LOAD_ERROR = /^(?:Syntax|Reference|Type|Range)Error(?::.*)?$/s
const LOADS = /^(?:(?:the )?module )?loads\.?$/i

// What one example asks for, or null when it is not one plain question.
export function readExample(row) {
  // Cleaned text is no longer the auditor's example.
  if (row.altered) return null
  const call = expression(row.input)
  if (!call) return null
  const wanted = THROWS.exec(row.expected.trim())
  const claimed = THROWS.exec(row.predicted.trim())
  const source = call.type === 'ImportExpression' ? call.source : call.callee?.type === 'Import' ? call.arguments[0] : null
  if (source) {
    if (source.type !== 'StringLiteral' || !LOADS.test(row.expected.trim()) || !LOAD_ERROR.test(row.predicted.trim())) return null
    // A missing export is a load error for the importer only; loading alone cannot show it.
    if (/export|import|provide/i.test(row.predicted)) return null
    const name = source.value.replace(/^(?:\.{1,2}\/)+/, '').toLowerCase()
    const own = String(row.path || '').toLowerCase()
    return name && (own === name || own.endsWith('/' + name)) ? { load: true } : null
  }
  if (call.type !== 'CallExpression' || call.optional || call.callee.type !== 'Identifier') return null
  const args = call.arguments.map(literal)
  if (args.includes(null)) return null
  // "false on the second call" or "right, but the input changed" is not one return value.
  const other = claimed ? '!' + claimed[1] : literal(expression(row.predicted))
  const expected = wanted ? '!' + wanted[1] : literal(expression(row.expected))
  if (other === null || expected === null || other === expected) return null
  const ask = { name: call.callee.name, args: '(' + args.join(',') + ')' }
  return wanted ? { ...ask, throws: wanted[1] } : { ...ask, expected }
}

// Node surely reads .js as a module only when the nearest package.json says so.
export function moduleFolder(root, name, files) {
  if (!root || files.some((f) => /(?:^|\/)package\.json$/i.test(f.name))) return false
  const top = path.resolve(root)
  let dir = path.dirname(path.resolve(top, name))
  while (dir === top || dir.startsWith(top + path.sep)) {
    try {
      return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).type === 'module'
    } catch (e) {
      if (e.code !== 'ENOENT' || dir === top) return false
    }
    dir = path.dirname(dir)
  }
  return false
}
// A module that stands alone and touches nothing outside the language.
export function standalone(file, { root, files = [] } = {}) {
  if (!file || file.deleted || file.restricted || file.incomplete || file.partialContext) return false
  if (!/\.m?js$/i.test(file.name) || typeof file.content !== 'string' || file.content.length > SOURCE_LIMIT) return false
  if (/\.js$/i.test(file.name) && !moduleFolder(root, file.name, files)) return false
  let tree
  try {
    tree = parse(file.content, { sourceType: 'module', tokens: true })
  } catch {
    return false
  }
  // Every import form, import.meta and any async work is among the words above.
  return (
    !tree.program.body.some((n) => n.source) &&
    tree.program.body.some((n) => n.type.startsWith('Export')) &&
    !tree.tokens.some(outside)
  )
}

// The whole child program. It arrives on stdin, so the child may read no file at all.
const CHILD = String.raw`
import vm from 'node:vm'
const SER = '(() => { const own = Object.keys, all = Reflect.ownKeys, list = Array.prototype, has = Object.hasOwn, arr = Array.isArray, proto = Object.getPrototypeOf, base = Object.prototype, json = JSON.stringify, str = String, same = Object.is;' +
  'const go = (v, d) => { if (d > 12) throw 0; if (v === null) return "null"; const t = typeof v;' +
  'if (t === "string") return json(v); if (t === "number") return same(v, -0) ? "-0" : str(v); if (t === "boolean" || t === "undefined") return str(v); if (t === "bigint") return str(v) + "n";' +
  'if (t !== "object") throw 0;' +
  'if (arr(v)) { if (proto(v) !== list || all(v).length !== v.length + 1 || v.length > 2000) throw 0; let s = "["; for (let i = 0; i < v.length; i++) { if (!has(v, i)) throw 0; s += (i ? "," : "") + go(v[i], d + 1) } return s + "]" }' +
  'const p = proto(v); if (p !== base || all(v).length !== own(v).length) throw 0;' +
  'let s = "{", first = true; for (const k of own(v).sort()) { s += (first ? "" : ",") + json(k) + ":" + go(v[k], d + 1); first = false } return s + "}" };' +
  'return (v) => { try { return go(v, 0) } catch { return "" } } })()'
const opts = { timeout: 1000 }
const fresh = () => {
  const context = vm.createContext(vm.constants.DONT_CONTEXTIFY, { codeGeneration: { strings: false, wasm: false }, microtaskMode: 'afterEvaluate' })
  context.__probeText = new vm.Script(SER).runInContext(context, opts)
  return context
}
const run = (context, code) => { const v = new vm.Script(code).runInContext(context, opts); return typeof v === 'string' ? v : '' }
async function one(row) {
  const context = fresh()
  let module
  try { module = new vm.SourceTextModule(row.source, { context }) }
  catch (e) { return { load: e?.name === 'SyntaxError' ? 'SyntaxError' : '' } }
  await module.link(() => { throw new Error('import') })
  module.evaluate(opts).catch(() => {})
  if (module.status !== 'evaluated') return { load: '' }
  if (row.load) return { loaded: true }
  if (!Object.hasOwn(module.namespace, row.name) || typeof module.namespace[row.name] !== 'function') return {}
  context.__probeCall = module.namespace[row.name]
  const got = run(context, '(() => { let v; try { v = (0, __probeCall)' + row.args + ' } catch (e) { return "!" + (e instanceof Error ? e.name + "!" + e.constructor.name : "") } const s = __probeText(v); return s && "=" + s })()')
  const want = row.expected === undefined ? '' : run(fresh(), '__probeText((' + row.expected + '))')
  return { got, want }
}
const out = []
for (const row of ROWS) { try { out.push(await one(row)) } catch { out.push({}) } }
process.stdout.write(JSON.stringify(out))
`

const ACTUAL = 200
const short = (s) => (Array.from(s).length > ACTUAL ? Array.from(s).slice(0, ACTUAL).join('') + '…' : s)
function verdict(ask, r) {
  const unknown = { result: 'unknown' }
  if (!r || typeof r !== 'object') return unknown
  if (r.load === 'SyntaxError') return { result: 'differs', actual: 'SyntaxError' }
  if (ask.load) return r.loaded === true ? { result: 'matches', actual: 'module loads' } : unknown
  const got = typeof r.got === 'string' ? r.got : ''
  if (got[0] === '!') {
    const [name, kind] = got.slice(1).split('!')
    // Running out of stack or a missing name may belong to the sandbox.
    if (!/^[A-Za-z]{1,60}$/.test(name) || name === 'ReferenceError' || name === 'EvalError') return unknown
    // A class that never set its name: the two readings disagree.
    if (name !== kind && [name, kind].includes(ask.throws)) return unknown
    return { result: name === ask.throws ? 'matches' : 'differs', actual: name }
  }
  if (got[0] !== '=') return unknown
  if (!ask.throws && !r.want) return unknown
  return { result: !ask.throws && got.slice(1) === r.want ? 'matches' : 'differs', actual: short(got.slice(1)) }
}

// One short-lived process for all examples: no file access, no child process, no
// worker, no secrets in its environment, a memory cap and a deadline.
export async function probeExamples(j, signal, { root, run = runProcess, bin = process.execPath, timeout = 10000 } = {}) {
  const files = new Map(auditFiles(j).map((f) => [f.name, f]))
  const rows = j.quality?.examples || []
  const asks = rows.map((row) => {
    const file = files.get(row.path)
    const ask = file && standalone(file, { root, files: j.files }) ? readExample(row) : null
    return ask && { ...ask, source: file.content }
  })
  const live = asks.filter(Boolean)
  let results = []
  if (live.length) {
    const env = { ...publicEnv(), ELECTRON_RUN_AS_NODE: '1' }
    const args = ['--permission', '--disallow-code-generation-from-strings', '--experimental-vm-modules', '--no-warnings', '--max-old-space-size=128', '--input-type=module', '-']
    try {
      const done = await run(bin, args, {
        signal,
        timeout,
        grace: 500,
        maxBytes: 100000,
        env,
        input: 'const ROWS = ' + JSON.stringify(live) + '\n' + CHILD,
      })
      const parsed = JSON.parse(done.stdout)
      if (Array.isArray(parsed) && parsed.length === live.length) results = parsed
    } catch (e) {
      if (signal?.aborted) throw e
    }
  }
  let k = 0
  return asks.map((ask) => (ask ? verdict(ask, results[k++]) : { result: 'unknown' }))
}

// Every defect the auditor named has an example, and none of them happened here.
// Never for risky work, a requested review, a failing test or an unsure version.
export function refuted(j) {
  const q = j.quality
  return !!(
    q?.verdict === 'revise' &&
    q.allShown &&
    q.examples?.length &&
    q.examples.every((row) => row.local?.result === 'matches') &&
    !q.incomplete &&
    !q.versionMismatch &&
    !q.contributor &&
    !q.stale &&
    !j.unrecorded &&
    !j.smart?.risk &&
    !smartExplicit(j.smart, j.rules.reviewPlan).review &&
    !(j.test && (j.test.code !== 0 || j.test.stale)) &&
    !deliveredErrors(j).length
  )
}
