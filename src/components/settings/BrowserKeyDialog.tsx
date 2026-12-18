import { useEffect, useState } from 'react'
import { unlockBrowserKeys } from '../../services/connections.js'
import { keyVaultErrorMessage } from '../../services/keyVault.js'
import { useSettings } from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { useCopy } from './providerCopy.js'
import { closeKeyDialog, openKeyDialog, useSettingsDialog } from './settingsDialogState.js'
import styles from './Settings.module.css'

export function BrowserKeyDialog() {
  const locked = useSettings((state) => state.lockedKeyIds)
  const open = useSettingsDialog((state) => state.unlockOpen)
  useEffect(() => {
    if (!locked) {
      closeKeyDialog()
      return
    }
    // Give an unlocked tab a chance to respond without flashing the dialog.
    const timer = window.setTimeout(openKeyDialog, 250)
    return () => window.clearTimeout(timer)
  }, [locked])
  return locked && open ? <UnlockPrompt /> : null
}

export async function unlockWithNotice() {
  await unlockBrowserKeys()
  showToast({ key: 'passkeyUnlocked', type: 'success' })
}

function UnlockPrompt() {
  const tr = useCopy()
  const locale = useSettings((state) => state.locale)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const unlock = async () => {
    setBusy(true)
    setError('')
    try {
      await unlockWithNotice()
    } catch (reason) {
      setError(keyVaultErrorMessage(reason, locale))
      setBusy(false)
    }
  }
  return (
    <Modal
      className={styles.deleteConfirm}
      title={
        <span className={styles.vaultTitle}>
          <svg
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          >
            <rect x="3" y="8" width="14" height="10" rx="3" />
            <path d="M6 8V6a4 4 0 0 1 8 0v2M10 12v2" strokeLinecap="round" />
          </svg>
          {tr('解锁浏览器密钥库', 'Unlock browser key vault')}
        </span>
      }
      onClose={() => {
        if (!busy) {
          closeKeyDialog()
        }
      }}
      footer={
        <div className={styles.deleteActions}>
          <Button variant="outlined" disabled={busy} onClick={closeKeyDialog}>
            {tr('稍后解锁', 'Not now')}
          </Button>
          <Button autoFocus disabled={busy} onClick={() => void unlock()}>
            {busy ? tr('验证中…', 'Verifying…') : tr('使用 Passkey 解锁', 'Unlock with passkey')}
          </Button>
        </div>
      }
    >
      {tr(
        '解锁后即可继续使用此前保存的 API Key。同一浏览器中打开的本站标签页也会一起解锁。',
        'Unlock to use your saved API keys. Other tabs open on this site in this browser will unlock too.'
      )}
      {error && (
        <div role="alert" className={styles.vaultError}>
          {error}
        </div>
      )}
    </Modal>
  )
}
