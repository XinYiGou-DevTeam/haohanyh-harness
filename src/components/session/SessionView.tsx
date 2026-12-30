import { ScriptSource, ProjectPrompt } from '../enhance/ProjectPrompt.js'
import clsx from 'clsx'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import { getSessionMode } from '../../services/chat/branches.js'
import type { Session } from '../../services/chat/types.js'
import { ChatInput } from '../chatInput/ChatInput.js'
import { MessageList } from '../messages/MessageList.js'
import { MobileHeader } from './MobileHeader.js'
import styles from './SessionView.module.css'

/** 会话页：标题栏（移动端为顶栏）+ 消息列表，输入框吸底 */
export const SessionView = ({
  session,
  streaming,
  siderCollapsed,
}: {
  session: Session
  streaming: boolean
  siderCollapsed: boolean
}) => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const mode = getSessionMode(session)
  const title = (
    <div className={styles.titleRow}>
      <h1 className={styles.title}>{session.title || t('untitledChat')}</h1>
      {mode ? (
        <span className={styles.mode}>
          <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="M8 1.5 11 6.5H5Z" />
            <rect x="1.5" y="9" width="5" height="5" rx="1" />
            <circle cx="11.75" cy="11.5" r="2.65" />
          </svg>
          {t('sessionMode', { mode: t(mode) })}
        </span>
      ) : null}
    </div>
  )
  return (
    <div className={styles.view}>
      {isMobile ? (
        <MobileHeader>{title}</MobileHeader>
      ) : (
        <header className={clsx(styles.header, siderCollapsed && styles.withCollapsedSider)}>
          {title}
        </header>
      )}
      <ScriptSource.Provider value={streaming ? undefined : session.id}>
        <MessageList
          session={session}
          streaming={streaming}
          footer={
            <div className={styles.inputContainer}>
              <ProjectPrompt />
              <ChatInput sessionId={session.id} lockedMode={mode} />
            </div>
          }
        />
      </ScriptSource.Provider>
    </div>
  )
}
