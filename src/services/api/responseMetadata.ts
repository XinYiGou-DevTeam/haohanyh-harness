// Explicit metadata projection only. No fallback to the requested model or inference from text.
// input is inclusive across protocols. Cache counters are subdivisions of it.
export type ResponseMetadata = {
  model?: string
  input?: number
  output?: number
  total?: number
  cacheRead?: number
  cacheWrite?: number
}
export type ReportMetadata = (metadata: ResponseMetadata) => void
const count = (value: unknown) =>
  Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : undefined
export function responseMetadata(
  model: unknown,
  input: unknown,
  output: unknown,
  total?: unknown,
  cacheRead?: unknown,
  cacheWrite?: unknown
): ResponseMetadata {
  return {
    model: typeof model === 'string' && model.trim() ? model : undefined,
    input: count(input),
    output: count(output),
    ...(count(total) === undefined ? {} : { total: count(total) }),
    ...(count(cacheRead) === undefined ? {} : { cacheRead: count(cacheRead) }),
    ...(count(cacheWrite) === undefined ? {} : { cacheWrite: count(cacheWrite) }),
  }
}
export function openAIUsage(model: unknown, usage?: Record<string, unknown>) {
  const details = (usage?.prompt_tokens_details ?? usage?.input_tokens_details) as
    | Record<string, unknown>
    | undefined
  const input = count(usage?.prompt_tokens) ?? count(usage?.input_tokens)
  const miss = count(usage?.prompt_cache_miss_tokens)
  const hit =
    count(usage?.prompt_cache_hit_tokens) ??
    count(details?.cached_tokens) ??
    count(usage?.cached_tokens) ??
    count(usage?.cache_read_input_tokens) ??
    (input !== undefined && miss !== undefined ? count(input - miss) : undefined)
  return responseMetadata(
    model,
    input ?? (hit !== undefined && miss !== undefined ? hit + miss : undefined),
    usage?.completion_tokens ?? usage?.output_tokens,
    usage?.total_tokens,
    hit,
    count(details?.cache_write_tokens) ??
      count(details?.cache_creation_tokens) ??
      count(details?.cache_creation_input_tokens) ??
      count(usage?.cache_write_tokens) ??
      count(usage?.cache_creation_input_tokens)
  )
}
// Messages can send fresh input at message_start and cache fields in later deltas.
// Merge the individual counters before normalizing to inclusive input.
export type MessageInput = { fresh?: number; cacheRead?: number; cacheWrite?: number }
export function messagesMetadata(raw: unknown, previous: MessageInput = {}) {
  const data = raw as { model?: unknown; usage?: Record<string, unknown> }
  const usage = data.usage
  const result = responseMetadata(
    data.model,
    usage?.input_tokens,
    usage?.output_tokens,
    undefined,
    usage?.cache_read_input_tokens,
    usage?.cache_creation_input_tokens
  )
  previous.fresh = result.input ?? previous.fresh
  previous.cacheRead = result.cacheRead ?? previous.cacheRead
  previous.cacheWrite = result.cacheWrite ?? previous.cacheWrite
  if (previous.fresh !== undefined) {
    result.input = count(previous.fresh + (previous.cacheWrite ?? 0) + (previous.cacheRead ?? 0))
  }
  return result
}
