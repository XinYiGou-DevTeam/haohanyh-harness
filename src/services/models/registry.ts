import type { ChatProtocol, ModelCapabilityOverride as Caps, ThinkingLevel } from '../settings.js'
import { standardEfforts as standard } from './detection.js'

// These pairs are application spending targets, never claims of model capacity.
const families: Array<[string, RegExp, number, number]> = [
  ['Tencent', /hunyuan|hy4|tencent|腾讯/, 65536, 8192],
  ['MiMo', /mimo|xiaomi|小米/, 65536, 8192],
  ['Ling', /ling|inclusionai/, 65536, 8192],
  ['AionLabs', /aion(?:-labs)?/, 65536, 8192],
  ['Fireworks', /fireworks(?:ai)?/, 65536, 8192],
  ['HuggingFace', /hugging[- ]?face/, 65536, 8192],
  ['LiquidAI', /liquid(?:ai)?|lfm(?:[-0-9]|$)/, 65536, 8192],
  ['Microsoft', /microsoft|phi(?:[-0-9]|$)/, 65536, 8192],
  ['TII', /tii|falcon/, 65536, 8192],
  ['Together', /together(?:ai)?/, 65536, 8192],
  ['SambaNova', /sambanova/, 65536, 8192],
  ['InternLM', /internlm|intern[- ]?vl/, 65536, 8192],
  ['AI21', /ai21|jamba/, 65536, 8192],
  ['Thinking Machines', /thinkingmachines|inkling/, 65536, 8192],
  ['Sakana', /sakana|fugu/, 65536, 8192],
  ['Reka', /reka(?:ai)?/, 65536, 8192],
  ['Writer', /writer|palmyra/, 65536, 8192],
  ['Router', /openrouter|router/, 65536, 8192],
  ['Jimeng', /jimeng|jianying|即梦|剪映/, 32768, 4096],
  ['BGE', /(?:^|-)bge(?:-|$)|rerank(?:er)?/, 32768, 4096],
  ['Llama', /llama|meta-llama|facebook/, 65536, 8192],
  ['Meta', /meta/, 65536, 8192],
  ['Gemma', /gemma/, 32768, 4096],
  ['Grok', /grok/, 131072, 8192],
  ['Mistral', /mistral|mixtral|mistralai/, 131072, 8192],
  ['NVIDIA', /nvidia|nemotron/, 131072, 8192],
  ['Amazon', /amazon|nova(?:-|$)/, 131072, 8192],
  ['Baichuan', /baichuan|百川/, 32768, 4096],
  ['ERNIE', /ernie|文心/, 32768, 4096],
  ['Step', /step(?:fun)?|step-|stepfun|阶跃/, 32768, 4096],
  ['Kling', /kling/, 32768, 4096],
  ['Vidu', /vidu/, 32768, 4096],
  ['Baidu', /baidu|ernie|文心|百度/, 32768, 4096],
  ['Yi', /(?:^|-)yi(?:-|$)|零一万物/, 32768, 4096],
  ['Spark', /spark|讯飞|星火/, 32768, 4096],
  ['Alibaba', /alibaba|aliyun|tongyi|通义|阿里/, 32768, 4096],
  ['Cohere', /cohere/, 32768, 4096],
  ['Hailuo', /hailuo|海螺/, 32768, 4096],
  ['Ideogram', /ideogram/, 32768, 4096],
  ['Midjourney', /midjourney/, 32768, 4096],
  ['Recraft', /recraft/, 32768, 4096],
  ['Runway', /runway/, 32768, 4096],
  ['Suno', /suno/, 32768, 4096],
  ['Udio', /udio/, 32768, 4096],
  ['Volcengine', /volcengine|火山|豆包/, 32768, 4096],
  ['Claude', /claude|anthropic/, 65536, 8192],
  ['OpenAI o', /o[134](?![a-z0-9])/, 49152, 16384],
  ['GPT', /gpt|openai/, 65536, 8192],
  ['DeepSeek', /deep-?seek/, 49152, 6144],
  ['Kimi', /kimi|moonshot(?:ai)?/, 98304, 8192],
  ['GLM', /glm|zhipu|z-ai|zai/, 49152, 8192],
  ['MiniMax', /mini-?max/, 65536, 12288],
  ['Qwen', /qwen|qwq|tongyi/, 32768, 4096],
  ['Gemini', /gemini|google/, 65536, 8192],
  ['Seed', /seed|bytedance/, 49152, 6144],
  ['Doubao', /doubao/, 32768, 4096],
  ['Perplexity', /perplexity|sonar/, 65536, 8192],
]
const images: Array<[string, RegExp]> = [
  ['Jimeng', /jimeng|jianying|即梦|剪映/],
  ['Kling', /kling/],
  ['Vidu', /vidu/],
  ['GPT Image', /gpt-?image/],
  ['Seedream', /seedream/],
  ['Z-Image', /z-?image/],
  ['NovelAI Diffusion', /(?:nai|novel-?ai)-?diffusion/],
  ['FLUX', /flux/],
  ['Stable Diffusion', /stable-?diffusion|sdxl|sd3/],
  ['DALL·E', /dall[·-]?e/],
  ['Images', /qwen-?image|text-to-image|image-generation|image-gen|文生图/],
]

