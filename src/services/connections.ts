import { usageMeter } from './enhance/usage.js'
import { streamChat, listModels, probeImage } from './api/openai.js'
import { translateCurrentMessage } from '../i18n/messages.js'
import { ApiError, streamMessage } from './api/client.js'
import { isLoopback, providerBaseUrl } from './api/providerUrl.js'
import { identify } from './models/registry.js'
import { modelIdentity, resolveModel } from './models/capabilities.js'
import { chatProtocolFor, chatProtocolsFor } from './models/detection.js'
import {
  enableKeyVault,
  completePendingVaultSetup,
  isKeyVaultUnlocked,
  keyVaultInfo,
  keyVaultTimeLeft,
  lockKeyVault,
  readVaultPolicy,
  removeKeyVault,
  saveKeyVaultRecords,
  shareKeyVault,
  unlockKeyVault,
  vaultPolicyKey,
  vaultStorageKey,
} from './keyVault.js'
import {
  applyConnections,
  browserKeyPreference,
  browserKeyStorageEnabled,
  connectionSettings,
  scopedKey,
  migrateProfiles,
  type ConnectionStatus,
  normalizeBaseUrl,
  setSaveKeysInBrowser as setSaveKeysInBrowserState,
  useSettings,
  type Connection,
  type ManagedProfile,
  type ModelProtocol,
  type ModelCheck,
} from './settings.js'
import {
  getStorageArea,
  migrateLegacyStorage,
  readStorage,
  removeStorageKey,
  storageKey,
  writeStorage,
} from './storage.js'

const storage = storageKey('connections')
const sessionKeys = storageKey('connection-keys')
export type Kind = 'chat' | 'image'
export const isImageModel = (id: string) => identify(id).image

const modelOrder = new Intl.Collator('zh-CN', { sensitivity: 'base', numeric: true })

// 只对展示用的副本排序，默认模型仍按提供商返回的顺序回退。
export function sortedModelIds(ids: Iterable<string>) {
  return [...ids].sort(modelOrder.compare)
}

export function enabledModels(c: Connection) {
  if (!Array.isArray(c.enabledModels)) {
    return c.models
  }
  const enabled = new Set(c.enabledModels)
  return c.models.filter((id) => enabled.has(id))
}

export function addModelAlias(c: Connection, id: string): Connection {
  return addModelAliases(c, [id])
}

export function addModelAliases(c: Connection, ids: string[]): Connection {
  return {
    ...c,
    aliases: [...new Set([...(c.aliases ?? []), ...ids])],
    models: [...new Set([...c.models, ...ids])],
    enabledModels: c.enabledModels && [...new Set([...c.enabledModels, ...ids])],
  }
}

function matchesKind(c: Connection, kind: Kind, id: string) {
  const { ambiguous, image } = modelIdentity(
    c,
    id,
    useSettings.getState().modelOverrides[scopedKey(c, id)]
  )
  return ambiguous || image === (kind === 'image')
}

export const choices = (c: Connection, kind: Kind) =>
  !c.key ? [] : enabledModels(c).filter((id) => matchesKind(c, kind, id))

export const canSelectModel = (c: Connection, kind: Kind, id: string) =>
  !!c.key &&
  c.models.includes(id) &&
  (!Array.isArray(c.enabledModels) || c.enabledModels.includes(id)) &&
  matchesKind(c, kind, id)
