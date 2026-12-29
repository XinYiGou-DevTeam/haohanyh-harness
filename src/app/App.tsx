import { initSync } from '../services/plugins/sync.js'
import { usePlugins } from '../services/plugins/manager.js'
import { PluginManager } from '../components/plugins/PluginManager.js'
import { PluginUpdates } from '../components/plugins/PluginUpdates.js'
import { PluginPage, bindPluginNavigation, PLUGIN_MANAGER } from '../components/plugins/PluginView.js'
import { PluginPrompt } from '../components/messages/FileToolCard.js'
import { startPlugins } from '../services/plugins/runtime.js'
import { initializeSkills } from '../services/harness/skills.js'
import { useEffect, useLayoutEffect } from 'react'
import { translate, useTranslate } from '../i18n/index.js'
import { useSettings } from '../services/settings.js'
import { useIsMobile, useMobileViewport, usePreventPageScroll } from './viewport.js'
import {
  bindChatPersistence,
  initChat,
  retrySaveSessions,
  selectSession,
  stopReply,
  useChatStore,
} from '../services/chat/store.js'
import { SearchPanel } from '../components/search/SearchPanel.js'
import { closeSearchPanel } from '../components/search/searchPanelState.js'
import { SessionView } from '../components/session/SessionView.js'
import { MobileHeader } from '../components/session/MobileHeader.js'
import { Welcome } from '../components/session/Welcome.js'
import { bindBrowserKeySession, initConnections } from '../services/connections.js'
import { BrowserKeyDialog } from '../components/settings/BrowserKeyDialog.js'
import { SettingsDialog } from '../components/settings/SettingsDialog.js'
import { Toast } from '../components/base/Toast.js'
import { showToast } from '../components/base/toastState.js'
import { onUploadNotice } from '../services/attachments.js'
import { Button } from '../components/base/Button.js'
import { closeMobileSider } from '../components/sider/mobileSiderState.js'
import { checkWorkspace, restoreWorkspace } from '../services/workspace/store.js'
import { initImageAssets } from '../services/images/store.js'
import { usePageOwnership } from '../services/pageOwnership.js'
import { Sider } from '../components/sider/Sider.js'
import { SessionActivityProvider } from '../components/sider/SessionActivity.js'
import { Modal } from '../components/base/Modal.js'
import styles from './App.module.css'

