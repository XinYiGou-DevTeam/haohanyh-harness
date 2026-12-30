import { estimateCny } from './pricing.js'
export type BrowserKind =
  | 'extensions'
  | 'grouping'
  | 'scene'
  | 'generate'
  | 'modify'
  | 'explain'
  | 'review'
  | 'automation'
export type Kind = BrowserKind | 'chat' | 'summary' | 'plugin' | 'image' | 'test'
export const isBrowserKind = (kind: Kind): kind is BrowserKind =>
  !['chat', 'summary', 'plugin', 'image', 'test'].includes(kind)
export type UsageContext = {
  kind: Kind
  sessionId?: string
  provider?: string
  estimatedInput?: number
}
export type UsageRow = UsageContext & {
  historical?: true
  id: string
  time: number
  model: string
  protocol: string
  input?: number
  output?: number
  total?: number
  cacheRead?: number
  cacheWrite?: number
  durationMs?: number
  firstTokenMs?: number
  httpStatus?: number
  images: number
  tools: string[]
  mcp: number
  status: 'pending' | 'done' | 'failed' | 'stopped'
}
export const totalTokens = (r: UsageRow) =>
  r.total ?? (r.input !== undefined && r.output !== undefined ? r.input + r.output : undefined)
export const reportedTokens = (r: UsageRow) => totalTokens(r) ?? r.input ?? r.output

// Old snapshots only have inclusive input. Never label it as uncached input.
export function breakdown(r: UsageRow) {
  const cached = (r.cacheRead ?? 0) + (r.cacheWrite ?? 0)
  const valid = r.input === undefined || cached <= r.input
  const cacheRead = valid ? r.cacheRead : undefined
  const cacheWrite = valid ? r.cacheWrite : undefined
  const newInput =
    r.input !== undefined && (cacheRead !== undefined || cacheWrite !== undefined || r.input === 0)
      ? r.input - cached
      : undefined
  const hitRate = cacheRead !== undefined && r.input ? cacheRead / r.input : undefined
  const tokensPerSecond =
    r.output && r.durationMs && r.kind !== 'image' ? (r.output * 1000) / r.durationMs : undefined
  return { newInput, cacheRead, cacheWrite, hitRate, tokensPerSecond, estimatedCny: estimateCny(r) }
}
export function summarize(rows: UsageRow[]) {
  let input = 0,
    output = 0,
    total = 0,
    unknown = 0,
    tools = 0,
    mcp = 0,
    images = 0,
    estimate = 0
  let newInput: number | undefined, cacheRead: number | undefined, cacheWrite: number | undefined
  let hitInput = 0,
    hits = 0,
    estimatedCny = 0,
    priced = 0,
    reported = 0
  const sessions = new Set<string>()
  for (const row of rows) {
    input += row.input ?? 0
    output += row.output ?? 0
    const tokens = reportedTokens(row)
    if (tokens !== undefined) {
      reported++
      total += tokens
    }
    const parts = breakdown(row)
    if (parts.newInput !== undefined) {
      newInput = (newInput ?? 0) + parts.newInput
    }
    if (parts.cacheWrite !== undefined) {
      cacheWrite = (cacheWrite ?? 0) + parts.cacheWrite
    }
    if (parts.cacheRead !== undefined) {
      cacheRead = (cacheRead ?? 0) + parts.cacheRead
      if (row.input) {
        hits += parts.cacheRead
        hitInput += row.input
      }
    }
    if (parts.estimatedCny !== undefined) {
      priced++
      estimatedCny += parts.estimatedCny
    }
    if (row.input === undefined || row.output === undefined) {
      unknown++
    }
    estimate += row.estimatedInput ?? 0
    if (row.sessionId) {
      sessions.add(row.sessionId)
    }
    tools += row.tools.length
    mcp += row.mcp
    images += row.images
  }
  return {
    requests: rows.length,
    input,
    newInput,
    cacheRead,
    cacheWrite,
    hitRate: hitInput ? hits / hitInput : undefined,
    estimatedCny: priced ? estimatedCny : undefined,
    priced,
    reported,
    output,
    total,
    tools,
    mcp,
    images,
    sessions: sessions.size,
    unknown,
    estimate,
  }
}
export function dayKey(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}
export function reportCSV(
  rows: UsageRow[],
  supplier?: (row: UsageRow) => string,
  analytics = true
) {
  const keys = analytics
    ? ([
        'time',
        'kind',
        'historical',
        'provider',
        'supplier',
        'model',
        'protocol',
        'sessionId',
        'status',
        'httpStatus',
        'input',
        'newInput',
        'cacheWrite',
        'cacheRead',
        'hitRate',
        'output',
        'total',
        'estimatedCny',
        'durationMs',
        'firstTokenMs',
        'tokensPerSecond',
        'estimatedInput',
        'tools',
        'mcp',
        'images',
      ] as const)
    : ([
        'time',
        'kind',
        'historical',
        'provider',
        'model',
        'protocol',
        'sessionId',
        'status',
        'input',
        'output',
        'total',
        'estimatedInput',
        'tools',
        'mcp',
        'images',
      ] as const)
  const quote = (value: unknown) =>
    '"' +
    String(value ?? '')
      .replace(/^[=+@-]/, "'$&")
      .replaceAll('"', '""') +
    '"'
  return [
    keys.join(','),
    ...rows.map((r) => {
      const data = {
        ...r,
        ...breakdown(r),
        supplier: supplier?.(r),
        time: new Date(r.time).toISOString(),
        total: totalTokens(r),
      }
      return keys.map((k) => quote(data[k])).join(',')
    }),
  ].join('\r\n')
}
