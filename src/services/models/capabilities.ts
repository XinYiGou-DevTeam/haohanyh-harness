import type {
  Connection,
  ModelCapabilityOverride as Caps,
  ModelParameters,
  ThinkingLevel,
} from '../settings.js'
import {
  chatProtocolFor,
  formats,
  isEffortLevel,
  openAIEfforts,
  positive,
  standardEfforts,
  testedKind,
} from './detection.js'
import { modelLimits, recommendedTools } from './modelLimits.js'
import { openRouterToolSupport } from './modelToolSupport.generated.js'
import { identify, lookup, suggestedReasoning } from './registry.js'
const minimum = (...values: unknown[]) => {
  const limits = values.filter(positive)
  return limits.length ? Math.min(...limits) : undefined
}
export const inputRoom = (cap: Caps, output: number) =>
  Math.min(
    cap.maxInputTokens ?? Infinity,
    cap.contextWindow
      ? Math.max(1, cap.contextWindow - output - Math.ceil(cap.contextWindow * 0.05))
      : Infinity
  )
export function modelIdentity(c: Connection, id: string, manual?: Caps) {
  const info = c.catalog?.find((m) => m.id === id)
  // Display names and owners may identify a family, but never set default budgets.
  const defaults = identify(id)
  const identity = defaults.family === 'Compatible' && info?.name ? identify(info.name) : defaults
  const family = identity.family === 'Compatible' ? identify(info?.ownedBy ?? c.name) : identity
  const kind = manual?.kind ?? info?.kind ?? testedKind(c, id)
  const image = kind ? kind === 'image' : identity.image
  return {
    info,
    family,
    defaults,
    image,
    ambiguous: !kind && !c.managed && identity.family === 'Compatible',
  }
}

// Older catalogs and profiles stored xhigh under the internal name ultra.
function normalizeEfforts(source: Caps): Caps {
  const values = source.reasoningEffortValues
  const map = source.reasoningEffortMap
  if (!Array.isArray(values) || map?.ultra !== 'xhigh' || values.includes('xhigh')) {
    return source
  }
  const next = { ...map }
  delete next.ultra
  return {
    ...source,
    reasoningEffortValues: values.map((level) => (level === 'ultra' ? 'xhigh' : level)),
    reasoningEffortMap: next,
  }
}