export const App = () => {
  const t = useTranslate()
  const pluginPage = usePlugins((s) => s.page)
  const plugin = usePlugins((s) => s.items.find((item) => item.id === s.page))
  const currentPage = usePageOwnership()
  const isMobile = useIsMobile()
  const locale = useSettings((state) => state.locale)
  // 移动端侧边栏以独立抽屉管理开合状态
  const siderCollapsed = useSettings((state) => state.siderCollapsed) && !isMobile
  const ready = useChatStore((state) => state.ready)
  const initError = useChatStore((state) => state.initError)
  const saveError = useChatStore((state) => Object.values(state.sessionSaveErrors).some(Boolean))
  const importingHistory = useChatStore((state) => state.importingHistory)
  const session = useChatStore((state) =>
    state.activeId !== null && Object.hasOwn(state.sessionCache, state.activeId)
      ? state.sessionCache[state.activeId]
      : undefined
  )
  const sessionLoadError = useChatStore((state) =>
    state.activeId === null ? false : state.sessionLoadErrors[state.activeId] === true
  )
  const frameRef = useMobileViewport(isMobile)
  const streaming = useChatStore((state) =>
    state.activeId === null ? false : Object.hasOwn(state.streaming, state.activeId)
  )
  const activeId = useChatStore((state) => state.activeId)
  const activeTitle = useChatStore((state) => {
    if (state.activeId === null) {
      return null
    }
    return (
      state.sessionCache[state.activeId]?.title ??
      state.sessions.find((item) => item.id === state.activeId)?.title ??
      ''
    )
  })

  usePreventPageScroll(isMobile)

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  useLayoutEffect(() => {
    document.getElementById('root')?.toggleAttribute('inert', !currentPage)
    if (!currentPage) {
      for (const sessionId of Object.keys(useChatStore.getState().streaming)) {
        stopReply(sessionId)
      }
    }
  }, [currentPage])

  useEffect(() => {
    if (pluginPage === PLUGIN_MANAGER) {
      document.title = t('plugins') + ' · ' + t('appName')
      return
    }
    if (plugin) {
      const title = plugin.manifest.permissions.enhance
        ? t('enhanceTitle')
        : (plugin.manifest.pageTitle ?? plugin.name)
      document.title = title + ' · ' + t('appName')
      return
    }
    document.title =
      activeId === null
        ? t('uiSystemPromptForNewChat')
        : t('uiTabTitleChat', { title: activeTitle || t('untitledChat') })
  }, [activeId, activeTitle, pluginPage, plugin, t])

  // 文件数、存储空间达到上限时，附件上只显示「上传失败」，原因用 toast 说明
  useEffect(() => onUploadNotice(showToast), [])
  useEffect(bindChatPersistence, [])
  useEffect(() => {
    return ready || initError ? bindBrowserKeySession() : undefined
  }, [ready, initError])

  useLayoutEffect(bindPluginNavigation, [])
  // 搜索结果面板只属于当前会话
  useEffect(closeSearchPanel, [activeId, pluginPage])
  // 移动端选中会话、切换布局后收起抽屉
  useEffect(closeMobileSider, [activeId, isMobile])

  useEffect(() => {
    startPlugins()
    initSync()
    void Promise.all([
      initializeSkills(),
      initConnections(),
      restoreWorkspace().catch(() => showToast(translate('workspaceStorageError'))),
      initImageAssets().catch(() => showToast(translate('uiImageHistoryReadFailed'))),
    ]).then(initChat)
    const check = () => void checkWorkspace()
    window.addEventListener('focus', check)
    return () => window.removeEventListener('focus', check)
  }, [])

  return (
    <SessionActivityProvider>
      <div ref={frameRef} className={styles.frame}>
        <Sider mobile={isMobile} collapsed={siderCollapsed} />
        <main className={styles.main}>
          {saveError ? (
            <div className={styles.saveError} role="alert">
              <span>{t('sessionSaveFailed')}</span>
              <Button
                variant="outlined"
                size="s"
                disabled={importingHistory}
                onClick={retrySaveSessions}
              >
                {t('retry')}
              </Button>
            </div>
          ) : null}
          <div
            className={styles.content}
            style={pluginPage ? { visibility: 'hidden' } : undefined}
            {...(pluginPage && { inert: '' })}
          >
            {!ready || (activeId !== null && !session) ? (
              <div className={styles.loadingView}>
                {isMobile ? <MobileHeader /> : null}
                <div className={styles.loadingState} role="status" aria-live="polite">
                  <span>
                    {(!ready ? initError : sessionLoadError)
                      ? t(!ready ? 'sessionListLoadFailed' : 'sessionLoadFailed')
                      : t('sessionLoading')}
                  </span>
                  {(!ready ? initError : sessionLoadError) ? (
                    <Button
                      variant="outlined"
                      size="m"
                      onClick={() => {
                        if (!ready) {
                          void initChat()
                        } else if (activeId !== null) {
                          selectSession(activeId)
                        }
                      }}
                    >
                      {t('retry')}
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : session ? (
              <SessionView
                session={session}
                streaming={streaming}
                siderCollapsed={siderCollapsed}
              />
            ) : (
              <Welcome />
            )}
          </div>
          {pluginPage === PLUGIN_MANAGER ? (
            <PluginManager collapsed={siderCollapsed} mobile={isMobile} />
          ) : pluginPage ? (
            <PluginPage key={pluginPage} collapsed={siderCollapsed} mobile={isMobile} />
          ) : null}
        </main>
        <SearchPanel />
      </div>
      <SettingsDialog />
      <BrowserKeyDialog />
      <PluginPrompt />
      {currentPage && (ready || initError) && <PluginUpdates />}
      <Toast />
      {!currentPage ? (
        <Modal
          title={t('pageOutOfDate')}
          footer={<Button onClick={() => window.location.reload()}>{t('refreshPage')}</Button>}
          onClose={() => {}}
        >
          <p>{t('pageOutOfDateDescription')}</p>
        </Modal>
      ) : null}
    </SessionActivityProvider>
  )
}
