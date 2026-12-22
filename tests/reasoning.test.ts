import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ChatRequest, ChatDelta } from '../src/services/api/openai.ts'
import type { MessageBlockState } from '../src/services/chat/reply.ts'
import type { AssistantMessage, UserMessage } from '../src/services/chat/types.ts'
import type { Connection } from '../src/services/settings.ts'

Object.assign(globalThis, {
  __API_ORIGIN__: 'https://example.test',
  location: { protocol: 'file:' },
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
})
const { streamChat, buildChatCompletionBody } = await import('../src/services/api/openai.ts')
const { alternateBody } = await import('../src/services/api/alternate.ts')
const { readMessageEvent } = await import('../src/services/api/parseEvent.ts')
const { applyEvent, toRequestMessages, applyProviderActivity, settleReply, shouldReportNoContent, canContinueReply } =
  await import('../src/services/chat/reply.ts')
const { ResponseBlocks } = await import('../src/services/chat/responseBlocks.ts')
const { buildReplyView } = await import('../src/services/chat/view.ts')
const { replyText } = await import('../src/services/chat/presentation.ts')
const { checkedThinking, requestSummary } = await import('../src/services/models/reasoning.ts')
const { chatProtocolsFor } = await import('../src/services/models/detection.ts')
const { resolveModel } = await import('../src/services/models/capabilities.ts')

const request: ChatRequest = {
  model: 'gpt-5',
  protocol: 'responses',
  messages: [],
  thinkingLevel: 'auto',
}
const reply: AssistantMessage = {
  id: 'a',
  role: 'assistant',
  model: 'claude-opus-4-6',
  status: 'done',
  prefix: false,
  createdAt: 1,
  blocks: [],
}
const connection: Connection = {
  id: 'a',
  name: 'test',
  baseUrl: '/_hm/fixture/v1',
  protocol: 'openai',
  key: '@local',
  models: ['gpt-5'],
}

async function stream(events: unknown[], overrides: Partial<ChatRequest> = {}) {
  const original = globalThis.fetch
  const sse = events
    .map((e) => (typeof e === 'string' ? e : 'data: ' + JSON.stringify(e)))
    .join('\n\n')
  globalThis.fetch = async () =>
    new Response(sse + '\n\ndata: [DONE]', { headers: { 'Content-Type': 'text/event-stream' } })
  const chunks: ChatDelta[] = []
  try {
    for await (const chunk of streamChat('https://example.test/v1', 'fixture-only', {
      ...request,
      ...overrides,
    })) {
      chunks.push(chunk)
    }
  } finally {
    globalThis.fetch = original
  }
  return {
    chunks,
    reasoning: chunks.map((c) => c.reasoning).join(''),
    answer: chunks.map((c) => c.text).join(''),
    stop: chunks.at(-1)?.stopReason,
  }
}
const chat = (model: string, deltas: unknown[], off = false) =>
  stream(
    deltas.map((delta) => ({ choices: [{ delta }] })),
    { model, protocol: 'openai', thinkingLevel: off ? 'none' : 'auto' }
  )

test('Responses summary preserves effort and leaves probes, disabled reasoning and unknown gateways alone', () => {
  const body = (options: Partial<ChatRequest>) =>
    (alternateBody({ ...request, ...options }) as { reasoning?: unknown }).reasoning
  assert.deepEqual(body({}), { summary: 'auto' })
  assert.deepEqual(
    body({
      model: 'openai/o4-mini',
      thinking: true,
      thinkingLevel: 'high',
      capability: {
        supportsThinking: true,
        thinkingProtocol: 'openai-effort',
        reasoningEffortValues: ['high'],
      },
    }),
    { summary: 'auto', effort: 'high' }
  )
  for (const options of [
    { thinkingLevel: undefined },
    { thinkingLevel: 'none' as const },
    { model: 'custom' },
    { model: 'gpt-5-chat-latest' },
    { capability: { supportsThinking: false } },
    { capability: { requestReasoningSummary: false } },
  ]) {
    assert.equal(body(options), undefined)
  }
  assert.deepEqual(body({ model: 'alias', capability: { requestReasoningSummary: true } }), {
    summary: 'auto',
  })
  assert.equal(buildChatCompletionBody({ ...request, protocol: 'openai' }).reasoning, undefined)
})

