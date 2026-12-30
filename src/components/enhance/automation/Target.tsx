import { useEffect, useRef, useState } from 'react'
import { rpc, useBrowser, type Site } from '../../../services/enhance/browser/client.js'
import { saveBrowser, can, state } from '../../../services/enhance/state.js'
import {
  type ElementInfo,
  type Log,
  type Plan,
  type Result,
} from '../../../services/enhance/automation/library.js'
import { useText } from '../common.js'
import s from '../Browser.module.css'
export function useTarget() {
  const l = useText(),
    sites = useBrowser((x) => x.status?.sites) ?? []
  const [id, setId] = useState(''),
    [msg, note] = useState(''),
    [busy, set] = useState(false),
    [info, select] = useState<ElementInfo>(),
    [results, setResults] = useState<Result[]>([]),
    [revision, bump] = useState(0),
    [css, edit] = useState('')
  function show(next: Result[]) {
    setResults(next)
    bump((n) => n + 1)
  }
  const target = sites.find((x) => x.id === id),
    ref = useRef<AbortController>()
  useEffect(() => () => ref.current?.abort(), [])
  useEffect(() => {
    select(undefined)
    show([])
    edit('')
    note('')
  }, [target?.id])
  async function perform(type: string, params: Record<string, unknown>, plan?: Plan) {
    const access = state().access
    if (!target || busy || !access || !can('automation', access)) {
      return
    }
    const c = new AbortController()
    ref.current = c
    set(true)
    note(l('请在助手窗口核对并确认', 'Review in the assistant window'))
    const log: Log = {
      scriptId:
        type === 'trial' && typeof params.scriptId === 'string' ? params.scriptId : undefined,
      name: plan?.name ?? '',
      site: target.site,
      trial: type === 'trial',
      start: Date.now(),
      end: 0,
      status: 'failed',
      steps: plan?.steps.map((x) => x.action) ?? [],
      progress: [],
      error: '',
      rows: 0,
    }
    const progress = (e: MessageEvent) => {
      if (
        e.source !== window ||
        e.origin !== location.origin ||
        e.data?.channel !== 'hh.browser.reply' ||
        e.data.event !== 'progress'
      ) {
        return
      }
      const { index, n, status } = e.data
      if (log.steps[index] && Number.isInteger(n) && ['running', 'skip', 'ok'].includes(status)) {
        log.progress[index] = status + ' × ' + (n + 1)
        note(
          index +
            1 +
            ' / ' +
            log.steps.length +
            ' · ' +
            log.steps[index] +
            ' · ' +
            log.progress[index]
        )
      }
    }
    window.addEventListener('message', progress)
    try {
      const data =
        type === 'trial' ? { hash: params.hash, id: target.id } : { ...params, id: target.id }
      if (plan) {
        show([])
        const output = await rpc<Result[]>(type, data, 245000, c.signal)
        show(output)
        log.rows = output.reduce((n, x) => n + x.rows.length, 0)
        note(l('执行完成', 'Done') + ' · ' + log.rows + l(' 行', ' rows'))
      } else {
        select(undefined)
        const el = await rpc<ElementInfo>(type, data, 100000, c.signal)
        if (el.count) {
          select(el)
          edit(el.selector)
          note('')
        } else {
          note(l('没有匹配元素', 'No matching elements'))
        }
      }
      log.status = 'ok'
    } catch (e) {
      const message = e instanceof Error ? e.message : ''
      log.status = message === 'Cancelled' ? 'cancel' : 'failed'
      log.error = [
        'Cancelled',
        'Timeout',
        'Denied',
        'Busy',
        'Invalid plan',
        'Result too large',
        'Trial failed',
        'Enable Allow User Scripts · Chrome 135+',
        'Restricted element or invalid selector',
      ].includes(message)
        ? message
        : 'Unavailable'
      note(
        log.status === 'cancel'
          ? l('已取消', 'Cancelled')
          : l('操作失败，请检查授权和选择器', 'Check permission and selector') + ' · ' + log.error
      )
    } finally {
      window.removeEventListener('message', progress)
      set(false)
      log.end = Date.now()
      if (plan && can('automation', access) && state().browser.record) {
        void saveBrowser({ logs: [log, ...state().browser.logs].slice(0, 200) })
      }
    }
  }
  return {
    sites,
    id,
    setId,
    msg,
    note,
    busy,
    target,
    info,
    results,
    revision,
    show,
    css,
    edit,
    perform,
    stop: () => ref.current?.abort(),
  }
}
export type Controller = ReturnType<typeof useTarget>
export function Target({ t, choose }: { t: Controller; choose?: (site: Site) => void }) {
  const l = useText()
  return (
    <div className={s.panel}>
      <h3>{l('目标网页', 'Target page')}</h3>
      <p>
        {l(
          '在目标页点击浏览器工具栏中的助手，选择本 Harness 地址并勾选所需能力。导航后重新授权。',
          'On the target page, open the toolbar assistant. Choose this Harness origin and capabilities. Reauthorize after navigation.'
        )}
      </p>
      <div className={s.row}>
        <select
          disabled={t.busy}
          className={s.grow}
          aria-label={l('目标标签页', 'Target tab')}
          value={t.id}
          onChange={(e) => {
            const id = e.target.value
            t.setId(id)
            const site = t.sites.find((x) => x.id === id)
            if (site) {
              choose?.(site)
            }
          }}
        >
          <option value="">{l('请选择已授权的网页', 'Choose a shared page')}</option>
          {t.sites.map((x) => (
            <option key={x.id} value={x.id}>
              {x.site} · Tab {x.tab}
            </option>
          ))}
        </select>
        <button disabled={!t.target?.pick || t.busy} onClick={() => void t.perform('pick', {})}>
          {l('选取网页元素', 'Pick element')}
        </button>
        {t.busy && (
          <button className={s.risk} onClick={t.stop}>
            {l('停止', 'Stop')}
          </button>
        )}
      </div>
      {t.target && (
        <small>
          {[
            t.target.pick && l('元素选择', 'Picker'),
            t.target.run && l('自动化', 'Automation'),
            t.target.trial && l('单次试用', 'Trial'),
          ]
            .filter(Boolean)
            .join(' · ')}
        </small>
      )}
      {t.target?.pick && (
        <div className={s.row}>
          <input
            className={s.grow}
            title={l(
              '仅使用标签、类、ID 或位置，禁止属性选择器与转义',
              'Use tags, classes, IDs or positions. Attribute selectors and escapes are blocked.'
            )}
            placeholder="CSS Selector"
            value={t.css}
            onChange={(e) => t.edit(e.target.value)}
          />
          <button
            disabled={t.busy || !t.css}
            onClick={() => void t.perform('check', { selector: t.css })}
          >
            {l('验证匹配', 'Check selector')}
          </button>
        </div>
      )}
      {t.info && (
        <p>
          {t.info.site} · {t.info.tag} {t.info.role} · {t.info.count} {l('处匹配', 'matches')} ·{' '}
          {t.info.stable
            ? l('请跨页面核对', 'Verify across pages')
            : l('位置或编号可能变化', 'Position or ID may change')}
          <br />
          {t.info.text}
        </p>
      )}
      {t.msg && <p role="status">{t.msg}</p>}
    </div>
  )
}
