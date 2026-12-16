import type { ModelCapabilityOverride as Caps, ThinkingLevel } from '../settings.js'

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
  const mapped =
    cap.reasoningEffortMap?.[level] ?? (['max', 'ultra', 'on'].includes(level) ? undefined : level)
  const effort = cap.reasoningEffortValues?.includes(level) ? mapped : undefined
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
  thinking?: boolean
  thinkingLevel?: ThinkingLevel
  thinkingBudget?: number
  maxOutputTokens?: number
  capability?: Caps
}
export function checkedThinking(r: ReasoningRequest) {
  const c = r.capability,
    level = r.thinkingLevel ?? 'medium',
    out = r.maxOutputTokens
  if (c?.supportsStreaming === false) {
    throw new Error('当前模型不支持流式请求。')
  }
  if (
    out !== undefined &&
    (!Number.isSafeInteger(out) ||
      out < 1 ||
      out > (c?.maxOutputTokens ?? Infinity) ||
      out >= (c?.contextWindow ?? Infinity))
  ) {
    throw new Error('输出预算超过上限。')
  }
  if (level === 'auto' || (!r.thinking && level !== 'none')) {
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
      throw new Error('思考预算无效或超出最大输出。')
    }
  }
  const fields = mapThinking(r.model, !!r.thinking, level, r.thinkingBudget, c)
  if (r.thinking && c?.thinkingProtocol && !Object.keys(fields).length) {
    throw new Error('当前思考强度没有已确认的请求值。')
  }
  return fields
}
