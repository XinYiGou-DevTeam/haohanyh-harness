import { metered, type Meter } from '../enhance/usage.js'
import { translate, type TranslationMessage } from '../../i18n/index.js'
import { normalizeBaseUrl, useSettings, type BillingIssue } from '../settings.js'
import { chatProtocolFor } from '../models/detection.js'
import { messagesMetadata, type MessageInput, type ReportMetadata } from './responseMetadata.js'
import { resizeUploadImage } from '../../utils/resizeUploadImage.js'
import { readMessageEvent } from './parseEvent.js'
import { readServerSentEvents } from './sse.js'
import { fetchProvider } from './transport.js'
import type {
  ApiErrorBody,
  CreateMessageRequest,
  FileObject,
  FilePurpose,
  MessageStreamEvent,
} from './types.js'

/** 构建期 API 地址，默认 https://api.deepseek.com；本地开发支持开发服务器代理 */
export const API_ORIGIN = __API_ORIGIN__
const runtimeBaseUrl = () => normalizeBaseUrl(useSettings.getState().baseUrl || API_ORIGIN)
/** Anthropic 兼容接口的前缀 */
export const anthropicApiBase = (baseUrl: string) => normalizeBaseUrl(baseUrl)
const anthropicBaseUrl = () => anthropicApiBase(runtimeBaseUrl())
/** 引用 Files API 上传的图片、调用 Anthropic 兼容 Files API 时必须携带 */
const FILES_BETA = 'files-api-2025-04-14'

export type ApiErrorKind =
  /** 非 2xx 响应 */
  | 'http'
  /** 流中返回的错误帧（如等待生成超时），随后连接关闭 */
  | 'stream'
  /** 请求没有到达服务端（断网、跨域被拦截等） */
  | 'network'
  /** 流在 message_stop 之前结束 */
  | 'interrupted'
  /** 响应不符合协议（如非 SSE 响应） */
  | 'protocol'

export class ApiError extends Error {
  readonly localMessage?: TranslationMessage

  constructor(
    readonly kind: ApiErrorKind,
    message: string | TranslationMessage,
    readonly status?: number,
    readonly billingIssue?: BillingIssue
  ) {
    super(typeof message === 'string' ? message : translate(message.key, message.params))
    this.name = 'ApiError'
    this.localMessage = typeof message === 'string' ? undefined : message
  }
}

// Only recognize errors tied to the input window. A generic 413, a rate limit or an
// invalid output-token parameter must not trigger a second generation request.
const overflowSignals = [
  /(?:^|[^a-z0-9])context[ _-](?:length|window)[ _-](?:limit[ _-])?(?:exceeded|overflow)\b/i,
  /\bmax(?:imum)? (?:supported |allowed )?context (?:length|window) is [\d,]+/i,
  /\b(?:input|prompt|request|messages?)\b.{0,60}\bexceeds?\b.{0,30}\b(?:context (?:length|window)|input token limit)/i,
  /\b(?:input|request|prompt) (?:is )?too (?:long|large) for (?:this|the) model\b/i,
  /\bprompt is too long\b|\binput token count .{0,40}exceeds the maximum/i,
  /上下文(?:长度|窗口)?.{0,8}(?:超出|超过|过长)|(?:超出|超过).{0,8}上下文(?:长度|窗口)/,
]

/** Some providers only supply a structured code, others only a message. */
export function contextOverflowDetail(value: unknown): boolean {
  if (typeof value === 'string') {
    return overflowSignals.some((pattern) => pattern.test(value))
  }
  if (!value || typeof value !== 'object') {
    return false
  }
  const { code, type, message } = value as Record<string, unknown>
  return [code, type, message].some((part) => typeof part === 'string' && contextOverflowDetail(part))
}

// Only retain recognized provider codes in model checks. Messages may echo secrets.
export function billingIssue(body: unknown): BillingIssue | undefined {
  if (!body || typeof body !== 'object') {
    return undefined
  }
  const root = body as Record<string, unknown>
  const nested = root.error && typeof root.error === 'object'
    ? (root.error as Record<string, unknown>)
    : undefined
  for (const code of [nested?.code, root.code, nested?.type, root.error]) {
    if (typeof code !== 'string') {
      continue
    }
    switch (code.trim().toLowerCase()) {
      case 'insufficient_balance':
      case 'insufficient_credits':
      case 'balance_not_enough':
        return 'balance'
      case 'insufficient_quota':
      case 'quota_exceeded':
      case 'quota_exhausted':
        return 'quota'
      case 'subscription_expired':
      case 'subscription_required':
      case 'plan_required':
        return 'subscription'
    }
  }
  return undefined
}

