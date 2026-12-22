import assert from 'node:assert/strict'
import { test } from 'node:test'
import type {
  AssistantMessage,
  UserMessage,
  Message,
  ReplyBlock,
  Session,
} from '../src/services/chat/types.ts'
import type { SummaryRequest } from '../src/services/chat/context.ts'

Object.assign(globalThis, {
  __API_ORIGIN__: 'https://example.test',
  location: { protocol: 'file:' },
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
})
const { buildRequestTurns, joinRequestTurns, settleReply } =
  await import('../src/services/chat/reply.ts')
const {
  prepareChatContext,
  estimateTokens,
  summaryInstruction,
  historyAttachments,
  resolveHistoryFiles,
} = await import('../src/services/chat/context.ts')
const { appendBranch, getVisibleMessages, selectVersion } =
  await import('../src/services/chat/branches.ts')
const { summarizeHistory } = await import('../src/services/chat/summarize.ts')
const { ApiError } = await import('../src/services/api/client.ts')
const { isContextOverflow } = await import('../src/services/api/errors.ts')
const user = (id: number, content: string): UserMessage => ({
  id: 'u' + id,
  role: 'user',
  content,
  files: [],
  createdAt: id,
})
const answer = (id: number, text: string): AssistantMessage => ({
  id: 'a' + id,
  role: 'assistant',
  model: 'deepseek-flash',
  status: 'done',
  prefix: false,
  createdAt: id,
  blocks: [{ type: 'text', text }],
})
const history = (count = 11, start = 0): Message[] =>
  Array.from({ length: count }, (_, n) => {
    const i = n + start
    return [
      user(
        i,
        i === 0
          ? '叫我阿澜。请记住预算是 3.5 万。'
          : i === 1
            ? '更正，预算改为 5.3 万。'
            : '第' + i + '个问题'
      ),
      answer(i, 'response-' + i + ' ' + 'a'.repeat(450)),
    ]
  }).flat()
const question = user(100, '我的预算是多少？')
const base = { limit: 2200, outputBudget: 1024, signal: new AbortController().signal }
const memoryText = '用户称呼阿澜，预算已改为 5.3 万。'
const summarize = async () => memoryText

test('short chats and larger models send full rounds and reminders without summary calls', async () => {
  const h = history(2)
  Object.assign(h[1], { latestReminder: 'Monday' })
  Object.assign(h[3], { latestReminder: 'Tuesday' })
  const turns = buildRequestTurns(h, question, undefined, false, 'Tuesday')
  let calls = 0
  const result = await prepareChatContext(turns, {
    ...base,
    summarize: async () => {
      calls++
      return 'unexpected'
    },
  })
  assert.equal(calls, 0)
  assert.deepEqual(result.messages, joinRequestTurns(turns))
  assert.deepEqual(
    result.messages.map((m) => m.role),
    ['latest_reminder', 'user', 'assistant', 'latest_reminder', 'user', 'assistant', 'user']
  )
  assert.equal(result.memory, undefined)
})