test('reasoning-only output stopped by the budget remains continuable', () => {
  const reasoningOnly: AssistantMessage = {
    ...reply,
    protocol: 'openai',
    prefix: true,
    stopReason: 'max_tokens',
    blocks: [{ type: 'thinking', thinking: '仍在思考', summary: true }],
  }
  assert.equal(shouldReportNoContent('openai', reasoningOnly), false)
  assert.equal(canContinueReply(reasoningOnly), true)
  assert.equal(shouldReportNoContent('responses', { ...reasoningOnly, protocol: 'responses' }), false)
  assert.equal(shouldReportNoContent('openai', { ...reasoningOnly, stopReason: 'end_turn' }), true)
  assert.equal(shouldReportNoContent('openai', { ...reasoningOnly, stopReason: 'refusal' }), false)
})

test('Chat infers truncation only for reasoning-only streams with no finish reason', async () => {
  const model = 'deepseek-v4.1-flash-1214-x'
  const thought = { reasoning_content: '只完成思考' }
  assert.equal((await chat(model, [thought])).stop, 'max_tokens')
  assert.equal((await chat(model, [])).stop, 'end_turn')
  assert.equal((await chat(model, [thought, { content: '回答' }])).stop, 'end_turn')
  for (const [finish_reason, expected] of [
    ['stop', 'end_turn'], ['length', 'max_tokens'], ['content_filter', 'refusal'], ['tool_calls', 'tool_use'],
  ]) {
    const result = await stream([
      { choices: [{ delta: thought, finish_reason: null }] },
      { choices: [{ delta: null, finish_reason }] },
      { choices: [], usage: { completion_tokens: 16 } },
    ], { model, protocol: 'openai' })
    assert.equal(result.stop, expected, finish_reason)
  }
})

test('only settled workspace calls can be reused after reaching the output limit', () => {
  const call = { type: 'tool_use' as const, id: 'a', name: 'list_dir', input: { path: '.' } }
  const result = { type: 'tool_result' as const, tool_use_id: 'a', status: 'done' as const, content: '[]' }
  const partial: AssistantMessage = {
    ...reply, prefix: true, stopReason: 'max_tokens', blocks: [call, result],
  }
  assert.equal(canContinueReply(partial), true)
  assert.equal(canContinueReply({ ...partial, blocks: [call] }), false)
  assert.equal(canContinueReply({ ...partial, blocks: [call, { ...result, status: 'stopped' }] }), false)
  assert.equal(canContinueReply({ ...partial, status: 'stopped' }), false)
  assert.equal(canContinueReply({ ...partial, stopReason: 'refusal' }), false)
})

test('model route is scoped and overrides earlier tests without forcing a fallback', () => {
  const c: Connection = {
    ...connection,
    modelProtocols: { 'gpt-5': 'responses', 'claude-opus-4-6': 'anthropic' },
    checks: [{ id: 'gpt-5', protocol: 'openai', status: 'ok' }],
  }
  assert.deepEqual(chatProtocolsFor(c, 'gpt-5'), ['responses'])
  assert.deepEqual(chatProtocolsFor(c, 'claude-opus-4-6'), ['anthropic'])
  assert.equal(chatProtocolsFor(c, 'qwen3-32b')[0], 'openai')
  assert.deepEqual(chatProtocolsFor({ ...c, protocol: 'gemini' }, 'gpt-5'), ['gemini'])
  for (const [model, format, protocol] of [
    ['gpt-5', 'openai-effort', 'openai'],
    ['claude-opus-4-6', 'anthropic-adaptive', 'anthropic'],
    ['Qwen/Qwen3-32B', 'qwen-toggle'],
    ['glm-4.7', 'deepseek-toggle'],
    ['kimi-k3.1-pro-n', 'openai-effort'],
    ['kimi-k2.5', 'deepseek-toggle'],
    ['MiniMax-M4', 'openai-effort', 'openai'],
    ['glm-4.6', 'deepseek-toggle'],
    ['Qwen/Qwen3-30B-A3B', 'qwen-toggle'],
  ]) {
    assert.equal(resolveModel({ ...c, modelProtocols: { ...c.modelProtocols, [model]: protocol } }, model).cap.thinkingProtocol, format, model)
  }
})

