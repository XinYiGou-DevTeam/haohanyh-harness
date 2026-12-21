import { useId, useState, type ReactNode } from 'react'
import { useTranslate } from '../../i18n/index.js'
import type { PermissionMode } from '../../services/tools/registry.js'
import { Button } from '../base/Button.js'
import { IconWarningOutline16 } from '../base/icons.js'
import { Modal } from '../base/Modal.js'
import { Select } from '../base/Select.js'
import styles from './PermissionSelect.module.css'

type PermissionSelectProps = {
  value: PermissionMode
  onChange: (value: PermissionMode) => void
  className?: string
  icon?: ReactNode
}

export function PermissionSelect({ value, onChange, className, icon }: PermissionSelectProps) {
  const t = useTranslate()
  const [confirming, setConfirming] = useState(false)
  return (
    <>
      <Select<PermissionMode>
        className={className}
        icon={icon}
        ariaLabel={t('settingsPermission')}
        value={value}
        options={[
          { value: 'ask', label: t('workspacePermissionAsk') },
          { value: 'full', label: t('workspacePermissionFull') },
        ]}
        onChange={(next) => {
          if (next === value) {
            return
          }
          if (next === 'full') {
            setConfirming(true)
          } else {
            onChange(next)
          }
        }}
      />
      {confirming && (
        <FullAccessConfirm
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false)
            onChange('full')
          }}
        />
      )}
    </>
  )
}

function FullAccessConfirm({
  onCancel,
  onConfirm,
}: {
  onCancel: () => void
  onConfirm: () => void
}) {
  const t = useTranslate()
  const warningId = useId()
  const [acknowledged, setAcknowledged] = useState(false)
  return (
    <Modal
      className={styles.dialog}
      title={
        <span className={styles.title}>
          <IconWarningOutline16 />
          {t('fullAccessConfirmTitle')}
        </span>
      }
      closable
      onClose={onCancel}
      footer={
        <div className={styles.actions}>
          <Button variant="outlined" size="m" onClick={onCancel}>
            {t('cancel')}
          </Button>
          <Button size="m" className={styles.enable} disabled={!acknowledged} onClick={onConfirm}>
            {t('fullAccessEnable')}
          </Button>
        </div>
      }
    >
      <div id={warningId}>{t('fullAccessWarning')}</div>
      <label className={styles.acknowledge}>
        <input
          type="checkbox"
          autoFocus
          aria-describedby={warningId}
          checked={acknowledged}
          onChange={(event) => setAcknowledged(event.currentTarget.checked)}
        />
        {t('fullAccessAcknowledge')}
      </label>
    </Modal>
  )
}
