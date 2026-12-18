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
          {tr('关闭浏览器密钥保存？', 'Turn off browser key storage?')}
        </span>
      }
      onClose={cancel}
      footer={
        <div className={styles.deleteActions}>
          <Button variant="outlined" autoFocus onClick={cancel}>
            {tr('保持开启', 'Keep on')}
          </Button>
          <Button
            className={styles.vaultConfirm}
            variant="danger"
            disabled={seconds > 0}
            onClick={confirm}
          >
            {tr('确认关闭', 'Turn off')}
            {seconds > 0 && tr(`（${seconds} 秒）`, ` (${seconds}s)`)}
          </Button>
        </div>
      }
    >
      {tr(
        '关闭后将删除浏览器中的加密副本。已解锁的 API Key 可临时使用，刷新或关闭本页后需重新填写。',
        'This deletes the encrypted copies. Unlocked API keys stay in memory until you reload or close this page.'
      )}
      <div className={styles.vaultRisk}>
        {tr(
          '以明文保存在计算机上的密钥可能被窃取，导致额度被盗用或产生额外费用。保持开启，浏览器可通过 Passkey 统一管理密钥的加密与解密。',
          'Plaintext keys on your computer can be stolen and used at your expense. Keep this on to manage key encryption and decryption in your browser with a passkey.'
        )}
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
      {pageOnly
        ? tr(
            '解锁后即可在本页使用已保存的 API Key。其他标签页需要单独解锁。',
            'Unlock to use your saved API keys on this page. Other tabs need to be unlocked separately.'
          )
        : tr(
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
