import { create } from 'zustand'
import type { ToolUseBlock } from '../api/types.js'

// 会话可以同时生成，工具调用 ID 只在各自的回复中有效。
export type Preview = {
  plugin: string
  session: string
  folder?: string
  parentId?: string
  modal?: boolean
  kind?: 'draft' | 'append' | 'model' | 'mcp'
}
export type Pending = {
  preview?: Preview
  messageId: string
  call: ToolUseBlock
  answer: (allowed: boolean) => void
}
export const useToolConfirmation = create<{ pending: Pending[] }>(() => ({ pending: [] }))

export function confirmToolUse(
  messageId: string,
  call: ToolUseBlock,
  signal: AbortSignal,
  preview?: Preview
) {
  return new Promise<boolean>((resolve) => {
    if (signal.aborted) {
      resolve(false)
      return
    }
    let settled = false
    const answer = (allowed: boolean) => {
      if (settled) {
        return
      }
      settled = true
      signal.removeEventListener('abort', abort)
      useToolConfirmation.setState(({ pending }) => ({
        pending: pending.filter((p) => p.answer !== answer),
      }))
      resolve(allowed)
    }
    const abort = () => answer(false)
    signal.addEventListener('abort', abort, { once: true })
    useToolConfirmation.setState(({ pending }) => ({
      pending: [...pending, { messageId, call, answer, preview }],
    }))
  })
}

export function answerToolUse(messageId: string, callId: string, allowed: boolean) {
  useToolConfirmation
    .getState()
    .pending.find((item) => item.messageId === messageId && item.call.id === callId)
    ?.answer(allowed)
}
