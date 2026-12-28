import * as v from 'valibot'
import { effortLevels } from '../models/detection.js'

// Only bounded labels are ever shared. Discard paths, URLs, credential-like strings,
// control characters and markup, including on legacy records and ZIP import.
export function safeLabel(value: unknown, key?: string): string | undefined {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > 512 ||
    (key && value.includes(key))
  ) {
    return
  }
  const text = value.trim()
  if (
    !/^[\p{L}\p{M}\p{N}~_][\p{L}\p{M}\p{N}_.~+():/ [\]（）·-]*$/u.test(text) ||
    /[:~]\/|\/\/|\s\/|(?:^|[\s/])(?:sk-|AIza|ghp_|Bearer\b|Authorization\b|Cookie\b|API[_ -]?KEY\b|(?:password|secret|(?:access[_ -]?)?token)\s*:)/i.test(
      text
    )
  ) {
    return
  }
  return text
}
export function workspaceLabel(name: unknown, key?: string) {
  const text = safeLabel(name, key)
  return text && text.length <= 96 && !text.includes('/') ? text : undefined
}

const count = v.pipe(v.number(), v.safeInteger(), v.minValue(0))
const label = v.optional(
  v.pipe(
    v.string(),
    v.check((x) => safeLabel(x) === x)
  )
)
const source = v.picklist([
  'official',
  'reference',
  'manual',
  'gateway',
  'tested',
  'recommended',
  'unknown',
])
const state = v.picklist([
  'enabled',
  'supported_disabled',
  'limited',
  'authorization_required',
  'unknown',
  'unsupported',
  'provider_default',
])
const feature = v.object({
  state,
  source,
  evidence: v.optional(source),
  reason: v.optional(v.picklist(['protocol', 'manual', 'auto'])),
})
const limit = v.optional(v.object({ value: count, source }))
const level = v.picklist([...effortLevels, 'auto', 'on'])
const permission = v.picklist(['ask', 'full'])
const names = v.pipe(
  v.array(
    v.pipe(
      v.string(),
      v.regex(/^[\w.-]{1,128}$/),
      v.check((x) => !!safeLabel(x))
    )
  ),
  v.maxLength(256)
)
const profile = v.object({
  configured: label,
  request: label,
  protocol: v.picklist(['openai', 'responses', 'anthropic', 'gemini']),
  window: limit,
  maxInput: limit,
  maxOutput: limit,
  windowCap: v.optional(count),
  inputCap: v.optional(count),
  outputCap: v.optional(count),
  room: v.optional(count),
  savedInput: v.optional(count),
  savedOutput: v.optional(count),
  autoInput: v.optional(count),
  autoOutput: v.optional(count),
  input: count,
  output: count,
  tools: feature,
  vision: feature,
  streaming: feature,
  thinking: feature,
  search: feature,
  links: feature,
  level: v.optional(level),
  levels: v.pipe(v.array(level), v.maxLength(effortLevels.length + 2)),
  temperature: v.optional(v.pipe(v.number(), v.finite())),
  topP: v.optional(v.pipe(v.number(), v.finite())),
  thinkingBudget: v.optional(count),
  adaptive: v.optional(v.boolean()),
  summaryRequested: v.optional(v.boolean()),
})
const snapshot = v.object({
  version: v.literal(1),
  profile,
  mode: v.picklist(['chat', 'advanced']),
  provider: label,
  providerHidden: v.optional(v.boolean()),
  imageActions: v.optional(v.boolean()),
  reportedInput: v.optional(count),
  reportedOutput: v.optional(count),
  attempts: count,
  toolRounds: count,
  workspace: v.object({
    name: v.optional(
      v.pipe(
        v.string(),
        v.check((x) => workspaceLabel(x) === x)
      )
    ),
    binding: v.picklist(['none', 'reauthorize', 'authorized', 'unavailable']),
    access: state,
    permission,
    read: names,
    write: names,
    confirm: names,
  }),
  hosted: names,
  plugins: v.optional(
    v.pipe(
      v.array(
        v.object({
          name: v.pipe(
            v.string(),
            v.regex(/^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/),
            v.check((x) => !!safeLabel(x))
          ),
          grants: v.pipe(
            v.array(v.picklist(['read', 'read-write', 'network', 'model', 'sendMessage'])),
            v.maxLength(4)
          ),
        })
      ),
      v.maxLength(64)
    )
  ),
  omittedPlugins: v.optional(names),
  search: feature,
  links: feature,
  attachments: v.picklist(['files_api', 'images_only', 'none']),
  compression: v.picklist(['auto', 'local', 'trim']),
  history: v.picklist(['full', 'summary', 'partial', 'excerpt', 'trimmed']),
  shortened: v.boolean(),
  previouslyCompacted: v.boolean(),
  input: count,
  estimatedInput: count,
})
export type RuntimeSnapshot = v.InferOutput<typeof snapshot>
export type RequestProfile = v.InferOutput<typeof profile>
export type Feature = v.InferOutput<typeof feature>
export type CapabilityState = Feature['state']
export type Source = Feature['source']

/** Ignore malformed optional extensions. v.object strips foreign fields at every level. */
export function readRuntime(value: unknown) {
  if (!value) {
    return
  }
  const result = v.safeParse(snapshot, value, { abortEarly: true })
  return result.success ? result.output : undefined
}