// NovelAI also provides text models. A brand match alone must not select the image API.
export const isNovelAI = (id: string) =>
  /(?:^|[^a-z0-9])(?:nai|novel[ _-]?ai)(?=diffusion|[^a-z]|$)/i.test(id.normalize('NFKC'))

export function modelMatcher(query: string) {
  const term = query.trim().toLowerCase()
  // “nai” 也是 OpenAI 的末尾三个字母。搜索品牌时按完整的名称或别名匹配。
  return /^(?:nai|novel[ _-]?ai)$/.test(term)
    ? isNovelAI
    : (value: string) => value.toLowerCase().includes(term)
}

function matches(name: string, pattern: RegExp) {
  return new RegExp('(?:^|[^a-z0-9])(?:' + pattern.source + ')(?![a-z])').test(name)
}
export function identify(id: string, name = '', provider = '') {
  for (const value of [id, name, provider]) {
    const normalized = value.normalize('NFKC').toLowerCase().replace(/[ _]+/g, '-')
    const image = images.find(([, test]) => matches(normalized, test))
    if (image) {
      return { family: image[0], image: true, input: 0, output: 0 }
    }
    const row = families.find(([, test]) => matches(normalized, test))
    if (row) {
      const fast = /(?:^|-)(mini|flash|turbo|lite)(?:-|$)/.test(normalized)
      return {
        family: row[0],
        image: false,
        input: fast ? Math.min(row[2], 32768) : row[2],
        output: fast ? Math.min(row[3], 4096) : row[3],
      }
    }
  }
  return { family: 'Compatible', image: false, input: 32768, output: 4096 }
}
export const protocols: Record<ChatProtocol, string> = {
  openai: 'OpenAI Chat Completions',
  responses: 'OpenAI Responses',
  anthropic: 'Anthropic Messages',
  gemini: 'Gemini GenerateContent',
}
export type ProviderPreset = {
  id: string
  name: string
  baseUrl: string
  protocol: ChatProtocol
  category: 'official' | 'gateway'
}
export const validProviderId = (id: string) => /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id)

function official(
  id: string,
  name: string,
  baseUrl: string,
  protocol: ChatProtocol = 'openai'
): ProviderPreset {
  return { id, name, baseUrl, protocol, category: 'official' }
}
function gateway(id: string, name: string, baseUrl: string): ProviderPreset {
  return { id, name, baseUrl, protocol: 'openai', category: 'gateway' }
}

export const providerCatalog: ProviderPreset[] = [
  official('deepseek', 'DeepSeek', 'https://api.deepseek.com/v1'),
  official('openai', 'OpenAI', 'https://api.openai.com/v1', 'responses'),
  official('anthropic', 'Anthropic', 'https://api.anthropic.com/v1', 'anthropic'),
  official('gemini', 'Gemini', 'https://generativelanguage.googleapis.com/v1beta', 'gemini'),
  official('kimi', 'Kimi', 'https://api.moonshot.ai/v1'),
  official('moonshot-cn', 'Kimi (CN)', 'https://api.moonshot.cn/v1'),
  official('minimax', 'MiniMax', 'https://api.minimax.io/v1'),
  official('minimax-cn', 'MiniMax (CN)', 'https://api.minimaxi.com/v1'),
  official('qwen', 'Qwen', 'https://dashscope.aliyuncs.com/compatible-mode/v1'),
  official('glm', 'GLM', 'https://api.z.ai/api/paas/v4'),
  official('zhipu-cn', 'GLM (CN)', 'https://open.bigmodel.cn/api/paas/v4'),
  official('mistral', 'Mistral AI', 'https://api.mistral.ai/v1'),
  official('xai', 'xAI', 'https://api.x.ai/v1'),
  gateway('toumingren', '透明人中转站', 'https://api.toumingren.xyz/v1'),
  gateway('siliconflow', 'SiliconFlow', 'https://api.siliconflow.com/v1'),
  gateway('siliconflow-cn', 'SiliconFlow (CN)', 'https://api.siliconflow.cn/v1'),
  gateway('openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1'),
  gateway('together', 'Together AI', 'https://api.together.ai/v1'),
  gateway('fireworks', 'Fireworks AI', 'https://api.fireworks.ai/inference/v1'),
  gateway('groq', 'Groq', 'https://api.groq.com/openai/v1'),
  gateway('cerebras', 'Cerebras', 'https://api.cerebras.ai/v1'),
  gateway('deepinfra', 'DeepInfra', 'https://api.deepinfra.com/v1/openai'),
  gateway('novita', 'Novita AI', 'https://api.novita.ai/v3/openai'),
  gateway('nvidia', 'NVIDIA NIM', 'https://integrate.api.nvidia.com/v1'),
  gateway('sambanova', 'SambaNova', 'https://api.sambanova.ai/v1'),
  gateway('huggingface', 'Hugging Face', 'https://router.huggingface.co/v1'),
]

