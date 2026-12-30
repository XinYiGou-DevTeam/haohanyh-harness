import clsx from 'clsx'
import { useState } from 'react'
import { useEnhance } from '../../services/enhance/state.js'
import { useTranslate } from '../../i18n/index.js'
import { useText } from './common.js'
import { Servers } from './Servers.js'
import { Skills } from './Skills.js'
import { Sessions } from './Sessions.js'
import { Usage } from './Usage.js'
import css from './Enhance.module.css'
import manager from '../plugins/PluginManager.module.css'

export function Enhance({ close, initialTab }: { close: () => void; initialTab?: 'skills' }) {
  const t = useTranslate(),
    l = useText()
  const [tab, set] = useState(initialTab === 'skills' ? 1 : 0)
  const access = useEnhance((s) => s.access),
    error = useEnhance((s) => s.error)
  const labels = ['MCP', 'Skills', l('会话管理', 'Sessions'), l('用量统计', 'Usage')]
  return (
    <div className={clsx(css.content, tab === 2 && css.sessions)}>
      <nav className={manager.tabs + ' ' + css.tabs} aria-label={t('enhanceTitle')}>
        {labels.map((label, i) => (
          <button key={i} aria-pressed={tab === i} onClick={() => set(i)}>
            {label}
          </button>
        ))}
      </nav>
      {error && <p role="alert">{t('pluginStore')}</p>}
      {!access ? (
        !error && <p role="status">{l('正在验证插件…', 'Verifying plugin…')}</p>
      ) : tab === 0 ? (
        <Servers />
      ) : tab === 1 ? (
        <Skills />
      ) : tab === 2 ? (
        <Sessions close={close} />
      ) : (
        <Usage />
      )}
    </div>
  )
}
