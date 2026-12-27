import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import { useIsMobile } from '../../app/viewport.js'
import {
  buildMessageVersions,
  getSessionMode,
  getVisibleMessages,
  matchesSessionMode,
  type MessageVersions,
} from '../../services/chat/branches.js'
import { selectMessageVersion } from '../../services/chat/store.js'
import type { AppMode } from '../../services/settings.js'
import type { Session } from '../../services/chat/types.js'
import { closeSearchPanel } from '../search/searchPanelState.js'
import { AssistantMessage } from './AssistantMessage.js'
import { ImageWorkspace } from '../image/ImageWorkspace.js'
import { useImageStore } from '../../services/images/store.js'
import { ScrollToBottomContext } from './scrollContext.js'
import { UserMessage } from './UserMessage.js'
import type { Message } from '../../services/chat/types.js'
import { useSettings } from '../../services/settings.js'

/**
 * 会话共用可重试的附件上传失败入口，覆盖当前提问与历史消息中的附件。
 * 点击后按失败的回答重新补传附件并请求。
 */
const getUploadRetryId = (messages: Message[], streaming: boolean) => {
  const last = messages.at(-1)
  return !streaming &&
    last?.role === 'assistant' &&
    last.status === 'error' &&
    last.error?.kind === 'upload' &&
    last.error.retryable
    ? last.id
    : null
}
import styles from './MessageList.module.css'

/** 距底部小于该值时视为在底部，流式内容增长时跟随 */
const STICKY_THRESHOLD = 40
const EMPTY_VERSIONS: MessageVersions = { ids: [], index: -1 }

