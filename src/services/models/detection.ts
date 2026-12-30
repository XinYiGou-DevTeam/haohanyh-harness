import type {
  ModelCapabilityOverride as Caps,
  ChatProtocol,
  Connection,
  ModelProtocol,
} from '../settings.js'
export type ModelInfo = {
  id: string
  name?: string
  ownedBy?: string
  kind?: 'image' | 'chat'
  protocols?: ModelProtocol[]
  capabilities?: Caps
}
export const thinkFormats = [
  'none',
  'deepseek-toggle',
  'deepseek-effort',
  'openai-effort',
  'qwen-toggle',
  'anthropic-budget',
  'anthropic-adaptive',
  'gemini-budget',
  'automatic',
] as const
export type ThinkingFormat = (typeof thinkFormats)[number]
export const standardEfforts = ['low', 'medium', 'high'] as const
export const openAIEfforts = [...standardEfforts, 'xhigh', 'max', 'ultra'] as const
export const effortLevels = ['none', 'minimal', ...openAIEfforts] as const
export type EffortLevel = (typeof effortLevels)[number]
export const isEffortLevel = (value: unknown): value is EffortLevel =>
  effortLevels.some((level) => level === value)

export const formats: Record<ChatProtocol, ThinkingFormat[]> = {
  openai: ['deepseek-toggle', 'openai-effort', 'deepseek-effort', 'qwen-toggle'],
  responses: ['openai-effort', 'deepseek-effort'],
  anthropic: ['anthropic-adaptive', 'anthropic-budget', 'deepseek-toggle'],
  gemini: ['gemini-budget'],
}
const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
export const positive = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) > 0
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined)

// Only explicit endpoint names are evidence. A family name or an image input modality is not.
function declaredProtocols(...fields: unknown[]) {
  const result = new Set<ModelProtocol>()
  for (const value of fields.flat()) {
    if (typeof value !== 'string') {
      continue
    }
    const name = value
      .trim()
      .toLowerCase()
      .replace(/^\/?(v1\/)?/, '')
      .replace(/[\s_/-]+/g, '-')
    if (/^(openai|(?:openai-)?(?:chat|chat-completions))$/.test(name)) {
      result.add('openai')
    } else if (/^(openai-)?responses?$/.test(name)) {
      result.add('responses')
    } else if (/^(anthropic|claude)(-messages)?$|^messages$/.test(name)) {
      result.add('anthropic')
    } else if (/^(openai-)?images?(-generations?)?$/.test(name)) {
      result.add('images')
    }
  }
  return result.size ? [...result] : undefined
}

export function chatProtocolsFor(c: Connection, id: string): ChatProtocol[] {
  if (c.protocol === 'gemini') {
    return ['gemini']
  }
  const selected = c.modelProtocols?.[id]
  if (selected === 'openai' || selected === 'responses' || selected === 'anthropic') {
    return [selected]
  }
  const tested = c.checks?.find(
    (m) => m.id === id && (m.status === 'ok' || m.previouslyPassed) && m.protocol !== 'images'
  )
  const declared = c.catalog?.find((m) => m.id === id)?.protocols
  const candidates: ChatProtocol[] = ['openai', 'responses', 'anthropic']
  // Prefer a working route, then the declared endpoints. Never guess from the model name.
  const priority = (p: ChatProtocol) =>
    (tested?.protocol === p ? 4 : 0) + (declared?.includes(p) ? 2 : 0) + (c.protocol === p ? 1 : 0)
  return candidates.sort((a, b) => priority(b) - priority(a))
}

export function chatProtocolFor(c: Connection, id: string): ChatProtocol {
  return chatProtocolsFor(c, id)[0]
}

export function testedKind(c: Connection, id: string) {
  const protocol = c.checks?.find(
    (m) => m.id === id && (m.status === 'ok' || m.previouslyPassed)
  )?.protocol
  return protocol && (protocol === 'images' ? 'image' : 'chat')
}

export function hasSuccessfulCheck(c: Connection, id: string, image: boolean) {
  return (
    c.checks?.some(
      (check) =>
        check.id === id &&
        (check.status === 'ok' || check.previouslyPassed) &&
        (check.protocol === 'images') === image
    ) ?? false
  )
}

// Keep length metadata for offline reference snapshots and file round-trips only.
// New connections never persist provider-supplied token limits.
function readLimits(r: Record<string, unknown>, c: Record<string, unknown>): Caps {
  const limits = record(r.limit),
    top = record(r.top_provider)
  const cap: Caps = {}
  const context = [
    r.contextWindow,
    r.context_window,
    r.context_length,
    r.contextLen,
    c.contextWindow,
    c.context_window,
    limits.context,
    top.context_length,
  ].filter(positive)
  const output = [
    ...[r, c, limits, top].flatMap((fields) => [
      fields.max_output_tokens,
      fields.maxOutputTokens,
      fields.max_completion_tokens,
      fields.maxCompletionTokens,
      fields.output_token_limit,
      fields.outputTokenLimit,
      fields.max_output_length,
      fields.maxOutputLength,
      fields.max_new_tokens,
      fields.maxNewTokens,
    ]),
    limits.output,
    r.max_tokens,
    r.maxTokens,
    limits.max_tokens,
    limits.maxTokens,
  ].filter(positive)
  if (context.length) {
    cap.contextWindow = Math.min(...context)
  }
  if (output.length) {
    cap.maxOutputTokens = Math.min(...output)
  }
  const input = [
    r.maxInputTokens,
    r.max_input_tokens,
    r.inputTokenLimit,
    c.maxInputTokens,
    c.max_input_tokens,
    limits.input,
  ].filter(positive)
  if (input.length) {
    cap.maxInputTokens = Math.min(...input)
  }
  return cap
}