test('Messages keeps Claude thinking opt-in and Gemini keeps the selected budget', () => {
  const c = { ...request, protocol: 'anthropic' as const, model: 'claude-opus-4-6' }
  assert.deepEqual(checkedThinking(c), {})
  assert.deepEqual(checkedThinking({
    ...c,
    model: 'claude-fable-5-2',
    capability: resolveModel({ ...connection, protocol: 'anthropic' }, 'claude-fable-5-2').cap,
  }), {
    thinking: { type: 'adaptive', display: 'summarized' },
  })
  assert.deepEqual(
    checkedThinking({
      ...c,
      thinking: true,
      thinkingLevel: 'high',
      capability: resolveModel({ ...connection, protocol: 'anthropic' }, c.model).cap,
    }),
    { thinking: { type: 'adaptive', display: 'summarized' }, output_config: { effort: 'high' } }
  )
  const body = alternateBody({
    ...request,
    model: 'gemini-2.5-flash',
    protocol: 'gemini',
    thinking: true,
    thinkingLevel: 'on',
    thinkingBudget: 2048,
    capability: {
      supportsThinking: true,
      supportsThinkingBudget: true,
      thinkingProtocol: 'gemini-budget',
    },
  })
  assert.deepEqual(body.generationConfig?.thinkingConfig, {
    thinkingBudget: 2048,
    includeThoughts: true,
  })
})

test('new adaptive Claude Opus releases request the public summary by default', () => {
  for (const model of ['claude-opus-4-7', 'claude-opus-4-8']) {
    const capability = resolveModel({ ...connection, protocol: 'anthropic' }, model).cap
    assert.deepEqual(checkedThinking({ model, protocol: 'anthropic', thinkingLevel: 'auto', capability }), {
      thinking: { type: 'adaptive', display: 'summarized' },
    })
    assert.deepEqual(checkedThinking({ model, protocol: 'anthropic', thinking: true, thinkingLevel: 'medium', capability }), {
      thinking: { type: 'adaptive', display: 'summarized' },
      output_config: { effort: 'medium' },
    })
  }
  assert.deepEqual(checkedThinking({
    model: 'custom-claude-alias',
    protocol: 'anthropic',
    thinkingLevel: 'auto',
    capability: {
      requestReasoningSummary: true,
      supportsThinking: true,
      thinkingProtocol: 'anthropic-adaptive',
    },
  }), { thinking: { type: 'adaptive', display: 'summarized' } })
})

test('explicit summary setting is scoped to protocols with a summary request', () => {
  const base = { model: 'my-private-model', thinkingLevel: 'auto' as const }
  assert.equal(requestSummary({ ...base, protocol: 'responses' }), false)
  assert.equal(requestSummary({ ...base, protocol: 'gemini' }), false)
  assert.equal(requestSummary({
    ...base, protocol: 'responses', capability: { requestReasoningSummary: true },
  }), true)
  assert.equal(requestSummary({
    ...base, protocol: 'gemini', capability: { requestReasoningSummary: true },
  }), true)
  assert.equal(requestSummary({
    ...base, protocol: 'anthropic', capability: { requestReasoningSummary: true },
  }), true)
  assert.equal(requestSummary({
    ...base, protocol: 'responses', capability: { requestReasoningSummary: false },
  }), false)
  assert.equal(requestSummary({ ...base, protocol: 'openai', capability: { requestReasoningSummary: true } }), false)
  assert.equal(requestSummary({ ...base, protocol: 'gemini', thinkingLevel: 'none', capability: { requestReasoningSummary: true } }), false)
})

for (const [model, delta] of [
  ['Qwen/Qwen3-32B', { reasoning_content: '步骤', reasoning: '步骤' }],
  ['kimi-k2.5', { reasoning_content: '步骤' }],
  ['GLM-4.7', { reasoning_content: '', reasoning: '步骤' }],
  ['MiniMax-M2.5', { reasoning_details: [{ type: 'text', text: '步骤' }] }],
  ['deepseek-reasoner', { reasoning_content: '步骤' }],
  ['claude-opus-4-6', { thinking: '步骤' }],
  ['alias', { content: [{ type: 'thinking', thinking: '步骤', signature: 'SECRET' }] }],
  [
    'openrouter',
    {
      reasoning_details: [
        { type: 'reasoning.encrypted', data: 'SECRET' },
        { type: 'reasoning.summary', summary: '步骤' },
      ],
    },
  ],
] as const) {
  test(model + ' Chat stream isolates visible work from answers', async () => {
    const events = [delta, { content: [{ type: 'text', text: '正文' }] }]
    const result = await chat(model, events)
    assert.equal(result.reasoning, '步骤')
    assert.equal(result.answer, '正文')
    assert.doesNotMatch(JSON.stringify(result.chunks), /SECRET/)
    const off = await chat(model, events, true)
    assert.equal(off.reasoning, '')
    assert.equal(off.answer, '正文')
  })
}