export const MessageList = ({
  session,
  streaming,
  footer,
}: {
  session: Session
  streaming: boolean
  footer: React.ReactNode
}) => {
  const isMobile = useIsMobile()
  const chatFontSize = useSettings((state) => state.chatFontSize)
  const chatFontFamily = useSettings((state) => state.chatFontFamily)
  const codeFontFamily = useSettings((state) => state.codeFontFamily)
  const codeFontSize = useSettings((state) => state.codeFontSize)
  const terminalFontFamily = useSettings((state) => state.terminalFontFamily)
  const terminalFontSize = useSettings((state) => state.terminalFontSize)
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const stickyRef = useRef(true)
  const scrollTopRef = useRef(0)
  const restoreScrollRef = useRef<{ messageId: string; top: number } | null>(null)
  const messages = getVisibleMessages(session)
  const questionFor = (previous?: Message) => previous?.role === 'user' ? previous.content : ''
  const [previousVersions, setPreviousVersions] = useState(() =>
    buildMessageVersions(session, new Map())
  )
  const versions = useMemo(
    () => buildMessageVersions(session, previousVersions),
    [session, previousVersions]
  )
  if (versions !== previousVersions) {
    setPreviousVersions(versions)
  }
  const lastMessageId = messages.at(-1)?.id
  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current
    if (el && stickyRef.current) {
      el.scrollTop = el.scrollHeight
      scrollTopRef.current = el.scrollTop
    }
  }, [])

  // 内容、键盘和输入框高度变化时，继续遵循当前跟随状态。
  useLayoutEffect(() => {
    const content = contentRef.current
    const scroll = scrollRef.current
    if (!content || !scroll) {
      return
    }
    const observer = new ResizeObserver(scrollToBottom)
    observer.observe(content)
    observer.observe(scroll)
    // 桌面端输入框在滚动层内，添加参考图只会改变底栏高度，不会改变滚动层的尺寸。
    if (!isMobile && scroll.lastElementChild) {
      observer.observe(scroll.lastElementChild)
    }
    return () => observer.disconnect()
  }, [isMobile, scrollToBottom])

  // 切换版本后将选择器留在原位置，避免回答长短变化导致操作区跳出视口。
  useLayoutEffect(() => {
    const anchor = restoreScrollRef.current
    const scroll = scrollRef.current
    if (anchor && scroll) {
      const switcher = scroll.querySelector<HTMLElement>(
        `[data-message-version="${CSS.escape(anchor.messageId)}"]`
      )
      if (switcher) {
        scroll.scrollTop += switcher.getBoundingClientRect().top - anchor.top
      }
      restoreScrollRef.current = null
      return
    }
    stickyRef.current = true
    scrollToBottom()
  }, [session.id, lastMessageId, scrollToBottom])

  useEffect(closeSearchPanel, [session.id, lastMessageId])

  const selectVersion = useCallback(
    (messageId: string, anchorTop: number) => {
      if (streaming) {
        return
      }
      restoreScrollRef.current = { messageId, top: anchorTop }
      stickyRef.current = false
      closeSearchPanel()
      selectMessageVersion(session.id, messageId)
    },
    [session.id, streaming]
  )

  // 跨移动端断点时切换滚动层，并保持输入框及当前阅读位置。
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) {
      return
    }
    if (stickyRef.current) {
      scrollToBottom()
    } else {
      el.scrollTop = scrollTopRef.current
    }
    const onScroll = () => {
      const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < STICKY_THRESHOLD
      // 仅在用户向上滚动时停止跟随底部，布局或内容增高时保持跟随状态。
      if (nearBottom) {
        stickyRef.current = true
      } else if (el.scrollTop < scrollTopRef.current) {
        stickyRef.current = false
      }
      scrollTopRef.current = el.scrollTop
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [isMobile, scrollToBottom])

  const lastIndex = messages.length - 1
  const mode = getSessionMode(session) ?? 'chat'
  const uploadRetryId = matchesSessionMode(mode, messages.at(-1))
    ? getUploadRetryId(messages, streaming)
    : null
  return (
    <ScrollToBottomContext.Provider value={scrollToBottom}>
      <div ref={isMobile ? undefined : scrollRef} className={styles.container}>
        <div ref={isMobile ? scrollRef : undefined} className={styles.scroll}>
          <div
            ref={contentRef}
            className={styles.column}
            style={
              {
                '--chat-font-size': `${chatFontSize}px`,
                '--user-chat-font-family': chatFontFamily || undefined,
                '--user-code-font-family': codeFontFamily || undefined,
                '--code-font-size': `${codeFontSize}px`,
                '--user-terminal-font-family': terminalFontFamily || undefined,
                '--terminal-font-size': `${terminalFontSize}px`,
              } as CSSProperties
            }
          >
            {messages.map((message, index) =>
              message.role === 'user' ? (
                <UserMessage
                  key={message.id}
                  sessionId={session.id}
                  message={message}
                  editMode={matchesSessionMode(mode, messages[index + 1]) ? mode : undefined}
                  retryUploadId={uploadRetryId}
                  isFirst={index === 0}
                  isLast={index === lastIndex || index === lastIndex - 1}
                  busy={streaming}
                  versions={versions.get(message.id) ?? EMPTY_VERSIONS}
                  onSelectVersion={selectVersion}
                />
              ) : (
                <div key={message.id}>
                  <AssistantMessage
                    question={questionFor(messages[index - 1])}
                    sessionId={session.id}
                    message={message}
                    canRetry={matchesSessionMode(mode, message)}
                    isLast={index === lastIndex}
                    streaming={streaming && index === lastIndex}
                    busy={streaming}
                    versions={versions.get(message.id) ?? EMPTY_VERSIONS}
                    onSelectVersion={selectVersion}
                  />
                  <MessageImages
                    sessionId={session.id}
                    messageId={message.id}
                    mode={matchesSessionMode(mode, message) ? mode : undefined}
                  />
                </div>
              )
            )}
          </div>
        </div>
        {footer}
      </div>
    </ScrollToBottomContext.Provider>
  )
}

const MessageImages = ({
  sessionId,
  messageId,
  mode,
}: {
  sessionId: string
  messageId: string
  mode?: AppMode
}) => {
  const hasImages = useImageStore(
    (state) =>
      Boolean(state.tasks[messageId]) || state.assets.some((asset) => asset.messageId === messageId)
  )
  return hasImages ? (
    <ImageWorkspace sessionId={sessionId} messageId={messageId} mode={mode} />
  ) : null
}
