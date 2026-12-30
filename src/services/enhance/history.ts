import { loadSession, loadSessionSummaries } from '../chat/db.js'
import type { AssistantMessage } from '../chat/types.js'
import { readRuntime } from '../harness/types.js'
import { pluginDB } from '../plugins/db.js'
import { digest } from '../plugins/network.js'
import { check } from '../plugins/schema.js'
import { allowed, state, useEnhance, writeEnhance, storageError } from './state.js'
import type { UsageRow } from './usage.js'

// prefix marks eligibility for continuation, even on a first reply. A continuation increments runtime.attempts.
// A reply snapshot describes only its last attempt. Never infer missing calls or tool rounds.
export function historicalRequest(message: AssistantMessage, before: number) {
  const rt = readRuntime(message.runtime)
  if (
    !rt ||
    rt.attempts !== 1 ||
    rt.toolRounds !== 0 ||
    message.status !== 'done' ||
    message.mode === 'image' ||
    message.pluginUsage?.calls ||
    message.blocks.some(
      (b) => b.type === 'tool_use' || b.type === 'server_tool_use' || b.type === 'tool_result'
    ) ||
    !Number.isSafeInteger(message.createdAt) ||
    message.createdAt <= 0 ||
    message.createdAt >= before ||
    (rt.reportedInput === undefined && rt.reportedOutput === undefined)
  ) {
    return
  }
  return {
    time: message.createdAt,
    kind: 'chat' as const,
    historical: true as const,
    model: rt.profile.request ?? rt.provider ?? '?',
    protocol: rt.profile.protocol,
    input: rt.reportedInput,
    output: rt.reportedOutput,
    images: 0,
    tools: [],
    mcp: 0,
    status: 'done' as const,
  }
}
export async function backfillUsage(signal: AbortSignal) {
  const access = state().access
  const verify = () => {
    signal.throwIfAborted()
    check(allowed(access) && state().logging, 'pluginStale')
  }
  verify()
  check(access, 'pluginStale')
  const db = await pluginDB()
  const before = await db.get('enhance', 'historyBefore')
  check(typeof before === 'number')
  let count = 0
  for (const { id: sessionId, createdAt } of await loadSessionSummaries()) {
    verify()
    if (createdAt >= before) {
      continue
    }
    const session = await loadSession(sessionId)
    if (!session) {
      continue
    }
    const rows: UsageRow[] = []
    for (const message of session.messages) {
      if (message.role !== 'assistant') {
        continue
      }
      const info = historicalRequest(message, before)
      if (!info) {
        continue
      }
      const id =
        'history-' +
        (await digest(new TextEncoder().encode(JSON.stringify([sessionId, message.id]))))
      rows.push({ ...info, id, sessionId })
    }
    if (!rows.length) {
      continue
    }
    await writeEnhance(
      access,
      async (tx) => {
        const store = tx.objectStore('requests')
        for (const row of rows) {
          verify()
          if (!(await store.getKey(row.id))) {
            await store.add(row, row.id)
            count++
          }
        }
        verify()
      },
      false
    ).catch((error) => {
      if (allowed(access)) {
        storageError(error)
      }
      throw error
    })
    useEnhance.setState((s) => ({ revision: s.revision + 1 }))
  }
  return count
}
