import { useLayoutEffect, useRef } from 'react'
import { getVisibleMessages } from '../../services/chat/branches.js'
import { PluginCard, PLUGIN_MANAGER } from '../plugins/PluginView.js'
import { Modal } from '../base/Modal.js'
import { useChatStore } from '../../services/chat/store.js'
import { usePlugins } from '../../services/plugins/manager.js'
import type { Pending } from '../../services/tools/confirmation.js'
import { useTranslate } from '../../i18n/index.js'
import type { AssistantMessage } from '../../services/chat/types.js'
import type { FileStep, PluginStep } from '../../services/chat/view.js'
import { useToolConfirmation } from '../../services/tools/confirmation.js'
import { Button } from '../base/Button.js'
import styles from './ReplyArea.module.css'

const statusLabels = {
  done: 'workspaceDone',
  rejected: 'workspaceRejected',
  failed: 'workspaceFailed',
  stopped: 'workspaceStopped',
} as const

/** 工具结果和写入预览只按纯文本展示。 */
export function FileToolCard({
  step,
  message,
}: {
  step: FileStep | PluginStep
  message: AssistantMessage
}) {
  const t = useTranslate()
  const { call, result } = step
  const pending = useToolConfirmation((state) =>
    state.pending.find(
      (p) => p.messageId === message.id && (p.call === call || p.preview?.parentId === call.id)
    )
  )
  const input = call.input as Record<string, unknown> | null
  const path = step.type === 'file' && typeof input?.path === 'string' ? input.path : ''
  const status = result
    ? statusLabels[result.status]
    : pending
      ? 'workspaceWaiting'
      : message.status === 'stopped'
        ? 'workspaceStopped'
        : message.status === 'error' || message.status === 'done'
          ? 'workspaceFailed'
          : 'workspaceRunning'
  const summary = (
    <>
      <strong>
        {result?.plugin?.name ?? call.pluginName} {call.name}
      </strong>{' '}
      <bdi>{path}</bdi> <span>{t(status)}</span>
    </>
  )
  return (
    <div className={styles.fileTool} data-state={status}>
      {result ? (
        <details>
          <summary>{summary}</summary>
          <pre>{result.content}</pre>
        </details>
      ) : (
        <div>{summary}</div>
      )}
      {result?.plugin?.card && <PluginCard part={result} messageId={message.id} />}
      {pending && !pending.preview?.modal ? <ToolPreview pending={pending} /> : null}
    </div>
  )
}
export function ToolPreview({ pending }: { pending: Pending }) {
  const t = useTranslate()
  const { call, preview } = pending
  const kind = preview?.kind
  const input = call.input as Record<string, unknown>
  return (
    <section>
      {preview && (
        <div>
          <strong>{preview.plugin}</strong> · {preview.session} · {preview.folder} ·{' '}
          {kind === 'mcp' ? call.name : String(input?.path ?? '')}
        </div>
      )}
      <strong>
        {t(
          kind === 'mcp' ? 'enhanceMcp' : kind === 'append'
            ? 'pluginAppend'
            : kind === 'draft'
              ? 'pluginDraft'
              : kind === 'model'
                ? 'pluginCost'
                : 'workspaceConfirm'
        )}
      </strong>
      {call.name === 'edit_file' ? (
        <>
          <div>{t('workspaceBefore')}</div>
          <pre>{String(input?.oldText ?? '')}</pre>
          <div>{t('workspaceAfter')}</div>
          <pre>{String(input?.newText ?? '')}</pre>
        </>
      ) : (
        <>
          {!kind && <div>{t('workspaceOverwrite')}</div>}
          <pre>{kind === 'mcp' ? JSON.stringify(input, null, 2) : String(input?.content ?? '')}</pre>
        </>
      )}
      <footer>
        <Button variant="outlined" size="s" onClick={() => pending.answer(false)}>
          {t('workspaceConfirmNo')}
        </Button>
        <Button variant="primary" size="s" onClick={() => pending.answer(true)}>
          {t(kind ? 'pluginAllow' : 'workspaceConfirmYes')}
        </Button>
      </footer>
    </section>
  )
}
// Keep the active chat’s write preview reachable while managing its plugin (including disabling it).
export function ManagerPrompts() {
  const activeId = useChatStore((s) => s.activeId)
  const session = useChatStore((s) => (activeId ? s.sessionCache[activeId] : undefined))
  const visible = session ? getVisibleMessages(session) : undefined
  const pending = useToolConfirmation((s) => s.pending)
  return (
    <>
      {pending.map((p) =>
        p.preview && !p.preview.modal && visible?.some((m) => m.id === p.messageId) ? (
          <div
            key={p.messageId + ':' + p.call.id}
            className={styles.fileTool}
            role="region"
            aria-label={p.preview.plugin}
          >
            <ToolPreview pending={p} />
          </div>
        ) : null
      )}
    </>
  )
}
export function PluginPrompt() {
  const activeId = useChatStore((s) => s.activeId)
  const page = usePlugins((s) => s.page)
  const session = useChatStore((s) => (activeId ? s.sessionCache[activeId] : undefined))
  const visible = session ? getVisibleMessages(session) : undefined
  const pending = useToolConfirmation((s) =>
    s.pending.find(
      (p) =>
        p.preview &&
        (p.preview.modal ||
          (page && page !== PLUGIN_MANAGER) ||
          !visible?.some((m) => m.id === p.messageId))
    )
  )
  const panel = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!pending || !panel.current) {
      return
    }
    const opener = document.activeElement
    // Focus the safe choice. Do not leave keyboard input in a sandbox behind the dialog.
    panel.current.querySelector('button')?.focus({ preventScroll: true })
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus({ preventScroll: true })
      }
    }
  }, [pending])
  return pending ? (
    <Modal
      className={styles.pluginPrompt}
      title={pending.preview?.plugin}
      onClose={() => pending.answer(false)}
    >
      <div
        ref={panel}
        className={styles.fileTool}
        onKeyDown={(e) => {
          if (e.key === 'Tab') {
            e.preventDefault()
            const buttons = e.currentTarget.querySelectorAll('button')
            buttons[document.activeElement === buttons[0] ? 1 : 0]?.focus()
          }
        }}
      >
        <ToolPreview pending={pending} />
      </div>
    </Modal>
  ) : null
}
