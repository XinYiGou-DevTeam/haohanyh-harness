import { useState } from 'react'
import { SkillTemplate } from '../SkillTemplate.js'
import { selectSession, useChatStore } from '../../../services/chat/store.js'
import { copyText } from '../../../utils/clipboard.js'
import {
  candidate,
  checkpoint,
  filename,
  metadata,
  syntax,
  managers,
  scriptName,
  type Script,
} from '../../../services/enhance/scripts/library.js'
import { can, useEnhance } from '../../../services/enhance/state.js'
import { Target, useTarget } from '../automation/Target.js'
import { Assistant } from '../Assistant.js'
import { download, Select, useText } from '../common.js'
import { Diff, Editor } from './Editor.js'
import { useQuestion } from '../Question.js'
import s from '../Browser.module.css'
export function Workbench({
  item,
  update,
  close,
  create,
}: {
  item: Script
  update: (item: Script) => void
  close: () => void
  create: boolean
}) {
  const l = useText(),
    { ask, dialog } = useQuestion(),
    active = useChatStore((x) => x.activeId),
    [msg, note] = useState('')
  const [request, describe] = useState(''),
    [error, report] = useState(''),
    [mode, choose] = useState(create ? 'generate' : 'modify'),
    [proposal, offer] = useState<{ code: string; session: string }>(),
    [index, inspect] = useState(0)
  const t = useTarget(),
    pageAI = useEnhance((x) => x.browser.pageAI),
    [attach, include] = useState(false)
  const { code, target, manager, history } = item,
    info = metadata(code),
    issue = syntax(code),
    past = history[index],
    current = history[0]?.code === code
  const integrated = can('integration')
  const sessions = useChatStore((x) => x.sessions)
  const link = (id?: string) => {
    const row = sessions.find((x) => x.id === id)
    return !integrated || !id ? null : row ? (
      <button className={s.chip} onClick={() => selectSession(row.id)}>
        {row.title || row.id} ·{' '}
        {active === id ? l('当前会话', 'Current chat') : l('在此会话继续', 'Continue here')}
      </button>
    ) : (
      <small>{l('原会话已移除', 'Chat removed')}</small>
    )
  }
  const modes: Record<string, string> = {
    generate: l('创建脚本', 'Create'),
    modify: l('修改脚本', 'Modify'),
    fix: l('修复错误', 'Fix errors'),
    adapt: l('适配管理器', 'Adapt to manager'),
    explain: l('解释脚本', 'Explain'),
    review: l('审阅权限和外部请求', 'Review grants and requests'),
  }
  const textOnly = mode === 'explain' || mode === 'review'
  const change = (patch: Partial<Script>) => {
    note('')
    update({ ...item, ...patch })
  }
  function adopt(source: string, next: string, session?: string) {
    if (!can('integration')) {
      session = undefined
    }
    const snapshot = code.trim() ? checkpoint(item) : item
    update({
      ...snapshot,
      created:
        item.history.length === 0 && create && source === 'AI' ? { source, session } : item.created,
      code: next,
      source,
      session,
    })
    inspect(0)
    offer(undefined)
    note(l('已放入草稿，原稿保留在历史中。', 'Draft ready. Previous text is in history.'))
  }
  return (
    <>
      {dialog}
      <div className={s.row}>
        <button className={s.chip} onClick={close}>
          ← {l('脚本库', 'Library')}
        </button>
        <h3>{scriptName(item)}</h3>
        <small>
          {current
            ? l('本地保存', 'Saved locally')
            : l('本地草稿 · 自动保存', 'Local draft · Auto-save')}
        </small>
      </div>
      <div className={s.row}>
        <small>
          {l('创建来源', 'Created from')} · {item.created?.source ?? item.source}
        </small>
        {link(item.created?.session)}
        <small>
          {l('当前版本', 'Current version')} · {item.source}
        </small>
        {link(item.session)}
      </div>
      <div className={s.split}>
        <div>
          <h3>{l('AI 脚本工作台', 'AI script workbench')}</h3>
          <div className={s.row}>
            <Select
              label={l('操作', 'Action')}
              all={false}
              values={Object.entries(modes)}
              value={mode}
              set={choose}
            />
            <Select
              label={l('目标管理器', 'Target manager')}
              values={managers.map((m) => m[0])}
              value={manager}
              set={(manager) => change({ manager })}
              all={false}
            />
          </div>
          <div className={s.row}>
            <input
              className={s.grow}
              placeholder={l('目标网站，供 AI 参考', 'Target website for AI')}
              value={target}
              onChange={(e) => change({ target: e.target.value })}
            />
          </div>
          <textarea
            rows={5}
            value={request}
            onChange={(e) => describe(e.target.value)}
            placeholder={l('描述需求或继续修改…', 'Describe a task or refine the script…')}
          />
          <div className={s.row}>
            <textarea
              rows={2}
              placeholder={l('错误信息（可选）', 'Error details (optional)')}
              value={error}
              onChange={(e) => report(e.target.value)}
            />
          </div>
          {can('automation') && (
            <Target
              t={t}
              choose={(x) => {
                if (!target) {
                  change({ target: x.site + '/*' })
                }
              }}
            />
          )}
          {t.info && (
            <label>
              <input
                type="checkbox"
                disabled={!pageAI}
                checked={attach && pageAI}
                onChange={() => include(!attach)}
              />
              {pageAI
                ? l('包含所选元素', 'Include selected element')
                : l('请在设置开启页面分析', 'Enable page analysis in Settings')}
            </label>
          )}
          <Assistant
            kind={
              mode === 'generate'
                ? 'generate'
                : mode === 'review'
                  ? 'review'
                  : mode === 'explain'
                    ? 'explain'
                    : 'modify'
            }
            instruction={
              modes[mode] +
              (textOnly
                ? ' Explain behavior, permissions, outbound traffic and compatibility limitations.'
                : ' Return only a complete standard userscript. Require @name and exact target @match, minimal grants, no external dependencies. Do not broaden site access.')
            }
            content={{
              request,
              element: attach && pageAI ? t.info : undefined,
              target,
              manager,
              error,
              code: mode === 'generate' ? undefined : code,
            }}
            accept={
              textOnly ? undefined : (text, session) => offer({ code: candidate(text), session })
            }
          />
          <details open={!!info.grants.length}>
            <summary>{l('元数据与权限', 'Metadata & permissions')}</summary>
            <p>
              {l(
                '核对 @match 范围、@grant 特权、@connect 外部域名，以及依赖和更新网址。无特权也可修改匹配页面。',
                'Review @match sites, @grant privileges, @connect hosts, dependencies and update URLs. Even unprivileged scripts can modify matching pages.'
              )}
            </p>
            {[...info.fields].map(([k, v]) => (
              <p key={k}>
                @{k} · {v.join(', ')}
              </p>
            ))}
          </details>
          <details>
            <summary>{l('安装与试用说明', 'Installation & trial')}</summary>
            <p>
              {l(
                '导出后在所选管理器导入，或粘贴到新建脚本，检查网站与权限并确认安装。在测试页面刷新试用，之后从管理器停用。外部状态未知。',
                'Import the export or paste into a new script in the selected manager. Review sites and grants before installing. Reload a test page and disable afterwards. External status unknown.'
              )}
            </p>
            <a target="_blank" rel="noreferrer" href={managers.find((m) => m[0] === manager)?.[2]}>
              {manager}
            </a>
          </details>
        </div>
        <div>
          <div className={s.row}>
            <input
              className={s.grow}
              placeholder={l('分组', 'Group')}
              value={item.group}
              onChange={(e) => change({ group: e.target.value })}
            />
            <input
              className={s.grow}
              placeholder={l('标签', 'Tags')}
              value={item.tags}
              onChange={(e) => change({ tags: e.target.value })}
            />
          </div>
          <Editor
            code={code}
            set={(code) =>
              change({
                code,
                session: integrated ? (active ?? undefined) : undefined,
                source: 'local',
              })
            }
          />
          <p>
            {info.sites.length} {l('条匹配', 'matches')} · {info.grants.length}{' '}
            {l('项权限', 'grants')} · {issue || l('语法通过', 'Syntax OK')}
          </p>
          <div className={s.row}>
            <button
              className={s.primary}
              disabled={!!issue || current}
              onClick={() => {
                update(checkpoint(item))
                inspect(0)
                note(l('已保存版本', 'Version saved'))
              }}
            >
              {l('保存版本', 'Save version')}
            </button>
            <button
              onClick={() => {
                download(filename(item), new Blob([code], { type: 'text/javascript' }))
                change({ exported: code })
              }}
            >
              {l('导出脚本', 'Export script')}
            </button>
            <button
              onClick={async () =>
                note((await copyText(code)) ? l('已复制', 'Copied') : l('复制失败', 'Copy failed'))
              }
            >
              {l('复制源码', 'Copy code')}
            </button>
          </div>
          {can('automation') && (
            <>
              <button
                className={s.chip}
                disabled={!!issue || t.busy || !t.target?.trial || new Blob([code]).size > 262144}
                onClick={async () => {
                  const blob = new Blob([code], { type: 'text/javascript' })
                  const hash = Array.from(
                    new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())),
                    (x) => x.toString(16).padStart(2, '0')
                  ).join('')
                  download(filename(item), blob)
                  change({ exported: code })
                  void t.perform(
                    'trial',
                    { hash, scriptId: item.id },
                    { name: scriptName(item), steps: [], site: t.target?.site ?? '' }
                  )
                }}
              >
                {l('导出并试运行', 'Export and try once')}
              </button>
              <p>
                {l(
                  '试用限 256 KiB。先在目标标签授权试用，Chrome 135+ 需允许用户脚本。在助手中选择导出的同一文件并核对源码。仅限本站 @match /*、@grant none，无依赖。刷新目标页可结束试用。',
                  'Trials are limited to 256 KiB. Grant a trial on the target tab. Enable user scripts in Chrome 135+. Re-select the exact export in the assistant and review the code. One site @match /*, @grant none, no dependencies. Reload the page to end the trial.'
                )}
              </p>
            </>
          )}
          {msg && <p role="status">{msg}</p>}
          {proposal && (
            <div className={s.panel}>
              <h3>{l('候选版本 · 变更预览', 'Candidate · Changes')}</h3>
              <Diff before={code} after={proposal.code} />
              <button
                className={s.primary}
                onClick={() => adopt('AI', proposal.code, proposal.session)}
              >
                {l('采纳到草稿', 'Use in draft')}
              </button>
              <button onClick={() => offer(undefined)}>{l('放弃', 'Discard')}</button>
            </div>
          )}
          <SkillTemplate
            title={scriptName(item)}
            description={[manager, info.description, info.sites.join(', ')].join('\n')}
          />
          {!!history.length && (
            <details>
              <summary>
                {l('版本历史与差异', 'History and changes')} · {history.length}
              </summary>
              <div className={s.row}>
                <select
                  aria-label={l('历史版本', 'Version')}
                  value={index}
                  onChange={(e) => inspect(+e.target.value)}
                >
                  {history.map((v, i) => (
                    <option value={i} key={i}>
                      {new Date(v.time).toLocaleString()} · {v.source} · {metadata(v.code).version}
                    </option>
                  ))}
                </select>
                <button
                  disabled={!past || past.code === code}
                  onClick={async () => {
                    if (
                      await ask(
                        l(
                          '恢复到草稿并保留当前版本？',
                          'Restore to draft and keep current version?'
                        )
                      )
                    ) {
                      adopt('restore', past.code, past.session)
                    }
                  }}
                >
                  {l('恢复历史版本', 'Restore version')}
                </button>
              </div>
              {link(past?.session)}
              {past && <Diff before={past.code} after={code} />}
            </details>
          )}
        </div>
      </div>
    </>
  )
}