export function defaultModel(connection: Connection, kind: Kind) {
  const models = choices(connection, kind)
  const saved = connection.defaults?.[kind]
  if (saved && models.includes(saved)) {
    return saved
  }
  return models.find((model) => isImageModel(model) === (kind === 'image')) ?? models[0] ?? ''
}
export function customBase(input: string) {
  return normalizeBaseUrl(providerBaseUrl(input).href)
}
export function portableBase(c: Connection) {
  if (!c.managed) {
    return c.baseUrl
  }
  if (c.upstreamBaseUrl) {
    try {
      return customBase(c.upstreamBaseUrl)
    } catch {
      return ''
    }
  }
  return ''
}
export function classifyError(error: unknown): ConnectionStatus {
  const status = error && typeof error === 'object' && 'status' in error ? Number(error.status) : 0
  if (status === 401 || status === 403) {
    return 'invalid'
  }
  if (status === 402) {
    return 'billing'
  }
  if (
    status === 408 ||
    status === 504 ||
    (error instanceof Error && error.name === 'TimeoutError')
  ) {
    return 'timeout'
  }
  if (status === 429) {
    return 'limited'
  }
  if (status >= 500) {
    return 'gateway'
  }
  return status || error instanceof SyntaxError ? 'unavailable' : 'network'
}
export async function discover(c: Connection, cancel?: AbortSignal): Promise<Connection> {
  if (!c.key) {
    return { ...c, status: 'unconfigured' }
  }
  try {
    const timeout = AbortSignal.timeout(12000)
    const catalog = await listModels(
      c.baseUrl,
      c.key,
      cancel ? AbortSignal.any([timeout, cancel]) : timeout,
      c.protocol,
      c.revision
    )
    if (!catalog.length) {
      return { ...c, status: 'unavailable', error: translateCurrentMessage('uiEmptyModelCatalog') }
    }
    return {
      ...c,
      status: 'ok',
      catalog,
      models: [...new Set([...catalog.map((m) => m.id), ...(c.aliases ?? [])])],
      error: undefined,
    }
  } catch (error) {
    return {
      ...c,
      status: classifyError(error),
      error:
        error instanceof Error ? error.message.replaceAll(c.key, '***').slice(0, 240) : 'Error',
    }
  }
}
// Never issue a generation request as a side effect of listing models or changing selection.
async function checkProtocol(
  c: Connection,
  id: string,
  protocol: ModelProtocol,
  cancel?: AbortSignal
): Promise<ModelCheck> {
  const result = (status: ConnectionStatus, httpStatus?: number): ModelCheck => ({
    id,
    protocol,
    status,
    time: Date.now(),
    ...(httpStatus ? { httpStatus } : {}),
  })
  if (!c.key) {
    return result('unconfigured')
  }
  const timeout = AbortSignal.timeout(protocol === 'images' ? 180000 : 30000)
  const signal = cancel ? AbortSignal.any([cancel, timeout]) : timeout
  const key = scopedKey(c, id),
    s = useSettings.getState()
  const { cap, parameters, image } = resolveModel(
    c,
    id,
    s.modelOverrides[key],
    s.modelParameters[key],
    protocol === 'images' ? 'openai' : protocol
  )
  if (!image && cap.supportsStreaming === false) {
    return { ...result('unavailable'), streamingDisabled: true }
  }
  if ((protocol === 'images') !== image) {
    return result('unavailable')
  }
  const messages = [{ role: 'user' as const, content: 'Reply only OK.' }]
  const meter = usageMeter({ kind: 'test', provider: c.name }, id, protocol, c.key)
  const max = Math.min(128, parameters.maxOutputTokens)
  try {
    signal.throwIfAborted()
    if (protocol === 'images') {
      const valid = await probeImage(c.baseUrl, c.key, id, signal, c.revision, meter)
      return result(valid ? 'ok' : 'unavailable')
    }
    let text = false,
      done = false
    if (protocol === 'anthropic') {
      for await (const e of streamMessage(
        c.key,
        { model: id, system: 'Be concise.', messages, max_tokens: max },
        signal,
        c.baseUrl,
        c.revision,
        undefined,
        meter
      )) {
        text ||=
          e.type === 'content_block_delta' && e.delta.type === 'text_delta' && !!e.delta.text.trim()
        done ||= e.type === 'message_stop'
      }
    } else {
      for await (const e of streamChat(c.baseUrl, c.key, {
        model: id,
        meter,
        protocol,
        revision: c.revision,
        messages,
        signal,
        capability: cap,
        maxOutputTokens: max,
      })) {
        text ||= !!e.text?.trim()
        done ||= !!e.done
      }
    }
    return result(text && done ? 'ok' : 'unavailable')
  } catch (error) {
    cancel?.throwIfAborted()
    if (timeout.aborted) {
      return result('timeout')
    }
    if (error instanceof ApiError && error.status === 402) {
      return { ...result('billing', 402), billingIssue: error.billingIssue }
    }
    if (error instanceof ApiError && error.kind !== 'network' && error.kind !== 'http') {
      return result('unavailable')
    }
    return result(classifyError(error), error instanceof ApiError ? error.status : undefined)
  }
}