const isErrorBody = (value: unknown): value is ApiErrorBody =>
  typeof value === 'object' &&
  value !== null &&
  'error' in value &&
  typeof (value as ApiErrorBody).error?.message === 'string'

const readErrorResponse = async (
  response: Response,
  kind: 'http' | 'protocol' = 'http',
  fallback = response.statusText
): Promise<ApiError> => {
  const text = await response.text().catch(() => '')
  let message = text || fallback
  let issue: BillingIssue | undefined
  try {
    const body: unknown = JSON.parse(text)
    if (response.status === 402) {
      issue = billingIssue(body)
    }
    if (body && typeof body === 'object' && 'error' in body && contextOverflowDetail(body.error)) {
      message = 'context_length_exceeded'
    } else if (isErrorBody(body)) {
      message = body.error.message
    }
  } catch {
    // 非 JSON 响应体直接展示原文
  }
  return new ApiError(kind, message, response.status, issue)
}

const request = async (base: string, path: string, init: RequestInit, meter?: Meter): Promise<Response> => {
  let response: Response
  try {
    response = await fetchProvider(base, path, init, meter)
  } catch (error) {
    if (init.signal?.aborted) {
      throw error
    }
    throw new ApiError('network', error instanceof Error ? error.message : String(error))
  }
  if (!response.ok) {
    const error = await readErrorResponse(response)
    const auth = new Headers(init.headers)
    const key = auth.get('x-api-key') || auth.get('authorization')?.replace(/^Bearer /, '')
    if (key) {
      error.message = error.message.replaceAll(key, '***')
    }
    throw error
  }
  return response
}

const anthropicHeaders = (apiKey: string, beta: boolean): Record<string, string> => ({
  // DeepSeek 兼容接口的鉴权方式，也可使用 Authorization: Bearer。
  ...(apiKey === '@local' ? { 'X-Haohanyh': '1' } : { 'x-api-key': apiKey }),
  'anthropic-version': '2023-06-01',
  // Files API 和通过 file_id 引用图片时必传；纯文本聊天无需携带。
  ...(beta ? { 'anthropic-beta': FILES_BETA } : {}),
})

function fileHeaders(apiKey: string, revision?: string) {
  return {
    ...anthropicHeaders(apiKey, true),
    ...(apiKey === '@local' ? { 'X-Profile-Revision': revision ?? '' } : {}),
  }
}

/** 用 GET /models 校验 API Key（不产生费用） */
export const verifyApiKey = async (apiKey: string, signal?: AbortSignal): Promise<void> => {
  await request(runtimeBaseUrl(), '/models', {
    method: 'GET',
    headers: { Authorization: `Bearer ${apiKey}` },
    signal,
  })
}

/**
 * POST /anthropic/v1/files 上传附件（不设过期时间，会话里的历史附件一直可用）。
 * purpose 为 null 时不传该字段（图片）；purpose 必须排在 file 之前。
 */
export const uploadFile = async (
  apiKey: string,
  file: File,
  purpose: FilePurpose | null,
  signal?: AbortSignal,
  queued?: { baseUrl: string; chatId: string; chatModel?: string; revision?: string }
): Promise<FileObject> => {
  const current = useSettings.getState()
  const { chatId, baseUrl } = queued ?? current
  const connection = current.connections.find((c) => c.id === chatId)
  // 会话切换不影响排队的上传，原连接本身发生变化时仍需中止。
  if (
    !connection ||
    !apiKey ||
    connection.key !== apiKey ||
    connection.baseUrl !== baseUrl ||
    (queued?.chatModel
      ? connection.revision !== queued.revision ||
        chatProtocolFor(connection, queued.chatModel) !== 'anthropic'
      : chatId !== current.chatId || current.chatProtocol !== 'anthropic')
  ) {
    throw new ApiError('protocol', translate('uiErrorUploadConnectionChanged'))
  }
  const target = anthropicApiBase(baseUrl)
  const form = new FormData()
  if (purpose) {
    form.append('purpose', purpose)
  }
  form.append('file', purpose === null ? await resizeUploadImage(file, signal) : file)
  const response = await request(target, '/files', {
    method: 'POST',
    headers: fileHeaders(apiKey, connection.revision),
    body: form,
    signal,
  })
  return (await response.json()) as FileObject
}