const effort = (values: ThinkingLevel[] = [...standard]): Caps => ({
  supportsThinking: true,
  thinkingProtocol: 'openai-effort',
  reasoningEffortValues: values,
})
const vision: Caps = { supportsVision: true, supportsStreaming: true, supportsTools: true }
const toggle: Caps = {
  supportsTools: true,
  supportsThinking: true,
  thinkingProtocol: 'deepseek-toggle',
}
const deepseekEffort: Caps = {
  ...effort(['none', 'low', 'high', 'max']),
  thinkingProtocol: 'deepseek-effort',
}
const reasoning: Caps = { ...vision, ...effort(), outputTokenField: 'max_completion_tokens' }
const adaptive: Caps = { ...vision, ...effort(), thinkingProtocol: 'anthropic-adaptive' }
const miniMax: Omit<RecordEntry, 'ids'> = {
  host: /^api\.minimax\.(io|com)$/,
  protocols: ['openai'],
  context: 1000000,
  cap: {
    ...vision,
    outputTokenField: 'max_completion_tokens',
    ...effort([...standard, 'xhigh', 'max']),
  },
}
type RecordEntry = {
  ids: string[]
  host: RegExp
  protocols: ChatProtocol[]
  input?: number
  context?: number
  output?: number
  cap: Caps
}
// Only exact releases have native limits. See MODEL_CAPABILITIES.md for sources and date.
const openai = { host: /^api\.openai\.com$/, protocols: ['responses', 'openai'] as ChatProtocol[] }
const anthropic = { host: /^api\.anthropic\.com$/, protocols: ['anthropic'] as ChatProtocol[] }
const records: RecordEntry[] = [
  { ...openai, ids: ['gpt-4o'], context: 128000, output: 16384, cap: vision },
  {
    ...openai,
    ids: ['gpt-5.2'],
    context: 400000,
    output: 128000,
    cap: { supportsTools: true, ...reasoning, ...effort(['none', ...standard, 'xhigh']) },
  },
  {
    ...openai,
    ids: ['gpt-6.2-sol'],
    input: 922000,
    context: 1050000,
    output: 128000,
    cap: reasoning,
  },
  {
    ...openai,
    ids: ['gpt-6.3-astra'],
    input: 922000,
    context: 1050000,
    output: 128000,
    cap: { supportsTools: true, ...reasoning, ...effort([...standard, 'xhigh', 'max']) },
  },
  {
    host: /^api\.z\.ai$/,
    protocols: ['openai'],
    ids: ['glm-5.3'],
    context: 1000000,
    output: 128000,
    cap: { supportsVision: false, supportsTools: true, ...effort(['low', 'high', 'max']) },
  },
  {
    ...openai,
    ids: ['gpt-4.1', 'gpt-4.1-2025-04-14', 'gpt-4.1-mini'],
    context: 1047576,
    output: 32768,
    cap: vision,
  },
  {
    ...openai,
    ids: ['gpt-5', 'gpt-5-2025-08-07', 'gpt-5-mini'],
    context: 400000,
    output: 128000,
    cap: { ...reasoning, ...effort(['minimal', ...standard]) },
  },
  {
    ...openai,
    ids: ['o3', 'o3-2025-04-16', 'o4-mini', 'o1'],
    context: 200000,
    output: 100000,
    cap: reasoning,
  },
  {
    ...anthropic,
    ids: [
      'claude-sonnet-4-5',
      'claude-sonnet-4-5-20250929',
      'claude-haiku-4-5',
      'claude-haiku-4-5-20251001',
      'claude-opus-4-5',
    ],
    context: 200000,
    output: 64000,
    cap: {
      ...vision,
      supportsThinking: true,
      supportsThinkingBudget: true,
      thinkingProtocol: 'anthropic-budget',
    },
  },
  {
    ...anthropic,
    ids: [
      'claude-sonnet-4-6',
      'claude-sonnet-5-5',
      'claude-haiku-5-5',
      'claude-opus-5-5',
      'claude-fable-5-2',
    ],
    context: 1000000,
    output: 128000,
    cap: { ...adaptive, supportsTools: true },
  },
  {
    ...anthropic,
    ids: ['claude-opus-4-6'],
    context: 1000000,
    output: 128000,
    cap: { ...adaptive, reasoningEffortValues: [...standard, 'max'] },
  },
  {
    ...anthropic,
    ids: ['claude-opus-4-7', 'claude-opus-4-8'],
    context: 1000000,
    output: 128000,
    cap: adaptive,
  },
  {
    host: /^api\.deepseek\.com$/,
    protocols: ['openai', 'responses'],
    ids: ['deepseek-flash', 'deepseek-v4-pro'],
    context: 1048576,
    output: 393216,
    cap: {
      ...deepseekEffort,
      supportsTools: true,
      supportsStreaming: true,
    },
  },
  {
    host: /^api\.moonshot\.(ai|cn)$/,
    protocols: ['openai'],
    ids: ['kimi-k2.5'],
    cap: toggle,
  },
  {
    host: /^api\.moonshot\.(ai|cn)$/,
    protocols: ['openai'],
    ids: ['kimi-k3.1-pro', 'kimi-k3'],
    context: 1000000,
    cap: { ...vision, preserveReasoning: true, ...effort(['low', 'high', 'max']) },
  },
  {
    host: /^api\.z\.ai$/,
    protocols: ['openai'],
    ids: ['glm-4.6', 'glm-4.7', 'glm-5', 'glm-5.1'],
    cap: toggle,
  },
  {
    host: /^api\.z\.ai$/,
    protocols: ['openai'],
    ids: ['glm-5.2'],
    context: 1000000,
    output: 128000,
    cap: toggle,
  },
  {
    host: /^api\.z\.ai$/,
    protocols: ['openai'],
    ids: ['glm-5.3', 'glm-5.3-flash', 'glm-5.4'],
    context: 1000000,
    output: 128000,
    cap: { supportsTools: true, supportsThinking: true, thinkingProtocol: 'automatic' },
  },
  {
    ...miniMax,
    ids: ['minimax-m4', 'minimax-m4-highspeed'],
    output: 262144,
    cap: { ...miniMax.cap, supportsTools: true },
  },
  { ...miniMax, ids: ['minimax-m3.1-flash'], output: 524288 },
  {
    host: /^dashscope(-intl)?\.aliyuncs\.com$/,
    protocols: ['openai'],
    ids: ['qwen3-8b', 'qwen3-14b', 'qwen3-32b', 'qwen3-30b-a3b', 'qwen3-235b-a22b', 'qwen4-max'],
    cap: { supportsTools: true, supportsThinking: true, thinkingProtocol: 'qwen-toggle' },
  },
  {
    host: /^generativelanguage\.googleapis\.com$/,
    protocols: ['gemini'],
    ids: ['gemini-2.5-flash'],
    input: 1048576,
    output: 65536,
    cap: {
      ...vision,
      supportsTools: true,
      supportsThinking: true,
      thinkingProtocol: 'gemini-budget',
      supportsThinkingBudget: true,
    },
  },
]

