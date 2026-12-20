import { create } from 'zustand'
import { applyDetection, withDetection } from '../connections.js'
import { scopedKey, useSettings, type Connection } from '../settings.js'
import { detectBatch, type DetectionPlan, type DetectionProgress } from './protocolBatch.js'

// A provider being edited can have a new candidate ID. Keep the job under the
// original provider so it remains reachable after the editor unmounts.
export const newProvider = Symbol('new provider')
type Owner = string | typeof newProvider
export type DetectionEditor = {
  owner: Owner
  draft: Connection
  key: string
  alias: string
  preview?: Connection
}

export type DetectionJob = {
  editor?: DetectionEditor
  draft?: Connection
  controller?: AbortController
  progress?: DetectionProgress
  result?: Awaited<ReturnType<typeof detectBatch>>
  failed?: boolean
}

// Only the current page keeps these jobs. Closing a dialog only unsubscribes it.
const useJobs = create<{ jobs: Map<Owner, DetectionJob> }>(() => ({ jobs: new Map() }))
export const useDetectionJob = (owner: Owner) => useJobs((state) => state.jobs.get(owner))

function setJob(owner: Owner, job?: DetectionJob) {
  const jobs = new Map(useJobs.getState().jobs)
  if (job) {
    jobs.set(owner, job)
  } else {
    jobs.delete(owner)
  }
  useJobs.setState({ jobs })
}

export function dismissDetection(owner: Owner) {
  const job = useJobs.getState().jobs.get(owner)
  if (job && !job.controller) {
    setJob(owner, undefined)
  }
}

export function updateDetectionDraft(owner: Owner, draft: Connection) {
  const job = useJobs.getState().jobs.get(owner)
  if (job?.draft && !job.controller) {
    setJob(owner, { ...job, draft })
  }
}

export async function startDetection(
  connection: Connection,
  plan: DetectionPlan,
  concurrency: number,
  selection?: { editor?: DetectionEditor }
) {
  const owner = selection?.editor?.owner ?? connection.id
  const current = useJobs.getState().jobs.get(owner)
  if (current?.controller || (current?.draft && !selection)) {
    return
  }
  const controller = new AbortController()
  let draft = selection && connection
  const editor = selection?.editor
  const publish = (state: DetectionJob) => {
    if (useJobs.getState().jobs.get(owner)?.controller === controller) {
      setJob(owner, { editor, draft, ...state })
    }
  }
  setJob(owner, { editor, draft, controller })
  try {
    const result = await detectBatch(connection, plan, {
      concurrency,
      signal: controller.signal,
      onProgress: (progress) => publish({ controller, progress }),
      onResult: (checks) => {
        if (draft) {
          draft = withDetection(draft, checks)
        } else {
          applyDetection(connection, checks)
        }
      },
    })
    publish({ result })
  } catch {
    publish({ failed: true })
  }
}

// Drop the in-memory draft and stop using credentials when a provider goes
// away, changes identity or the key vault locks. Ordinary check updates are safe.
useSettings.subscribe((state, previous) => {
  if (state.connections === previous.connections && state.lockedKeyIds === previous.lockedKeyIds) {
    return
  }
  for (const [owner, job] of useJobs.getState().jobs) {
    const before = previous.connections.find((c) => c.id === owner)
    const after = state.connections.find((c) => c.id === owner)
    if (
      (state.lockedKeyIds && !after?.managed) ||
      (before &&
        (!after || before.key !== after.key || scopedKey(before, '') !== scopedKey(after, '')))
    ) {
      job.controller?.abort()
      setJob(owner, undefined)
    }
  }
})
