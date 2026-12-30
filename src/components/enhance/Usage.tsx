import { backfillUsage } from '../../services/enhance/history.js'
import { useEffect, useMemo, useState, useRef } from 'react'
import { useChatStore } from '../../services/chat/store.js'
import { pluginDB } from '../../services/plugins/db.js'
import { can, change, useEnhance, type Range } from '../../services/enhance/state.js'
import {
  breakdown,
  dayKey,
  visibleRequests,
  isBrowserKind,
  totalTokens,
  reportCSV,
  summarize,
  type UsageRow,
  type Kind,
} from '../../services/enhance/usage.js'
import { apiSuppliers, usageBounds } from '../../services/enhance/usageStats.js'
import { usdCny } from '../../services/enhance/pricing.js'
import { Button } from '../base/Button.js'
import { download, Empty, Select, useText } from './common.js'
import { UsageHeatmap } from './UsageHeatmap.js'
import { UsageTable } from './UsageTable.js'
import { money, number, percent, tokens } from './usageFormat.js'
import css from './Enhance.module.css'
import s from './Usage.module.css'

const distinct = (list: string[]) => [...new Set(list.filter(Boolean))].sort()
const empty: UsageRow[] = []
function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <section title={hint}>
      <small>{label}</small>
      <strong>{value}</strong>
    </section>
  )
}
function Overview({
  sums,
  outputKnown,
}: {
  sums: ReturnType<typeof summarize>
  outputKnown: boolean
}) {
  const l = useText()
  const [open, setOpen] = useState(false)
  const toggle = l(
    open ? '收起 Token 明细' : '展开 Token 明细',
    open ? 'Hide token breakdown' : 'Show token breakdown'
  )
  return (
    <>
      <div className={s.metrics}>
        <Metric
          label={l('总成本（估算）', 'Estimated cost')}
          value={money(sums.requests ? sums.estimatedCny : 0)}
          hint={sums.priced + '/' + sums.requests + l(' 条请求可估价', ' requests priced')}
        />
        <Metric label={l('总请求数', 'Total requests')} value={number(sums.requests)} />
        <Metric
          label={l('真实消耗 Tokens', 'Actual tokens')}
          value={tokens(sums.reported || !sums.requests ? sums.total : undefined)}
          hint={sums.reported ? number(sums.total) : undefined}
        />
        <Metric
          label={l('缓存命中率', 'Cache hit rate')}
          value={percent(sums.hitRate)}
          hint={l('有上报的缓存命中量 ÷ 对应总输入', 'Cache hits / input with cache reporting')}
        />
      </div>
      {open && (
        <div className={s.metrics + ' ' + s.breakdown}>
          <Metric
            label={l('新增输入', 'New input')}
            value={tokens(sums.newInput)}
            hint={number(sums.newInput)}
          />
          <Metric
            label={l('输出', 'Output')}
            value={tokens(outputKnown ? sums.output : undefined)}
            hint={outputKnown ? number(sums.output) : undefined}
          />
          <Metric
            label={l('缓存写入', 'Cache writes')}
            value={tokens(sums.cacheWrite)}
            hint={number(sums.cacheWrite)}
          />
          <Metric
            label={l('缓存命中', 'Cache hits')}
            value={tokens(sums.cacheRead)}
            hint={number(sums.cacheRead)}
          />
        </div>
      )}
      <div className={s.divider}>
        <button
          aria-label={toggle}
          title={toggle}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 14 14"
            fill="none"
            stroke="currentColor"
            aria-hidden
          >
            <path d="m3 5 4 4 4-4" />
          </svg>
        </button>
      </div>
      <div className={s.secondary}>
        <Metric label={l('工具调用', 'Tool calls')} value={number(sums.tools)} />
        <Metric label={l('MCP 调用', 'MCP calls')} value={number(sums.mcp)} />
        <Metric label={l('生成图片', 'Images')} value={number(sums.images)} />
        <Metric label={l('活跃会话', 'Active chats')} value={number(sums.sessions)} />
      </div>
    </>
  )
}