export async function testModel(
  c: Connection,
  id: string,
  protocol: ModelProtocol = chatProtocolFor(c, id)
) {
  return (await checkProtocol(c, id, protocol)).status
}

export function imageModelFor(c: Connection, id: string) {
  const manual = useSettings.getState().modelOverrides[scopedKey(c, id)]
  return modelIdentity(c, id, manual).image
}

export async function detectProtocols(
  c: Connection,
  id: string,
  signal: AbortSignal,
  progress?: (protocol: ModelProtocol) => void
) {
  const protocols: ModelProtocol[] = imageModelFor(c, id) ? ['images'] : chatProtocolsFor(c, id)
  const checks: ModelCheck[] = []
  for (const protocol of protocols) {
    signal.throwIfAborted()
    progress?.(protocol)
    const check = await checkProtocol(c, id, protocol, signal)
    signal.throwIfAborted()
    checks.push(check)
    // Billing, rate limits and timeouts must not trigger more requests.
    if (
      check.streamingDisabled ||
      !['unavailable', 'invalid', 'gateway', 'network'].includes(check.status)
    ) {
      break
    }
  }
  return checks
}

export function withDetection(c: Connection, results: ModelCheck[]) {
  if (!results.length) {
    return c
  }
  const id = results[0].id
  const checks = [...results, ...(c.checks ?? []).filter((m) => m.id !== id)]
  const enabled = new Set(enabledModels(c))
  const passed = results.some((m) => m.status === 'ok')
  if (passed) {
    enabled.add(id)
  } else {
    enabled.delete(id)
  }
  // Keep the connection summary in sync with model checks. A successful model
  // proves the credentials and route work, while an unsupported model should
  // not overwrite an already established connection status.
  const connectionError = results.find(
    (m) => m.status !== 'ok' && m.status !== 'unavailable'
  )?.status
  const detectedStatus = passed ? 'ok' : (connectionError ?? 'unavailable')
  const status = detectedStatus === 'unavailable' && c.status ? c.status : detectedStatus
  return {
    ...c,
    checks,
    enabledModels: c.models.filter((model) => enabled.has(model)),
    ...(status ? { status } : {}),
    ...(passed ? { error: undefined } : {}),
  }
}

export function applyDetection(original: Connection, results: ModelCheck[]) {
  if (!results.length) {
    return
  }
  const { connections } = useSettings.getState()
  const id = results[0].id
  const active = connections.find(
    (c) => scopedKey(c, id) === scopedKey(original, id) && c.key === original.key
  )
  if (!active || !active.models.includes(id)) {
    return
  }
  updateConnections(connections.map((c) => (c === active ? withDetection(c, results) : c)))
}

// A picker can stay in the background while ordinary chat or image requests
// record newer outcomes. A retest still supersedes older routes for its model.
export function keepNewerChecks(draft: Connection, current: Connection) {
  if (
    !current.checks?.length ||
    current.checks === draft.checks ||
    current.key !== draft.key ||
    scopedKey(current, '') !== scopedKey(draft, '')
  ) {
    return draft
  }
  const checks = draft.checks ?? []
  const latest = new Map<string, number>()
  for (const check of checks) {
    latest.set(check.id, Math.max(latest.get(check.id) ?? 0, check.time))
  }
  const newer = current.checks.filter((check) => check.time > (latest.get(check.id) ?? 0))
  if (!newer.length) {
    return draft
  }
  const retained = checks.filter(
    (m) => !newer.some((n) => n.id === m.id && n.protocol === m.protocol)
  )
  return { ...draft, checks: [...newer, ...retained] }
}

