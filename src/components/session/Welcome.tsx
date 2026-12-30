import { ProjectPrompt } from '../enhance/ProjectPrompt.js'
import { BrandMark } from '../base/Brand.js'
import { useIsMobile } from '../../app/viewport.js'
import { ChatInput } from '../chatInput/ChatInput.js'
import { MobileHeader } from './MobileHeader.js'
import styles from './Welcome.module.css'
import { useSettings } from '../../services/settings.js'
import { useTranslate } from '../../i18n/index.js'

/** 新对话：问候语 + 输入框。桌面端居中；移动端输入框吸底 */
export const Welcome = () => {
  const isMobile = useIsMobile()
  const mode = useSettings((state) => state.mode)
  const t = useTranslate()
  const title = t(
    mode === 'chat'
      ? 'welcomeTitleChat'
      : mode === 'image'
        ? 'welcomeTitleImage'
        : 'welcomeTitleAdvanced'
  )
  return (
    <div className={styles.container}>
      {isMobile ? <MobileHeader /> : null}
      <div className={styles.welcome}>
        <div key={mode} className={styles.intro}>
          <div className={styles.logo}>
            <BrandMark size={50} alt={t('appName')} />
          </div>
          <h1 className={styles.greeting}>{title}</h1>
        </div>
        <div className={styles.inputContainer}>
          <ProjectPrompt />
          <ChatInput sessionId={null} />
        </div>
      </div>
    </div>
  )
}