// 仅推荐同协议、已登记型号的推理选项，不继承原生模型的其他能力。
export function suggestedReasoning(
  id: string,
  baseUrl: string,
  protocol: ChatProtocol
): Caps | undefined {
  const managed = baseUrl.startsWith('/_hm/')
  if (!managed && baseUrl !== 'https://api.deepseek.com/v1') {
    return
  }
  const key = managed ? id.toLowerCase().replace(/^.*\//, '').replace(/-n$/, '') : id.toLowerCase()
  if (protocol === 'openai' && /^deepseek-v4\.1-flash(?:-1017|-1214)?$/.test(key)) {
    return deepseekEffort
  }
  const native =
    managed && records.find((r) => r.protocols.includes(protocol) && r.ids.includes(key))?.cap
  if (native && native.thinkingProtocol) {
    const { thinkingProtocol, reasoningEffortValues, reasoningEffortMap } = native
    return { thinkingProtocol, reasoningEffortValues, reasoningEffortMap }
  }
  return undefined
}

export const registeredModel = (key: string) => records.find((r) => r.ids.includes(key))

export function lookup(id: string, baseUrl: string, protocol: ChatProtocol) {
  const key = id.toLowerCase().replace(/^models\//, '')
  const entry = registeredModel(key) ?? registeredModel(key.slice(key.lastIndexOf('/') + 1))
  let host = ''
  try {
    host = new URL(baseUrl).hostname
  } catch {
    /* relative managed route */
  }
  const direct = entry?.host.test(host) && entry.protocols.includes(protocol)
  const cap: Caps = direct && entry ? { ...entry.cap } : {}
  if (direct && key === 'deepseek-flash') {
    cap.supportsVision = true
  }
  return { entry, direct, cap }
}
