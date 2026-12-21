import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ChatRequest, ChatDelta } from '../src/services/api/openai.ts'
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
const { applyEvent, toRequestMessages, applyProviderActivity } =
  await import('../src/services/chat/reply.ts')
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
  const indexes = new Map<number, number>()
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