/** DELETE /anthropic/v1/files/{file_id} */
export const deleteFile = async (apiKey: string, fileId: string): Promise<void> => {
  const { connections, chatId } = useSettings.getState()
  await request(anthropicBaseUrl(), `/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: fileHeaders(apiKey, connections.find((c) => c.id === chatId)?.revision),
  })
}

const hasFile = (body: CreateMessageRequest) =>
  body.messages.some(
    (message) =>
      typeof message.content !== 'string' &&
      message.content.some((block) => block.type === 'image' || block.type === 'document')
  )

/**
 * POST /anthropic/v1/messages（stream: true），逐个产出流式事件，收到 message_stop 时结束。
 * ping、保活注释与无法解析的内容不产出；中止请求时抛出 signal 的 AbortError。
 */
export async function* streamMessage(
  apiKey: string,
  body: CreateMessageRequest,
  signal: AbortSignal,
  baseUrl?: string,
  revision?: string,
  onMetadata?: ReportMetadata,
  meter?: Meter
): AsyncGenerator<MessageStreamEvent> {
  const events = messageEvents(
    apiKey,
    body,
    signal,
    baseUrl,
    revision,
    (m) => {
      meter?.metadata(m)
      onMetadata?.(m)
    },
    meter
  )
  yield* metered(events, meter, signal)
}
async function* messageEvents(
  apiKey: string,
  body: CreateMessageRequest,
  signal: AbortSignal,
  baseUrl?: string,
  revision?: string,
  onMetadata?: ReportMetadata,
  meter?: Meter
): AsyncGenerator<MessageStreamEvent> {
  const response = await request(
    baseUrl ? anthropicApiBase(baseUrl) : anthropicBaseUrl(),
    '/messages',
    {
      method: 'POST',
      headers: {
        ...anthropicHeaders(apiKey, hasFile(body)),
        'Content-Type': 'application/json',
        ...(apiKey === '@local' ? { 'X-Profile-Revision': revision ?? '' } : {}),
        ...(apiKey === '@local' ? { 'X-Chat-Protocol': 'anthropic' } : {}),
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({ ...body, stream: true }),
      signal,
    },
    meter
  )
  const contentType = response.headers.get('Content-Type') ?? ''
  if (!response.body || !contentType.includes('text/event-stream')) {
    const error = await readErrorResponse(response, 'protocol', '')
    error.message = error.message.replaceAll(apiKey, '***')
    throw error
  }
  const input: MessageInput = {}
  for await (const { event: eventName, data } of readServerSentEvents(response.body, signal)) {
    let payload: unknown
    try {
      payload = JSON.parse(data)
    } catch {
      if (eventName !== 'error') {
        continue
      }
    }
    if (payload && typeof payload === 'object' && 'error' in payload && contextOverflowDetail(payload.error)) {
      throw new ApiError('stream', 'context_length_exceeded')
    }
    if (isErrorBody(payload)) {
      throw new ApiError('stream', payload.error.message.replaceAll(apiKey, '***'))
    }
    if (eventName === 'error') {
      throw new ApiError('stream', data.replaceAll(apiKey, '***'))
    }
    if (
      payload && typeof payload === 'object' && 'usage' in payload &&
      (!('type' in payload) || payload.type === 'message_delta')
    ) {
      onMetadata?.(messagesMetadata(payload, input))
    }
    const event = readMessageEvent(
      payload && typeof payload === 'object' && !('type' in payload)
        ? { ...payload, type: eventName }
        : payload
    )
    if (!event) {
      continue
    }
    if (event.type === 'message_start') {
      // Some compatible providers omit the cache counters required by the legacy usage parser.
      onMetadata?.(messagesMetadata((payload as { message: unknown }).message, input))
    }
    yield event
    if (event.type === 'message_stop') {
      return
    }
  }
  // 服务端没有提供错误内容时保持为空，不推测断流原因。
  throw new ApiError('interrupted', '')
}
