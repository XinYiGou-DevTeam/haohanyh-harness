import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Connection } from '../src/services/settings.ts'
import { parseListing, chatProtocolFor } from '../src/services/models/detection.ts'
import { resolveModel } from '../src/services/models/capabilities.ts'

const storage = new Map<string, string>()
Object.assign(globalThis, {
  __API_ORIGIN__: 'https://example.invalid',
  location: { protocol: 'file:' },
  localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (k: string, v: string) => storage.set(k, v),
    removeItem: (k: string) => storage.delete(k),
  },
  sessionStorage: { getItem: () => null, setItem: () => {} },
})
const { useSettings, saveProfile, scopedKey } = await import('../src/services/settings.ts')
const { detectBatch, pendingDetectionPlan } =
  await import('../src/services/models/protocolBatch.ts')
const {
  applyDetection,
  choices,
  classifyError,
  detectProtocols,
  initConnections,
  keepNewerChecks,
  recordOutcome,
  selectModel,
  updateConnections,
  withDetection,
} = await import('../src/services/connections.ts')
const provider: Connection = {
  id: 'route',
  name: 'Test',
  key: 'fixture',
  remember: true,
  protocol: 'openai',
  baseUrl: 'https://example.invalid/v1',
  models: ['a', 'b', 'c', 'Z-Image'],
  enabledModels: ['b', 'c'],
}
const sse = (...items: unknown[]) =>
  new Response(
    items
      .map((item) => 'data: ' + (typeof item === 'string' ? item : JSON.stringify(item)) + '\n\n')
      .join(''),
    { headers: { 'content-type': 'text/event-stream' } }
  )
const miss = () =>
  Response.json({ error: { message: 'bad request with fixture' } }, { status: 404 })
const signal = () => new AbortController().signal

test('catalog declarations prioritize the right endpoint, but never prove a working model', () => {
  const catalog = parseListing(
    {
      data: [
        { id: 'a', supported_endpoint_types: ['openai-response', 'anthropic'] },
        { id: 'b', endpoints: ['/v1/messages'] },
        { id: 'c', protocols: ['/chat/completions'], input_modalities: ['image'] },
        { id: 'opaque', supported_endpoints: ['/v1/images/generations'] },
        { id: 'photo', architecture: { output_modalities: ['image'] } },
        { id: 'gpt-x', owned_by: 'Anthropic', input_modalities: ['image'] },
      ],
    },
    'openai'
  )
  const c = { ...provider, catalog, models: catalog.map((m) => m.id), enabledModels: undefined }
  assert.deepEqual(
    catalog.map((m) => m.protocols),
    [['responses', 'anthropic'], ['anthropic'], ['openai'], ['images'], undefined, undefined]
  )
  assert.equal(chatProtocolFor(c, 'a'), 'responses')
  assert.equal(chatProtocolFor(c, 'b'), 'anthropic')
  assert.equal(resolveModel(c, 'b').verified, false)
  assert.equal(resolveModel(c, 'gpt-x').image, false)
  assert.equal(resolveModel(c, 'c').cap.supportsVision, true)
  assert.deepEqual(choices(c, 'image'), ['opaque', 'photo'])
})
test('only offline catalog files retain provider length metadata', () => {
  const fields = [
    { max_output_tokens: 1200 },
    { max_completion_tokens: 1200 },
    { maxOutputTokens: 1200 },
    { output_token_limit: 1200 },
    { max_output_length: 1200 },
    { maxOutputLength: 1200 },
    { max_new_tokens: 1200 },
    { maxNewTokens: 1200 },
    { capabilities: { outputTokenLimit: 1200 } },
    { capabilities: { output_token_limit: 1200 } },
    { limit: { max_output_tokens: 1200 } },
    { limit: { maxOutputTokens: 1200 } },
    { limit: { max_tokens: 1200 } },
    { limit: { maxTokens: 1200 } },
    { limit: { outputTokenLimit: 1200 } },
    { limit: { output_token_limit: 1200 } },
    { top_provider: { max_completion_tokens: 1200 } },
    { top_provider: { max_output_tokens: 1200 } },
    { top_provider: { maxOutputTokens: 1200 } },
  ]
  for (const [index, metadata] of fields.entries()) {
    const data = [
      { modelName: 'model-' + index, contextLen: 8192, inputTokenLimit: 7000, ...metadata },
    ]
    assert.deepEqual(parseListing({ data }, 'openai')[0].capabilities, {}, JSON.stringify(metadata))
    assert.deepEqual(
      parseListing({ data }, 'openai', 'file')[0].capabilities,
      {
        contextWindow: 8192,
        maxInputTokens: 7000,
        maxOutputTokens: 1200,
      },
      JSON.stringify(metadata)
    )
  }
})

