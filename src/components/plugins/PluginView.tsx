import { canOpen } from '../../services/enhance/state.js'
import { enhanceId } from '../../services/enhance/versions.js'
import clsx from 'clsx'
import { dimensions, pluginId } from '../../services/plugins/contract.js'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { useChatStore } from '../../services/chat/store.js'
import type { ToolResultPart } from '../../services/chat/types.js'
import { useWorkspace } from '../../services/workspace/store.js'
import type { Installed } from '../../services/plugins/db.js'
import type { EnhanceTab } from '../../services/enhance/slash.js'
import { usePlugins, active, installed } from '../../services/plugins/manager.js'
import { display } from '../../services/plugins/runtime.js'
import { usePageUsage } from '../../services/plugins/model.js'
import { closeMobileSider } from '../sider/mobileSiderState.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { IconArrowLeftOutline16 } from '../base/icons.js'
import { Modal } from '../base/Modal.js'
import { OpenSiderButton } from '../sider/OpenSiderButton.js'
import { PluginConfig } from './PluginConfig.js'
import styles from './Plugins.module.css'

const Enhance = lazy(() =>
  import('../enhance/IsolatedPage.js').then(({ IsolatedPage }) => ({ default: IsolatedPage }))
)
export function Permissions({ item }: { item: Installed }) {
  const t = useTranslate(),
    p = item.manifest.permissions
  return (
    <>
      {[
        p.files && t(p.files === 'read' ? 'pluginFilesRead' : 'pluginFilesWrite'),
        !!p.network?.length && t('pluginNetwork') + ' ' + p.network.join(', '),
        p.model && t('pluginComplete'),
        p.enhance && t('enhanceGrant'),
        p.sendMessage && t('pluginSend'),
      ]
        .filter(Boolean)
        .join(' · ') || t('pluginNone')}
    </>
  )
}
// A colon cannot occur in an installed plugin ID.
export const PLUGIN_MANAGER = ':plugins'
const managerHash = '#plugins'
const pluginRoute = /^#plugins\/([a-z0-9][a-z0-9-]{0,63})$/
function routeFromHash(hash: string) {
  if (hash === managerHash) {
    return PLUGIN_MANAGER
  }
  const id = pluginRoute.exec(hash)?.[1]
  return id && pluginId.test(id) ? id : undefined
}
export function bindPluginNavigation() {
  const sync = () => {
    const state = usePlugins.getState()
    const route = routeFromHash(location.hash)
    if (!route) {
      if (state.page) {
        usePlugins.setState({ page: undefined, initialTab: undefined })
      }
      return
    }
    if (route === PLUGIN_MANAGER) {
      if (state.page !== route) {
        closeMobileSider()
        usePlugins.setState({ page: route, initialTab: undefined })
      }
      return
    }
    if (!state.ready) {
      return
    }
    const item = state.items.find((candidate) => candidate.id === route)
    if (!item || !active(item) || !item.manifest.renderPage) {
      history.replaceState(history.state, '', managerHash)
      usePlugins.setState({ page: PLUGIN_MANAGER, initialTab: undefined })
      return
    }
    if (state.page !== route) {
      closeMobileSider()
      usePlugins.setState({ page: route, initialTab: undefined })
    }
  }
  sync()
  window.addEventListener('hashchange', sync)
  window.addEventListener('popstate', sync)
  const unsubscribePlugins = usePlugins.subscribe((state, prev) => {
    if (state.items !== prev.items || state.ready !== prev.ready) {
      sync()
    }
  })
  const unsubscribe = useChatStore.subscribe((state, prev) => {
    if (state.activeId !== prev.activeId) {
      const { items, page } = usePlugins.getState()
      if (
        !state.activeId &&
        items.some((item) => item.id === page && item.manifest.permissions.enhance)
      ) {
        return
      }
      closePlugin()
    }
  })
  return () => {
    window.removeEventListener('hashchange', sync)
    window.removeEventListener('popstate', sync)
    unsubscribePlugins()
    unsubscribe()
  }
}
function setPluginHash(hash: string, replace = false) {
  if (location.hash === hash) {
    return
  }
  const method = replace ? 'replaceState' : 'pushState'
  history[method](
    { ...history.state, pluginNavigation: true },
    '',
    hash || location.href.split('#')[0]
  )
}
let opener: HTMLElement | undefined
export function openPlugin(page: string, button: HTMLElement, initialTab?: EnhanceTab) {
  if (initialTab && (page !== enhanceId || !canOpen(initialTab))) {
    return
  }
  setPluginHash(page === PLUGIN_MANAGER ? managerHash : '#plugins/' + page)
  opener = button
  closeMobileSider()
  usePlugins.setState({ page, initialTab })
}
export function openPluginManager(button: HTMLElement, expandId?: string) {
  setPluginHash(managerHash)
  opener = button
  closeMobileSider()
  usePlugins.setState({ page: PLUGIN_MANAGER, initialTab: undefined, expandId })
}
export function usePluginFocus(page?: string) {
  const header = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (!page) {
      return
    }
    header.current
      ?.querySelector<HTMLElement>('[data-initial-focus]')
      ?.focus({ preventScroll: true })
    return () => {
      requestAnimationFrame(() => {
        // Do not interrupt typing if the user already returned to the composer.
        if (
          usePlugins.getState().page ||
          document.querySelector('[role=dialog]') ||
          document.activeElement?.id === 'chat-input'
        ) {
          return
        }
        const target =
          opener?.isConnected && !opener.closest('[inert]')
            ? opener
            : document.querySelector<HTMLElement>('#chat-input')
        target?.focus({ preventScroll: true })
      })
    }
  }, [page])
  return header
}
export function PageLinks() {
  const t = useTranslate(),
    items = usePlugins((s) => s.items),
    page = usePlugins((s) => s.page)
  const pages = items
    .filter((i) => active(i) && i.manifest.renderPage)
    .sort(
      (a, b) => Number(!!a.manifest.permissions.enhance) - Number(!!b.manifest.permissions.enhance)
    )
  return pages.length ? (
    <section className={styles.pages} aria-label={t('pluginPages')}>
      {pages.map((item) => (
        <button
          key={item.id}
          aria-current={page === item.id}
          onClick={(e) => openPlugin(item.id, e.currentTarget)}
        >
          {item.manifest.permissions.enhance
            ? t('enhanceTitle')
            : (item.manifest.pageTitle ?? item.name)}
        </button>
      ))}
    </section>
  ) : null
}
function enhanceUpdates() {
  openPluginManager(
    document.querySelector<HTMLElement>('[data-plugin-view] [data-initial-focus]') ?? document.body,
    enhanceId
  )
}
export function closePlugin() {
  if (location.hash === managerHash || pluginRoute.test(location.hash)) {
    setPluginHash('', true)
  }
  usePlugins.setState({ page: undefined, initialTab: undefined })
}
export function PluginPage({ collapsed, mobile }: { collapsed: boolean; mobile: boolean }) {
  const t = useTranslate()
  const item = usePlugins((s) => s.items.find((i) => i.id === s.page))
  const initialTab = usePlugins((s) => s.initialTab)
  const session = useChatStore((s) => (s.activeId ? s.sessionCache[s.activeId] : undefined))
  const workspace = useWorkspace((s) => s.workspaces.find((w) => w.id === session?.workspaceId))
  const usage = usePageUsage((s) => (item ? s.usage[item.id] : undefined))
  const header = usePluginFocus(item?.id)
  const [config, showConfig] = useState(false)
  const configButton = useRef<HTMLElement>()
  if (!item || !active(item)) {
    return null
  }
  return (
    <section
      data-plugin-view
      className={clsx(
        styles.page,
        collapsed && styles.narrow,
        item.manifest.permissions.enhance && styles.enhancePage
      )}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !document.querySelector('[role=dialog]')) {
          closePlugin()
        }
      }}
    >
      <header ref={header}>
        <div className={clsx(styles.actions, styles.pageActions)}>
          {mobile && <OpenSiderButton mobile />}
          <IconButton
            data-initial-focus
            size="xs"
            icon={<IconArrowLeftOutline16 />}
            tooltip={t('pluginBack')}
            onClick={closePlugin}
          />
          <strong>
            {item.manifest.permissions.enhance
              ? t('enhanceTitle')
              : (item.manifest.pageTitle ?? item.name)}
          </strong>
          <small>{item.version}</small>
          {!!item.manifest.config.length && (
            <Button
              size="s"
              variant="outlined"
              onClick={(e) => {
                configButton.current = e.currentTarget
                showConfig(true)
              }}
            >
              {t('pluginConfig')}
            </Button>
          )}
        </div>
        {!item.manifest.permissions.enhance && (
          <>
            {session ? (
              <div>
                {t('pluginScope')} · {session.title || t('untitledChat')} ·{' '}
                {workspace?.fs ? workspace.name : t('runtimeDisconnected')} ·{' '}
                {t(
                  session.permissionMode === 'full'
                    ? 'workspacePermissionFull'
                    : 'workspacePermissionAsk'
                )}
              </div>
            ) : (
              <div>{t('pluginNoSession')}</div>
            )}
            <small>
              <Permissions item={item} />{' '}
              {usage && (
                <>
                  {' '}
                  · {t('pluginUsage')} {usage.calls} · {usage.input ?? '?'} / {usage.output ?? '?'}{' '}
                  Token
                </>
              )}
            </small>
          </>
        )}
      </header>
      {config && (
        <Modal
          className={styles.review}
          title={item.name + ' · ' + t('pluginConfig')}
          closable
          onClose={() => {
            showConfig(false)
            configButton.current?.focus()
          }}
        >
          <PluginConfig item={item} />
        </Modal>
      )}
      {item.manifest.permissions.enhance ? (
        <Suspense fallback={<p role="status">…</p>}>
          <Enhance
            key={item.generation}
            close={closePlugin}
            updates={enhanceUpdates}
            initialTab={initialTab}
          />
        </Suspense>
      ) : (
        <Frame
          key={JSON.stringify([item.id, session?.id, workspace?.id, !!workspace?.fs])}
          item={item}
          sessionId={session?.id}
        />
      )}
    </section>
  )
}
function Frame({
  item,
  sessionId,
  part,
}: {
  item: Installed
  sessionId?: string
  part?: ToolResultPart
}) {
  const ref = useRef<HTMLDivElement>(null)
  const t = useTranslate(),
    [failed, setFailed] = useState(false)
  const [visible, setVisible] = useState(!part)
  const page = usePlugins((s) => s.page)
  const { id, approval, generation } = item
  useEffect(() => {
    if (!part || !ref.current) {
      return
    }
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [part])
  useEffect(() => {
    const element = ref.current,
      live = installed(id)
    if (!visible || !element || !live || (part && page)) {
      return
    }
    const c = new AbortController()
    void display(live, element, c.signal, sessionId, part)
      .then((box) => {
        box.signal.addEventListener('abort', () => {
          if (!c.signal.aborted) {
            setFailed(true)
          }
        })
      })
      .catch(() => {
        if (!c.signal.aborted) {
          setFailed(true)
        }
      })
    return () => c.abort()
  }, [id, approval, generation, part, sessionId, visible, page])
  const card = part?.plugin?.card
  return failed ? (
    <div className={styles.static}>
      {t('pluginFailed')} {part?.content.slice(0, 256)}
    </div>
  ) : (
    <div
      ref={ref}
      className={styles.frame}
      style={card ? { width: card.width, height: card.height } : undefined}
    />
  )
}
export function PluginCard({ part, messageId }: { part: ToolResultPart; messageId: string }) {
  const meta = part.plugin,
    t = useTranslate()
  const sessionId = useChatStore((s) => s.activeId)
  const bound = useChatStore((s) =>
    s.activeId ? s.sessionCache[s.activeId]?.workspaceId : undefined
  )
  const folder = useWorkspace((s) => (s.fs ? s.activeId : undefined))
  const item = usePlugins((s) => s.items.find((i) => i.id === meta?.id))
  if (!meta?.card) {
    return null
  }
  if (
    !dimensions(meta.card) ||
    (part.observation === 'workspace'
      ? !part.workspaceId || part.workspaceId !== bound || part.workspaceId !== folder
      : part.observation !== 'pure' || !!part.workspaceId) ||
    (meta.hasData && meta.data === undefined) ||
    !item ||
    !active(item) ||
    !item.manifest.renderCard ||
    meta.sha256 !== item.sha256 ||
    meta.source !== item.source ||
    meta.version !== item.version ||
    meta.messageId !== messageId ||
    meta.callId !== part.tool_use_id ||
    sessionId !== meta.sessionId
  ) {
    return (
      <div className={styles.static}>
        {t('pluginStatic')} · {part.content.slice(0, 256)}
      </div>
    )
  }
  return <Frame item={item} part={part} sessionId={sessionId} />
}