export function Usage() {
  const l = useText(),
    revision = useEnhance((s) => s.revision),
    logging = useEnhance((s) => s.logging),
    range = useEnhance((s) => s.range),
    from = useEnhance((s) => s.from),
    to = useEnhance((s) => s.to)
  const analytics = can('analytics')
  const sessions = useChatStore((s) => s.sessions)
  const titles = useMemo(() => new Map(sessions.map((s) => [s.id, s.title])), [sessions])
  const title = (id: string) => titles.get(id) || id.slice(0, 8)
  const [provider, setProvider] = useState(''),
    [model, setModel] = useState(''),
    [session, setSession] = useState(''),
    [kind, setKind] = useState(''),
    [day, setDay] = useState('')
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
  const [data, setData] = useState<{ start: number; end: number; rows: UsageRow[] }>(),
    [error, setError] = useState(false)

  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const update = () => setNow(new Date())
    const timer = setInterval(update, 60000)
    window.addEventListener('focus', update)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', update)
    }
  }, [])
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const [start, end] = usageBounds(range, from, to, now)
  const invalid = !(start <= end)
  // Query only the selected time span. For a rolling window, keep the upper bound
  // open so a new request can appear immediately without a second database read.
  const limit = range === '24h' ? Number.MAX_SAFE_INTEGER : end
  useEffect(() => {
    if (invalid) {
      return
    }
    let current = true
    void pluginDB()
      .then((db) => db.getAllFromIndex('requests', 'time', IDBKeyRange.bound(start, limit)))
      .then((rows) => {
        if (current) {
          setData({ start, end: limit, rows: visibleRequests(rows.reverse()) })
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
  }, [revision, start, limit, invalid, zone])
  const ranges: [Range, string][] = [
    ['all', l('全部时间', 'All time')],
    ['today', l('今日', 'Today')],
    ['yesterday', l('昨日', 'Yesterday')],
    ['24h', l('近 24 小时', 'Last 24 hours')],
    ['week', l('近 7 天', 'Last 7 days')],
    ['fortnight', l('近 14 天', 'Last 14 days')],
    ['month', l('近 30 天', 'Last 30 days')],
    ['current', l('本月', 'This month')],
    ['custom', l('自定义', 'Custom')],
  ]
  const kinds: Record<Kind, string> = {
    chat: l('主对话', 'Chat'),
    summary: l('摘要', 'Summary'),
    plugin: l('插件', 'Plugin'),
    extensions: l('扩展分析', 'Extension analysis'),
    grouping: l('扩展分组', 'Extension groups'),
    scene: l('场景规划', 'Scene planning'),
    generate: l('脚本生成', 'Script generation'),
    modify: l('脚本修改', 'Script editing'),
    explain: l('脚本解释', 'Script explanation'),
    review: l('脚本审阅', 'Script review'),
    automation: l('自动化规划', 'Automation planning'),
    image: l('生图', 'Image'),
    test: l('模型测试', 'Model test'),
  }
  const loaded = data?.start === start && data.end === limit
  const all = loaded ? data.rows : empty
  const supplier = useMemo(() => apiSuppliers(), [])
  const filtered = useMemo(
    () =>
      all.filter(
        (r) =>
          (!provider || supplier(r) === provider) &&
          (!model || r.model === model) &&
          (!session || r.sessionId === session) &&
          (!kind || r.kind === kind)
      ),
    [all, provider, model, session, kind, supplier]
  )
  const rows = useMemo(
    () => (day ? filtered.filter((r) => dayKey(new Date(r.time)) === day) : filtered),
    [filtered, day]
  )
  const sums = useMemo(() => summarize(rows), [rows])
  const tools = useMemo(() => {
    const counts = new Map<string, number>()
    for (const row of rows) {
      for (const tool of row.tools) {
        counts.set(tool, (counts.get(tool) ?? 0) + 1)
      }
    }
    return [...counts].sort((a, b) => b[1] - a[1])
  }, [rows])
  const filterKey = JSON.stringify([range, from, to, provider, model, session, kind, day])
  const disabled = !rows.length || invalid || error
  const anchor = dayKey(new Date(Math.min(+now, end)))
  const localInput = (v: string, last = false) =>
    v && !v.includes('T') ? v + (last ? 'T23:59' : 'T00:00') : v
  return (
    <div className={s.usage}>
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
            download(
              'usage.csv',
              new Blob(['\uFEFF', reportCSV(rows, supplier, analytics)], { type: 'text/csv' })
            )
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
              new Blob(
                [
                  JSON.stringify(
                    {
                      summary: analytics
                        ? sums
                        : {
                            input: sums.input,
                            output: sums.output,
                            total: sums.total,
                            requests: sums.requests,
                            tools: sums.tools,
                            mcp: sums.mcp,
                            images: sums.images,
                            sessions: sums.sessions,
                            unknown: sums.unknown,
                            estimate: sums.estimate,
                          },
                      requests: !analytics
                        ? rows
                        : rows.map((r) => ({ ...r, ...breakdown(r), supplier: supplier(r) })),
                    },
                    null,
                    2
                  ),
                ],
                {
                  type: 'application/json',
                }
              )
            )
          }
        >
          {l('导出 JSON', 'Export JSON')}
        </Button>
      </div>

      <div className={s.filters}>
        <Select
          label={l('默认时间范围', 'Default date range')}
          all={false}
          value={range}
          values={ranges}
          set={(v) => {
            setDay('')
            void change({ range: v as Range })
          }}
        />
        <Select
          label={l('全部 API 提供商', 'All API providers')}
          values={distinct(all.map(supplier).concat(provider)).map((p) => [
            p,
            p === '?' ? l('未知供应商', 'Unknown provider') : p,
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
          values={Object.entries(kinds).filter(
            ([k]) => can('integration') || !isBrowserKind(k as Kind)
          )}
        />
      </div>

      {range === 'custom' && (
        <div className={css.filters}>
          <label>
            {l('起始时间', 'From')}
            <input
              type="datetime-local"
              value={localInput(from)}
              max={localInput(to, true)}
              onChange={(e) => {
                setDay('')
                void change({ from: e.target.value })
              }}
            />
          </label>
          <label>
            {l('截止时间', 'To')}
            <input
              type="datetime-local"
              value={localInput(to, true)}
              min={localInput(from)}
              onChange={(e) => {
                setDay('')
                void change({ to: e.target.value })
              }}
            />
          </label>
        </div>
      )}
      {invalid || error ? (
        <p role="alert">
          {invalid
            ? l('日期范围无效', 'Invalid date range')
            : l('读取统计失败', 'Could not load usage')}
        </p>
      ) : !loaded ? (
        <Empty>{l('加载中…', 'Loading…')}</Empty>
      ) : !analytics ? (
        <div className={s.panel}>
          <h3>
            {l('请求', 'Requests')} {rows.length} · {number(sums.total)} Tokens
          </h3>
          <p>
            {l('输入', 'Input')} {number(sums.input)} · {l('输出', 'Output')} {number(sums.output)}
          </p>
          <p>
            {l('工具调用', 'Tools')} {sums.tools} · MCP {sums.mcp} · {l('图片', 'Images')}{' '}
            {sums.images} · {l('活跃会话', 'Active chats')} {sums.sessions}
          </p>
          {sums.unknown > 0 && (
            <p>
              {sums.unknown} {l('条用量上报不完整', 'incomplete reports')}
            </p>
          )}
          <h3>{l('每日趋势', 'Daily trend')}</h3>
          {[
            ...rows.reduce((days, r) => {
              const d = dayKey(new Date(r.time))
              return days.set(d, (days.get(d) ?? 0) + (totalTokens(r) ?? 0))
            }, new Map<string, number>()),
          ].map(([date, n]) => (
            <p key={date}>
              {date} · {number(n)} Tokens
            </p>
          ))}
          <h3>{l('模型排行', 'Models')} · Tokens</h3>
          {[
            ...rows.reduce(
              (map, r) => map.set(r.model, (map.get(r.model) ?? 0) + (totalTokens(r) ?? 0)),
              new Map<string, number>()
            ),
          ]
            .sort((a, b) => b[1] - a[1])
            .map(([model, n]) => (
              <p key={model}>
                {model} · {number(n)}
              </p>
            ))}
          <h3>
            {l('提供商分布', 'Providers')} · {l('请求', 'Requests')}
          </h3>
          {[
            ...rows.reduce(
              (map, r) => map.set(supplier(r), (map.get(supplier(r)) ?? 0) + 1),
              new Map<string, number>()
            ),
          ].map(([name, n]) => (
            <p key={name}>
              {name} · {n}
            </p>
          ))}
          {tools.map(([name, n]) => (
            <p key={name}>
              {name} · {n}
            </p>
          ))}
          <h3>{l('请求日志', 'Requests')}</h3>
          {rows.map((r) => (
            <p key={r.id}>
              {new Date(r.time).toLocaleString()} · {r.model} · {kinds[r.kind]} · {r.status} ·{' '}
              {r.protocol} · {r.input ?? '—'} / {r.output ?? '—'} · {totalTokens(r) ?? '—'} Tokens ·{' '}
              {l('工具', 'Tools')} {r.tools.length} · MCP {r.mcp} · {l('图片', 'Images')} {r.images}
            </p>
          ))}
        </div>
      ) : (
        <>
          {day && (
            <button className={s.clear} onClick={() => setDay('')}>
              {day} · {l('清除日期筛选', 'Clear day filter')} ×
            </button>
          )}
          <div className={s.panel}>
            <Overview sums={sums} outputKnown={rows.some((r) => r.output !== undefined)} />
            <UsageHeatmap
              key={range + from + to + anchor}
              rows={filtered}
              anchor={anchor}
              selected={day}
              select={setDay}
            />
          </div>
          <div className={s.meta}>
            <span>{zone}</span>
            {sums.priced < sums.requests && (
              <span>
                {l('可估价', 'Priced')} {number(sums.priced)} / {number(sums.requests)}
              </span>
            )}
            {!!sums.unknown && (
              <span>
                {number(sums.unknown)} {l('条用量上报不完整', 'incomplete reports')}
              </span>
            )}
            <details>
              <summary>{l('统计说明', 'How usage is calculated')}</summary>
              <p>
                {l(
                  '仅汇总供应商上报的 Token。新增输入扣除缓存命中与写入，命中率仅对有命中上报的请求按总输入加权。缺少明细显示「—」。',
                  'Only reported tokens count. New input excludes cache reads and writes. Hit rate is weighted by input with cache reporting. Missing details show —.'
                )}
              </p>
              <p>
                {l(
                  '成本使用 models.dev 本地参考单价，按 1 美元 ≈ ¥',
                  'Local models.dev reference rates are converted at USD 1 ≈ ¥'
                )}
                {usdCny}
                {l(
                  ' 折算。未区分缓存的输入按普通输入估算。缺少价格或输入、输出的请求及图片费用不计入。',
                  '. Unspecified cache usage uses the input rate. Unpriced, incomplete and image requests are excluded.'
                )}
              </p>
              <p>
                {l(
                  '速度按输出量除以请求总秒数，首字从发送计至首个非空正文或思考片段。仅在本机记录，日期和显示列设置自动保存。',
                  'Speed is output per elapsed second. First token measures time to the first text or reasoning. Usage, date range and columns stay in this browser.'
                )}
              </p>
              {!!sums.estimate && (
                <p>
                  {l(
                    '上下文输入估算（不计入上报用量）',
                    'Estimated input (excluded from reported usage)'
                  )}{' '}
                  · {number(sums.estimate)} Tokens
                </p>
              )}
            </details>
          </div>
          <UsageTable
            rows={rows}
            supplier={supplier}
            title={title}
            kinds={kinds}
            filterKey={filterKey}
            zone={zone}
          />
          {!!tools.length && (
            <details>
              <summary>
                {l('工具调用次数', 'Tool calls')} · {number(sums.tools)}
              </summary>
              {tools.map(([name, n]) => (
                <p key={name}>
                  {name} · {number(n)}
                </p>
              ))}
            </details>
          )}
        </>
      )}
      <details>
        <summary>{l('补录历史用量', 'Import historical usage')}</summary>
        <p>
          {l(
            '仅补录首次启用前已完成、只有一次请求、无工具调用且有用量上报的回答。按回答创建时间归档，连接未知，重复补录会跳过已有记录。',
            'Only completed single-attempt replies with reported usage and no tools before first activation qualify. Uses reply creation time. Connection unknown. Duplicates are skipped.'
          )}
        </p>
        <Button size="s" variant="outlined" disabled={!logging} onClick={scan}>
          {scanning ? l('停止', 'Stop') : l('扫描本机会话', 'Scan local chats')}
        </Button>{' '}
        <small role="status">{progress}</small>
      </details>
    </div>
  )
}