test('MiniMax tags can cross every chunk boundary and examples in the answer are kept', async () => {
  for (const tag of ['think', 'thinking']) {
    const answer = '正文 <think>示例</think>'
    const split = [...(' <' + tag + '>第一步</' + tag + '>' + answer)].map((content) => ({
      content,
    }))
    const result = await chat('MiniMax-M2', split)
    assert.equal(result.reasoning, '第一步')
    assert.equal(result.answer, answer)
    assert.equal((await chat('MiniMax-M2', split, true)).answer, answer)
  }
})

test('Chat mirrors across tags, fields and structured parts keep only the new text', async () => {
  for (const deltas of [
    [{ content: '<think>核对</think>' }, { reasoning_content: '核' }, { reasoning_content: '对资料' }],
    [{ reasoning_content: '核对' }, { content: '<think>核对资料</think>' }],
    [{ reasoning: '核对' }, { thinking: '核对' }, { reasoning_details: [{ type: 'text', text: '核对资料' }] }],
    [{ reasoning_content: '核对资料' }, { content: [{ type: 'thinking', thinking: '核对资料' }] }],
  ]) {
    const result = await chat('MiniMax-M2.5', [...deltas, { content: '正文' }])
    assert.equal(result.reasoning, '核对资料')
    assert.equal(result.answer, '正文')
  }
  const words = await chat('qwen3', [
    { reasoning_content: '看' }, { reasoning_content: '看' },
    { reasoning: '下一步' }, { content: '哈' }, { content: '哈' },
  ])
  assert.equal(words.reasoning, '看看下一步')
  assert.equal(words.answer, '哈哈')
  const distinct = await chat('alias', [{ reasoning_content: '检查完毕', reasoning_details: [
    { type: 'reasoning.text', text: '第一条独立要点' },
    { type: 'reasoning.text', text: '第二条独立要点' },
  ] }])
  assert.equal(distinct.reasoning, '检查完毕第一条独立要点第二条独立要点')
})

test('structured Chat and Gemini summaries arriving after text stay before the answer', async () => {
  const results = [
    await chat('glm-4.7', [{ content: [{ type: 'text', text: '正文' }, { type: 'thinking', thinking: '摘要' }] }]),
    await stream([{ candidates: [{ content: { parts: [{ text: '正文' }, { thought: true, text: '摘要' }] }, finishReason: 'STOP' }] }], { protocol: 'gemini', model: 'gemini-2.5-pro' }),
  ]
  for (const result of results) {
    assert.equal(result.chunks.find((chunk) => chunk.reasoning)?.beforeAnswer, true)
  }
})

test('structured reasoning keeps its original order and repeated words across fields', async () => {
  const mixed = await chat('openrouter', [{ reasoning_details: [
    { type: 'reasoning.summary', summary: '先' },
    { type: 'reasoning.text', text: '看' },
    { type: 'reasoning.text', text: '看' },
    { type: 'reasoning.summary', summary: '再核对' },
  ] }])
  assert.equal(mixed.reasoning, '先看看再核对')
  const aliases = await chat('kimi-k3', [
    { reasoning_content: '先' },
    { reasoning_content: '看', reasoning: '看' },
    { reasoning: '看' },
    { reasoning_details: [{ type: 'reasoning.text', text: '先看看再核对' }] },
  ])
  assert.equal(aliases.reasoning, '先看看再核对')
})

const thought = {
  type: 'reasoning',
  id: 'r',
  encrypted_content: 'SECRET',
  summary: [
    { type: 'summary_text', text: '摘要1' },
    { type: 'summary_text', text: '摘要2' },
  ],
}
const answer = { type: 'message', id: 'm', content: [{ type: 'output_text', text: '正文' }] }
const completed = { type: 'response.completed', response: { output: [thought, answer] } }
test('Responses keeps the same item when ID and index arrive on different events', async () => {
  const result = await stream([
    { type: 'response.reasoning_summary_text.delta', delta: '摘' },
    { type: 'response.reasoning_summary_text.done', item_id: 'r', text: '摘要1' },
    { type: 'response.output_item.done', output_index: 0, item: thought },
    { type: 'response.output_text.delta', delta: '正' },
    { type: 'response.output_text.done', output_index: 1, text: '正文' },
    completed,
  ])
  assert.equal(result.reasoning, '摘要1\n\n摘要2')
  assert.equal(result.answer, '正文')
})

