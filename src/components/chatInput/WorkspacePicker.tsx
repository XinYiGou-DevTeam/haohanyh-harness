import clsx from 'clsx'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslate } from '../../i18n/index.js'
import { setSessionWorkspace } from '../../services/chat/store.js'
import {
  addWorkspace,
  canPickDirectory,
  checkWorkspace,
  forgetWorkspace,
  setActiveWorkspace,
  useWorkspace,
} from '../../services/workspace/store.js'
import { useAnchoredPosition, useDismiss } from '../base/anchored.js'
import { IconButton } from '../base/IconButton.js'
import {
  IconCheckOutline16,
  IconChevronDownOutline14,
  IconCloseFill14,
  IconCloseOutline16,
  IconFolderCloseOutline16,
  IconFolderOpenFill16,
  IconPlusOutline16,
} from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import styles from './WorkspacePicker.module.css'

export function WorkspacePicker({
  sessionId,
  placement = 'composer',
  unsupported = false,
}: {
  sessionId: string | null
  placement?: 'composer' | 'sidebar'
  unsupported?: boolean
}) {
  const t = useTranslate()
  const { workspaces, activeId, name, fs, ready } = useWorkspace()
  const [open, setOpen] = useState(false)
  const { anchorRef, floatingRef, position } = useAnchoredPosition<
    HTMLButtonElement,
    HTMLDivElement
  >(open, {
    side: placement === 'composer' ? 'top' : 'bottom',
    align: 'start',
    maxHeightAlign: 'start',
    offset: 4,
    maxHeight: 340,
    minSpace: 180,
  })
  useDismiss(open, [anchorRef, floatingRef], () => setOpen(false), { captureEscape: true })
  if (!ready || !canPickDirectory()) {
    return null
  }
  const onError = (error: unknown) => {
    setOpen(false)
    if (!(error instanceof DOMException && error.name === 'AbortError')) {
      showToast(t('workspaceOpenFailed'))
    }
  }
  const saveSelection = (selected: boolean) => {
    if (selected && sessionId) {
      setSessionWorkspace(sessionId, useWorkspace.getState().name)
    }
  }
  const add = () => {
    setOpen(false)
    void addWorkspace().then(saveSelection).catch(onError)
  }
  const select = (id?: string) => {
    setOpen(false)
    void setActiveWorkspace(id, true).then(saveSelection).catch(onError)
  }
  const activeName = name || t('workspaceChoose')
  return (
    <div className={clsx(styles.root, styles[placement])}>
      {placement === 'sidebar' ? (
        <span className={styles.heading}>{t('workspaceLabel')}</span>
      ) : null}
      <button
        ref={anchorRef}
        type="button"
        className={clsx(styles.trigger, !name && styles.empty)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={activeName}
        title={activeName}
        onClick={() => setOpen((value) => !value)}
      >
        {name ? <IconFolderOpenFill16 /> : <IconFolderCloseOutline16 />}
        <span className={styles.label}>{activeName}</span>
        <span className={styles.chevron} aria-hidden>
          <IconChevronDownOutline14 />
        </span>
      </button>
      {name && !fs ? (
        <button
          type="button"
          className={styles.reauthorize}
          onClick={() => void checkWorkspace(true).catch(onError)}
        >
          {t('workspaceReauthorize')}
        </button>
      ) : null}
      {unsupported && fs ? (
        <small className={styles.hint}>{t('workspaceUnsupportedModel')}</small>
      ) : null}
      {open
        ? createPortal(
            <div
              ref={floatingRef}
              className={styles.menu}
              style={position ?? undefined}
              role="menu"
              aria-label={t('workspaceLabel')}
            >
              <div className={styles.list}>
                {workspaces.map((workspace) => (
                  <div className={styles.row} key={workspace.id}>
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={workspace.id === activeId}
                      className={styles.option}
                      title={workspace.name}
                      onClick={() => select(workspace.id)}
                    >
                      <span className={styles.icon}>
                        <IconFolderCloseOutline16 />
                      </span>
                      <span className={styles.label}>{workspace.name}</span>
                      {workspace.id === activeId ? (
                        <span className={styles.check} aria-hidden>
                          <IconCheckOutline16 />
                        </span>
                      ) : null}
                    </button>
                    <IconButton
                      size="xs"
                      className={styles.forget}
                      icon={<IconCloseFill14 />}
                      tooltip={t('workspaceForget', { name: workspace.name })}
                      onClick={() =>
                        void forgetWorkspace(workspace.id).then(saveSelection).catch(onError)
                      }
                    />
                  </div>
                ))}
              </div>
              <div className={styles.footer}>
                <button type="button" role="menuitem" className={styles.option} onClick={add}>
                  <span className={styles.icon}>
                    <IconPlusOutline16 />
                  </span>
                  <span className={styles.label}>{t('workspaceAdd')}</span>
                </button>
                {activeId ? (
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.option}
                    onClick={() => select()}
                  >
                    <span className={styles.icon}>
                      <IconCloseOutline16 />
                    </span>
                    <span className={styles.label}>{t('workspaceClose')}</span>
                  </button>
                ) : null}
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  )
}
