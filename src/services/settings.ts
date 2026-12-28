import type { PermissionMode } from './tools/registry.js'
import { resolveModel } from './models/capabilities.js'
import {
  chatProtocolFor,
  type EffortLevel,
  type ModelInfo,
  type ThinkingFormat,
} from './models/detection.js'
import { create } from 'zustand'
import {
  getStorageArea,
  migrateLegacyStorage,
  readStorage,
  removeStorageKey,
  storageKey,
  writeStorage,
} from './storage.js'
import {
  hasKeyVault,
  clearAllKeyVaultSessionResumes,
  readVaultPolicy,
  vaultPolicyKey,
  vaultStorageKey,
  type VaultPolicy,
} from './keyVault.js'
import { normalizeLocation, type UserLocation } from './location.js'
import {
  COLLAPSE_TIMINGS,
  FOLDED_REPLIES,
  readTranscriptView,
  type CollapseTiming,
  type FoldedReplies,
  type TranscriptViewMode,
} from './chat/presentation.js'

export type Locale = 'zh-CN' | 'en-US'
export type AppMode = 'chat' | 'image' | 'advanced'
export type ChatProtocol = 'anthropic' | 'openai' | 'gemini' | 'responses'
export type ModelProtocol = ChatProtocol | 'images'
export type BillingIssue = 'balance' | 'quota' | 'subscription'
export type ModelCheck = {
  id: string
  status: ConnectionStatus
  time: number
  protocol?: ModelProtocol
  httpStatus?: number
  billingIssue?: BillingIssue
  /** Keep the last working route on ordinary call errors until an explicit retest. */
  previouslyPassed?: boolean
  streamingDisabled?: boolean
}
export const IMAGE_QUALITIES = ['none', 'low', 'medium', 'high', 'max'] as const
export type ImageQuality = (typeof IMAGE_QUALITIES)[number]
export type ImageFormat = 'png' | 'jpeg' | 'webp'
export type ImageWorkspaceSaveMode = 'disabled' | 'download' | 'silent'
export type ImagePromptSaveMode = 'disabled' | 'silent'

/** 主题偏好；默认跟随系统 */
export type ThemePreference = 'light' | 'dark' | 'system'
export const CHAT_FONT_SIZE = { min: 10, max: 32, default: 13 } as const
export const CODE_FONT_SIZE = { min: 8, max: 32, default: 11 } as const
export const TERMINAL_FONT_SIZE = { min: 8, max: 32, default: 13 } as const

/** 本机设置存 localStorage；API Key 连接密钥由连接服务按标签页或 Passkey 保险库保存。 */
export type ConnectionStatus =
  | 'unconfigured'
  | 'ok'
  | 'invalid'
  | 'billing'
  | 'unavailable'
  | 'timeout'
  | 'gateway'
  | 'limited'
  | 'network'
