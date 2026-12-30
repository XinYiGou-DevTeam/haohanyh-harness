import { useState } from 'react'
import { saveBrowser, useEnhance } from '../../../services/enhance/state.js'
import { changes, scene, type Scene } from '../../../services/enhance/browser/library.js'
import { apply, useBrowser } from '../../../services/enhance/browser/client.js'
import { download, ImportFile, useImportFile, useText } from '../common.js'
import { useQuestion } from '../Question.js'
import s from '../Browser.module.css'
export function Scenes({ draft, set }: { draft: Scene; set: (value: Scene) => void }) {
  const { ask: questionBox, dialog } = useQuestion()
  const l = useText(),
    { scenes, marks, previous } = useEnhance((x) => x.browser),
    { items, status, busy } = useBrowser(),
    [error, warn] = useState('')
  const plan = changes(items, marks, draft.states),
    restore = changes(items, marks, previous)
  const templates = l(
    '编程开发|学术研究|内容创作|AI 工作|办公效率|视频娱乐|轻量浏览',
    'Development|Research|Writing|AI work|Office|Video|Light browsing'
  ).split('|')
  const read = useImportFile((text) => set(scene(JSON.parse(text))), warn)
  const name = draft.name.trim(),
    saved = scenes.some((a) => a.name === name)
  return (
    <div className={s.panel}>
      {dialog}
      <div className={s.row}>
        <h3>{l('扩展场景', 'Scenes')}</h3>
        <ImportFile accept=".json" onFile={read}>
          {l('导入场景', 'Import scene')}
        </ImportFile>
        <button
          disabled={!name}
          onClick={() => download('scene.json', new Blob([JSON.stringify(draft, null, 2)]))}
        >
          {l('导出场景', 'Export scene')}
        </button>
      </div>
      <div className={s.row}>
        {scenes.map((a) => (
          <button key={a.name} aria-pressed={name === a.name} onClick={() => set(a)}>
            {a.icon} {a.name}
          </button>
        ))}
        <button onClick={() => set({ icon: '◇', name: '', states: {} })}>
          + {l('新建场景', 'New scene')}
        </button>
      </div>
      <div className={s.row}>
        <input
          aria-label={l('图标', 'Icon')}
          size={3}
          maxLength={6}
          value={draft.icon}
          onChange={(e) => set({ ...draft, icon: e.target.value })}
        />
        <input
          className={s.grow}
          maxLength={80}
          value={draft.name}
          list="scene-suggestions"
          placeholder={l('场景名称或模板', 'Name or template')}
          onChange={(e) => set({ ...draft, name: e.target.value })}
        />
        <datalist id="scene-suggestions">
          {templates.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </datalist>
        <button
          disabled={!name}
          onClick={async () => {
            if (!saved || (await questionBox(l('覆盖同名场景？', 'Overwrite existing scene?')))) {
              void saveBrowser({ scenes: [...scenes.filter((a) => a.name !== name), scene(draft)] })
            }
          }}
        >
          {l('保存场景', 'Save scene')}
        </button>
        {saved && (
          <button
            onClick={async () => {
              if (await questionBox(l('删除此场景？', 'Delete scene?'))) {
                void saveBrowser({ scenes: scenes.filter((a) => a.name !== name) })
              }
            }}
          >
            {l('删除', 'Delete')}
          </button>
        )}
      </div>
      {items
        .filter((e) => !e.reason && !marks[e.id]?.locked)
        .map((e) => (
          <div className={s.row} key={e.id}>
            <span className={s.grow}>
              {e.name} · {e.enabled ? l('已启用', 'On') : l('已停用', 'Off')}
            </span>
            <select
              aria-label={e.name}
              value={String(draft.states[e.id] ?? '')}
              onChange={(event) => {
                const states = { ...draft.states },
                  v = event.target.value
                if (!v) {
                  Reflect.deleteProperty(states, e.id)
                } else {
                  states[e.id] = v === 'true'
                }
                set({ ...draft, states })
              }}
            >
              <option value="">{l('保持不变', 'Keep')}</option>
              <option value="true">{l('启用', 'Enable')}</option>
              <option value="false">{l('停用', 'Disable')}</option>
            </select>
          </div>
        ))}
      <p>
        {l('变更预览，已排除锁定项', 'Preview, excluding locked items')} · {plan.length}{' '}
        {plan
          .map((p) => (p.enabled ? '+ ' : '− ') + items.find((i) => i.id === p.id)?.name)
          .join(' / ')}
      </p>
      <div className={s.row}>
        <button
          className={s.primary}
          disabled={!status?.manage || busy || !plan.length}
          onClick={() => void apply(draft.states, 'scene')}
        >
          {l('应用场景', 'Apply scene')}
        </button>
        <button
          disabled={!status?.manage || busy || !restore.length}
          onClick={() => void apply(previous, 'restore')}
        >
          {l('恢复之前状态', 'Restore previous state')} ({restore.length})
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