type Selection = { chatId: string; imageId: string; chatModel: string; imageModel: string }
export function recordOutcome(
  original: Connection | undefined,
  id: string,
  status: ConnectionStatus,
  protocol?: ModelProtocol,
  httpStatus?: number
) {
  if (!original || !id) {
    return
  }
  const state = useSettings.getState()
  const active = state.connections.find(
    (c) => scopedKey(c, id) === scopedKey(original, id) && c.key === original.key
  )
  if (!active) {
    return
  }
  const route = protocol ?? chatProtocolFor(active, id)
  const previous = active.checks?.find((m) => m.id === id && m.protocol === route)
  const previouslyPassed =
    status !== 'ok' && (previous?.status === 'ok' || previous?.previouslyPassed)
  const checks: ModelCheck[] = [
    {
      id,
      status,
      protocol: route,
      time: Date.now(),
      ...(httpStatus ? { httpStatus } : {}),
      ...(previouslyPassed ? { previouslyPassed } : {}),
    },
    ...(active.checks ?? []).filter(
      (check) => check.id !== id || (check.protocol && check.protocol !== route)
    ),
  ]
  const connections = state.connections.map((c) => (c === active ? { ...c, checks } : c))
  updateConnections(connections)
}
function resolveSelection(connections: Connection[], change: Partial<Selection> = {}) {
  const selected = { ...useSettings.getState(), ...change }
  const choose = (kind: Kind) => {
    const id = selected[kind === 'chat' ? 'chatId' : 'imageId']
    const current = connections.find((c) => c.id === id)
    const saved = selected[kind === 'chat' ? 'chatModel' : 'imageModel']
    // A missing session key must never silently redirect the next prompt to another provider.
    if (current && !current.key && saved && enabledModels(current).includes(saved)) {
      return [current.id, saved]
    }
    if (current?.key) {
      const available = choices(current, kind)
      if (
        saved &&
        (available.includes(saved) || (!current.models.length && !current.enabledModels))
      ) {
        return [current.id, saved]
      }
      if (available.length) {
        return [current.id, defaultModel(current, kind)]
      }
    }
    const connection = connections.find((c) => defaultModel(c, kind))
    return connection ? [connection.id, defaultModel(connection, kind)] : ['', '']
  }
  const [chatId, chatModel] = choose('chat')
  const [imageId, imageModel] = choose('image')
  return { chatId, imageId, chatModel, imageModel }
}

export function updateConnections(connections: Connection[], change: Partial<Selection> = {}) {
  // A pending provider edit must not restore plaintext after an automatic lock.
  if (useSettings.getState().lockedKeyIds && connections.some((c) => !c.managed && c.key)) {
    return false
  }
  const { chatId, imageId, chatModel, imageModel } = resolveSelection(connections, change)
  const saved = persistConnections(connections, { chatId, imageId, chatModel, imageModel })
  applyConnections(connections, chatId, imageId, chatModel, imageModel)
  return saved
}

export function removeConnection(c: Connection) {
  const { connections, removedManaged } = useSettings.getState()
  if (c.managed) {
    const { id, name, revision, upstreamBaseUrl: baseUrl, protocol, visionModels } = c
    useSettings.setState({
      removedManaged: [...removedManaged, { id, name, revision, baseUrl, protocol, visionModels }],
    })
  }
  updateConnections(connections.filter((item) => item.id !== c.id))
}

function loadManaged(profile: ManagedProfile, previous?: Connection) {
  const { id, name, revision } = profile
  return discover({
    id,
    name,
    revision,
    upstreamBaseUrl: profile.baseUrl,
    visionModels: profile.visionModels,
    previousRevision: profile.previousRevision,
    baseUrl: '/_hm/' + id + '/v1',
    key: '@local',
    managed: true,
    models: previous?.models ?? [],
    enabledModels: previous?.enabledModels,
    catalog: previous?.catalog,
    defaults: previous?.defaults,
    aliases: previous?.aliases,
    checks: previous?.revision === revision ? previous?.checks : undefined,
    modelProtocols: previous?.revision === revision ? previous?.modelProtocols : undefined,
    protocol: previous?.protocol ?? profile.protocol ?? 'openai',
  })
}

