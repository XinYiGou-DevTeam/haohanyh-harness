import { metered, type Meter } from '../enhance/usage.js'
import { functionTools } from './toolPayload.js'
import {
  IMAGE_QUALITIES,
  normalizeBaseUrl,
  type ImageFormat,
  type ImageQuality,
  type ModelCapabilityOverride,
  type ThinkingLevel,
} from '../settings.js'
import { ApiError, billingIssue, contextOverflowDetail } from './client.js'
import type { StopReason } from './types.js'
import { fetchProvider } from './transport.js'

import { parseListing, type ModelInfo } from '../models/detection.js'
import { checkedThinking } from '../models/reasoning.js'
import { translateCurrentMessage } from '../../i18n/messages.js'
import { alternateStream } from './alternate.js'
import { responseMetadata, type ReportMetadata } from './responseMetadata.js'
import { ChatContent } from './chatContent.js'
import type { ToolDefinition } from './types.js'
import type { ChatProtocol } from '../settings.js'
export type { ModelInfo }
export { mapThinking } from '../models/reasoning.js'
export type ImageRequest = {
  meter?: Meter
  revision?: string
  prompt: string
  model: string
  n: number
  size: string
  quality: ImageQuality
  outputFormat: ImageFormat
  image?: Blob
  images?: Blob[]
  mask?: Blob
  signal?: AbortSignal
  idempotencyKey?: string
}
export type ImageResult = {
  b64Json?: string
  url?: string
  revisedPrompt?: string
  mimeType?: string
  requestId?: string
  expiresAt?: string
}

const headers = (apiKey: string, json = true, revision?: string) => ({
  ...(apiKey === '@local'
    ? { 'X-Haohanyh': '1', 'X-Profile-Revision': revision ?? '' }
    : { Authorization: 'Bearer ' + apiKey }),
  ...(json ? { 'Content-Type': 'application/json' } : {}),
})
const json = async (response: Response, key: string) => {
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    // OpenAI uses error.message, some compatible gateways return { code, message }.
    const message = [body?.error?.message, body?.message, body?.error, response.statusText].find(
      (value): value is string => typeof value === 'string' && !!value.trim()
    )
    const errorCode = body?.code ?? body?.error?.code
    const code = typeof errorCode === 'string' && errorCode ? errorCode + ' · ' : ''
    const retry = response.headers.get('Retry-After')
    const detail =
      code + (message || 'HTTP ' + response.status) + (retry ? ' · Retry-After ' + retry : '')
    throw new ApiError(
      'http',
      contextOverflowDetail(body?.error ?? body) ? 'context_length_exceeded' : detail.replaceAll(key, '***'),
      response.status,
      response.status === 402 ? billingIssue(body) : undefined
    )
  }
  if (!body) {
      throw new ApiError('protocol', translateCurrentMessage('uiErrorGatewayExpectedJson'))
  }
  return body as Record<string, unknown>
}

export const apiBase = (baseUrl: string) => normalizeBaseUrl(baseUrl)

export async function listModels(
  baseUrl: string,
  apiKey: string,
  signal?: AbortSignal,
  protocol: ChatProtocol = 'openai',
  revision?: string
): Promise<ModelInfo[]> {
  const auth: Record<string, string> =
    protocol === 'gemini' && apiKey !== '@local'
      ? { 'x-goog-api-key': apiKey }
      : protocol === 'anthropic' && apiKey !== '@local'
        ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }
        : headers(apiKey, false, revision)
  const response = await fetchProvider(apiBase(baseUrl), '/models', {
    headers: auth,
    cache: 'no-store',
    signal,
  })
  return parseListing(await json(response, apiKey), protocol)
}

