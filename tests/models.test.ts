import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile, readdir } from 'node:fs/promises'
import { identify, isNovelAI, providerCatalog, validProviderId } from '../src/services/models/registry.ts'
import { parseListing } from '../src/services/models/detection.ts'
import { resolveModel } from '../src/services/models/capabilities.ts'
import { openRouter, siliconFlow } from '../src/services/models/modelLimits.generated.ts'
import { checkedThinking } from '../src/services/models/reasoning.ts'
import type { Connection, ThinkingLevel } from '../src/services/settings.ts'

const saved = new Map([
  ['chat-demo:tts-voice', 'tide'],
  ['other-site', 'keep'],
])
const session = new Map<string, string>()
Object.assign(globalThis, {
  __API_ORIGIN__: 'https://example.test',
  location: { protocol: 'file:' },
  sessionStorage: {
    getItem: (k: string) => session.get(k) ?? null,
    setItem: (k: string, v: string) => session.set(k, v),
  },
  localStorage: {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => saved.set(k, v),
    removeItem: (k: string) => saved.delete(k),
  },
})
const { modelConfigKey, scopedKey, saveProfile, useSettings, migrateProfiles } =
  await import('../src/services/settings.ts')
const {
  addModelAlias,
  addModelAliases,
  customBase,
  choices,
  defaultModel,
  initConnections,
  enabledModels,
  sortedModelIds,
  discover,
  testModel,
  selectModel,
  updateConnections,
  classifyError,
} = await import('../src/services/connections.ts')
const { fetchProvider } = await import('../src/services/api/transport.ts')
const { isDeploymentProxyBase } = await import('../src/services/api/providerUrl.ts')
const { buildChatCompletionBody, streamChat } = await import('../src/services/api/openai.ts')
const { alternateBody } = await import('../src/services/api/alternate.ts')
const { streamMessage } = await import('../src/services/api/client.ts')
const connection = (
  baseUrl = 'https://example.test/v1',
  protocol: Connection['protocol'] = 'openai'
): Connection => ({
  id: 'a',
  name: 'Test',
  baseUrl,
  protocol,
  key: 'fixture-only',
  models: ['gpt-5'],
})
test('Toumingren preset targets its OpenAI-compatible v1 endpoint', () => {
  assert.deepEqual(providerCatalog.find((p) => p.id === 'toumingren'), {
    id: 'toumingren',
    name: '透明人中转站',
    baseUrl: 'https://api.toumingren.xyz/v1',
    protocol: 'openai',
    category: 'gateway',
  })
})
test('provider presets have stable IDs and normalized HTTPS destinations', () => {
  const ids = providerCatalog.map((p) => p.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const preset of providerCatalog) {
    assert.ok(validProviderId(preset.id))
    assert.equal(new URL(preset.baseUrl).protocol, 'https:')
    assert.equal(customBase(preset.baseUrl), preset.baseUrl)
  }
  for (const id of ['-test', '9foo', 'a-', 'b--a', 'Demo', 'my api', 'a/b']) {
    assert.equal(validProviderId(id), false)
  }
})
test('a new custom provider keeps its ID when renamed after discovery and isolates replacements', async () => {
  const { newDraft, providerCandidate, providerIdError } = await import('../src/components/settings/providerDraft.ts')
  const form = newDraft('route')
  form.key = 'fixture'
  form.draft.providerId = 'test-api'
  form.draft.baseUrl = 'https://example.test'
  const { connection: first } = providerCandidate(form.draft, form)
  assert.equal(first.name, 'test-api')
  assert.equal(first.baseUrl, 'https://example.test/v1')
  form.preview = { ...first, models: ['a', 'b'], enabledModels: ['b'] }
  form.draft.name = 'My API'
  const { connection: renamed } = providerCandidate(form.draft, form)
  assert.equal(renamed.name, 'My API')
  assert.equal(renamed.providerId, 'test-api')
  assert.equal(renamed.id, first.id)
  assert.deepEqual(enabledModels(renamed), ['b'])
  assert.equal(providerIdError('test-api', [renamed]), 'uiProviderIdTaken')
  assert.equal(providerIdError('gemini', []), 'uiProviderIdTaken')
  assert.equal(providerIdError('alt-api', [renamed]), undefined)
  const edit = { mode: 'edit' as const, key: '', draft: { ...renamed, baseUrl: 'https://other.invalid' } }
  const replacement = providerCandidate(renamed, edit).connection
  assert.notEqual(replacement.id, renamed.id)
  assert.equal(replacement.key, '')
  assert.deepEqual(replacement.models, [])
  const restored = providerCandidate({ ...renamed, key: '' }, { ...edit, draft: renamed, key: 'new' })
  assert.equal(restored.connection.id, renamed.id)
  assert.deepEqual(restored.connection.enabledModels, ['b'])
})
test('manual IDs merge with the selected subset and directory formats retain usable models', async () => {
  const { manualModelIds } = await import('../src/components/settings/providerDraft.ts')
  const ids = manualModelIds('org/a, org/b:free， org/a\r\n gpt-5')
  assert.deepEqual(ids, ['org/a', 'org/b:free', 'gpt-5'])
  const c = addModelAliases({ ...connection(), models: ['a', 'b'], enabledModels: ['b'] }, ids)
  assert.deepEqual(enabledModels(c), ['b', ...ids])
  assert.deepEqual(addModelAliases(c, ids), c)
  assert.deepEqual(parseListing(['x', {id: 'y'}, null], 'openai').map((m) => m.id), ['x', 'y'])
  const gemini = parseListing({models: [
    {name: 'models/text', supportedGenerationMethods: ['generateContent']},
    {name: 'models/embed', supportedGenerationMethods: ['embedContent']},
    {name: 'models/custom'},
  ]}, 'gemini')
  assert.deepEqual(gemini.map((m) => m.id), ['models/text', 'models/custom'])
})
test('deployment Worker enables proxy routing for arbitrary HTTPS endpoints', async (t) => {
  const originalFetch = globalThis.fetch
  const originalLocation = globalThis.location
  const originalSettings = useSettings.getState()
  const originalSaved = new Map(saved)
  const originalSession = new Map(session)
  t.after(() => {
    globalThis.fetch = originalFetch
    Object.defineProperty(globalThis, 'location', { value: originalLocation, configurable: true })
    useSettings.setState(originalSettings, true)
    saved.clear()
    for (const [key, value] of originalSaved) saved.set(key, value)
    session.clear()
    for (const [key, value] of originalSession) session.set(key, value)
  })
  Object.defineProperty(globalThis, 'location', {
    value: { protocol: 'https:', hostname: 'chat.567890123.xyz' },
    configurable: true,
  })
  useSettings.setState({ customProxy: false, deploymentProxy: false })
  globalThis.fetch = async (input, init) => {
    if (input === '/_hm/profiles') {
      return new Response('[]', {
        headers: {
          'Content-Type': 'application/json',
          'X-Haohanyh-Proxy': '1',
          'X-Haohanyh-Proxy-Mode': 'deployment',
        },
      })
    }
    assert.equal(input, '/_hm/custom/models')
    assert.equal(init?.mode, 'same-origin')
    assert.match(new Headers(init?.headers).get('X-Haohanyh-Base') ?? '', /^https:\/\/api\.[^/]+\/v1$/)
    return new Response(null, { status: 204 })
  }
  await initConnections()
  const proxied = await fetchProvider(
    'https://api.toumingren.xyz/v1',
    '/models',
    { headers: { Authorization: 'Bearer fixture-key' } }
  )
  assert.equal(proxied.status, 204)
  const deepseek = await fetchProvider(
    'https://api.deepseek.com/v1',
    '/models',
    { headers: { Authorization: 'Bearer fixture-key' } }
  )
  assert.equal(deepseek.status, 204)
  assert.equal(useSettings.getState().deploymentProxy, true)
  assert.equal(isDeploymentProxyBase('https://api.deepseek.com/v1'), true)
  assert.equal(isDeploymentProxyBase('https://api.openai.com/v1'), true)
  assert.equal(isDeploymentProxyBase('https://custom.example/api/openai'), true)
  assert.equal(isDeploymentProxyBase('http://custom.example/v1'), false)
})
test('deployment proxy fetch errors do not claim the local Node.js service is down', async (t) => {
  const originalFetch = globalThis.fetch
  const originalSettings = useSettings.getState()
  t.after(() => {
    globalThis.fetch = originalFetch
    useSettings.setState(originalSettings, true)
  })
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch') }
  useSettings.setState({ customProxy: false, deploymentProxy: true })
  await assert.rejects(
    fetchProvider('https://api.deepseek.com/v1', '/models', { headers: {} }),
    /无法连接部署代理/
  )
  useSettings.setState({ customProxy: true, deploymentProxy: false })
  await assert.rejects(
    fetchProvider('https://api.example.com/v1', '/models', { headers: {} }),
    /无法连接本机 Node\.js 服务/
  )
})
for (const [id, family] of Object.entries({
  'Studio/Claude-Sonnet-4-6-20260501': 'Claude',
  'GPT-6.3-ASTRA': 'GPT',
  'gpt-5.6-terra': 'GPT',
  'openai/o3-mini': 'OpenAI o',
  'o4-mini-preview': 'OpenAI o',
  'deepseek-v4.1-flash-1017': 'DeepSeek',
  'deepseek-v4.1-flash-n': 'DeepSeek',
  'GLM-5.3-n': 'GLM',
  'kimi-k3.1-pro-n': 'Kimi',
  'MiniMax-M3.1-Flash': 'MiniMax',
  'mistralai/mistral-large-4-0': 'Mistral',
  'nvidia/nemotron-3.5-super-vl': 'NVIDIA',
  'amazon/nova-2-lite-v1': 'Amazon',
  'cohere/command-a': 'Cohere',
  'perplexity/sonar-pro': 'Perplexity',
  'aion-labs/aion-3.5': 'AionLabs',
  'fireworks/ember-1': 'Fireworks',
  'huggingface/zephyr': 'HuggingFace',
  'liquid/lfm-3-1.7b': 'LiquidAI',
  'microsoft/phi-4': 'Microsoft',
  'together/llama-3': 'Together',
  'sambanova/llama-3': 'SambaNova',
  'internlm/internvl3': 'InternLM',
  'ai21/jamba-1.6': 'AI21',
  'meta/muse-ember': 'Meta',
  Hy4: 'Tencent',
  'Hy4-Flash': 'Tencent',
  'Hy4-preview': 'Tencent',
  'MiMo-V2.6-Flash': 'MiMo',
  'MiMo-V2.6-Pro': 'MiMo',
  '即梦视频生成 3.0 Pro': 'Jimeng',
  '即梦文生图 4.0': 'Jimeng',
  'bge-reranker-v2-m3': 'BGE',
  '中文前缀Qwen3-Max-Latest': 'Qwen',
  'Gemini-3-Pro-Preview': 'Gemini',
  'Doubao-1.5-Turbo': 'Doubao',
  'doubao-seed-2.0': 'Seed',
  'custom/seed-1.6-thinking': 'Seed',
  '完全无限制-Z-Image': 'Z-Image',
  'gpt-image-2.6-flare': 'GPT Image',
  'seedream-5-5': 'Seedream',
  'nai-diffusion-4-5-full': 'NovelAI Diffusion',
  'NovelAI Diffusion 5 Full': 'NovelAI Diffusion',
  'studio/novel-ai_diffusion-v4': 'NovelAI Diffusion',
  'FLUX.1': 'FLUX',
  stable_diffusion_xl: 'Stable Diffusion',
  'DALL·E-3': 'DALL·E',
  foo3: 'Compatible',
  'image-understanding': 'Compatible',
  seeding: 'Compatible',
  influxdb: 'Compatible',
  notgpt: 'Compatible',
  'no-name': 'Compatible',
})) {
  test('detect ' + id, () => assert.equal(identify(id).family, family))
}
test('AiPing image families are classified as image models', () => {
  for (const id of ['即梦视频生成 3.0 Pro', '即梦文生图 4.0', 'kling-v2.1', 'vidu-q1']) {
    assert.equal(identify(id).image, true, id)
  }
  for (const id of ['Hy4', 'MiMo-V2.6-Pro', 'bge-reranker-v2-m3']) {
    assert.equal(identify(id).image, false, id)
  }
})
test('NovelAI brand aliases do not change the type of text models or match OpenAI', () => {
  for (const id of [
    'NAI',
    'nai-diffusion-5-full',
    'NovelAI/Kayra',
    'novel-ai_diffusion',
    'NAIDiffusion',
  ]) {
    assert.ok(isNovelAI(id), id)
  }
  for (const id of ['OpenAI', 'openai/gpt-5', 'snail', 'naive', 'novel-air']) {
    assert.ok(!isNovelAI(id), id)
  }
  assert.equal(identify('NovelAI/Kayra').image, false)
  assert.equal(identify('NovelAI Diffusion 5 Full').image, true)
})
test('Kimi image input follows an explicit managed-provider declaration', () => {
  const id = 'kimi-k3.1-pro-n'
  const declared = {
    ...connection('/_hm/work_provider_2/v1'),
    managed: true,
    visionModels: [id],
  }
  const capability = resolveModel(declared, id)
  assert.equal(capability.cap.supportsVision, true)
  assert.equal(capability.origin('supportsVision'), 'gateway')
  assert.equal(resolveModel({ ...declared, visionModels: undefined }, id).cap.supportsVision, undefined)
  assert.equal(resolveModel({ ...declared, protocol: 'responses' }, id).cap.supportsVision, undefined)
  assert.equal(resolveModel({ ...declared, managed: false }, id).cap.supportsVision, undefined)
  assert.equal(resolveModel(declared, 'kimi-k3.1-pro').cap.supportsVision, undefined)
})
test('official tool support applies through its managed upstream and stays model- and protocol-specific', () => {
  const id = 'gpt-5'
  const upstream = {
    ...connection('/_hm/fixture/v1'),
    managed: true,
    upstreamBaseUrl: 'https://api.openai.com/v1',
  }
  assert.equal(resolveModel(upstream, id).cap.supportsTools, true)
  assert.equal(resolveModel(upstream, id).origin('supportsTools'), 'official')
  assert.equal(
    resolveModel({ ...upstream, upstreamBaseUrl: 'https://api.openai.com.attacker.test/v1' }, id)
      .cap.supportsTools,
    undefined
  )
  assert.equal(resolveModel(upstream, id, {}, {}, 'anthropic').cap.supportsTools, undefined)
  assert.equal(resolveModel(upstream, id, { supportsTools: false }).cap.supportsTools, false)
  const declaredFalse = {
    ...upstream,
    catalog: [{ id, protocols: ['openai' as const], capabilities: { supportsTools: false } }],
  }
  assert.equal(resolveModel(declaredFalse, id).cap.supportsTools, false)
  assert.equal(resolveModel(upstream, 'custom-unknown').cap.supportsTools, undefined)
})
test('listed recent chat models get tool recommendations without inheriting other capabilities', () => {
  for (const [id, protocol] of [
    ['gpt-5.4', 'responses'],
    ['openai/gpt-4o-mini', 'openai'],
    ['claude-sonnet-4-6', 'anthropic'],
    ['claude-opus-5-6', 'anthropic'],
    ['anthropic/claude-sonnet-4.6', 'openai'],
    ['models/gemini-2.5-pro', 'gemini'],
    ['gemini-3-pro-preview', 'gemini'],
    ['gemini-3.1-pro-preview', 'gemini'],
    ['DeepSeek-V4.1-Flash-1214', 'openai'],
    ['deepseek-chat', 'openai'],
    ['Pro/deepseek-ai/DeepSeek-V3.2', 'openai'],
    ['GLM-5.3-n', 'openai'],
    ['kimi-k3.1-pro-n', 'openai'],
    ['kimi-k2-thinking', 'openai'],
    ['MiniMax-M4-Highspeed', 'openai'],
    ['Qwen/Qwen3-8B', 'openai'],
    ['Qwen3.5-Plus', 'openai'],
    ['qwen3-max', 'openai'],
    ['doubao-seed-2.1-pro', 'openai'],
    ['doubao-seed-2-1-pro-260915', 'openai'],
    ['MiMo-V2.6-Pro', 'openai'],
    ['grok-4.6', 'openai'],
    ['meta-llama/llama-3.3-70b-instruct', 'openai'],
  ] as const) {
    const c = {
      ...connection('/_hm/relay/v1', protocol),
      upstreamBaseUrl: 'https://relay.example.test/v1',
      managed: true,
      models: [id],
      catalog: [{ id }],
    }
    const r = resolveModel(c, id)
    assert.equal(r.cap.supportsTools, true, id)
    assert.equal(r.origin('supportsTools'), 'recommended', id)
    assert.equal(r.cap.supportsSearch, undefined, id)
    assert.equal(r.cap.supportsVision, undefined, id)
    assert.equal(r.cap.supportsStreaming, undefined, id)
    const off = resolveModel(c, id, { supportsTools: false })
    assert.equal(off.cap.supportsTools, false, id)
    assert.equal(off.origin('supportsTools'), 'manual', id)
    assert.equal(off.origin('supportsTools', false), 'recommended', id)
  }
})
test('automatic tool support requires a matching catalog ID and protocol', () => {
  const id = 'gpt-5.4'
  const listed = (model: string) => ({ ...connection(), catalog: [{ id: model, name: id }] })
  for (const model of [
    'custom', 'my-tenant/gpt-5.4', 'gpt-5.4-custom', 'gpt-5.4-n', 'gpt-5.4-image-2',
    'openai/gpt-5.4:batch', 'google/gemini-3-pro-image', 'openrouter/auto',
    'qwen-image', 'DeepSeek-OCR', 'bge-reranker-v2-m3', 'microsoft/phi-4',
  ]) {
    assert.equal(resolveModel(listed(model), model).cap.supportsTools, undefined, model)
  }
  assert.equal(resolveModel(listed(id), id).cap.supportsTools, true)
  assert.equal(resolveModel(listed(id), id, { kind: 'image' }).cap.supportsTools, undefined)
  assert.equal(resolveModel(listed(id), id, {}, {}, 'anthropic').cap.supportsTools, undefined)
  assert.equal(resolveModel(listed(id), 'gpt-5').cap.supportsTools, undefined)
  const declared = {
    ...connection(),
    catalog: [{ id, protocols: ['openai' as const], capabilities: { supportsTools: true } }],
  }
  assert.equal(resolveModel(declared, id, {}, {}, 'responses').cap.supportsTools, undefined)
  assert.equal(resolveModel(declared, id).origin('supportsTools'), 'gateway')
  const router = connection('https://openrouter.ai/api/v1')
  assert.equal(resolveModel(router, 'openai/gpt-5.4:batch').origin('supportsTools'), 'official')
  assert.equal(resolveModel(router, 'microsoft/phi-4', { supportsTools: true }).cap.supportsTools, false)
})
test('provider tool metadata overrides recommendations and an explicit denial wins', () => {
  const id = 'gpt-5.4'
  for (const fields of [
    { capabilities: { tools: false }, supported_parameters: ['tools'] },
    { supported_parameters: ['temperature'] },
    { tool_call: false },
    { capabilities: { tool_calling: false } },
  ]) {
    const catalog = parseListing({ data: [{ id, ...fields }] }, 'openai')
    const disabled = resolveModel({ ...connection(), catalog }, id, { supportsTools: true })
    assert.equal(disabled.cap.supportsTools, false)
    assert.equal(disabled.origin('supportsTools'), 'gateway')
  }
  for (const fields of [
    { tool_call: true }, { capabilities: ['tools'] }, { capabilities: { function_calling: true } },
    { supported_parameters: ['tools'] }, { supportsToolCalls: true },
  ]) {
    const catalog = parseListing({ data: [{ id: 'custom', ...fields }] }, 'openai')
    const enabled = resolveModel({ ...connection(), catalog }, 'custom')
    assert.equal(enabled.cap.supportsTools, true)
    assert.equal(enabled.origin('supportsTools'), 'gateway')
  }
})
test('managed image input declarations apply only to the matching model and protocol', () => {
  const id = 'custom-vision'
  const pro = { ...connection('/_hm/fixture/v1'), managed: true, visionModels: [id] }
  assert.equal(resolveModel(pro, id).cap.supportsVision, true)
  assert.equal(resolveModel(pro, id).origin('supportsVision'), 'gateway')
  assert.equal(resolveModel({ ...pro, protocol: 'responses' }, id).cap.supportsVision, undefined)
  assert.equal(resolveModel({ ...pro, visionModels: undefined }, id).cap.supportsVision, undefined)
  assert.equal(resolveModel({ ...pro, managed: false }, id).cap.supportsVision, undefined)
  assert.equal(resolveModel(pro, 'other-model').cap.supportsVision, undefined)
})
test('DeepSeek output and input room are independent of provider metadata, including stale caches', () => {
  const id = 'deepseek-flash'
  const direct = connection('https://api.deepseek.com/v1')
  assert.equal(resolveModel(direct, id).cap.maxOutputTokens, 393216)
  assert.equal(resolveModel(direct, id).parameters.maxOutputTokens, 393216)
  assert.equal(buildChatCompletionBody(request('api.deepseek.com', id, 'auto')).max_tokens, 393216)

  const catalog = parseListing(
    { data: [{ id, context_length: 1048576, top_provider: { max_completion_tokens: 200000 } }] },
    'openai'
  )
  const routed = { ...connection(), catalog }
  assert.equal(resolveModel(routed, id).cap.maxOutputTokens, 393216)
  assert.equal(resolveModel(routed, id).parameters.maxOutputTokens, 393216)
  const stale = {
    contextWindow: 8192,
    maxInputTokens: 4096,
    maxOutputTokens: 4096,
    supportsVision: false,
  }
  const result = resolveModel(
    { ...direct, catalog: [{ id, capabilities: stale }] },
    id,
    {},
    { contextBudget: 1000000 }
  )
  assert.equal(result.cap.contextWindow, 1048576)
  assert.equal(result.cap.maxInputTokens, undefined)
  assert.equal(result.cap.supportsVision, false)
  assert.equal(result.parameters.contextBudget, 602931)
  assert.equal(result.parameters.maxOutputTokens, 393216)
  assert.equal(stale.maxOutputTokens, 4096)
  assert.equal(
    resolveModel(routed, id, {}, { maxOutputTokens: 2048 }).parameters.maxOutputTokens,
    2048
  )
})
test('offline references match exact releases and aliases without changing the request ID or API features', () => {
  const c = connection('/_hm/fixture/v1')
  for (const [id, context, output] of [
    ['Qwen/Qwen3-32B', 131072, 16384],
    ['Pro/Qwen/Qwen2.5-7B-Instruct', 32768, 8192],
    ['Pro/deepseek-ai/DeepSeek-V3.2', 163840, 65536],
    ['deepseek-ai/DeepSeek-V3.2', 163840, 65536],
    ['deepseek/deepseek-v4.1-flash-1214', 1048576, 393216],
    ['deepseek/deepseek-flash', 1048576, 393216],
    ['deepseek/deepseek-v4.1-flash-1214:batch', 1048576, 943718],
    ['deepseek-v4.1-flash-n', 1048576, 393216],
    ['GLM-5.3-n', 1000000, 128000],
    ['MiniMax-M4-Highspeed', 1000000, 262144],
  ] as const) {
    const r = resolveModel(c, id)
    assert.equal(r.cap.contextWindow, context, id)
    assert.equal(r.parameters.maxOutputTokens, output, id)
    assert.equal(r.cap.supportsTools, undefined)
    const body = buildChatCompletionBody({
      model: id,
      messages: [],
      capability: r.cap,
      ...r.parameters,
    })
    assert.equal(body.model, id)
    assert.equal(body.max_tokens, output)
  }
  assert.equal(resolveModel(c, 'openai/gpt-6.2-sol').cap.maxInputTokens, 922000)
  assert.equal(resolveModel(c, 'Qwen/Qwen3-32B').limits?.reference, true)
  const fallback = 'Pro/deepseek-ai/DeepSeek-R1'
  assert.equal(resolveModel(c, fallback).cap.maxOutputTokens, undefined)
  assert.equal(resolveModel(c, fallback).parameters.maxOutputTokens, 32768)
  assert.equal(
    resolveModel(c, fallback, {}, { maxOutputTokens: 45000 }).parameters.maxOutputTokens,
    45000
  )
  const managed = { ...c, upstreamBaseUrl: 'https://openrouter.ai/api/v1' }
  assert.equal(resolveModel(managed, 'qwen/qwen3-14b').cap.contextWindow, 40960)
  assert.equal(resolveModel(c, 'Qwen/Qwen3-14B').cap.contextWindow, 131072)
  assert.equal(resolveModel(c, 'Qwen/Qwen3-32B', { kind: 'image' }).limits, undefined)
  assert.equal(resolveModel(c, 'deepseek-v4.1-flash-new').cap.contextWindow, undefined)
  assert.equal(resolveModel(connection(), 'glm-5.3-n').cap.maxOutputTokens, undefined)
  const legacy = 'deepseek-v4-flash-vision-exp'
  assert.equal(
    resolveModel(connection('https://api.deepseek.com'), legacy).cap.maxOutputTokens,
    393216
  )
  assert.equal(resolveModel(connection(), legacy).cap.maxOutputTokens, 262144)
})
test('unknown IDs use local fallback budgets, isolated from listing names and advertised lengths', () => {
  const id = 'custom/unknown'
  const c = {
    ...connection(),
    catalog: [
      {
        id,
        name: 'GPT-5',
        capabilities: { contextWindow: 100, maxInputTokens: 44, maxOutputTokens: 12 },
      },
    ],
  }
  const r = resolveModel(c, id)
  assert.equal(r.parameters.contextBudget, 32768)
  assert.equal(r.parameters.maxOutputTokens, 4096)
  assert.equal(r.availableInput, undefined)
  assert.equal(r.source, 'recommended')
  const manual = resolveModel(c, id, {
    contextWindow: 32000,
    maxOutputTokens: 6000,
    maxInputTokens: 22000,
  })
  assert.equal(manual.parameters.contextBudget, 22000)
  assert.equal(manual.parameters.maxOutputTokens, 6000)
  assert.equal(resolveModel(c, id, { contextWindow: 9000 }).parameters.maxOutputTokens, 3000)
  assert.equal(
    resolveModel(c, id, { contextWindow: 9000 }, { maxOutputTokens: 9000 }).parameters
      .maxOutputTokens,
    8100
  )
})
test('known mode-specific input and output limits are applied when thinking is switched', () => {
  const c = connection('https://dashscope.aliyuncs.com/compatible-mode/v1')
  const on = resolveModel(c, 'qwen4-max', {}, { thinkingLevel: 'on' })
  const off = resolveModel(c, 'qwen4-max', {}, { thinkingLevel: 'none' })
  assert.deepEqual([on.cap.maxInputTokens, on.parameters.maxOutputTokens], [983616, 262144])
  assert.deepEqual([off.cap.maxInputTokens, off.parameters.maxOutputTokens], [991808, 131072])
})
test('each bundled catalog ID has a valid budget and ignores live overrides', () => {
  for (const [url, rows] of [
    ['https://openrouter.ai/api/v1', openRouter],
    ['https://api.siliconflow.cn/v1', siliconFlow],
  ] as const) {
    assert.ok(rows.length > 0)
    for (const [id, context, input] of rows) {
      const c = connection(url)
      const r = resolveModel(c, id)
      if (r.image) continue
      assert.ok(r.limits?.context && r.availableInput, id)
      assert.ok(r.limits.output || r.limits.budget, id)
      if (context) assert.equal(r.cap.contextWindow, context, id)
      if (input) assert.equal(r.cap.maxInputTokens, input, id)
      assert.ok(r.parameters.maxOutputTokens > 0 && r.parameters.contextBudget > 0, id)
      assert.ok(
        r.parameters.maxOutputTokens + r.parameters.contextBudget <= r.limits.context * 0.95,
        id
      )
      const catalog = [
        { id, capabilities: { maxInputTokens: 1, contextWindow: 3, maxOutputTokens: 1 } },
      ]
      assert.deepEqual(resolveModel({ ...c, catalog }, id).parameters, r.parameters, id)
    }
  }
})
test('legacy default snapshots follow the new ceiling, explicit scoped values survive reload', () => {
  const model = 'deepseek-flash'
  const c = { ...connection('https://api.deepseek.com/v1'), models: [model] }
  const legacy = modelConfigKey(c.baseUrl, model, c.protocol)
  const scoped = scopedKey(c, model)
  useSettings.setState({
    modelOverrides: {},
    modelParameters: { [legacy]: { contextBudget: 12345, maxOutputTokens: 4096 } },
  })
  migrateProfiles([c], c.id)
  updateConnections([c], { chatId: c.id, chatModel: model })
  assert.equal(useSettings.getState().contextBudget, 12345)
  assert.equal(useSettings.getState().maxOutputTokens, 393216)
  saveProfile(scoped, {}, { maxOutputTokens: 4096 })
  migrateProfiles([c], c.id)
  assert.equal(useSettings.getState().modelParameters[scoped].maxOutputTokens, 4096)
  saveProfile(scoped, {}, {})
  assert.equal(useSettings.getState().maxOutputTokens, 393216)
})

