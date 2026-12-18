import { detectProtocols, imageModelFor } from '../connections.js'
import { hasSuccessfulCheck } from './detection.js'
import {
  MAX_DETECTION_CONCURRENCY,
  type Connection,
  type ModelCheck,
  type ModelProtocol,
} from '../settings.js'

export type DetectionPlan = { chat: string[]; image: string[]; retest?: boolean; skipped?: number }
export type DetectionProgress = {
  active: ReadonlyMap<string, ModelProtocol>
  completed: number
  total: number
  passed: number
}

export function pendingDetectionPlan(connection: Connection, plan: DetectionPlan) {
  const chat = plan.chat.filter((id) => !hasSuccessfulCheck(connection, id, false))
  const image = plan.image.filter((id) => !hasSuccessfulCheck(connection, id, true))
  return { chat, image, skipped: plan.chat.length + plan.image.length - chat.length - image.length }
}

export async function detectBatch(
  connection: Connection,
  plan: DetectionPlan,
  options: {
    concurrency: number
    signal: AbortSignal
    onResult: (checks: ModelCheck[]) => void
    onProgress?: (progress: DetectionProgress) => void
  }
) {
  const stop = new AbortController()
  const signal = AbortSignal.any([options.signal, stop.signal])
  const active = new Map<string, ModelProtocol>()
  const activePlan = plan.retest ? plan : pendingDetectionPlan(connection, plan)
  const total = activePlan.chat.length + activePlan.image.length
  let completed = 0
  let passed = 0
  let blocked: 'billing' | 'limited' | undefined
  const report = () => options.onProgress?.({ active: new Map(active), completed, total, passed })

  // A free worker takes the next model immediately, even if another model is still trying
  // alternate protocols. A single model never has multiple billable requests in flight.
  async function runGroup(ids: string[], image: boolean, limit: number) {
    let next = 0
    async function worker() {
      while (!signal.aborted && next < ids.length) {
        const id = ids[next++]
        // Never generate an image if the model type changed after confirmation.
        if (imageModelFor(connection, id) !== image) {
          continue
        }
        const checks = await detectProtocols(connection, id, signal, (protocol) => {
          active.set(id, protocol)
          report()
        })
        if (signal.aborted) {
          return
        }
        active.delete(id)
        completed++
        const status = checks.at(-1)?.status
        if (status === 'ok') {
          passed++
        }
        options.onResult(checks)
        if (status === 'billing' || status === 'limited') {
          blocked = status
          stop.abort()
          return
        }
        report()
      }
    }
    await Promise.all(Array.from({ length: Math.min(limit, ids.length) }, worker))
  }

  const limit = Number.isInteger(options.concurrency)
    ? Math.max(1, Math.min(MAX_DETECTION_CONCURRENCY, options.concurrency))
    : 1
  try {
    await runGroup(activePlan.chat, false, limit)
    if (!signal.aborted) {
      await runGroup(activePlan.image, true, 1)
    }
  } catch (error) {
    if (!signal.aborted) {
      stop.abort()
      throw error
    }
  }
  return { completed, passed, total, blocked }
}
