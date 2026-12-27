import type { AssistantMessage } from '../chat/types.js'
import { inputRoom, type resolveModel } from '../models/capabilities.js'
import { isEffortLevel, positive } from '../models/detection.js'
import { checkedThinking, requestSummary } from '../models/reasoning.js'
import type { ChatProtocol, ModelCapabilityOverride as Caps, ModelParameters } from '../settings.js'
import { readRuntime, safeLabel, type Feature, type RequestProfile } from './types.js'

type Resolved = ReturnType<typeof resolveModel>
type Field =
  | 'supportsTools'
  | 'supportsStreaming'
  | 'supportsThinking'
  | 'supportsVision'
  | 'supportsSearch'
  | 'supportsDeepseekExtensions'

// An explicit off switch is only actionable when there is independent evidence of support.
export function feature(cap: Caps, field: Field, resolved?: Resolved): Feature {
  const source = resolved?.origin(field) ?? 'unknown'
  const detected =
    field === 'supportsStreaming' && resolved?.verified ? true : resolved?.detected[field]
  const evidence = source === 'manual' ? resolved?.origin(field, false) : undefined
  if (cap[field] === true) {
    if (source === 'manual') {
      return { state: 'enabled', source, evidence, reason: 'manual' }
    }
    return { state: 'enabled', source, reason: resolved ? 'auto' : undefined }
  }
  if (source === 'manual') {
    return {
      state: detected === true ? 'supported_disabled' : 'unknown',
      source,
      evidence,
      reason: 'manual',
    }
  }
  if (
    cap[field] === false &&
    (source === 'gateway' || source === 'official') &&
    (detected === false ||
      resolved?.gateway[field] === false ||
      resolved?.entry?.cap[field] === false)
  ) {
    return { state: 'unsupported', source }
  }
  return { state: 'unknown', source }
}

export function requestProfile(
  reply: AssistantMessage,
  model: string,
  protocol: ChatProtocol,
  cap: Caps,
  contextBudget: number,
  output: number,
  key: string,
  resolved?: Resolved,
  saved?: Partial<ModelParameters>
): RequestProfile {
  // Continuations keep the original model parameters even when the next turn has switched.
  const prior = reply.capabilitySnapshot && readRuntime(reply.runtime)?.profile
  const room = inputRoom(cap, output)
  const cleanModel = safeLabel(model, key)
  const request = protocol === 'gemini' ? cleanModel?.replace(/^models\//, '') : cleanModel
  if (
    prior &&
    prior.request === request &&
    prior.protocol === protocol &&
    prior.output === output &&
    prior.input === Math.min(contextBudget, room)
  ) {
    return prior
  }
  const limits = resolved?.limits
  const limit = (field: 'context' | 'input' | 'output') => {
    const value = limits?.[field]
    return value && limits ? { value, source: limits.sources[field] } : undefined
  }
  const reasoning = {
    model,
    protocol,
    capability: cap,
    thinking: reply.thinking,
    thinkingLevel: reply.thinkingLevel,
    thinkingBudget: reply.thinkingBudget,
    maxOutputTokens: output,
  }
  const fields = checkedThinking(reasoning)
  const thinking = feature(cap, 'supportsThinking', resolved)
  const formatSource = resolved?.origin('thinkingProtocol')
  if (thinking.source === 'unknown' && formatSource) {
    thinking.source = formatSource
  }
  const adaptive =
    !!fields.thinking &&
    typeof fields.thinking === 'object' &&
    'type' in fields.thinking &&
    fields.thinking.type === 'adaptive'
  if (thinking.state !== 'unsupported') {
    if (
      cap.thinkingProtocol === 'none' &&
      resolved?.detected.thinkingProtocol &&
      resolved.detected.thinkingProtocol !== 'none'
    ) {
      const disabled = formatSource === 'manual' || thinking.source === 'manual'
      thinking.state = disabled ? 'supported_disabled' : 'limited'
      thinking.reason = disabled ? 'manual' : 'protocol'
      if (disabled) {
        thinking.evidence = resolved.origin('thinkingProtocol', false)
      }
    } else if (Object.keys(fields).length) {
      thinking.state = reply.thinkingLevel === 'none' ? 'supported_disabled' : 'enabled'
      thinking.reason = reply.thinkingLevel === 'auto' ? 'auto' : 'manual'
    } else if (thinking.state === 'enabled') {
      thinking.state = 'provider_default'
      thinking.reason = undefined
    }
  }
  const checked = (n?: number) => (positive(n) ? n : undefined)
  return {
    configured: safeLabel(resolved?.info?.name, key) ?? cleanModel,
    request,
    protocol,
    window: limit('context'),
    maxInput: limit('input'),
    maxOutput: limit('output'),
    windowCap: resolved && cap.contextWindow !== limits?.context ? cap.contextWindow : undefined,
    inputCap: resolved && cap.maxInputTokens !== limits?.input ? cap.maxInputTokens : undefined,
    outputCap: resolved && cap.maxOutputTokens !== limits?.output ? cap.maxOutputTokens : undefined,
    room: Number.isFinite(room) ? room : undefined,
    input: Math.min(contextBudget, room),
    output,
    savedInput: checked(saved?.contextBudget),
    savedOutput: checked(saved?.maxOutputTokens),
    autoInput: resolved?.automaticInput,
    autoOutput: resolved?.automaticOutput,
    tools: feature(cap, 'supportsTools', resolved),
    vision: feature(cap, 'supportsVision', resolved),
    streaming: feature(cap, 'supportsStreaming', resolved),
    thinking,
    search: feature(cap, 'supportsSearch', resolved),
    links: feature(cap, 'supportsDeepseekExtensions', resolved),
    level:
      reply.thinkingLevel === 'auto' ||
      reply.thinkingLevel === 'on' ||
      isEffortLevel(reply.thinkingLevel)
        ? reply.thinkingLevel
        : undefined,
    levels: resolved?.levels ?? cap.reasoningEffortValues?.filter(isEffortLevel) ?? [],
    thinkingBudget: reply.thinking && cap.supportsThinkingBudget ? reply.thinkingBudget : undefined,
    adaptive,
    temperature:
      protocol === 'openai' && cap.supportsTemperature && Number.isFinite(cap.temperature)
        ? cap.temperature
        : undefined,
    topP:
      protocol === 'openai' && cap.supportsTopP && Number.isFinite(cap.topP) ? cap.topP : undefined,
    summaryRequested:
      protocol === 'anthropic'
        ? !!fields.thinking &&
          typeof fields.thinking === 'object' &&
          'display' in fields.thinking &&
          fields.thinking.display === 'summarized'
        : requestSummary(reasoning),
  }
}
