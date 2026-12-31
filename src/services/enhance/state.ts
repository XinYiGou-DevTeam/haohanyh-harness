import { library as browserDefaults, type Library as BrowserLibrary } from './browser/library.js'
import { create } from 'zustand'
import { checkEnhanceWriter, transaction, type Transaction, type Installed } from '../plugins/db.js'
import { check, PluginError } from '../plugins/schema.js'
import { checkRelease } from './release.js'
import { dataVersion, enhanceId, supports, type Capability } from './versions.js'
import { normalizeSlash, skillsEnabled, type SlashPreferences } from './slash.js'
import type { Library } from '../harness/skills.js'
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
export type Config = {
  slash: SlashPreferences
  servers: Server[]
  logging: boolean
  range: Range
  columns?: string[]
  from: string
  to: string
  filter: Preferences
}
export type Access = {
  item: Installed
  current: () => boolean
  controller: AbortController
  pageVersion?: string
  revision?: number
}
const defaults = (): Config & Library & { browser: BrowserLibrary } => ({
  browser: browserDefaults(),
  slash: normalizeSlash(),
  skills: [],
  selected: {},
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
export type State = Config &
  Library & {
    browser: BrowserLibrary
    access?: Access
    error: boolean
    reason?: string
    revision: number
  }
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
  useEnhance.setState({ ...defaults(), access: undefined, error: false, reason: undefined })
}
export function validSelections({ skills, selected }: Library) {
  const enabled = new Set(skills.filter((s) => s.enabled).map((s) => s.id))
  return Object.fromEntries(
    Object.entries(selected).flatMap(([key, ids]) => {
      const valid = [...new Set(ids)].filter((id) => enabled.has(id))
      return valid.length ? [[key, valid] as const] : []
    })
  )
}
// Legacy stores may contain only the fields that were present at the time of the last edit.
// Reject unknown shapes for fields we would modify, but keep additional fields in IndexedDB.
function validateSnapshots(config?: Config, library?: Library, browser?: BrowserLibrary) {
  const object = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v)
  check(
    config === undefined ||
      (object(config) &&
        (config.servers === undefined || Array.isArray(config.servers)) &&
        (config.slash === undefined || object(config.slash)) &&
        (config.filter === undefined || object(config.filter))),
    'enhanceSchema'
  )
  check(
    library === undefined ||
      (object(library) &&
        Array.isArray(library.skills) &&
        object(library.selected) &&
        Object.values(library.selected).every((ids) => Array.isArray(ids))),
    'enhanceSchema'
  )
  if (browser !== undefined) {
    check(object(browser), 'enhanceSchema')
    const known = browserDefaults()
    for (const key of Object.keys(known) as (keyof BrowserLibrary)[]) {
      const value = browser[key]
      if (value === undefined) {
        continue
      }
      const expected = known[key]
      check(
        Array.isArray(expected)
          ? Array.isArray(value)
          : typeof expected === 'object'
            ? object(value)
            : typeof expected === typeof value,
        'enhanceSchema'
      )
    }
  }
}
export async function readSnapshots(tx: Transaction) {
  const store = tx.objectStore('enhance')
  const [config, library, browser, before, revision] = await Promise.all([
    store.get('config') as Promise<Config | undefined>,
    tx.objectStore('skills').get('config') as Promise<Library | undefined>,
    store.get('browser') as Promise<BrowserLibrary | undefined>,
    store.get('historyBefore'),
    store.get('revision'),
  ])
  check(
    revision === undefined ||
      (typeof revision === 'number' && Number.isSafeInteger(revision) && revision >= 0),
    'enhanceSchema'
  )
  validateSnapshots(config, library, browser)
  return { config, library, browser, before, revision }
}
export async function activate(access: Access) {
  const { item } = access
  checkRelease(item)
  check(
    item.id === enhanceId && item.manifest.id === item.id && item.manifest.version === item.version,
    'enhanceVersion'
  )
  const current = () => !access.controller.signal.aborted && access.current()
  if (!current()) {
    return
  }
  const { config, library, browser, revision } = await transaction(async (tx) => {
    const marker = await checkEnhanceWriter(tx, item)
    const { config, library, browser, before, revision } = await readSnapshots(tx)
    const store = tx.objectStore('enhance')
    if (!current()) {
      return { config, library, browser, revision: 0 }
    }

    if (marker === undefined) {
      await store.add(dataVersion, 'schemaVersion')
    }
    if (before === undefined) {
      await store.add(Date.now(), 'historyBefore')
    }
    return { config, library, browser, revision: revision ?? 0 }
  })
  if (current()) {
    access.revision = revision
    const visible = browserDefaults()
    for (const key of Object.keys(visible) as (keyof BrowserLibrary)[]) {
      if (browser && Object.hasOwn(browser, key) && supports(item.version, browserFields[key])) {
        Object.assign(visible, { [key]: browser[key] })
      }
    }
    const slash = normalizeSlash(config?.slash)
    for (const name of ['extensions', 'scripts'] as const) {
      if (!supports(item.version, 'integration')) {
        slash[name] = false
      }
    }
    const settings = defaults()
    for (const key of ['servers', 'logging', 'range', 'columns', 'from', 'to', 'filter'] as const) {
      if (config && Object.hasOwn(config, key)) {
        Object.assign(settings, { [key]: config[key] })
      }
    }
    settings.filter = { ...defaults().filter, ...config?.filter }
    useEnhance.setState({
      ...settings,
      revision: state().revision,
      browser: visible,
      slash,
      skills: library?.skills ?? [],
      selected: library ? validSelections(library) : {},
      access,
      error: false,
      reason: undefined,
    })
  }
}
const browserFields: Record<keyof BrowserLibrary, Capability> = {
  groups: 'extensions',
  customGroups: 'extensions',
  marks: 'extensions',
  order: 'extensions',
  view: 'extensions',
  sort: 'extensions',
  scenes: 'extensions',
  previous: 'extensions',
  scripts: 'scripts',
  manager: 'scripts',
  tasks: 'automation',
  logs: 'automation',
  record: 'automation',
  pageAI: 'automation',
  projects: 'integration',
}
export function can(capability: Capability, access = state().access) {
  return !!access && allowed(access) && supports(access.item.version, capability)
}
export function canNavigate(tab: import('./slash.js').EnhanceTab, access = state().access) {
  return (
    can('settings', access) &&
    canOpen(tab, access) &&
    (!['scripts', 'extensions'].includes(tab) || can('integration', access))
  )
}
export function canOpen(tab: import('./slash.js').EnhanceTab, access = state().access) {
  return can(tab === 'settings' || tab === 'scripts' || tab === 'extensions' ? tab : 'base', access)
}
// All mutable snapshots share a revision. Append-only usage rows do not invalidate the snapshot.
export async function writeEnhance<T>(
  access: Access,
  run: (tx: Transaction) => Promise<T>,
  snapshot = true
) {
  return transaction(async (tx) => {
    const marker = await checkEnhanceWriter(tx, access.item)
    check(marker === dataVersion, 'enhanceSchema')
    const store = tx.objectStore('enhance')
    const revision = (await store.get('revision')) ?? 0
    check(
      allowed(access) && typeof revision === 'number' && revision === access.revision,
      'pluginStale'
    )
    const value = await run(tx)
    check(allowed(access), 'pluginStale')
    if (snapshot) {
      await store.put(revision + 1, 'revision')
      void tx.done
        .then(() => {
          access.revision = revision + 1
        })
        .catch(() => {})
    }
    return value
  })
}
export function allowed(access = state().access) {
  return (
    !!access && access === state().access && access.current() && !access.controller.signal.aborted
  )
}
export function canInvokeSkills(access = state().access) {
  return allowed(access) && skillsEnabled(state().slash)
}
export function storageError(error?: unknown) {
  if (error instanceof PluginError) {
    revokeEnhance(enhanceId)
    useEnhance.setState({ error: true, reason: error.message })
  } else {
    useEnhance.setState({ error: true })
  }
}
export function change(patch: Partial<Config>) {
  const access = state().access
  if (
    !access ||
    !allowed(access) ||
    (patch.slash &&
      (!can('settings', access) ||
        (patch.slash.scripts && !can('integration', access)) ||
        (patch.slash.extensions && !can('integration', access)))) ||
    (patch.columns && !can('analytics', access)) ||
    (patch.filter &&
      !can('review', access) &&
      (patch.filter.groupBy !== state().filter.groupBy ||
        patch.filter.expandedProjects !== state().filter.expandedProjects))
  ) {
    return Promise.resolve(false)
  }
  const before = state()
  useEnhance.setState(patch)
  return writeEnhance(access, async (tx) => {
    const store = tx.objectStore('enhance')
    const old = (await store.get('config')) as Partial<Config> | undefined
    const next = { ...old, ...patch }
    if (patch.slash) {
      const slash = { ...patch.slash }
      for (const key of ['scripts', 'extensions'] as const) {
        if (!can('integration', access)) {
          Reflect.deleteProperty(slash, key)
        }
      }
      next.slash = { ...old?.slash, ...slash }
    }
    if (patch.filter) {
      next.filter = { ...old?.filter, ...patch.filter }
    }
    await store.put(next, 'config')
    return true
  }).catch((error) => {
    if (allowed(access)) {
      for (const key of Object.keys(patch) as (keyof Config)[]) {
        if (state()[key] === patch[key]) {
          useEnhance.setState({ [key]: before[key] })
        }
      }
      storageError(error)
    }
    return false
  })
}