export function resolveModel(
  c: Connection,
  id: string,
  manual: Caps = {},
  params: Partial<ModelParameters> = {},
  protocol = chatProtocolFor(c, id)
) {
  const { info, family, defaults, image } = modelIdentity(c, id, manual)
  const { entry, cap: native, direct } = lookup(id, c.baseUrl, protocol)
  const gateway: Caps = {
    ...(c.managed && protocol === 'openai' && c.visionModels?.includes(id)
      ? { supportsVision: true }
      : {}),
    ...normalizeEfforts(info?.capabilities ?? {}),
  }
  // Cached catalogs and imported files may still contain provider length fields.
  delete gateway.contextWindow
  delete gateway.maxInputTokens
  delete gateway.maxOutputTokens
  // Tool recommendations require the exact ID in this connection's catalog.
  // A saved alias, display name or successful text request is insufficient.
  const toolRoute = !image && (!info?.protocols || info.protocols.includes(protocol))
  if (!toolRoute) {
    delete native.supportsTools
    if (gateway.supportsTools === true) {
      delete gateway.supportsTools
    }
  }
  const upstream = c.upstreamBaseUrl ?? c.baseUrl
  const router = /^https:\/\/openrouter\.ai(?:\/|$)/i.test(upstream)
  // lookup returns a fresh copy. Only import the tool flag from a managed
  // upstream, leaving all native generation settings tied to the actual route.
  if (toolRoute && gateway.supportsTools === undefined) {
    const support = router
      ? openRouterToolSupport[id.toLowerCase()]
      : c.upstreamBaseUrl
        ? lookup(id, upstream, protocol).cap.supportsTools
        : native.supportsTools
    if (typeof support === 'boolean') {
      native.supportsTools = support
    }
  }
  const suggestTools =
    toolRoute &&
    !!info &&
    !router &&
    native.supportsTools === undefined &&
    gateway.supportsTools === undefined &&
    recommendedTools(c, id, protocol)
  if (
    gateway.reasoningEffortValues?.length &&
    (protocol === 'openai' || protocol === 'responses')
  ) {
    gateway.thinkingProtocol ??= 'openai-effort'
  }
  // 网关声明（包括空档位列表）及用户手动配置优先，不能被推荐值扩展。
  const suggested =
    !image &&
    !native.thinkingProtocol &&
    ![gateway, manual].some(
      (source) =>
        source.thinkingProtocol ||
        source.supportsThinking === false ||
        source.reasoningEffortValues ||
        source.thinkingLevels
    )
      ? suggestedReasoning(id, c.baseUrl, protocol)
      : undefined
  const verifiedCheck = c.checks?.find(
    (m) =>
      m.id === id &&
      m.status === 'ok' &&
      (m.protocol ?? c.protocol) === (image ? 'images' : protocol)
  )
  const verified = verifiedCheck?.status === 'ok'
  const detected: Caps = {
    ...suggested,
    ...native,
    ...(suggestTools ? { supportsTools: true } : {}),
    ...gateway,
  }
  const cap: Caps = { ...detected, ...normalizeEfforts(manual) }
  if (verified && !image && manual.supportsStreaming !== false) {
    cap.supportsStreaming = true
  }
  for (const k of [
    'supportsVision',
    'supportsTools',
    'supportsStreaming',
    'supportsThinking',
  ] as const) {
    if (gateway[k] === false || native[k] === false) {
      cap[k] = false
    }
  }
  if (gateway.outputTokenField || native.outputTokenField) {
    cap.outputTokenField = gateway.outputTokenField ?? native.outputTokenField
  }
  const fixed = gateway.thinkingProtocol ?? native.thinkingProtocol
  if (fixed && manual.thinkingProtocol !== 'none') {
    cap.thinkingProtocol = fixed
  }
  const format = cap.thinkingProtocol
  const allowed =
    format && formats[protocol].includes(format) && cap.supportsThinking !== false && !image
  let levels: ThinkingLevel[] = []
  if (allowed) {
    cap.supportsThinking = true
    cap.supportsThinkingBudget = format === 'anthropic-budget' || format === 'gemini-budget'
    const ceiling = gateway.reasoningEffortValues ?? native.reasoningEffortValues
    // The old catalog shortcut saved exactly these three levels without a custom map.
    const legacyDefault =
      !ceiling &&
      manual.thinkingProtocol === 'openai-effort' &&
      manual.supportsThinking &&
      !manual.reasoningEffortMap &&
      Array.isArray(manual.reasoningEffortValues) &&
      manual.reasoningEffortValues.length === standardEfforts.length &&
      standardEfforts.every((level, index) => manual.reasoningEffortValues?.[index] === level)
    const candidates = legacyDefault
      ? openAIEfforts
      : (cap.reasoningEffortValues ?? cap.thinkingLevels)
    const efforts = [...new Set(Array.isArray(candidates) ? candidates : [])].filter(
      (l) =>
        (!ceiling || ceiling.includes(l)) &&
        (!native.reasoningEffortValues || native.reasoningEffortValues.includes(l)) &&
        isEffortLevel(l)
    )
    cap.reasoningEffortValues = efforts
    if (ceiling) {
      cap.reasoningEffortMap = gateway.reasoningEffortMap ?? native.reasoningEffortMap
    }
    levels = [
      'auto',
      ...(format.endsWith('-toggle') || cap.supportsThinkingBudget
        ? (['none', 'on'] as ThinkingLevel[])
        : efforts),
    ]
  } else if (format && format !== 'automatic') {
    cap.supportsThinking = false
    cap.thinkingProtocol = 'none'
  }
  const selected = params.thinkingLevel
  // Only migrate the old alias on profiles that used it. A new, unsupported Ultra
  // selection should return to auto just like any other unavailable effort.
  const legacyXHigh =
    selected === 'ultra' &&
    (manual.reasoningEffortMap?.ultra === 'xhigh' ||
      info?.capabilities?.reasoningEffortMap?.ultra === 'xhigh' ||
      native.reasoningEffortValues?.includes('xhigh') ||
      suggested?.reasoningEffortValues?.includes('xhigh'))
  const thinkingLevel =
    selected && levels.includes(selected)
      ? selected
      : legacyXHigh && levels.includes('xhigh')
        ? 'xhigh'
        : 'auto'
  const limits = image ? undefined : modelLimits(c, id, thinkingLevel === 'none')
  cap.contextWindow = minimum(limits?.context, manual.contextWindow)
  cap.maxInputTokens = minimum(limits?.input, manual.maxInputTokens)
  cap.maxOutputTokens = minimum(limits?.output, manual.maxOutputTokens)
  const automaticOutput =
    cap.maxOutputTokens ??
    limits?.budget ??
    Math.min(
      defaults.output || 4096,
      cap.contextWindow ? Math.floor(cap.contextWindow / 3) : Infinity
    )
  const maxOutputTokens = Math.max(
    1,
    Math.min(
      positive(params.maxOutputTokens) ? params.maxOutputTokens : automaticOutput,
      cap.maxOutputTokens ?? Infinity,
      cap.contextWindow ? Math.floor(cap.contextWindow * 0.9) : Infinity
    )
  )
  const availableInput = inputRoom(cap, maxOutputTokens)
  const automaticInput = defaults.input || 32768
  const contextBudget = Math.min(
    positive(params.contextBudget) ? params.contextBudget : automaticInput,
    availableInput
  )
  const thinkingBudget = Math.max(
    format === 'anthropic-budget' ? 1024 : 1,
    Math.min(
      positive(params.thinkingBudget)
        ? params.thinkingBudget
        : Math.min(8192, Math.floor(maxOutputTokens / 3)),
      maxOutputTokens - 1,
      format === 'gemini-budget' ? 24576 : Infinity
    )
  )
  const thinking = thinkingLevel !== 'auto' && thinkingLevel !== 'none'
  const source: 'tested' | 'manual' | 'gateway' | 'official' | 'unknown' | 'recommended' =
    Object.keys(manual).length || Object.keys(params).length
      ? 'manual'
      : verified
        ? 'tested'
        : Object.keys(gateway).length
          ? 'gateway'
          : suggested || suggestTools
            ? 'recommended'
            : entry
              ? 'official'
              : family.family === 'Compatible'
                ? 'unknown'
                : 'recommended'
  const origin = (field: keyof Caps, includeOverride = true) => {
    if (gateway[field] === false || native[field] === false) {
      return gateway[field] === false ? 'gateway' : 'official'
    }
    if (includeOverride && manual[field] !== undefined) {
      return 'manual'
    }
    if (verified && field === 'supportsStreaming') {
      return 'tested'
    }
    if (gateway[field] !== undefined) {
      return 'gateway'
    }
    if (field === 'supportsTools' && suggestTools) {
      return 'recommended'
    }
    if (native[field] !== undefined) {
      return direct || field === 'supportsTools' ? 'official' : 'tested'
    }
    if (suggested && (field === 'supportsThinking' || suggested[field] !== undefined)) {
      return 'recommended'
    }
    return 'unknown'
  }
  cap.source = source
  return {
    protocol,
    cap,
    detected,
    automaticInput,
    automaticOutput,
    entry,
    limits,
    availableInput: Number.isFinite(availableInput) ? availableInput : undefined,
    direct,
    info,
    gateway,
    verified,
    source,
    family: family.family,
    image,
    levels,
    thinking,
    origin,
    parameters: {
      maxOutputTokens,
      contextBudget,
      thinkingLevel,
      thinkingBudget,
    } satisfies ModelParameters,
  }
}