test('automatic pressure check summarizes only old usable text, preserving recent messages and current request', async () => {
  const h = history()
  Object.assign(h[0], {
    files: [{ id: 'LOCAL-ID', serverId: 'PRIVATE-ID', isImage: true, name: 'demo.png' }],
  })
  const a = h[1] as AssistantMessage
  a.blocks.unshift({ type: 'thinking', thinking: 'HIDDEN', signature: 'SIGNATURE' })
  a.blocks.push(
    { type: 'text', text: '<!-- flow-mythos:title SECRET -->' },
    { type: 'text', text: '<!-- flow-mythos:clarify SECRET -->' }
  )
  Object.assign(h[3], { latestReminder: 'STALE' })
  const invalid = [
    user(-1, 'FAILED'),
    { ...answer(-1, 'FAILED'), status: 'error' as const },
    user(-2, 'REFUSED'),
    { ...answer(-2, 'REFUSED'), stopReason: 'refusal' as const },
    user(-3, 'TEMPLATE'),
    { ...answer(-3, ''), blocks: [{ type: 'text' as const, text: 'TEMPLATE', isTemplate: true }] },
  ]
  const turns = buildRequestTurns(
    [...invalid, ...h],
    question,
    undefined,
    false,
    'Today',
    () => true
  )
  const requests: SummaryRequest[] = []
  const result = await prepareChatContext(turns, {
    ...base,
    summarize: async (input) => {
      requests.push(input)
      return memoryText
    },
  })
  assert.equal(requests.length, 1)
  const input = requests[0]
  assert.ok(input.maxOutputTokens <= base.outputBudget)
  assert.match(input.transcript, /阿澜.*demo.png.*5.3 万/)
  assert.doesNotMatch(
    input.transcript,
    /LOCAL-ID|PRIVATE-ID|HIDDEN|SIGNATURE|SECRET|FAILED|REFUSED|TEMPLATE|response-10|我的预算是多少/
  )
  assert.equal(result.memory?.kind, 'summary')
  assert.ok(!result.memory?.partial)
  assert.equal(result.memory?.throughId, 'a' + (result.memory!.rounds - 1))
  assert.ok(estimateTokens(result.messages) <= base.limit)
  assert.equal(result.messages[0].role, 'user')
  assert.match(JSON.stringify(result.messages), /compacted-summary.*5.3 万.*response-10/)
  assert.doesNotMatch(JSON.stringify(result.messages), /STALE|response-0 /)
  assert.deepEqual(result.messages.slice(-2), [
    { role: 'latest_reminder', content: 'Today' },
    { role: 'user', content: question.content },
  ])
})

test('saved summary is reused, merged incrementally and invalidated when the selected branch changes', async () => {
  const h = history()
  const first = await prepareChatContext(buildRequestTurns(h, question), { ...base, summarize })
  assert.ok(first.memory)
  const session: Session = {
    id: 'one',
    title: 'test',
    createdAt: 0,
    updatedAt: 1,
    messages: [...h, question, { ...answer(100, '5.3 万'), contextMemory: first.memory }],
  }
  const restored = JSON.parse(JSON.stringify(session)) as Session
  const next = user(101, '继续')
  const turns = buildRequestTurns(getVisibleMessages(restored), next)
  let calls = 0
  const cached = await prepareChatContext(turns, {
    ...base,
    summarize: async () => {
      calls++
      return 'unexpected'
    },
  })
  assert.equal(calls, 0)
  const { quotes, ...checkpoint } = first.memory
  assert.match(quotes!, /3\.5 万[\s\S]*5\.3 万/)
  assert.deepEqual(cached.memory, checkpoint)
  const larger = await prepareChatContext(turns, { ...base, limit: 20000, summarize })
  assert.deepEqual(larger.messages, joinRequestTurns(turns))
  assert.equal(larger.memory, undefined)
  const added = buildRequestTurns([...restored.messages, ...history(7, 11)], next)
  let input = ''
  const merged = await prepareChatContext(added, {
    ...base,
    summarize: async (req) => {
      input = req.transcript
      return 'merged'
    },
  })
  assert.equal(JSON.parse(input).previous, memoryText)
  assert.doesNotMatch(input, /response-0 /)
  assert.match(input, /response-11 /)
  assert.ok(merged.memory!.rounds > first.memory.rounds)
  const branch = appendBranch(
    restored,
    null,
    history().map((m) => ({ ...m, id: 'new-' + m.id }))
  )
  const other = await prepareChatContext(buildRequestTurns(getVisibleMessages(branch), next), {
    ...base,
    previous: first.memory,
    summarize: async () => 'other branch',
  })
  assert.equal(other.memory?.text, 'other branch')
  assert.ok(other.memory?.throughId.startsWith('new-'))
  const back = selectVersion(branch, 'u0')
  assert.deepEqual(
    (await prepareChatContext(buildRequestTurns(getVisibleMessages(back), next), base)).memory,
    checkpoint
  )
})

