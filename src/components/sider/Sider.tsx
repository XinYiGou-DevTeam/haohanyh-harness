import { BrandMark } from '../base/Brand.js'
import clsx from 'clsx'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { IconPanelLeftOutline16, IconSettingsOutline16, NewChatIcon } from '../base/icons.js'
import { setSiderCollapsed } from '../../services/settings.js'
import { groupSessions } from '../../services/chat/sessionGroups.js'
import { newChat, removeSession, useChatStore } from '../../services/chat/store.js'
import type { SessionSummary } from '../../services/chat/types.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { CollapsedSider } from './CollapsedSider.js'
import { closeMobileSider, useMobileSider } from './mobileSiderState.js'
import { SessionItem } from './SessionItem.js'
import { WorkspacePicker } from '../chatInput/WorkspacePicker.js'
import { WorkspaceFiles } from './WorkspaceFiles.js'
import { canPickDirectory } from '../../services/workspace/store.js'
import { useSessionActivity } from './SessionActivity.js'
import styles from './Sider.module.css'

/** 收起时保留列表的滚动位置，移动端抽屉与桌面端共用同一份内容。 */
export const Sider = memo(function Sider({
  mobile,
  collapsed,
}: {
  mobile: boolean
  collapsed: boolean
}) {
  const drawerOpen = useMobileSider((state) => state.open)
  const hidden = mobile ? !drawerOpen : collapsed

  return (
    <>
      {mobile ? (
        <div className={styles.drawerMask} aria-hidden={!drawerOpen} onClick={closeMobileSider} />
      ) : (
        <CollapsedSider visible={collapsed} />
      )}
      <aside
        id="chat-sider"
        className={mobile ? styles.drawer : styles.panel}
        aria-hidden={hidden}
        {...(hidden && { inert: '' })}
      >
        <SiderContent mobile={mobile} />
      </aside>
    </>
  )
})

const SiderContent = ({ mobile }: { mobile: boolean }) => {
  const t = useTranslate()
  const sessions = useChatStore((state) => state.sessions)
  const activeId = useChatStore((state) => state.activeId)
  const activity = useSessionActivity()
  const [now, setNow] = useState(Date.now)
  const groups = useMemo(() => groupSessions(sessions, now, t), [sessions, now, t])
  const [deleting, setDeleting] = useState<SessionSummary | null>(null)
  const [deletePending, setDeletePending] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const latestId = sessions[0]?.id

  useLayoutEffect(() => {
    if (listRef.current && latestId && latestId === useChatStore.getState().activeId) {
      listRef.current.scrollTop = 0
    }
  }, [latestId])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      clearTimeout(timer)
      const time = Date.now()
      setNow(time)
      const midnight = new Date(time).setHours(24, 0, 0, 0)
      timer = setTimeout(refresh, midnight - time)
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refresh()
      }
    }
    refresh()
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('focus', refresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  return (
    <div className={clsx(styles.sider, mobile && styles.mobile)}>
      <div className={styles.top}>
        <div className={styles.appName}>
          <BrandMark />
          {t('appName')}
        </div>
        <IconButton
          size="m"
          icon={<IconPanelLeftOutline16 />}
          aria-controls="chat-sider"
          aria-expanded
          tooltip={t('collapseSiderbarButton')}
          tooltipPlacement="bottom"
          onClick={() => (mobile ? closeMobileSider() : setSiderCollapsed(true))}
        />
      </div>
      <button
        type="button"
        className={styles.newChat}
        onClick={() => {
          newChat()
          closeMobileSider()
        }}
      >
        <span className={styles.newChatIcon}>
          <NewChatIcon />
        </span>
        {t('newChat')}
      </button>
      {canPickDirectory() ? (
        <div className={styles.workspaceSection}>
          <WorkspacePicker placement="sidebar" sessionId={activeId} />
          <WorkspaceFiles />
        </div>
      ) : null}
      <div className={styles.listWrap}>
        <div className={styles.list} ref={listRef}>
          {groups.map((group) => (
            <div key={group.key} className={styles.section}>
              <div className={styles.sectionHeader}>{group.label}</div>
              {group.sessions.map((session) => (
                <SessionItem
                  key={session.id}
                  session={session}
                  active={session.id === activeId}
                  activity={activity.get(session.id)}
                  onDelete={setDeleting}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className={styles.bottom}>
        <button type="button" className={styles.settings} onClick={() => openSettings('general')}>
          <span className={styles.settingsIcon}>
            <IconSettingsOutline16 />
          </span>
          <span className={styles.settingsLabel}>{t('settings')}</span>
        </button>
      </div>
      {deleting ? (
        <Modal
          title={t('deleteSessionModalContentTitle')}
          onClose={() => {
            if (!deletePending) {
              setDeleting(null)
            }
          }}
          footer={
            <>
              <Button variant="outlined" disabled={deletePending} onClick={() => setDeleting(null)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={deletePending}
                onClick={async () => {
                  setDeletePending(true)
                  try {
                    if (await removeSession(deleting.id)) {
                      setDeleting(null)
                    } else {
                      showToast({ key: 'sessionDeleteFailed', type: 'error' })
                    }
                  } finally {
                    setDeletePending(false)
                  }
                }}
              >
                {t('delete')}
              </Button>
            </>
          }
        >
          {t('deleteSessionWithFilesDescription')}
        </Modal>
      ) : null}
    </div>
  )
}