export type Connection = {
  providerId?: string
  /** Public upstream for a managed route. The browser still calls the local route. */
  upstreamBaseUrl?: string
  visionModels?: string[]
  previousRevision?: string
  revision?: string
  catalog?: ModelInfo[]
  aliases?: string[]
  defaults?: { chat?: string; image?: string }
  status?: ConnectionStatus
  /** Runtime-only token for a connectivity check after a vault unlock. */
  unlockProbe?: symbol
  checks?: ModelCheck[]
  /** Explicit per-model routes on mixed chat gateways. */
  modelProtocols?: Record<string, Exclude<ChatProtocol, 'gemini'>>

  id: string
  name: string
  baseUrl: string
  key: string
  protocol: ChatProtocol
  /** 完整目录（含手动别名）。未勾选过的连接默认显示全部模型。 */
  models: string[]
  enabledModels?: string[]
  managed?: boolean
  remember?: boolean
  error?: string
}
export type ManagedProfile = Pick<Connection, 'id' | 'name' | 'revision' | 'visionModels' | 'previousRevision'> & {
  baseUrl?: string
  protocol?: ChatProtocol
}
export type Settings = {
  defaultPermissionMode: PermissionMode
  connectionStorageError?: 'local' | 'session' | 'vault'
  saveKeysInBrowser: boolean
  vaultPolicy: VaultPolicy
  /** Present while the browser vault is locked. Only connection IDs, never secrets. */
  lockedKeyIds?: ReadonlySet<string>
  customProxy: boolean
  /** The same-origin deployment Worker forwards HTTPS provider endpoints. */
  deploymentProxy: boolean
  connections: Connection[]
  removedManaged: ManagedProfile[]
  chatId: string
  imageId: string
  imageBaseUrl?: string
  imageKey?: string
  apiKey: string | null
  baseUrl: string
  chatProtocol: ChatProtocol
  chatModel: string
  imageModel: string
  mode: AppMode
  imageCount: number
  imageSize: string
  imageFormat: ImageFormat
  imageQuality: ImageQuality
  locale: Locale
  themePreference: ThemePreference
  chatFontSize: number
  chatFontFamily: string
  codeFontFamily: string
  codeFontSize: number
  terminalFontFamily: string
  terminalFontSize: number
  transcriptView: TranscriptViewMode
  chatMemory: 'auto' | 'local'
  collapseTiming: CollapseTiming
  foldedReplies: FoldedReplies
  imageWorkspaceSaveMode: ImageWorkspaceSaveMode
  imagePromptSaveMode: ImagePromptSaveMode
  location: UserLocation | null
  thinking: boolean
  thinkingLevel: ThinkingLevel
  thinkingBudget: number
  search: boolean
  siderCollapsed: boolean
  modelOverrides: Record<string, ModelCapabilityOverride>
  contextBudget: number
  maxOutputTokens: number
  modelParameters: Record<string, Partial<ModelParameters>>
}

export type ModelParameters = {
  thinkingLevel: ThinkingLevel
  thinkingBudget: number
  contextBudget: number
  maxOutputTokens: number
}

export type ThinkingLevel = EffortLevel | 'auto' | 'on'
export type ModelCapabilityOverride = {
  kind?: 'chat' | 'image'
  maxInputTokens?: number
  contextWindow?: number
  maxOutputTokens?: number
  preserveReasoning?: boolean
  requestReasoningSummary?: boolean
  supportsThinking?: boolean
  thinkingLevels?: ThinkingLevel[]
  supportsThinkingBudget?: boolean
  thinkingBudget?: number
  supportsSearch?: boolean
  supportsVision?: boolean
  supportsStreaming?: boolean
  supportsTemperature?: boolean
  temperature?: number
  topP?: number
  source?: string
  updatedAt?: string
  supportsTools?: boolean
  supportsDeepseekTools?: boolean
  supportsDeepseekExtensions?: boolean
  supportsTopP?: boolean
  reasoningEffortValues?: ThinkingLevel[]
  thinkingProtocol?: ThinkingFormat
  reasoningEffortMap?: Partial<Record<ThinkingLevel, string>>
  outputTokenField?: 'max_tokens' | 'max_completion_tokens'
  maxContextOverride?: boolean
}

const KEYS = {
  defaultPermissionMode: storageKey('default-permission-mode'),
  apiKey: storageKey('api-key'),
  baseUrl: storageKey('base-url'),
  chatProtocol: storageKey('chat-protocol'),
  chatModel: storageKey('chat-model'),
  imageModel: storageKey('image-model'),
  mode: storageKey('mode'),
  imageCount: storageKey('image-count'),
  imageSize: storageKey('image-size'),
  imageFormat: storageKey('image-format'),
  imageQuality: storageKey('image-quality'),
  modelOverrides: storageKey('model-overrides'),
  contextBudget: storageKey('context-budget'),
  maxOutputTokens: storageKey('max-output-tokens'),
  modelParameters: storageKey('model-parameters-v1'),
  locale: storageKey('locale'),
  location: storageKey('location'),
  themePreference: storageKey('theme-preference'),
  chatFontSize: storageKey('chat-font-size'),
  chatFontFamily: storageKey('chat-font-family'),
  codeFontFamily: storageKey('code-font-family'),
  codeFontSize: storageKey('code-font-size'),
  terminalFontFamily: storageKey('terminal-font-family'),
  terminalFontSize: storageKey('terminal-font-size'),
  transcriptView: storageKey('transcript-view'),
  chatMemory: storageKey('chat-memory'),
  collapseTiming: storageKey('collapse-timing'),
  foldedReplies: storageKey('folded-replies'),
  imageWorkspaceSaveMode: storageKey('image-workspace-save-mode'),
  imagePromptSaveMode: storageKey('image-prompt-save-mode'),
  thinking: storageKey('thinking'),
  thinkingLevel: storageKey('thinking-level'),
  thinkingBudget: storageKey('thinking-budget'),
  siderCollapsed: storageKey('sider-collapsed'),
  saveKeysInBrowser: storageKey('save-keys-in-browser'),
  vaultPolicy: vaultPolicyKey,
} as const

