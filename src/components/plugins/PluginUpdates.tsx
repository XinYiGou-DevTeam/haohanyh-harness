import { useEffect, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import type { Installed } from '../../services/plugins/db.js'
import {
  checkUpdate,
  dismissUpdate,
  noteUpdateShown,
  usePlugins,
  type Candidate,
} from '../../services/plugins/manager.js'
import { PluginError } from '../../services/plugins/schema.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { PluginReview, UpdateNotice } from './PluginReview.js'
import styles from './Plugins.module.css'

export function PluginUpdates() {
  const item = usePlugins((s) => s.updates[0])
  return item ? <UpdatePrompt key={item.id + ':' + item.generation} item={item} /> : null
}

function UpdatePrompt({ item }: { item: Installed }) {
  const t = useTranslate()
  const [visible, setVisible] = useState(false)
  const [candidate, review] = useState<Candidate>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const controller = useRef<AbortController>()
  useEffect(() => {
    if (visible) {
      noteUpdateShown(item)
    }
  }, [visible, item])
  useEffect(() => {
    // Let an existing permission request or other dialog finish first.
    let opener: Element | null = null
    const observer = new MutationObserver(show)
    function show() {
      if (!document.querySelector('[role=dialog]')) {
        observer.disconnect()
        opener = document.activeElement
        setVisible(true)
      }
    }
    observer.observe(document.body, { childList: true, subtree: true })
    show()
    return () => {
      observer.disconnect()
      controller.current?.abort()
      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus({ preventScroll: true })
      }
    }
  }, [])
  async function inspect() {
    const c = new AbortController()
    controller.current = c
    setBusy(true)
    setError('')
    try {
      const result = await checkUpdate(item, c.signal)
      if (!c.signal.aborted) {
        review(result)
      }
    } catch (e) {
      if (!c.signal.aborted) {
        setError(e instanceof PluginError ? e.message : t('pluginDownload'))
      }
    } finally {
      if (!c.signal.aborted) {
        setBusy(false)
      }
    }
  }
  const close = () => dismissUpdate(item)
  if (!visible) {
    return null
  }
  if (candidate) {
    return <PluginReview candidate={candidate} onClose={close} onApproved={close} />
  }
  return (
    <Modal
      className={styles.review}
      mainClassName={styles.reviewBody}
      title={t('pluginUpdateTitle')}
      onClose={close}
      footer={
        <>
          <Button size="m" variant="outlined" autoFocus onClick={close}>
            {t('pluginLater')}
          </Button>
          <Button size="m" disabled={busy} onClick={() => void inspect()}>
            {t(busy ? 'pluginFetching' : error ? 'retry' : 'pluginViewUpdate')}
          </Button>
        </>
      }
    >
      <strong>
        {item.name} · {item.version}
        {item.update?.required && ' → ' + item.update.version}
      </strong>
      <UpdateNotice item={item} />
      {!item.update?.required && <p>{t('pluginOptional')}</p>}
      <small>
        {t('pluginSource')} · {item.source}
      </small>
      {error && <p role="alert">{error}</p>}
    </Modal>
  )
}