test('recommended efforts on known routes require an explicit selection', () => {
  const c = connection('/_hm/managed_fixture/v1')
  for (const model of ['deepseek-v4.1-flash-1017', 'deepseek-v4.1-flash-n']) {
    const r = resolveModel(c, model)
    assert.deepEqual(r.levels, ['auto', 'none', 'low', 'high', 'max'])
    assert.equal(r.origin('thinkingProtocol'), 'recommended')
    assert.equal(r.cap.supportsTools, undefined)
    assert.equal(r.cap.contextWindow, 1048576)
    const body = (thinkingLevel: ThinkingLevel) => {
      const { cap, thinking, parameters } = resolveModel(c, model, {}, { thinkingLevel })
      return buildChatCompletionBody({
        model,
        messages: [],
        capability: cap,
        thinking,
        ...parameters,
      })
    }
    assert.deepEqual(Object.keys(body('auto')), ['model', 'messages', 'stream', 'max_tokens'])
    assert.deepEqual(body('none').thinking, { type: 'disabled' })
    assert.equal(body('none').reasoning_effort, undefined)
    assert.equal(body('max').model, model)
    assert.equal(body('max').reasoning_effort, 'max')
    assert.deepEqual(body('max').thinking, { type: 'enabled' })
    assert.deepEqual(resolveModel(connection(), model).levels, [])
    assert.deepEqual(resolveModel(c, model, { kind: 'image' }).levels, [])
    assert.deepEqual(resolveModel(c, model, { thinkingProtocol: 'none' }).levels, [])
    assert.deepEqual(resolveModel(c, model, { thinkingProtocol: 'qwen-toggle' }).levels, [
      'auto',
      'none',
      'on',
    ])
  }
  assert.deepEqual(resolveModel(c, 'gpt-image-2.6').levels, [])
  assert.deepEqual(resolveModel(c, 'deepseek-v4.1-flash-new').levels, [])
  const migrated = connection('/_hm/legacy-0123456789abcdef/v1')
  assert.deepEqual(resolveModel(migrated, 'deepseek-v4.1-flash-n').levels, [
    'auto',
    'none',
    'low',
    'high',
    'max',
  ])
  assert.deepEqual(resolveModel(connection('/_hm/another_fixture/v1'), 'gpt-6.2-sol').levels, [
    'auto',
    'low',
    'medium',
    'high',
  ])
})
test('gateway effort limits take precedence over composer recommendations', () => {
  const id = 'deepseek-v4.1-flash-1017'
  const gateway = (info: object) => {
    const catalog = parseListing({ data: [{ id, ...info }] }, 'openai')
    return resolveModel({ ...connection('/_hm/managed_fixture/v1'), catalog }, id, {}, { thinkingLevel: 'max' })
  }
  assert.deepEqual(gateway({ capabilities: { thinking: false } }).levels, [])
  assert.deepEqual(gateway({ reasoning_efforts: [] }).levels, [])
  const limited = gateway({ reasoning_efforts: ['high'] })
  assert.deepEqual(limited.levels, ['auto', 'high'])
  assert.equal(limited.origin('thinkingProtocol'), 'gateway')
  assert.equal(limited.parameters.thinkingLevel, 'auto')
  assert.equal(limited.thinking, false)
})
test('family lookup uses display name and owner but never rewrites aliases', () => {
  const id = '中文/Route#1'
  const catalog = parseListing(
    {
      data: [
        { id, name: 'Gemini Flash', owned_by: 'openai' },
        { id: 'm', owned_by: 'anthropic' },
      ],
    },
    'openai'
  )
  const c = { ...connection(), catalog }
  const result = resolveModel(c, id)
  assert.equal(result.family, 'Gemini')
  assert.equal(resolveModel(c, 'm').family, 'Claude')
  assert.equal(
    buildChatCompletionBody({ model: id, messages: [], capability: result.cap }).model,
    id
  )
  assert.equal(result.cap.contextWindow, undefined)
  assert.deepEqual(result.levels, [])
})
test('local limits control lengths while gateway feature declarations remain effective', () => {
  const catalog = parseListing(
    {
      models: {
        'gpt-5': {
          context_length: 20000,
          limit: { output: 5000 },
          top_provider: { max_completion_tokens: 3000 },
          capabilities: { vision: false, streaming: true },
          reasoning_efforts: ['low', 'unknown'],
        },
      },
    },
    'openai'
  )
  const c = { ...connection('https://api.openai.com/v1'), catalog }
  const r = resolveModel(
    c,
    'gpt-5',
    { supportsVision: true, contextWindow: 900000 },
    { contextBudget: 60000, maxOutputTokens: 65536, thinkingLevel: 'high' }
  )
  assert.equal(r.entry?.context, 400000)
  assert.equal(r.cap.contextWindow, 400000)
  assert.equal(r.parameters.maxOutputTokens, 65536)
  assert.equal(r.parameters.contextBudget, 60000)
  const limited = resolveModel(c, 'gpt-5', { contextWindow: 20000, maxOutputTokens: 3000 })
  assert.equal(limited.parameters.maxOutputTokens, 3000)
  assert.equal(limited.parameters.contextBudget, 16000)
  assert.equal(r.parameters.thinkingLevel, 'auto')
  assert.equal(r.cap.supportsVision, false)
  assert.deepEqual(r.levels, ['auto', 'low'])
  assert.equal(r.source, 'manual')
  assert.equal(
    resolveModel(c, 'gpt-5', {}, { contextBudget: 12345 }).parameters.contextBudget,
    12345
  )
  assert.equal(resolveModel(c, 'gpt-5').source, 'gateway')
  assert.equal(resolveModel(c, 'gpt-4.1').entry?.context, 1047576)
  assert.equal(resolveModel(c, 'gpt-4o').entry?.output, 16384)
  assert.equal(resolveModel(c, 'gpt-5-preview-new').entry, undefined)
})
test('untrusted routing and incomplete metadata do not turn on optional parameters', () => {
  const c = connection('https://api.openai.com.example.test/v1')
  const catalog = parseListing(
    {
      data: [
        {
          id: 'gpt-5',
          max_tokens: -2,
          capabilities: { vision: 'true', tools: 1, thinking_protocol: 'made-up' },
        },
      ],
    },
    'openai'
  )
  const r = resolveModel({ ...c, catalog }, 'gpt-5')
  assert.deepEqual(r.levels, [])
  assert.equal(r.cap.supportsTools, undefined)
  assert.equal(r.cap.supportsVision, undefined)
  const body = buildChatCompletionBody({
    model: 'gpt-5',
    messages: [],
    capability: r.cap,
    ...r.parameters,
  })
  assert.deepEqual(Object.keys(body), ['model', 'messages', 'stream', 'max_tokens'])
  assert.throws(() =>
    checkedThinking({ model: 'm', maxOutputTokens: 100, capability: { maxOutputTokens: 10 } })
  )
  assert.throws(() => checkedThinking({ model: 'm', capability: { supportsStreaming: false } }))
})
function request(
  host: string,
  model: string,
  level: ThinkingLevel,
  protocol: Connection['protocol'] = 'openai'
) {
  const c = connection('https://' + host + '/v1', protocol)
  const r = resolveModel(c, model, {}, { thinkingLevel: level })
  return {
    model,
    protocol,
    capability: r.cap,
    ...r.parameters,
    thinking: r.thinking,
    messages: [{ role: 'user' as const, content: 'hi' }],
  }
}
test('OpenAI Chat and Responses keep fields and reasoning formats separate', () => {
  const body = buildChatCompletionBody(request('api.openai.com', 'o3', 'low'))
  assert.equal(body.reasoning_effort, 'low')
  assert.equal(body.max_completion_tokens, 100000)
  assert.equal(body.max_tokens, undefined)
  const alt = alternateBody(request('api.openai.com', 'gpt-6.3-astra', 'ultra', 'responses'))
  assert.deepEqual(alt.reasoning, { effort: 'xhigh', summary: 'auto' })
  assert.equal(alt.max_output_tokens, 128000)
  assert.ok(!('messages' in alt))
  assert.deepEqual(checkedThinking(request('api.openai.com', 'gpt-5', 'max')), {})
  assert.deepEqual(checkedThinking(request('api.openai.com', 'gpt-5.2', 'none')), {
    reasoning_effort: 'none',
  })
})
test('manual OpenAI effort presets keep xhigh, max and ultra distinct on both endpoints', () => {
  const model = 'unknown-chat'
  const manual = {
    supportsThinking: true,
    thinkingProtocol: 'openai-effort' as const,
    reasoningEffortValues: ['low', 'medium', 'high'] as ThinkingLevel[],
  }
  const levels = ['auto', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']
  for (const protocol of ['openai', 'responses'] as const) {
    const c = connection('https://example.test/v1', protocol)
    for (const thinkingLevel of ['xhigh', 'max', 'ultra'] as const) {
      const r = resolveModel(c, model, manual, { thinkingLevel })
      assert.deepEqual(r.levels, levels)
      const req = {
        model,
        protocol,
        capability: r.cap,
        ...r.parameters,
        thinking: r.thinking,
        messages: [],
      }
      if (protocol === 'responses') {
        assert.deepEqual(alternateBody(req).reasoning, { effort: thinkingLevel })
      } else {
        assert.equal(buildChatCompletionBody(req).reasoning_effort, thinkingLevel)
      }
    }
  }
  const restricted = { ...manual, reasoningEffortMap: {} }
  assert.deepEqual(resolveModel(connection(), model, restricted).levels, levels.slice(0, 4))
  const deepseek = { ...manual, thinkingProtocol: 'deepseek-effort' as const }
  assert.deepEqual(resolveModel(connection(), model, deepseek).levels, levels.slice(0, 4))
})
test('gateway effort lists, custom mappings and legacy xhigh selections stay scoped', () => {
  const model = 'my-model'
  const catalog = parseListing(
    { data: [{ id: model, reasoning_efforts: ['xhigh', 'max', 'ultra', 'ignored', 'ultra'] }] },
    'openai'
  )
  const c = { ...connection(), catalog }
  const r = resolveModel(c, model, {}, { thinkingLevel: 'ultra' })
  assert.deepEqual(r.levels, ['auto', 'xhigh', 'max', 'ultra'])
  assert.deepEqual(checkedThinking({ model, capability: r.cap, ...r.parameters, thinking: true }), {
    reasoning_effort: 'ultra',
  })
  const manual = {
    thinkingProtocol: 'openai-effort' as const,
    reasoningEffortValues: ['high', 'ultra'] as ThinkingLevel[],
    reasoningEffortMap: { ultra: 'custom' },
  }
  const custom = resolveModel(connection(), model, manual, { thinkingLevel: 'ultra' })
  assert.deepEqual(
    checkedThinking({ model, capability: custom.cap, ...custom.parameters, thinking: true }),
    { reasoning_effort: 'custom' }
  )
  assert.deepEqual(resolveModel(c, model, manual).levels, ['auto', 'ultra'])
  const limited = parseListing({ data: [{ id: model, reasoning_efforts: ['xhigh'] }] }, 'openai')
  const removed = resolveModel({ ...c, catalog: limited }, model, {}, { thinkingLevel: 'ultra' })
  assert.equal(removed.parameters.thinkingLevel, 'auto')
  assert.equal(removed.thinking, false)
  const legacy = { ...manual, reasoningEffortMap: { ultra: 'xhigh', max: 'max' } }
  const cached = { ...connection(), catalog: [{ id: model, capabilities: legacy }] }
  for (const resolved of [
    resolveModel(connection(), model, legacy, { thinkingLevel: 'ultra' }),
    resolveModel(cached, model, {}, { thinkingLevel: 'ultra' }),
  ]) {
    assert.deepEqual(resolved.levels, ['auto', 'high', 'xhigh'])
    assert.equal(resolved.parameters.thinkingLevel, 'xhigh')
  }
  const native = resolveModel(connection('https://api.openai.com/v1'), 'gpt-5.2')
  assert.deepEqual(native.levels, ['auto', 'none', 'low', 'medium', 'high', 'xhigh'])
})
test('Claude budget versus adaptive, invalid requests blocked', () => {
  const q = request('api.anthropic.com', 'claude-haiku-4-5', 'on', 'anthropic')
  assert.deepEqual(checkedThinking(q), { thinking: { type: 'enabled', budget_tokens: 8192, display: 'summarized' } })
  assert.equal(q.maxOutputTokens, 64000)
  for (const n of [0, 1023, q.maxOutputTokens, q.maxOutputTokens + 1])
    assert.throws(() => checkedThinking({ ...q, thinkingBudget: n }))
  assert.deepEqual(
    checkedThinking(request('api.anthropic.com', 'claude-sonnet-4-6', 'medium', 'anthropic')),
    { thinking: { type: 'adaptive', display: 'summarized' }, output_config: { effort: 'medium' } }
  )
  assert.deepEqual(
    checkedThinking(request('api.anthropic.com', 'claude-sonnet-4-6', 'auto', 'anthropic')),
    { thinking: { type: 'adaptive', display: 'summarized' } }
  )
})
test('DeepSeek toggles and efforts, Kimi, GLM, Qwen, MiniMax, Gemini native formats', () => {
  assert.deepEqual(checkedThinking(request('api.deepseek.com', 'deepseek-flash', 'none')), {
    thinking: { type: 'disabled' },
  })
  assert.deepEqual(checkedThinking(request('api.deepseek.com', 'deepseek-flash', 'max')), {
    thinking: { type: 'enabled' },
    reasoning_effort: 'max',
  })
  assert.deepEqual(checkedThinking(request('api.moonshot.ai', 'kimi-k3', 'low')), {
    reasoning_effort: 'low',
  })
  assert.deepEqual(checkedThinking(request('api.z.ai', 'glm-4.7', 'none')), {
    thinking: { type: 'disabled' },
  })
  assert.deepEqual(checkedThinking(request('api.z.ai', 'glm-5.3', 'none')), {})
  assert.deepEqual(checkedThinking(request('api.z.ai', 'glm-5.3', 'high')), {
    reasoning_effort: 'high',
  })
  assert.deepEqual(checkedThinking(request('dashscope.aliyuncs.com', 'qwen3-32b', 'on')), {
    enable_thinking: true,
  })
  assert.deepEqual(checkedThinking(request('api.minimax.io', 'MiniMax-M4', 'ultra')), {
    reasoning_effort: 'xhigh',
  })
  const body = alternateBody(
    request('generativelanguage.googleapis.com', 'models/gemini-2.5-flash', 'none', 'gemini')
  )
  assert.deepEqual(body.generationConfig?.thinkingConfig, { thinkingBudget: 0 })
})
test('connections and legacy migration isolate keys sharing the same host and model', async () => {
  const a = { ...connection(), remember: true },
    b = { ...a, id: 'b', key: 'different-fixture' }
  const legacy = modelConfigKey(a.baseUrl, 'gpt-5', 'openai')
  useSettings.setState({
    modelOverrides: { [legacy]: { supportsTools: true } },
    modelParameters: { [legacy]: { contextBudget: 32768, maxOutputTokens: 3333 } },
  })
  migrateProfiles([a, b], 'b')
  migrateProfiles([a, b], 'b')
  updateConnections([a, b], { chatId: 'b', chatModel: 'gpt-5' })
  assert.equal(useSettings.getState().maxOutputTokens, 3333)
  assert.equal(useSettings.getState().contextBudget, 65536)
  assert.ok(useSettings.getState().modelOverrides[scopedKey(b, 'gpt-5')].supportsTools)
  assert.ok(!scopedKey(b, 'gpt-5').includes(b.key))
  for (const patch of [
    { providerId: 'other' },
    { id: 'new' },
    { protocol: 'responses' as const },
    { revision: 'v2' },
    { baseUrl: 'https://other.test' },
  ])
    assert.notEqual(scopedKey(a, 'gpt-5'), scopedKey({ ...a, ...patch }, 'gpt-5'))
  selectModel('chat', 'a', 'gpt-5')
  assert.equal(useSettings.getState().maxOutputTokens, 128000)
  saveProfile(
    scopedKey(a, 'gpt-5'),
    { thinkingProtocol: 'deepseek-toggle' },
    { contextBudget: 12345, thinkingLevel: 'on' }
  )
  assert.equal(useSettings.getState().thinking, true)
  selectModel('chat', 'b', 'gpt-5')
  assert.equal(useSettings.getState().thinking, false)
  await initConnections()
  assert.equal(useSettings.getState().maxOutputTokens, 3333)
  selectModel('chat', 'a', 'gpt-5')
  assert.equal(useSettings.getState().contextBudget, 12345)
  saveProfile(scopedKey(a, 'gpt-5'), {}, {})
  assert.equal(useSettings.getState().contextBudget, 65536)
  assert.equal(useSettings.getState().thinking, false)
})
test('catalog display sorts names and versions without changing fallback priority', () => {
  const models = ['Qwen-2.1', 'gpt-6.10-astra', 'Z-Image-n', 'GPT-6.3-astra', 'gpt-6.2-astra']
  const c = { ...connection(), models: [...models] }
  assert.deepEqual(sortedModelIds(enabledModels(c)), [
    'gpt-6.2-astra',
    'GPT-6.3-astra',
    'gpt-6.10-astra',
    'Qwen-2.1',
    'Z-Image-n',
  ])
  assert.deepEqual(c.models, models)
  assert.equal(defaultModel(c, 'chat'), 'Qwen-2.1')
})
test('model selections are per connection and filter both menus and fallback models', async () => {
  const first = {
    ...connection(),
    remember: true,
    models: ['gpt-5', 'gpt-6.2-sol', 'gpt-image-2.6', 'seedream-5-5'],
    defaults: { chat: 'gpt-6.2-sol', image: 'gpt-image-2.6' },
  }
  const second = { ...first, id: 'b', key: 'other-fixture', enabledModels: ['gpt-image-2.6'] }
  assert.deepEqual(enabledModels(first), first.models)
  updateConnections([first, second], {
    chatId: first.id,
    chatModel: 'gpt-6.2-sol',
    imageId: first.id,
    imageModel: 'gpt-image-2.6',
  })
  const filtered = { ...first, enabledModels: ['gpt-5', 'seedream-5-5'] }
  updateConnections([filtered, second])
  assert.equal(useSettings.getState().chatModel, 'gpt-5')
  assert.equal(useSettings.getState().imageModel, 'seedream-5-5')
  assert.deepEqual(choices(second, 'chat'), [])
  assert.equal(defaultModel(second, 'image'), 'gpt-image-2.6')
  await initConnections()
  const [a, b] = useSettings.getState().connections
  assert.deepEqual(a.models, first.models)
  assert.deepEqual(choices(a, 'chat'), ['gpt-5'])
  assert.deepEqual(choices(a, 'image'), ['seedream-5-5'])
  assert.deepEqual(enabledModels(b), second.enabledModels)
  const chatOnly = { ...a, enabledModels: ['gpt-5'] }
  updateConnections([chatOnly, b])
  assert.equal(useSettings.getState().imageId, b.id)
  assert.equal(useSettings.getState().imageModel, 'gpt-image-2.6')
  updateConnections([chatOnly])
  assert.equal(useSettings.getState().imageModel, '')
  assert.equal(useSettings.getState().imageKey, '')
})

test('catalog refresh preserves checked IDs and manual aliases across failures and new models', async (t) => {
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  const c = addModelAlias({ ...connection(), enabledModels: ['gpt-5'] }, 'glm-custom')
  globalThis.fetch = async () =>
    Response.json({
      data: [{ id: 'gpt-5', context_length: 35000 }, 'gpt-5', 'gpt-6.3-astra', 'seedream-5-5'],
    })
  const loaded = await discover(c)
  assert.deepEqual(loaded.models, ['gpt-5', 'gpt-6.3-astra', 'seedream-5-5', 'glm-custom'])
  assert.deepEqual(choices(loaded, 'chat'), ['gpt-5', 'glm-custom'])
  assert.deepEqual(choices(loaded, 'image'), [])
  assert.equal(resolveModel(loaded, 'gpt-5').cap.contextWindow, 400000)
  assert.equal(loaded.catalog?.[0].capabilities?.contextWindow, undefined)
  const restricted = { ...loaded, enabledModels: ['glm-custom'] }
  const refreshed = await discover(restricted)
  assert.deepEqual(enabledModels(refreshed), ['glm-custom'])
  globalThis.fetch = async () => Response.json({ data: [] })
  const empty = await discover(refreshed)
  assert.equal(empty.status, 'unavailable')
  assert.deepEqual(empty.models, loaded.models)
  globalThis.fetch = async () => new Response('', { status: 503 })
  const failed = await discover(empty)
  assert.equal(failed.status, 'gateway')
  assert.deepEqual(enabledModels(failed), ['glm-custom'])
  assert.deepEqual(failed.models, loaded.models)
})

test('discovery is per key, does not test models and preserves cache on errors', async (t) => {
  const orig = fetch
  t.after(() => {
    globalThis.fetch = orig
  })
  const requests: string[] = []
  globalThis.fetch = async (url, init) => {
    requests.push(String(url))
    const key = new Headers(init?.headers).get('authorization')
    return Response.json({ data: [key === 'Bearer b' ? 'B' : 'A'] })
  }
  const left = await discover(connection()),
    right = await discover({ ...connection(), id: 'b', key: 'b' })
  assert.deepEqual(left.models, ['A'])
  assert.deepEqual(right.models, ['B'])
  assert.equal(left.checks, undefined)
  assert.ok(requests.every((r) => r.endsWith('/models')))
  globalThis.fetch = async () =>
    Response.json({ error: { message: 'fixture-only' } }, { status: 401 })
  const failed = await discover(left)
  assert.deepEqual(failed.models, ['A'])
  assert.equal(failed.status, 'invalid')
  assert.equal(failed.error, '***')
  for (const [status, expected] of [
    [429, 'limited'],
    [504, 'timeout'],
    [500, 'gateway'],
    [404, 'unavailable'],
  ])
    assert.equal(classifyError({ status }), expected)
  globalThis.fetch = async () =>
    new Response('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n')
  assert.equal(await testModel(left, 'A'), 'ok')
})
test('simulated Responses, Gemini and Messages streams honor native paths and authentication', async (t) => {
  const orig = fetch
  t.after(() => {
    globalThis.fetch = orig
  })
  for (const protocol of ['responses', 'gemini', 'anthropic'] as const) {
    const c = connection('https://example.test/v1', protocol)
    globalThis.fetch = async (url, init) => {
      const headers = new Headers(init?.headers)
      const auth =
        protocol === 'gemini'
          ? 'x-goog-api-key'
          : protocol === 'anthropic'
            ? 'x-api-key'
            : 'authorization'
      assert.ok(headers.get(auth)?.endsWith(c.key))
      assert.equal(init?.redirect, 'error')
      const path =
        protocol === 'responses'
          ? '/responses'
          : protocol === 'gemini'
            ? '/models/demo:streamGenerateContent?alt=sse'
            : '/messages'
      assert.equal(String(url), c.baseUrl + path)
      const events =
        protocol === 'responses'
          ? [{ type: 'response.output_text.delta', delta: 'OK' }, { type: 'response.completed' }]
          : protocol === 'gemini'
            ? [{ candidates: [{ content: { parts: [{ text: 'OK' }] }, finishReason: 'STOP' }] }]
            : [{ type: 'message_stop' }]
      return new Response(events.map((e) => 'data: ' + JSON.stringify(e) + '\n\n').join(''), {
        headers: { 'Content-Type': 'text/event-stream' },
      })
    }
    const stream =
      protocol === 'anthropic'
        ? streamMessage(
            c.key,
            { model: 'demo', messages: [], system: '' },
            new AbortController().signal,
            c.baseUrl
          )
        : streamChat(c.baseUrl, c.key, { model: 'demo', protocol, messages: [] })
    const results = []
    for await (const event of stream) results.push(event)
    assert.ok(
      protocol === 'anthropic'
        ? results.at(-1).type === 'message_stop'
        : results.at(-1).done && results[0].text === 'OK'
    )
  }
})
test('retired voice setting is removed alone and sources have no playback or microphone implementations', async () => {
  assert.equal(saved.has('chat-demo:tts-voice'), false)
  assert.equal(saved.get('other-site'), 'keep')
  for (const root of ['src', 'server'])
    for (const file of await readdir(root, { recursive: true })) {
      if (!/\.(tsx?|css)$/.test(file)) continue
      assert.doesNotMatch(
        file,
        /ReadAloud|ReadingBars|VoiceButton|Spectrum|speech|useVoiceInput|recorder/i
      )
      assert.doesNotMatch(
        await readFile(root + '/' + file, 'utf8'),
        /ttsVoice|stopReadAloud|readAloud|SpeechRecognition|SpeechSynthesis|MediaRecorder|getUserMedia|AudioContext|\/tts\b|朗读|麦克风|音色|语音输入|录音/i
      )
    }
})

test('late model results cannot cross routes, protocols or credential revisions', async () => {
  const { recordOutcome } = await import('../src/services/connections.ts')
  const c = { ...connection(), revision: 'new' }
  updateConnections([c], { chatId: c.id, chatModel: 'gpt-5' })
  for (const stale of [
    { ...c, revision: 'old' },
    { ...c, protocol: 'responses' as const },
    { ...c, id: 'other' },
  ])
    recordOutcome(stale, 'gpt-5', 'ok')
  assert.equal(useSettings.getState().connections[0].checks, undefined)
  recordOutcome(c, 'gpt-5', 'ok')
  const result = resolveModel(useSettings.getState().connections[0], 'gpt-5')
  assert.equal(result.verified, true)
  assert.equal(result.source, 'tested')
  assert.equal(result.origin('supportsStreaming'), 'tested')
  assert.equal(result.cap.supportsTools, undefined)
})
test('changing gateway before a queued upload cancels before network I/O', async (t) => {
  const { uploadFile } = await import('../src/services/api/client.ts')
  const orig = fetch
  t.after(() => {
    globalThis.fetch = orig
  })
  let sent = false
  globalThis.fetch = async () => {
    sent = true
    return Response.json({})
  }
  await assert.rejects(uploadFile('stale', new File(['ok'], 'demo.txt'), 'user_data'), /连接已切换/)
  const c = connection('https://changed.test/v1', 'anthropic')
  updateConnections([c], { chatId: c.id, chatModel: 'gpt-5' })
  await assert.rejects(
    uploadFile(c.key, new File(['ok'], 'demo.txt'), 'user_data', undefined, {
      baseUrl: 'https://original.test/v1',
      chatId: c.id,
    }),
    /连接已切换/
  )
  assert.equal(sent, false)
})

test('only supported legacy effort names survive malformed settings', () => {
  for (const values of [['medium', 'experimental', 'medium', 'on', 'auto'], 'medium', null]) {
    const r = resolveModel(connection(), 'gpt-5', {
      thinkingProtocol: 'openai-effort',
      reasoningEffortValues: values as ThinkingLevel[],
    })
    assert.deepEqual(r.levels, Array.isArray(values) ? ['auto', 'medium'] : ['auto'])
  }
  const [info] = parseListing(
    { data: [{ id: 'm', maxInputTokens: 56000, inputTokenLimit: 64000, limit: { input: 16000 } }] },
    'openai',
    'file'
  )
  assert.equal(info.capabilities?.maxInputTokens, 16000)
})

test('local catalog, streams and both image endpoints send the matching revision only to the proxy', async (t) => {
  const { generateImage } = await import('../src/services/api/openai.ts')
  const orig = fetch
  t.after(() => {
    globalThis.fetch = orig
  })
  const calls: string[] = []
  const protocols: string[] = []
  const baseUrl = '/_hm/work_profile/v1'
  const revision = 'local-fixture'
  globalThis.fetch = async (url, init) => {
    const path = String(url).slice(baseUrl.length)
    calls.push(path)
    const h = new Headers(init?.headers)
    protocols.push(h.get('x-chat-protocol') ?? '')
    assert.ok(String(url).startsWith(baseUrl + '/'))
    assert.equal(h.get('x-profile-revision'), revision)
    assert.equal(h.get('x-haohanyh'), '1')
    assert.ok(!h.has('authorization') && !h.has('x-api-key'))
    if (path === '/models') return Response.json({ data: [{ id: 'demo' }] })
    if (path.startsWith('/images/')) return Response.json({ data: [{ b64_json: 'YWJj' }] })
    const body =
      path === '/responses'
        ? 'data: {"type":"response.output_text.delta","delta":"OK"}\n\ndata: {"type":"response.completed"}\n\n'
        : path === '/messages'
          ? 'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"OK"}}\n\ndata: {"type":"message_stop"}\n\n'
          : 'data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n'
    return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } })
  }
  const c = await discover({ ...connection(baseUrl), key: '@local', revision, managed: true })
  assert.equal(c.status, 'ok')
  for (const protocol of ['openai', 'responses', 'anthropic'] as const)
    assert.equal(await testModel({ ...c, protocol }, 'demo'), 'ok')
  for (const image of [undefined, new Blob(['data'], { type: 'image/png' })])
    await generateImage(baseUrl, c.key, {
      revision,
      prompt: 'demo',
      model: 'demo',
      n: 1,
      size: 'auto',
      image,
      quality: 'medium',
      outputFormat: 'png',
    })
  assert.deepEqual(calls, [
    '/models',
    '/chat/completions',
    '/responses',
    '/messages',
    '/images/generations',
    '/images/edits',
  ])
  assert.deepEqual(protocols, ['', 'openai', 'responses', 'anthropic', '', ''])
})