test('Responses final output order reconciles multiple anonymous items without duplicating snapshots', async () => {
  const first = { type: 'message', id: 'first', content: [{ type: 'output_text', text: '第一段回答' }] }
  const second = { type: 'message', id: 'second', content: [{ type: 'output_text', text: '第二段回答' }] }
  const result = await stream([
    { type: 'response.output_text.delta', output_index: 0, delta: '第一段' },
    { type: 'response.output_text.delta', output_index: 1, delta: '第二段' },
    { type: 'response.completed', response: { output: [first, second] } },
  ])
  const view = buildReplyView(responseReply(result.chunks), false)
  assert.equal(view.answer?.text, '第一段回答第二段回答')
  assert.deepEqual(view.steps, [])
})

test('a final summary can shift anonymous output indexes without duplicating messages', async () => {
  const second = { ...answer, id: 'm2', content: [{ type: 'output_text', text: '后段' }] }
  const result = await stream([
    { type: 'response.output_text.delta', output_index: 0, delta: '正' },
    { type: 'response.output_text.delta', output_index: 1, delta: '后段' },
    { type: 'response.completed', response: { output: [thought, answer, second] } },
  ])
  const view = buildReplyView(responseReply(result.chunks), false)
  assert.equal(view.answer?.text, '正文后段')
  assert.deepEqual(view.steps.map(step => step.type), ['thinking'])
  const repeated = await stream([
    { type: 'response.output_text.delta', output_index: 0, delta: '正文' },
    { type: 'response.completed', response: { output: [thought, answer, { ...answer, id: 'm2' }] } },
  ])
  assert.equal(buildReplyView(responseReply(repeated.chunks), false).answer?.text, '正文正文')
  const inserted = await stream([
    { type: 'response.output_text.delta', output_index: 0, delta: '后段' },
    { type: 'response.completed', response: { output: [answer, second] } },
  ])
  assert.equal(buildReplyView(responseReply(inserted.chunks), false).answer?.text, '正文后段')
})

function responseReply(chunks: ChatDelta[], initial = reply) {
  const blocks = new ResponseBlocks(initial.blocks.length)
  let message = initial
  for (const chunk of chunks) {
    if (chunk.position) message = blocks.apply(message, chunk, 1)
  }
  return settleReply(message, 'done', 2)
}

test('Responses reorders late IDs, parts and search without moving a previous tool round', async () => {
  const first = { type: 'message', id: 'first', content: [
    { type: 'output_text', text: '正文' }, { type: 'output_text', text: '前段' },
  ] }
  const second = { type: 'message', id: 'second', content: [{ type: 'output_text', text: '后段' }] }
  const search = { type: 'web_search_call', id: 's', status: 'completed' }
  const result = await stream([
    { type: 'response.output_text.delta', item_id: 'second', delta: '后段' },
    { type: 'response.output_text.delta', item_id: 'first', content_index: 1, delta: '前' },
    { type: 'response.reasoning_summary_text.delta', item_id: 'r', summary_index: 1, delta: '摘要2' },
    { type: 'response.output_text.delta', item_id: 'first', content_index: 0, delta: '正' },
    { type: 'response.web_search_call.in_progress', item_id: 's', output_index: 1 },
    { type: 'response.reasoning_summary_text.delta', item_id: 'r', summary_index: 0, delta: '摘要1' },
    { type: 'response.completed', response: { output: [thought, search, first, second] } },
  ])
  const prefix: AssistantMessage['blocks'] = [
    { type: 'text', text: '前言' },
    { type: 'tool_use', id: 'tool', name: 'read_file', input: {} },
    { type: 'tool_result', tool_use_id: 'tool', status: 'done', content: 'ok' },
  ]
  const message = responseReply(result.chunks, { ...reply, blocks: prefix })
  assert.deepEqual(message.blocks.slice(0, prefix.length), prefix)
  const view = buildReplyView(message, false)
  assert.deepEqual(view.steps.map(step => step.type), ['text', 'file', 'thinking', 'activity'])
  const step = view.steps[2]
  assert.ok(step.type === 'thinking')
  assert.equal(step.blocks.map(block => block.thinking).join(''), '摘要1\n\n摘要2')
  assert.equal(view.answer?.text, '正文前段后段')
  assert.equal(replyText(view), '前言\n\n正文前段后段')
})

test('unindexed late summaries precede the answer even without a completed output array', async () => {
  const result = await stream([
    { type: 'response.output_text.delta', delta: '正文' },
    { type: 'response.reasoning_summary_text.delta', delta: '摘要' },
    { type: 'response.completed' },
  ])
  const view = buildReplyView(responseReply(result.chunks), false)
  assert.equal(view.answer?.text, '正文')
  assert.deepEqual(view.steps.map(step => step.type), ['thinking'])
})