export const DEFAULT_BASE_URL = ''

const read = (key: string) => {
  return readStorage(key)
}

const write = (key: string, value: string | null) => {
  return writeStorage(key, value)
}

// This is intentionally repeated after imports are evaluated. It makes a
// blocked or late-exposed Storage implementation retry migration on startup.
migrateLegacyStorage()

export const MAX_DETECTION_CONCURRENCY = 8
const concurrencyKey = (id: string) => storageKey('detection-concurrency:' + id)

export function detectionConcurrency(id: string) {
  const n = Number(read(concurrencyKey(id)))
  return Number.isInteger(n) && n >= 1 && n <= MAX_DETECTION_CONCURRENCY ? n : 4
}

export function saveDetectionConcurrency(id: string, value: number) {
  write(concurrencyKey(id), String(value))
}

/** 位置选择模式跟随浏览器语言，与应用内选择的界面语言无关。 */
export const isChineseBrowser = (): boolean =>
  (typeof navigator === 'undefined' ? 'zh' : navigator.language).toLowerCase().startsWith('zh')

const initialLocale = (): Locale => {
  const saved = read(KEYS.locale)
  if (saved === 'zh-CN' || saved === 'en-US') {
    return saved
  }
  return isChineseBrowser() ? 'zh-CN' : 'en-US'
}

const initialLocation = (): UserLocation | null => {
  try {
    const location = normalizeLocation(JSON.parse(read(KEYS.location) ?? 'null'))
    if (!location) {
      return null
    }
    return isChineseBrowser()
      ? location.region === 'CN' && location.province
        ? location
        : null
      : { region: location.region }
  } catch {
    return null
  }
}

/** 未保存过时跟随系统 */
const initialThemePreference = (): ThemePreference => {
  const saved = read(KEYS.themePreference)
  return saved === 'light' || saved === 'dark' ? saved : 'system'
}

// Remove the retired preferences without touching unrelated data.
write(storageKey('tts-voice'), null)
write(storageKey('thinking'), null)
write(storageKey('search'), null)

const initialProtocol = (): ChatProtocol => {
  const p = read(KEYS.chatProtocol)
  return p === 'anthropic' || p === 'gemini' || p === 'responses' ? p : 'openai'
}

export const browserKeyStorageEnabled = () => read(KEYS.saveKeysInBrowser) === 'true' && hasKeyVault()
export const browserKeyPreference = KEYS.saveKeysInBrowser

const initialImageQuality = (): ImageQuality => {
  const saved = read(KEYS.imageQuality)
  return IMAGE_QUALITIES.find((quality) => quality === saved) ?? 'medium'
}

// Read the former plaintext API-key setting once for connection migration, then
// remove its persistent copy immediately. `initConnections` migrates this
// value into the runtime connection state and the configured key storage.
const legacyApiKey = read(KEYS.apiKey)
write(KEYS.apiKey, null)

