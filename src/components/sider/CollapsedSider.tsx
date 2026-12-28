import { NewChatIcon } from '../base/icons.js'
import { useTranslate } from '../../i18n/index.js'
import { newChat } from '../../services/chat/store.js'
import { closePlugin } from '../plugins/PluginView.js'
import { IconButton } from '../base/IconButton.js'
import { OpenSiderButton } from './OpenSiderButton.js'
import styles from './Sider.module.css'

/** 收起后左上角的按钮组 */
export const CollapsedSider = ({ visible }: { visible: boolean }) => {
  const t = useTranslate()
  return (
    <div className={styles.collapsed} aria-hidden={!visible} {...(!visible && { inert: '' })}>
      <div className={styles.collapsedGroup}>
        <OpenSiderButton />
        <IconButton
          size="m"
          tone="primary"
          icon={<NewChatIcon />}
          tooltip={t('newChat')}
          onClick={() => {
            closePlugin()
            newChat()
          }}
        />
      </div>
    </div>
  )
}
