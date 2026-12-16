import { BrandMark } from '../base/Brand.js'
import { useIsMobile } from '../../app/viewport.js'
import { ChatInput } from '../chatInput/ChatInput.js'
import { MobileHeader } from './MobileHeader.js'
import styles from './Welcome.module.css'
import { useSettings } from '../../services/settings.js'

/** 新对话：问候语 + 输入框。桌面端居中；移动端输入框吸底 */
export const Welcome = () => {
  const isMobile = useIsMobile()
  const mode = useSettings((state) => state.mode)
  const title = {
    chat: '今天想聊些什么？',
    image: '想画一幅什么样的图？',
    advanced: '让对话有画面',
  }[mode]
  return (
    <div className={styles.container}>
      {isMobile ? <MobileHeader /> : null}
      <div className={styles.welcome}>
        <div key={mode} className={styles.intro}>
          <div className={styles.logo}>
            <BrandMark size={50} />
          </div>
          <h1 className={styles.greeting}>{title}</h1>
        </div>
        <div className={styles.inputContainer}>
          <ChatInput sessionId={null} />
        </div>
      </div>
    </div>
  )
}
