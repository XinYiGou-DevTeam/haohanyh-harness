import { dimensions } from '../../services/plugins/contract.js'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { useChatStore } from '../../services/chat/store.js'
import type { ToolResultPart } from '../../services/chat/types.js'
import { useWorkspace } from '../../services/workspace/store.js'
import type { Installed } from '../../services/plugins/db.js'
import { usePlugins, active, installed } from '../../services/plugins/manager.js'
import { display } from '../../services/plugins/runtime.js'
import { usePageUsage } from '../../services/plugins/model.js'
import { closeMobileSider } from '../sider/mobileSiderState.js'
import { Button } from '../base/Button.js'
import styles from './Plugins.module.css'

export function Permissions({ item }: { item: Installed }) {
  const t = useTranslate(),
    p = item.manifest.permissions
  return (
    <>
      {[
        p.files && t(p.files === 'read' ? 'pluginFilesRead' : 'pluginFilesWrite'),
        !!p.network?.length && t('pluginNetwork') + ' ' + p.network.join(', '),
        p.model && t('pluginComplete'),
        p.sendMessage && t('pluginSend'),
      ]
        .filter(Boolean)
        .join(' · ') || t('pluginNone')}
    </>
  )
}
let opener: HTMLElement | undefined
export function PageLinks() {
  const t = useTranslate(),
    items = usePlugins((s) => s.items),
    page = usePlugins((s) => s.page)
  const pages = items.filter((i) => active(i) && i.manifest.renderPage)
  return pages.length ? (
    <section className={styles.pages} aria-label={t('plugins')}>
      <span>{t('plugins')}</span>
      {pages.map((item) => (
        <button
          key={item.id}
          aria-current={page === item.id}
          onClick={(e) => {
            opener = e.currentTarget
            closeMobileSider()
            usePlugins.setState({ page: item.id })
          }}
        >
          {item.name}
        </button>
      ))}
    </section>
  ) : null
}
export const closePlugin = () => usePlugins.setState({ page: undefined })
export function PluginPage({ collapsed }: { collapsed: boolean }) {
  const t = useTranslate()
  const item = usePlugins((s) => s.items.find((i) => i.id === s.page))
  const session = useChatStore((s) => (s.activeId ? s.sessionCache[s.activeId] : undefined))
  const workspace = useWorkspace((s) => s.workspaces.find((w) => w.id === session?.workspaceId))
  const usage = usePageUsage((s) => (item ? s.usage[item.id] : undefined))
  const header = useRef<HTMLElement>(null)
  const pageId = item?.id
  useLayoutEffect(() => {
    if (!pageId) {
      return
    }
    header.current?.querySelector('button')?.focus()
    return () => {
      requestAnimationFrame(() => {
        if (!usePlugins.getState().page) {
          ;(opener?.offsetWidth
            ? opener
            : document.querySelector<HTMLElement>('#chat-input')
          )?.focus({ preventScroll: true })
        }
      })
    }
  }, [pageId])
  if (!item || !active(item)) {
    return null
  }
  return (
    <section
      className={styles.page + ' ' + (collapsed ? styles.narrow : '')}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          closePlugin()
        }
      }}
    >
      <header ref={header}>
        <div className={styles.actions}>
          <Button variant="outlined" size="s" onClick={closePlugin}>
            ← {t('pluginBack')}
          </Button>
          <strong>{item.name}</strong>
          <small>{item.version}</small>
        </div>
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
      </header>
      <Frame
        key={JSON.stringify([item.id, session?.id, workspace?.id, !!workspace?.fs])}
        item={item}
        sessionId={session?.id}
      />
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
