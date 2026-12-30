import { safeLabel } from '../harness/types.js'
import { allowed, can, state, storageError, useEnhance, writeEnhance } from './state.js'
import type { ResponseMetadata } from '../api/responseMetadata.js'
import type { ChatDelta } from '../api/openai.js'
import type { MessageStreamEvent } from '../api/types.js'
export * from './usageView.js'
import { isBrowserKind, type BrowserKind, type UsageContext, type UsageRow } from './usageView.js'
export function canRequest(kind: BrowserKind) {
  if (kind === 'automation') {
    return can('automation')
  }
  if (['extensions', 'grouping', 'scene'].includes(kind)) {
    return can('extensions')
  }
  return ['generate', 'modify', 'explain', 'review'].includes(kind) && can('scripts')
}
export function snapshot(row: UsageRow, m: ResponseMetadata) {
  // Provider frames are cumulative snapshots, and can report individual sides separately.
  for (const k of ['input', 'output', 'total', 'cacheRead', 'cacheWrite'] as const) {
    const n = m[k]
    if (n !== undefined && Number.isSafeInteger(n) && n >= 0) {
      row[k] = n
    }
  }
}
export function usageMeter(info: UsageContext, model: string, protocol: string, key: string) {
  const access = state().access
  if (
    !access ||
    !state().logging ||
    !allowed(access) ||
    (isBrowserKind(info.kind) && !can('integration', access))
  ) {
    return
  }
  const row: UsageRow = {
    id: crypto.randomUUID(),
    time: Date.now(),
    kind: info.kind,
    sessionId: info.sessionId,
    provider: can('provider', access) ? safeLabel(info.provider, key) : undefined,
    model: safeLabel(model, key) ?? '?',
    protocol,
    estimatedInput: info.estimatedInput,
    status: 'pending',
    images: 0,
    tools: [],
    mcp: 0,
  }
  let sent = false
  let started = 0
  const save = async () => {
    if (!sent || !allowed(access) || !state().logging) {
      return
    }
    try {
      await writeEnhance(
        access,
        async (tx) => {
          if (state().logging) {
            await tx.objectStore('requests').put(row, row.id)
          }
        },
        false
      )
      useEnhance.setState((s) => ({ revision: s.revision + 1 }))
    } catch (error) {
      if (allowed(access)) {
        storageError(error)
      }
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
      started = performance.now()
      void save()
    },
    httpStatus(status: number) {
      row.httpStatus = status
    },
    firstToken() {
      row.firstTokenMs ??= performance.now() - started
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
      row.durationMs = performance.now() - started
      row.status = status
      void save()
    },
  }
}
export type Meter = ReturnType<typeof usageMeter>
function hasContent(event: ChatDelta | MessageStreamEvent) {
  if (!('type' in event)) {
    return !!(event.text?.trim() || event.reasoning?.trim())
  }
  if (event.type === 'content_block_delta') {
    const d = event.delta
    return (
      (d.type === 'text_delta' && d.text.trim()) ||
      (d.type === 'thinking_delta' && d.thinking.trim())
    )
  }
  if (event.type === 'content_block_start') {
    const b = event.content_block
    return (b.type === 'text' && b.text.trim()) || (b.type === 'thinking' && b.thinking.trim())
  }
  return false
}
export async function* metered<T extends ChatDelta | MessageStreamEvent>(
  events: AsyncGenerator<T>,
  meter: Meter,
  signal?: AbortSignal
) {
  if (!meter) {
    return yield* events
  }
  let done = false
  let waiting = true
  try {
    for await (const event of events) {
      if (waiting && hasContent(event)) {
        meter.firstToken()
        waiting = false
      }
      yield event
    }
    done = true
  } finally {
    meter.finish(signal?.aborted ? 'stopped' : done ? 'done' : 'failed')
  }
}
export function visibleRequests(rows: UsageRow[]): UsageRow[] {
  if (!can('base')) {
    return []
  }
  const visible = can('integration') ? rows : rows.filter((r) => !isBrowserKind(r.kind))
  if (!can('analytics')) {
    return visible.map(
      ({
        id,
        time,
        kind,
        historical,
        model,
        protocol,
        sessionId,
        status,
        input,
        output,
        total,
        estimatedInput,
        tools,
        mcp,
        images,
      }) => ({
        id,
        time,
        kind,
        historical,
        model,
        protocol,
        provider: protocol,
        sessionId,
        status,
        input,
        output,
        total,
        estimatedInput,
        tools,
        mcp,
        images,
      })
    )
  }
  return can('provider') ? visible : visible.map((r) => ({ ...r, provider: r.protocol }))
}
