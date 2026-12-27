import type { ChatProtocol, Connection } from '../settings.js'
import { openRouter, siliconFlow } from './modelLimits.generated.js'
import { openRouterToolSupport } from './modelToolSupport.generated.js'
import { registeredModel } from './registry.js'

type Limits = { id: string; context?: number; input?: number; output?: number }

// Only full model IDs, published weight IDs and unambiguous short names are eligible.
// Route variants such as :batch and :free must never change the base model's limits.
const exact = new Map<string, Limits>()
const aliases = new Map<string, Limits | null>()
function alias(key: string, record: Limits) {
  const previous = aliases.get(key)
  aliases.set(key, previous === undefined || previous === record ? record : null)
}
for (const [id, context, input, output, weights] of openRouter) {
  const key = id.toLowerCase()
  const record = {
    id,
    context: context ?? undefined,
    input: input ?? undefined,
    output: output ?? undefined,
  }
  exact.set(key, record)
  if (key.startsWith('~') || key.includes(':')) {
    continue
  }
  if (weights) {
    alias(weights.toLowerCase(), record)
  }
  const short = key.slice(key.lastIndexOf('/') + 1)
  if (!key.startsWith('openrouter/') && /[0-9-]/.test(short)) {
    alias(short, record)
  }
}

const routerMatch = (key: string) => exact.get(key) ?? aliases.get(key) ?? undefined
const silicon = new Map<string, Limits>()
// Model cards and sample settings supply starting budgets for models that lack
// a separate generation ceiling. Higher manual values remain possible.
const outputBudgets = new Map<string, number>([
  ['bytedance-seed/seed-oss-36b-instruct', 4096],
  ['paddlepaddle/paddleocr-vl-1.5', 4096],
  ['deepseek-ai/deepseek-r1', 32768],
  ['deepseek-ai/deepseek-r1-0528-qwen3-8b', 65536],
  ['deepseek-ai/deepseek-ocr', 2048],
  ['qwen/qwen3-8b', 32768],
  ['qwen/qwen3-235b-a22b', 32768],
  ['qwen/qwen3-omni-30b-a3b-captioner', 16384],
  ['qwen/qwen3-omni-30b-a3b-instruct', 16384],
  ['qwen/qwen3-omni-30b-a3b-thinking', 16384],
  ['qwen/qwen3-vl-32b-instruct', 32768],
  ['qwen/qwen3-vl-32b-thinking', 32768],
  ['qwen/qwen3-vl-8b-thinking', 32768],
  ['thudm/glm-4-32b-0414', 8192],
  ['thudm/glm-4-9b-0414', 8192],
  ['thudm/glm-z1-9b-0414', 30000],
  ['xingchenagi/xing4.1-preview', 4096],
  ['inclusionai/ling-flash-2.0', 16384],
  ['tencent/hunyuan-mt-7b', 2048],
  ['nvidia/switchyard', 8192],
  ['openrouter/bodybuilder', 8192],
  ['~unbiased/pareto-latest', 4096],
])
for (const [id, context, input, output, target] of siliconFlow) {
  const key = id.toLowerCase()
  // Use the named version before a redirect e.g. V3.2 -> V3.2-Exp.
  const match = routerMatch(key) ?? (target ? routerMatch(target.toLowerCase()) : undefined)
  const budget = target && outputBudgets.get(target.toLowerCase())
  if (budget && !outputBudgets.has(key)) {
    outputBudgets.set(key, budget)
  }
  silicon.set(key, {
    id,
    context: context ?? match?.context,
    input: input ?? match?.input,
    output: match?.output ?? output ?? undefined,
  })
}

// These corrections are maintained independently of generated snapshots.
// Only numerical limits are shared, never optional protocol features or wire IDs.
function curated(
  key: string,
  upstream: string,
  thinkingOff: boolean
): Omit<Limits, 'id'> | undefined {
  if (
    key === 'deepseek/deepseek-flash' ||
    key === 'deepseek-ai/deepseek-flash' ||
    key === 'deepseek-v4.1-flash' ||
    key === 'deepseek-v4.1-flash-1214' ||
    (/^https:\/\/api\.deepseek\.com(?:\/|$)/i.test(upstream) &&
      ['deepseek-v4-flash', 'deepseek-v4-flash-vision-exp'].includes(key))
  ) {
    return registeredModel('deepseek-flash')
  }
  if (key === 'qwen4-max') {
    return thinkingOff
      ? { context: 1000000, input: 991808, output: 131072 }
      : { context: 1000000, input: 983616, output: 262144 }
  }
  if (
    /^(?:pro\/)?qwen\/qwen2\.5-(?:7|14|32|72)b-instruct(?:-128k)?$/.test(key) &&
    silicon.has(key)
  ) {
    return { output: 8192 }
  }
  if (key === 'paddlepaddle/paddleocr-vl-1.5' || key === 'qwen/qwen3-235b-a22b') {
    return { context: 131072 }
  }
  return registeredModel(key)
}

export function modelLimits(
  c: Pick<Connection, 'baseUrl' | 'upstreamBaseUrl'>,
  id: string,
  thinkingOff = false
) {
  const normalized = id
    .trim()
    .toLowerCase()
    .replace(/^models\//, '')
  const local = c.baseUrl.startsWith('/_hm/') ? normalized.replace(/-n$/, '') : normalized
  const key = local === 'qwen3-235b-a22b' || local === 'qwen3-8b' ? 'qwen/' + local : local
  const upstream = c.upstreamBaseUrl ?? c.baseUrl
  const native = curated(key, upstream, thinkingOff)
  const reference = /^https:\/\/openrouter\.ai(?:\/|$)/i.test(upstream)
    ? (routerMatch(key) ?? silicon.get(key))
    : (silicon.get(key) ?? routerMatch(key))
  return {
    id: native?.output ? key : (reference?.id ?? key),
    context: native?.context ?? reference?.context,
    input: native?.input ?? reference?.input,
    output: native?.output ?? reference?.output,
    // A record may mix curated and directory values. Keep provenance per field.
    sources: {
      context: native?.context ? 'official' : 'reference',
      input: native?.input ? 'official' : 'reference',
      output: native?.output ? 'official' : 'reference',
    } as const,
    budget: outputBudgets.get(key),
    reference: !native?.output && !!reference?.output,
  }
}

// Tool support is opt-in by exact model ID. Preserve explicit catalog declarations
// on compatible gateways, and use the generated directory for official OpenRouter routes.
export function modelToolSupport(
  c: Pick<Connection, 'baseUrl' | 'upstreamBaseUrl' | 'catalog'>,
  id: string,
  protocol: ChatProtocol
): boolean | undefined {
  const exact = c.catalog?.find((model) => model.id === id)
  if (exact && (!exact.protocols || exact.protocols.includes(protocol))) {
    const listed = exact.capabilities?.supportsTools
    if (typeof listed === 'boolean') {
      return listed
    }
  }
  const upstream = c.upstreamBaseUrl ?? c.baseUrl
  if (!/^https:\/\/openrouter\.ai(?:\/|$)/i.test(upstream)) {
    return undefined
  }
  return openRouterToolSupport[id.toLowerCase()]
}
