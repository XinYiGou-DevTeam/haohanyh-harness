import clsx from 'clsx'
import { useTranslate } from '../../i18n/index.js'
import { IconCheckedOutline14, IconToastError16 } from './icons.js'
import { dismissToast, useToast } from './toastState.js'
import styles from './Toast.module.css'

export const Toast = () => {
  const t = useTranslate()
  const { id, message } = useToast()
  if (!message) {
    return null
  }
  if (typeof message === 'string') {
    return (
      <div key={id} className={styles.toast} role="status">
        {message}
      </div>
    )
  }
  const success = message.type === 'success'
  return (
    <div
      key={id}
      className={clsx(
        styles.toast,
        message.type && styles.withIcon,
        success && styles.success,
        message.action && styles.actionable
      )}
      role="status"
    >
      {message.type ? (
        <span className={styles.icon} aria-hidden="true">
          {success ? <IconCheckedOutline14 /> : <IconToastError16 />}
        </span>
      ) : null}
      <span className={styles.content}>
        {t(message.key, message.params)}
        {message.link ? (
          <a className={styles.link} href={message.link.href} target="_blank" rel="noreferrer">
            {t(message.link.key)}
          </a>
        ) : null}
        {message.action ? (
          <button
            className={styles.link}
            type="button"
            onClick={() => {
              dismissToast()
              message.action?.onClick()
            }}
          >
            {t(message.action.key)}
          </button>
        ) : null}
      </span>
    </div>
  )
}
