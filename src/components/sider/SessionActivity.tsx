import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { getVisibleMessages } from '../../services/chat/branches.js'
import { useChatStore } from '../../services/chat/store.js'
import type { ReplyStatus } from '../../services/chat/types.js'
import { type ImageTask, useImageStore } from '../../services/images/store.js'

export type SessionActivity = 'generating' | 'done' | 'unread' | 'error'

const ActivityContext = createContext<ReadonlyMap<string, SessionActivity>>(new Map())

export const useSessionActivity = () => useContext(ActivityContext)

/** 收起时只汇总其他会话。有新回复时蓝点优先于生成指示。 */
export const useBackgroundActivity = () => {
  const activity = useSessionActivity()
  const activeId = useChatStore((state) => state.activeId)
  let generating = false
  for (const [id, status] of activity) {
    if (id === activeId) {
      continue
    }
    if (status === 'done' || status === 'unread') {
      return 'unread'
    }
    if (status === 'generating') {
      generating = true
    }
  }
  return generating ? 'generating' : undefined
}

/** 只跟踪请求的起止，不随流式正文更新列表，也不把临时提示写入会话。 */
export const SessionActivityProvider = ({ children }: { children: ReactNode }) => {
  const [activity, setActivity] = useState(() => new Map<string, SessionActivity>())

  useEffect(() => {
    const current = new Map<string, SessionActivity>()
    const timers = new Map<string, ReturnType<typeof setTimeout>>()

    const show = (id: string, status?: SessionActivity) => {
      clearTimeout(timers.get(id))
      timers.delete(id)
      if (status) {
        current.set(id, status)
      } else {
        current.delete(id)
      }
      setActivity(new Map(current))
    }

    const finish = (id: string, status?: ReplyStatus | ImageTask['status']) => {
      if (status !== 'done' && status !== 'error') {
        show(id)
        return
      }
      const unread = status === 'done' && useChatStore.getState().activeId !== id
      show(id, status)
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
            show(id, 'generating')
          }
        }
        for (const id of Object.keys(previous.streaming)) {
          if (Object.hasOwn(streaming, id)) {
            continue
          }
          const session = state.sessionCache[id]
          const reply = session && getVisibleMessages(session).at(-1)
          const status = reply?.role === 'assistant' ? reply.status : undefined
          // 生图结果单独记录，文字回复结束时图片仍可能生成失败或被停止。
          const image = reply && useImageStore.getState().tasks[reply.id]
          finish(id, status === 'done' && image ? image.status : status)
        }
      }
      if (activeId !== previous.activeId) {
        // 已在前台看过的完成提示，切走后不再计入后台未读。
        if (previous.activeId && current.get(previous.activeId) === 'done') {
          show(previous.activeId)
        }
        if (activeId && current.has(activeId) && current.get(activeId) !== 'generating') {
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

    // 单独重试图片时没有聊天流。
    const unsubscribeImages = useImageStore.subscribe((state, previous) => {
      const request = state.lastRequest?.association
      if (!request || state.tasks === previous.tasks) {
        return
      }
      const { sessionId, messageId } = request
      const task = state.tasks[messageId]
      if (
        !task ||
        task === previous.tasks[messageId] ||
        Object.hasOwn(useChatStore.getState().streaming, sessionId)
      ) {
        return
      }
      if (task.status === 'running') {
        show(sessionId, 'generating')
      } else if (previous.tasks[messageId]?.status === 'running') {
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
