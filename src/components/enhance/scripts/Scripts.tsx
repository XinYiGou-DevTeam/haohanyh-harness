import { useWorkspace } from '../../../services/workspace/store.js'
import { useState } from 'react'
import { zipSync, strToU8 } from 'fflate'
import { can, saveBrowser, state, useEnhance } from '../../../services/enhance/state.js'
import {
  filename,
  metadata,
  newScript,
  scriptName,
  template,
} from '../../../services/enhance/scripts/library.js'
import { download, ImportFile, useText } from '../common.js'
import { useQuestion } from '../Question.js'
import { Connection } from '../Connection.js'
import { Tasks } from '../automation/Tasks.js'
import { Records } from '../automation/Records.js'
import { Managers } from './Managers.js'
import { Workbench } from './Workbench.js'
import s from '../Browser.module.css'
export function Scripts() {
  const l = useText(),
    { ask, dialog } = useQuestion(),
    { scripts, manager, logs } = useEnhance((x) => x.browser)
  const [tab, go] = useState('library'),
    [id, open] = useState(''),
    [create, ai] = useState(false),
    [query, search] = useState(''),
    [warning, warn] = useState('')
  const project = useWorkspace((x) => x.activeId),
    pinned = useEnhance((x) => (project ? x.browser.projects[project]?.scripts : undefined))
  const item = scripts.find((a) => a.id === id)
  function add(code: string, name = 'Harness', generate = false) {
    const script = newScript(code, manager, name)
    void saveBrowser({ scripts: [script, ...state().browser.scripts] })
    warn('')
    ai(generate)
    open(script.id)
    go('library')
  }
  async function read(file: File) {
    try {
      if (!/\.js$/i.test(file.name) || file.size > 262144) {
        throw Error()
      }
      const content = new TextDecoder('utf8', { fatal: true, ignoreBOM: true }).decode(
        await file.arrayBuffer()
      )
      add(content, file.name.replace(/(?:\.user)?\.js$/i, ''))
    } catch {
      warn(l('请选择 256 KiB 以内的 UTF-8 .js 文件', 'Choose a UTF-8 .js file up to 256 KiB'))
    }
  }
  const rows = scripts.filter((x) => {
    const info = metadata(x.code)
    return [scriptName(x), info.description, ...info.sites, x.tags, x.target, x.group]
      .join(' ')
      .toLowerCase()
      .includes(query.toLowerCase())
  })
  const automation = can('automation')
  const tabs = {
    library: l('我的脚本', 'My scripts'),
    tasks: l('自动化任务', 'Automation'),
    managers: l('脚本管理器', 'Managers'),
    logs: l('运行记录', 'Run log'),
  }
  return (
    <section
      className={s.box}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
        }
      }}
      onDrop={async (e) => {
        e.preventDefault()
        for (const file of Array.from(e.dataTransfer.files)) {
          await read(file)
        }
      }}
    >
      {dialog}
      <div className={s.row}>
        <h2>{l('脚本接入', 'Userscripts')}</h2>
        {Object.entries(tabs)
          .filter(([key]) => automation || !['tasks', 'logs'].includes(key))
          .map(([key, label]) => (
            <button
              key={key}
              aria-pressed={tab === key}
              onClick={() => {
                go(key)
                open('')
              }}
            >
              {label}
            </button>
          ))}
      </div>
      {warning && <p role="alert">{warning}</p>}
      {(tab === 'tasks' || item) && <Connection />}
      {automation && tab === 'tasks' ? (
        <Tasks add={add} />
      ) : automation && tab === 'logs' ? (
        <Records />
      ) : tab === 'managers' ? (
        <Managers />
      ) : item ? (
        <Workbench
          key={item.id}
          item={item}
          create={create}
          update={(next) =>
            void saveBrowser({
              scripts: state().browser.scripts.map((x) => (x.id === item.id ? next : x)),
            })
          }
          close={() => open('')}
        />
      ) : (
        <>
          <div className={s.row}>
            <input
              className={s.grow}
              type="search"
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder={l(
                '搜索脚本、网站、分组或标签',
                'Search scripts, websites, groups or tags'
              )}
            />
            <button className={s.primary} onClick={() => add(template, 'Harness', true)}>
              {l('AI 创建脚本', 'Create with AI')}
            </button>
            <button className={s.chip} onClick={() => add(template)}>
              + {l('新建脚本', 'New script')}
            </button>
            <ImportFile accept=".js,.user.js" onFile={read}>
              {l('导入脚本', 'Import')}
            </ImportFile>
            <button
              onClick={async () => {
                try {
                  const code = await navigator.clipboard.readText()
                  if (!code || code.length > 262144) {
                    throw Error()
                  }
                  add(code)
                } catch {
                  warn(
                    l(
                      '剪贴板不可用或内容过长，请手动粘贴。',
                      'Clipboard unavailable or too large. Paste manually.'
                    )
                  )
                }
              }}
            >
              {l('剪贴板导入', 'Paste')}
            </button>
            <button
              disabled={!rows.length}
              onClick={() => {
                download(
                  'scripts.zip',
                  new Blob([
                    new Uint8Array(
                      zipSync(
                        Object.fromEntries(
                          rows.map((x, i) => [i + 1 + '-' + filename(x), strToU8(x.code)])
                        )
                      )
                    ),
                  ])
                )
                void saveBrowser({
                  scripts: scripts.map((x) => (rows.includes(x) ? { ...x, exported: x.code } : x)),
                })
              }}
            >
              {l('批量导出', 'Export visible')}
            </button>
          </div>
          <p>
            {l(
              '可拖入 .js 或 .user.js。脚本只在本机保存，导入不会执行。默认管理器',
              'Drop .js or .user.js files. Local only. Import never runs code. Default manager'
            )}{' '}
            · {manager}
          </p>
          {!rows.length && (
            <div className={s.panel}>{l('暂无匹配脚本', 'No matching scripts')}</div>
          )}
          {pinned?.length ? (
            <div className={s.row}>
              <strong>{l('项目常用', 'Project scripts')}</strong>
              {scripts
                .filter((x) => pinned.includes(x.id))
                .map((x) => (
                  <button
                    className={s.chip}
                    key={x.id}
                    onClick={() => {
                      ai(false)
                      open(x.id)
                    }}
                  >
                    {scriptName(x)}
                  </button>
                ))}
            </div>
          ) : null}
          {rows.map((x) => {
            const info = metadata(x.code)
            const trial = logs.find((log) => log.trial && log.scriptId === x.id)
            return (
              <div className={s.line} key={x.id}>
                <div className={s.row}>
                  <div className={s.grow}>
                    <strong>{scriptName(x)}</strong> {info.version}{' '}
                    <small>
                      {x.group} {x.tags}
                    </small>
                    <p>
                      {info.description} {info.sites.join(' · ')}
                    </p>
                    <small>
                      {x.exported === x.code
                        ? l('已导出', 'Exported')
                        : x.history[0]?.code === x.code
                          ? l('本地保存', 'Saved locally')
                          : l('本地草稿', 'Local draft')}{' '}
                      · {x.manager} · {l('外部状态未知', 'External status unknown')}
                      {trial && (
                        <>
                          {' '}
                          · {l('上次试用', 'Last trial')}{' '}
                          {trial.status === 'ok'
                            ? l('完成', 'Done')
                            : trial.status === 'cancel'
                              ? l('已取消', 'Cancelled')
                              : l('运行失败', 'Failed')}{' '}
                          · {new Date(trial.start).toLocaleString()}
                        </>
                      )}
                    </small>
                  </div>
                  <button
                    onClick={() => {
                      ai(false)
                      open(x.id)
                    }}
                  >
                    {l('编辑 / AI 修改', 'Edit / AI modify')}
                  </button>
                  <button
                    onClick={async () => {
                      if (await ask(l('删除脚本和历史版本？', 'Delete script and history?'))) {
                        void saveBrowser({ scripts: scripts.filter((y) => y.id !== x.id) })
                      }
                    }}
                  >
                    {l('删除', 'Delete')}
                  </button>
                </div>
              </div>
            )
          })}
        </>
      )}
    </section>
  )
}
