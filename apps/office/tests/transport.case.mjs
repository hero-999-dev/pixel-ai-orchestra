import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs'
import path from 'node:path'
import { temp, agent, testImage } from './helpers.mjs'
import { readMeter, captureMeter, combineMeters } from '../lib/meter.mjs'
import {
  cliCommand,
  cliResponse,
  apiTurn,
  apiRequest,
  providerFailure,
  publicEnv,
  runProcess,
  cursorHealth,
  retryAt,
} from '../lib/runner.mjs'
import { decodePhoto } from '../lib/workspace.mjs'
const signal = new AbortController().signal
const key = 'dummy-for-test-only'
const response = (o, code = 0) => ({
  code,
  stdout: typeof o === 'string' ? o : JSON.stringify(o),
  stderr: '',
})
const picture = decodePhoto(testImage)
const payload = '{"answer":"ok","usage":{"total_tokens":99999}}'
const parse = (a, val, dir = '.') => cliResponse(agent(a), response(val), dir)
const testMeter = (meter, i, o, c) => {
  assert.equal(meter.in, i)
  assert.equal(meter.out, o)
  assert.equal(meter.total, i + o)
  assert.equal(meter.cached, c)
}
test('Antigravity receives a single structured input without a workspace read', (t) => {
  const dir = temp(t),
    message = 'Two lines\nTürkçe ve emoji 🌙'
  const spec = cliCommand(agent('neon'), message, [], dir)
  assert.equal(spec.args[spec.args.indexOf('--input-format') + 1], 'stream-json')
  assert.deepEqual(JSON.parse(spec.input), { event: 'user', message: { content: message } })
  assert.equal(spec.input.trim().split('\n').length, 1)
  assert.deepEqual(fs.readdirSync(dir), [])
  const stream = [
    { event: 'init' },
    { event: 'step_update', step_update: { state: 'ACTIVE', text_delta: 'partial' } },
    {
      event: 'result',
      result: { status: 'SUCCESS', response: 'final', usage: { input_tokens: 40, output_tokens: 8 } },
    },
  ]
  const out = parse('neon', stream.map((v) => JSON.stringify(v)).join('\r\n'))
  assert.equal(out.text, 'final')
  assert.equal(out.usage.total, 48)
  assert.throws(
    () =>
      parse(
        'neon',
        JSON.stringify({ event: 'result', result: { status: 'ERROR', error: 'resource_exhausted' } }),
      ),
    (e) => e.code === 'quota',
  )
})
test('Vibe rejects truncated content and errors even if stdout and exit status look usable', (t) => {
  const dir = temp(t)
  fs.mkdirSync(path.join(dir, 'meter'))
  const write = (o) =>
    fs.writeFileSync(
      path.join(dir, 'meter', 'export.json'),
      JSON.stringify({ ...o, usage: { total_tokens: 9 } }),
    )
  for (const outcome of ['length', 'token_limit', 'turn_limit', 'deadline', 'price_limit']) {
    write({ outcome })
    assert.throws(
      () => parse('vibeGlm', 'incomplete', dir),
      (e) => e.code === 'invalid' && e.usage.total === 9,
    )
  }
  write({ outcome: 'infrastructure_failure', error: { message: 'out of credits' } })
  assert.throws(
    () => parse('mistral', 'partial', dir),
    (e) => e.code === 'quota' && e.usage.total === 9,
  )
})
test('incomplete API responses keep meters for analytics but cannot become an accepted answer', async () => {
  for (const data of [
    { status: 'incomplete', output_text: 'partial' },
    { stop_reason: 'max_tokens', content: [{ type: 'text', text: 'partial' }] },
    { choices: [{ finish_reason: 'length', message: { content: 'partial' } }] },
  ]) {
    const transport = async () => Response.json({ ...data, usage: { total_tokens: 345 } })
    await assert.rejects(
      apiTurn(agent('apiOpen'), 'test', [], signal, key, transport),
      (e) => e.code === 'invalid' && e.usage.total === 345,
    )
  }
  for (const data of [null, { output: 'noise' }, { content: 'not an array' }]) {
    await assert.rejects(
      apiTurn(agent('apiOpen'), 'test', [], signal, key, async () => Response.json(data)),
      (e) => e.code === 'invalid',
    )
  }
})
test('Windows subprocess output caps count UTF-8 bytes from the first chunk', async () => {
  const run = (maxBytes) =>
    runProcess(process.execPath, ['-e', 'process.stdout.write("abc🌙")'], { maxBytes })
  assert.equal((await run(7)).stdout, 'abc🌙')
  await assert.rejects(run(6), (e) => e.code === 'size')
  await assert.rejects(
    runProcess(process.execPath, ['-e', 'setTimeout(()=>{},10000)'], { timeout: 100 }),
    (e) => e.code === 'timeout',
  )
})
test('Claude adds read and write cache once. Text payload cannot inject counters', () => {
  const val = {
    type: 'result',
    result: payload,
    total_cost_usd: 0.19,
    modelUsage: { 'claude-opus-5-5': {} },
    usage: {
      input_tokens: 50,
      cache_read_input_tokens: 25,
      cache_creation_input_tokens: 10,
      output_tokens: 30,
    },
  }
  const r = parse('opus', val)
  assert.equal(r.text, payload)
  testMeter(r.usage, 85, 30, 25)
  assert.equal(r.usage.referenceUsd, 0.19)
  assert.equal(r.usage.effective, 'claude-opus-5-5')
  const ndjson = [{ type: 'assistant', message: { usage: { input_tokens: 1000 } } }, val]
    .map((x) => JSON.stringify(x))
    .join('\r\n')
  assert.deepEqual(parse('opus', ndjson), r)
})
test('Codex consumes final turn counters only. Cache and reasoning are already included', (t) => {
  const dir = temp(t)
  const data = [
    { type: 'turn.started' },
    { type: 'item.completed', item: { type: 'agent_message', text: payload } },
    {
      type: 'turn.completed',
      usage: {
        input_tokens: 24763,
        cached_input_tokens: 24448,
        output_tokens: 122,
        reasoning_output_tokens: 25,
      },
    },
  ]
    .map((x) => JSON.stringify(x))
    .join('\n')
  const r = parse('astra', data, dir)
  assert.equal(r.text, payload)
  testMeter(r.usage, 24763, 122, 24448)
  assert.equal(r.usage.reasoning, 25)
  fs.writeFileSync(path.join(dir, 'answer.txt'), 'last')
  assert.equal(parse('astra', data, dir).text, 'last')
})
test('Antigravity leaves cache reads out of input and total, thinking stays inside output (PAO-50A)', () => {
  const r = parse('neon', {
    status: 'SUCCESS',
    response: payload,
    usage: {
      input_tokens: 10302,
      output_tokens: 582,
      thinking_tokens: 551,
      cache_read_tokens: 8113,
      total_tokens: 10884,
    },
  })
  assert.equal(r.text, payload)
  testMeter(r.usage, 18415, 582, 8113)
  assert.equal(r.usage.reasoning, 551)
})
test('Cursor camel case includes separate cache totals', () => {
  const r = parse('grok', {
    type: 'result',
    result: 'hi',
    usage: {
      inputTokens: 16,
      outputTokens: 20,
      cacheReadTokens: 80,
      cacheWriteTokens: 12,
      reasoningTokens: 2,
    },
  })
  testMeter(r.usage, 108, 20, 80)
})
test('Grok structured CLI response keeps output separate', () => {
  const r = parse('xgrok', {
    response: payload,
    usage: { prompt_tokens: 44, completion_tokens: 21, total_tokens: 65 },
  })
  testMeter(r.usage, 44, 21)
  assert.equal(r.text, payload)
})
test('Vibe and GLM read export.json counters, excluding the session journal', (t) => {
  const dir = temp(t)
  fs.mkdirSync(path.join(dir, 'meter'))
  fs.writeFileSync(
    path.join(dir, 'meter', 'export.json'),
    JSON.stringify({
      outcome: 'finished',
      usage: { input_tokens: 100, output_tokens: 50, cached_input_tokens: 20, total_tokens: 150 },
      cost_usd: 0.0023,
      config: { token: 'never disclosed' },
    }),
  )
  for (const name of ['vibeGlm', 'mistral']) {
    const r = parse(name, payload, dir)
    testMeter(r.usage, 100, 50, 20)
    assert.equal(r.usage.referenceUsd, 0.0023)
    assert.ok(!JSON.stringify(r.usage).includes('never disclosed'))
  }
})
test('Vibe fallback uses a text-only estimate, never counters embedded in an answer', (t) => {
  const r = parse('vibeGlm', payload, temp(t))
  assert.equal(r.usage, undefined)
  const u = captureMeter({ mode: 'live', pool: 'mistral' }, r.usage, 'prompt', r.text)
  assert.equal(u.source, 'estimated')
  assert.ok(u.total > 0 && u.total < 100)
})
test('negative, non-numeric and impossible counters do not become zero', () => {
  for (const value of [-1, Infinity, NaN, true, '50', null, Number.MAX_SAFE_INTEGER]) {
    assert.equal(readMeter('codex', { usage: { input_tokens: value, total_tokens: value } }), undefined)
  }
  assert.equal(captureMeter({ mode: 'live' }, undefined, 'No response', '').source, 'unknown')
  assert.equal(captureMeter({ mode: 'live' }, { in: 120 }, 'ignored', '').source, 'partial')
})
test('multiple complete turns aggregate without invented partial values', () => {
  assert.equal(combineMeters([]), undefined)
  const a = combineMeters([
    { in: 100, out: 10, total: 110, reasoning: 2 },
    { in: 65, out: 20, total: 85 },
  ])
  assert.deepEqual(a, { in: 165, out: 30, total: 195 })
})
for (const [id, pool, flag, style] of [
  ['astra', 'codex', '--json', null],
  ['opus', 'claude', '--output-format', 'json'],
  ['grok', 'cursor', '--output-format', 'json'],
  ['neon', 'google', '--output-format', 'stream-json'],
  ['vibeGlm', 'mistral', '--output-dir', 'meter'],
  ['xgrok', 'grok', '--output-format', 'json'],
])
  test(pool + ' CLI uses a structured meter, never places the user text in the process arguments', (t) => {
    const folder = temp(t),
      a = agent(id)
    const { args, input } = cliCommand(a, 'a private user message', [], folder)
    assert.ok(args.includes(flag))
    if (style) assert.equal(args[args.indexOf(flag) + 1], style)
    if (a.model) assert.ok(args.includes(a.model))
    assert.ok(!args.join(' ').includes('a private user message'))
    assert.ok(
      input.includes('a private user message') ||
        fs.readFileSync(path.join(folder, 'brief.md'), 'utf8') === 'a private user message',
    )
    if (id === 'vibeGlm') assert.equal(args[args.indexOf('--model') + 1], 'glm-5-3')
  })