export async function restoreManaged(profile: ManagedProfile) {
  const connection = await loadManaged(profile)
  const { connections, removedManaged } = useSettings.getState()
  if (!removedManaged.includes(profile)) {
    return
  }
  useSettings.setState({ removedManaged: removedManaged.filter((p) => p !== profile) })
  updateConnections([...connections, connection])
}

function persistConnections(
  connections: Connection[],
  { chatId, imageId, chatModel, imageModel }: Selection
) {
  const { removedManaged, saveKeysInBrowser, connections: previous } = useSettings.getState()
  const custom = connections
    .filter((c) => !c.managed)
    .map((c) => {
      const copy = { ...c, key: '', error: undefined }
      delete copy.remember
      return copy
    })
  const keys = Object.fromEntries(
    connections.filter((c) => !c.managed && c.key).map((c) => [c.id, c.key])
  )
  const managed = connections
    .filter((c) => c.managed)
    .map(
      ({
        id,
        name,
        upstreamBaseUrl,
        revision,
        checks,
        modelProtocols,
        defaults,
        aliases,
        catalog,
        models,
        enabledModels,
        protocol,
        visionModels,
      }) => ({
        id,
        name,
        upstreamBaseUrl,
        revision,
        checks,
        modelProtocols,
        defaults,
        aliases,
        catalog,
        models,
        enabledModels,
        protocol,
        visionModels,
      })
    )
  let connectionStorageError: 'local' | 'session' | 'vault' | undefined
  if (saveKeysInBrowser) {
    removeStorageKey(sessionKeys, getStorageArea('session'))
    // Model selections and usage checks in another tab must not rewrite the vault.
    const before = previous.filter((c) => !c.managed && c.key)
    const changed =
      before.length !== Object.keys(keys).length || before.some((c) => keys[c.id] !== c.key)
    if (changed && isKeyVaultUnlocked()) {
      void saveKeyVaultRecords(keys).catch(() => {
        if (useSettings.getState().saveKeysInBrowser) {
          useSettings.setState({ connectionStorageError: 'vault' })
        }
      })
    } else if (changed && Object.keys(keys).length) {
      connectionStorageError = 'vault'
    }
  } else {
    removeStorageKey(sessionKeys, getStorageArea('session'))
  }
  if (!writeStorage(
    storage,
    JSON.stringify({ managed, removedManaged, custom, chatId, imageId, chatModel, imageModel })
  )) {
    connectionStorageError = 'local'
  }
  useSettings.setState({ connectionStorageError })
  return !connectionStorageError
}

async function checkUnlockedConnection(original: Connection) {
  const { status, error } = await discover(original)
  const { connections } = useSettings.getState()
  const active = connections.find((c) => c.unlockProbe === original.unlockProbe)
  if (!active || active.key !== original.key || scopedKey(active, '') !== scopedKey(original, '')) {
    return
  }
  // A connectivity check must not refresh the user's catalog, replace newer
  // protocol results, or write a stale tab's snapshot back to storage.
  useSettings.setState({
    connections: connections.map((c) =>
      c === active ? { ...c, unlockProbe: undefined, status, error } : c
    ),
  })
}

function hydrateBrowserKeys(records: Record<string, string>) {
  const state = useSettings.getState()
  const restored: Connection[] = []
  const connections = state.connections.map((c) => {
    if (c.managed || !Object.hasOwn(records, c.id) || !records[c.id] || c.key === records[c.id]) {
      return c
    }
    const next = {
      ...c,
      key: records[c.id],
      status: undefined,
      error: undefined,
      unlockProbe: Symbol(),
    }
    restored.push(next)
    return next
  })
  const { chatId, imageId, chatModel, imageModel } = resolveSelection(connections)
  applyConnections(connections, chatId, imageId, chatModel, imageModel)
  useSettings.setState({
    lockedKeyIds: undefined,
    connectionStorageError:
      state.connectionStorageError === 'vault' ? undefined : state.connectionStorageError,
  })
  for (const c of restored) {
    void checkUnlockedConnection(c)
  }
}

/** Always verify explicitly, including exports from an already unlocked tab. */
export async function unlockBrowserKeys() {
  hydrateBrowserKeys(await unlockKeyVault())
}