test('detect the first working protocol, keep the provider default and selected model settings across reloads', async (t) => {
  const original = globalThis.fetch
  t.after(() => {
    globalThis.fetch = original
  })
  const calls: string[] = []
  const c = {
    ...provider,
    catalog: parseListing({ data: [{ id: 'a', reasoning_efforts: ['low', 'high'] }] }, 'openai'),
  }
  updateConnections([c])
  saveProfile(scopedKey(c, 'a'), {}, { contextBudget: 8123, thinkingLevel: 'high' })
  globalThis.fetch = async (url, init) => {
    const path = String(url).slice(provider.baseUrl.length)
    const body = JSON.parse(String(init?.body))
    calls.push(path)
    if (body.model === 'a' && path === '/responses') {
      return sse(
        { type: 'response.output_text.delta', delta: 'OK' },
        { type: 'response.completed' }
      )
    }
    if (body.model === 'b' && path === '/messages') {
      return sse(
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'OK' } },
        { type: 'message_stop' }
      )
    }
    if (body.model === 'c') {
      return sse({ choices: [{ delta: { content: 'OK' } }] }, '[DONE]')
    }
    return miss()
  }
  for (const id of ['a', 'b', 'c']) {
    const results = await detectProtocols(c, id, signal())
    assert.equal(results.at(-1)?.status, 'ok')
    assert.ok(results.slice(0, -1).every((m) => m.httpStatus === 404))
    applyDetection(c, results)
  }
  assert.equal(useSettings.getState().connections[0].status, 'ok')
  assert.deepEqual(calls, [
    '/chat/completions',
    '/responses',
    '/chat/completions',
    '/responses',
    '/messages',
    '/chat/completions',
  ])
  selectModel('chat', c.id, 'a')
  await initConnections()
  const state = useSettings.getState()
  assert.equal(state.connections[0].protocol, 'openai')
  assert.equal(state.chatProtocol, 'responses')
  assert.equal(state.contextBudget, 8123)
  assert.equal(state.thinkingLevel, 'high')
  assert.equal(state.connections[0].checks?.length, 6)
  assert.deepEqual(state.connections[0].enabledModels, ['a', 'b', 'c'])
  assert.equal(resolveModel(state.connections[0], 'a').verified, true)
  assert.equal(resolveModel(state.connections[0], 'a', {}, {}, 'openai').verified, false)
  assert.doesNotMatch(JSON.stringify(state.connections[0].checks), /fixture/)
  selectModel('chat', c.id, 'b')
  assert.equal(useSettings.getState().chatProtocol, 'anthropic')
  const again = await detectProtocols(state.connections[0], 'b', signal())
  assert.deepEqual(
    again.map((m) => m.protocol),
    ['anthropic']
  )
  recordOutcome(c, 'b', 'limited', 'anthropic', 429)
  assert.equal(useSettings.getState().chatProtocol, 'anthropic')
  assert.equal(resolveModel(useSettings.getState().connections[0], 'b').verified, false)
  selectModel('chat', c.id, 'c')
  assert.equal(useSettings.getState().chatProtocol, 'openai')
})