// Local builds must never send keys directly, even before /profiles responds or if it fails.
export const useSettings = create<Settings>(() => ({
  defaultPermissionMode: read(KEYS.defaultPermissionMode) === 'full' ? 'full' : 'ask',
  customProxy: typeof __LOCAL_GATEWAY__ !== 'undefined' && __LOCAL_GATEWAY__,
  deploymentProxy: false,
  saveKeysInBrowser: browserKeyStorageEnabled(),
  vaultPolicy: readVaultPolicy(),
  connections: [],
  removedManaged: [],
  chatId: '',
  imageId: '',
  apiKey: legacyApiKey,
  baseUrl: normalizeBaseUrl(read(KEYS.baseUrl) || DEFAULT_BASE_URL),
  chatProtocol: initialProtocol(),
  chatModel: read(KEYS.chatModel) || '',
  imageModel: read(KEYS.imageModel) || '',
  mode:
    read(KEYS.mode) === 'image' || read(KEYS.mode) === 'advanced'
      ? (read(KEYS.mode) as AppMode)
      : 'chat',
  imageCount: clampInt(read(KEYS.imageCount), 1, 4, 1),
  imageSize: read(KEYS.imageSize) || '1024x1024',
  imageFormat:
    read(KEYS.imageFormat) === 'jpeg' || read(KEYS.imageFormat) === 'webp'
      ? (read(KEYS.imageFormat) as ImageFormat)
      : 'png',
  imageQuality: initialImageQuality(),
  locale: initialLocale(),
  location: initialLocation(),
  themePreference: initialThemePreference(),
  chatFontSize: clampInt(
    read(KEYS.chatFontSize),
    CHAT_FONT_SIZE.min,
    CHAT_FONT_SIZE.max,
    CHAT_FONT_SIZE.default
  ),
  chatFontFamily: read(KEYS.chatFontFamily)?.trim() ?? '',
  codeFontFamily: read(KEYS.codeFontFamily)?.trim() ?? '',
  codeFontSize: clampInt(
    read(KEYS.codeFontSize),
    CODE_FONT_SIZE.min,
    CODE_FONT_SIZE.max,
    CODE_FONT_SIZE.default
  ),
  terminalFontFamily: read(KEYS.terminalFontFamily)?.trim() ?? '',
  terminalFontSize: clampInt(
    read(KEYS.terminalFontSize),
    TERMINAL_FONT_SIZE.min,
    TERMINAL_FONT_SIZE.max,
    TERMINAL_FONT_SIZE.default
  ),
  thinking: false,
  transcriptView: readTranscriptView(read(KEYS.transcriptView)),
  chatMemory: read(KEYS.chatMemory) === 'local' ? 'local' : 'auto',
  collapseTiming: COLLAPSE_TIMINGS.find((value) => value === read(KEYS.collapseTiming)) ?? 'completion',
  foldedReplies: FOLDED_REPLIES.find((value) => value === read(KEYS.foldedReplies)) ?? 'all',
  imageWorkspaceSaveMode: (['disabled', 'download', 'silent'] as const).find(
    (value) => value === read(KEYS.imageWorkspaceSaveMode)
  ) ?? 'silent',
  imagePromptSaveMode: (['disabled', 'silent'] as const).find(
    (value) => value === read(KEYS.imagePromptSaveMode)
  ) ?? 'disabled',
  thinkingLevel: 'auto',
  thinkingBudget: clampInt(read(KEYS.thinkingBudget), 256, 32768, 4096),
  siderCollapsed: read(KEYS.siderCollapsed) === 'true',
  modelOverrides: readJson<Record<string, ModelCapabilityOverride>>(KEYS.modelOverrides, {}),
  contextBudget: clampInt(read(KEYS.contextBudget), 1024, 1000000, 32768),
  maxOutputTokens: clampInt(read(KEYS.maxOutputTokens), 128, Number.MAX_SAFE_INTEGER, 4096),
  modelParameters: readJson<Record<string, Partial<ModelParameters>>>(KEYS.modelParameters, {}),
  search: false,
}))

function readJson<T>(key: string, fallback: T): T {
  try {
    const value = JSON.parse(read(key) ?? '')
    return value && typeof value === 'object' ? (value as T) : fallback
  } catch {
    return fallback
  }
}

export function normalizeBaseUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, '')
  if (!trimmed) {
    return DEFAULT_BASE_URL
  }
  // A bare host defaults to OpenAI's /v1. Keep explicit provider paths verbatim.
  if (/^https?:\/\/[^/]+$/i.test(trimmed)) {
    return trimmed + '/v1'
  }
  return trimmed.replace(/(?:\/v1){2,}$/, '/v1')
}

