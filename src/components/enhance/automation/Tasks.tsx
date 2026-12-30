import { useState } from 'react'
import {
  actions,
  arrange,
  asScript,
  parsePlan,
  readResults,
  serialize,
  step,
  validate,
  type Task,
  type Step,
  type Plan,
} from '../../../services/enhance/automation/library.js'
import { can, saveBrowser, useEnhance } from '../../../services/enhance/state.js'
import { download, ImportFile, useText } from '../common.js'
import { Assistant } from '../Assistant.js'
import { useQuestion } from '../Question.js'
import { Handoff } from './Handoff.js'
import { SkillTemplate } from '../SkillTemplate.js'
import { Target, useTarget } from './Target.js'
import s from '../Browser.module.css'
const names = [
  '高亮',
  '滚动到元素',
  '滚动位置 px',
  '可见文本',
  '可见表格',
  '可见链接',
  '隐藏',
  '样式与布局',
  '点击',
  '填写普通文本',
  '选择选项',
  '展开或折叠',
  '查找',
  '等待元素 ms',
  '等待 ms',
  '打开同站网页',
  '刷新',
]
const actionLabels = [
  'Highlight',
  'Scroll to element',
  'Scroll to position (px)',
  'Visible text',
  'Visible table',
  'Visible links',
  'Hide',
  'Style and layout',
  'Click',
  'Fill text',
  'Choose option',
  'Expand or collapse',
  'Find',
  'Wait for element (ms)',
  'Wait (ms)',
  'Open same-origin page',
  'Reload',
]
const fresh = (): Task => ({ id: '', name: '', site: '', steps: [step()] })
export function Tasks({ add }: { add: (code: string, name: string) => void }) {
  const l = useText(),
    t = useTarget(),
    { tasks, pageAI } = useEnhance((x) => x.browser),
    { ask, dialog } = useQuestion()
  const [task, set] = useState(fresh),
    [preview, review] = useState<Plan>(),
    [ai, suggest] = useState<Plan>(),
    [request, describe] = useState(''),
    [include, share] = useState(false),
    [order, sort] = useState(''),
    [warning, warn] = useState('')
  const { name, site, id, steps } = task
  const change = (patch: Partial<Task>) => {
    set({ ...task, ...patch })
    review(undefined)
    warn('')
  }
  const update = (i: number, patch: Partial<Step>) =>
    change({ steps: steps.map((x, j) => (i === j ? { ...x, ...patch } : x)) })
  function move(from: number, to: number) {
    if (!Number.isInteger(from) || !steps[from] || !steps[to]) {
      return
    }
    const copy = steps.slice()
    copy.splice(to, 0, ...copy.splice(from, 1))
    change({ steps: copy })
  }
  function checked(fn: (plan: Plan) => void, items = steps) {
    try {
      warn('')
      fn(validate({ site, name, steps: items }))
    } catch {
      warn(
        l(
          '请核对名称、网站来源、选择器和参数。导航仅可放在末尾，等待最多 30000 ms。',
          'Check name, origin, selectors and values. Navigation must be last. Wait up to 30000 ms.'
        )
      )
    }
  }
  function load(plan: Plan, id = '') {
    t.show([])
    sort('')
    change({ ...plan, id })
    suggest(undefined)
  }
  return (
    <>
      {dialog}
      <Target
        t={t}
        choose={(x) => {
          if (!site) {
            change({ site: x.site })
          }
        }}
      />
      <fieldset disabled={t.busy} className={s.form}>
        <div className={s.row}>
          <select
            className={s.grow}
            value={id}
            aria-label={l('已保存任务', 'Saved tasks')}
            onChange={(e) => {
              const item = tasks.find((x) => x.id === e.target.value)
              load(item ?? fresh(), item?.id)
            }}
          >
            <option value="">{l('新任务', 'New task')}</option>
            {tasks.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} · {x.site}
              </option>
            ))}
          </select>
          <button onClick={() => load(fresh())}>+ {l('新建任务', 'New task')}</button>
          <ImportFile
            accept=".json"
            onFile={async (f) => {
              try {
                if (f.size > 262144) {
                  throw Error()
                }
                load(parsePlan(await f.text()))
              } catch {
                warn(l('任务格式无效', 'Invalid plan'))
              }
            }}
          >
            {l('导入任务', 'Import task')}
          </ImportFile>
          <button
            onClick={() =>
              checked((p) => download('task.json', new Blob([JSON.stringify(p, null, 2)])))
            }
          >
            {l('导出任务', 'Export task')}
          </button>
          {id && (
            <button
              className={s.risk}
              onClick={async () => {
                if (await ask(l('删除此任务？', 'Delete task?'))) {
                  void saveBrowser({ tasks: tasks.filter((x) => x.id !== id) })
                  load(fresh())
                }
              }}
            >
              {l('删除任务', 'Delete task')}
            </button>
          )}
        </div>
        <div className={s.row}>
          <input
            className={s.grow}
            maxLength={100}
            value={name}
            placeholder={l('任务名称', 'Task name')}
            onChange={(e) => change({ name: e.target.value })}
          />
          <input
            className={s.grow}
            value={site}
            placeholder="https://example.org"
            onChange={(e) => change({ site: e.target.value })}
          />
        </div>
        <p>
          {l(
            '步骤按顺序执行，出错即停止。仅保存普通文本，请勿填写私密信息。打开同站网址或刷新后需要重新授权。',
            'Steps stop on error. Use non-sensitive values only. Reauthorize after opening a same-site URL or reloading.'
          )}
        </p>
        {steps.map((x, i) => (
          <div
            key={i}
            className={s.line}
            draggable
            onDragStart={(e) => e.dataTransfer.setData('application/harness-step', String(i))}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              const from = e.dataTransfer.getData('application/harness-step')
              if (from) {
                move(Number(from), i)
              }
            }}
          >
            <div className={s.row}>
              <strong>{i + 1}</strong>
              <select
                aria-label={l('步骤', 'Step') + ' ' + (i + 1)}
                value={x.action}
                onChange={(e) => update(i, step(e.target.value, x.selector))}
              >
                {actions.map((a, j) => (
                  <option key={a} value={a}>
                    {l(names[j], actionLabels[j])}
                  </option>
                ))}
              </select>
              {!['scrollY', 'wait', 'open', 'reload'].includes(x.action) && (
                <>
                  <input
                    className={s.grow}
                    placeholder={l('元素选择器', 'Element selector')}
                    value={x.selector}
                    onChange={(e) => update(i, { selector: e.target.value })}
                  />
                  {t.css && (
                    <button onClick={() => update(i, { selector: t.css })}>
                      {l('使用选取', 'Use selection')}
                    </button>
                  )}
                </>
              )}
              {['style', 'wait', 'waitFor', 'scrollY', 'open', 'expand', 'select', 'fill'].includes(
                x.action
              ) && (
                <input
                  className={s.grow}
                  placeholder={
                    x.action === 'expand'
                      ? 'true / false'
                      : x.action === 'open'
                        ? site + '/'
                        : l('参数值', 'Value')
                  }
                  value={x.value}
                  onChange={(e) => update(i, { value: e.target.value })}
                />
              )}
            </div>
            <div className={s.row}>
              <input
                className={s.grow}
                placeholder={l('条件（可选，存在此选择器时）', 'If selector exists (optional)')}
                value={x.when}
                onChange={(e) => update(i, { when: e.target.value })}
              />
              <label>
                {l('次数', 'Repeat')}
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={x.repeat}
                  onChange={(e) => update(i, { repeat: +e.target.value })}
                />
              </label>
              <button
                aria-label={l('上移', 'Move up')}
                disabled={!i}
                onClick={() => move(i, i - 1)}
              >
                ↑
              </button>
              <button
                aria-label={l('下移', 'Move down')}
                disabled={i === steps.length - 1}
                onClick={() => move(i, i + 1)}
              >
                ↓
              </button>
              <button onClick={() => checked(review, [x])}>{l('单步试运行', 'Try step')}</button>
              <button onClick={() => change({ steps: steps.filter((_, j) => j !== i) })}>
                {l('移除', 'Remove')}
              </button>
            </div>
          </div>
        ))}
        <div className={s.row}>
          <button
            disabled={steps.length >= 40}
            onClick={() => change({ steps: [...steps, step('highlight', t.css)] })}
          >
            + {l('添加步骤', 'Add step')}
          </button>
          <button
            onClick={() =>
              checked((p) => {
                const saved = { ...p, id: id || crypto.randomUUID() }
                void saveBrowser({ tasks: [saved, ...tasks.filter((x) => x.id !== id)] })
                change(saved)
                warn(l('任务已保存', 'Task saved'))
              })
            }
          >
            {l('保存任务', 'Save task')}
          </button>
          <button onClick={() => checked((p) => add(asScript(p), p.name))}>
            {l('保存为用户脚本', 'Save as userscript')}
          </button>
          <button className={s.primary} onClick={() => checked(review)}>
            {l('预览任务', 'Preview task')}
          </button>
        </div>
        {warning && <p role="status">{warning}</p>}
        {preview && (
          <div className={s.panel}>
            <h3>
              {preview.name} · {preview.site}
            </h3>
            <pre>{JSON.stringify(preview.steps, null, 2)}</pre>
            {(!t.target?.run || t.target.site !== site) && (
              <p>
                {l(
                  '请选择此网站已授权自动化的标签页。',
                  'Select an automation-enabled tab for this site.'
                )}
              </p>
            )}
            <button
              className={s.primary}
              disabled={!t.target?.run || t.target.site !== site}
              onClick={() => void t.perform('run', { plan: preview }, preview)}
            >
              {l('运行任务', 'Run task')}
            </button>
            <button onClick={() => review(undefined)}>{l('取消', 'Cancel')}</button>
          </div>
        )}
      </fieldset>
      <div className={s.row}>
        <h3>{l('本次结果', 'Results')}</h3>
        <ImportFile
          accept=".json"
          onFile={async (f) => {
            try {
              if (f.size > 4800000) {
                throw Error()
              }
              t.show(readResults(await f.text()))
            } catch {
              t.note(l('结果格式无效', 'Invalid result'))
            }
          }}
        >
          {l('导入协作脚本结果', 'Import companion results')}
        </ImportFile>
      </div>
      {!!t.results.length && (
        <div className={s.row}>
          <input
            className={s.grow}
            placeholder={l('列顺序，例如 2,1', 'Column order, e.g. 2,1')}
            value={order}
            onChange={(e) => sort(e.target.value)}
          />
          <button onClick={() => t.show([])}>{l('清除结果', 'Clear results')}</button>
        </div>
      )}
      {t.results.map((out, i) => {
        const rows = arrange(out.rows, order)
        return (
          <div key={i} className={s.panel}>
            <strong>
              #{out.index + 1} · {rows.length} {l('行', 'rows')}
            </strong>
            <pre>{serialize(rows.slice(0, 10), 'md')}</pre>
            {can('integration') && !!rows.length && (
              <Handoff key={t.revision + ':' + order} rows={rows} />
            )}
            {['csv', 'json', 'md'].map((f) => (
              <button
                key={f}
                disabled={!rows.length}
                onClick={() => download('result.' + f, new Blob([serialize(rows, f)]))}
              >
                {f === 'md' ? 'Markdown' : f.toUpperCase()}
              </button>
            ))}
          </div>
        )
      })}
      <SkillTemplate
        title={name}
        description={site + '\n' + steps.map((x) => x.action + ' ' + x.selector).join('\n')}
      />
      <h3>{l('AI 自动化规划', 'AI automation planner')}</h3>
      <textarea
        rows={3}
        value={request}
        onChange={(e) => describe(e.target.value)}
        placeholder={l('描述要完成的操作', 'Describe your task')}
      />
      {t.info && (
        <label>
          <input
            type="checkbox"
            disabled={!pageAI}
            checked={include && pageAI}
            onChange={() => share(!include)}
          />
          {pageAI
            ? l('包含所选元素', 'Include selected element')
            : l(
                '在设置开启页面分析后可附加元素',
                'Enable page analysis in Settings to include the element'
              )}
        </label>
      )}
      <Assistant
        kind="automation"
        instruction={
          'Return JSON only {name,site,steps:[{action,selector,value,when,repeat}]}. Strings except repeat 1-10. Use only supplied origin. when is optional CSS selector. Waits in ms up to 30000. Navigation last only. Use simple CSS selectors (id, class, tag, nth-of-type, no attributes or escapes). style accepts one CSS declaration e.g. color: #357afb. Never target sensitive or login fields. No JS. Actions: ' +
          actions.join(',')
        }
        content={{ request, site, name, element: pageAI && include ? t.info : undefined }}
        accept={(text) => {
          const p = parsePlan(text)
          if (site !== p.site) {
            throw Error()
          }
          suggest(p)
        }}
      />
      {ai && (
        <div className={s.panel}>
          <pre>{JSON.stringify(ai, null, 2)}</pre>
          <button disabled={t.busy || ai.site !== site} onClick={() => load(ai)}>
            {l('作为新任务编辑', 'Edit as new task')}
          </button>
          <button onClick={() => suggest(undefined)}>{l('放弃', 'Discard')}</button>
        </div>
      )}
    </>
  )
}
