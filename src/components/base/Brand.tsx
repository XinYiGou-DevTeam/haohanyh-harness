import logo from '../../assets/haohanyh.png'
import { useTranslate } from '../../i18n/index.js'
import styles from './Brand.module.css'

export const BrandMark = ({ size = 32, alt = '' }: { size?: number; alt?: string }) => (
  <img className={styles.mark} src={logo} width={size} height={size} alt={alt} draggable={false} />
)

export const Brand = () => {
  const t = useTranslate()
  return (
    <span className={styles.brand} role="img" aria-label={t('appName')}>
      <BrandMark />
      <span>Haohanyh</span> <span className={styles.badge}>Harness</span>
    </span>
  )
}
