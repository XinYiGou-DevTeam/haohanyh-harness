import { functionTools } from './toolPayload.js'
import type { ChatRequest, ChatDelta } from './openai.js'
import { ApiError, billingIssue, contextOverflowDetail } from './client.js'
import { readServerSentEvents } from './sse.js'
import { ResponseContent } from './responseContent.js'
import { checkedThinking, requestSummary } from '../models/reasoning.js'
import { translateCurrentMessage } from '../../i18n/messages.js'
import { fetchProvider } from './transport.js'
import { responseMetadata } from './responseMetadata.js'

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
  const fields = checkedThinking(r)
  const summary = requestSummary(r)
  if (r.protocol === 'gemini') {
    if (summary) {
      fields.thinkingConfig = { ...(fields.thinkingConfig as object), includeThoughts: true }
    }
    const system = r.messages
      .filter((m) => m.role === 'system')
      .flatMap((m) => parts(m.content, true))
    const contents: { role: string; parts: Record<string, unknown>[] }[] = []
    const names = new Map<string, string>()
    for (const message of r.messages) {
      if (message.role === 'system') {
        continue
      }
      if (message.role === 'tool' && message.tool_call_id) {
        const id = message.tool_call_id
        const part = { functionResponse: { id, name: names.get(id), response: { content: message.content } } }
        const last = contents.at(-1)
        if (last?.parts[0]?.functionResponse) {
          last.parts.push(part)
        } else {
          contents.push({ role: 'user', parts: [part] })
        }
        continue
      }
      const body: Record<string, unknown>[] = message.content ? parts(message.content, true) : []
      for (const call of message.tool_calls ?? []) {
        names.set(call.id, call.function.name)
        body.push({
          functionCall: { id: call.id, name: call.function.name, args: JSON.parse(call.function.arguments) },
          ...(call.thoughtSignature ? { thoughtSignature: call.thoughtSignature } : {}),
        })
      }
      contents.push({ role: message.role === 'assistant' ? 'model' : 'user', parts: body })
    }
    return {
      contents,
      systemInstruction: system.length ? { parts: system } : undefined,
      ...(r.tools?.length ? { tools: functionTools('gemini', r.tools) } : {}),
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
    input: r.messages.flatMap<Record<string, unknown>>((m) => {
      if (m.role === 'tool') {
        return [{ type: 'function_call_output', call_id: m.tool_call_id, output: m.content }]
      }
      const content = Array.isArray(m.content) ? parts(m.content, false) : m.content
      return [
        ...(content ? [{ role: m.role, content }] : []),
        ...(m.tool_calls ?? []).map((call) => ({
          type: 'function_call', call_id: call.id, name: call.function.name, arguments: call.function.arguments,
        })),
      ]
    }),
    max_output_tokens: r.maxOutputTokens,
    ...(r.tools?.length ? { tools: functionTools('responses', r.tools) } : {}),
    ...(effort || summary ? {
      reasoning: { ...(effort ? { effort } : {}), ...(summary ? { summary: 'auto' } : {}) },
    } : {}),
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
    headers: {
      ...auth,
      ...(key === '@local' && r.protocol === 'responses' ? { 'X-Chat-Protocol': 'responses' } : {}),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(alternateBody(r)),
  }, r.meter)
  if (!response.ok || !response.body) {
    const body = await response.json().catch(() => null)
    const issue = response.status === 402 ? billingIssue(body) : undefined
    const overflow = contextOverflowDetail(body?.error ?? body)
    throw new ApiError(
      'http',
      overflow ? 'context_length_exceeded' : 'HTTP ' + response.status,
      response.status,
      issue
    )
  }
  const content = new ResponseContent()
  let codeRun = 0
  let callCount = 0
  let hasAnswer = false
  const showThinking = r.thinkingLevel !== 'none'
  for await (const { data, event } of readServerSentEvents(response.body, r.signal)) {
    if (data === '[DONE]') {
      break
    }
    const e = JSON.parse(data)
    e.type ??= event
    if (e.error || e.type === 'error' || e.type === 'response.failed') {
      if (contextOverflowDetail(e.error ?? e.response?.error ?? e)) {
        throw new ApiError('stream', 'context_length_exceeded')
      }
      throw new ApiError('stream', translateCurrentMessage('uiErrorModelResponseFailed'))
    }
    if (gemini) {
      const usage = e.usageMetadata
      const output = typeof usage?.candidatesTokenCount === 'number'
        ? usage.candidatesTokenCount + (usage.thoughtsTokenCount ?? 0)
        : undefined
      r.onMetadata?.(responseMetadata(e.modelVersion, usage?.promptTokenCount, output, usage?.totalTokenCount))
      const c = e.candidates?.[0]
      if (c?.groundingMetadata?.webSearchQueries?.length) {
        yield { activity: { type: 'provider_activity', name: 'web_search', id: 'gemini-grounding', status: 'done' } }
      }
      if (showThinking && e.usageMetadata?.thoughtsTokenCount > 0) {yield { reasoningUsed: true }}
      for (const part of c?.content?.parts ?? []) {
        if (part.executableCode) {
          yield { activity: { type: 'provider_activity', name: 'code_execution', id: 'gemini-code-' + ++codeRun, status: 'wip' } }
        }
        if (part.codeExecutionResult) {
          yield { activity: { type: 'provider_activity', name: 'code_execution', id: 'gemini-code-' + codeRun,
            status: part.codeExecutionResult.outcome === 'OUTCOME_OK' ? 'done' : 'failed' } }
        }
        if (part.functionCall) {
          yield { toolCalls: [{ index: callCount++, id: part.functionCall.id || crypto.randomUUID(), thoughtSignature: part.thoughtSignature, name: part.functionCall.name, arguments: JSON.stringify(part.functionCall.args ?? {}) }] }
        }
        if (typeof part.text === 'string' && (!part.thought || showThinking)) {
          if (part.thought) {
            yield { reasoning: part.text, summary: true, beforeAnswer: hasAnswer }
          } else {
            hasAnswer ||= !!part.text
            yield { text: part.text }
          }
        }
      }
      if (['STOP', 'MAX_TOKENS'].includes(c?.finishReason)) {
        yield {
          done: true,
          stopReason: c.finishReason === 'MAX_TOKENS' ? 'max_tokens' : callCount > 0 ? 'tool_use' : 'end_turn',
        }
        return
      }
    } else {
      if (e.response) {
        const { model, usage } = e.response
        r.onMetadata?.(responseMetadata(model, usage?.input_tokens, usage?.output_tokens, usage?.total_tokens))
      }
      for (const chunk of content.push(e)) {
        if (!showThinking && (chunk.reasoning || chunk.reasoningUsed)) {continue}
        yield chunk
        if (chunk.done) {return}
      }
    }
  }
  throw new ApiError('interrupted', translateCurrentMessage('uiErrorStreamInterrupted'))
}