test('part indexes order anonymous output and late replay cannot extend a finished part', async () => {
  const result = await stream([
    { type: 'response.output_text.delta', item_id: 'm', content_index: 1, delta: '文' },
    { type: 'response.output_text.delta', item_id: 'm', content_index: 0, delta: '正' },
    { type: 'response.content_part.done', item_id: 'm', content_index: 0, part: { type: 'output_text', text: '正' } },
    { type: 'response.output_text.delta', item_id: 'm', content_index: 0, delta: '正' },
    { type: 'response.reasoning_summary_text.delta', summary_index: 1, delta: '第二步' },
    { type: 'response.reasoning_summary_text.delta', summary_index: 0, delta: '第一步' },
    { type: 'response.completed' },
  ])
  const view = buildReplyView(responseReply(result.chunks), false)
  assert.equal(view.answer?.text, '正文')
  const step = view.steps[0]
  assert.ok(step.type === 'thinking')
  assert.equal(step.blocks.map(block => block.thinking).join(''), '第一步\n\n第二步')
})

test('interleaved reasoning and summary deltas keep separate snapshot offsets per part', async () => {
  const result = await stream([
    { type: 'response.reasoning_text.delta', item_id: 'r', delta: '摘' },
    { type: 'response.reasoning_summary_text.delta', item_id: 'r', delta: '摘要' },
    { type: 'response.reasoning_text.delta', item_id: 'r', delta: '要1' },
    { type: 'response.reasoning_summary_text.done', item_id: 'r', text: '摘要1' },
    completed,
  ])
  assert.equal(result.reasoning, '摘要1\n\n摘要2')
  const step = buildReplyView(responseReply(result.chunks), false).steps[0]
  assert.ok(step.type === 'thinking' && step.blocks.every(b => b.summary))
})

test('Responses ignores replayed event IDs and mirrored summary fields but preserves repeated tokens', async () => {
  const token = { type: 'response.reasoning_text.delta', item_id: 'r', delta: '看', sequence_number: 1 }
  const result = await stream([
    token, token, { ...token, sequence_number: 2 },
    { type: 'response.reasoning_text.done', item_id: 'r', text: '看看' },
    { type: 'response.reasoning_summary_text.done', item_id: 'r', text: '看看' },
    { type: 'response.completed', response: { output: [answer] } },
  ])
  assert.equal(result.reasoning, '看看')
  assert.equal(result.chunks.some((chunk) => chunk.summary), true)
})
test('Responses SSE event names, part/item/done snapshots, partial suffixes and several summary parts', async () => {
  const result = await stream([
    'event: response.reasoning_summary_text.delta\ndata: {"item_id":"r","output_index":0,"delta":"摘"}',
    { type: 'response.reasoning_summary_text.done', item_id: 'r', text: '摘要1' },
    { type: 'response.reasoning_summary_part.done', item_id: 'r', part: thought.summary[0] },
    { type: 'response.output_item.done', item: thought, output_index: 0 },
    { type: 'response.output_text.delta', output_index: 1, delta: '正' },
    { type: 'response.output_text.done', output_index: 1, text: '正文' },
    completed,
  ])
  assert.equal(result.reasoning, '摘要1\n\n摘要2')
  assert.equal(result.answer, '正文')
  assert.equal(result.stop, 'end_turn')
  assert.doesNotMatch(JSON.stringify(result.chunks), /SECRET/)
  assert.equal((await stream([completed], { thinkingLevel: 'none' })).reasoning, '')
})

test('Responses late summary does not duplicate the unindexed final answer or lose stop reasons', async () => {
  const late = await stream([{ type: 'response.output_text.delta', delta: '正文' }, completed])
  assert.equal(late.answer, '正文')
  assert.equal(late.chunks.find((c) => c.reasoning)?.beforeAnswer, true)
  const truncated = await stream([{ type: 'response.incomplete', response: { output: [answer] } }])
  assert.equal(truncated.stop, 'max_tokens')
  assert.equal(truncated.answer, '正文')
  assert.equal(
    (await stream([{ type: 'response.refusal.delta', delta: 'no' }, completed])).stop,
    'refusal'
  )
})

