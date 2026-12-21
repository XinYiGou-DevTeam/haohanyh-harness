import type { ReactNode } from 'react'
import { IconNewChatOutline20 } from '../base/icons.js'
import { useTranslate } from '../../i18n/index.js'
import { newChat } from '../../services/chat/store.js'
import { IconButton } from '../base/IconButton.js'
import { OpenSiderButton } from '../sider/OpenSiderButton.js'
import styles from './MobileHeader.module.css'

/** 移动端顶栏：左侧菜单打开侧边栏；会话页再显示标题与开启新对话 */
export const MobileHeader = ({ children }: { children?: ReactNode }) => {
  const t = useTranslate()
  return (
    <header className={styles.header}>
      <OpenSiderButton mobile />
      {children === undefined ? null : (
        <>
          {children}
          <IconButton
            size="xl"
            tone="primary"
            icon={<IconNewChatOutline20 />}
            aria-label={t('newChat')}
            onClick={newChat}
          />
        </>
      )}
    </header>
  )
}