export type ChatRequest = {
  meter?: Meter
  onMetadata?: ReportMetadata
  revision?: string
  protocol?: ChatProtocol
  model: string
  messages: Array<{
    role: 'system' | 'user' | 'assistant' | 'tool'
    content: unknown
    reasoning_content?: string
    tool_call_id?: string
    tool_calls?: { id: string; type: 'function'; function: {name: string; arguments: string}; thoughtSignature?: string }[]
  }>
  thinking?: boolean
  thinkingLevel?: ThinkingLevel
  thinkingBudget?: number
  capability?: ModelCapabilityOverride
  maxOutputTokens?: number
  temperature?: number
  topP?: number
  signal?: AbortSignal
  tools?: ToolDefinition[]
}
export type ChatDelta = {
  /** Stable identity and ordering within this request's Responses output. */
  position?: { item: number; index?: number; part?: number }
  activity?: import('./types.js').ProviderActivity
  toolCalls?: Array<{ index: number; id?: string; name?: string; arguments?: string; thoughtSignature?: string }>
  text?: string
  reasoning?: string
  summary?: boolean
  beforeAnswer?: boolean
  reasoningUsed?: boolean
  citations?: Array<{ title?: string; url: string }>
  done?: boolean
  stopReason?: StopReason
  raw?: unknown
}


export const buildChatCompletionBody = (request: ChatRequest): Record<string, unknown> => {
  const body: Record<string, unknown> = {
    model: request.model,
    messages: request.messages,
    stream: true,
    ...(request.meter ? { stream_options: { include_usage: true } } : {}),
    ...checkedThinking(request),
    ...(request.tools?.length ? { tools: functionTools('openai', request.tools) } : {}),
  }
  if (request.maxOutputTokens !== undefined) {
    body[request.capability?.outputTokenField ?? 'max_tokens'] = request.maxOutputTokens
  }
  if (request.capability?.supportsTemperature && request.temperature !== undefined) {
    body.temperature = request.temperature
  }
  if (request.capability?.supportsTopP && request.topP !== undefined) {
    body.top_p = request.topP
  }
  return body
}