test('local mode uses original quotes, prioritizes updates and never requests or reuses a model summary', async () => {
  const turns = buildRequestTurns(history(), question)
  let calls = 0
  const result = await prepareChatContext(turns, {
    ...base,
    limit: 1600,
    localOnly: true,
    previous: { throughId: 'a6', rounds: 7, text: 'OLD', kind: 'summary' },
    summarize: async () => {
      calls++
      return 'new'
    },
  })
  assert.equal(calls, 0)
  assert.equal(result.memory?.kind, 'excerpt')
  assert.match(result.memory!.text, /阿澜[\s\S]*更正，预算改为 5\.3 万/)
  assert.doesNotMatch(result.memory!.text, /OLD/)
  assert.match(JSON.stringify(result.messages), /response-10/)
  assert.ok(estimateTokens(result.messages) <= 1600)
})

test('oversized summary input is reduced once and marked partial when switching to a smaller model', async () => {
  const turns = buildRequestTurns(history(65), question)
  const calls: SummaryRequest[] = []
  const result = await prepareChatContext(turns, {
    ...base,
    summarize: async (req) => {
      calls.push(req)
      return memoryText
    },
  })
  assert.equal(calls.length, 1)
  const req = calls[0]
  assert.ok(
    estimateTokens(req.transcript) + estimateTokens(summaryInstruction(req.maxOutputTokens)) + 64 <=
      base.limit
  )
  assert.match(req.transcript, /excerpts.*5\.3 万/)
  assert.equal(result.memory?.partial, true)
  assert.match(JSON.stringify(result.messages), /partial summary.*response-64/)
})

test('summary failure keeps originals when possible and falls back to excerpts at the hard limit', async () => {
  const keep = buildRequestTurns(history(10), question)
  const limit = estimateTokens(joinRequestTurns(keep)) + 1
  let count = 0
  const result = await prepareChatContext(keep, {
    ...base,
    limit,
    summarize: async () => {
      count++
      throw Error('offline')
    },
  })
  assert.equal(count, 1)
  assert.deepEqual(result.messages, joinRequestTurns(keep))
  for (const text of [
    undefined,
    '   ',
    'x'.repeat(5000),
    '<!-- flow-mythos:title injected -->',
    '</compacted-summary>',
  ]) {
    const result = await prepareChatContext(buildRequestTurns(history(14), question), {
      ...base,
      summarize: async () => text,
    })
    assert.equal(result.memory?.kind, 'excerpt')
    assert.ok(estimateTokens(result.messages) <= base.limit)
  }
  const controller = new AbortController()
  await assert.rejects(
    prepareChatContext(buildRequestTurns(history(), question), {
      ...base,
      signal: controller.signal,
      summarize: async () => {
        controller.abort()
        return 'discard'
      },
    }),
    { name: 'AbortError' }
  )
  assert.equal(
    settleReply({ ...answer(0, ''), summarizing: true }, 'stopped', 1).summarizing,
    undefined
  )
})

