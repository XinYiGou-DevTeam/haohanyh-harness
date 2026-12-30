import { createContext, useContext, useState } from 'react'
import { can, useEnhance, saveBrowser, state } from '../../services/enhance/state.js'
import { enhanceId } from '../../services/enhance/release.js'
import { useWorkspace } from '../../services/workspace/store.js'
import { useText } from './common.js'
import s from './Browser.module.css'
export const ScriptSource = createContext<string | undefined>(undefined)
export function SaveCode({ code, className }: { code: string; className: string }) {
  const l = useText(),
    session = useContext(ScriptSource),
    access = useEnhance((x) => x.access),
    [saved, set] = useState('')
  if (!session || !access || !can('integration', access) || !code || code.length > 262144) {
    return null
  }
  return (
    <button
      type="button"
      className={className}
      disabled={saved === code}
      onClick={async () => {
        const { newScript } = await import('../../services/enhance/scripts/library.js')
        if (!can('integration', access)) {
          return
        }
        const { scripts, manager } = state().browser
        const item = newScript(code, manager, l('会话代码', 'Chat snippet'), 'chat', session)
        if (await saveBrowser({ scripts: [item, ...scripts] })) {
          set(code)
        }
      }}
    >
      {saved === code
        ? l('已保存到脚本库', 'Saved in library')
        : l('保存为脚本草稿', 'Save script draft')}
    </button>
  )
}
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
