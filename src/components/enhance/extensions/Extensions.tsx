import { useWorkspace } from '../../../services/workspace/store.js'
import { useState } from 'react'
import { saveBrowser, useEnhance } from '../../../services/enhance/state.js'
import { scene, visible, type Mark, type Scene } from '../../../services/enhance/browser/library.js'
import { apply, command, useBrowser } from '../../../services/enhance/browser/client.js'
import { Modal } from '../../base/Modal.js'
import { Select, useText } from '../common.js'
import { Assistant } from '../Assistant.js'
import { Connection } from '../Connection.js'
import { Scenes } from './Scenes.js'
import { useQuestion } from '../Question.js'
import s from '../Browser.module.css'
export function Extensions() {
  const { ask: questionBox, dialog } = useQuestion()
  const l = useText(),
    lib = useEnhance((x) => x.browser),
    { marks, view, sort } = lib,
    { items, status, busy } = useBrowser()
  const project = useWorkspace((x) => x.activeId),
    bound = project && lib.scenes.find((x) => x.name === lib.projects[project]?.scene)
  const [query, search] = useState(''),
    [group, choose] = useState(''),
    [detail, open] = useState(''),
    [batch, multi] = useState(false),
    [ids, select] = useState<string[]>([]),
    [scenes, show] = useState(false)
  const [draft, set] = useState<Scene>({ name: '', icon: '◇', states: {} }),
    [question, ask] = useState(''),
    [mode, action] = useState('analysis'),
    [groupsText, propose] = useState(''),
    [feedback, note] = useState('')
  const modes: Record<string, string> = {
    analysis: l('分析扩展', 'Analyze'),
    overlap: l('检查功能重叠', 'Find overlap'),
    permission: l('解释权限', 'Explain permissions'),
    conflict: l('排查冲突', 'Troubleshoot conflicts'),
    grouping: l('智能分组', 'Group'),
    scene: l('创建使用场景', 'Create scene'),
  }
  const groups =
    lib.customGroups || lib.groups.length
      ? lib.groups
      : l('开发|办公|阅读|AI 工具', 'Development|Office|Reading|AI tools').split('|')
  const list = visible(items, lib, group, query),
    item = items.find((e) => e.id === detail),
    m = marks[detail] ?? {},
    chosen = items.filter((e) => ids.includes(e.id))
  const mark = (id: string, patch: Mark) =>
    void saveBrowser({
      ...(patch.group ? { groups } : {}),
      marks: { ...marks, [id]: { ...marks[id], ...patch } },
    })
  async function editGroup(before = '', remove = false) {
    const value = remove
      ? ''
      : (await questionBox(l('分组名称', 'Group name'), before))?.trim().slice(0, 50)
    if (
      (remove && !(await questionBox(l('删除此分组？', 'Remove group?')))) ||
      value === undefined ||
      value === '*' ||
      (!remove && !value) ||
      groups.includes(value)
    ) {
      return
    }
    const next = { ...marks }
    if (before) {
      for (const [id, a] of Object.entries(next)) {
        if (a.group === before) {
          next[id] = { ...a, group: value }
        }
      }
    }
    void saveBrowser({
      groups: [...groups.filter((g) => g !== before), ...(value ? [value] : [])],
      marks: next,
    })
    choose(value)
  }
  const toggle = (id: string) =>
    select(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id])
  const can = (id: string) =>
    !!status?.manage && !busy && !marks[id]?.locked && !items.find((e) => e.id === id)?.reason
  const flip = (id: string, enabled: boolean) => {
    if (can(id)) {
      void apply({ [id]: enabled }, 'toggle')
    } else {
      open(id)
    }
  }
  function groupResult(text: string) {
    const data = JSON.parse(text),
      next = { ...marks },
      names = new Set(groups)
    if (!data || Array.isArray(data) || !Object.keys(data).length) {
      throw Error()
    }
    for (const [id, value] of Object.entries(data)) {
      if (
        !chosen.some((e) => e.id === id) ||
        typeof value !== 'string' ||
        !value.trim() ||
        value.length > 50 ||
        value === '*'
      ) {
        throw Error()
      }
      names.add(value)
      next[id] = { ...next[id], group: value }
    }
    return { groups: [...names], marks: next }
  }
  const reason = (code: string) =>
    ({
      self: l('助手自身', 'Assistant itself'),
      policy: l('企业策略', 'Enterprise policy'),
      protected: l('浏览器限制', 'Browser restriction'),
      theme: l('主题', 'Theme'),
    })[code] ?? code
  return (
    <section className={s.box}>
      <div className={s.row}>
        <h2>{l('扩展管理', 'Manage extensions')}</h2>
        <button className={s.chip} aria-pressed={scenes} onClick={() => show(!scenes)}>
          {l('场景', 'Scenes')} · {lib.scenes.length}
        </button>
      </div>
      <Connection />
      {bound && (
        <button
          className={s.chip}
          onClick={() => {
            set(bound)
            show(true)
          }}
        >
          {l('预览项目场景', 'Preview project scene')} · {bound.name}
        </button>
      )}
      {scenes && <Scenes draft={draft} set={set} />}
      {status?.read && (
        <>
          <div className={s.row}>
            <input
              className={s.grow}
              type="search"
              placeholder={l('搜索扩展、别名或 ID', 'Search extensions, aliases or IDs')}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <Select
              label={l('视图', 'View')}
              values={[
                ['grid', l('网格', 'Grid')],
                ['list', l('列表', 'List')],
                ['compact', l('紧凑', 'Compact')],
              ]}
              value={view}
              set={(view) => void saveBrowser({ view })}
              all={false}
            />
            <Select
              label={l('排序', 'Sort')}
              values={[
                ['manual', l('自定义', 'Custom')],
                ['name', l('名称', 'Name')],
                ['frequency', l('操作频率', 'Actions here')],
                ['recent', l('最近操作', 'Recent here')],
              ]}
              value={sort}
              set={(sort) => void saveBrowser({ sort })}
              all={false}
            />
            <button aria-pressed={batch} className={s.chip} onClick={() => multi(!batch)}>
              {l('批量管理', 'Select')} · {ids.length}
            </button>
          </div>
          <div className={s.row}>
            {['', '*', ...groups].map((g) => (
              <button
                key={g}
                aria-pressed={group === g}
                onClick={() => choose(g)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  const id = e.dataTransfer.getData('harness/extension')
                  if (items.some((x) => x.id === id)) {
                    mark(id, g === '*' ? { favorite: true } : { group: g })
                  }
                }}
              >
                {g === '*' ? l('常用', 'Favorites') : g || l('全部', 'All')}
              </button>
            ))}
            <button onClick={() => editGroup()}>+ {l('新建分组', 'New group')}</button>
            {group && group !== '*' && (
              <>
                <button onClick={() => editGroup(group)}>{l('重命名', 'Rename')}</button>
                <button onClick={() => editGroup(group, true)}>
                  {l('删除分组', 'Delete group')}
                </button>
              </>
            )}
          </div>
          {batch && (
            <div className={s.row}>
              <button onClick={() => select(list.map((e) => e.id))}>
                {l('全选当前', 'Select visible')}
              </button>
              <button onClick={() => select([])}>{l('清空选择', 'Clear selection')}</button>
              {[true, false].map((on) => (
                <button
                  key={String(on)}
                  disabled={!chosen.some((e) => can(e.id) && e.enabled !== on)}
                  onClick={() =>
                    void apply(Object.fromEntries(ids.map((id) => [id, on])), 'toggle')
                  }
                >
                  {on ? l('批量启用', 'Enable selected') : l('批量停用', 'Disable selected')}
                </button>
              ))}
              <small>{l('排除锁定项和受限项', 'Skips locked and protected items')}</small>
            </div>
          )}
          {[true, false].map((on) => {
            const rows = list.filter((e) => e.enabled === on)
            return (
              <div key={String(on)} className={s.line}>
                <div className={s.row}>
                  <h3>
                    {on ? l('已启用', 'Enabled') : l('已停用', 'Disabled')} · {rows.length}
                  </h3>
                </div>
                <div className={s.grid + ' ' + s[view]}>
                  {rows.map((e) => {
                    const id = e.id,
                      a = marks[id],
                      name = a?.alias || e.name
                    return (
                      <div
                        className={s.tile + ' ' + (on ? '' : s.off)}
                        key={id}
                        draggable
                        onDragStart={(ev) => ev.dataTransfer.setData('harness/extension', id)}
                        onDragOver={(ev) => ev.preventDefault()}
                        onDrop={(ev) => {
                          const src = ev.dataTransfer.getData('harness/extension'),
                            order = visible(items, lib, '', '')
                              .map((x) => x.id)
                              .filter((x) => x !== src)
                          if (src !== id && items.some((x) => x.id === src)) {
                            order.splice(order.indexOf(id), 0, src)
                            void saveBrowser({ order, sort: 'manual' })
                          }
                        }}
                        onContextMenu={(ev) => {
                          ev.preventDefault()
                          open(id)
                        }}
                      >
                        <button
                          className={s.main}
                          aria-label={name}
                          aria-pressed={batch ? ids.includes(id) : undefined}
                          title={[e.name, e.version, e.description, reason(e.reason)].join('\n')}
                          onClick={() => (batch ? toggle(id) : flip(id, !on))}
                        >
                          {e.icon ? <img alt="" src={e.icon} /> : <i>{name.slice(0, 1)}</i>}
                          <span>{name}</span>
                          {view === 'list' && (
                            <small>
                              {e.version} {reason(e.reason)}
                            </small>
                          )}
                        </button>
                        <b>
                          {a?.favorite ? '★' : ''}
                          {a?.locked ? '▣' : ''}
                        </b>
                        <button
                          className={s.more}
                          aria-label={l('详情 ', 'Details ') + name}
                          onClick={() => open(id)}
                        >
                          •••
                        </button>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
          <p>
            {l(
              '单击切换，右键查看详情。频率与时间只统计此处成功的操作。',
              'Click to toggle, right-click for details. Sorting counts successful actions here only.'
            )}
          </p>
          <div className={s.line}>
            <h3>{l('AI 扩展助手', 'AI extension assistant')}</h3>
            <p>
              {chosen.map((e) => e.name).join(' · ') ||
                l('请通过批量管理选中要分析的扩展。', 'Select extensions first.')}
            </p>
            <div className={s.row}>
              {Object.entries(modes).map(([id, label]) => (
                <button key={id} aria-pressed={mode === id} onClick={() => action(id)}>
                  {label}
                </button>
              ))}
            </div>
            <textarea
              rows={2}
              value={question}
              placeholder={l(
                '描述需求，例如为 React 开发创建场景',
                'Describe your needs, such as a React development scene'
              )}
              onChange={(e) => ask(e.target.value)}
            />
            <Assistant
              key={mode + ids.join()}
              disabled={!chosen.length}
              kind={mode === 'scene' || mode === 'grouping' ? mode : 'extensions'}
              instruction={
                modes[mode] +
                '. Do not infer safety from permissions. ' +
                (mode === 'grouping'
                  ? 'Return only JSON object mapping selected extension IDs to group names.'
                  : mode === 'scene'
                    ? 'Only JSON {"name":"...","icon":"◇","states":{"extensionID":true}}. Use only selected IDs. Omit unchanged. Avoid disabling security tools.'
                    : mode === 'conflict'
                      ? 'Suggest a reversible isolation sequence. Preserve the original state, test one change at a time and restore it. Never advise disabling security or privacy protections.'
                      : 'Provide recommendations and reversible steps only.')
              }
              content={{
                question,
                selected: chosen.map(
                  ({ id, name, description, permissions, hostPermissions, enabled }) => ({
                    id,
                    name,
                    description,
                    permissions,
                    hostPermissions,
                    enabled,
                  })
                ),
              }}
              accept={(text) => {
                if (mode === 'scene') {
                  const a = scene(JSON.parse(text))
                  if (Object.keys(a.states).some((id) => !ids.includes(id))) {
                    throw Error()
                  }
                  set(a)
                  show(true)
                  note(l('请在上方预览场景', 'Review the scene above'))
                }
                if (mode === 'grouping') {
                  groupResult(text)
                  propose(text)
                }
              }}
            />
            {groupsText && (
              <>
                <textarea value={groupsText} rows={5} onChange={(e) => propose(e.target.value)} />
                <button
                  onClick={async () => {
                    try {
                      void saveBrowser(groupResult(groupsText))
                      propose('')
                      note('✓')
                    } catch {
                      note(l('请核对分组和所选 ID', 'Check group names and selected IDs'))
                    }
                  }}
                >
                  {l('确认应用分组', 'Apply groups')}
                </button>
              </>
            )}
            <p>{feedback}</p>
          </div>
        </>
      )}
      {item && (
        <Modal className={s.dialog} title={item.name} closable onClose={() => open('')}>
          <p>
            {item.id} · {item.version} · {item.installType} {reason(item.reason)}
          </p>
          <p>{item.description}</p>
          <p>
            {l('申请权限', 'Permissions')} ·{' '}
            {[...(item.permissions ?? []), ...(item.hostPermissions ?? [])].join(', ') || '—'}
          </p>
          <div className={s.row}>
            <button
              disabled={!can(detail)}
              onClick={async () => {
                flip(detail, !item.enabled)
                open('')
              }}
            >
              {item.enabled ? l('停用', 'Disable') : l('启用', 'Enable')}
            </button>
            <button
              aria-pressed={!!m.favorite}
              onClick={() => mark(detail, { favorite: !m.favorite })}
            >
              {l('常用', 'Favorite')}
            </button>
            <button aria-pressed={!!m.locked} onClick={() => mark(detail, { locked: !m.locked })}>
              {m.locked ? l('解除锁定', 'Unlock') : l('锁定', 'Lock')}
            </button>
            <button
              onClick={async () => {
                const alias = await questionBox(l('别名', 'Alias'), m.alias ?? '')
                if (alias !== null) {
                  mark(detail, { alias: alias.trim() })
                }
              }}
            >
              {m.alias || l('修改别名', 'Alias')}
            </button>
            <Select
              label={l('无分组', 'Ungrouped')}
              values={groups}
              value={m.group ?? ''}
              set={(group) => mark(detail, { group })}
            />
          </div>
          <div className={s.row}>
            {item.options && item.enabled && (
              <button onClick={() => void command('options', detail)}>
                {l('扩展选项', 'Options')}
              </button>
            )}
            {item.homepageUrl && /^https?:\/\//.test(item.homepageUrl) && (
              <a href={item.homepageUrl} target="_blank" rel="noreferrer">
                {l('主页', 'Home')}
              </a>
            )}
            {item.installType !== 'development' && (
              <a
                href={'https://chromewebstore.google.com/detail/' + detail}
                target="_blank"
                rel="noreferrer"
              >
                Chrome Web Store
              </a>
            )}
            {item.installType !== 'development' && (
              <a
                href={'https://microsoftedge.microsoft.com/addons/detail/' + detail}
                target="_blank"
                rel="noreferrer"
              >
                Edge Add-ons
              </a>
            )}
            <button
              onClick={async () => {
                select([detail])
                action('permission')
                open('')
              }}
            >
              {l('AI 分析权限', 'Ask AI about permissions')}
            </button>
            <button
              className={s.risk}
              disabled={!can(detail)}
              onClick={async () => {
                void apply({ [detail]: !item.enabled }, 'uninstall')
                open('')
              }}
            >
              {l('卸载', 'Uninstall')}
            </button>
          </div>
        </Modal>
      )}
      {dialog}
    </section>
  )
}
