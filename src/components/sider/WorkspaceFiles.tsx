import { useEffect, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { checkWorkspace, useWorkspace } from '../../services/workspace/store.js'
import type { Entry } from '../../services/workspace/fileSystem.js'
import {
  IconChevronDownOutline14,
  IconChevronRightOutline14,
  IconFileOutline16,
  IconFolderCloseOutline16,
} from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import styles from './WorkspaceFiles.module.css'

async function readDirectory(path: string[], fs: NonNullable<ReturnType<typeof useWorkspace.getState>['fs']>, signal: AbortSignal) {
  const entries: Entry[] = []
  for await (const entry of fs.list(path, signal)) {
    entries.push(entry)
    if (entries.length >= 500) {
      break
    }
  }
  return entries.sort((a, b) => a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'directory' ? -1 : 1)
}

export function WorkspaceFiles() {
  const t = useTranslate()
  const fs = useWorkspace((state) => state.fs)
  const name = useWorkspace((state) => state.name)
  const [entries, setEntries] = useState<Entry[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setEntries(null)
    setFailed(false)
    if (!fs) {
      return
    }
    const controller = new AbortController()
    void readDirectory([], fs, controller.signal).then(setEntries).catch(() => {
      if (!controller.signal.aborted) {
        setFailed(true)
      }
    })
    return () => controller.abort()
  }, [fs])

  if (!name) {
    return null
  }
  if (!fs) {
    return (
      <div className={styles.note}>
        <span>{t('workspaceUnavailable')}</span>
        <button
          type="button"
          className={styles.reauthorize}
          onClick={() =>
            void checkWorkspace(true).catch((error: unknown) => {
              if (!(error instanceof DOMException && error.name === 'AbortError')) {
                showToast(t('workspaceOpenFailed'))
              }
            })
          }
        >
          {t('workspaceReauthorize')}
        </button>
      </div>
    )
  }
  if (failed) {
    return <div className={styles.note}>{t('workspaceLoadFailed')}</div>
  }
  if (!entries) {
    return <div className={styles.note}>{t('workspaceLoading')}</div>
  }
  if (!entries.length) {
    return <div className={styles.note}>{t('workspaceEmpty')}</div>
  }
  return (
    <div className={styles.tree} role="tree" aria-label={t('workspaceFiles')}>
      {entries.map((entry) => <WorkspaceEntry key={entry.name} entry={entry} path={[entry.name]} depth={0} />)}
    </div>
  )
}

function WorkspaceEntry({ entry, path, depth }: { entry: Entry; path: string[]; depth: number }) {
  const fs = useWorkspace((state) => state.fs)
  const [expanded, setExpanded] = useState(false)
  const [entries, setEntries] = useState<Entry[] | null>(null)
  const [failed, setFailed] = useState(false)
  const controllerRef = useRef<AbortController | null>(null)
  const t = useTranslate()

  useEffect(() => {
    controllerRef.current?.abort()
    controllerRef.current = null
    setExpanded(false)
    setEntries(null)
    setFailed(false)
  }, [fs])

  const toggle = () => {
    if (entry.type !== 'directory' || !fs || depth >= 12) {
      return
    }
    if (expanded) {
      controllerRef.current?.abort()
      controllerRef.current = null
      setExpanded(false)
      return
    }
    setExpanded(true)
    if (entries) {
      return
    }
    const controller = new AbortController()
    controllerRef.current = controller
    void readDirectory(path, fs, controller.signal).then((next) => {
      if (!controller.signal.aborted && useWorkspace.getState().fs === fs) {
        setEntries(next)
      }
    }).catch(() => {
      if (!controller.signal.aborted && useWorkspace.getState().fs === fs) {
        setFailed(true)
      }
    })
  }

  return (
    <>
      <button
        type="button"
        className={styles.entry}
        role="treeitem"
        aria-expanded={entry.type === 'directory' ? expanded : undefined}
        title={path.join('/')}
        style={{ paddingLeft: (8 + depth * 16) + 'px' }}
        onClick={toggle}
      >
        <span className={styles.arrow} aria-hidden>
          {entry.type === 'directory' ? (
            expanded ? <IconChevronDownOutline14 /> : <IconChevronRightOutline14 />
          ) : null}
        </span>
        <span className={styles.icon} aria-hidden>
          {entry.type === 'directory' ? <IconFolderCloseOutline16 /> : <IconFileOutline16 />}
        </span>
        <span className={styles.name}>{entry.name}</span>
      </button>
      {expanded && entry.type === 'directory' ? (
        failed ? <div className={styles.note} style={{ paddingLeft: (30 + depth * 16) + 'px' }}>{t('workspaceLoadFailed')}</div>
          : entries ? entries.length ? entries.map((child) => <WorkspaceEntry key={child.name} entry={child} path={[...path, child.name]} depth={depth + 1} />)
            : <div className={styles.note} style={{ paddingLeft: (30 + depth * 16) + 'px' }}>{t('workspaceEmpty')}</div>
            : <div className={styles.note} style={{ paddingLeft: (30 + depth * 16) + 'px' }}>{t('workspaceLoading')}</div>
      ) : null}
    </>
  )
}
