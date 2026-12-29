import { Fragment, useMemo, useState, type ReactNode } from 'react'
import { change, useEnhance } from '../../services/enhance/state.js'
import { breakdown, totalTokens, type Kind, type UsageRow } from '../../services/enhance/usage.js'
import { groupUsage } from '../../services/enhance/usageStats.js'
import { ModelLabel } from '../base/ModelLabel.js'
import { Empty, Select, usePage, useText } from './common.js'
import { money, number, percent, speed, time, tokens } from './usageFormat.js'
import s from './Usage.module.css'

const defaults = [
  'provider',
  'model',
  'newInput',
  'output',
  'cacheRead',
  'hitRate',
  'speed',
  'first',
]
const numeric = ['requests', 'cost', 'tokens', 'success', 'speed', 'first'] as const
const byModel = (r: UsageRow) => r.model
type Tab = 'logs' | 'providers' | 'models'
type Sort = (typeof numeric)[number]

export function UsageTable({
  rows,
  supplier,
  title,
  kinds,
  filterKey,
  zone,
}: {
  rows: UsageRow[]
  supplier: (r: UsageRow) => string
  title: (id: string) => string
  kinds: Record<Kind, string>
  filterKey: string
  zone: string
}) {
  const l = useText()
  const [tab, setTab] = useState<Tab>('logs')
  const [status, setStatus] = useState('')
  const [expanded, setExpanded] = useState('')
  const [sort, setSort] = useState<Sort>('requests')
  const [asc, setAsc] = useState(false)
  const columns = useEnhance((st) => st.columns ?? defaults)
  const statuses = {
    pending: l('未结束', 'Pending'),
    stopped: l('已停止', 'Stopped'),
    done: l('完成', 'Done'),
    failed: l('失败', 'Failed'),
  }
  const labels = {
    provider: l('API 提供商', 'API provider'),
    model: l('模型', 'Model'),
    cost: l('成本', 'Cost'),
    newInput: l('新增输入', 'New input'),
    output: l('输出', 'Output'),
    cacheRead: l('缓存命中', 'Cache hits'),
    cacheWrite: l('缓存写入', 'Cache writes'),
    hitRate: l('命中率', 'Hit rate'),
    speed: l('速度', 'Speed'),
    first: l('首字', 'First token'),
    duration: l('总耗时', 'Duration'),
    status: l('状态', 'Status'),
    httpStatus: l('状态码', 'HTTP'),
    kind: l('类型', 'Type'),
    requests: l('请求数', 'Requests'),
    tokens: 'Tokens',
    success: l('成功率', 'Success'),
  }
  const hints: Partial<Record<keyof typeof labels, string>> = {
    speed: l('输出 Tokens ÷ 请求总秒数', 'Output tokens divided by total request seconds'),
    first: l('从发送到首个非空正文或思考片段', 'Time to first non-empty text or reasoning delta'),
    hitRate: l('命中输入 ÷ 总输入', 'Cache hits divided by total input'),
    success: l('已完成 ÷ 已结束请求', 'Completed / finished requests'),
    cost: l('仅汇总有参考价和完整输入、输出的请求', 'Only priced requests with input and output'),
  }
  const choices = [
    'provider',
    'model',
    'cost',
    'newInput',
    'output',
    'cacheRead',
    'cacheWrite',
    'hitRate',
    'speed',
    'first',
    'duration',
    'status',
    'httpStatus',
    'kind',
  ] as const
  const visible = choices.filter((key) => columns.includes(key))
  const providers = useMemo(() => groupUsage(rows, supplier), [rows, supplier])
  const models = useMemo(() => groupUsage(rows, byModel), [rows])
  const codes = useMemo(() => {
    const values = new Set<string>()
    for (const r of rows) {
      if (r.httpStatus) {
        values.add(String(r.httpStatus))
      }
    }
    if (/^[0-9]+$/.test(status)) {
      values.add(status)
    }
    return [...values].sort()
  }, [rows, status])
  const logs = useMemo(
    () =>
      status ? rows.filter((r) => r.status === status || String(r.httpStatus) === status) : rows,
    [rows, status]
  )
  const tabs: [Tab, string, number][] = [
    ['logs', l('请求日志', 'Requests'), logs.length],
    ['providers', l('API 提供商', 'API providers'), providers.length],
    ['models', l('模型', 'Models'), models.length],
  ]
  const groups = useMemo(
    () =>
      [...(tab === 'providers' ? providers : models)].sort((a, b) => {
        const left = a[sort],
          right = b[sort]
        if (left === right) {
          return a.name.localeCompare(b.name)
        }
        if (left === undefined) {
          return 1
        }
        if (right === undefined) {
          return -1
        }
        return (left - right) * (asc ? 1 : -1)
      }),
    [tab, providers, models, sort, asc]
  )
  const pages = usePage(logs, filterKey + status, 25)
  const summary = usePage(groups, filterKey + tab + sort + asc, 25)
  const unknown = l('未知供应商', 'Unknown provider')
  const clock = new Intl.DateTimeFormat(undefined, {
    timeZone: zone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  const date = new Intl.DateTimeFormat(undefined, {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  const name = (id: string) => <ModelLabel id={id} title={id} />
  const log = (r: UsageRow) => {
    const b = breakdown(r)
    const cells: Record<(typeof choices)[number], ReactNode> = {
      provider: supplier(r) === '?' ? unknown : supplier(r),
      model: name(r.model),
      cost: money(b.estimatedCny),
      newInput: tokens(b.newInput),
      output: tokens(r.output),
      cacheRead: tokens(b.cacheRead),
      cacheWrite: tokens(b.cacheWrite),
      hitRate: percent(b.hitRate),
      speed: speed(b.tokensPerSecond),
      first: time(r.firstTokenMs),
      duration: time(r.durationMs),
      status: statuses[r.status],
      httpStatus: r.httpStatus ?? '—',
      kind: kinds[r.kind],
    }
    const open = expanded === r.id
    return (
      <Fragment key={r.id}>
        <tr>
          <td>
            <button
              aria-expanded={open}
              title={date.format(r.time) + ' · ' + zone}
              onClick={() => setExpanded(open ? '' : r.id)}
            >
              <span aria-hidden>{open ? '⌄' : '›'}</span> {clock.format(r.time)}
              <small>{date.format(r.time)}</small>
            </button>
          </td>
          {visible.map((key) => (
            <td
              key={key}
              className={key === 'provider' || key === 'model' ? s.identity : undefined}
              title={
                key === 'provider'
                  ? supplier(r)
                  : key === 'output'
                    ? number(r.output)
                    : key === 'cacheRead' || key === 'cacheWrite' || key === 'newInput'
                      ? number(b[key])
                      : undefined
              }
            >
              {cells[key]}
            </td>
          ))}
        </tr>
        {open && (
          <tr>
            <td colSpan={visible.length + 1} className={s.extra}>
              {r.model} · {r.provider ?? unknown} · {r.protocol} · {kinds[r.kind]} ·{' '}
              {statuses[r.status]} {r.httpStatus}
              {r.historical && l(' · 历史补录', ' · Historical')}
              {r.sessionId && ' · ' + title(r.sessionId)}
              <br />
              {l('总输入', 'Input')} {number(r.input)} · {labels.output} {number(r.output)} ·{' '}
              {number(totalTokens(r))} Tokens · {labels.cacheWrite} {number(b.cacheWrite)} ·{' '}
              {labels.cost} {money(b.estimatedCny)} · {labels.duration} {time(r.durationMs)}
              <br />
              {l('工具调用', 'Tool calls')} {r.tools.length} {r.tools.join(', ')} · MCP {r.mcp} ·{' '}
              {l('生成图片', 'Images')} {r.images}
            </td>
          </tr>
        )}
      </Fragment>
    )
  }
  return (
    <div className={s.panel}>
      <div className={s.tableBar}>
        <div className={s.tabs}>
          {tabs.map(([key, label, count]) => (
            <button key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>
              {label} <span>{number(count)}</span>
            </button>
          ))}
        </div>
        {tab === 'logs' && (
          <div className={s.actions}>
            <Select
              label={l('全部状态', 'All statuses')}
              value={status}
              set={setStatus}
              values={[
                ...Object.entries(statuses),
                ...codes.map((n): [string, string] => [n, 'HTTP ' + n]),
              ]}
            />
            <details
              className={s.columns}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) {
                  e.currentTarget.open = false
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.currentTarget.open = false
                  e.stopPropagation()
                }
              }}
            >
              <summary aria-label={l('显示列', 'Columns')} title={l('显示列', 'Columns')}>
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 18 18"
                  fill="none"
                  stroke="currentColor"
                  aria-hidden
                >
                  <rect x="2" y="2.5" width="14" height="13" rx="2" />
                  <path d="M7 3v12m4-12v12" />
                </svg>
              </summary>
              <div>
                {choices.map((key) => (
                  <label key={key}>
                    <input
                      type="checkbox"
                      checked={columns.includes(key)}
                      onChange={(e) =>
                        void change({
                          columns: e.target.checked
                            ? [...columns, key]
                            : columns.filter((c) => c !== key),
                        })
                      }
                    />
                    {labels[key]}
                  </label>
                ))}
                <button onClick={() => void change({ columns: undefined })}>
                  {l('恢复默认', 'Reset columns')}
                </button>
              </div>
            </details>
          </div>
        )}
      </div>
      <div className={s.scroll}>
        {tab === 'logs' ? (
          <table>
            <thead>
              <tr>
                <th title={zone}>{l('时间', 'Time')}</th>
                {visible.map((key) => (
                  <th
                    key={key}
                    title={hints[key]}
                    className={key === 'provider' || key === 'model' ? s.identity : undefined}
                  >
                    {labels[key]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>{pages.page.map(log)}</tbody>
          </table>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{tab === 'models' ? labels.model : labels.provider}</th>
                {numeric.map((key) => (
                  <th
                    key={key}
                    aria-sort={key === sort ? (asc ? 'ascending' : 'descending') : 'none'}
                  >
                    <button
                      title={hints[key]}
                      onClick={() => {
                        setSort(key)
                        setAsc(sort === key && !asc)
                      }}
                    >
                      {labels[key]}
                      {sort === key ? (asc ? ' ↑' : ' ↓') : ''}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {summary.page.map((g) => (
                <tr key={g.name}>
                  <td>{tab === 'models' ? name(g.name) : g.name === '?' ? unknown : g.name}</td>
                  <td>{number(g.requests)}</td>
                  <td title={g.priced + '/' + g.requests + ' ' + l('条已估价', 'priced')}>
                    {money(g.cost)}
                    {g.priced > 0 && g.priced < g.requests ? ' *' : ''}
                  </td>
                  <td title={number(g.tokens)}>{tokens(g.tokens)}</td>
                  <td>{percent(g.success)}</td>
                  <td>{speed(g.speed)}</td>
                  <td>{time(g.first)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {!(tab === 'logs' ? logs : groups).length && (
        <Empty>{l('所选范围内没有请求', 'No requests in this range')}</Empty>
      )}
      <div className={s.footer}>{tab === 'logs' ? pages.pager : summary.pager}</div>
    </div>
  )
}