/** Bind only after initConnections has restored the provider list. */
export function bindBrowserKeySession() {
  let salt: string | undefined
  let close: (() => void) | undefined
  let timer: number | undefined
  const forgetKeys = (lockedKeyIds?: ReadonlySet<string>, preserveSessionResume = false) => {
    lockKeyVault(preserveSessionResume)
    const state = useSettings.getState()
    const connections = state.connections.map(
      (c): Connection =>
        c.managed
          ? c
          : { ...c, key: '', status: 'unconfigured', error: undefined, unlockProbe: undefined }
    )
    useSettings.setState({
      ...connectionSettings(
        connections,
        state.chatId,
        state.imageId,
        state.chatModel,
        state.imageModel
      ),
      lockedKeyIds,
    })
  }
  // Background tabs may suspend timers. Always check elapsed wall time on resume.
  const scheduleLock = () => {
    window.clearTimeout(timer)
    const remaining = keyVaultTimeLeft()
    if (remaining === 0) {
      forgetKeys(keyVaultInfo()?.ids)
    } else if (remaining !== undefined && Number.isFinite(remaining)) {
      timer = window.setTimeout(scheduleLock, remaining)
    }
  }
  const connectPeers = () => {
    close?.()
    close = salt ? shareKeyVault(salt, hydrateBrowserKeys) : undefined
  }
  const sync = () => {
    const enabled = browserKeyStorageEnabled()
    const vault = enabled ? keyVaultInfo() : null
    const vaultPolicy = readVaultPolicy()
    const state = useSettings.getState()
    if (
      state.vaultPolicy.minutes !== vaultPolicy.minutes ||
      state.vaultPolicy.scope !== vaultPolicy.scope
    ) {
      useSettings.setState({ vaultPolicy })
    }
    if (salt === vault?.salt && enabled === state.saveKeysInBrowser) {
      scheduleLock()
      return
    }
    // When a peer deletes or replaces a vault, drop its keys from runtime too.
    if (salt && state.saveKeysInBrowser && salt !== vault?.salt) {
      forgetKeys()
    }
    salt = vault?.salt
    useSettings.setState({
      saveKeysInBrowser: enabled,
      lockedKeyIds: isKeyVaultUnlocked() ? undefined : vault?.ids,
    })
    connectPeers()
    scheduleLock()
  }
  const onStorage = (event: StorageEvent) => {
    if (
      !event.key ||
      event.key === vaultStorageKey ||
      event.key === browserKeyPreference ||
      event.key === vaultPolicyKey
    ) {
      sync()
    }
  }
  // A page kept in the back/forward cache should rejoin on pageshow, not keep
  // the vault unlocked after the last active tab has gone away.
  const onPageHide = () => {
    if (salt) {
      window.clearTimeout(timer)
      close?.()
      close = undefined
      salt = undefined
      // pagehide fires for reloads too. Keep the browser-scoped resume ticket so
      // this tab can restore its unlock after the document is recreated.
      forgetKeys(keyVaultInfo()?.ids, true)
    }
  }
  sync()
  const unsubscribe = useSettings.subscribe((state, previous) => {
    if (state.saveKeysInBrowser !== previous.saveKeysInBrowser) {
      sync()
    } else if (
      state.vaultPolicy !== previous.vaultPolicy ||
      (previous.lockedKeyIds && !state.lockedKeyIds)
    ) {
      scheduleLock()
      if (state.vaultPolicy.scope !== previous.vaultPolicy.scope) {
        connectPeers()
      }
    }
  })
  window.addEventListener('storage', onStorage)
  window.addEventListener('pagehide', onPageHide)
  window.addEventListener('pageshow', sync)
  window.addEventListener('focus', scheduleLock)
  window.addEventListener('visibilitychange', scheduleLock)
  return () => {
    unsubscribe()
    window.clearTimeout(timer)
    close?.()
    window.removeEventListener('storage', onStorage)
    window.removeEventListener('pagehide', onPageHide)
    window.removeEventListener('pageshow', sync)
    window.removeEventListener('focus', scheduleLock)
    window.removeEventListener('visibilitychange', scheduleLock)
  }
}

