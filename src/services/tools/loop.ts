import { translateCurrentMessage as t } from '../../i18n/messages.js'
import type { AssistantMessage, Message } from '../chat/types.js'
import type { ToolUseBlock } from '../api/types.js'
import { attribution, executeTool, type ToolContext } from './registry.js'

/** Regeneration and continuation can assign a new call ID to an already submitted action.
 * Only compare earlier responses to this exact question, never an independent user turn. */
export function submittedActions(messages: Message[], questionId: string) {
  const prior = new Set<string>()
  const key = (call: ToolUseBlock) =>
    JSON.stringify([call.name, call.input], (_, value) => {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        return Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((k) => [k, value[k]])
        )
      }
      return value
    })
  for (const message of messages) {
    if (message.role !== 'assistant' || message.parentId !== questionId) {
      continue
    }
    const submitted = new Set(
      message.blocks.flatMap((b) =>
        b.type === 'tool_result' && b.submitted ? [b.tool_use_id] : []
      )
    )
    for (const b of message.blocks) {
      if (b.type === 'tool_use' && submitted.has(b.id)) {
        prior.add(key(b))
      }
    }
  }
  return (call: ToolUseBlock) => prior.size > 0 && prior.has(key(call))
}

/** 只处理本次流中新到的调用。续写或从停止状态恢复时，不能重放旧的写入。 */
export async function runToolRound(
  reply: AssistantMessage,
  start: number,
  context: ToolContext,
  publish: (message: AssistantMessage) => void
) {
  // Providers assign an ID to each call. A continuation must never dispatch a settled ID again.
  const settled = new Set(
    reply.blocks.slice(0, start).flatMap((b) => (b.type === 'tool_result' ? [b.tool_use_id] : []))
  )
  if (context.bindings?.length) {
    reply = {
      ...reply,
      blocks: reply.blocks.map((b, i) => {
        if (i < start || b.type !== 'tool_use') {
          return b
        }
        const pluginName = context.bindings?.find((binding) => binding.definition.name === b.name)
          ?.ref.name
        return pluginName ? { ...b, pluginName } : b
      }),
    }
    if (reply.blocks.slice(start).some((b) => b.type === 'tool_use' && b.pluginName)) {
      publish(reply)
    }
  }
  const calls = reply.blocks.slice(start).filter((b) => b.type === 'tool_use')
  const invalid =
    calls.length > 0 &&
    (new Set(calls.map((c) => c.id)).size !== calls.length ||
      calls.some(
        (c) =>
          settled.has(c.id) ||
          !c.id ||
          !c.name ||
          c.partialJson !== undefined ||
          !c.input ||
          typeof c.input !== 'object' ||
          Array.isArray(c.input)
      ))
  if (!calls.length) {
    return 'invalid'
  }
  if (invalid) {
    const failed = calls.map((call) => ({
      type: 'tool_result' as const,
      tool_use_id: call.id,
      status: 'failed' as const,
      content: t('workspaceBadCall'),
      ...attribution(call, context),
    }))
    reply = { ...reply, blocks: [...reply.blocks, ...failed] }
    publish(reply)
    return 'invalid'
  }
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
          ...attribution(call, context),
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
    const result = await executeTool(call, context)
    reply = { ...reply, blocks: [...reply.blocks, result] }
    publish(reply)
    if (result.status === 'stopped') {
      stopRemaining(index + 1)
      return 'stopped'
    }
  }
  return 'continue'
}
