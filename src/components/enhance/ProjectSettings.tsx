import { useState } from 'react'
import { useEnhance, saveBrowser } from '../../services/enhance/state.js'
import { useWorkspace } from '../../services/workspace/store.js'
import { scriptName } from '../../services/enhance/scripts/library.js'
import { useText } from './common.js'
import s from './Browser.module.css'
export function ProjectSettings() {
  const l = useText(),
    { workspaces, activeId } = useWorkspace(),
    [chosen, pick] = useState(''),
    { projects, scenes, scripts } = useEnhance((x) => x.browser)
  const id = chosen || activeId || workspaces[0]?.id,
    value = projects[id] ?? { scene: '', scripts: [] }
  function change(patch: Partial<typeof value>) {
    const next = { ...projects },
      b = { ...value, ...patch }
    if (!b.scene && !b.scripts.length) {
      Reflect.deleteProperty(next, id)
    } else {
      next[id] = b
    }
    void saveBrowser({ projects: next })
  }
  return (
    <section className={s.box}>
      <h2>{l('项目浏览器配置', 'Project browser setup')}</h2>
      <p>
        {l(
          '打开项目后提示，场景需预览并确认，脚本仅标记为常用。',
          'Opening a project shows a prompt. Review the scene before applying. Scripts are shortcuts only.'
        )}
      </p>
      {!workspaces.length ? (
        <p>{l('先在聊天工作区打开一个文件夹。', 'Open a folder in the chat workspace first.')}</p>
      ) : (
        <>
          <div className={s.row}>
            <select
              aria-label={l('绑定项目', 'Project')}
              value={id}
              onChange={(e) => pick(e.target.value)}
            >
              {workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
            <select
              aria-label={l('项目场景', 'Project scene')}
              value={value.scene}
              onChange={(e) => change({ scene: e.target.value })}
            >
              <option value="">{l('不绑定场景', 'No scene')}</option>
              {scenes.map((x) => (
                <option key={x.name}>{x.name}</option>
              ))}
            </select>
            <button disabled={!projects[id]} onClick={() => change({ scene: '', scripts: [] })}>
              {l('解除绑定', 'Unlink')}
            </button>
          </div>
          {scripts.map((x) => (
            <div key={x.id}>
              <label>
                <input
                  type="checkbox"
                  checked={value.scripts.includes(x.id)}
                  onChange={(e) =>
                    change({
                      scripts: e.target.checked
                        ? [...value.scripts, x.id]
                        : value.scripts.filter((k) => k !== x.id),
                    })
                  }
                />
                {scriptName(x)}
              </label>
            </div>
          ))}
        </>
      )}
    </section>
  )
}
