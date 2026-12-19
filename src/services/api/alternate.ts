import type { ChatRequest, ChatDelta } from './openai.js'
import { ApiError, billingIssue } from './client.js'
import { readServerSentEvents } from './sse.js'
import { checkedThinking } from '../models/reasoning.js'
import { translateCurrentMessage } from '../../i18n/messages.js'
import { fetchProvider } from './transport.js'

function parts(content: unknown, gemini: boolean) {
  const items = Array.isArray(content) ? content : [{ type: 'text', text: content }]
  return items.map((item) => {
    if (item.type === 'image_url') {
      const url = String(item.image_url.url)
      if (!gemini) {
        return { type: 'input_image', image_url: url }
      }
      const match = /^data:(image\/[\w+.-]+);base64,(.+)$/.exec(url)
      if (!match) {
        throw new ApiError('protocol', translateCurrentMessage('uiErrorGeminiInlineImageRequired'))
      }
      return { inlineData: { mimeType: match[1], data: match[2] } }
    }
    return gemini ? { text: item.text } : { type: 'input_text', text: item.text }
  })
}
export function alternateBody(r: ChatRequest) {
  if (r.search) {
    throw new ApiError('protocol', translateCurrentMessage('uiErrorSearchNotEnabled'))
  }
  const fields = checkedThinking(r)
  if (r.protocol === 'gemini') {
    const system = r.messages
      .filter((m) => m.role === 'system')
      .flatMap((m) => parts(m.content, true))
    return {
      contents: r.messages
        .filter((m) => m.role !== 'system')
        .map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: parts(m.content, true),
        })),
      systemInstruction: system.length ? { parts: system } : undefined,
      generationConfig: { maxOutputTokens: r.maxOutputTokens, ...fields },
    }
  }
  const effort =
    fields.reasoning_effort ??
    (r.capability?.thinkingProtocol === 'deepseek-effort' && r.thinkingLevel === 'none'
      ? 'none'
      : undefined)
  return {
    model: r.model,
    stream: true,
    store: false,
    input: r.messages.map((m) => ({
      ...m,
      content: Array.isArray(m.content) ? parts(m.content, false) : m.content,
    })),
    max_output_tokens: r.maxOutputTokens,
    ...(effort ? { reasoning: { effort } } : {}),
  }
}
export async function* alternateStream(
  base: string,
  key: string,
  r: ChatRequest
): AsyncGenerator<ChatDelta> {
  const gemini = r.protocol === 'gemini'
  const path = gemini
    ? '/models/' +
      encodeURIComponent(r.model.replace(/^models\//, '')) +
      ':streamGenerateContent?alt=sse'
    : '/responses'
  const auth: Record<string, string> =
    key === '@local'
      ? { 'X-Haohanyh': '1', 'X-Profile-Revision': r.revision ?? '' }
      : gemini
        ? { 'x-goog-api-key': key }
        : { Authorization: 'Bearer ' + key }
  const response = await fetchProvider(base, path, {
    method: 'POST',
    signal: r.signal,
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify(alternateBody(r)),
  })
  if (!response.ok || !response.body) {
    const issue = response.status === 402
      ? billingIssue(await response.json().catch(() => null))
      : undefined
    throw new ApiError('http', 'HTTP ' + response.status, response.status, issue)
  }
  for await (const { data } of readServerSentEvents(response.body, r.signal)) {
    if (data === '[DONE]') {
      break
    }
    const e = JSON.parse(data)
    if (e.error || e.type === 'error' || e.type === 'response.failed') {
      throw new ApiError('stream', translateCurrentMessage('uiErrorModelResponseFailed'))
    }
    if (gemini) {
      const c = e.candidates?.[0]
      for (const part of c?.content?.parts ?? []) {
        if (typeof part.text === 'string') {
          yield part.thought ? { reasoning: part.text } : { text: part.text }
        }
      }
      if (['STOP', 'MAX_TOKENS'].includes(c?.finishReason)) {
        yield {
          done: true,
          stopReason: c.finishReason === 'MAX_TOKENS' ? 'max_tokens' : 'end_turn',
        }
        return
      }
    } else {
      if (e.type === 'response.output_text.delta') {
        yield { text: e.delta }
      }
      if (e.type === 'response.reasoning_summary_text.delta') {
        yield { reasoning: e.delta }
      }
      if (e.type === 'response.completed') {
        yield { done: true }
        return
      }
    }
  }
  throw new ApiError('interrupted', translateCurrentMessage('uiErrorStreamInterrupted'))
}