export async function* streamChat(
  baseUrl: string,
  apiKey: string,
  request: ChatRequest
): AsyncGenerator<ChatDelta> {
  const { meter, onMetadata } = request
  const events = chatEvents(
    baseUrl,
    apiKey,
    meter
      ? {
          ...request,
          onMetadata(m) {
            meter.metadata(m)
            onMetadata?.(m)
          },
        }
      : request
  )
  yield* metered(events, meter, request.signal)
}
async function* chatEvents(
  baseUrl: string,
  apiKey: string,
  request: ChatRequest
): AsyncGenerator<ChatDelta> {
  if (request.protocol === 'responses' || request.protocol === 'gemini') {
    yield* alternateStream(apiBase(baseUrl), apiKey, request)
    return
  }
  const body = buildChatCompletionBody(request)
  const response = await fetchProvider(apiBase(baseUrl), '/chat/completions', {
    method: 'POST',
    headers: {
      ...headers(apiKey, true, request.revision),
      ...(apiKey === '@local' && request.protocol ? { 'X-Chat-Protocol': request.protocol } : {}),
      'Idempotency-Key': crypto.randomUUID(),
    },
    body: JSON.stringify(body),
    signal: request.signal,
  }, request.meter)
  if (!response.ok) {
    await json(response, apiKey)
    return
  }
  if (!response.body) {
    throw new ApiError('protocol', translateCurrentMessage('uiErrorResponseBodyEmpty'))
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  const content = new ChatContent()
  // 每个流独立按索引合并并行函数参数，等到结束标志后再交给执行层。
  const calls = new Map<number, NonNullable<ChatDelta['toolCalls']>[number]>()
  let buffer = ''
  try {
    let doneSeen = false
    let stopReason: StopReason = 'end_turn'
    // 只有网关省略结束原因时，才将仅返回思考的流视作可续写的截断。
    let hasFinishReason = false
    let sawText = false
    let sawReasoning = false
    const emitLines = function* (lines: string[]): Generator<ChatDelta> {
      for (const line of lines) {
        if (!line.startsWith('data:')) {
          continue
        }
        const data = line.slice(5).trim()
        if (data === '[DONE]') {
          doneSeen = true
          for (const chunk of content.finish()) {
            sawText ||= !!chunk.text?.trim()
            sawReasoning ||= !!chunk.reasoning?.trim()
            if (!chunk.reasoning || request.thinkingLevel !== 'none') {yield chunk}
          }
          if (stopReason === 'tool_use' && calls.size) {
            yield { toolCalls: [...calls.values()].sort((a,b) => a.index - b.index) }
          }
          if (!hasFinishReason && stopReason === 'end_turn' && !calls.size && sawReasoning && !sawText) {
            stopReason = 'max_tokens'
          }
          yield { done: true, stopReason }
          return
        }
        try {
          const event = JSON.parse(data) as Record<string, unknown>
          if (event.error) {
            if (contextOverflowDetail(event.error)) {
              throw new ApiError('stream', 'context_length_exceeded')
            }
            throw new ApiError(
              'stream',
              String(
                (event.error as { message?: string }).message ||
                  translateCurrentMessage('uiErrorGatewayStreamResponse')
              ).replaceAll(apiKey, '***')
            )
          }
          const choices = Array.isArray(event.choices) ? event.choices : []
          if (request.onMetadata && (event.model || event.usage)) {
            const usage = event.usage as Record<string, unknown> | undefined
            request.onMetadata(responseMetadata(event.model, usage?.prompt_tokens, usage?.completion_tokens, usage?.total_tokens))
          }
          const delta = (choices[0]?.delta ?? {}) as Record<string, unknown>
          // [DONE] 也会跟在截断和拒绝之后，这些回复不能触发后续绘图。
          const finish = choices[0]?.finish_reason
          hasFinishReason ||= !!finish
          if (delta.refusal || finish === 'content_filter') {
            stopReason = 'refusal'
          } else if (stopReason === 'end_turn' && finish === 'length') {
            stopReason = 'max_tokens'
          } else if (
            stopReason === 'end_turn' &&
            (finish === 'tool_calls' || finish === 'function_call')
          ) {
            stopReason = 'tool_use'
          }
          const references = [
            ...(Array.isArray(event.citations) ? event.citations : []),
            ...(Array.isArray(delta.annotations) ? delta.annotations : []),
          ]
          const citations = references.flatMap((item): Array<{ title?: string; url: string }> => {
            if (typeof item === 'string' && /^https?:\/\//i.test(item)) {
              return [{ url: item }]
            }
            if (!item || typeof item !== 'object') {
              return []
            }
            const record = item as Record<string, unknown>
            const citation =
              record.url_citation && typeof record.url_citation === 'object'
                ? (record.url_citation as Record<string, unknown>)
                : record
            return typeof citation.url === 'string' && /^https?:\/\//i.test(citation.url)
              ? [
                  {
                    url: citation.url,
                    ...(typeof citation.title === 'string' ? { title: citation.title } : {}),
                  },
                ]
              : []
          })
          if (Array.isArray(delta.tool_calls)) {
            for (const [position, part] of delta.tool_calls.entries()) {
              if (!part || typeof part !== 'object') {
                continue
              }
              const index = Number.isInteger(part.index) ? part.index : position
              const call: NonNullable<ChatDelta['toolCalls']>[number] = calls.get(index) ?? { index }
              if (typeof part.id === 'string' && part.id) {
                call.id = part.id
              }
              if (typeof part.function?.name === 'string' && part.function.name) {
                call.name = part.function.name
              }
              if (typeof part.function?.arguments === 'string') {
                call.arguments = (call.arguments ?? '') + part.function.arguments
              }
              calls.set(index, call)
            }
          }
          const tokens = (event.usage as { completion_tokens_details?: { reasoning_tokens?: number } })?.completion_tokens_details?.reasoning_tokens
          if (tokens && tokens > 0 && request.thinkingLevel !== 'none') {yield { reasoningUsed: true }}
          for (const chunk of content.push(delta)) {
            sawText ||= !!chunk.text?.trim()
            sawReasoning ||= !!chunk.reasoning?.trim()
            if (chunk.reasoning && request.thinkingLevel === 'none') {continue}
            yield chunk.text ? { ...chunk, citations } : chunk
          }
        } catch (error) {
          if (error instanceof ApiError) {
            throw error
          }
        }
      }
    }
    while (true) {
      const { value, done } = await reader.read()
      if (done) {
        break
      }
      buffer += value
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ''
      yield* emitLines(lines)
      if (doneSeen) {
        return
      }
    }
    if (buffer.trim() && !doneSeen) {
      yield* emitLines([buffer])
    }
    if (!doneSeen) {
    throw new ApiError('interrupted', translateCurrentMessage('uiErrorStreamInterruptedRetry'))
    }
  } finally {
    reader.releaseLock()
  }
}

function imageMetadata(body: Record<string, unknown>) {
  const usage = body.usage as Record<string, unknown> | undefined
  return responseMetadata(undefined, usage?.input_tokens, usage?.output_tokens, usage?.total_tokens)
}
function isImageResult(item: unknown) {
  if (!item || typeof item !== 'object') {
    return false
  }
  if ('url' in item && typeof item.url === 'string') {
    try {
      if (['https:', 'http:'].includes(new URL(item.url).protocol)) {
        return true
      }
    } catch {
      // Some gateways supply both an unusable URL and image bytes.
    }
  }
  if (!('b64_json' in item) || typeof item.b64_json !== 'string') {
    return false
  }
  const data = item.b64_json.trim().replace(/^data:image\/[\w.+-]+;base64,/i, '')
  // Decode just the header. Test images do not belong in the user's library.
  try {
    const header = atob(data.slice(0, 24))
    return (
      header.startsWith('\x89PNG\r\n\x1a\n') ||
      header.startsWith('\xff\xd8\xff') ||
      (header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') ||
      header.startsWith('GIF89a') ||
      header.startsWith('GIF87a') ||
      header.slice(4, 12) === 'ftypavif'
    )
  } catch {
    return false
  }
}

// Test the generation endpoint without requiring model-specific sizes or format options.
export async function probeImage(
  base: string,
  key: string,
  model: string,
  signal: AbortSignal,
  revision?: string,
  meter?: Meter
) {
  try {
    const response = await fetchProvider(
      apiBase(base),
      '/images/generations',
      {
        method: 'POST',
        headers: { ...headers(key, true, revision), 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({ model, prompt: 'A blue circle on white.', n: 1 }),
        signal,
      },
      meter
    )
    const body = await json(response, key)
    const count = Array.isArray(body.data) ? body.data.filter(isImageResult).length : 0
    meter?.images(count)
    meter?.metadata(imageMetadata(body))
    meter?.finish('done')
    return count > 0
  } catch (error) {
    meter?.finish(signal.aborted ? 'stopped' : 'failed')
    throw error
  }
}

const dataUrl = (value: string, mimeType: string) =>
  value.startsWith('data:') ? value : `data:${mimeType};base64,${value}`

export async function generateImage(
  baseUrl: string,
  apiKey: string,
  request: ImageRequest
): Promise<ImageResult[]> {
  try {
    const results = await imageResults(baseUrl, apiKey, request)
    request.meter?.finish('done')
    return results
  } catch (error) {
    request.meter?.finish(request.signal?.aborted ? 'stopped' : 'failed')
    throw error
  }
}
async function imageResults(baseUrl: string, apiKey: string, request: ImageRequest) {
  validateImageRequest(request)
  const images = request.images ?? (request.image ? [request.image] : [])
  if (request.mask && images.length === 0) {
    throw new ApiError('protocol', translateCurrentMessage('uiErrorMaskNeedsReference'))
  }
  if (
    images.length > 10 ||
    images.some(
      (image) =>
        !['image/png', 'image/jpeg', 'image/webp'].includes(image.type) ||
        image.size > 20 * 1024 * 1024
    )
  ) {
    throw new ApiError('protocol', translateCurrentMessage('uiErrorReferenceImageFormat'))
  }
  let response: Response
  if (images.length || request.mask) {
    const form = new FormData()
    form.append('model', request.model)
    form.append('prompt', request.prompt)
    form.append('n', String(request.n))
    form.append('size', request.size)
    form.append('quality', request.quality)
    form.append('output_format', request.outputFormat)
    form.append('response_format', 'b64_json')
    for (const image of images) {
      form.append(
        images.length === 1 ? 'image' : 'image[]',
        image,
        'reference.' +
          (image.type === 'image/jpeg' ? 'jpg' : image.type === 'image/webp' ? 'webp' : 'png')
      )
    }
    if (request.mask) {
      form.append('mask', request.mask, 'mask.png')
    }
    response = await fetchProvider(apiBase(baseUrl), '/images/edits', {
      method: 'POST',
      headers: {
        ...headers(apiKey, false, request.revision),
        ...(request.idempotencyKey ? { 'Idempotency-Key': request.idempotencyKey } : {}),
      },
      body: form,
      signal: request.signal,
    }, request.meter)
  } else {
    response = await fetchProvider(apiBase(baseUrl), '/images/generations', {
      method: 'POST',
      headers: {
        ...headers(apiKey, true, request.revision),
        ...(request.idempotencyKey ? { 'Idempotency-Key': request.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        model: request.model,
        prompt: request.prompt,
        n: request.n,
        size: request.size,
        quality: request.quality,
        output_format: request.outputFormat,
        response_format: 'b64_json',
      }),
      signal: request.signal,
    }, request.meter)
  }
  const body = await json(response, apiKey)
  const items = Array.isArray(body.data) ? body.data : []
  request.meter?.images(items.filter(isImageResult).length)
  request.meter?.metadata(imageMetadata(body))
  return items.flatMap((item): ImageResult[] => {
    if (!item || typeof item !== 'object') {
      return []
    }
    const record = item as Record<string, unknown>
    if (!record.b64_json && !record.url) {
      return []
    }
    return [
      {
        requestId:
          typeof body.gateway_request_id === 'string' ? body.gateway_request_id : undefined,
        expiresAt:
          typeof body.oho_result_expires_at === 'string' ? body.oho_result_expires_at : undefined,
        b64Json: typeof record.b64_json === 'string' ? record.b64_json : undefined,
        url: typeof record.url === 'string' ? record.url : undefined,
        revisedPrompt:
          typeof record.revised_prompt === 'string' ? record.revised_prompt : undefined,
        mimeType: `image/${request.outputFormat}`,
      },
    ]
  })
}

export function validateImageRequest(
  request: Pick<ImageRequest, 'prompt' | 'model' | 'n' | 'size' | 'quality' | 'outputFormat'>
): void {
  if (!request.prompt.trim()) {
    throw new ApiError('protocol', translateCurrentMessage('uiErrorImagePromptRequired'))
  }
  if (!request.model.trim()) {
    throw new ApiError('protocol', translateCurrentMessage('uiErrorImageModelRequired'))
  }
  if (!Number.isInteger(request.n) || request.n < 1 || request.n > 4) {
    throw new ApiError('protocol', translateCurrentMessage('uiErrorImageCountInvalid'))
  }
  if (!/^(auto|\d{2,5}x\d{2,5})$/.test(request.size)) {
    throw new ApiError('protocol', translateCurrentMessage('uiErrorImageSizeUnsupported'))
  }
  if (!IMAGE_QUALITIES.includes(request.quality)) {
    throw new ApiError('protocol', translateCurrentMessage('uiErrorImageQualityUnsupported'))
  }
  if (!['png', 'jpeg', 'webp'].includes(request.outputFormat)) {
    throw new ApiError('protocol', translateCurrentMessage('uiErrorImageFormatUnsupported'))
  }
}

export async function resolveImageData(
  result: ImageResult,
  signal?: AbortSignal
): Promise<{ dataUrl: string; mimeType: string; persisted: boolean }> {
  const mimeType = result.mimeType ?? 'image/png'
  if (result.b64Json) {
    return { dataUrl: dataUrl(result.b64Json, mimeType), mimeType, persisted: true }
  }
  if (!result.url || !/^https?:\/\//i.test(result.url)) {
    return { dataUrl: '', mimeType, persisted: false }
  }
  try {
    const response = await fetch(result.url, { signal })
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`)
    }
    const blob = await response.blob()
    const bytes = await blob.arrayBuffer()
    let binary = ''
    for (const byte of new Uint8Array(bytes)) {
      binary += String.fromCharCode(byte)
    }
    return {
      dataUrl: `data:${blob.type || mimeType};base64,${btoa(binary)}`,
      mimeType: blob.type || mimeType,
      persisted: true,
    }
  } catch {
    return { dataUrl: result.url, mimeType, persisted: false }
  }
}