test('failed retests remove stale success, preserve other models and isolate credentials', async (t) => {
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  updateConnections([provider])
  recordOutcome(provider, 'b', 'ok', 'responses')
  recordOutcome(provider, 'c', 'ok', 'openai')
  const c = useSettings.getState().connections[0]
  globalThis.fetch = async () => sse('[DONE]')
  const miss = await detectProtocols(c, 'b', signal())
  assert.equal(miss.length, 3)
  assert.ok(miss.every((m) => m.status === 'unavailable'))
  assert.equal(withDetection({ ...c, status: 'ok' }, miss).status, 'ok')
  assert.equal(
    withDetection({ ...c, status: 'ok' }, [{ ...miss[0], status: 'invalid' }]).status,
    'invalid'
  )
  applyDetection({ ...c, key: 'another' }, miss)
  assert.equal(resolveModel(useSettings.getState().connections[0], 'b').verified, true)
  applyDetection(c, miss)
  const next = useSettings.getState().connections[0]
  assert.equal(next.status, 'unavailable')
  assert.equal(resolveModel(next, 'b').verified, false)
  assert.equal(resolveModel(next, 'c').verified, true)
  assert.deepEqual(next.enabledModels, ['c'])
  assert.equal(useSettings.getState().chatModel, 'c')
})

test('applying a background selection preserves newer calls without reviving old routes', () => {
  const draft = withDetection(provider, [
    { id: 'a', protocol: 'openai', status: 'unavailable', time: 20 },
    { id: 'a', protocol: 'responses', status: 'ok', time: 21 },
  ])
  const current: Connection = {
    ...provider,
    checks: [
      { id: 'b', protocol: 'openai', status: 'ok', time: 33 },
      { id: 'a', protocol: 'responses', status: 'limited', time: 30 },
      { id: 'a', protocol: 'anthropic', status: 'ok', time: 10 },
    ],
  }
  const merged = keepNewerChecks(draft, current)
  assert.deepEqual(merged.checks?.map((check) => check.time), [33, 30, 20])
  assert.deepEqual(merged.enabledModels, draft.enabledModels)
  assert.equal(keepNewerChecks(draft, { ...current, key: 'other' }), draft)
  assert.equal(keepNewerChecks(draft, { ...current, revision: 'new' }), draft)
})

test('image detection requests one generation, validates the result and does not retry errors', async (t) => {
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  const calls: string[] = [],
    bodies: unknown[] = []
  globalThis.fetch = async (url, init) => {
    calls.push(String(url))
    bodies.push(JSON.parse(String(init?.body)))
    return Response.json({
      data: [calls.length === 1 ? { url: 'https://example.invalid/pic' } : { url: ' ' }],
    })
  }
  const imageProvider = {
    ...provider,
    catalog: parseListing(
      {
        data: [
          { id: 'b', kind: 'chat' },
          { id: 'c', kind: 'chat' },
        ],
      },
      'openai'
    ),
  }
  const good = await detectProtocols(imageProvider, 'Z-Image', signal())
  assert.deepEqual(
    good.map((m) => [m.protocol, m.status]),
    [['images', 'ok']]
  )
  const c = withDetection(imageProvider, good)
  assert.deepEqual(choices(c, 'image'), ['Z-Image'])
  assert.deepEqual(choices(c, 'chat'), ['b', 'c'])
  assert.equal(resolveModel(c, 'Z-Image').verified, true)
  const failed = await detectProtocols(c, 'Z-Image', signal())
  assert.deepEqual(
    failed.map((m) => m.status),
    ['unavailable']
  )
  assert.deepEqual(choices(withDetection(c, failed), 'image'), [])
  assert.deepEqual(calls, Array(2).fill(provider.baseUrl + '/images/generations'))
  assert.deepEqual(bodies[0], { model: 'Z-Image', n: 1, prompt: 'A blue circle on white.' })
  for (const [b64_json, expected] of [
    ['invalid', 'unavailable'],
    ['iVBORw0KGgoAAAANSUhEUgAAAAE=', 'ok'],
  ]) {
    globalThis.fetch = async () => Response.json({ data: [{ b64_json }] })
    assert.equal((await detectProtocols(c, 'Z-Image', signal()))[0].status, expected)
  }
})