/** Toggle encrypted browser storage and migrate currently loaded keys. */
export async function setBrowserKeyStorage(enabled: boolean) {
  if (enabled) {
    const { connections } = useSettings.getState()
    const keys = Object.fromEntries(
      connections.filter((c) => !c.managed && c.key).map((c) => [c.id, c.key])
    )
    await enableKeyVault(keys)
    setSaveKeysInBrowserState(true)
    removeStorageKey(sessionKeys, getStorageArea('session'))
  } else {
    removeKeyVault()
    setSaveKeysInBrowserState(false)
  }
  updateConnections(useSettings.getState().connections)
}

export async function completeBrowserKeyStorageSetup() {
  await completePendingVaultSetup()
  setSaveKeysInBrowserState(true)
  removeStorageKey(sessionKeys, getStorageArea('session'))
  updateConnections(useSettings.getState().connections)
}
export function selectModel(kind: Kind, id: string, model: string) {
  updateConnections(
    useSettings.getState().connections,
    kind === 'chat' ? { chatId: id, chatModel: model } : { imageId: id, imageModel: model }
  )
}
export async function initConnections() {
  migrateLegacyStorage()
  useSettings.setState({ deploymentProxy: false })
  const old = useSettings.getState()
  let saved: Partial<Selection> & {
    custom?: Connection[]
    managed?: Connection[]
    removedManaged?: ManagedProfile[]
  } = {}
  try {
    saved = JSON.parse(readStorage(storage) || '{}') ?? {}
  } catch {
    /* no storage */
  }
  const custom = Array.isArray(saved.custom)
    ? saved.custom.filter(
        (c) =>
          c &&
          (c.key === undefined || typeof c.key === 'string') &&
          c.key !== '@local' &&
          !c.managed &&
          typeof c.id === 'string' &&
          typeof c.name === 'string' &&
          typeof c.baseUrl === 'string' &&
          Array.isArray(c.models)
      )
    : []
  const runtimeKeys = Object.fromEntries(
    old.connections.filter((c) => !c.managed && c.key).map((c) => [c.id, c.key])
  )
  const legacyKeys: Record<string, string> = { ...runtimeKeys }
  for (const c of custom) {
    if (c.key) {
      legacyKeys[c.id] ??= c.key
      c.key = ''
    }
  }
  // Migrate legacy temporary keys into runtime memory, then erase their old
  // plaintext sessionStorage copy. Persistent legacy keys are also held in
  // memory for this run and removed from localStorage below.
  try {
    const keys = JSON.parse(readStorage(sessionKeys, getStorageArea('session')) || '{}') as Record<
      string,
      unknown
    >
    for (const [id, key] of Object.entries(keys)) {
      if (typeof key === 'string' && key !== '@local') {
        legacyKeys[id] ??= key
      }
    }
    removeStorageKey(sessionKeys, getStorageArea('session'))
  } catch {
    // Session storage is optional.
  }
  const vault = old.saveKeysInBrowser ? keyVaultInfo() : null
  for (const c of custom) {
    const key = legacyKeys[c.id]
    if (key && (!vault || Object.hasOwn(runtimeKeys, c.id))) {
      c.key = key
    }
  }
  for (const c of custom) {
    if (!c.key) {
      // A locked or temporarily unavailable key doesn't invalidate the saved protocol tests.
      c.key = ''
      c.status = 'unconfigured'
      c.error = undefined
    } else if (c.status === 'unconfigured') {
      c.status = undefined
    }
  }
  if (
    !saved.custom &&
    !old.connections.length &&
    old.apiKey &&
    old.apiKey !== '@local' &&
    old.baseUrl
  ) {
    custom.push({
      id: 'legacy',
      name: translateCurrentMessage('uiPreviousConnection'),
      baseUrl: old.baseUrl,
      key: old.apiKey,
      protocol: old.chatProtocol,
      models: [old.chatModel, old.imageModel].filter(Boolean),
      remember: true,
    })
    legacyKeys.legacy = old.apiKey
    saved = {
      chatId: 'legacy',
      imageId: 'legacy',
      chatModel: old.chatModel,
      imageModel: old.imageModel,
    }
  }
  let profileServiceAvailable = false
  let managed: Connection[] = []
  const cached = Array.isArray(saved.managed) ? saved.managed : []
  const validId = (id: string) =>
    typeof id === 'string' && /^[a-z0-9_-]+$/i.test(id) && id !== 'custom' && id !== 'profiles'
  const removed = Array.isArray(saved.removedManaged)
    ? saved.removedManaged.filter((p) => p && validId(p.id))
    : []
  let removedManaged = removed
  if (location.protocol !== 'file:') {
    try {
      const response = await fetch('/_hm/profiles', {
        headers: { 'X-Haohanyh': '1' },
        redirect: 'error',
        signal: AbortSignal.timeout(4000),
      })
      const profiles = (await response.json()) as ManagedProfile[]
      if (!response.ok || !Array.isArray(profiles)) {
        throw new Error('Profiles unavailable')
      }
      // Static deployments may advertise a same-origin Worker proxy.
      // The local build has its own broader proxy and must not be downgraded.
      if (response.headers.get('X-Haohanyh-Proxy') === '1') {
        const mode = response.headers.get('X-Haohanyh-Proxy-Mode')
        if (mode === 'deployment' || mode === 'toumingren') {
          useSettings.setState({ deploymentProxy: true })
        } else if (location.protocol === 'http:' && isLoopback(location.hostname)) {
          useSettings.setState({ customProxy: true })
        }
      }
      const revisions = JSON.parse(response.headers.get('X-Profile-Revisions') || '{}') as Record<
        string,
        string
      >
      // Skip deleted profiles before discovery. A new key in the same slot is a new connection.
      const current = profiles
        .filter((p) => p && validId(p.id) && typeof p.name === 'string')
        .map(({ id, name, baseUrl, protocol, visionModels, previousRevision }) => ({
          id,
          name,
          baseUrl,
          protocol,
          visionModels,
          previousRevision,
          revision: revisions[id],
        }))
      const matches = (p: ManagedProfile, prior: ManagedProfile) =>
        prior.id === p.id &&
        (prior.revision === p.revision ||
          (!!p.previousRevision && prior.revision === p.previousRevision))
      removedManaged = current.filter((p) => removed.some((prior) => matches(p, prior)))
      managed = await Promise.all(
        current
          .filter((p) => !removedManaged.includes(p))
          .map((p) =>
            loadManaged(
              p,
              cached.find((m) => m && matches(p, m))
            )
          )
      )
      profileServiceAvailable = true
    } catch {
      /* static host */
    }
  }
  // When the local profile service itself is unreachable, retain saved routes for a retry.
  if (!profileServiceAvailable) {
    managed = cached.flatMap((m): Connection[] => {
      if (!m || !validId(m.id) || removed.some((p) => p.id === m.id && p.revision === m.revision)) {
        return []
      }
      return [
        {
          ...m,
          name: m.name || m.id,
          managed: true,
          key: '@local',
          baseUrl: '/_hm/' + m.id + '/v1',
          status: 'network',
          models: m.models ?? [],
        },
      ]
    })
  }
  // 在首次渲染已保存的模型之前标记锁定连接，避免短暂显示真实名称。
  useSettings.setState({
    removedManaged,
    lockedKeyIds: isKeyVaultUnlocked() ? undefined : vault?.ids,
  })
  const all = [...managed, ...custom]
  for (const c of custom) {
    if (!c.aliases) {
      c.aliases = [
        c.id === saved.chatId ? saved.chatModel : '',
        c.id === saved.imageId ? saved.imageModel : '',
      ].filter((id): id is string => !!id && !c.models.includes(id))
    }
    c.models = [...new Set([...c.models, ...c.aliases])]
  }
  migrateProfiles(all, saved.chatId ?? '')
  // The persistence layer strips any legacy plaintext keys from connection
  // metadata. A locked vault remains untouched until the user unlocks it.
  updateConnections(all, saved)
}
