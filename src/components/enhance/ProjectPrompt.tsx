import { useState } from 'react'
import { can, useEnhance, saveBrowser, state } from '../../services/enhance/state.js'
import { enhanceId } from '../../services/enhance/release.js'
import { useWorkspace } from '../../services/workspace/store.js'
import { useSettings } from '../../services/settings.js'
function useText() {
  const en = useSettings((s) => s.locale === 'en-US')
  return (zh: string, english: string) => (en ? english : zh)
}
import s from './Browser.module.css'
export { ScriptSource } from './SaveCode.js'
import { createSaveCode } from './SaveCode.js'
export const SaveCode = createSaveCode(useText, () => {
  const access = useEnhance((x) => x.access)
  if (!access || !can('integration', access)) {
    return
  }
  return async (code, session, label) => {
    const { newScript } = await import('../../services/enhance/scripts/library.js')
    if (!can('integration', access)) {
      return false
    }
    const { scripts, manager } = state().browser
    return saveBrowser({ scripts: [newScript(code, manager, label, 'chat', session), ...scripts] })
  }
})
export function ProjectPrompt() {
  const l = useText(),
    id = useWorkspace((x) => x.activeId),
    binding = useEnhance((x) => (id ? x.browser.projects[id] : undefined)),
    [hidden, hide] = useState('')
  if (!binding || !id || hidden === id || !can('integration')) {
    return null
  }
  return (
    <div className={s.box}>
      <button
        className={s.chip}
        onClick={async (e) => {
          const button = e.currentTarget
          const { openPlugin } = await import('../plugins/PluginView.js')
          if (can('integration')) {
            openPlugin(enhanceId, button, binding.scene ? 'extensions' : 'scripts')
          }
        }}
      >
        {l('项目浏览器配置', 'Project browser setup')} · {binding.scene} · {binding.scripts.length}{' '}
        {l('个脚本', 'scripts')}
      </button>
      <button onClick={() => hide(id)}>{l('稍后', 'Later')}</button>
    </div>
  )
}