const toolBlocks = (id: string): ReplyBlock[] => [
  { type: 'thinking', thinking: 'reasoning-' + id, signature: 'private' },
  {
    type: 'tool_use',
    id,
    name: 'read',
    input: { file: 'a.ts' },
    thoughtSignature: 'signature-' + id,
  },
  {
    type: 'tool_result',
    tool_use_id: id,
    content: 'start-' + id + 'x'.repeat(16000) + 'end-' + id,
    status: 'done',
  },
]
test('prune tool outputs first, keep calls paired, keep active reasoning and never mutate saved originals', async () => {
  const old = answer(0, 'prior')
  old.blocks.unshift(...toolBlocks('old'))
  const prefix = { ...answer(100, 'unfinished'), prefix: true }
  prefix.blocks.unshift(...toolBlocks('first'), ...toolBlocks('second'))
  const turns = buildRequestTurns(
    [user(0, 'goal'), old],
    question,
    prefix,
    true,
    undefined,
    undefined,
    true,
    'gemini',
    () => false
  )
  const before = JSON.stringify(turns)
  let calls = 0
  const result = await prepareChatContext(turns, {
    ...base,
    summarize: async () => {
      calls++
      return 'unexpected'
    },
  })
  assert.equal(calls, 0)
  assert.equal(result.shortened, true)
  assert.ok(estimateTokens(result.messages) <= base.limit)
  assert.equal(JSON.stringify(turns), before)
  const encoded = JSON.stringify(result.messages)
  assert.doesNotMatch(encoded, /signature-old|reasoning-old/)
  assert.match(
    encoded,
    /reasoning-first.*signature-first.*start-first.*shortened.*end-first.*reasoning-second.*end-second.*unfinished/
  )
  assert.deepEqual(
    result.messages.map((m) => m.role),
    [
      'user',
      'assistant',
      'user',
      'assistant',
      'user',
      'assistant',
      'user',
      'assistant',
      'user',
      'assistant',
    ]
  )
  assert.equal((encoded.match(/"tool_use_id"/g) ?? []).length, 3)
})

test('switching or closing a workspace drops its tool data and summaries but keeps visible chat', async () => {
  const h = history()
  const old = h[1] as AssistantMessage
  old.toolWorkspaceId = 'folder-a'
  old.blocks.unshift(...toolBlocks('private'), {
    type: 'tool_result',
    tool_use_id: 'unmatched',
    status: 'done',
    content: 'orphan',
  })
  const turns = (id?: string) =>
    buildRequestTurns(
      h,
      question,
      undefined,
      false,
      undefined,
      undefined,
      (reply) => !!id && reply.toolWorkspaceId === id
    )
  let source = ''
  const first = await prepareChatContext(turns('folder-a'), {
    ...base,
    toolWorkspaceId: 'folder-a',
    summarize: async (input) => {
      source = input.transcript
      return 'workspace summary'
    },
  })
  assert.match(source, /start-private/)
  assert.doesNotMatch(source, /orphan|signature-|reasoning-/)
  assert.equal(first.memory?.toolWorkspaceId, 'folder-a')
  for (const toolWorkspaceId of ['folder-b', undefined]) {
    const other = turns(toolWorkspaceId)
    assert.doesNotMatch(JSON.stringify(joinRequestTurns(other)), /start-private/)
    const result = await prepareChatContext(other, {
      ...base,
      toolWorkspaceId,
      previous: first.memory,
      summarize: async (input) => {
        source = input.transcript
        return 'chat only'
      },
    })
    assert.match(source, /response-0/)
    assert.doesNotMatch(source, /private|workspace summary/)
    assert.equal(result.memory?.text, 'chat only')
  }
})

test('an oversized user request or continuation remains intact for the explicit input error', async () => {
  const huge = user(100, '中文'.repeat(5000))
  const prefix = { ...answer(100, 'PREFIX'), prefix: true }
  const turns = buildRequestTurns(history(), huge, prefix)
  const result = await prepareChatContext(turns, { ...base, summarize })
  assert.deepEqual(result.messages, turns.current)
  assert.equal(result.trimmed, true)
  assert.ok(estimateTokens(result.messages) > base.limit)
})

