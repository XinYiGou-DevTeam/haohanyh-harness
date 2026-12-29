// Explicit metadata projection only. No fallback to the requested model or inference from text.
export type ResponseMetadata = { model?: string; input?: number; output?: number; total?: number }
export type ReportMetadata = (metadata: ResponseMetadata) => void
const count = (value: unknown) =>
  Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : undefined
export function responseMetadata(
  model: unknown,
  input: unknown,
  output: unknown,
  total?: unknown
): ResponseMetadata {
  return {
    model: typeof model === 'string' && model.trim() ? model : undefined,
    input: count(input),
    output: count(output),
    ...(count(total) === undefined ? {} : { total: count(total) }),
  }
}
export function messagesMetadata(raw: unknown) {
  const data = raw as { model?: unknown; usage?: Record<string, unknown> }
  const usage = data.usage
  const result = responseMetadata(data.model, usage?.input_tokens, usage?.output_tokens)
  if (result.input !== undefined) {
    result.input = count(
      result.input +
        (count(usage?.cache_creation_input_tokens) ?? 0) +
        (count(usage?.cache_read_input_tokens) ?? 0)
    )
  }
  return result
}
