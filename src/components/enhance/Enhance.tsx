import clsx from 'clsx'
import { useState } from 'react'
import { VersionInfo } from './VersionInfo.js'
import { Connection } from './Connection.js'
import { can, canOpen, useEnhance } from '../../services/enhance/state.js'
import type { EnhanceTab } from '../../services/enhance/slash.js'
import { useTranslate } from '../../i18n/index.js'
import { useText } from './common.js'
import { Servers } from './Servers.js'
import { Extensions } from './extensions/Extensions.js'
import { ProjectSettings } from './ProjectSettings.js'
import { BrowserSettings } from './automation/Records.js'
import { Scripts } from './scripts/Scripts.js'
import { Skills } from './Skills.js'
import { Sessions } from './Sessions.js'
import { Usage } from './Usage.js'
import { SlashSettings } from './SlashSettings.js'
import css from './Enhance.module.css'
import manager from '../plugins/PluginManager.module.css'

export function Enhance({ close, initialTab }: { close: () => void; initialTab?: EnhanceTab }) {
  const t = useTranslate()
  const l = useText()
  const [requested, set] = useState<EnhanceTab>(initialTab ?? 'mcp')
  const access = useEnhance((s) => s.access),
    error = useEnhance((s) => s.error)
  const reason = useEnhance((s) => s.reason)
  const tab = canOpen(requested, access) ? requested : 'mcp'
  const tabs: [EnhanceTab, string][] = [
    ['mcp', 'MCP'],
    ['skills', 'Skills'],
    ['extensions', l('扩展接入', 'Extensions')],
    ['scripts', l('脚本接入', 'Userscripts')],
    ['sessions', t('slashSessions')],
    ['usage', t('slashUsage')],
    ['settings', t('settings')],
  ]
  return (
    <div className={clsx(css.content, tab === 'sessions' && css.sessions)}>
      <nav className={manager.tabs + ' ' + css.tabs} aria-label={t('enhanceTitle')}>
        {tabs
          .filter(([id]) => canOpen(id, access))
          .map(([id, label]) => (
            <button key={id} aria-pressed={tab === id} onClick={() => set(id)}>
              {label}
            </button>
          ))}
      </nav>
      {error && <p role="alert">{reason ?? t('pluginStore')}</p>}
      {!access ? (
        !error && <p role="status">{l('正在验证插件…', 'Verifying plugin…')}</p>
      ) : tab === 'mcp' ? (
        <Servers />
      ) : tab === 'skills' ? (
        <Skills openSettings={() => set('settings')} />
      ) : tab === 'extensions' ? (
        <Extensions />
      ) : tab === 'scripts' ? (
        <Scripts />
      ) : tab === 'sessions' ? (
        <Sessions close={close} />
      ) : tab === 'usage' ? (
        <Usage />
      ) : (
        <>
          <VersionInfo item={access.item} settings />
          <SlashSettings />
          {can('automation') ? <BrowserSettings /> : can('extensions') && <Connection />}
          {can('integration') && <ProjectSettings />}
        </>
      )}
    </div>
  )
}
