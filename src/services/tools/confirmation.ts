import { create } from 'zustand'
import type { ToolUseBlock } from '../api/types.js'

// 会话可以同时生成，工具调用 ID 只在各自的回复中有效。
type Pending = { messageId: string; call: ToolUseBlock; answer: (allowed: boolean) => void }
export const useToolConfirmation = create<{ pending: Pending[] }>(() => ({ pending: [] }))

export function confirmToolUse(messageId: string, call: ToolUseBlock, signal: AbortSignal) {
  return new Promise<boolean>((resolve) => {
    if (signal.aborted) {
      resolve(false)
      return
    }
    const answer = (allowed: boolean) => {
      signal.removeEventListener('abort', abort)
      useToolConfirmation.setState(({ pending }) => ({ pending: pending.filter((p) => p.answer !== answer) }))
      resolve(allowed)
    }
    const abort = () => answer(false)
    signal.addEventListener('abort', abort, { once: true })
    useToolConfirmation.setState(({ pending }) => ({ pending: [...pending, { messageId, call, answer }] }))
  })
}

export function answerToolUse(messageId: string, callId: string, allowed: boolean) {
  useToolConfirmation
    .getState()
    .pending.find((item) => item.messageId === messageId && item.call.id === callId)
    ?.answer(allowed)
}