test('late Chat-compatible reasoning is placed before the final answer without interleaving duplication', async () => {
  const result = await chat('alias', [{ content: '正文' }, { reasoning_content: '迟到摘要' }])
  const late = result.chunks.find((chunk) => chunk.reasoning)
  assert.equal(late?.beforeAnswer, true)
  assert.equal(result.reasoning, '迟到摘要')
  assert.equal(result.answer, '正文')
})

test('local archive preserves displayed summary labels through normalization', async () => {
  const { toSessionFile } = await import('../src/services/chat/history/toArchive.ts')
  const { toLocalSession } = await import('../src/services/chat/history/toLocal.ts')
  const source: import('../src/services/chat/types.ts').Session = {
    id:'session', title:null, pinned:false, createdAt:1700000000000, updatedAt:1700000000001, rootMessageId:'u', currentMessageId:'a',
    messages:[
      {id:'u',role:'user',content:'提问',files:[],createdAt:1700000000000},
      {...reply,id:'a',parentId:'u',model:'gpt-5',thinking:true,blocks:[{type:'thinking',thinking:'摘要',summary:true,elapsedSeconds:1},{type:'text',text:'正文'}]},
    ],
  }
  const archive = toSessionFile(source,()=>null)
  const restored = toLocalSession({
    ...archive,
    messages: archive.messages.map((message) => message.role === 'USER'
      ? { ...message, parent_id: null }
      : { ...message, parent_id: 1 }),
  }).session
  const thought = restored.messages.find(item=>item.role==='assistant')
  assert.ok(thought && thought.role === 'assistant')
  assert.equal(thought.blocks[0]?.type === 'thinking' && thought.blocks[0].summary,true)
  assert.equal(buildReplyView(thought,false).steps[0]?.type === 'thinking' && buildReplyView(thought,false).steps[0].blocks[0].summary,true)
})

test('hosted search progress stays a single display step, even with several snapshots', async () => {
  const item = {
    type: 'web_search_call',
    id: 's',
    status: 'completed',
    action: { query: 'SECRET' },
  }
  const result = await stream([
    {
      type: 'response.output_item.added',
      output_index: 0,
      item: { ...item, status: 'in_progress' },
    },
    { type: 'response.web_search_call.searching', item_id: 's' },
    { type: 'response.web_search_call.completed', item_id: 's' },
    { type: 'response.output_item.done', item, output_index: 0 },
    { type: 'response.completed', response: { output: [item, answer] } },
  ])
  assert.deepEqual(
    result.chunks.flatMap((c) => c.activity?.status ?? []),
    ['wip', 'done']
  )
  assert.doesNotMatch(JSON.stringify(result.chunks), /SECRET|toolCalls/)
  let message = reply
  for (const c of result.chunks) {
    if (c.activity) message = applyProviderActivity(message, c.activity, 1)
  }
  assert.equal(buildReplyView(message, false).steps.length, 1)
})

test('Responses function calls stay distinct from provider-hosted tools and emit once', async () => {
  const result = await stream([
    {type:'response.output_item.added',output_index:0,item:{type:'function_call',id:'call-1',name:'read_file',arguments:''}},
    {type:'response.function_call_arguments.delta',item_id:'call-1',delta:'{"path":"a"}'},
    {type:'response.function_call_arguments.done',item_id:'call-1',arguments:'{"path":"a"}'},
    {type:'response.output_item.done',output_index:0,item:{type:'function_call',id:'call-1',name:'read_file',arguments:'{"path":"a"}'}},
    {type:'response.completed',response:{output:[{type:'function_call',id:'call-1',name:'read_file',arguments:'{"path":"a"}'}]}},
  ])
  assert.equal(result.stop,'tool_use')
  assert.equal(result.chunks.filter(c=>c.toolCalls).length,1)
  assert.equal(result.chunks[0].toolCalls?.[0].name,'read_file')
})

test('Gemini thought and grounding metadata never leak signatures or displace the final answer', async () => {
  const result = await stream(
    [
      {
        candidates: [
          {
            content: {
              parts: [
                { thought: true, text: '摘要', thoughtSignature: 'SECRET' },
                { text: '正文' },
              ],
            },
          },
        ],
      },
      {
        candidates: [{ groundingMetadata: { webSearchQueries: ['SECRET'] }, finishReason: 'STOP' }],
      },
    ],
    { protocol: 'gemini', model: 'gemini-2.5-pro' }
  )
  assert.equal(result.reasoning, '摘要')
  assert.equal(result.chunks[0].summary, true)
  assert.doesNotMatch(JSON.stringify(result.chunks), /SECRET/)
  const activity = result.chunks.find((c) => c.activity)?.activity
  assert.ok(activity)
  const view = buildReplyView(
    applyProviderActivity(
      { ...reply, blocks: [{ type: 'text', text: result.answer }] },
      activity,
      2
    ),
    false
  )
  assert.equal(view.answer?.text, '正文')
  assert.equal(view.steps.length, 1)
})

