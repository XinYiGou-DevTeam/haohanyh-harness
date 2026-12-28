import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { getVisibleMessages } from '../../services/chat/branches.js'
import { useChatStore } from '../../services/chat/store.js'
import type { ReplyStatus, Session } from '../../services/chat/types.js'
import { type ImageTask, useImageStore } from '../../services/images/store.js'
import { useSettings } from '../../services/settings.js'
import { modelActivityColor } from '../base/ModelLabel.js'

export type SessionActivity = {
  status: 'generating' | 'done' | 'unread' | 'error'
  color?: string
}

function requestColor({ model, connectionId }: { model: string | null; connectionId?: string }) {
  if (!model) {
    return undefined
  }
  const connection = useSettings.getState().connections.find((item) => item.id === connectionId)
  const metadata = connection?.catalog?.find((item) => item.id === model)
  return modelActivityColor(model, metadata?.name, metadata?.ownedBy ?? connection?.name)
}

function lastReply(session?: Session) {
  const message = session && getVisibleMessages(session).at(-1)
  return message?.role === 'assistant' ? message : undefined
}

const ActivityContext = createContext<ReadonlyMap<string, SessionActivity>>(new Map())

export const useSessionActivity = () => useContext(ActivityContext)

/** 收起时优先显示其他会话的未读蓝点，其次显示最近开始的后台生成任务。 */
export const useBackgroundActivity = (): SessionActivity | undefined => {
  const activity = useSessionActivity()
  const activeId = useChatStore((state) => state.activeId)
  let generating: SessionActivity | undefined
  for (const [id, item] of activity) {
    if (id === activeId) {
      continue
    }
    if (item.status === 'done' || item.status === 'unread') {
      return { status: 'unread' }
    }
    if (item.status === 'generating') {
      generating = item
    }
  }
  return generating
}

/** 只跟踪请求的起止，不随流式正文更新列表，也不把临时提示写入会话。 */
export const SessionActivityProvider = ({ children }: { children: ReactNode }) => {
  const [activity, setActivity] = useState(() => new Map<string, SessionActivity>())

  useEffect(() => {
    const current = new Map<string, SessionActivity>()
    const timers = new Map<string, ReturnType<typeof setTimeout>>()

    const show = (id: string, status?: SessionActivity['status'], color?: string) => {
      clearTimeout(timers.get(id))
      timers.delete(id)
      current.delete(id)
      if (status) {
        current.set(id, { status, color })
      }
      setActivity(new Map(current))
    }

    const finish = (id: string, status?: ReplyStatus | ImageTask['status']) => {
      if (status !== 'done' && status !== 'error') {
        show(id)
        return
      }
      const unread = status === 'done' && useChatStore.getState().activeId !== id
      show(id, status, status === 'done' ? current.get(id)?.color : undefined)
      timers.set(
        id,
        setTimeout(() => show(id, unread ? 'unread' : undefined), 1200)
      )
    }

    const unsubscribe = useChatStore.subscribe((state, previous) => {
      const { activeId, streaming, sessions } = state
      if (streaming !== previous.streaming) {
        for (const id of Object.keys(streaming)) {
          if (!Object.hasOwn(previous.streaming, id)) {
            // 续写、重试可能使用原回复的模型，不能取输入框里为下一轮选择的模型。
            const reply = lastReply(state.sessionCache[id])
            show(id, 'generating', reply && requestColor(reply))
          }
        }
        for (const id of Object.keys(previous.streaming)) {
          if (Object.hasOwn(streaming, id)) {
            continue
          }
          const reply = lastReply(state.sessionCache[id])
          const status = reply?.status
          // 生图结果单独记录，文字回复结束时图片仍可能生成失败或被停止。
          const image = reply && useImageStore.getState().tasks[reply.id]
          finish(id, status === 'done' && image ? image.status : status)
        }
      }
      if (activeId !== previous.activeId) {
        // 已在前台看过的完成提示，切走后不再计入后台未读。
        if (previous.activeId && current.get(previous.activeId)?.status === 'done') {
          show(previous.activeId)
        }
        if (activeId && current.has(activeId) && current.get(activeId)?.status !== 'generating') {
          show(activeId)
        }
      }
      if (
        sessions !== previous.sessions &&
        (state.importingHistory || sessions.length < previous.sessions.length)
      ) {
        const remaining = new Set(sessions.map((session) => session.id))
        for (const id of current.keys()) {
          if (state.importingHistory || !remaining.has(id)) {
            show(id)
          }
        }
      }
    })

    // 进阶模式在生图阶段切换主色，完成状态仍由聊天流统一结算。单独重试图片时没有聊天流。
    const unsubscribeImages = useImageStore.subscribe((state, previous) => {
      const request = state.lastRequest?.association
      if (!request || state.tasks === previous.tasks) {
        return
      }
      const { sessionId, messageId } = request
      const task = state.tasks[messageId]
      if (!task || task === previous.tasks[messageId]) {
        return
      }
      const chat = useChatStore.getState()
      const streaming = Object.hasOwn(chat.streaming, sessionId)
      if (task.status === 'running') {
        if (!streaming || lastReply(chat.sessionCache[sessionId])?.id === messageId) {
          show(sessionId, 'generating', requestColor(task.config))
        }
      } else if (!streaming && previous.tasks[messageId]?.status === 'running') {
        finish(sessionId, task.status)
      }
    })

    return () => {
      unsubscribe()
      unsubscribeImages()
      for (const timer of timers.values()) {
        clearTimeout(timer)
      }
    }
  }, [])

  return <ActivityContext.Provider value={activity}>{children}</ActivityContext.Provider>
}