test('402 blocks further protocol attempts and stores only an explicit billing reason', async (t) => {
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  assert.equal(classifyError({ status: 402 }), 'billing')
  let requests = 0
  for (const [protocol, id, code, issue] of [
    ['openai', 'b', 'insufficient_balance', 'balance'],
    ['responses', 'b', 'insufficient_quota', 'quota'],
    ['anthropic', 'b', 'subscription_expired', 'subscription'],
    ['openai', 'Z-Image', 'unknown_error', undefined],
  ] as const) {
    globalThis.fetch = async () => {
      requests++
      return Response.json({ error: { code, message: 'private fixture' } }, { status: 402 })
    }
    const c = { ...provider, protocol }
    const checks = await detectProtocols(c, id, signal())
    assert.deepEqual(
      checks.map((m) => [m.status, m.httpStatus, m.billingIssue]),
      [['billing', 402, issue]]
    )
    assert.doesNotMatch(JSON.stringify(checks), /private|fixture|unknown_error/)
    assert.equal(withDetection(c, checks).enabledModels?.includes(id), false)
  }
  assert.equal(requests, 4)
})

test('cancellation is not a failed check and rate limits stop automatic retries', async (t) => {
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  const abort = new AbortController()
  let requests = 0
  globalThis.fetch = async () => {
    requests++
    abort.abort()
    return miss()
  }
  await assert.rejects(detectProtocols(provider, 'b', abort.signal), { name: 'AbortError' })
  await assert.rejects(detectProtocols(provider, 'b', abort.signal), { name: 'AbortError' })
  assert.equal(requests, 1)
  globalThis.fetch = async () => {
    requests++
    return Response.json({}, { status: 429 })
  }
  const result = await detectProtocols(provider, 'b', signal())
  assert.deepEqual(
    result.map((m) => [m.status, m.httpStatus]),
    [['limited', 429]]
  )
  assert.equal(requests, 2)
})

test('batch detection fills free slots, keeps fallback sequential and runs images separately', async (t) => {
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  const chat = Array.from({ length: 128 }, (_, i) => 'chat-' + i)
  const image = ['Z-Image-1', 'Z-Image-2']
  const active = new Set<string>()
  const calls: string[] = []
  const finished: string[] = []
  let peak = 0
  let releaseFirst!: () => void
  const slow = new Promise<void>((resolve) => {
    releaseFirst = resolve
  })
  globalThis.fetch = async (url, init) => {
    const id = JSON.parse(String(init?.body)).model
    assert.ok(!active.has(id))
    active.add(id)
    calls.push(id)
    peak = Math.max(peak, active.size)
    try {
      if (id === chat[0]) {
        await slow
      }
      await new Promise<void>((resolve) => setImmediate(resolve))
      if (image.includes(id)) {
        assert.equal(active.size, 1)
        assert.ok(finished.length >= chat.length)
        return Response.json({ data: [{ url: 'https://example.invalid/image' }] })
      }
      if (id === chat[1]) {
        if (String(url).endsWith('/responses')) {
          return sse(
            { type: 'response.output_text.delta', delta: 'OK' },
            { type: 'response.completed' }
          )
        }
        return miss()
      }
      return sse({ choices: [{ delta: { content: 'OK' } }] }, '[DONE]')
    } finally {
      active.delete(id)
    }
  }
  const run = detectBatch(
    { ...provider, models: [...chat, ...image] },
    { chat, image },
    {
      concurrency: 4,
      signal: signal(),
      onProgress: (p) => {
        assert.ok(p.active.size <= 4)
        assert.equal(p.completed, finished.length)
        assert.equal(p.total, 130)
        if (p.active.has(chat[4])) {
          assert.ok(p.active.has(chat[0]) || finished.includes(chat[0]))
          releaseFirst()
        }
      },
      onResult: (checks) => {
        const id = checks[0].id
        if (id === chat[1]) {
          assert.deepEqual(
            checks.map((check) => check.protocol),
            ['openai', 'responses']
          )
        }
        finished.push(id)
      },
    }
  )
  assert.deepEqual(calls, chat.slice(0, 4))
  assert.deepEqual(await run, { completed: 130, total: 130, passed: 130, blocked: undefined })
  assert.equal(peak, 4)
  assert.notEqual(finished[0], chat[0])
  assert.equal(new Set(finished).size, 130)
  assert.deepEqual(finished.slice(-2), image)
  assert.equal(calls.length, 131)
})

