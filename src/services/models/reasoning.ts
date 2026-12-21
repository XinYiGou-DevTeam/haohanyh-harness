import type { ChatProtocol, ModelCapabilityOverride as Caps, ThinkingLevel } from '../settings.js'
import { translateCurrentMessage } from '../../i18n/messages.js'
import { isEffortLevel } from './detection.js'

export function mapThinking(
  _model: string,
  enabled: boolean,
  level: ThinkingLevel,
  budget?: number,
  cap?: Caps
): Record<string, unknown> {
  if (!cap?.supportsThinking || level === 'auto' || (!enabled && level !== 'none')) {
    return {}
  }
  const off = level === 'none'
  const toggle = { type: off ? 'disabled' : 'enabled' }
  const effort =
    isEffortLevel(level) && cap.reasoningEffortValues?.includes(level)
      ? (cap.reasoningEffortMap?.[level] ?? level)
      : undefined
  switch (cap.thinkingProtocol) {
    case 'deepseek-toggle':
      return { thinking: toggle }
    case 'deepseek-effort':
      return off
        ? { thinking: toggle }
        : effort
          ? { thinking: toggle, reasoning_effort: effort }
          : {}
    case 'qwen-toggle':
      return { enable_thinking: !off }
    case 'anthropic-budget':
      return off
        ? { thinking: toggle }
        : budget && cap.supportsThinkingBudget
          ? { thinking: { ...toggle, budget_tokens: budget } }
          : {}
    case 'anthropic-adaptive':
      return effort ? { thinking: { type: 'adaptive' }, output_config: { effort } } : {}
    case 'openai-effort':
      return effort ? { reasoning_effort: effort } : {}
    case 'gemini-budget':
      return off || budget ? { thinkingConfig: { thinkingBudget: off ? 0 : budget } } : {}
    default:
      return {}
  }
}
export type ReasoningRequest = {
  model: string
  protocol?: ChatProtocol
  thinking?: boolean
  thinkingLevel?: ThinkingLevel
  thinkingBudget?: number
  maxOutputTokens?: number
  capability?: Caps
}

// The compatibility probe omits both thinking fields. Keep it unchanged and
// never select an effort or budget just to request a public summary.
export function requestSummary(r: ReasoningRequest) {
  const cap = r.capability
  if (
    (!r.thinking && r.thinkingLevel === undefined) ||
    r.thinkingLevel === 'none' ||
    cap?.supportsThinking === false ||
    cap?.thinkingProtocol === 'none' ||
    cap?.thinkingProtocol?.startsWith('deepseek-')
  ) {
    return false
  }
  if (cap?.requestReasoningSummary === false) {
    return false
  }
  if (cap?.requestReasoningSummary === true) {
    return r.protocol === 'responses' || r.protocol === 'gemini' || r.protocol === 'anthropic'
  }
  const id = r.model.toLowerCase().split('/').at(-1) ?? ''
  if (r.protocol === 'responses') {
    return (
      cap?.requestReasoningSummary ??
      (/^(?:gpt-[56](?:\.\d+)?|o3|o4-mini)(?:-|$)/.test(id) &&
        !/-(chat|non-reasoning)(-|$)|^o3-mini(?:-|$)/.test(id))
    )
  }
  if (r.protocol === 'gemini') {
    return (
      cap?.requestReasoningSummary ?? /^gemini-(?:2\.5|3(?:\.\d+)?)-(?:flash|pro)(?:-|$)/.test(id)
    )
  }
  if (r.protocol === 'anthropic') {
    return (
      cap?.requestReasoningSummary ?? /^claude-(?:sonnet|opus|haiku|mythos|fable)-[45]/.test(id)
    )
  }
  return false
}

export function checkedThinking(r: ReasoningRequest) {
  const c = r.capability,
    level = r.thinkingLevel ?? 'medium',
    out = r.maxOutputTokens
  if (c?.supportsStreaming === false) {
    throw new Error(translateCurrentMessage('uiErrorStreamingUnsupported'))
  }
  if (
    out !== undefined &&
    (!Number.isSafeInteger(out) ||
      out < 1 ||
      out > (c?.maxOutputTokens ?? Infinity) ||
      out >= (c?.contextWindow ?? Infinity))
  ) {
    throw new Error(translateCurrentMessage('uiErrorOutputBudgetExceeded'))
  }
  if (level === 'auto' || (!r.thinking && level !== 'none')) {
    // Ask an explicitly capable adaptive model for public summary text without changing its selected effort.
    if (
      requestSummary(r) &&
      r.protocol === 'anthropic' &&
      r.capability?.thinkingProtocol === 'anthropic-adaptive'
    ) {
      return { thinking: { type: 'adaptive', display: 'summarized' } }
    }
    return {}
  }
  if (level !== 'none' && c?.supportsThinkingBudget) {
    const min = c.thinkingProtocol === 'anthropic-budget' ? 1024 : 1
    const budget = r.thinkingBudget
    if (
      !budget ||
      !Number.isSafeInteger(budget) ||
      budget < min ||
      budget >= (out ?? Infinity) ||
      (c.thinkingProtocol === 'gemini-budget' && budget > 24576)
    ) {
      throw new Error(translateCurrentMessage('uiErrorThinkingBudgetInvalid'))
    }
  }
  const fields = mapThinking(r.model, !!r.thinking, level, r.thinkingBudget, c)
  if (
    r.protocol === 'anthropic' &&
    requestSummary(r) &&
    fields.thinking &&
    c?.thinkingProtocol?.startsWith('anthropic-')
  ) {
    fields.thinking = { ...fields.thinking, display: 'summarized' }
  }
  if (r.thinking && c?.thinkingProtocol && !Object.keys(fields).length) {
    throw new Error(translateCurrentMessage('uiErrorThinkingEffortUnavailable'))
  }
  return fields
}