function clampInt(value: string | null, min: number, max: number, fallback: number) {
  if (value === null || value.trim() === '') {
    return fallback
  }
  const parsed = Number(value)
  return Number.isInteger(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback
}

export const modelConfigKey = (
  baseUrl: string,
  model: string,
  protocol: ChatProtocol = 'anthropic'
) => `${normalizeBaseUrl(baseUrl)}\u0000${protocol}\u0000${model}`
export const scopedKey = (c: Connection, id: string) =>
  JSON.stringify([
    c.providerId ?? c.id,
    c.id,
    c.revision ?? '',
    normalizeBaseUrl(c.baseUrl),
    c.protocol,
    id,
  ])
const persist = (key: string, value: string) => write(key, value)
export function getChatModelContext(
  state: Settings,
  model = state.chatModel,
  baseUrl = state.baseUrl,
  protocol = state.chatProtocol
) {
  const connection = state.connections.find(
    (c) => c.id === state.chatId && c.baseUrl === baseUrl && chatProtocolFor(c, model) === protocol
  )
  const key = connection ? scopedKey(connection, model) : modelConfigKey(baseUrl, model, protocol)
  const c = connection ?? { baseUrl, protocol, name: '', id: '', key: '', models: [] }
  return { key, ...resolveModel(c, model, state.modelOverrides[key], state.modelParameters[key]) }
}
export const getModelCapability = (
  baseUrl: string,
  model: string,
  protocol: ChatProtocol = 'anthropic'
): ModelCapabilityOverride =>
  getChatModelContext(useSettings.getState(), model, baseUrl, protocol).cap
function changeModelContext(change: Partial<Settings>) {
  const state = { ...useSettings.getState(), ...change }
  const { parameters, thinking } = getChatModelContext(state)
  useSettings.setState({ ...change, ...parameters, thinking })
}
export function saveProfile(
  key: string,
  manual: ModelCapabilityOverride,
  params: Partial<ModelParameters>
) {
  const state = useSettings.getState()
  const modelParameters = { ...state.modelParameters, [key]: params }
  const modelOverrides = { ...state.modelOverrides, [key]: manual }
  return replaceProfiles(modelOverrides, modelParameters)
}
export function replaceProfiles(
  modelOverrides: Settings['modelOverrides'],
  modelParameters: Settings['modelParameters']
) {
  const paramsSaved = persist(KEYS.modelParameters, JSON.stringify(modelParameters))
  const overridesSaved = persist(KEYS.modelOverrides, JSON.stringify(modelOverrides))
  changeModelContext({ modelParameters, modelOverrides })
  return paramsSaved && overridesSaved
}
const updateModelParameters = (change: Partial<ModelParameters>, state = useSettings.getState()) => {
  const { key } = getChatModelContext(state)
  saveProfile(key, state.modelOverrides[key] ?? {}, { ...state.modelParameters[key], ...change })
}
// v1 wrote entire snapshots on selection. Only non-default fields carry evidence of an edit.
export function migrateProfiles(connections: Connection[], selected: string) {
  const s = useSettings.getState()
  const overrides = { ...s.modelOverrides },
    parameters = { ...s.modelParameters }
  const legacyKeys = new Set([...Object.keys(overrides), ...Object.keys(parameters)])
  const anchor = modelConfigKey(s.baseUrl, s.chatModel, s.chatProtocol)
  if (!read(storageKey('profiles-v2')) && s.chatModel && !parameters[anchor]) {
    parameters[anchor] = {
      contextBudget: s.contextBudget,
      maxOutputTokens: s.maxOutputTokens,
      thinkingBudget: s.thinkingBudget,
      thinkingLevel: (read(KEYS.thinkingLevel) ?? 'auto') as ThinkingLevel,
    }
    legacyKeys.add(anchor)
  }
  for (const old of legacyKeys) {
    // Old managed scopes included a vendor name and a credential-only revision.
    if (old.startsWith('[')) {
      try {
        const [, id, revision, base, protocol, model] = JSON.parse(old)
        const target = connections.find((c) => c.managed && c.id === id &&
          c.previousRevision && c.previousRevision === revision && c.baseUrl === base && c.protocol === protocol)
        if (target && typeof model === 'string') {
          const key = scopedKey(target, model)
          if (overrides[old]) {overrides[key] ??= overrides[old]}
          if (parameters[old]) {parameters[key] ??= parameters[old]}
          Reflect.deleteProperty(overrides, old)
          Reflect.deleteProperty(parameters, old)
        }
      } catch {
        // Leave unrecognized settings untouched.
      }
      continue
    }
    const [base, protocol, id] = old.split('\0')
    if (!id) {
      continue
    }
    const matches = connections.filter(
      (c) => normalizeBaseUrl(c.baseUrl) === base && c.protocol === protocol
    )
    const target =
      matches.find((c) => c.id === selected) ??
      matches.find((c) => c.models.includes(id)) ??
      matches[0]
    if (!target) {
      continue
    }
    const key = scopedKey(target, id)
    if (overrides[old]) {
      overrides[key] ??= overrides[old]
    }
    const v = parameters[old]
    if (v) {
      parameters[key] ??= {
        ...(v.contextBudget && v.contextBudget !== 32768 ? { contextBudget: v.contextBudget } : {}),
        ...(v.maxOutputTokens && v.maxOutputTokens !== 4096
          ? { maxOutputTokens: v.maxOutputTokens }
          : {}),
        ...(v.thinkingLevel && v.thinkingLevel !== 'medium'
          ? { thinkingLevel: v.thinkingLevel }
          : {}),
        ...(v.thinkingBudget && v.thinkingBudget !== 1024 && v.thinkingBudget !== 4096
          ? { thinkingBudget: v.thinkingBudget }
          : {}),
      }
    }
    Reflect.deleteProperty(overrides, old)
    Reflect.deleteProperty(parameters, old)
  }
  persist(KEYS.modelParameters, JSON.stringify(parameters))
  persist(KEYS.modelOverrides, JSON.stringify(overrides))
  persist(storageKey('profiles-v2'), '1')
  useSettings.setState({ modelParameters: parameters, modelOverrides: overrides })
}
export const setDefaultPermissionMode = (defaultPermissionMode: PermissionMode) => {
  persist(KEYS.defaultPermissionMode, defaultPermissionMode)
  useSettings.setState({ defaultPermissionMode })
}

export const setBaseUrl = (value: string) => {
  const baseUrl = normalizeBaseUrl(value)
  persist(KEYS.baseUrl, baseUrl)
  changeModelContext({ baseUrl })
}
export const setChatProtocol = (chatProtocol: ChatProtocol) => {
  persist(KEYS.chatProtocol, chatProtocol)
  changeModelContext({ chatProtocol })
}
export const setChatModel = (chatModel: string) => {
  const state = useSettings.getState()
  const c = state.connections.find((item) => item.id === state.chatId && item.baseUrl === state.baseUrl)
  const chatProtocol = c ? chatProtocolFor(c,chatModel) : state.chatProtocol
  persist(KEYS.chatProtocol, chatProtocol)
  persist(KEYS.chatModel, chatModel)
  changeModelContext({ chatModel,chatProtocol })
}
export const setImageModel = (imageModel: string) => {
  persist(KEYS.imageModel, imageModel)
  useSettings.setState({ imageModel })
}
export const setMode = (mode: AppMode) => {
  persist(KEYS.mode, mode)
  useSettings.setState({ mode })
}
export const setImageCount = (imageCount: number) => {
  const value = Math.min(4, Math.max(1, Math.round(imageCount)))
  persist(KEYS.imageCount, String(value))
  useSettings.setState({ imageCount: value })
}
export const setImageSize = (imageSize: string) => {
  persist(KEYS.imageSize, imageSize)
  useSettings.setState({ imageSize })
}
export const setImageFormat = (imageFormat: ImageFormat) => {
  persist(KEYS.imageFormat, imageFormat)
  useSettings.setState({ imageFormat })
}
export const setImageQuality = (imageQuality: ImageQuality) => {
  persist(KEYS.imageQuality, imageQuality)
  useSettings.setState({ imageQuality })
}
export const setModelOverride = (key: string, override: ModelCapabilityOverride | null) => {
  const current = useSettings.getState().modelOverrides
  const modelOverrides = override
    ? { ...current, [key]: override }
    : Object.fromEntries(Object.entries(current).filter(([existing]) => existing !== key))
  persist(KEYS.modelOverrides, JSON.stringify(modelOverrides))
  changeModelContext({ modelOverrides })
}

export const restoreModelRecommendation = (
  baseUrl: string,
  model: string,
  protocol: ChatProtocol = 'anthropic'
) => setModelOverride(modelConfigKey(baseUrl, model, protocol), null)

export const setLocale = (locale: Locale) => {
  write(KEYS.locale, locale)
  useSettings.setState({ locale })
}

export const setLocation = (value: UserLocation | null) => {
  const location = normalizeLocation(value)
  write(KEYS.location, location ? JSON.stringify(location) : null)
  useSettings.setState({ location })
}

export const setThemePreference = (themePreference: ThemePreference) => {
  write(KEYS.themePreference, themePreference)
  useSettings.setState({ themePreference })
}

export const setChatMemory = (chatMemory: Settings['chatMemory']) => {
  write(KEYS.chatMemory, chatMemory)
  useSettings.setState({ chatMemory })
}

export const setTranscriptView = (transcriptView: TranscriptViewMode) => {
  write(KEYS.transcriptView, transcriptView)
  useSettings.setState({ transcriptView })
}

export const setCollapseTiming = (collapseTiming: CollapseTiming) => {
  write(KEYS.collapseTiming, collapseTiming)
  useSettings.setState({ collapseTiming })
}

export const setFoldedReplies = (foldedReplies: FoldedReplies) => {
  write(KEYS.foldedReplies, foldedReplies)
  useSettings.setState({ foldedReplies })
}

export const setImageWorkspaceSaveMode = (imageWorkspaceSaveMode: ImageWorkspaceSaveMode) => {
  write(KEYS.imageWorkspaceSaveMode, imageWorkspaceSaveMode)
  useSettings.setState({ imageWorkspaceSaveMode })
}

export const setImagePromptSaveMode = (imagePromptSaveMode: ImagePromptSaveMode) => {
  write(KEYS.imagePromptSaveMode, imagePromptSaveMode)
  useSettings.setState({ imagePromptSaveMode })
}

export const setChatFontSize = (value: number) => {
  if (!Number.isInteger(value)) {
    return
  }
  const chatFontSize = Math.min(CHAT_FONT_SIZE.max, Math.max(CHAT_FONT_SIZE.min, value))
  write(KEYS.chatFontSize, String(chatFontSize))
  useSettings.setState({ chatFontSize })
}

const setFontFamily = (key: string, field: 'chatFontFamily' | 'codeFontFamily' | 'terminalFontFamily', value: string) => {
  const fontFamily = value.trim()
  write(key, fontFamily || null)
  useSettings.setState({ [field]: fontFamily } as Partial<Settings>)
}

export const setChatFontFamily = (value: string) =>
  setFontFamily(KEYS.chatFontFamily, 'chatFontFamily', value)

export const setCodeFontFamily = (value: string) =>
  setFontFamily(KEYS.codeFontFamily, 'codeFontFamily', value)

export const setTerminalFontFamily = (value: string) =>
  setFontFamily(KEYS.terminalFontFamily, 'terminalFontFamily', value)

export const setCodeFontSize = (value: number) => {
  if (!Number.isFinite(value)) {
    return
  }
  const codeFontSize = Math.min(CODE_FONT_SIZE.max, Math.max(CODE_FONT_SIZE.min, Math.round(value)))
  write(KEYS.codeFontSize, String(codeFontSize))
  useSettings.setState({ codeFontSize })
}

export const setTerminalFontSize = (value: number) => {
  if (!Number.isFinite(value)) {
    return
  }
  const terminalFontSize = Math.min(
    TERMINAL_FONT_SIZE.max,
    Math.max(TERMINAL_FONT_SIZE.min, Math.round(value))
  )
  write(KEYS.terminalFontSize, String(terminalFontSize))
  useSettings.setState({ terminalFontSize })
}

export const setApiKey = (apiKey: string | null) => {
  // Retain the legacy setter for runtime compatibility, but never persist keys
  // through the retired plaintext setting.
  write(KEYS.apiKey, null)
  useSettings.setState({ apiKey })
}

export const setSaveKeysInBrowser = (saveKeysInBrowser: boolean) => {
  write(KEYS.saveKeysInBrowser, String(saveKeysInBrowser))
  useSettings.setState({ saveKeysInBrowser })
}

export const setVaultPolicy = (change: Partial<VaultPolicy>) => {
  const vaultPolicy = { ...readVaultPolicy(), ...change }
  if (!write(KEYS.vaultPolicy, JSON.stringify(vaultPolicy))) {
    return false
  }
  useSettings.setState({ vaultPolicy })
  return true
}

/** Remove only this application's settings from the current origin. */
export const clearLocalSettings = async () => {
  await clearAllKeyVaultSessionResumes()
  removeStorageKey(storageKey('profiles-v2'))
  removeStorageKey(storageKey('connections'))
  removeStorageKey(vaultStorageKey)
  removeStorageKey(storageKey('connection-keys'), getStorageArea('session'))
  removeStorageKey(storageKey('dismissed-tool-notices'), getStorageArea('session'))
  for (const key of Object.values(KEYS)) {
    removeStorageKey(key)
  }
}

export const setThinkingLevel = (thinkingLevel: ThinkingLevel, state = useSettings.getState()) => {
  const defaults = useSettings.getState()
  if (state.chatId === defaults.chatId && state.chatModel === defaults.chatModel) {
    persist(KEYS.thinkingLevel, thinkingLevel)
  }
  updateModelParameters({ thinkingLevel }, state)
}
export const setThinkingBudget = (thinkingBudget: number) => {
  if (!Number.isFinite(thinkingBudget)) {
    return
  }
  const value = Math.min(1000000, Math.max(256, Math.round(thinkingBudget)))
  persist(KEYS.thinkingBudget, String(value))
  updateModelParameters({ thinkingBudget: value })
}
export const setContextBudget = (contextBudget: number) => {
  if (!Number.isFinite(contextBudget)) {
    return
  }
  const value = Math.min(1000000, Math.max(1024, Math.round(contextBudget)))
  persist(KEYS.contextBudget, String(value))
  updateModelParameters({ contextBudget: value })
}
export const setMaxOutputTokens = (maxOutputTokens: number) => {
  if (!Number.isFinite(maxOutputTokens)) {
    return
  }
  const value = Math.min(Number.MAX_SAFE_INTEGER, Math.max(128, Math.round(maxOutputTokens)))
  persist(KEYS.maxOutputTokens, String(value))
  updateModelParameters({ maxOutputTokens: value })
}
export const restoreModelParameters = () => {
  const state = useSettings.getState(),
    { key } = getChatModelContext(state)
  saveProfile(key, state.modelOverrides[key] ?? {}, {})
}

export const setSiderCollapsed = (siderCollapsed: boolean) => {
  write(KEYS.siderCollapsed, String(siderCollapsed))
  useSettings.setState({ siderCollapsed })
}

export const connectionSettings = (
  connections: Connection[],
  chatId: string,
  imageId: string,
  chatModel: string,
  imageModel: string
) => {
  const chat = connections.find((c) => c.id === chatId)
  const image = connections.find((c) => c.id === imageId)
  const baseUrl = chat?.baseUrl ?? DEFAULT_BASE_URL
  const chatProtocol = chat ? chatProtocolFor(chat, chatModel) : 'openai'
  return {
    baseUrl,
    chatProtocol,
    chatModel,
    connections,
    chatId,
    imageId,
    apiKey: chat?.key ?? null,
    imageKey: image?.key ?? '',
    imageBaseUrl: image?.baseUrl ?? DEFAULT_BASE_URL,
    imageModel,
  }
}

export const applyConnections = (...args: Parameters<typeof connectionSettings>) => {
  const change = connectionSettings(...args)
  const { chatModel, imageModel, chatProtocol, baseUrl } = change
  write(KEYS.apiKey, null)
  persist(KEYS.baseUrl, baseUrl)
  persist(KEYS.chatProtocol, chatProtocol)
  persist(KEYS.chatModel, chatModel)
  persist(KEYS.imageModel, imageModel)
  changeModelContext(change)
}
