import * as v from 'valibot'
import { providerBaseUrl } from '../api/providerUrl.js'
import { effortLevels, thinkFormats } from '../models/detection.js'
import { providerCatalog } from '../models/registry.js'
import {
  normalizeBaseUrl,
  type Connection,
  type ModelCapabilityOverride,
  type ModelParameters,
} from '../settings.js'

export const nativeFormat = 'haohanyh-model-assets'
export type AssetFormat = 'native' | 'cc-switch' | 'magpie'
export type Profile = {
  id: string
  manual?: ModelCapabilityOverride
  params?: Partial<ModelParameters>
}
export type Asset = Pick<
  Connection,
  | 'name'
  | 'baseUrl'
  | 'key'
  | 'protocol'
  | 'modelProtocols'
  | 'providerId'
  | 'models'
  | 'aliases'
  | 'enabledModels'
  | 'catalog'
  | 'defaults'
> & {
  profiles?: Profile[]
  selected?: Connection['defaults']
}
export type ExportAsset = Asset & { id: string }
export const record = (x: unknown): Record<string, unknown> =>
  x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {}
export const array = (x: unknown): unknown[] => (Array.isArray(x) ? x : [])
export const str = (x: unknown) => (typeof x === 'string' ? x.trim() : '')
export const strings = (x: unknown) => array(x).map(str).filter(Boolean)
export const unique = (items: string[]) => [...new Set(items)]
export const maxConnections = 1000
export const maxModels = 50000
export const maxBytes = 64 * 1024 * 1024

const text = v.pipe(
  v.string(),
  v.trim(),
  v.nonEmpty(),
  v.maxLength(2048),
  v.check((x) => ![...x].some((c) => c < ' '))
)
const number = v.pipe(v.number(), v.safeInteger(), v.minValue(1))
const level = v.picklist([...effortLevels, 'auto', 'on'])
const kind = v.picklist(['chat', 'image'])
const params = v.partial(
  v.object({
    thinkingLevel: level,
    contextBudget: number,
    maxOutputTokens: number,
    thinkingBudget: number,
  })
)
const caps = v.partial(
  v.object({
    kind,
    maxInputTokens: number,
    contextWindow: number,
    maxOutputTokens: number,
    preserveReasoning: v.boolean(),
    requestReasoningSummary: v.boolean(),
    supportsThinking: v.boolean(),
    thinkingLevels: v.array(level),
    supportsThinkingBudget: v.boolean(),
    thinkingBudget: number,
    supportsSearch: v.boolean(),
    supportsVision: v.boolean(),
    supportsStreaming: v.boolean(),
    supportsTemperature: v.boolean(),
    temperature: v.number(),
    topP: v.number(),
    supportsTools: v.boolean(),
    supportsDeepseekTools: v.boolean(),
    supportsDeepseekExtensions: v.boolean(),
    supportsTopP: v.boolean(),
    reasoningEffortValues: v.array(level),
    thinkingProtocol: v.picklist(thinkFormats),
    reasoningEffortMap: v.record(level, v.string()),
    outputTokenField: v.picklist(['max_tokens', 'max_completion_tokens']),
    maxContextOverride: v.boolean(),
    source: v.string(),
    updatedAt: v.string(),
  })
)
const defaults = v.partial(v.object({ chat: text, image: text }))
const shape = v.object({
  name: text,
  baseUrl: text,
  protocol: v.picklist(['openai', 'anthropic', 'gemini', 'responses']),
  modelProtocols: v.optional(v.record(text, v.picklist(['openai', 'anthropic', 'responses']))),
  providerId: v.optional(text),
  key: v.optional(
    v.pipe(
      v.string(),
      v.trim(),
      v.maxLength(16384),
      v.check((k) => k !== '@local' && ![...k].some((c) => c < ' '))
    ),
    ''
  ),
  models: v.array(text),
  aliases: v.optional(v.array(text)),
  enabledModels: v.optional(v.array(text)),
  catalog: v.optional(
    v.array(
      v.object({
        id: text,
        name: v.optional(v.string()),
        ownedBy: v.optional(v.string()),
        kind: v.optional(kind),
        protocols: v.optional(
          v.array(v.picklist(['openai', 'responses', 'anthropic', 'gemini', 'images']))
        ),
        capabilities: v.optional(caps),
      })
    )
  ),
  defaults: v.optional(defaults),
  selected: v.optional(defaults),
  profiles: v.optional(
    v.array(v.object({ id: text, manual: v.optional(caps), params: v.optional(params) }))
  ),
})

// Only portable fields cross the boundary. IDs, managed routes and test results stay local.
export function cleanAsset(input: unknown): Asset {
  const asset = v.parse(shape, input, { abortEarly: true })
  asset.baseUrl = normalizeBaseUrl(providerBaseUrl(asset.baseUrl).href)
  asset.providerId ??= providerCatalog.find((preset) => preset.baseUrl === asset.baseUrl)?.id
  const ids = new Set([...asset.models, ...(asset.aliases ?? [])])
  asset.models = [...ids]
  if (asset.modelProtocols) {
    asset.modelProtocols = Object.fromEntries(
      Object.entries(asset.modelProtocols).filter(([id]) => ids.has(id))
    )
  }
  asset.enabledModels =
    asset.enabledModels && unique(asset.enabledModels.filter((id) => ids.has(id)))
  asset.aliases = asset.aliases && unique(asset.aliases)
  asset.catalog = asset.catalog?.filter((m) => ids.has(m.id))
  asset.profiles = asset.profiles?.filter((m) => ids.has(m.id))
  for (const pair of [asset.selected, asset.defaults]) {
    if (pair?.chat && !ids.has(pair.chat)) {
      pair.chat = undefined
    }
    if (pair?.image && !ids.has(pair.image)) {
      pair.image = undefined
    }
  }
  return asset
}

// Claude Code and Magpie take an Anthropic root and append /v1/messages themselves.
export function externalBase(input: string, protocol: Connection['protocol']) {
  let base = input
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/(chat\/completions|responses|messages)$/, '')
  if (!base) {
    return ''
  }
  if (protocol === 'anthropic' && !base.endsWith('/v1')) {
    base += '/v1'
  }
  if (protocol === 'gemini' && !/\/v\d+(?:alpha|beta)?$/.test(base)) {
    base += '/v1beta'
  }
  return base
}

export function modelData(a: Asset) {
  const info = new Map(a.catalog?.map((m) => [m.id, m]))
  const custom = new Map(a.profiles?.map((m) => [m.id, m.manual]))
  const selected = new Set(a.enabledModels ?? a.models)
  const ids = a.models.filter((id) => selected.has(id))
  const preferred = [a.selected?.chat, a.defaults?.chat].find((id) => id && selected.has(id))
  return {
    ids,
    first: preferred ?? ids[0],
    info,
    cap: (id: string) => ({ ...info.get(id)?.capabilities, ...custom.get(id) }),
  }
}
