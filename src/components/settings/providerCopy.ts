import type { ThinkingFormat } from '../../services/models/detection.js'
import { useSettings, type ConnectionStatus, type ThinkingLevel } from '../../services/settings.js'
export function useCopy() {
  const zh = useSettings((s) => s.locale === 'zh-CN')
  return (cn: string, en: string) => (zh ? cn : en)
}
export function contextPresets(family: string) {
  return [
    { tokens: 65535, label: '65535' },
    family === 'GPT' ? { tokens: 277000, label: '277K' } : { tokens: 200000, label: '200K' },
    { tokens: 400000, label: '400K' },
    { tokens: 1000000, label: '1M' },
  ]
}
export const statuses: Record<ConnectionStatus, [string, string]> = {
  unconfigured: ['未配置', 'Not configured'],
  ok: ['连接正常', 'Connected'],
  invalid: ['密钥无效或无权限', 'Invalid key or access denied'],
  billing: ['请检查计费与额度', 'Check billing and quota'],
  unavailable: ['模型不可用', 'Model unavailable'],
  timeout: ['请求超时', 'Timed out'],
  limited: ['服务限流', 'Rate limited'],
  gateway: ['网关错误', 'Gateway error'],
  network: ['网络连接失败', 'Network error'],
}
export const efforts: Record<ThinkingLevel, [string, string]> = {
  none: ['关闭', 'Off'],
  on: ['开启', 'On'],
  auto: ['自动', 'Auto'],
  minimal: ['最低', 'Minimal'],
  low: ['低', 'Low'],
  medium: ['中', 'Medium'],
  high: ['高', 'High'],
  ultra: ['极高', 'Extra high'],
  max: ['最大', 'Max'],
}
export const thinkingFormats: Record<ThinkingFormat, [string, string]> = {
  none: ['不发送', 'Omit'],
  automatic: ['自动', 'Auto'],
  'openai-effort': ['OpenAI 强度档位', 'OpenAI effort levels'],
  'deepseek-toggle': ['DeepSeek 思考开关', 'DeepSeek thinking switch'],
  'deepseek-effort': ['DeepSeek 开关和强度', 'DeepSeek switch and effort'],
  'qwen-toggle': ['Qwen 思考开关', 'Qwen thinking switch'],
  'anthropic-adaptive': ['Anthropic 自适应思考', 'Anthropic adaptive thinking'],
  'anthropic-budget': ['Anthropic 按预算', 'Anthropic token budget'],
  'gemini-budget': ['Gemini 按预算', 'Gemini token budget'],
}
