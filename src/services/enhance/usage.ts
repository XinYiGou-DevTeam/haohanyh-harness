import { safeLabel } from '../harness/types.js'
import { pluginDB } from '../plugins/db.js'
import { allowed, state, storageError, useEnhance } from './state.js'
import type { ResponseMetadata } from '../api/responseMetadata.js'

export type Kind = 'chat' | 'summary' | 'plugin' | 'image' | 'test'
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
  images: number
  tools: string[]
  mcp: number
  status: 'pending' | 'done' | 'failed' | 'stopped'
}
export function snapshot(row: UsageRow, m: ResponseMetadata) {
  // Provider frames are cumulative snapshots, and can report individual sides separately.
  for (const k of ['input', 'output', 'total'] as const) {
    const n = m[k]
    if (n !== undefined && Number.isSafeInteger(n) && n >= 0) {
      row[k] = n
    }
  }
}
export const totalTokens = (r: UsageRow) =>
  r.total ?? (r.input !== undefined && r.output !== undefined ? r.input + r.output : undefined)
export function summarize(rows: UsageRow[]) {
  let input = 0,
    output = 0,
    total = 0,
    unknown = 0,
    tools = 0,
    mcp = 0,
    images = 0,
    estimate = 0
  const sessions = new Set<string>()
  for (const row of rows) {
    input += row.input ?? 0
    output += row.output ?? 0
    total += totalTokens(row) ?? (row.input ?? 0) + (row.output ?? 0)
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
export function usageMeter(info: UsageContext, model: string, protocol: string, key: string) {
  const access = state().access
  if (!access || !state().logging || !allowed(access)) {
    return
  }
  const row: UsageRow = {
    id: crypto.randomUUID(),
    time: Date.now(),
    kind: info.kind,
    sessionId: info.sessionId,
    provider: safeLabel(info.provider, key),
    model: safeLabel(model, key) ?? '?',
    protocol,
    estimatedInput: info.estimatedInput,
    status: 'pending',
    images: 0,
    tools: [],
    mcp: 0,
  }
  let sent = false
  const save = async () => {
    if (!sent || !allowed(access) || !state().logging) {
      return
    }
    try {
      const db = await pluginDB()
      if (!allowed(access) || !state().logging) {
        return
      }
      await db.put('requests', row, row.id)
      useEnhance.setState((s) => ({ revision: s.revision + 1 }))
    } catch {
      storageError()
    }
  }
  const recordTool = (name: string, mcp = false) => {
    row.tools.push(safeLabel(name, key) ?? '?')
    if (mcp) {
      row.mcp++
    }
    void save()
  }
  const hosted = new Set<string>()
  return {
    start() {
      sent = true
      row.time = Date.now()
      void save()
    },
    metadata(m: ResponseMetadata) {
      snapshot(row, m)
    },
    images(n: number) {
      row.images = n
    },
    recordTool,
    hosted(id: string, name: string) {
      if (!hosted.has(id)) {
        hosted.add(id)
        recordTool(name)
      }
    },
    finish(status: UsageRow['status']) {
      row.status = status
      void save()
    },
  }
}
export type Meter = ReturnType<typeof usageMeter>
export async function* metered<T>(events: AsyncGenerator<T>, meter: Meter, signal?: AbortSignal) {
  let done = false
  try {
    yield* events
    done = true
  } finally {
    meter?.finish(signal?.aborted ? 'stopped' : done ? 'done' : 'failed')
  }
}
export function dayKey(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}
export function reportCSV(rows: UsageRow[]) {
  const keys = [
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
  ] as const
  const quote = (value: unknown) =>
    '"' +
    String(value ?? '')
      .replace(/^[=+@-]/, "'$&")
      .replaceAll('"', '""') +
    '"'
  return [
    keys.join(','),
    ...rows.map((r) =>
      keys
        .map((k) =>
          quote(
            k === 'time' ? new Date(r.time).toISOString() : k === 'total' ? totalTokens(r) : r[k]
          )
        )
        .join(',')
    ),
  ].join('\r\n')
}