test('Claude Messages thinking_delta, signed blocks, web search and answer are separate', () => {
  const start = (index: number, content_block: unknown) => ({
    type: 'content_block_start',
    index,
    content_block,
  })
  const indexes = new Map<number, MessageBlockState>()
  let message = reply
  for (const input of [
    start(0, { type: 'thinking' }),
    { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '摘要' } },
    {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'signature_delta', signature: 'SECRET' },
    },
    { type: 'content_block_stop', index: 0 },
    start(1, { type: 'server_tool_use', id: 's', name: 'web_search', input: { query: 'SECRET' } }),
    start(2, { type: 'web_search_tool_result', tool_use_id: 's', content: [] }),
    start(3, { type: 'text', text: '正文' }),
  ]) {
    const event = readMessageEvent(input)
    assert.ok(event)
    message = applyEvent(message, event, 1, indexes)
  }
  const view = buildReplyView(message, false)
  assert.deepEqual(
    view.steps.map((s) => s.type),
    ['thinking', 'activity']
  )
  assert.equal(view.steps[0].type === 'thinking' && view.steps[0].blocks[0].summary, true)
  assert.equal(replyText(view), '正文')
})

test('Claude replays and out-of-order starts keep the original indexes, signature and answer', () => {
  const indexes = new Map<number, MessageBlockState>()
  let message = reply
  const start = { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }
  const delta = { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '摘要' } }
  for (const input of [
    { type: 'content_block_start', index: 2, content_block: { type: 'text', text: '正' } },
    start, delta, start, delta,
    { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } },
    { type: 'content_block_stop', index: 0 }, start, delta,
    { type: 'content_block_start', index: 1, content_block: { type: 'server_tool_use', id: 's', name: 'web_search' } },
    { type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: '文' } },
  ]) {
    const event = readMessageEvent(input)
    assert.ok(event)
    message = applyEvent(message, event, 1, indexes)
  }
  assert.deepEqual(message.blocks.map((block) => block.type), ['thinking', 'provider_activity', 'text'])
  const first = message.blocks[0]
  assert.ok(first.type === 'thinking' && first.signature === 'sig' && first.thinking === '摘要')
  assert.equal(buildReplyView(message, false).answer?.text, '正文')
})

test('DeepSeek searches stay on their own side of a thought even with replayed starts', () => {
  const indexes = new Map<number, MessageBlockState>()
  let message: AssistantMessage = { ...reply, model: 'deepseek-flash' }
  const search = (id: string, ...queries: string[]) => ({
    type: 'server_tool_use', name: 'deepseek_web_search', kind: 'search', id,
    input: { action: 'search', queries },
  })
  for (const [index, block] of [
    [4, { type: 'text', text: '正文' }],
    [3, search('b', '第二次')],
    [0, search('a', '第一次')],
    [0, search('a', '第一次')],
    [1, search('a2', '第一次', '补充')],
    [2, { type: 'thinking', thinking: '核对' }],
  ] as const) {
    const event = readMessageEvent({ type: 'content_block_start', index, content_block: block })
    assert.ok(event)
    message = applyEvent(message, event, 1, indexes)
  }
  assert.equal(message.blocks.length, 5)
  const view = buildReplyView(message, false)
  assert.deepEqual(view.steps.map(s => s.type === 'search' ? s.queries : s.type), [
    ['第一次', '补充'], 'thinking', ['第二次'],
  ])
  assert.equal(view.answer?.text, '正文')
})

test('Kimi history preserves opted-in reasoning but never replays a display summary', () => {
  const user = { role: 'user', content: '提问', files: [] } as UserMessage
  const message: AssistantMessage = {
    ...reply,
    model: 'kimi-k3',
    blocks: [
      { type: 'thinking', thinking: '保留' },
      { type: 'thinking', thinking: '摘要', summary: true },
      { type: 'text', text: '正文' },
    ],
  }
  const content = (preserve: boolean) =>
    JSON.stringify(
      toRequestMessages([user, message], user, undefined, false, undefined, () => preserve)
    )
  assert.match(content(true), /保留/)
  assert.doesNotMatch(content(true), /摘要/)
  assert.doesNotMatch(content(false), /保留|摘要/)
})
