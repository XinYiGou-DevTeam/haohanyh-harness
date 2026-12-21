import { translateCurrentMessage as t } from '../../i18n/messages.js'
import type { AssistantMessage } from '../chat/types.js'
import { executeTool, type ToolContext } from './registry.js'

/** 只处理本次流中新到的调用。续写或从停止状态恢复时，不能重放旧的写入。 */
export async function runToolRound(
  reply: AssistantMessage,
  start: number,
  context: ToolContext,
  publish: (message: AssistantMessage) => void
) {
  const calls = reply.blocks.slice(start).filter((b) => b.type === 'tool_use')
  const invalid = calls.length > 0 && (new Set(calls.map((c) => c.id)).size !== calls.length ||
    calls.some((c) => !c.id || !c.name || c.partialJson !== undefined || !c.input || typeof c.input !== 'object' || Array.isArray(c.input)))
  if (!calls.length) {
    return 'invalid'
  }
  if (invalid) {
    const failed = calls.map((call) => ({
      type: 'tool_result' as const,
      tool_use_id: call.id,
      status: 'failed' as const,
      content: t('workspaceBadCall'),
    }))
    reply = { ...reply, blocks: [...reply.blocks, ...failed] }
    publish(reply)
    return 'invalid'
  }
  let count = reply.blocks.filter((b) => b.type === 'tool_result').length
  const stopRemaining = (index: number) => {
    reply = {
      ...reply,
      blocks: [
        ...reply.blocks,
        ...calls.slice(index).map((call) => ({
          type: 'tool_result' as const,
          tool_use_id: call.id,
          status: 'stopped' as const,
          content: t('workspaceStopped'),
        })),
      ],
    }
    publish(reply)
  }
  for (const [index, call] of calls.entries()) {
    if (context.signal.aborted) {
      stopRemaining(index)
      return 'stopped'
    }
    if (count >= 50) {
      for (const remaining of calls.slice(calls.indexOf(call))) {
        reply = { ...reply, blocks: [...reply.blocks, { type: 'tool_result', tool_use_id: remaining.id, status: 'failed', content: t('workspaceMaxSteps') }] }
      }
      reply = { ...reply, blocks: [...reply.blocks, { type: 'text', text: t('workspaceMaxSteps') }] }
      publish(reply)
      return 'limit'
    }
    const result = await executeTool(call, context)
    reply = { ...reply, blocks: [...reply.blocks, result] }
    publish(reply)
    count++
    if (result.status === 'stopped') {
      stopRemaining(index + 1)
      return 'stopped'
    }
  }
  return 'continue'
}