test('automatic batch detection skips previously successful models and permits explicit retests', async (t) => {
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  const c: Connection = {
    ...provider,
    models: ['a', 'b', 'Z-Image'],
    checks: [
      { id: 'a', protocol: 'responses', status: 'ok', time: 1 },
      { id: 'Z-Image', protocol: 'images', status: 'ok', time: 1 },
    ],
  }
  const calls: string[] = []
  globalThis.fetch = async (url, init) => {
    const id = JSON.parse(String(init?.body)).model
    calls.push(id)
    if (String(url).endsWith('/images/generations')) {
      return Response.json({ data: [{ url: 'https://example.invalid/image' }] })
    }
    return String(url).endsWith('/responses')
      ? sse({ type: 'response.output_text.delta', delta: 'OK' }, { type: 'response.completed' })
      : sse({ choices: [{ delta: { content: 'OK' } }] }, '[DONE]')
  }
  const plan = pendingDetectionPlan(c, { chat: ['a', 'b'], image: ['Z-Image'] })
  assert.deepEqual(plan, { chat: ['b'], image: [], skipped: 2 })
  const automatic = await detectBatch(
    c,
    { chat: ['a', 'b'], image: ['Z-Image'] },
    {
      concurrency: 1,
      signal: signal(),
      onResult: () => {},
    }
  )
  assert.deepEqual(automatic, { completed: 1, passed: 1, total: 1, blocked: undefined })
  assert.deepEqual(calls, ['b'])

  const manualRetest = await detectBatch(
    c,
    { chat: ['a'], image: [], retest: true },
    {
      concurrency: 1,
      signal: signal(),
      onResult: () => {},
    }
  )
  assert.deepEqual(manualRetest, { completed: 1, passed: 1, total: 1, blocked: undefined })
  assert.deepEqual(calls, ['b', 'a'])
})

test('manual stop, 402 and 429 cancel the batch without marking unfinished models failed', async (t) => {
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  for (const status of [0, 402, 429]) {
    const controller = new AbortController()
    const calls: string[] = []
    const cancelled: string[] = []
    const finished: string[] = []
    const chat = ['a', 'b', 'c', 'd', 'e']
    const image = ['Z-Image']
    globalThis.fetch = async (_, init) => {
      const id = JSON.parse(String(init?.body)).model
      calls.push(id)
      if (id === 'b' && status) {
        return Response.json({}, { status })
      }
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          cancelled.push(id)
          reject(init.signal?.reason)
        })
      })
    }
    const run = detectBatch(
      provider,
      { chat, image },
      {
        concurrency: 3,
        signal: controller.signal,
        onResult: (checks) => finished.push(checks[0].id),
      }
    )
    if (!status) {
      controller.abort()
    }
    const result = await run
    assert.deepEqual(calls, ['a', 'b', 'c'])
    assert.deepEqual(cancelled.sort(), status ? ['a', 'c'] : ['a', 'b', 'c'])
    assert.deepEqual(finished, status ? ['b'] : [])
    assert.equal(result.completed, finished.length)
    assert.equal(
      result.blocked,
      status === 402 ? 'billing' : status === 429 ? 'limited' : undefined
    )
  }
})

