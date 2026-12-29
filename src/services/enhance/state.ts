import { create } from 'zustand'
import { pluginDB, transaction, type Installed } from '../plugins/db.js'
import { check } from '../plugins/schema.js'
import { enhanceId } from './release.js'
import type { Server } from './mcp.js'

export type Range =
  | 'today'
  | 'yesterday'
  | '24h'
  | 'week'
  | 'fortnight'
  | 'month'
  | 'current'
  | 'custom'
  | 'all'
export type Preferences = {
  groupBy?: 'time' | 'project'
  expandedProjects?: string[]
  search: string
  model: string
  mode: string
  from: string
  to: string
  sort: 'updatedAt' | 'createdAt'
  ascending: boolean
}
type Config = {
  servers: Server[]
  logging: boolean
  range: Range
  columns?: string[]
  from: string
  to: string
  filter: Preferences
}
export type Access = { item: Installed; current: () => boolean; controller: AbortController }
const defaults = (): Config => ({
  servers: [],
  logging: true,
  range: 'all',
  columns: undefined,
  from: '',
  to: '',
  filter: {
    search: '',
    model: '',
    mode: '',
    from: '',
    to: '',
    sort: 'updatedAt',
    ascending: false,
  },
})
type State = Config & { access?: Access; error: boolean; revision: number }
export const useEnhance = create<State>(() => ({ ...defaults(), error: false, revision: 0 }))
export const state = useEnhance.getState
// When a page is reloaded, the first send can race local grant lookup and the remote digest check.
const starting = new Set<Promise<void>>()
export function trackActivation(task: Promise<void>) {
  starting.add(task)
  const clear = () => starting.delete(task)
  void task.then(clear, clear)
}
export async function waitForActivation(signal: AbortSignal) {
  signal.throwIfAborted()
  if (!starting.size) {
    return
  }
  let stop = () => {}
  const cancelled = new Promise<void>((resolve) => {
    stop = resolve
    signal.addEventListener('abort', stop, { once: true })
  })
  try {
    while (starting.size) {
      await Promise.race([Promise.allSettled(starting), cancelled])
      signal.throwIfAborted()
    }
  } finally {
    signal.removeEventListener('abort', stop)
  }
}
export function revokeEnhance(id: string) {
  if (id !== enhanceId) {
    return
  }
  state().access?.controller.abort()
  useEnhance.setState({ ...defaults(), access: undefined, error: false })
}
export async function activate(access: Access) {
  const db = await pluginDB()
  const config = (await db.get('enhance', 'config')) as Config | undefined
  const current = () => !access.controller.signal.aborted && access.current()
  if (current() && (await db.get('enhance', 'historyBefore')) === undefined && current()) {
    await db.put('enhance', Date.now(), 'historyBefore')
  }
  if (current()) {
    useEnhance.setState({ ...defaults(), ...config, access, error: false })
  }
}
export function allowed(access = state().access) {
  return (
    !!access && access === state().access && access.current() && !access.controller.signal.aborted
  )
}
export function storageError() {
  useEnhance.setState({ error: true })
}
export function change(patch: Partial<Config>) {
  const access = state().access
  if (!allowed(access)) {
    return Promise.resolve(false)
  }
  const before = state()
  useEnhance.setState(patch)
  const { servers, logging, range, from, to, filter, columns } = state()
  const config: Config = { servers, logging, range, from, to, filter, columns }
  return transaction(async (tx) => {
    check(allowed(access), 'pluginStale')
    const store = tx.objectStore('enhance')
    await store.put(config, 'config')
    return true
  }).catch(() => {
    if (allowed(access)) {
      for (const key of Object.keys(patch) as (keyof Config)[]) {
        if (state()[key] === patch[key]) {
          useEnhance.setState({ [key]: before[key] })
        }
      }
      storageError()
    }
    return false
  })
}
