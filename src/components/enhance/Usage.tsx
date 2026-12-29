import { backfillUsage } from '../../services/enhance/history.js'
import { useEffect, useState, useRef } from 'react'
import { useChatStore } from '../../services/chat/store.js'
import { pluginDB } from '../../services/plugins/db.js'
import { change, useEnhance, type Range } from '../../services/enhance/state.js'
import {
  dayKey,
  reportCSV,
  summarize,
  totalTokens,
  type UsageRow,
  type Kind,
} from '../../services/enhance/usage.js'
import { Button } from '../base/Button.js'
import { dates, download, Empty, Select, usePage, useText } from './common.js'
import css from './Enhance.module.css'

function bounds(range: Range, from: string, to: string) {
  const now = new Date(),
    today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const start = new Date(today),
    end = new Date(today)
  if (range === 'custom') {
    return [
      from ? new Date(from + 'T00:00:00').getTime() : 0,
      to ? new Date(to + 'T23:59:59.999').getTime() : Number.MAX_SAFE_INTEGER,
    ]
  }
  if (range === 'current') {
    start.setDate(1)
  } else {
    start.setDate(start.getDate() - { today: 0, yesterday: 1, week: 6, month: 29 }[range])
  }
  if (range !== 'yesterday') {
    end.setDate(end.getDate() + 1)
  }
  return [+start, +end - 1]
}
function rank(entries: [string, number][]) {
  const values = new Map<string, number>()
  for (const [key, n] of entries) {
    values.set(key, (values.get(key) ?? 0) + n)
  }
  return [...values].sort((a, b) => b[1] - a[1])
}
function Bars({ title, items }: { title: string; items: [string, number][] }) {
  const l = useText(),
    { page, pager } = usePage(items, '', 6)
  const max = Math.max(1, items[0]?.[1] ?? 0)
  return (
    <section className={css.chart}>
      <h3>{title}</h3>
      {page.length ? (
        page.map(([key, value]) => (
          <div className={css.track} key={key}>
            <div>
              <span title={key}>{key}</span>
              <strong>{value.toLocaleString()}</strong>
            </div>
            <div>
              <i style={{ width: (value / max) * 100 + '%' }} />
            </div>
          </div>
        ))
      ) : (
        <small>{l('暂无记录', 'No data')}</small>
      )}
      {pager}
    </section>
  )
}
function Trend({ rows, start, end }: { rows: UsageRow[]; start: number; end: number }) {
  const l = useText(),
    days = new Map<string, number>(),
    partial = new Set<string>()
  const first = rows[rows.length - 1].time,
    last = rows[0].time
  const d = new Date(start || first),
    stop = end === Number.MAX_SAFE_INTEGER ? last : end
  if (stop - d.getTime() < 366 * 86400000) {
    while (+d <= stop) {
      days.set(dayKey(d), 0)
      d.setDate(d.getDate() + 1)
    }
  }
  for (const r of rows) {
    const k = dayKey(new Date(r.time))
    if (r.input === undefined || r.output === undefined) {
      partial.add(k)
    }
    days.set(k, (days.get(k) ?? 0) + (totalTokens(r) ?? (r.input ?? 0) + (r.output ?? 0)))
  }
  const data = [...days].sort(),
    max = Math.max(...days.values(), 1)
  return (
    <section className={css.chart}>
      <h3>{l('每日 Token 趋势', 'Daily tokens')}</h3>
      <div className={css.trend}>
        {data.map(([day, n]) => (
          <div
            key={day}
            title={
              day +
              ' · ' +
              n +
              ' Token' +
              (partial.has(day) ? l(' · 数据不完整', ' · Partial data') : '')
            }
          >
            <small>
              {n ? n.toLocaleString() : ''}
              {partial.has(day) ? '*' : ''}
            </small>
            <i style={{ height: (n / max) * 85 }} />
            <small>{day.slice(5)}</small>
          </div>
        ))}
      </div>
      {!!partial.size && (
        <small>{l('* 当日有未知或不完整的上报', '* Includes incomplete or missing reports')}</small>
      )}
    </section>
  )
}
const distinct = (list: string[]) => [...new Set(list.filter(Boolean))].sort()
export function Usage() {
  const l = useText(),
    revision = useEnhance((s) => s.revision),
    logging = useEnhance((s) => s.logging),
    range = useEnhance((s) => s.range),
    from = useEnhance((s) => s.from),
    to = useEnhance((s) => s.to)
  const sessions = useChatStore((s) => s.sessions)
  const titles = new Map(sessions.map((s) => [s.id, s.title]))
  const title = (id: string) => titles.get(id) || id.slice(0, 8)
  const [provider, setProvider] = useState(''),
    [model, setModel] = useState(''),
    [session, setSession] = useState(''),
    [kind, setKind] = useState('')
  const importing = useRef<AbortController>()
  const [progress, setProgress] = useState('')
  const [scanning, setScanning] = useState(false)
  useEffect(() => () => importing.current?.abort(), [])
  async function scan() {
    if (importing.current) {
      importing.current.abort()
      return
    }
    const controller = new AbortController()
    importing.current = controller
    setScanning(true)
    setProgress(l('正在查找可核实的历史请求…', 'Checking historical requests…'))
    try {
      const count = await backfillUsage(controller.signal)
      setProgress(l('已补录请求 · ', 'Requests added · ') + count)
    } catch {
      setProgress(
        controller.signal.aborted
          ? l('已停止', 'Stopped')
          : l('补录中断，已保存的记录可保留', 'Import interrupted. Saved records are retained.')
      )
    } finally {
      importing.current = undefined
      setScanning(false)
    }
  }
  const [data, setData] = useState<UsageRow[]>(),
    [error, setError] = useState(false)
  const [start, end] = bounds(range, from, to)
  const invalid = !(start <= end)
  useEffect(() => {
    if (invalid) {
      return
    }
    let current = true
    void pluginDB()
      .then((db) => db.getAllFromIndex('requests', 'time', IDBKeyRange.bound(start, end)))
      .then((rows) => {
        if (current) {
          setData(rows.reverse())
          setError(false)
        }
      })
      .catch(() => {
        if (current) {
          setError(true)
        }
      })
    return () => {
      current = false
    }
  }, [range, start, end, revision, invalid])
  const ranges: [Range, string][] = [
    ['today', l('今日', 'Today')],
    ['yesterday', l('昨日', 'Yesterday')],
    ['week', l('近 7 天', 'Last 7 days')],
    ['month', l('近 30 天', 'Last 30 days')],
    ['current', l('本月', 'This month')],
    ['custom', l('自定义', 'Custom')],
  ]
  const kinds: Record<Kind, string> = {
    chat: l('主对话', 'Chat'),
    summary: l('摘要', 'Summary'),
    plugin: l('插件', 'Plugin'),
    image: l('生图', 'Image'),
    test: l('模型测试', 'Model test'),
  }
  const statuses = {
    pending: l('未结束', 'Pending'),
    stopped: l('已停止', 'Stopped'),
    done: l('完成', 'Done'),
    failed: l('失败', 'Failed'),
  }
  const all = data ?? []
  const rows = all.filter(
    (r) =>
      (!provider || (r.provider ?? '?') === provider) &&
      (!model || r.model === model) &&
      (!session || r.sessionId === session) &&
      (!kind || r.kind === kind)
  )
  const { page, pager } = usePage(
    rows,
    JSON.stringify([start, end, provider, model, session, kind])
  )
  const sums = summarize(rows)
  const metrics: [string, number | undefined][] = [
    [l('请求次数', 'Requests'), sums.requests],
    [
      l('输入 Token', 'Input tokens'),
      rows.some((r) => r.input !== undefined) ? sums.input : undefined,
    ],
    [
      l('输出 Token', 'Output tokens'),
      rows.some((r) => r.output !== undefined) ? sums.output : undefined,
    ],
    [
      l('总 Token', 'Total tokens'),
      rows.some((r) => r.input !== undefined || r.output !== undefined || r.total !== undefined)
        ? sums.total
        : undefined,
    ],
    [l('工具调用', 'Tool calls'), sums.tools],
    [l('MCP 调用', 'MCP calls'), sums.mcp],
    [l('生成图片', 'Images'), sums.images],
    [l('活跃会话', 'Active chats'), sums.sessions],
  ]
  const disabled = !rows.length || invalid || error
  return (
    <>
      <div className={css.bar}>
        <h2>{l('用量统计', 'Usage')}</h2>
        <label>
          {l('记录用量', 'Track usage')}
          <input
            type="checkbox"
            checked={logging}
            onChange={() => void change({ logging: !logging })}
          />
        </label>
        <Button
          size="s"
          variant="outlined"
          disabled={disabled}
          onClick={() =>
            download('usage.csv', new Blob(['\uFEFF', reportCSV(rows)], { type: 'text/csv' }))
          }
        >
          {l('导出 CSV', 'Export CSV')}
        </Button>
        <Button
          size="s"
          variant="outlined"
          disabled={disabled}
          onClick={() =>
            download(
              'usage.json',
              new Blob([JSON.stringify({ summary: sums, requests: rows }, null, 2)], {
                type: 'application/json',
              })
            )
          }
        >
          {l('导出 JSON', 'Export JSON')}
        </Button>
      </div>
      <p>
        {l(
          '仅在本机记录新请求，自动保存默认时间范围。',
          'Usage stays in this browser. Your date range is saved.'
        )}
      </p>
      <details>
        <summary>{l('补录历史用量', 'Import historical usage')}</summary>
        <p>
          {l(
            '仅补录首次启用前已完成、只有一次请求、无工具调用且有用量上报的回答。按回答创建时间归档，提供商未知，重复补录会跳过已有记录。',
            'Only completed single-attempt replies with reported usage and no tools before first activation qualify. Uses reply creation time. Provider unknown. Duplicates are skipped.'
          )}
        </p>
        <Button size="s" variant="outlined" disabled={!logging} onClick={scan}>
          {scanning ? l('停止', 'Stop') : l('扫描本机会话', 'Scan local chats')}
        </Button>{' '}
        <small role="status">{progress}</small>
      </details>
      <div className={css.filters}>
        <Select
          label={l('默认时间范围', 'Default date range')}
          all={false}
          value={range}
          values={ranges}
          set={(v) => {
            setData(undefined)
            setModel('')
            setSession('')
            setProvider('')
            void change({ range: v as Range })
          }}
        />
        <Select
          label={l('全部提供商', 'All providers')}
          values={distinct(all.map((r) => r.provider ?? '?').concat(provider)).map((p) => [
            p,
            p === '?' ? l('未知提供商', 'Unknown provider') : p,
          ])}
          value={provider}
          set={setProvider}
        />
        <Select
          label={l('全部模型', 'All models')}
          values={distinct(all.map((r) => r.model).concat(model))}
          value={model}
          set={setModel}
        />
        <Select
          label={l('全部会话', 'All chats')}
          values={distinct(all.map((r) => r.sessionId ?? '').concat(session)).map((id) => [
            id,
            title(id),
          ])}
          value={session}
          set={setSession}
        />
        <Select
          label={l('全部类型', 'All types')}
          value={kind}
          set={setKind}
          values={Object.entries(kinds)}
        />
      </div>
      {range === 'custom' && (
        <div className={css.filters}>
          {dates(
            from,
            to,
            (v) => void change({ from: v }),
            (v) => void change({ to: v }),
            l('起始日期', 'Start date'),
            l('截止日期', 'End date')
          )}
        </div>
      )}
      {invalid || error ? (
        <p role="alert">
          {invalid
            ? l('日期范围无效', 'Invalid date range')
            : l('读取统计失败', 'Could not load usage')}
        </p>
      ) : !data ? (
        <Empty>{l('加载中…', 'Loading…')}</Empty>
      ) : (
        <>
          <div className={css.metrics}>
            {metrics.map(([label, n]) => (
              <section key={label}>
                <small>{label}</small>
                <strong>{n?.toLocaleString() ?? '—'}</strong>
              </section>
            ))}
          </div>
          {!rows.length ? (
            <Empty>{l('所选范围内没有请求', 'No requests in this range')}</Empty>
          ) : (
            <>
              {!!sums.unknown && (
                <p>
                  {sums.unknown}
                  {l(
                    ' 条请求的用量未知或不完整，仅汇总已上报的部分。',
                    ' requests with partial or unknown usage. Totals include reported values only.'
                  )}
                </p>
              )}
              {rows.some((r) => r.estimatedInput !== undefined) && (
                <p>
                  {l(
                    '上下文输入估算（不计入上报用量）',
                    'Estimated input (excluded from reported usage)'
                  )}{' '}
                  · {sums.estimate.toLocaleString()} Token
                </p>
              )}
              <Trend rows={rows} start={start} end={end} />
              <div className={css.charts}>
                <Bars
                  title={l('输入与输出 · Token', 'Input and output · tokens')}
                  items={rank(
                    metrics
                      .slice(1, 3)
                      .flatMap(([k, v]) => (v === undefined ? [] : [[k, v] as [string, number]]))
                  )}
                />
                <Bars
                  title={l('模型排行 · Token', 'Models · tokens')}
                  items={rank(
                    rows.flatMap((r) =>
                      totalTokens(r) === undefined
                        ? []
                        : [[r.model, totalTokens(r) ?? 0] as [string, number]]
                    )
                  )}
                />
                <Bars
                  title={l('提供商分布 · 请求次数', 'Providers · requests')}
                  items={rank(
                    rows.map((r) => [r.provider ?? l('未知提供商', 'Unknown provider'), 1])
                  )}
                />
                <Bars
                  title={l('工具调用次数', 'Tool calls')}
                  items={rank(rows.flatMap((r) => r.tools.map((n) => [n, 1] as [string, number])))}
                />
              </div>
              <h3>{l('请求明细', 'Request details')}</h3>
              {page.map((r) => (
                <article className={css.detail} key={r.id}>
                  <div>
                    <strong>{r.model}</strong> · {r.provider ?? l('未知提供商', 'Unknown provider')}{' '}
                    · {kinds[r.kind]} · {statuses[r.status]}{' '}
                    {r.historical && l(' · 历史补录', ' · Historical')}
                  </div>
                  <small>
                    {new Date(r.time).toLocaleString()} · {r.protocol}{' '}
                    {r.sessionId && ' · ' + title(r.sessionId)}
                  </small>
                  <div>
                    {l('输入', 'In')} {r.input ?? '—'} · {l('输出', 'Out')} {r.output ?? '—'} ·{' '}
                    {l('合计', 'Total')} {totalTokens(r) ?? '—'} Token · {l('工具', 'Tools')}{' '}
                    {r.tools.length} · MCP {r.mcp} · {l('图片', 'Images')} {r.images}
                  </div>
                </article>
              ))}
              {pager}
            </>
          )}
        </>
      )}
    </>
  )
}
