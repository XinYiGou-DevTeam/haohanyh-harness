import type { ThinkingFormat } from '../../services/models/detection.js'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import type { ConnectionStatus, ThinkingLevel } from '../../services/settings.js'
export function useCopy() {
  const t = useTranslate()
  return (key: TranslationKey, params?: Record<string, string | number>) => t(key, params)
}
export function contextPresets(family: string) {
  return [
    { tokens: 65535, label: '65535' },
    family === 'GPT' ? { tokens: 277000, label: '277K' } : { tokens: 200000, label: '200K' },
    { tokens: 400000, label: '400K' },
    { tokens: 1000000, label: '1M' },
  ]
}
export const statuses: Record<ConnectionStatus, TranslationKey> = {
  unconfigured: 'uiStatusUnconfigured',
  ok: 'uiStatusConnected',
  invalid: 'uiStatusInvalidKey',
  billing: 'uiStatusBilling',
  unavailable: 'uiStatusModelUnavailable',
  timeout: 'uiStatusTimeout',
  limited: 'uiStatusRateLimited',
  gateway: 'uiStatusGatewayError',
  network: 'uiStatusNetworkError',
}
export const efforts: Record<ThinkingLevel, TranslationKey> = {
  none: 'uiEffortOff',
  on: 'uiEffortOn',
  auto: 'uiAuto',
  minimal: 'uiEffortMinimal',
  low: 'uiEffortLow',
  medium: 'uiEffortMedium',
  high: 'uiEffortHigh',
  xhigh: 'uiEffortXHigh',
  ultra: 'uiEffortUltra',
  max: 'uiEffortMax',
}
export const thinkingFormats: Record<ThinkingFormat, TranslationKey> = {
  none: 'uiThinkingFormatOmit',
  automatic: 'uiThinkingFormatAuto',
  'openai-effort': 'uiThinkingFormatOpenAIEffort',
  'deepseek-toggle': 'uiThinkingFormatDeepSeekToggle',
  'deepseek-effort': 'uiThinkingFormatDeepSeekEffort',
  'qwen-toggle': 'uiThinkingFormatQwenToggle',
  'anthropic-adaptive': 'uiThinkingFormatAnthropicAdaptive',
  'anthropic-budget': 'uiThinkingFormatAnthropicBudget',
  'gemini-budget': 'uiThinkingFormatGeminiBudget',
}
