import { usageMeter, canRequest, isBrowserKind, type Kind } from '../enhance/usage.js'
import { streamMessage } from '../api/client.js'
import type { ChatRequest } from '../api/openai.js'
import { throwIfAborted } from '../../utils/abort.js'
import { summaryInstruction, type SummaryRequest } from './context.js'
import { applyEvent, getReplyText, type MessageBlockState } from './reply.js'
import { ResponseBlocks } from './responseBlocks.js'
import type { AssistantMessage } from './types.js'

type Route = Pick<ChatRequest, 'model' | 'protocol' | 'revision' | 'capability'> & {
  baseUrl: string
  sessionId?: string
  provider?: string
  kind?: Kind
  apiKey: string
  signal: AbortSignal
}

/** A separate text-only call on the selected route. Never dispatch tools, titles or UI events. */
export async function summarizeHistory(route: Route, request: SummaryRequest) {
  const { transcript, maxOutputTokens } = request
  const instruction = summaryInstruction(maxOutputTokens)
  return standaloneText(
    route,
    [{ role: 'user', content: transcript }],
    maxOutputTokens,
    instruction
  )
}
export async function standaloneText(
  route: Route,
  messages: { role: 'user' | 'assistant'; content: string }[],
  maxOutputTokens: number,
  instruction?: string,
  onMetadata?: ChatRequest['onMetadata']
) {
  const { baseUrl, apiKey, model, protocol, revision, capability, signal } = route
  throwIfAborted(signal)
  if (route.kind && isBrowserKind(route.kind) && !canRequest(route.kind)) {
    throw Error('Expired')
  }
  const meter = usageMeter(
    {
      kind: route.kind ?? (instruction ? 'summary' : 'plugin'),
      sessionId: route.sessionId,
      provider: route.provider,
    },
    model,
    protocol ?? 'openai',
    apiKey
  )
  let reply: AssistantMessage = {
    id: '',
    role: 'assistant',
    createdAt: Date.now(),
    model,
    protocol,
    blocks: [],
    status: 'pending',
    prefix: false,
    thinkingLevel: 'none',
  }
  if (protocol === 'anthropic') {
    const indexes = new Map<number, MessageBlockState>()
    const events = streamMessage(
      apiKey,
      {
        model,
        system: instruction ?? '',
        messages: messages.map((m) =>
          m.role === 'user'
            ? { role: 'user', content: m.content }
            : { role: 'assistant', content: [{ type: 'text', text: m.content }] }
        ),
        max_tokens: maxOutputTokens,
        ...(capability?.supportsDeepseekExtensions ? { safety_check: { level: 'high' } } : {}),
      },
      signal,
      baseUrl,
      revision,
      onMetadata,
      meter
    )
    for await (const event of events) {
      reply = applyEvent(reply, event, Date.now(), indexes)
    }
  } else {
    const { streamChat } = await import('../api/openai.js')
    const events = streamChat(baseUrl, apiKey, {
      model,
      protocol,
      revision,
      capability,
      signal,
      maxOutputTokens,
      messages: instruction ? [{ role: 'system', content: instruction }, ...messages] : messages,
      onMetadata,
      meter,
      thinkingLevel:
        capability?.thinkingProtocol?.startsWith('deepseek-') && protocol === 'openai'
          ? 'none'
          : undefined,
    })
    const blocks = new ResponseBlocks(0)
    const text: string[] = []
    for await (const event of events) {
      if (event.toolCalls?.length || event.activity) {
        return
      }
      if (event.position) {
        reply = blocks.apply(reply, event, Date.now())
      } else if (event.text) {
        text.push(event.text)
      }
      if (event.done) {
        reply.stopReason = event.stopReason
      }
    }
    if (text.length) {
      reply.blocks.push({ type: 'text', text: text.join('') })
    }
  }
  throwIfAborted(signal)
  if (route.kind && reply.stopReason === 'max_tokens') {
    throw Error('truncated')
  }
  if (
    reply.stopReason !== 'end_turn' ||
    reply.blocks.some((b) => b.type !== 'text' && b.type !== 'thinking')
  ) {
    return
  }
  return getReplyText(reply).trim() || undefined
}
