import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslate } from '../../i18n/index.js'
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
import { IconChevronDownOutline14, IconCloseFill14 } from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import styles from './WorkspacePicker.module.css'

const FolderIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
    <path d="M1.5 4a1.5 1.5 0 0 1 1.5-1.5h3l2 2h5A1.5 1.5 0 0 1 14.5 6v6a1.5 1.5 0 0 1-1.5 1.5H3A1.5 1.5 0 0 1 1.5 12zM1.5 7h13" />
  </svg>
)

export function WorkspacePicker({ placement = 'composer', unsupported = false }: { placement?: 'composer' | 'sidebar'; unsupported?: boolean }) {
  const t = useTranslate()
  const { workspaces, activeId, name, fs, ready } = useWorkspace()
  const [open, setOpen] = useState(false)
  const { anchorRef, floatingRef, position } = useAnchoredPosition<HTMLButtonElement, HTMLDivElement>(open, {
    side: placement === 'composer' ? 'top' : 'bottom',
    align: 'start',
    offset: 6,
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
  const add = () => {
    setOpen(false)
    void addWorkspace().catch(onError)
  }
  const activeName = name || t('workspaceChoose')
  return (
    <div className={`${styles.root} ${placement === 'sidebar' ? styles.sidebar : styles.composer}`}>
      {placement === 'sidebar' ? <span className={styles.heading}>{t('workspaceLabel')}</span> : null}
      <div className={styles.actions}>
        <button
          ref={anchorRef}
          type="button"
          className={styles.trigger}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={activeName}
          title={activeName}
          onClick={() => setOpen((value) => !value)}
        >
          <FolderIcon />
          <span>{activeName}</span>
          <IconChevronDownOutline14 />
        </button>
        {name && !fs ? (
          <button type="button" className={styles.reauthorize} onClick={() => void checkWorkspace(true).catch(onError)}>
            {t('workspaceReauthorize')}
          </button>
        ) : null}
        {workspaces.length ? (
          <IconButton
            size="xs"
            icon={<IconCloseFill14 />}
            tooltip={t('workspaceClose')}
            onClick={() => void setActiveWorkspace(undefined).catch(onError)}
          />
        ) : null}
        {!workspaces.length ? (
          <button type="button" className={styles.add} onClick={add}>
            {t('workspaceAdd')}
          </button>
        ) : null}
      </div>
      {unsupported && fs ? <small className={styles.hint}>{t('workspaceUnsupportedModel')}</small> : null}
      {open ? createPortal(
        <div ref={floatingRef} className={styles.menu} style={position ?? undefined} role="listbox" aria-label={t('workspaceLabel')}>
          <div className={styles.list}>
            {workspaces.map((workspace) => (
              <div className={styles.row} key={workspace.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={workspace.id === activeId}
                  className={styles.option}
                  title={workspace.name}
                  onClick={() => {
                    setOpen(false)
                    void setActiveWorkspace(workspace.id, true).catch(onError)
                  }}
                >
                  <FolderIcon />
                  <span>{workspace.name}</span>
                  {workspace.id === activeId ? <span className={styles.check} aria-hidden>✓</span> : null}
                </button>
                <IconButton
                  size="xs"
                  icon={<IconCloseFill14 />}
                  tooltip={t('workspaceForget', { name: workspace.name })}
                  onClick={() => void forgetWorkspace(workspace.id).catch(onError)}
                />
              </div>
            ))}
          </div>
          <div className={styles.footer}>
            <button type="button" className={styles.add} onClick={add}>
              <span aria-hidden>＋</span> {t('workspaceAdd')}
            </button>
          </div>
        </div>,
        document.body
      ) : null}
    </div>
  )
}
