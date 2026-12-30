import { checkRelease } from '../enhance/release.js'
import type { EnhanceTab } from '../enhance/slash.js'
import { revokeEnhance } from '../enhance/state.js'
import { create } from 'zustand'
import { isPageCurrent } from '../pageOwnership.js'
import {
  approval,
  identity,
  pluginDB,
  transaction,
  type Installed,
  type Pending,
  type Transaction,
  type Shared,
} from './db.js'
import { configFor, configValue, validateManifest, type Config } from './contract.js'
import { check, PluginError } from './schema.js'
import { digest, download, publicUrl, script, scriptLimit, SourceUnavailable } from './network.js'
import { revokeInstances, Sandbox } from './sandbox.js'
import { listKey, matches, pendingKey, visiblePending } from './list.js'

export type Candidate = {
  item: Installed
  bytes: Uint8Array<ArrayBuffer>
  previous?: Installed
  pending?: Pending
}
export const usePlugins = create<{
  items: Installed[]
  pending: Pending[]
  updates: Installed[]
  page?: string
  initialTab?: EnhanceTab
  error?: boolean
  ready: boolean
}>(() => ({ items: [], pending: [], updates: [], ready: false }))
const checked = new Set<string>()
const checking = new Map<string, Promise<void>>()
const epochs = new Map<string, number>()
const epoch = (id: string) => epochs.get(id) ?? 0
export function invalidate(id: string) {
  epochs.set(id, epoch(id) + 1)
  checked.delete(id)
  revokeInstances(id)
  revokeEnhance(id)
  if (usePlugins.getState().page === id) {
    usePlugins.setState({ page: undefined })
  }
}
export const installed = (id: string) => usePlugins.getState().items.find((i) => i.id === id)
export function active(item: Installed) {
  return item.enabled && !item.blocked && item.approval === approval(item)
}
export function needsUpdate(item: Installed) {
  return item.blocked === 'pluginChanged' && item.source !== 'file'
}
function notifyUpdate(item: Installed) {
  const live = installed(item.id)
  const { updates } = usePlugins.getState()
  if (
    live?.enabled &&
    needsUpdate(live) &&
    live.generation === item.generation &&
    !updates.some((u) => u.id === item.id)
  ) {
    usePlugins.setState({ updates: [...updates, live] })
  }
}
export function dismissUpdate(item: Installed) {
  usePlugins.setState((s) => ({ updates: s.updates.filter((u) => u !== item) }))
}
export function lease(item: Installed) {
  const token = epoch(item.id)
  return () => {
    const live = installed(item.id)
    return (
      isPageCurrent() &&
      token === epoch(item.id) &&
      !!live &&
      active(live) &&
      live.approval === item.approval &&
      live.generation === item.generation
    )
  }
}
export function noConflict(item: Installed, items = usePlugins.getState().items) {
  for (const other of items) {
    if (other.id === item.id) {
      check(other.source === item.source, 'pluginConflict', other.name + ' · ' + other.source)
      continue
    }
    if (item.enabled && other.enabled) {
      for (const tool of other.manifest.tools) {
        check(
          !item.manifest.tools.some((t) => t.name === tool.name),
          'pluginConflict',
          tool.name + ' · ' + other.name
        )
      }
    }
  }
}
export async function reloadPlugins() {
  try {
    const db = await pluginDB()
    const tx = db.transaction(['installed', 'pending', 'sync'])
    const [items, reviews, list] = await Promise.all([
      tx.objectStore('installed').getAll(),
      tx.objectStore('pending').getAll(),
      tx.objectStore('sync').get(listKey),
      tx.done,
    ])
    const pending = visiblePending(reviews, (list as { device?: string } | undefined)?.device)
    const valid: Installed[] = []
    let error = false
    for (const item of items) {
      try {
        const manifest = validateManifest(item.manifest)
        checkRelease(item)
        check(
          item.id === manifest.id &&
            item.name === manifest.name &&
            item.version === manifest.version &&
            item.approval === approval(item)
        )
        if (item.enabled) {
          noConflict(item, valid)
        }
        valid.push({ ...item, config: configFor(manifest, item.config) })
      } catch {
        error = true
      }
    }
    for (const old of usePlugins.getState().items) {
      if (
        !valid.some(
          (m) => active(m) && m.approval === old.approval && m.generation === old.generation
        )
      ) {
        invalidate(old.id)
      }
    }
    const { updates: queued } = usePlugins.getState()
    const updates = queued.filter((u) =>
      valid.some(
        (i) => i.id === u.id && i.generation === u.generation && i.enabled && needsUpdate(i)
      )
    )
    usePlugins.setState({ items: valid, pending, updates, ready: true, error })
  } catch {
    for (const item of usePlugins.getState().items) {
      invalidate(item.id)
    }
    usePlugins.setState({ error: true, ready: true, items: [], pending: [], updates: [] })
  }
}
export async function initPlugins() {
  window.addEventListener('online', () => {
    checked.clear()
    void checkSources()
  })
  await reloadPlugins()
  // A previously blocked plugin cannot trigger another first-use check.
  for (const item of usePlugins.getState().items) {
    if (needsUpdate(item)) {
      notifyUpdate(item)
    }
  }
  void checkSources()
}
export async function probe(
  source: string,
  bytes: Uint8Array<ArrayBuffer>,
  expected?: Partial<Shared & { name: string }>,
  pending?: Pending,
  signal?: AbortSignal
): Promise<Candidate> {
  check(bytes.length <= scriptLimit, 'pluginProbe')
  const sha256 = await digest(bytes)
  // Direct installs, index checks and pending reviews also observe the remote bytes.
  // Pause the old grant even if the new descriptor is invalid or its ID has changed.
  const known =
    source === 'file' ? undefined : usePlugins.getState().items.find((i) => i.source === source)
  if (known && !known.blocked && known.sha256 !== sha256) {
    await mark(known, { blocked: 'pluginChanged', checked: Date.now(), offline: false })
  }
  check(!expected?.sha256 || expected.sha256.toLowerCase() === sha256, 'pluginHash')
  const box = new Sandbox('probe', '', signal)
  try {
    const manifest = await box.initialize(script(bytes))
    const { id, name, version } = manifest
    check(
      (!known || known.id === id) &&
        (!expected?.id || expected.id === id) &&
        (!expected?.name || expected.name === name) &&
        (!expected?.version || expected.version === version),
      'pluginInvalid'
    )
    const previous = installed(id)
    const item: Installed = {
      id,
      name,
      version,
      source,
      sha256,
      manifest,
      enabled: pending?.enabled ?? previous?.enabled ?? true,
      generation: pending?.generation ?? crypto.randomUUID(),
      approval: '',
      config: {},
      checked: Date.now(),
    }
    checkRelease(item)
    noConflict(item)
    item.approval = approval(item)
    return { item, bytes, previous, pending }
  } finally {
    box.destroy()
  }
}
export async function prepareInstall(
  input: File | string,
  expected?: Partial<Shared & { name: string }>,
  pending?: Pending,
  signal?: AbortSignal
) {
  if (typeof input !== 'string') {
    check(/\.js$/i.test(input.name) && input.size <= scriptLimit, 'pluginProbe')
    return probe('file', new Uint8Array(await input.arrayBuffer()), expected, undefined, signal)
  }
  const url = publicUrl(input, !expected && !pending)
  check(/\.js$/i.test(url.pathname) && !url.pathname.startsWith('/_hm/'), 'pluginURL')
  return probe(url.href, await download(url, scriptLimit, signal), expected, pending, signal)
}
type Change = 'install' | 'remove' | 'toggle'
let onChange: ((tx: Transaction, action: Change, item: Installed) => Promise<void>) | undefined
export function observeChanges(fn: typeof onChange) {
  onChange = fn
}
async function same(tx: Transaction, item: Installed) {
  const live = await tx.objectStore('installed').get(item.id)
  check(
    live && live.generation === item.generation && live.approval === item.approval,
    'pluginStale'
  )
  return live
}
export async function approve(candidate: Candidate) {
  const { item, bytes, previous, pending } = candidate
  checkRelease(item)
  check(item.approval === approval(item) && (await digest(bytes)) === item.sha256, 'pluginHash')
  if (previous) {
    invalidate(item.id)
  }
  await transaction(async (tx) => {
    const store = tx.objectStore('installed')
    if (previous) {
      const live = await same(tx, previous)
      // A remote switch or a new source check may have invalidated the open review.
      check(live.enabled === previous.enabled && live.blocked === previous.blocked, 'pluginStale')
    } else {
      check(!(await store.get(item.id)), 'pluginConflict')
    }
    noConflict(item, await store.getAll())
    const configs = tx.objectStore('config')
    const key = identity(item)
    item.config = configFor(item.manifest, await configs.get(key))
    if (pending) {
      check(
        JSON.stringify(await tx.objectStore('pending').get(pendingKey(pending))) ===
          JSON.stringify(pending),
        'pluginStale'
      )
    }
    await configs.put(item.config, key)
    await store.put(item, item.id)
    await tx.objectStore('code').put(bytes, item.id)
    const reviews = tx.objectStore('pending')
    if (pending) {
      await reviews.delete(pendingKey(pending))
    }
    if (matches(await reviews.get(key), item)) {
      await reviews.delete(key)
    }
    if (!pending || pending.imported) {
      await onChange?.(tx, 'install', item)
    }
  })
  checked.add(item.id)
  await reloadPlugins()
}
export async function toggle(item: Installed, enabled: boolean, remote = false) {
  invalidate(item.id)
  await transaction(async (tx) => {
    const live = await same(tx, item)
    live.enabled = enabled
    if (enabled) {
      noConflict(live, await tx.objectStore('installed').getAll())
    }
    await tx.objectStore('installed').put(live, item.id)
    if (!remote) {
      await onChange?.(tx, 'toggle', live)
    }
  })
  await reloadPlugins()
}
export async function uninstall(item: Installed, removeData: boolean, remote = false) {
  invalidate(item.id)
  await transaction(async (tx) => {
    await same(tx, item)
    await tx.objectStore('installed').delete(item.id)
    await tx.objectStore('code').delete(item.id)
    if (removeData) {
      await tx.objectStore('data').delete(identity(item))
      if (item.manifest.permissions.enhance) {
        await tx.objectStore('enhance').clear()
        await tx.objectStore('skills').clear()
        await tx.objectStore('requests').clear()
      }
    }
    if (!remote) {
      await onChange?.(tx, 'remove', item)
    }
  })
  await reloadPlugins()
}
export async function configure(item: Installed, key: string, value: Config[string]) {
  const field = item.manifest.config.find((f) => f.key === key)
  check(field && configValue(field, value))
  await transaction(async (tx) => {
    const live = await same(tx, item)
    live.config = configFor(live.manifest, { ...live.config, [key]: value })
    await tx.objectStore('config').put(live.config, identity(item))
    await tx.objectStore('installed').put(live, item.id)
  })
  await reloadPlugins()
}
async function mark(item: Installed, patch: Partial<Installed>, background = false) {
  const notify = await transaction(async (tx) => {
    const live = await same(tx, item)
    // A slow background response must never revoke a newly approved installation.
    if (patch.blocked) {
      invalidate(item.id)
    }
    await tx.objectStore('installed').put({ ...live, ...patch }, live.id)
    // A concurrent manual review may have already handled this change.
    return background && !live.blocked && patch.blocked === 'pluginChanged'
  })
  await reloadPlugins()
  if (notify) {
    notifyUpdate(item)
  }
}
async function remote(item: Installed, manual: boolean, signal?: AbortSignal) {
  let bytes: Uint8Array<ArrayBuffer>
  try {
    bytes = await download(publicUrl(item.source, true), scriptLimit, signal, manual ? 10000 : 3500)
  } catch (e) {
    if (signal?.aborted) {
      throw e
    }
    if (e instanceof PluginError && !(e instanceof SourceUnavailable)) {
      await mark(item, { blocked: 'pluginChanged' }, !manual)
      throw e
    }
    await mark(item, { offline: true })
    check(!manual, 'pluginDownload')
    return
  }
  const changed = (await digest(bytes)) !== item.sha256
  await mark(
    item,
    {
      checked: Date.now(),
      offline: false,
      ...(changed ? { blocked: 'pluginChanged' as const } : {}),
    },
    !manual
  )
  if (manual && (changed || item.blocked)) {
    return probe(item.source, bytes, { id: item.id }, undefined, signal)
  }
  return undefined
}
export function checkUpdate(item: Installed, signal?: AbortSignal) {
  return remote(item, true, signal)
}
// Check only the digest in the background. Probing runs the new registration
// script in a sandbox and still requires an explicit review action.
async function checkSources() {
  for (const item of usePlugins.getState().items) {
    const current = lease(item)
    if (item.source !== 'file' && current()) {
      // A failed check for one source must not prevent checks for the rest.
      await checkSource(item, current).catch(() => {})
    }
  }
}
export async function verifiedSource(
  item: Installed,
  current: () => boolean,
  signal: AbortSignal
): Promise<string> {
  check(current() && !signal.aborted, 'pluginStale')
  const bytes = await (await pluginDB()).get('code', item.id)
  if (!bytes || (await digest(bytes)) !== item.sha256) {
    await mark(item, { blocked: 'pluginHash' })
    check(false, 'pluginHash')
  }
  await checkSource(item, current, signal)
  check(current() && !signal.aborted, 'pluginStale')
  return script(bytes)
}
async function checkSource(item: Installed, current: () => boolean, signal?: AbortSignal) {
  if (item.source !== 'file' && !checked.has(item.id)) {
    const key = item.id + ':' + item.generation + ':' + epoch(item.id)
    if (!checking.has(key)) {
      checking.set(
        key,
        remote(item, false, signal)
          .then(() => {
            if (current()) {
              checked.add(item.id)
            }
          })
          .finally(() => checking.delete(key))
      )
    }
    try {
      await checking.get(key)
    } catch (error) {
      // The first visible card may have left the viewport during a shared check.
      if (
        !signal?.aborted &&
        current() &&
        error instanceof DOMException &&
        error.name === 'AbortError'
      ) {
        return checkSource(item, current, signal)
      }
      throw error
    }
  }
}
