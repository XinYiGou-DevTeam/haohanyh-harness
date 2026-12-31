import { translateCurrentMessage } from '../../i18n/messages.js'
import { preparePage, pageKeys } from '../enhance/pageArtifact.js'
import { releases } from '../enhance/versions.js'
import { checkRelease, enhanceId, enhanceSource } from '../enhance/release.js'
import type { EnhanceTab } from '../enhance/slash.js'
import { revokeEnhance, readSnapshots } from '../enhance/state.js'
import { create } from 'zustand'
import { isPageCurrent } from '../pageOwnership.js'
import { readStorage, writeStorage } from '../storage.js'
import {
  checkEnhanceData,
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
import { digest, download, publicUrl, script, scriptLimit } from './network.js'
import { availableUpdate, meetsMinimum, compareVersions } from './version.js'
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
  expandId?: string
  initialTab?: EnhanceTab
  error?: boolean
  issue?: string
  ready: boolean
}>(() => ({ items: [], pending: [], updates: [], ready: false }))
const today = () => new Date().toDateString()
const checked = new Map<string, string>()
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
export function blocked(item: Installed) {
  // A legacy pluginChanged record only meant the remote bytes changed.
  return item.blocked === 'pluginHash' || !!item.update?.required
}
export function active(item: Installed) {
  return item.enabled && !blocked(item) && item.approval === approval(item)
}
export function needsUpdate(item: Installed) {
  return item.source !== 'file' && (item.blocked === 'pluginChanged' || !!item.update)
}
// A mandatory notice must neither be suppressed by nor reset today's ordinary reminder.
function reminderKey(item: Installed) {
  return (item.update?.required ? 'plugin-required:' : 'plugin-reminder:') + item.id
}
function reminder(item: Installed) {
  return [item.generation, today(), item.update?.required ?? ''].join(':')
}
export function noteUpdateShown(item: Installed) {
  writeStorage(reminderKey(item), reminder(item))
}
function notifyUpdate(item: Installed) {
  const live = installed(item.id)
  const { updates } = usePlugins.getState()
  if (
    live?.enabled &&
    needsUpdate(live) &&
    live.blocked !== 'pluginHash' &&
    live.generation === item.generation &&
    readStorage(reminderKey(live)) !== reminder(live) &&
    !updates.some((u) => u.id === item.id)
  ) {
    usePlugins.setState({ updates: [...updates, live] })
  }
}
export function dismissUpdate(item: Installed) {
  usePlugins.setState((s) => ({
    updates: s.updates.filter((u) => u.generation !== item.generation || u.id !== item.id),
  }))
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
export function noConflict(
  item: Installed,
  items = usePlugins.getState().items,
  switchReviewed = false
) {
  for (const other of items) {
    if (other.id === item.id) {
      if (switchReviewed && item.id === enhanceId && other.source !== item.source) {
        checkRelease(item)
        checkRelease(other)
        continue
      }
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
    let issue: string | undefined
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
      } catch (e) {
        if (item.id === enhanceId && e instanceof PluginError) {
          issue = e.message
        }
        error = true
      }
    }
    for (const old of usePlugins.getState().items) {
      if (
        active(old) &&
        !valid.some(
          (m) => active(m) && m.approval === old.approval && m.generation === old.generation
        )
      ) {
        invalidate(old.id)
      }
    }
    const { updates: queued } = usePlugins.getState()
    const updates = queued.flatMap((u) =>
      valid.filter(
        (i) =>
          i.id === u.id &&
          i.generation === u.generation &&
          i.enabled &&
          i.blocked !== 'pluginHash' &&
          needsUpdate(i)
      )
    )
    usePlugins.setState({ items: valid, pending, updates, ready: true, error, issue })
  } catch (error) {
    const issue =
      error instanceof DOMException && error.name === 'VersionError'
        ? translateCurrentMessage('enhanceSchema')
        : undefined
    for (const item of usePlugins.getState().items) {
      invalidate(item.id)
    }
    usePlugins.setState({ error: true, issue, ready: true, items: [], pending: [], updates: [] })
  }
}
export async function initPlugins() {
  window.addEventListener('online', refreshSources)
  window.addEventListener('focus', () => void checkSources())
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      void checkSources()
    }
  })
  await reloadPlugins()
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
  const known =
    source === 'file' ? undefined : usePlugins.getState().items.find((i) => i.source === source)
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
    let previous = installed(id)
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
      ...(id === enhanceId && source === enhanceSource ? { marketVersion: version } : {}),
    }
    checkRelease(item)
    check(source !== enhanceSource || item.id === enhanceId, 'enhanceVersion')
    if (id === enhanceId) {
      await transaction(async (tx) => {
        await checkEnhanceData(tx, version)
        await readSnapshots(tx)
      })
      await preparePage(item, signal)
    }
    noConflict(item, undefined, true)
    // A direct link, catalog entry or pending review can also reveal an update.
    if (known) {
      const update =
        known.sha256 !== sha256 ? availableUpdate(known.version, sha256, manifest) : undefined
      await mark(known, {
        update,
        checked: Date.now(),
        offline: false,
        ...(id === enhanceId ? { marketVersion: version } : {}),
      })
      previous = installed(id)
      check(
        previous && previous.generation === known.generation && previous.enabled === known.enabled,
        'pluginStale'
      )
      if (needsUpdate(previous)) {
        noteUpdateShown(previous)
      }
    }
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
export function reviewRisks({ item, previous }: Candidate) {
  return {
    downgrade:
      !!previous && item.id === enhanceId && compareVersions(item.version, previous.version) === -1,
    sourceChange: !!previous && item.id === enhanceId && item.source !== previous.source,
  }
}
export async function approve(
  candidate: Candidate,
  consent: Partial<ReturnType<typeof reviewRisks>> = {}
) {
  const { item, bytes, previous, pending } = candidate
  checkRelease(item)
  const risks = reviewRisks(candidate)
  check(!risks.downgrade || consent.downgrade === true, 'enhanceDowngrade')
  check(!risks.sourceChange || consent.sourceChange === true, 'enhanceSwitch')
  check(item.manifest.id === item.id && item.manifest.version === item.version, 'pluginInvalid')
  check(item.approval === approval(item) && (await digest(bytes)) === item.sha256, 'pluginHash')
  const page = item.id === enhanceId ? await preparePage(item) : undefined
  await transaction(async (tx) => {
    const store = tx.objectStore('installed')
    if (item.id === enhanceId) {
      await checkEnhanceData(tx, item.version)
      await readSnapshots(tx)
    }
    if (previous) {
      const live = await same(tx, previous)
      // A remote switch or a new source check may have invalidated the open review.
      check(
        live.id === item.id &&
          live.source === previous.source &&
          live.version === previous.version &&
          live.enabled === previous.enabled &&
          live.blocked === previous.blocked &&
          live.update?.sha256 === previous.update?.sha256,
        'pluginStale'
      )
    } else {
      check(!(await store.get(item.id)), 'pluginConflict')
    }
    noConflict(item, await store.getAll(), !!consent.sourceChange)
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
    if (page) {
      await tx.objectStore('code').put(page.bytes, page.key)
    }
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
  // Only a committed replacement should close the previous instance.
  await reloadPlugins()
  checked.set(item.id, today())
}
export async function toggle(item: Installed, enabled: boolean, remote = false) {
  await transaction(async (tx) => {
    const live = await same(tx, item)
    if (enabled && live.id === enhanceId) {
      await checkEnhanceData(tx, live.version)
    }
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
  if (enabled) {
    void checkSources()
  }
}
export async function uninstall(item: Installed, removeData: boolean, remote = false) {
  await transaction(async (tx) => {
    await same(tx, item)
    if (item.id === enhanceId && removeData) {
      await checkEnhanceData(tx, item.version)
      await readSnapshots(tx)
    }
    await tx.objectStore('installed').delete(item.id)
    await tx.objectStore('code').delete(item.id)
    if (removeData) {
      await tx.objectStore('data').delete(identity(item))
      if (item.manifest.permissions.enhance) {
        for (const key of pageKeys) {
          await tx.objectStore('code').delete(key)
        }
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
type SourcePatch =
  | Pick<Installed, 'checked' | 'offline' | 'update' | 'marketVersion'>
  | { blocked: 'pluginHash' }
async function mark(item: Installed, patch: SourcePatch, background = false) {
  await transaction(async (tx) => {
    const live = await same(tx, item)
    // A slow background check must not supersede a more recent manual review.
    if (background && live.update?.sha256 !== item.update?.sha256) {
      return
    }
    const next = { ...live, ...patch }
    if ('update' in patch && next.blocked === 'pluginChanged') {
      delete next.blocked
    }
    await tx.objectStore('installed').put(next, live.id)
  })
  await reloadPlugins()
  if (background) {
    notifyUpdate(item)
  }
}

async function readUpdate(item: Installed, bytes: Uint8Array, sha256: string) {
  let release
  try {
    const { releaseInfo } = await import('./releaseInfo.js')
    release = releaseInfo(bytes, item.id)
  } catch {
    // The source may be temporarily invalid or use a dynamic registration.
  }
  if (!release || (release.minVersion && !meetsMinimum(release.version, release.minVersion))) {
    // Unrecognized content cannot set or withdraw a known minimum.
    return item.update?.required ? item.update : availableUpdate(item.version, sha256)
  }
  try {
    checkRelease({
      ...item,
      version: release.version,
      sha256,
      manifest: { ...item.manifest, version: release.version, enhancePage: release.enhancePage },
    })
  } catch {
    // An unpinned release can be announced but cannot impose a minimum on Enhance.
    return item.update?.required
      ? item.update
      : availableUpdate(item.version, sha256, { version: release.version })
  }
  return availableUpdate(item.version, sha256, release)
}
async function remote(item: Installed, manual: boolean, signal?: AbortSignal) {
  let bytes: Uint8Array<ArrayBuffer>
  try {
    bytes = await download(publicUrl(item.source, true), scriptLimit, signal, manual ? 10000 : 3500)
  } catch (e) {
    if (signal?.aborted) {
      throw e
    }
    await mark(item, { offline: true }, !manual)
    if (manual && e instanceof PluginError) {
      throw e
    }
    check(!manual, 'pluginDownload')
    return
  }
  const sha256 = await digest(bytes)
  const changed = sha256 !== item.sha256
  const update = changed ? await readUpdate(item, bytes, sha256) : undefined
  signal?.throwIfAborted()
  if (manual && (update || item.blocked === 'pluginHash')) {
    return probe(item.source, bytes, { id: item.id }, undefined, signal)
  }
  await mark(
    item,
    {
      checked: Date.now(),
      offline: false,
      update,
      ...(item.id === enhanceId
        ? {
            marketVersion: changed
              ? releases.find((r) => r.sha256 === sha256)?.version
              : item.version,
          }
        : {}),
    },
    !manual
  )
  return undefined
}
export function checkUpdate(item: Installed, signal?: AbortSignal) {
  return remote(item, true, signal)
}
export function refreshSources() {
  checked.clear()
  return checkSources()
}
async function checkSources() {
  for (const item of usePlugins.getState().items) {
    // Keep checking a paused version so a withdrawn minimum can restore it.
    const current = () => {
      const live = installed(item.id)
      return (
        isPageCurrent() &&
        !!live?.enabled &&
        live.generation === item.generation &&
        live.blocked !== 'pluginHash'
      )
    }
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
  checkRelease(item)
  await checkSource(item, current, signal)
  check(current() && !signal.aborted, 'pluginStale')
  return script(bytes)
}
async function checkSource(item: Installed, current: () => boolean, signal?: AbortSignal) {
  if (item.source !== 'file' && checked.get(item.id) !== today()) {
    const key = item.id + ':' + item.generation + ':' + epoch(item.id)
    if (!checking.has(key)) {
      checking.set(
        key,
        remote(item, false, signal)
          .then(() => {
            if (current()) {
              checked.set(item.id, today())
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
