import type { CSSProperties } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { setSiderCollapsed } from '../../services/settings.js'
import { IconButton } from '../base/IconButton.js'
import { IconMenuOutline20, IconPanelLeftOutline16 } from '../base/icons.js'
import { openMobileSider, useMobileSider } from './mobileSiderState.js'
import { useBackgroundActivity } from './SessionActivity.js'
import styles from './Sider.module.css'

export const OpenSiderButton = ({ mobile = false }: { mobile?: boolean }) => {
  const t = useTranslate()
  const open = useMobileSider((state) => state.open)
  const background = useBackgroundActivity()
  const activity = mobile && open ? undefined : background
  const description =
    activity && t(activity.status === 'unread' ? 'sessionUnread' : 'sessionGenerating')

  return (
    <IconButton
      size={mobile ? 'xl' : 'm'}
      tone="primary"
      icon={
        <span
          className={styles.menuIcon}
          data-activity={activity?.status}
          style={{ '--activity-color': activity?.color } as CSSProperties}
          aria-hidden
        >
          {mobile ? <IconMenuOutline20 /> : <IconPanelLeftOutline16 />}
        </span>
      }
      aria-label={t('expandSiderbarButton')}
      aria-description={description}
      aria-controls="chat-sider"
      aria-expanded={mobile && open}
      tooltip={mobile ? undefined : t('expandSiderbarButton')}
      onClick={mobile ? openMobileSider : () => setSiderCollapsed(false)}
    />
  )
}
