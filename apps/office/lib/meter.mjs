// Only counters from CLI envelopes or transport metadata belong here. The assistant's text is never a meter.
const first = (...values) => values.find((v) => Number.isSafeInteger(v) && v >= 0 && v < 1e12)
const amount = (...values) => values.find((v) => Number.isFinite(v) && v >= 0 && v < 1e7)
const modelId = (value) =>
  typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,127}$/.test(value) ? value : undefined

export function readMeter(pool, envelope) {
  if (!envelope || typeof envelope !== 'object') return
  const u = envelope.usage || envelope.token_usage || envelope.tokenUsage || envelope.usageMetadata || {}
  const extraInput = ['claude', 'anthropicApi', 'cursor', 'google'].includes(pool)
  const read = first(
    u.cache_read_input_tokens,
    u.cacheReadTokens,
    u.cached_input_tokens,
    u.cache_read_tokens,
    u.input_tokens_details?.cached_tokens,
    u.prompt_tokens_details?.cached_tokens,
    u.cachedContentTokenCount,
  )
  const written = first(u.cache_creation_input_tokens, u.cacheWriteTokens, u.cache_write_tokens)
  const raw = first(u.in, u.input_tokens, u.inputTokens, u.prompt_tokens, u.promptTokens, u.promptTokenCount)
  const input = raw == null ? undefined : raw + (extraInput ? (read || 0) + (written || 0) : 0)
  const output = first(
    u.out,
    u.output_tokens,
    u.outputTokens,
    u.completion_tokens,
    u.completionTokens,
    u.candidatesTokenCount,
  )
  const reasoning = first(
    u.reasoning_output_tokens,
    u.output_tokens_details?.reasoning_tokens,
    u.reasoningTokens,
    u.thinking_tokens,
    u.completion_tokens_details?.reasoning_tokens,
  )
  const explicit = first(u.total, u.total_tokens, u.totalTokens, u.totalTokenCount)
  // The Google CLI leaves cache reads out of its own total as well (PAO-50A).
  const short = pool === 'google' && explicit != null && explicit < (input || 0) + (output || 0)
  const total = short
    ? (input || 0) + (output || 0)
    : (explicit ?? (input != null && output != null ? input + output : undefined))
  const referenceUsd = amount(
    envelope.total_cost_usd,
    envelope.cost_usd,
    envelope.cost?.total_usd,
    u.cost_usd,
  )
  const effective =
    modelId(envelope.model) ||
    (Object.keys(envelope.modelUsage || {}).length === 1
      ? modelId(Object.keys(envelope.modelUsage)[0])
      : undefined)
  if ([total, input, output, referenceUsd].every((n) => n == null)) return
  return { in: input, out: output, total, cached: read, written, reasoning, referenceUsd, effective }
}

// PAO-70A rule 7: `usage` covers one turn of the main agent. `modelUsage` of the
// last result covers the whole run with every sub-agent, so it is read once.
export function runMeter(envelope) {
  const own = readMeter('claude', envelope)
  const rows = Object.values(envelope?.modelUsage || {})
  const known = rows.length && rows.every((r) => first(r?.inputTokens) != null && first(r?.outputTokens) != null)
  // Without it the sub-agents are missing: never pass that off as the whole.
  if (!known) return own && { ...own, total: undefined, partial: true }
  const sum = (field) => rows.reduce((n, r) => n + (first(r[field]) || 0), 0)
  return readMeter('claude', {
    model: envelope.model,
    modelUsage: envelope.modelUsage,
    total_cost_usd: envelope.total_cost_usd,
    usage: {
      input_tokens: sum('inputTokens'),
      output_tokens: sum('outputTokens'),
      cache_read_input_tokens: sum('cacheReadInputTokens'),
      cache_creation_input_tokens: sum('cacheCreationInputTokens'),
    },
  })
}

export function combineMeters(meters) {
  const valid = meters.filter(Boolean)
  if (!valid.length) return
  const out = {}
  for (const field of ['in', 'out', 'total', 'cached', 'written', 'reasoning', 'referenceUsd']) {
    if (valid.every((m) => m[field] != null)) out[field] = valid.reduce((sum, m) => sum + m[field], 0)
  }
  if (valid[0].effective && valid.every((m) => m.effective === valid[0].effective))
    out.effective = valid[0].effective
  return out
}

// A labelled text-only fallback. It cannot see CLI system prompts, reasoning, tool output or image tokens.
export function estimateText(text) {
  if (typeof text !== 'string' || !text) return 0
  return Math.ceil(Buffer.byteLength(text, 'utf8') / 3.6)
}

export function captureMeter(ticket, usage, prompt, answer) {
  const reported = readMeter(ticket.pool, { usage })
  const ref = amount(usage?.referenceUsd, reported?.referenceUsd)
  const input = first(usage?.in, reported?.in)
  const output = first(usage?.out, reported?.out)
  const total = usage?.partial ? undefined : first(usage?.total, reported?.total)
  const estimate = answer && total == null
  const source =
    ticket.mode === 'demo'
      ? 'demo'
      : total != null
        ? 'reported'
        : estimate
          ? 'estimated'
          : input != null || output != null
            ? 'partial'
            : 'unknown'
  if (!answer && source === 'demo' && total == null) return { source: 'unknown' }
  return {
    source,
    in: input ?? (estimate ? estimateText(prompt) : undefined),
    out: output ?? (estimate ? estimateText(answer) : undefined),
    total:
      total ?? (estimate ? (input ?? estimateText(prompt)) + (output ?? estimateText(answer)) : undefined),
    cached: first(usage?.cached, reported?.cached),
    written: first(usage?.written, reported?.written),
    reasoning: first(usage?.reasoning, reported?.reasoning),
    referenceUsd: ref,
    effective: modelId(usage?.effective) || reported?.effective,
  }
}