test('chat titles follow the first completed reply and never override a manual rename', async (t) => {
  await import('fake-indexeddb/auto')
  const { applyConnections } = await import('../src/services/settings.ts')
  const { setDraftText } = await import('../src/services/chat/drafts.ts')
  const { loadSession, loadSessionSummaries } = await import('../src/services/chat/db.ts')
  const { getReplyText } = await import('../src/services/chat/reply.ts')
  const {
    initChat,
    sendMessage,
    stopReply,
    regenerateReply,
    renameSession,
    setSessionWorkspace,
    useChatStore,
  } = await import('../src/services/chat/store.ts')
  const { useWorkspace } = await import('../src/services/workspace/store.ts')
  const original = { settings: useSettings.getState(), fetch: globalThis.fetch }
  const originalWorkspace = useWorkspace.getState()
  Object.assign(globalThis, { document: { visibilityState: 'hidden' }, cancelAnimationFrame() {} })
  t.after(() => {
    globalThis.fetch = original.fetch
    useSettings.setState(original.settings, true)
    useWorkspace.setState(originalWorkspace, true)
    Reflect.deleteProperty(globalThis, 'document')
    Reflect.deleteProperty(globalThis, 'cancelAnimationFrame')
  })
  await initChat()
  const { getState, subscribe } = useChatStore
  const send = (question: string, id: string | null = null) => {
    setDraftText(id, question)
    const sent = sendMessage(id)
    assert.ok(sent)
    return sent.sessionId
  }
  const finish = async (id: string) => {
    if (getState().streaming[id]) {
      await new Promise<void>((resolve) => {
        const unsubscribe = subscribe((state) => {
          if (!state.streaming[id]) {
            unsubscribe()
            resolve()
          }
        })
      })
    }
    const session = await loadSession(id)
    assert.ok(session)
    assert.equal(session.title, getState().sessionCache[id].title)
    assert.equal(session.title, (await loadSessionSummaries()).find((s) => s.id === id)?.title)
    return session
  }
  const requests: string[] = []
  const chunk = (content: string) => ({ choices: [{ delta: { content } }] })
  const answer = () => sse(chunk('回答。\n<!-- flow-'), chunk('mythos:title 新标题 -->'), '[DONE]')
  let response = answer
  globalThis.fetch = async (_, init) => {
    requests.push(String(init?.body))
    return response()
  }
  const connection = { ...provider, models: ['gpt-5'], enabledModels: ['gpt-5'] }
  applyConnections([connection], connection.id, '', 'gpt-5', '')
  useSettings.setState({ mode: 'chat' })
  useWorkspace.setState({ activeId: 'folder-a', name: 'flow-mythos', fs: undefined })
  const id = send('请分析这个问题')
  assert.equal(getState().sessionCache[id].title, '请分析这个问题')
  assert.equal(getState().sessionCache[id].workspaceName, 'flow-mythos')
  const first = await finish(id)
  assert.equal(first.title, '新标题')
  assert.equal(first.workspaceName, 'flow-mythos')
  assert.equal(first.workspaceId, 'folder-a')
  assert.equal((await loadSessionSummaries()).find((s) => s.id === id)?.workspaceId, 'folder-a')
  assert.equal(
    (await loadSessionSummaries()).find((summary) => summary.id === id)?.workspaceName,
    'flow-mythos'
  )
  setSessionWorkspace(id, 'flow-mythos', 'folder-b')
  assert.equal(getState().sessions.find((s) => s.id === id)?.workspaceId, 'folder-b')
  assert.equal((await loadSession(id))?.workspaceId, 'folder-b')
  setSessionWorkspace(id, 'other-folder', 'folder-c')
  assert.equal(getState().sessionCache[id].workspaceName, 'other-folder')
  assert.equal(getState().sessionCache[id].updatedAt, first.updatedAt)
  assert.equal((await loadSession(id))?.workspaceName, 'other-folder')
  assert.equal(
    (await loadSessionSummaries()).find((summary) => summary.id === id)?.workspaceName,
    'other-folder'
  )
  setSessionWorkspace(id, undefined)
  assert.equal((await loadSession(id))?.workspaceId, undefined)
  assert.equal(getState().sessionCache[id].workspaceName, undefined)
  assert.equal((await loadSession(id))?.workspaceName, undefined)
  assert.equal((await loadSessionSummaries()).find((s) => s.id === id)?.workspaceName, undefined)
  assert.match(requests[0], /flow-mythos:title/)
  const reply = first.messages.at(-1)
  assert.ok(reply?.role === 'assistant')
  assert.equal(getReplyText(reply), '回答。')
  response = () => sse(chunk('继续回答。'), '[DONE]')
  const followUp = await finish(send('追问', id))
  assert.equal(followUp.title, '新标题')
  assert.equal(followUp.workspaceId, undefined)
  assert.equal(followUp.workspaceName, undefined)
  useWorkspace.setState(originalWorkspace, true)
  assert.equal(requests.length, 2)
  assert.doesNotMatch(requests[1], /flow-mythos:title|新标题/)
  const fallback = await finish(send('没有返回标题'))
  assert.equal(fallback.title, '没有返回标题')
  assert.equal(fallback.titlePending, false)

  for (const reason of ['length', 'content_filter', 'tool_calls']) {
    const suffix = reason === 'length' ? '<!-- flow-mythos:ti' : '<!-- flow-mythos:title 不应写入 -->'
    response = () =>
      sse(
        chunk('回答。\n' + suffix),
        { choices: [{ delta: {}, finish_reason: reason }] },
        '[DONE]'
      )
    const unfinished = await finish(send(reason))
    assert.equal(unfinished.title, reason)
    assert.equal(unfinished.titlePending, true)
    assert.doesNotMatch(JSON.stringify(unfinished.messages), /flow-mythos/)
  }
  response = () => sse(chunk('回答。\n<!-- flow-mythos:title 意外中断 -->'))
  const interrupted = await finish(send('连接断开'))
  assert.equal(interrupted.title, '连接断开')
  assert.doesNotMatch(JSON.stringify(interrupted.messages), /flow-mythos:title/)

  response = answer
  const manual = send('另一个问题')
  renameSession(manual, '手动标题')
  assert.equal((await finish(manual)).title, '手动标题')
  const stopped = send('停止后重试')
  stopReply(stopped)
  assert.equal((await finish(stopped)).title, '停止后重试')
  regenerateReply(stopped)
  assert.equal((await finish(stopped)).title, '新标题')

  const native = { ...connection, protocol: 'anthropic' as const }
  useSettings.setState({
    modelOverrides: { [scopedKey(native, 'gpt-5')]: { supportsDeepseekExtensions: true } },
  })
  applyConnections([native], native.id, '', 'gpt-5', '')
  response = () =>
    sse(
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '分析结果' } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn', title: '  原生标题  ' } },
      { type: 'message_stop' }
    )
  const result = await finish(send('使用原生标题'))
  assert.equal(result.title, '原生标题')
  const body = JSON.parse(requests[requests.length - 1])
  assert.deepEqual(body.title, { enabled: true })
  assert.doesNotMatch(body.system, /flow-mythos:title/)

  const models = ['gpt-5', 'gpt-image-2.6']
  const studio = { ...connection, models, enabledModels: models }
  applyConnections([studio], studio.id, studio.id, models[0], models[1])
  useSettings.setState({ mode: 'advanced' })
  const prompts: string[] = []
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith('/images/generations')) {
      prompts.push(JSON.parse(String(init?.body)).prompt)
      return Response.json({ data: [{ b64_json: 'AAAA' }] })
    }
    return sse(chunk('好了。\n<draw>blue circle</draw>\n<!-- flow-mythos:title 蓝色圆形 -->'), '[DONE]')
  }
  const drawing = await finish(send('画一个蓝色圆形'))
  assert.deepEqual(prompts, ['blue circle'])
  assert.equal(drawing.title, '蓝色圆形')
  assert.doesNotMatch(JSON.stringify(drawing.messages), /flow-mythos:title|<draw>/)
})

