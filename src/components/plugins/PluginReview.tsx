import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import type { Installed } from '../../services/plugins/db.js'
import { approve, reviewRisks, type Candidate } from '../../services/plugins/manager.js'
import { PluginError } from '../../services/plugins/schema.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { Permissions } from './PluginView.js'
import styles from './Plugins.module.css'

export function UpdateNotice({ item }: { item: Installed }) {
  const t = useTranslate()
  const { version, required } = item.update ?? {}
  if (required) {
    const exclusive = required.endsWith('+')
    return (
      <p role="alert">
        {t(exclusive ? 'pluginRequireAbove' : 'pluginRequireAtLeast', {
          version: exclusive ? required.slice(0, -1) : required,
        })}
      </p>
    )
  }
  return (
    <p>
      {version && version !== item.version ? t('pluginAvailable', { version }) : t('pluginChanged')}
    </p>
  )
}

export function Details({ item }: { item: Installed }) {
  const t = useTranslate(),
    m = item.manifest
  return (
    <section className={styles.entry}>
      <h4>
        {item.name} · {item.version}
      </h4>
      <p>{m.description}</p>
      {m.pageTitle && (
        <p>
          {t('pluginPage')} · {m.permissions.enhance ? t('enhanceTitle') : m.pageTitle}
        </p>
      )}
      <p>
        {t('pluginSource')} · {item.source === 'file' ? t('pluginFilename') : item.source}
      </p>
      <code>SHA-256 · {item.sha256}</code>
      <p>
        {t('pluginToolList')} · {m.tools.map((tool) => tool.name).join(', ') || '—'}{' '}
        {m.renderCard && ' · ' + t('pluginCard')} {m.renderPage && ' · ' + t('pluginPage')}
      </p>
      <div>
        {t('pluginPermissions')} · <Permissions item={item} />
      </div>
      {m.permissions.files && (m.permissions.network?.length || m.permissions.model) ? (
        <p role="alert">{t('pluginRisk')}</p>
      ) : null}
    </section>
  )
}

export function PluginReview({
  candidate,
  onClose,
  onApproved,
}: {
  candidate: Candidate
  onClose: () => void
  onApproved: () => void
}) {
  const t = useTranslate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { item, previous, pending } = candidate
  const risks = reviewRisks(candidate)
  const [downgrade, setDowngrade] = useState(false)
  const [sourceChange, setSourceChange] = useState(false)
  async function confirm() {
    setBusy(true)
    setError('')
    try {
      await approve(candidate, { downgrade, sourceChange })
      if (previous) {
        showToast({
          key: 'pluginUpdated',
          type: 'success',
          params: { name: item.name, version: item.version },
        })
      }
      onApproved()
    } catch (e) {
      setError(e instanceof PluginError ? e.message : t('pluginStore'))
      setBusy(false)
    }
  }
  return (
    <Modal
      className={styles.review}
      mainClassName={styles.reviewBody}
      title={t(previous ? 'pluginUpdateTitle' : 'pluginReview')}
      onClose={() => !busy && onClose()}
      footer={
        <>
          <Button size="m" variant="outlined" autoFocus disabled={busy} onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            size="m"
            disabled={
              busy || (risks.downgrade && !downgrade) || (risks.sourceChange && !sourceChange)
            }
            onClick={() => void confirm()}
          >
            {t(!previous ? 'pluginApprove' : pending ? 'pluginReplace' : 'pluginConfirmUpdate')}
          </Button>
        </>
      }
    >
      {previous && (
        <>
          <strong>
            {previous.name} · {previous.version}
            {previous.version !== item.version && ' → ' + item.version}
          </strong>
          {previous.update?.required && <UpdateNotice item={previous} />}
          {previous.version === item.version && previous.sha256 !== item.sha256 && (
            <p>{t('pluginSameVersion')}</p>
          )}
          <details>
            <summary>{t('pluginOld')}</summary>
            <Details item={previous} />
          </details>
        </>
      )}
      <div className={styles.notice}>{t('pluginWarning')}</div>
      <Details item={item} />
      {risks.downgrade && (
        <label>
          <input
            type="checkbox"
            checked={downgrade}
            onChange={(e) => setDowngrade(e.target.checked)}
          />
          {t('enhanceDowngrade')}
        </label>
      )}
      {risks.sourceChange && (
        <label>
          <input
            type="checkbox"
            checked={sourceChange}
            onChange={(e) => setSourceChange(e.target.checked)}
          />
          {t('enhanceSwitch')}
        </label>
      )}
      <p>{t(item.enabled ? 'pluginAfterEnabled' : 'pluginAfterDisabled')}</p>
      {error && <p role="alert">{error}</p>}
    </Modal>
  )
}