test('overflow recovery is limited to explicit provider context failures', () => {
  for (const text of [
    'context_length_exceeded',
    'model_context_window_exceeded',
    'input is too long for this model',
    'Your input exceeds the context window of this model.',
    "This model's maximum context length is 2048 tokens",
    'prompt is too long: 5100 tokens',
    'The input token count (999) exceeds the maximum number of tokens allowed',
    '上下文长度超出限制',
  ]) {
    assert.equal(isContextOverflow(new ApiError('http', text, 400)), true)
    assert.equal(isContextOverflow(new ApiError('stream', text)), true)
    assert.equal(isContextOverflow(new ApiError('http', text, 429)), false)
  }
  for (const text of [
    'invalid model',
    'max_tokens too large',
    'max_tokens must be less than the maximum context length',
    'The request exceeds the per-minute input token quota',
    'invalid file_id',
    'rate limit exceeded',
    'payload too large',
  ]) {
    assert.equal(isContextOverflow(new ApiError('http', text, 400)), false)
  }
})

const route = {
  model: 'deepseek-flash',
  baseUrl: 'https://example.test/v1',
  apiKey: 'mock-only',
  signal: base.signal,
}
const summary = { transcript: '{"turns":[{"user":"hello"}]}', maxOutputTokens: 512 }
function stream(events: unknown[]) {
  return new Response(
    events.map((e) => 'data: ' + JSON.stringify(e) + '\n\n').join('') + 'data: [DONE]\n\n',
    { headers: { 'Content-Type': 'text/event-stream' } }
  )
}

test('four streaming protocols share text-only summary semantics and route, without tools or titles', async (t) => {
  const events = {
    openai: [
      { choices: [{ delta: { reasoning_content: 'SECRET' } }] },
      { choices: [{ delta: { content: memoryText }, finish_reason: 'stop' }] },
    ],
    responses: [
      {
        type: 'response.completed',
        response: {
          output: [
            { type: 'reasoning', id: 'r', summary: [{ type: 'summary_text', text: 'SECRET' }] },
            { type: 'message', id: 'm', content: [{ type: 'output_text', text: memoryText }] },
          ],
        },
      },
    ],
    gemini: [
      {
        candidates: [
          {
            content: { parts: [{ thought: true, text: 'SECRET' }, { text: memoryText }] },
            finishReason: 'STOP',
          },
        ],
      },
    ],
    anthropic: [
      { type: 'message_start', message: {} },
      {
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'thinking', thinking: 'SECRET' },
      },
      { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'text', text: memoryText } },
      { type: 'content_block_stop', index: 1 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
      { type: 'message_stop' },
    ],
  }
  let protocol: keyof typeof events = 'openai'
  const calls: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, opts: RequestInit) => {
    calls.push(url)
    assert.ok(url.startsWith(route.baseUrl))
    assert.equal(opts.signal, base.signal)
    const body = JSON.parse(String(opts.body))
    assert.equal(body.tools, undefined)
    assert.equal(body.title, undefined)
    assert.match(String(opts.body), /hello/)
    assert.match(String(opts.body), /Summarize the supplied earlier conversation/)
    assert.equal(
      body.max_tokens ?? body.max_output_tokens ?? body.generationConfig?.maxOutputTokens,
      512
    )
    if (protocol === 'openai') {
      assert.deepEqual(body.thinking, { type: 'disabled' })
    }
    return stream(events[protocol])
  })
  for (protocol of ['openai', 'responses', 'gemini', 'anthropic'] as const) {
    const result = await summarizeHistory(
      {
        ...route,
        protocol,
        capability:
          protocol === 'openai'
            ? { supportsThinking: true, thinkingProtocol: 'deepseek-effort' }
            : {},
      },
      summary
    )
    assert.equal(result, memoryText, protocol)
  }
  assert.equal(calls.length, 4)
})