function listedTools(r: Record<string, unknown>, capabilities: Record<string, unknown>) {
  // Explicit denials take precedence over positive flags or a parameter list.
  const flags = [r, capabilities].flatMap((fields) => [
    fields.tools,
    fields.supportsTools,
    fields.supports_tools,
    fields.tool_call,
    fields.tool_calling,
    fields.supports_tool_calls,
    fields.supportsToolCalls,
    fields.function_calling,
    record(fields.tools).supported,
  ])
  if (flags.includes(false)) {
    return false
  }
  const parameters = [
    r.supported_parameters,
    r.supportedParameters,
    capabilities.supported_parameters,
    capabilities.supportedParameters,
  ].find(Array.isArray)
  if (parameters) {
    return parameters.some((value) => typeof value === 'string' && value.toLowerCase() === 'tools')
  }
  if (flags.includes(true) || (Array.isArray(r.capabilities) && r.capabilities.includes('tools'))) {
    return true
  }
  return undefined
}

export function parseListing(
  body: Record<string, unknown> | unknown[],
  protocol: ChatProtocol,
  source: 'connection' | 'file' = 'connection'
): ModelInfo[] {
  const items = Array.isArray(body)
    ? body
    : Array.isArray(body.data)
      ? body.data
      : Array.isArray(body.models)
        ? body.models
        : Object.entries(record(body.models)).map(([id, v]) => ({ ...record(v), id }))
  return items.flatMap((item): ModelInfo[] => {
    const r = record(item),
      c = record(r.capabilities)
    if (
      protocol === 'gemini' &&
      source === 'connection' &&
      Array.isArray(r.supportedGenerationMethods) &&
      !r.supportedGenerationMethods.includes('generateContent') &&
      !r.supportedGenerationMethods.includes('streamGenerateContent')
    ) {
      return []
    }
    const id =
      str(item) ??
      str(r.id) ??
      (protocol === 'gemini' ? str(r.name) : undefined) ??
      str(r.modelName)
    if (!id) {
      return []
    }
    const cap: Caps = source === 'file' ? readLimits(r, c) : {}
    for (const [field, key] of [
      ['supportsVision', 'vision'],
      ['supportsStreaming', 'streaming'],
      ['supportsThinking', 'thinking'],
      ['supportsTemperature', 'temperature'],
      ['supportsTopP', 'top_p'],
    ] as const) {
      const value = [
        c[field],
        r[field],
        c[key],
        c['supports_' + key],
        r['supports_' + key],
        record(c[key]).supported,
      ].find((v) => typeof v === 'boolean')
      if (typeof value === 'boolean') {
        cap[field] = value
      }
    }
    const modalities = r.input_modalities ?? record(r.architecture).input_modalities
    if (Array.isArray(modalities)) {
      cap.supportsVision ??= modalities.includes('image')
    }
    const tools = listedTools(r, c)
    if (tools !== undefined) {
      cap.supportsTools = tools
    }
    const field = c.outputTokenField ?? c.max_tokens_field
    if (field === 'max_tokens' || field === 'max_completion_tokens') {
      cap.outputTokenField = field
    }
    const fmt = c.thinkingProtocol ?? c.thinking_protocol
    if (thinkFormats.some((k) => k === fmt)) {
      cap.thinkingProtocol = fmt as ThinkingFormat
    }
    const levels =
      c.reasoningEffortValues ?? r.reasoning_efforts ?? c.reasoning_efforts ?? c.thinkingLevels
    if (Array.isArray(levels)) {
      cap.reasoningEffortValues = levels.filter(isEffortLevel)
    }
    const protocols = declaredProtocols(
      r.protocol,
      r.protocols,
      r.supported_protocols,
      r.api_format,
      r.endpoint_types,
      r.supported_endpoint_types,
      r.supported_endpoints,
      r.endpoints,
      c.protocol,
      c.protocols,
      c.supported_endpoints
    )
    const outputs = r.output_modalities ?? record(r.architecture).output_modalities
    const kind = c.kind ?? r.kind ?? r.type
    const imageOnly =
      (Array.isArray(outputs) && outputs.includes('image') && !outputs.includes('text')) ||
      (protocols?.length === 1 && protocols[0] === 'images')
    return [
      {
        id,
        name: str(r.display_name) ?? str(r.displayName) ?? str(r.name),
        ownedBy: str(r.owned_by),
        kind:
          kind === 'image' || kind === 'image_generation' || imageOnly
            ? 'image'
            : kind === 'chat' ||
                kind === 'text' ||
                (protocols?.length && !protocols.includes('images'))
              ? 'chat'
              : undefined,
        protocols,
        capabilities: cap,
      },
    ]
  })
}