export function saveBrowser(patch: Partial<BrowserLibrary>) {
  const { access, browser: before } = state()
  if (
    !access ||
    !Object.keys(patch).every(
      (key) =>
        Object.hasOwn(browserFields, key) && can(browserFields[key as keyof BrowserLibrary], access)
    )
  ) {
    return Promise.resolve(false)
  }
  if (patch.scripts && !can('integration', access)) {
    const existing = new Map(before.scripts.map((s) => [s.id, s]))
    for (const next of patch.scripts) {
      const old = existing.get(next.id)
      // Retain previous provenance on downgrade. A legacy editor cannot link a new chat.
      if (
        (next.session && next.session !== old?.session) ||
        (next.created?.session && next.created.session !== old?.created?.session) ||
        (next.source === 'chat' && old?.source !== 'chat') ||
        next.history.some(
          (v) =>
            v.session &&
            v.session !== old?.session &&
            !old?.history.some((prev) => prev.session === v.session)
        )
      ) {
        return Promise.resolve(false)
      }
    }
  }
  const browser = { ...before, ...patch }
  if (patch.groups) {
    browser.customGroups = true
  }
  if (can('integration', access) && (patch.scenes || patch.scripts)) {
    const names = new Set(browser.scenes.map((s) => s.name))
    const ids = new Set(browser.scripts.map((s) => s.id))
    browser.projects = {}
    for (const [id, binding] of Object.entries(patch.projects ?? before.projects)) {
      const scene = names.has(binding.scene) ? binding.scene : ''
      const scripts = binding.scripts.filter((k) => ids.has(k))
      if (scene || scripts.length) {
        browser.projects[id] = { ...binding, scene, scripts }
      }
    }
  }
  useEnhance.setState({ browser })
  return writeEnhance(access, async (tx) => {
    const store = tx.objectStore('enhance')
    const old = (await store.get('browser')) as Partial<BrowserLibrary> | undefined
    const changes = Object.fromEntries(
      Object.entries(browser).filter(
        ([key]) => browser[key as keyof BrowserLibrary] !== before[key as keyof BrowserLibrary]
      )
    )
    await store.put({ ...old, ...changes }, 'browser')
    return true
  }).catch((error) => {
    if (allowed(access)) {
      if (state().browser === browser) {
        useEnhance.setState({ browser: before })
      }
      storageError(error)
    }
    return false
  })
}
