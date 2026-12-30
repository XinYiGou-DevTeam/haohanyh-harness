import { useState } from 'react'
import { command, useBrowser } from '../../../services/enhance/browser/client.js'
import { saveBrowser, useEnhance } from '../../../services/enhance/state.js'
import { useQuestion } from '../Question.js'
import { Connection } from '../Connection.js'
import { download, useText } from '../common.js'
import s from '../Browser.module.css'
export function BrowserSettings() {
  const l = useText(),
    { ask, dialog } = useQuestion(),
    { record, pageAI } = useEnhance((x) => x.browser),
    sites = useBrowser((x) => x.status?.sites)
  return (
    <section className={s.box}>
      {dialog}
      <h2>{l('浏览器与自动化', 'Browser & automation')}</h2>
      <Connection />
      <p>
        {l(
          '在助手设置中分别允许读取和管理扩展。在目标网页打开助手，按页授权元素选择、自动化和单次脚本试用。',
          'Allow extension reading and management in Assistant settings. Grant picker, automation and one-time user scripts separately on each page.'
        )}
      </p>
      {sites?.map((x) => (
        <div key={x.id} className={s.row}>
          <span>
            {x.site} · Tab {x.tab} ·{' '}
            {[
              x.pick && l('选择', 'Picker'),
              x.run && l('自动化', 'Automation'),
              x.trial && l('试用', 'Trial'),
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <button onClick={() => void command('revoke', { id: x.id })}>
            {l('撤销此页授权', 'Revoke tab')}
          </button>
        </div>
      ))}
      <div className={s.row}>
        <label>
          <input
            type="checkbox"
            checked={pageAI}
            onChange={() => void saveBrowser({ pageAI: !pageAI })}
          />
          {l(
            '允许 AI 分析手动选择的页面信息（发送前确认）',
            'Allow AI to analyze selected page data after confirmation'
          )}
        </label>
      </div>
      <div className={s.row}>
        <label>
          <input
            type="checkbox"
            checked={record}
            onChange={() => void saveBrowser({ record: !record })}
          />
          {l('保留最近 200 条运行记录', 'Keep 200 recent runs')}
        </label>
        <button
          className={s.risk}
          onClick={async () => {
            if (
              await ask(
                l(
                  '删除全部自动化任务和运行记录？脚本和场景会保留。',
                  'Delete all tasks and logs? Scripts and scenes remain.'
                )
              )
            ) {
              void saveBrowser({ tasks: [], logs: [], pageAI: false })
            }
          }}
        >
          {l('清除本地自动化数据', 'Clear automation data')}
        </button>
      </div>
    </section>
  )
}
export function Records() {
  const l = useText(),
    { ask, dialog } = useQuestion(),
    [q, search] = useState(''),
    [filter, set] = useState(''),
    logs = useEnhance((x) => x.browser.logs)
  const list = logs.filter(
    (x) =>
      (!filter || x.status === filter) &&
      (x.name + ' ' + x.site).toLowerCase().includes(q.toLowerCase())
  )
  const labels = {
    ok: l('完成', 'Done'),
    cancel: l('已取消', 'Cancelled'),
    failed: l('失败', 'Failed'),
  }
  return (
    <>
      {dialog}
      <div className={s.row}>
        <input
          type="search"
          className={s.grow}
          placeholder={l('搜索名称或网站', 'Search runs or sites')}
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label={l('运行状态', 'Run status')}
          value={filter}
          onChange={(e) => set(e.target.value)}
        >
          <option value="">{l('全部状态', 'All statuses')}</option>
          {Object.entries(labels).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <button
          disabled={!list.length}
          onClick={() =>
            download(
              'runs.json',
              new Blob([
                JSON.stringify(
                  list.map(({ start, end, status, error, rows, steps, progress, trial }) => ({
                    start,
                    end,
                    status,
                    error,
                    rows,
                    steps,
                    progress,
                    trial,
                  })),
                  null,
                  2
                ),
              ])
            )
          }
        >
          {l('脱敏导出', 'Export redacted')}
        </button>
        <button
          disabled={!logs.length}
          onClick={async () => {
            if (await ask(l('清空所有记录？', 'Delete all logs?'))) {
              void saveBrowser({ logs: [] })
            }
          }}
        >
          {l('清空', 'Clear')}
        </button>
      </div>
      {!list.length && <p>{l('暂无匹配记录', 'No matching runs')}</p>}
      {list.map((x) => (
        <details key={x.start} className={s.line}>
          <summary>
            {x.name} · {labels[x.status]} · {x.site} · {new Date(x.start).toLocaleString()}
          </summary>
          <p>
            {x.trial ? l('单次脚本', 'Script trial') : l('自动化', 'Automation')} ·{' '}
            {new Date(x.end).toLocaleString()} · {x.end - x.start} ms · {x.rows} {l('行', 'rows')} ·{' '}
            {x.error}
          </p>
          {x.steps.map((a, i) => (
            <p key={i}>
              {i + 1}. {a} ·{' '}
              {x.progress[i]?.startsWith('running') ? labels[x.status] : (x.progress[i] ?? '—')}
            </p>
          ))}
        </details>
      ))}
    </>
  )
}
