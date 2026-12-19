import { useEffect, useState } from 'react'
import { unlockBrowserKeys } from '../../services/connections.js'
import { keyVaultErrorMessage } from '../../services/keyVault.js'
import { useSettings } from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { IconWarningOutline16 } from '../base/icons.js'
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

export function DisableBrowserKeysPrompt({
  cancel,
  confirm,
}: {
  cancel: () => void
  confirm: () => void
}) {
  const tr = useCopy()
  const [seconds, setSeconds] = useState(5)
  useEffect(() => {
    const deadline = performance.now() + 5000
    let timer: number
    const tick = () => {
      const left = Math.max(0, deadline - performance.now())
      setSeconds(Math.ceil(left / 1000))
      if (left > 0) {
        timer = window.setTimeout(tick, Math.min(left, 1000))
      }
    }
    timer = window.setTimeout(tick, 1000)
    return () => window.clearTimeout(timer)
  }, [])

  return (
    <Modal
      className={styles.deleteConfirm}
      title={
        <span className={styles.vaultWarning}>
          <IconWarningOutline16 />
          {tr('uiBrowserKeyStorageOff')}
        </span>
      }
      onClose={cancel}
      footer={
        <div className={styles.deleteActions}>
          <Button variant="outlined" autoFocus onClick={cancel}>
            {tr('uiBrowserKeyStorageKeepOn')}
          </Button>
          <Button
            className={styles.vaultConfirm}
            variant="danger"
            disabled={seconds > 0}
            onClick={confirm}
          >
            {tr('uiBrowserKeyStorageTurnOff')}
            {seconds > 0 && tr('uiCountdownSeconds', { count: seconds })}
          </Button>
        </div>
      }
    >
      {tr('uiThisDeletesEncryptedCopy')}
      <div className={styles.vaultRisk}>
        {tr('uiPasskeyProtectPlaintextKeys')}
      </div>
    </Modal>
  )
}

function UnlockPrompt() {
  const tr = useCopy()
  const locale = useSettings((state) => state.locale)
  const pageOnly = useSettings((state) => state.vaultPolicy.scope === 'page')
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
          {tr('uiUnlockBrowserKeyVault')}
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
            {tr('uiNotNow')}
          </Button>
          <Button autoFocus disabled={busy} onClick={() => void unlock()}>
            {busy ? tr('uiVerifying') : tr('uiUnlockWithPasskey')}
          </Button>
        </div>
      }
    >
      {pageOnly ? tr('uiSavedKeysUsableInThisPage') : tr('uiSavedKeysUsableAcrossTabs')}
      {error && (
        <div role="alert" className={styles.vaultError}>
          {error}
        </div>
      )}
    </Modal>
  )
}