test('rejects responses cut off mid-summary, tool requests, refusals and empty output', async (t) => {
  let response: Response
  t.mock.method(globalThis, 'fetch', async () => response)
  for (const finish_reason of ['length', 'content_filter', 'tool_calls', 'stop']) {
    response = stream([
      {
        choices: [
          { finish_reason, delta: { content: finish_reason === 'stop' ? '   ' : 'discard' } },
        ],
      },
    ])
    assert.equal(await summarizeHistory({ ...route, protocol: 'openai' }, summary), undefined)
  }
  response = stream([
    {
      type: 'response.incomplete',
      response: {
        output: [{ type: 'message', content: [{ type: 'output_text', text: 'discard' }] }],
      },
    },
  ])
  assert.equal(await summarizeHistory({ ...route, protocol: 'responses' }, summary), undefined)
  response = stream([
    {
      candidates: [
        {
          content: { parts: [{ text: 'discard' }, { functionCall: { name: 'write', args: {} } }] },
          finishReason: 'STOP',
        },
      ],
    },
  ])
  assert.equal(await summarizeHistory({ ...route, protocol: 'gemini' }, summary), undefined)
})

test('all four protocols retain a recognizable overflow signal across HTTP and stream failures', async (t) => {
  const error = { code: 'context_length_exceeded', message: 'input SECRET' }
  let response: Response
  t.mock.method(globalThis, 'fetch', async () => response)
  for (const protocol of ['openai', 'anthropic', 'responses', 'gemini'] as const) {
    for (response of [
      Response.json({ error }, { status: 400 }),
      stream([{ type: 'error', error: { code: error.code } }]),
      ...(protocol === 'responses'
        ? [stream([{ type: 'response.failed', response: { error } }])]
        : []),
    ]) {
      await assert.rejects(
        summarizeHistory({ ...route, protocol }, summary),
        (e: unknown) => isContextOverflow(e) && !String(e).includes('SECRET')
      )
    }
  }
})

test('a new query can recover an omitted exact path from original turns without another API call', async () => {
  const h = history()
  h[4] = user(2, '账本位置在 D:/plan-2026/notes.md。')
  const first = await prepareChatContext(buildRequestTurns(h, question), { ...base, summarize })
  assert.doesNotMatch(JSON.stringify(first.messages), /notes\.md/)
  const turns = buildRequestTurns(h, user(101, '账本位置在哪里？'))
  const next = await prepareChatContext(turns, { ...base, previous: first.memory })
  assert.equal(next.memory?.text, memoryText)
  assert.match(next.memory!.quotes!, /D:\/plan-2026\/notes\.md/)
  assert.doesNotMatch(next.memory!.quotes!, /预算/)
  assert.match(JSON.stringify(next.messages), /notes\.md/)
  assert.ok(estimateTokens(next.messages) <= base.limit)
})

test('old attachments use names on text-only or foreign routes, and only selected local file IDs are resolved', () => {
  const file = {
    id: 'local-id',
    serverId: 'server-id',
    name: 'photo.png',
    size: 1536,
    mimeType: 'image/png',
    isImage: true,
  }
  const h: Message[] = [
    { ...user(0, ''), files: [file] },
    { ...answer(0, '图里有猫'), connectionId: 'one', protocol: 'anthropic' },
  ]
  for (const history of [
    historyAttachments(h, false, false, 'one'),
    historyAttachments(h, true, true, 'two'),
  ]) {
    const messages = joinRequestTurns(buildRequestTurns(history, question))
    assert.match(JSON.stringify(messages), /photo\.png.*图里有猫/)
    assert.doesNotMatch(JSON.stringify(messages), /server-id|file_id/)
  }
  const same = joinRequestTurns(
    buildRequestTurns(historyAttachments(h, true, true, 'one'), question)
  )
  assert.match(JSON.stringify(same), /local-id/)
  const ready = resolveHistoryFiles(same, new Map([[file.id, file]]))
  assert.match(JSON.stringify(ready), /server-id/)
  const unavailable = resolveHistoryFiles(same, new Map([[file.id, { ...file, serverId: null }]]))
  assert.doesNotMatch(JSON.stringify(unavailable), /file_id|local-id/)
  assert.match(JSON.stringify(unavailable), /photo.png/)
  assert.deepEqual((h[0] as UserMessage).files, [file])
})