test('workspace selection stays with the initiating chat during navigation and tool use', async (t) => {
  await import('fake-indexeddb/auto')
  const { applyConnections } = await import('../src/services/settings.ts')
  const { setDraftText } = await import('../src/services/chat/drafts.ts')
  const { loadSession } = await import('../src/services/chat/db.ts')
  const { useWorkspace } = await import('../src/services/workspace/store.ts')
  const { initChat, sendMessage, selectChatWorkspace, selectSession, useChatStore } =
    await import('../src/services/chat/store.ts')
  const previous = {
    settings: useSettings.getState(),
    workspace: useWorkspace.getState(),
    fetch: globalThis.fetch,
  }
  Object.assign(globalThis, { document: { visibilityState: 'hidden' }, cancelAnimationFrame() {} })
  t.after(() => {
    globalThis.fetch = previous.fetch
    useSettings.setState(previous.settings, true)
    useWorkspace.setState(previous.workspace, true)
    Reflect.deleteProperty(globalThis, 'document')
    Reflect.deleteProperty(globalThis, 'cancelAnimationFrame')
  })
  await initChat()
  const connection = { ...provider, models: ['gpt-5'], enabledModels: ['gpt-5'] }
  applyConnections([connection], connection.id, '', 'gpt-5', '')
  useSettings.setState({
    mode: 'chat',
    modelOverrides: { [scopedKey(connection, 'gpt-5')]: { supportsTools: true } },
  })
  const a = { id: 'folder-a', name: 'flow-mythos', fs: {} }
  const b = { id: 'folder-b', name: 'notes', fs: {} }
  const show = (folder: typeof a) =>
    useWorkspace.setState({
      activeId: folder.id,
      name: folder.name,
      fs: folder.fs,
      workspaces: [a, b],
    })
  let respond!: (response: Response) => void
  const pending = new Promise<Response>((resolve) => {
    respond = resolve
  })
  const requests: string[] = []
  globalThis.fetch = async (_, init) => {
    requests.push(String(init?.body))
    return pending
  }
  show(a)
  setDraftText(null, '检查文件')
  const sent = sendMessage(null)
  assert.ok(sent)
  const { sessionId } = sent
  const { getState, subscribe } = useChatStore
  const stream = getState().streaming[sessionId]
  assert.ok(stream)
  const other = { id: 'no-folder', title: '其他聊天', createdAt: 10, updatedAt: 10, messages: [] }
  useChatStore.setState((state) => ({
    sessions: [...state.sessions, other],
    sessionCache: { ...state.sessionCache, [other.id]: other },
  }))
  selectSession(other.id)
  assert.equal(useWorkspace.getState().activeId, undefined)
  show(b)
  await selectChatWorkspace(sessionId, b.id)
  assert.equal(getState().sessionCache[sessionId].workspaceId, a.id)
  assert.equal(getState().sessionCache[other.id].workspaceId, undefined)
  assert.equal(stream.signal.aborted, false)
  await selectChatWorkspace(other.id, b.id)
  assert.equal((await loadSession(other.id))?.workspaceId, b.id)
  assert.equal(stream.signal.aborted, false)
  assert.ok(JSON.parse(requests[0]).tools.length > 0)
  const done = new Promise<void>((resolve) => {
    const unsubscribe = subscribe((state) => {
      if (!state.streaming[sessionId]) {
        unsubscribe()
        resolve()
      }
    })
  })
  selectSession(sessionId)
  await selectChatWorkspace(sessionId, undefined)
  assert.equal(stream.signal.aborted, true)
  respond(sse('[DONE]'))
  await done
  assert.equal((await loadSession(sessionId))?.workspaceId, undefined)
})