test('Claude and Codex both receive actual image attachments on the appropriate channel', (t) => {
  const dir = temp(t)
  const anthropic = cliCommand(agent('opus'), 'a', [picture], dir)
  const msg = JSON.parse(anthropic.input)
  assert.equal(msg.message.content[0].source.data, picture.bytes.toString('base64'))
  const codex = cliCommand(agent('astra'), 'a', [picture], dir)
  assert.deepEqual(fs.readFileSync(codex.args[codex.args.indexOf('--image') + 1]), picture.bytes)
})
for (const id of ['apiOpen', 'apiClaude', 'apiGem', 'apiGLM', 'apiMist', 'apiX', 'glm'])
  test(id + ' uses the correct prompt and captures service counters over an injected transport', async () => {
    const a = { ...agent(id), model: 'fixture-model' }
    const photos = ['apiOpen', 'apiClaude', 'apiGem'].includes(id) ? [picture] : []
    const r = await apiTurn(a, 'test', photos, signal, key, async (url, o) => {
      assert.match(url, /^https:\/\//)
      assert.equal(o.redirect, 'error')
      assert.ok(!o.body.includes(key))
      assert.ok(o.headers.authorization === 'Bearer ' + key || o.headers['x-api-key'] === key)
      const b = JSON.parse(o.body)
      assert.equal(b.model, 'fixture-model')
      if (photos.length) assert.ok(o.body.includes(picture.bytes.toString('base64')))
      if (id === 'glm') assert.ok(url.includes('/coding/'))
      if (id === 'apiGLM') assert.ok(!url.includes('/coding/'))
      const data =
        id === 'apiOpen'
          ? {
              output: [{ type: 'message', content: [{ type: 'output_text', text: payload }] }],
              usage: { input_tokens: 15, output_tokens: 25 },
            }
          : id === 'apiClaude'
            ? { content: [{ type: 'text', text: payload }], usage: { input_tokens: 15, output_tokens: 25 } }
            : {
                choices: [{ message: { content: payload } }],
                usage: { prompt_tokens: 15, completion_tokens: 25 },
              }
      return Response.json(data)
    })
    assert.equal(r.text, payload)
    testMeter(r.usage, 15, 25)
  })
test('blocked API requests keep the retry clock, diagnostics never expose credentials', async () => {
  const started = Date.now()
  await assert.rejects(
    apiTurn(agent('glm'), 'hello', [], signal, key, async () =>
      Response.json({ error: { message: key } }, { status: 429, headers: { 'retry-after': '120' } }),
    ),
    (e) => e.code === 'quota' && e.until >= started + 120000 && !e.message.includes(key),
  )
  assert.equal(providerFailure(401, '').code, 'auth')
  assert.equal(providerFailure(1, 'Unknown model').code, 'model')
  assert.equal(providerFailure(1, 'quota exhausted; retry in 10 minutes').code, 'quota')
  assert.throws(
    () => apiRequest(agent('glm'), 'a', [], ''),
    (e) => e.code === 'auth',
  )
  assert.equal(retryAt('0'), null)
  assert.equal(retryAt('9999999999'), null)
})
test('the word quota in a successful response never triggers a handoff', () => {
  const r = parse('opus', { type: 'result', result: '429 rate limit explained' })
  assert.equal(r.text, '429 rate limit explained')
  assert.throws(
    () => parse('opus', { type: 'result', is_error: true, result: '429 rate limit explained' }),
    (e) => e.code === 'quota',
  )
})
test('echoed task content and token counts in a failed stream do not manufacture a sleeping account', () => {
  const response = {
    code: 1,
    stderr: '',
    stdout: JSON.stringify({
      event: 'user',
      message: { content: 'Explain 429. Quota exceeded or invalid model?' },
    }),
  }
  assert.throws(
    () => cliResponse(agent('neon'), response, '.'),
    (e) => e.code === 'provider',
  )
  assert.throws(
    () =>
      parse('neon', {
        event: 'result',
        result: {
          status: 'FAILED',
          error: { message: 'unclassified' },
          usage: { input_tokens: 429, output_tokens: 1 },
          response: 'Quota exceeded',
        },
      }),
    (e) => e.code === 'provider' && e.usage.total === 430,
  )
  assert.throws(
    () => cliResponse(agent('neon'), { ...response, stdout: 'Error: quota exhausted' }, '.'),
    (e) => e.code === 'quota',
  )
  assert.throws(
    () =>
      cliResponse(
        agent('astra'),
        { ...response, stdout: JSON.stringify({ type: 'error', message: 'authentication required' }) },
        '.',
      ),
    (e) => e.code === 'auth',
  )
  assert.equal(providerFailure(1, 'request timed out').code, 'timeout')
  assert.equal(providerFailure(1, 'model service temporarily unavailable').code, 'provider')
})
test('failed responses can still report usage and cost', async () => {
  await assert.rejects(
    apiTurn(agent('glm'), 'a', [], signal, key, async () =>
      Response.json({ usage: { input_tokens: 90, output_tokens: 5 } }),
    ),
    (e) => e.code === 'invalid' && e.usage.total === 95,
  )
})
test('public process environment excludes tokens, keys and runtime injection options', () => {
  process.env.OFFICE_TEST_KEY = 'temporary'
  process.env.OFFICE_TEST_TOKEN = 'temporary'
  const env = publicEnv()
  assert.equal(env.OFFICE_TEST_KEY, undefined)
  assert.equal(env.OFFICE_TEST_TOKEN, undefined)
  assert.ok(!env.NODE_OPTIONS && !env.ELECTRON_RUN_AS_NODE)
  delete process.env.OFFICE_TEST_KEY
  delete process.env.OFFICE_TEST_TOKEN
})
test('a process launched with stdin receives the exact payload and cancellation stops it', async () => {
  const p = await runProcess(process.execPath, ['-e', 'process.stdin.pipe(process.stdout)'], {
    input: 'şğü🌱',
  })
  assert.equal(p.code, 0)
  assert.equal(p.stdout, 'şğü🌱')
  const c = new AbortController()
  const hanging = runProcess(process.execPath, ['-e', 'setTimeout(()=>{},25000)'], { signal: c.signal })
  c.abort()
  await assert.rejects(hanging, (e) => e.code === 'cancelled')
})
test('Cursor preflight consumes no prompts and stores no user identifier', async () => {
  const spec = { bin: 'agent', baseArgs: [] }
  const out = await cursorHealth(
    signal,
    async (bin, args) => {
      assert.deepEqual(args, ['models'])
      return response('composer-2.5 Grok grok-4.7-medium\nsomeone@example.test')
    },
    spec,
  )
  assert.equal(out.access, 'catalogue')
  assert.deepEqual(out.models, ['composer-2.5', 'grok-4.7-medium'])
  assert.ok(!JSON.stringify(out).includes('@'))
  assert.equal(
    (await cursorHealth(signal, async () => response('Authentication required', 1), spec)).access,
    'signed_out',
  )
})

test('chunked response budgets reject oversized payloads and keep authoritative status headers', async () => {
  let stopped = 0
  const stream = () =>
    new ReadableStream({
      start(c) {
        c.enqueue(new Uint8Array(2 * 1024 * 1024))
        c.enqueue(new Uint8Array(2 * 1024 * 1024 + 1))
      },
      cancel() {
        stopped++
      },
    })
  const a = agent('glm')
  await assert.rejects(
    apiTurn(a, 'test', [], signal, key, async () => new Response(stream())),
    { code: 'invalid' },
  )
  await assert.rejects(
    apiTurn(
      a,
      'test',
      [],
      signal,
      key,
      async () =>
        new Response(stream(), {
          status: 429,
          headers: { 'retry-after': '90', 'content-length': '5000000' },
        }),
    ),
    (e) => e.code === 'quota' && e.until > Date.now() + 80000,
  )
  assert.equal(stopped, 2)
})
test('a provider can be cancelled or time out after the response headers', async () => {
  const a = agent('apiGem')
  for (const manual of [true, false]) {
    let stopped = false
    const c = new AbortController()
    const stream = new ReadableStream({
      start(s) {
        s.enqueue(new TextEncoder().encode('{"content":'))
      },
      cancel() {
        stopped = true
      },
    })
    const keepAlive = setTimeout(() => c.abort(), manual ? 30 : 3000)
    try {
      await assert.rejects(
        apiTurn(a, 'test', [], c.signal, key, async () => new Response(stream), manual ? 4000 : 30),
        { code: manual ? 'cancelled' : 'timeout' },
      )
      assert.ok(stopped)
    } finally {
      clearTimeout(keepAlive)
    }
  }
})
test('malformed provider bytes and dropped streams cannot produce a partial delivery', async () => {
  const a = agent('apiMist')
  await assert.rejects(
    apiTurn(a, 'test', [], signal, key, async () => new Response(new Uint8Array([0xff, 0xff]))),
    { code: 'invalid' },
  )
  await assert.rejects(
    apiTurn(
      a,
      'test',
      [],
      signal,
      key,
      async () =>
        new Response(
          new ReadableStream({
            start(s) {
              s.error(Error('disconnected'))
            },
          }),
        ),
    ),
    { code: 'network' },
  )
})
