import { usePlugins } from '../../services/plugins/manager.js'
import { PageLinks, closePlugin, openPlugin, PLUGIN_MANAGER } from '../plugins/PluginView.js'
import { BrandMark } from '../base/Brand.js'
import clsx from 'clsx'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  IconChevronDownOutline14,
  IconChevronRightOutline14,
  IconFolderAddOutline16,
  IconFolderCloseOutline16,
  IconPanelLeftOutline16,
  IconSettingsOutline16,
  NewChatIcon,
  PluginIcon,
} from '../base/icons.js'
import { setSiderCollapsed } from '../../services/settings.js'
import { groupSessions, sessionImageModels } from '../../services/chat/sessionGroups.js'
import { useImageStore } from '../../services/images/store.js'
import {
  addChatWorkspace,
  newChat,
  removeSession,
  selectChatWorkspace,
  useChatStore,
} from '../../services/chat/store.js'
import type { SessionSummary } from '../../services/chat/types.js'
import { canPickDirectory, useWorkspace } from '../../services/workspace/store.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { CollapsedSider } from './CollapsedSider.js'
import { closeMobileSider, useMobileSider } from './mobileSiderState.js'
import { SessionItem } from './SessionItem.js'
import { WorkspaceFiles } from './WorkspaceFiles.js'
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
  const pluginPage = usePlugins((s) => s.page)
  const sessions = useChatStore((state) => state.sessions)
  const tasks = useImageStore((state) => state.tasks)
  const imageModels = useMemo(() => sessionImageModels(tasks), [tasks])
  const activeId = useChatStore((state) => state.activeId)
  const workspaces = useWorkspace((state) => state.workspaces)
  const activeWorkspaceId = useWorkspace((state) => state.activeId)
  const activity = useSessionActivity()
  const [now, setNow] = useState(Date.now)
  const groups = useMemo(() => groupSessions(sessions, workspaces, t), [sessions, workspaces, t])
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(() => new Set())
  const [deleting, setDeleting] = useState<SessionSummary | null>(null)
  const [deletePending, setDeletePending] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const latestId = sessions[0]?.id

  const toggleGroup = (key: string) =>
    setCollapsedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  const onWorkspaceError = (error: unknown) => {
    if (!(error instanceof DOMException && error.name === 'AbortError')) {
      showToast(t('workspaceOpenFailed'))
    }
  }
  const expandGroup = (id: string) => {
    setCollapsedGroups((prev) => {
      if (!prev.has(id)) {
        return prev
      }
      const next = new Set(prev)
      next.delete(id)
      return next
    })
  }

  // 从输入框移动会话后，即使目标组之前折叠，也要能看到这条会话。
  const activeGroup =
    activeId &&
    groups.find((group) => group.sessions.some((session) => session.id === activeId))?.key
  useLayoutEffect(() => {
    if (activeGroup) {
      expandGroup(activeGroup)
    }
  }, [activeGroup, activeId])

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
          closePlugin()
          newChat()
          closeMobileSider()
        }}
      >
        <span className={styles.newChatIcon}>
          <NewChatIcon />
        </span>
        {t('newChat')}
      </button>
      <button
        type="button"
        className={styles.pluginNav}
        aria-current={pluginPage === PLUGIN_MANAGER ? 'page' : undefined}
        onClick={(e) => openPlugin(PLUGIN_MANAGER, e.currentTarget)}
      >
        <PluginIcon />
        {t('plugins')}
      </button>
      {canPickDirectory() ? (
        <>
          <div className={styles.workspaceHeader}>
            <span className={styles.workspaceLabel}>{t('workspaceLabel')}</span>
            <IconButton
              size="xs"
              icon={<IconFolderAddOutline16 />}
              tooltip={t('workspaceAdd')}
              onClick={() => void addChatWorkspace(activeId).catch(onWorkspaceError)}
            />
          </div>
          <div className={styles.workspaceFiles}>
            <WorkspaceFiles />
          </div>
        </>
      ) : null}
      <div className={styles.listWrap}>
        <div className={styles.list} ref={listRef}>
          <PageLinks />
          {groups.map((group) => {
            const { workspaceId } = group
            const collapsed = collapsedGroups.has(group.key)
            return (
              <div key={group.key} className={styles.group}>
                <div
                  className={clsx(
                    styles.groupHeader,
                    workspaceId !== undefined && workspaceId === activeWorkspaceId && styles.groupActive
                  )}
                >
                  <button
                    type="button"
                    className={styles.groupToggle}
                    aria-expanded={!collapsed}
                    aria-label={t(collapsed ? 'sessionGroupExpand' : 'sessionGroupCollapse', { name: group.label })}
                    onClick={() => toggleGroup(group.key)}
                  >
                    {collapsed ? <IconChevronRightOutline14 /> : <IconChevronDownOutline14 />}
                  </button>
                  {workspaceId ? (
                    <button
                      type="button"
                      className={styles.groupName}
                      title={group.label}
                      onClick={() => {
                        expandGroup(workspaceId)
                        void selectChatWorkspace(activeId, workspaceId).catch(onWorkspaceError)
                      }}
                    >
                      <IconFolderCloseOutline16 />
                      <span className={styles.groupTitle}>{group.label}</span>
                      <span className={styles.groupCount} aria-hidden>
                        ({group.sessions.length})
                      </span>
                    </button>
                  ) : (
                    <span className={clsx(styles.groupName, styles.groupStatic)}>
                      <span className={styles.groupTitle}>{group.label}</span>
                      <span className={styles.groupCount} aria-hidden>
                        ({group.sessions.length})
                      </span>
                    </span>
                  )}
                </div>
                {collapsed
                  ? null
                  : group.sessions.length ? (
                      <div className={styles.groupSessions}>
                        {group.sessions.map((session) => (
                          <SessionItem
                            key={session.id}
                            session={session}
                            imageModels={imageModels.get(session.id)}
                            workspaceName={workspaceId ? group.label : undefined}
                            active={!pluginPage && session.id === activeId}
                            activity={activity.get(session.id)}
                            now={now}
                            onDelete={setDeleting}
                          />
                        ))}
                      </div>
                    ) : null}
              </div>
            )
          })}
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
