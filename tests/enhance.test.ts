import assert from 'node:assert/strict'
import { test } from 'node:test'
import 'fake-indexeddb/auto'
import { slashDefaults } from '../src/services/enhance/slash.ts'
import type { Installed } from '../src/services/plugins/db.ts'
import type { AssistantMessage, Session } from '../src/services/chat/types.ts'
import type { UsageRow } from '../src/services/enhance/usage.ts'

Object.assign(globalThis, {
  __API_ORIGIN__: 'https://example.invalid',
  location: { protocol: 'file:', origin: 'https://chat.example.com' },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  sessionStorage: { getItem: () => null, setItem() {} },
})
const { validateManifest } = await import('../src/services/plugins/contract.ts')
const { marketIndex } = await import('../src/services/plugins/indexList.ts')
const { pluginDB, approval } = await import('../src/services/plugins/db.ts')
const { activate, change, revokeEnhance, state } = await import('../src/services/enhance/state.ts')
const { parseSkill } = await import('../src/services/harness/skillMarkdown.ts')
const { saveSkill, removeSkill, setSkillEnabled, choose, loadSkills, skillSource, adoptSkills } =
  await import('../src/services/harness/skills.ts')
const { checkRelease, enhanceId } = await import('../src/services/enhance/release.ts')
const { importServers, serverConfig, exportServers, McpClient, Expired } =
  await import('../src/services/enhance/protocol.ts')
const { usageMeter, summarize, reportCSV, breakdown, dayKey, snapshot } =
  await import('../src/services/enhance/usage.ts')
const { usageBounds, calendarDays, usageDays, dayGradient, groupUsage, apiSuppliers } =
  await import('../src/services/enhance/usageStats.ts')
const { openAIUsage, messagesMetadata } = await import('../src/services/api/responseMetadata.ts')
const { estimateCny, usdCny } = await import('../src/services/enhance/pricing.ts')
const { historicalRequest } = await import('../src/services/enhance/history.ts')
const { streamChat, generateImage } = await import('../src/services/api/openai.ts')
const { streamMessage } = await import('../src/services/api/client.ts')
const manifest = {
  id: enhanceId,
  name: 'Haohanyh Harness增强',
  version: '1.0.5.3',
  description: 'test',
  renderPage: true,
  renderCard: false,
}
const item = {
  ...manifest,
  source: 'file',
  manifest: validateManifest({
    ...manifest,
    pageTitle: 'Harness增强',
    permissions: { enhance: true },
  }),
  sha256: 'd8af5b1be29c067741a5e95c52f86b74df2efcef3d91f27a2f5a60222950a620',
} as Installed
async function grant(release = item) {
  Object.assign(release, {
    enabled: true,
    config: {},
    generation: crypto.randomUUID(),
    approval: approval(release),
  })
  await (await pluginDB()).put('installed', release, enhanceId)
  await activate({ item: release, current: () => true, controller: new AbortController() })
}

test('page title is optional, page-only and independently validated. Name and id cannot confer a grant', () => {
  assert.equal(validateManifest(manifest).pageTitle, undefined)
  for (const value of ['', 0, ' '.repeat(5), 'a'.repeat(81)]) {
    assert.throws(() => validateManifest({ ...manifest, pageTitle: value }))
  }
  assert.throws(() => validateManifest({ ...manifest, pageTitle: 'page', renderPage: false }))
  assert.throws(() =>
    validateManifest({
      ...item.manifest,
      permissions: { enhance: true, network: ['https://example.org'] },
    })
  )
  checkRelease(item)
  checkRelease({
    ...item,
    version: '1.0.0',
    manifest: { ...item.manifest, version: '1.0.0' },
    sha256: 'a399cd4d4ca66970fb6a5934a4fb12225ec553061001ed2f0c15c445e5c103df',
  })
  checkRelease({
    ...item,
    version: '1.0.1',
    manifest: { ...item.manifest, version: '1.0.1' },
    sha256: '7b0f9fc4e748b9e2b8d8f0fbabedc05247ddff4683fe229bedcbeaff5ced5eea',
  })
  checkRelease({
    ...item,
    version: '1.0.2',
    manifest: { ...item.manifest, version: '1.0.2' },
    sha256: 'ed162d626015bc6238c7db20f6a7cdb24af95da1d506ed8067fdcbe4bafbb52c',
  })
  checkRelease({
    ...item,
    version: '1.0.2.1',
    manifest: { ...item.manifest, version: '1.0.2.1' },
    sha256: 'aa3d4d714f4a9f25dcd4ec36e03e2c9480d565d07779e230052533cda9f72ae3',
  })
  checkRelease({
    ...item,
    version: '1.0.3',
    manifest: { ...item.manifest, version: '1.0.3' },
    sha256: 'b0d9f2e6e9a08c5d320162b8f52f3435451fb136023064e0d4471b5e4f57b12c',
  })
  checkRelease({
    ...item,
    version: '1.0.3.1',
    manifest: { ...item.manifest, version: '1.0.3.1' },
    sha256: 'cb5379a769b205bf522171a641bc73dd86f63aca9815b9fd8b7921fa60c4892b',
  })
  checkRelease({
    ...item,
    version: '1.0.4',
    manifest: { ...item.manifest, version: '1.0.4' },
    sha256: '3cd9722d47e7408e8eae7d3660f31ff5bc141bdb35556c7c024d5cad46aba35f',
  })
  checkRelease({
    ...item,
    source: new URL('plugins/' + enhanceId + '.plugin.js', marketIndex).href,
  })
  for (const patch of [
    { sha256: '0'.repeat(64) },
    { source: 'https://example.org/plugin.js' },
    { version: '1.1' },
    { version: '1.0.0' },
    { id: 'another' },
  ]) {
    assert.throws(() => checkRelease({ ...item, ...patch }))
  }
})
const skill =
  '---\nname: code-review\ndescription: >\n  Check code\n  quality\nallowed-tools: Read\n---\n\nReview_only_selected_text.'
test('Agent Skills YAML, duplicates, body isolation, draft adoption, disable and revoke', async () => {
  assert.equal(parseSkill(skill.replaceAll('\n', '\r\n')).description, 'Check code quality')
  for (const bad of ['Bad', '--', 'a--b', 'x_1', '-start', 'end-', 'a'.repeat(65)]) {
    assert.throws(() => parseSkill(skill.replace('code-review', bad)))
  }
  for (const bad of [
    skill.replace('code-review', '[x'),
    skill.replace('description:', 'name: b\ndescription:'),
    skill.replace('Review_only_selected_text.', ' '),
    skill.replace('Read', '[Read]'),
  ]) {
    assert.throws(() => parseSkill(bad))
  }
  assert.equal(state().access, undefined)
  assert.equal(await saveSkill(skill, 'SKILL.md'), false)
  assert.equal(await (await pluginDB()).count('skills'), 0)
  await grant()
  assert.equal(await saveSkill(skill, 'SKILL.md'), true)
  assert.throws(() => saveSkill(skill, ''), /duplicate/)
  const [s] = state().skills
  assert.ok(!JSON.stringify(state().skills).includes('Review_only_selected_text'))
  await choose(null, [s.id, s.id])
  adoptSkills('one')
  assert.deepEqual(state().selected, { one: [s.id] })
  await change({ logging: true })
  assert.equal((await loadSkills([s.id, s.id]))?.match(/Review_only_selected_text/g)?.length, 1)
  const pending = loadSkills([s.id])
  revokeEnhance(enhanceId)
  assert.equal(await pending, undefined)
  assert.deepEqual(state().skills, [])
  assert.deepEqual(state().selected, {})
  assert.equal(await loadSkills([s.id]), undefined)
  await assert.rejects(skillSource(s.id))
  assert.equal(await choose(null, [s.id]), false)
  assert.equal(await setSkillEnabled(s.id, false), false)
  assert.equal(await removeSkill(s.id), false)
  await grant()
  assert.deepEqual(state().selected, { one: [s.id] })
  assert.match((await loadSkills([s.id])) ?? '', /Review_only_selected_text/)
  await setSkillEnabled(s.id, false)
  assert.equal(await loadSkills([s.id]), undefined)
  assert.deepEqual(state().selected, {})
  await removeSkill(s.id)
  assert.equal(await (await pluginDB()).get('skills', s.id), undefined)
  revokeEnhance(enhanceId)
  assert.equal(await change({ logging: false }), false)
})
test('slash settings persist, pause skill reads and keep saved selections available for later', async () => {
  await grant()
  assert.deepEqual(state().slash, slashDefaults)
  await saveSkill(skill, 'SKILL.md')
  const [{ id }] = state().skills
  await choose(null, [id])
  for (const key of ['invokeSkills', 'enabled']) {
    const slash = { ...slashDefaults, [key]: false, usage: true }
    const pending = loadSkills([id])
    assert.ok(await change({ slash }))
    assert.equal(await pending, undefined)
    revokeEnhance(enhanceId)
    await grant()
    assert.deepEqual(state().slash, slash)
    assert.equal(await loadSkills([id]), undefined)
    assert.equal(await choose('other', [id]), false)
    adoptSkills('other')
    assert.deepEqual(state().selected, { '': [id] })
    assert.equal(await skillSource(id), skill)
    await change({ slash: { ...slashDefaults } })
    assert.match((await loadSkills([id])) ?? '', /Review_only_selected_text/)
  }
  await removeSkill(id)
  revokeEnhance(enhanceId)
})
test('an aborted activation cannot reacquire a grant', async () => {
  const controller = new AbortController()
  const promise = activate({ item, current: () => true, controller })
  controller.abort()
  await promise
  assert.equal(state().access, undefined)
})
test('first send waits for activation, cancellation releases it, and subsequent sends resume', async () => {
  const { trackActivation, waitForActivation } = await import('../src/services/enhance/state.ts')
  let finish = () => {}
  trackActivation(
    new Promise<void>((resolve) => {
      finish = resolve
    })
  )
  const stop = new AbortController()
  const waiting = waitForActivation(stop.signal)
  stop.abort()
  await assert.rejects(waiting, { name: 'AbortError' })
  finish()
  await waitForActivation(new AbortController().signal)
})
const url = 'https://tools.example.org/mcp'
const server = serverConfig({ url, name: 'travel', token: 'private-test', enabled: true })
test('MCP imports are inert and exports contain no bearer. Unsafe URLs and stdio rejected', () => {
  const imported = importServers(
    JSON.stringify({ mcpServers: { travel: { url, headers: { Authorization: 'Bearer abc' } } } }),
    []
  )
  assert.equal(imported[0].enabled, false)
  assert.equal(imported[0].token, 'abc')
  assert.ok(!exportServers(imported).includes('abc'))
  assert.throws(() => importServers(exportServers(imported), imported))
  assert.throws(() => importServers('{"mcpServers":{"x":{"command":"node"}}}', []))
  for (const address of [
    'http://example.org',
    'https://127.0.0.1',
    'https://chat.example.com/mcp',
    url + '?token=x',
    'https://192.168.1.5',
    'https://user@example.org',
    'https://[::1]/',
  ]) {
    assert.throws(() => serverConfig({ url: address, name: 'x' }))
  }
})
test('Streamable HTTP negotiation, session headers, SSE progress, paged schemas, aliases, cancellation, no replay, DELETE', async (t) => {
  const calls: string[] = []
  let cancelled: string | undefined
  t.mock.method(globalThis, 'fetch', async (address, init: RequestInit) => {
    assert.equal(address, url)
    assert.equal(init.credentials, 'omit')
    assert.equal(init.redirect, 'error')
    const h = new Headers(init.headers)
    assert.equal(h.get('Authorization'), 'Bearer private-test')
    if (init.method === 'DELETE') {
      calls.push('DELETE')
      return new Response(null, { status: 204 })
    }
    const { method, id, params } = JSON.parse(String(init.body))
    calls.push(method)
    const reply = (result: unknown, headers?: HeadersInit) =>
      Response.json({ id, jsonrpc: '2.0', result }, { headers })
    if (method === 'initialize') {
      assert.ok(!h.has('mcp-session-id'))
      assert.equal(params.protocolVersion, '2025-11-25')
      return reply(
        { protocolVersion: '2025-03-26', capabilities: { tools: {} } },
        { 'mcp-session-id': 'example' }
      )
    }
    assert.equal(h.get('mcp-session-id'), 'example')
    assert.equal(h.get('mcp-protocol-version'), '2025-03-26')
    if (method.startsWith('notifications/')) {
      assert.equal(id, undefined)
      if (method.endsWith('cancelled')) {
        assert.equal(params.requestId, cancelled)
      }
      return new Response(null, { status: 202 })
    }
    if (method === 'tools/list') {
      return params.cursor
        ? reply({ tools: [{ name: 'unsupported', inputSchema: { $ref: 'x' } }] })
        : reply({
            tools: [
              {
                name: 'travel.weather',
                inputSchema: {
                  type: 'object',
                  properties: { q: { type: 'string', title: 'Query' } },
                },
              },
            ],
            nextCursor: '2',
          })
    }
    if (params.arguments.timeout) {
      cancelled = id
      return new Promise((_, reject) =>
        init.signal?.addEventListener('abort', () => reject(init.signal?.reason))
      )
    }
    if (params.arguments.expired) {
      return new Response(null, { status: 404 })
    }
    return new Response(
      'data: {"method":"notifications/progress"}\n\ndata: ' +
        JSON.stringify({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: 'sunny private-test' }],
            structuredContent: { temp: 22 },
          },
        }) +
        '\n\n',
      { headers: { 'content-type': 'text/event-stream; charset=utf-8' } }
    )
  })
  const client = new McpClient(server),
    signal = new AbortController().signal
  const tools = await client.discover(signal)
  assert.equal(tools.length, 2)
  assert.equal(tools[1].definition, undefined)
  const other = new McpClient({ ...server, id: 'another' })
  const second = await other.discover(signal)
  assert.ok(tools[0].definition?.name.startsWith('mcp_'))
  assert.notEqual(tools[0].definition?.name, second[0].definition?.name)
  assert.equal(
    (await client.call('travel.weather', { q: 'test' }, signal)).text,
    'sunny ***\n{"temp":22}'
  )
  const controller = new AbortController()
  const pending = other.call('travel.weather', { timeout: true }, controller.signal)
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.ok(calls.includes('notifications/cancelled'))
  await assert.rejects(client.call('travel.weather', { expired: true }, signal), Expired)
  assert.equal(calls.filter((s) => s === 'tools/call').length, 3)
  // Restore each replacement before mocking fetch again so later tests see the original.
  t.mock.restoreAll()
  t.mock.method(globalThis, 'fetch', async (_address, init: RequestInit) => {
    const { id } = JSON.parse(String(init.body))
    return Response.json({
      id,
      jsonrpc: '2.0',
      result: {
        tools: [{ name: 'weather', description: 'private-test', inputSchema: { type: 'object' } }],
      },
    })
  })
  await assert.rejects(client.discover(signal))
  t.mock.restoreAll()
  t.mock.method(globalThis, 'fetch', async (_address, init: RequestInit) => {
    assert.equal(init.method, 'DELETE')
    assert.equal(new Headers(init.headers).get('Mcp-Session-Id'), 'example')
    calls.push('DELETE')
    return new Response(null, { status: 204 })
  })
  await other.close()
  assert.equal(calls.at(-1), 'DELETE')
})
const sse = (...events: unknown[]) =>
  new Response(
    events.map((e) => 'data: ' + JSON.stringify(e) + '\n\n').join('') + 'data: [DONE]\n\n',
    { headers: { 'Content-Type': 'text/event-stream' } }
  )
const base = 'https://fixture.example.org/v1',
  key = 'sk-local-private',
  model = 'test-model'
const drain = async (events: AsyncGenerator<unknown>) => {
  for await (const event of events) {
    assert.ok(event)
  }
}
test('actual fetch lifecycle on all four adapters, partial reports, cached input, images, failures, retry, opt-out', async (t) => {
  await grant()
  const db = await pluginDB()
  await db.clear('requests')
  const delta = {
    choices: [{ delta: { content: 'private reply' }, finish_reason: 'stop' }],
    usage: {
      prompt_tokens: 100,
      completion_tokens: 20,
      prompt_tokens_details: { cached_tokens: 40 },
    },
  }
  const responses = [
    sse(delta, delta),
    sse({
      type: 'response.completed',
      response: {
        usage: {
          input_tokens: 150,
          output_tokens: 30,
          input_tokens_details: { cached_tokens: 130 },
        },
        output: [],
      },
    }),
    sse({
      usageMetadata: {
        promptTokenCount: 14,
        cachedContentTokenCount: 4,
        candidatesTokenCount: 4,
        thoughtsTokenCount: 2,
        totalTokenCount: 20,
      },
      candidates: [{ content: { parts: [{ text: 'hi' }] }, finishReason: 'STOP' }],
    }),
    sse(
      {
        type: 'message_start',
        message: {
          usage: { input_tokens: 6, cache_read_input_tokens: 2, cache_creation_input_tokens: 1 },
        },
      },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'private' } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } },
      { type: 'message_stop' }
    ),
    Response.json({
      data: [
        { url: 'https://images.example.org/one' },
        { url: 'https://images.example.org/two' },
        {},
      ],
      usage: { input_tokens: 7 },
    }),
    Response.json({ error: { message: 'busy' } }, { status: 503 }),
    sse({ choices: delta.choices }),
  ]
  t.mock.method(globalThis, 'fetch', async () => responses.shift())
  const messages = [{ role: 'user' as const, content: 'private message' }]
  const create = (kind: 'plugin' | 'summary' | 'chat' | 'test' | 'image', protocol: string) =>
    usageMeter({ kind, provider: key, sessionId: 's', estimatedInput: 55 }, model, protocol, key)
  for (const [protocol, kind] of [
    ['openai', 'chat'],
    ['responses', 'plugin'],
    ['gemini', 'summary'],
  ] as const) {
    const meter = create(kind, protocol)
    await drain(streamChat(base, key, { protocol, model, messages, meter }))
    if (protocol === 'openai') {
      meter?.recordTool('mcp_name', true)
    }
  }
  await drain(
    streamMessage(
      key,
      { model, messages, system: '', max_tokens: 100 },
      new AbortController().signal,
      base,
      undefined,
      undefined,
      create('chat', 'anthropic')
    )
  )
  await generateImage(base, key, {
    model,
    prompt: 'image prompt',
    quality: 'medium',
    n: 4,
    outputFormat: 'png',
    size: 'auto',
    meter: create('image', 'images'),
  })
  await assert.rejects(
    drain(streamChat(base, key, { model, messages, meter: create('test', 'openai') }))
  )
  await drain(streamChat(base, key, { model, messages, meter: create('test', 'openai') }))
  const stopped = new AbortController()
  stopped.abort()
  await assert.rejects(
    drain(
      streamChat(base, key, {
        model,
        messages,
        signal: stopped.signal,
        meter: create('test', 'openai'),
      })
    )
  )
  await new Promise((resolve) => setTimeout(resolve, 0))
  const rows = await db.getAll('requests')
  assert.equal(rows.length, 7)
  assert.equal(rows.filter((r) => r.status === 'failed').length, 1)
  assert.equal(rows.find((r) => r.status === 'failed')?.httpStatus, 503)
  assert.equal(rows.filter((r) => r.httpStatus === 200).length, 6)
  assert.ok(rows.every((r) => r.durationMs !== undefined && r.durationMs >= 0))
  for (const protocol of ['openai', 'gemini', 'anthropic']) {
    const row = rows.find((r) => r.protocol === protocol && r.input)
    assert.ok(
      row &&
        row.firstTokenMs !== undefined &&
        row.firstTokenMs >= 0 &&
        row.durationMs! >= row.firstTokenMs
    )
  }
  assert.equal(rows.find((r) => r.protocol === 'responses')?.firstTokenMs, undefined)
  assert.deepEqual(summarize(rows), {
    requests: 7,
    reported: 5,
    priced: 0,
    estimatedCny: undefined,
    newInput: 96,
    cacheRead: 176,
    cacheWrite: 1,
    hitRate: 176 / 273,
    input: 280,
    output: 59,
    total: 339,
    tools: 1,
    mcp: 1,
    images: 2,
    sessions: 1,
    unknown: 3,
    estimate: 385,
  })
  assert.doesNotMatch(JSON.stringify(rows) + reportCSV(rows), /private|image prompt|https:/)
  await change({ logging: false })
  assert.equal(create('chat', 'openai'), undefined)
  await change({ logging: true })
  revokeEnhance(enhanceId)
  assert.equal(create('chat', 'openai'), undefined)
})
const request: UsageRow = {
  id: 'one',
  time: +new Date(2026, 2, 8, 12),
  kind: 'chat',
  provider: 'Gateway',
  model: 'claude-sonnet-4-6',
  protocol: 'anthropic',
  tools: [],
  mcp: 0,
  images: 0,
  status: 'done',
  sessionId: 'one',
}
test('cache breakdown, weighted ratios and price estimates exclude missing values', () => {
  const input = {}
  assert.equal(messagesMetadata({ usage: { input_tokens: 20 } }, input).input, 20)
  assert.equal(messagesMetadata({ usage: { cache_read_input_tokens: 70 } }, input).input, 90)
  assert.equal(
    messagesMetadata({ usage: { input_tokens: 20, cache_creation_input_tokens: 10 } }, input).input,
    100
  )
  assert.equal(messagesMetadata({ usage: { output_tokens: 5 } }, input).input, 100)
  const a = { ...request }
  const metadata = messagesMetadata({
    usage: { input_tokens: 20, cache_creation_input_tokens: 10, cache_read_input_tokens: 70 },
  })
  snapshot(a, metadata)
  snapshot(a, metadata)
  snapshot(a, messagesMetadata({ usage: { output_tokens: 5 } }))
  assert.equal(a.input, 100)
  assert.equal(breakdown(a).newInput, 20)
  assert.equal(estimateCny(a), ((20 * 3 + 10 * 3.75 + 70 * 0.3 + 5 * 15) * usdCny) / 1e6)
  const b = { ...request, model: 'deepseek-flash', protocol: 'openai' }
  snapshot(
    b,
    openAIUsage(null, {
      prompt_cache_hit_tokens: 10,
      prompt_cache_miss_tokens: 40,
      completion_tokens: 5,
    })
  )
  assert.equal(breakdown(b).hitRate, 0.2)
  assert.equal(breakdown(b).newInput, 40)
  assert.equal(openAIUsage(null, { prompt_tokens: 90, prompt_cache_miss_tokens: 18 }).cacheRead, 72)
  const unpriced = { ...request, model: 'local', input: 999, output: 1 }
  assert.equal(breakdown(unpriced).newInput, undefined)
  assert.equal(breakdown({ ...unpriced, cacheRead: 1000 }).hitRate, undefined)
  assert.equal(estimateCny({ ...a, cacheRead: 1000 }), undefined)
  assert.equal(estimateCny({ ...a, kind: 'image' }), undefined)
  assert.equal(estimateCny({ ...a, model: 'unpriced-gpt-custom' }), undefined)
  assert.ok(estimateCny({ ...a, model: 'gpt-5' }))
  const all = summarize([a, b, unpriced, { ...request, estimatedInput: 99999 }])
  assert.equal(all.total, 1160)
  assert.equal(all.newInput, 60)
  assert.equal(all.hitRate, 80 / 150)
  assert.equal(all.priced, 2)
  assert.equal(all.estimatedCny, estimateCny(a)! + estimateCny(b)!)
  assert.equal(summarize([unpriced]).estimatedCny, undefined)
  assert.equal(summarize([unpriced]).hitRate, undefined)
  assert.equal(summarize([{ ...unpriced, cacheRead: 0 }]).hitRate, 0)
})
test('calendar uses local days, adjacent 53-week windows, and proportional colors with request fallback', () => {
  const now = new Date(2026, 2, 8, 11, 50)
  assert.deepEqual(usageBounds('today', '', '', now), [
    +new Date(2026, 2, 8),
    +new Date(2026, 2, 9) - 1,
  ])
  assert.deepEqual(usageBounds('custom', '2026-03-08', '2026-03-08T11:50', now), [
    +new Date(2026, 2, 8),
    +now + 59999,
  ])
  assert.deepEqual(usageBounds('24h', '', '', now), [+now - 86400000, +now])
  const calendar = calendarDays(now)
  assert.equal(calendar.length, 371)
  assert.equal(calendar.at(-1), dayKey(now))
  assert.equal(new Set([...calendar, ...calendarDays(now, 1)]).size, 742)
  const day = usageDays([
    { ...request, total: 80 },
    { ...request, model: 'gpt-5', total: 20 },
  ]).get(dayKey(now))!
  const gradient = dayGradient(day, 100, (id) => (id === 'gpt-5' ? 'blue' : 'red'))
  assert.match(gradient, /red .*74[.]00%.*blue .*86[.]00%/)
  assert.doesNotMatch(
    dayGradient(day, 100, () => 'red'),
    /gradient/
  )
  const missing = usageDays([request, { ...request, model: 'gpt-5' }]).get(dayKey(now))!
  assert.equal(missing.missing, 2)
  assert.match(
    dayGradient(missing, 2, (id) => id),
    /linear-gradient/
  )
})
test('supplier rollups use API connection names, finished status and measured timing', () => {
  const rows: UsageRow[] = [
    {
      ...request,
      provider: '硅基流动',
      model: 'openai/gpt-5',
      output: 60,
      durationMs: 3000,
      firstTokenMs: 800,
    },
    {
      ...request,
      provider: '硅基流动',
      model: 'gpt-4o',
      output: 80,
      durationMs: 1000,
      firstTokenMs: 1000,
    },
    { ...request, provider: '硅基流动', model: 'gpt-5', status: 'failed' },
    { ...request, provider: '硅基流动', model: 'gpt-5', status: 'pending' },
    { ...request, provider: '透明人中转站' },
    { ...request, provider: '透明人中转站', model: 'custom' },
    { ...request, provider: 'X6.AI', model: 'gpt-5' },
  ]
  const suppliers = apiSuppliers()
  const groups = groupUsage(rows, suppliers)
  assert.deepEqual(
    groups.map((g) => g.name),
    ['硅基流动', '透明人中转站', 'X6.AI']
  )
  assert.equal(groups[0].success, 2 / 3)
  assert.equal(groups[0].speed, 35)
  assert.equal(groups[0].first, 900)
  assert.equal(groups[1].speed, undefined)
  assert.equal(
    groupUsage(rows, (row) => row.model).find((group) => group.name === 'gpt-5')?.requests,
    3
  )
  assert.match(reportCSV(rows, suppliers), /"硅基流动","硅基流动","openai\/gpt-5"/)
  assert.doesNotMatch(reportCSV(rows, suppliers), /OpenAI|Anthropic/)
})
test('legacy snapshots require one attempt, a provider count and no tools', async () => {
  const { requestProfile } = await import('../src/services/harness/capabilities.ts')
  const { workspaceFacts, runtimeForAttempt } = await import('../src/services/harness/runtime.ts')
  const profile = requestProfile({} as AssistantMessage, model, 'openai', {}, 4096, 512, key)
  const runtime = {
    ...runtimeForAttempt({
      profile,
      workspace: workspaceFacts(undefined, undefined, undefined, key),
      definitions: undefined,
      mode: 'chat',
      memory: 'auto',
      attempts: 1,
      toolRounds: 0,
      previouslyCompacted: false,
    }),
    reportedInput: 13,
  }
  const message = {
    role: 'assistant',
    status: 'done',
    createdAt: 100,
    prefix: true,
    blocks: [],
    runtime,
  } as AssistantMessage
  assert.equal(historicalRequest(message, 200)?.input, 13)
  for (const changes of [{ attempts: 2 }, { toolRounds: 1 }, { reportedInput: undefined }]) {
    assert.equal(
      historicalRequest({ ...message, runtime: { ...runtime, ...changes } }, 200),
      undefined
    )
  }
  assert.equal(historicalRequest(message, 50), undefined)
})

const { sessionTurns, preview } = await import('../src/services/enhance/sessionProjection.ts')
const { conversationMarkdown, matchesTurn, editLines, filterSessions, sessionSections } =
  await import('../src/services/enhance/sessionView.ts')

test('session previews and Markdown follow the selected branch and exclude tool data', () => {
  const reply: AssistantMessage = {
    id: 'answer',
    role: 'assistant',
    model: 'test',
    createdAt: 200,
    prefix: false,
    status: 'done',
    blocks: [
      { type: 'thinking', thinking: 'intermediate thought' },
      {
        type: 'tool_use',
        name: 'edit_file',
        id: 'a',
        input: { path: 'ui.css', oldText: 'a', newText: 'b' },
      },
      { type: 'tool_result', tool_use_id: 'a', status: 'done', content: 'saved' },
      {
        type: 'tool_use',
        name: 'write_file',
        id: 'b',
        input: { path: 'rejected.md', content: 'no' },
      },
      { type: 'tool_result', tool_use_id: 'b', status: 'rejected', content: 'denied' },
      {
        type: 'tool_use',
        name: 'write_file',
        id: 'c',
        input: { path: 'saved.md', content: 'yes' },
      },
      { type: 'tool_result', tool_use_id: 'c', status: 'done', content: 'written' },
      { type: 'text', text: 'Final answer' },
    ],
  }
  const session: Session = {
    id: 'one',
    title: 'First',
    createdAt: 100,
    updatedAt: 200,
    rootMessageId: 'q',
    messages: [
      {
        id: 'q',
        role: 'user',
        createdAt: 100,
        selectedChildId: 'answer',
        content: 'A question',
        files: [],
      },
      reply,
      { ...reply, id: 'alternative', blocks: [{ type: 'text', text: 'Hidden branch' }] },
    ],
  }
  const english = (_: string, en: string) => en
  assert.deepEqual(preview(session), { first: 'A question', last: 'Final answer' })
  const turns = sessionTurns(session, english)
  assert.equal(turns.length, 1)
  const answer = turns[0].answers[0]
  assert.equal(answer.tools, 3)
  assert.deepEqual(
    answer.steps.flatMap((step) => (step.change ? [step.change.path] : [])),
    ['ui.css', 'saved.md']
  )
  assert.ok(matchesTurn(turns[0], 'all', 'rejected.md'))
  assert.ok(!matchesTurn(turns[0], 'changes', 'rejected.md'))
  assert.ok(matchesTurn(turns[0], 'changes', 'ui.css'))
  assert.ok(!matchesTurn(turns[0], 'chat', 'ui.css'))
  const md = conversationMarkdown('First', turns, english)
  assert.match(md, /A question[\s\S]+Final answer/)
  assert.doesNotMatch(md, /Hidden branch|ui.css|intermediate thought|denied/)
  const refused: Session = {
    ...session,
    messages: [
      session.messages[0],
      {
        ...reply,
        stopReason: 'refusal',
        blocks: [...reply.blocks, { type: 'text', isTemplate: true, text: 'Unavailable' }],
      },
    ],
  }
  assert.equal(preview(refused).last, 'Unavailable')
  const [turn] = sessionTurns(refused, english)
  assert.deepEqual(turn.answers[0].steps, [])
  assert.equal(turn.answers[0].text, 'Unavailable')
})

test('recorded edits preserve unchanged lines and writes have no inferred diff', () => {
  const diff = editLines({
    path: 'a',
    before: 'one\r\ntwo\r\nkeep\r\nthree',
    after: 'one\nfour\nkeep\nfive',
  })!
  assert.equal(diff.added, 2)
  assert.equal(diff.removed, 2)
  assert.deepEqual(
    diff.groups.filter((g) => g.side === 'same').flatMap((g) => g.lines),
    ['one', 'keep']
  )
  assert.equal(editLines({ path: 'b', after: 'new' }), undefined)
  assert.equal(
    editLines({ path: 'c', before: 'a\n'.repeat(600), after: 'b\n'.repeat(600) })?.exact,
    false
  )
})

test('project grouping uses workspace identity and search covers previews, models, IDs and projects', () => {
  const updatedAt = new Date(2026, 11, 14, 14).getTime()
  const row = {
    id: 'id-9',
    title: 'Title',
    project: 'Notes',
    projectKey: 'id:one',
    modelIds: ['demo'],
    createdAt: updatedAt,
    updatedAt,
  }
  const other = { ...row, id: 'id-10', projectKey: 'id:two', updatedAt: updatedAt + 1000 }
  const filter = { ...state().filter, groupBy: 'project' as const }
  const snippets = new Map([[row.id, { first: 'First', last: 'Latest' }]])
  for (const search of ['notes', 'DEMO', 'id-9', 'first', 'LATEST']) {
    assert.equal(filterSessions([row], { ...filter, search }, snippets).length, 1)
  }
  const rows = filterSessions([row, other], filter, snippets)
  assert.equal(rows[0].id, 'id-10')
  assert.equal(sessionSections(rows, filter).length, 2)
  assert.equal(sessionSections(rows, { ...filter, groupBy: 'time' }).length, 1)
  assert.equal(filterSessions(rows, { ...filter, from: '2026-12-15' }, snippets).length, 0)
})

test('reviewed Enhance upgrades preserve MCP, selections, requests and browser records', async () => {
  const { availableUpdate, compareVersions } = await import('../src/services/plugins/version.ts')
  const { saveBrowser } = await import('../src/services/enhance/state.ts')
  const { newScript, template } = await import('../src/services/enhance/scripts/library.ts')
  const { step } = await import('../src/services/enhance/automation/library.ts')
  const versions = [
    ['1.0.4.1', '441ceb4d6bc48d7208be4f01b9c0f69f6eaaa7d23e616ca0e8454a96aa8e73cc'],
    ['1.0.5', 'cf5bc646df5a07eee0dc2ec36f7f01e821e9275c1f52bd4d37dee6cfa988858e'],
    ['1.0.5.1', '72262cd99b72d321468e40a3aa5d79c588104f5f8e725a2854f097794d85eeeb'],
    ['1.0.5.2', 'aa7e319375dd8db553cddc28e27d8a027d41ee4e1db2753ed2f7147ef36f3b16'],
    ['1.0.5.3', 'd8af5b1be29c067741a5e95c52f86b74df2efcef3d91f27a2f5a60222950a620'],
    ['1.0.6', '7608ab328ef18eaee2940be096c1b2708e2e00df62935ad8be005aa497b63f66'],
    ['1.0.7', '8e6701e7baa814d0084f2174614933c31397cb6c6143752def3983d0fa6d820e'],
    ['1.0.7.1', '4d403a20e0470d5092171494e99edd2239fa21e0156c42790e42a2711d34a765'],
  ]
  const db = await pluginDB()
  let skillId = ''
  const scripts = [newScript(template, 'Stay', 'Upgrade')]
  const scenes = [{ name: 'Code', icon: 'D', states: { ['a'.repeat(32)]: true } }]
  const tasks = [
    { name: 'Test', site: 'https://example.org', id: 'task', steps: [step('highlight', 'h1')] },
  ]
  for (const [i, [version, sha256]] of versions.entries()) {
    const release = {
      ...item,
      version,
      sha256,
      manifest: {
        ...item.manifest,
        version,
        enhancePage: ['1.0.7', '1.0.7.1'].includes(version) ? version : undefined,
      },
    }
    checkRelease(release)
    if (i) {
      const [prior, hash] = versions[i - 1]
      assert.equal(compareVersions(version, prior), 1)
      assert.equal(availableUpdate(prior, sha256, { version })?.version, version)
      assert.equal(availableUpdate(version, hash, { version: prior }), undefined)
      assert.throws(() => checkRelease({ ...release, sha256: hash }))
    }
    revokeEnhance(enhanceId)
    await grant(release)
    if (!i) {
      assert.ok(
        await change({
          servers: [
            {
              id: 'test',
              name: 'demo',
              url: 'https://example.org/mcp',
              disabled: [],
              enabled: false,
            },
          ],
          slash: slashDefaults,
        })
      )
      assert.ok(await saveSkill(skill.replace('code-review', 'upgrade-test'), 'SKILL.md'))
      skillId = state().skills.find((x) => x.name === 'upgrade-test')!.id
      assert.ok(await choose('upgrade', [skillId]))
      await db.put(
        'requests',
        {
          id: 'upgrade',
          time: 1,
          model: 'test',
          kind: 'chat',
          protocol: 'test',
          images: 0,
          tools: [],
          mcp: 0,
          status: 'done',
          total: 23,
        },
        'upgrade'
      )
    }
    if (i === 1) assert.ok(await saveBrowser({ groups: ['Work'], scenes }))
    if (i === 2) assert.ok(await saveBrowser({ scripts }))
    if (i === 3) assert.ok(await saveBrowser({ tasks }))
    if (i === 4) {
      scripts[0] = {
        ...scripts[0],
        session: 'upgrade',
        history: [{ time: 1, code: 'draft', source: 'chat', session: 'upgrade' }],
      }
      const logs = [
        {
          name: 'Test',
          site: 'https://example.org',
          status: 'ok' as const,
          steps: [],
          progress: [],
          rows: 1,
          start: 1,
          end: 2,
          error: '',
        },
      ]
      assert.ok(
        await saveBrowser({
          scripts,
          logs,
          projects: { folder: { scene: 'Code', scripts: [scripts[0].id] } },
        })
      )
    }
    if (i >= 4) {
      assert.deepEqual(state().browser.projects.folder, { scene: 'Code', scripts: [scripts[0].id] })
      assert.equal(state().browser.logs[0].rows, 1)
      assert.equal(state().browser.scripts[0].history[0].session, 'upgrade')
    }
    assert.equal(state().servers[0].name, 'demo')
    assert.deepEqual(state().selected.upgrade, [skillId])
    assert.equal((await db.get('requests', 'upgrade'))?.total, 23)
    if (i >= 1) {
      assert.deepEqual(state().browser.groups, ['Work'])
      assert.deepEqual(state().browser.scenes, scenes)
    }
    if (i >= 2) assert.deepEqual(state().browser.scripts, scripts)
    if (i >= 3) assert.deepEqual(state().browser.tasks, tasks)
  }
  await saveBrowser({ projects: { folder: { scene: 'Code', scripts: [scripts[0].id] } } })
  await saveBrowser({ scripts: [] })
  assert.deepEqual(state().browser.projects, { folder: { scene: 'Code', scripts: [] } })
  await saveBrowser({ scenes: [] })
  assert.deepEqual(state().browser.projects, {})
  revokeEnhance(enhanceId)
})

test('release capability gates and four-part ordering stay tied to reviewed bytes', async () => {
  const { compareVersions } = await import('../src/services/plugins/version.ts')
  const { releases, supports, assistantSupports, browserOperation } =
    await import('../src/services/enhance/versions.ts')
  for (const [lower, higher] of [
    ['1.0.5.3', '1.0.6'],
    ['1.0.7', '1.0.7.1'],
    ['1.0.6', '1.0.6.1'],
    ['1.0.6.9', '1.0.6.10'],
    ['1.0.9', '1.0.10'],
    ['1.0.10', '1.1.0'],
  ]) {
    assert.equal(compareVersions(lower, higher), -1)
    assert.equal(compareVersions(higher, lower), 1)
  }
  assert.equal(compareVersions('1.0.6', '1.0.6.0'), 0)
  assert.equal(releases.at(-1)?.version, '1.0.7.1')
  assert.equal(supports('1.0.5.2', 'extensions'), true)
  assert.equal(supports('1.0.5.2', 'automation'), true)
  assert.equal(supports('1.0.5.2', 'integration'), false)
  assert.equal(supports('1.0.5.3', 'integration'), true)
  assert.equal(supports('1.0.5.3', 'versioning'), false)
  assert.equal(supports('1.0.6', 'versioning'), true)
  assert.equal(supports('1.0.7.1', 'isolatedPage'), true)
  assert.equal(supports('1.0.7.2', 'versioning'), false)
  assert.equal(assistantSupports({ version: '1.0.5.3' }, 'automation'), true)
  assert.equal(assistantSupports({ version: '1.0.5.2' }, 'automation'), false)
  assert.equal(assistantSupports({ version: '1.0.5.2' }, 'extensions'), true)
  assert.equal(
    assistantSupports(
      { version: '1.0.6', protocol: 1, capabilities: ['extensions'] },
      'extensions'
    ),
    true
  )
  assert.equal(
    assistantSupports(
      { version: '9.0.0', protocol: 9, capabilities: ['automation'] },
      'automation'
    ),
    false
  )
  assert.equal(browserOperation('run'), 'automation')
  assert.equal(browserOperation('toggle'), 'extensions')
  assert.equal(browserOperation('unknown'), undefined)
})

test('isolated page pins release, compatibility, paths, ordered membership and UTF-8 lengths', async () => {
  const { enhanceVersion, hostApi, pageVersion, pageDigest, releases, pageFile } =
    await import('../src/services/enhance/versions.ts')
  const { decodePage, verifyPage } = await import('../src/services/enhance/pageArtifact.ts')
  const { digest } = await import('../src/services/plugins/network.ts')
  const { enhanceAssets } = await import('../scripts/enhanceAssets.ts')
  const filesByPath = await enhanceAssets(process.cwd(), false)
  const raw = filesByPath.get('static/enhance/' + pageFile)!
  assert.equal(pageDigest, '70bda17f3d1f6a7db845ab1a77b6418eac659e083431eeda92afb5fe5af27c7c')
  const previous = filesByPath.get('static/enhance/page-1.0.7.json')!
  assert.equal(
    await digest(previous),
    '072a1840ec9ec9973098dff5bcdaf2edfdd62cdd97eb5dc4c449f5a57451dc42'
  )
  assert.ok((await verifyPage(previous, '1.0.7'))['page.js'])
  await assert.rejects(verifyPage(previous))
  await assert.rejects(verifyPage(raw, '1.0.7'))
  assert.equal(await digest(raw), pageDigest)
  assert.ok((await verifyPage(raw))['page.js'])
  const altered = raw.slice()
  altered[altered.length - 1] = 32
  await assert.rejects(verifyPage(altered))
  const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
  const files = await Promise.all(
    ['page.js', 'page.css'].map(async (path) => ({
      path,
      content: '中',
      size: 3,
      sha256: await digest(new TextEncoder().encode('中')),
    }))
  )
  const valid = {
    id: enhanceId,
    release: enhanceVersion,
    page: pageVersion,
    apiMin: hostApi,
    apiMax: '2.0.0',
    entry: 'page.js',
    schema: 1,
    protocol: 1,
    count: 2,
    size: 6,
    files,
  }
  assert.equal((await decodePage(encode(valid)))['page.css'], '中')
  for (const invalid of [
    { page: '1.0.7.2' },
    { page: '1.0.7' },
    { id: 'fake' },
    { release: '1.0.8' },
    { apiMin: '1.0.0.1' },
    { apiMax: hostApi },
    { entry: 'missing' },
    { schema: 2 },
    { protocol: 2 },
    { count: 3 },
    { size: 2 },
    { extra: true },
    { files: files.slice(1) },
    { files: [...files, files[0]] },
    ...['../page.js', '/page.js', 'https://example.org/page.js', 'page.css'].map((path) => ({
      files: [{ ...files[0], path }, files[1]],
    })),
    { files: [{ ...files[0], content: '改' }, files[1]] },
    { files: [{ ...files[0], size: 1 }, files[1]] },
  ]) {
    await assert.rejects(decodePage(encode({ ...valid, ...invalid })))
  }
  const release = {
    ...item,
    version: enhanceVersion,
    sha256: releases.at(-1)!.sha256,
    manifest: { ...item.manifest, version: enhanceVersion, enhancePage: pageVersion },
  }
  checkRelease(release)
  for (const bad of [
    { id: 'x' },
    { version: '1.0.6' },
    { enhancePage: '1.0.7.2' },
    { enhancePage: '1.0.7' },
    { enhancePage: undefined },
    { permissions: { enhance: true, model: true } },
    { permissions: {} },
  ]) {
    assert.throws(() =>
      checkRelease({ ...release, manifest: { ...release.manifest, ...bad } } as Installed)
    )
  }
  assert.throws(() => checkRelease({ ...release, sha256: '0'.repeat(64) }))
  assert.throws(() =>
    checkRelease({ ...release, source: 'https://example.org/' + enhanceId + '.plugin.js' })
  )
})

test('standalone Workers build uses a pinned page, rechecks cache and keeps the plugin local', async (t) => {
  const { enhanceAssets } = await import('../scripts/enhanceAssets.ts')
  const { pageDigest, pageFile } = await import('../src/services/enhance/versions.ts')
  const { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const { tmpdir } = await import('node:os')
  const temp = mkdtempSync(join(tmpdir(), 'harness-workers-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const root = join(temp, 'host')
  const page = 'static/enhance/' + pageFile
  const previous = 'static/enhance/page-1.0.7.json'
  const entry = 'static/market/plugins/' + enhanceId + '.plugin.js'
  const fixtures = await enhanceAssets(process.cwd(), true)
  const base =
    'https://raw.githubusercontent.com/XinYiGou-DevTeam/haohanyh-community-market/c4d2bd2f38b141d44513a9ea6f0660a557392e80/'
  const pageUrl = base + enhanceId + '/dist/' + pageFile
  const previousUrl = base + enhanceId + '/dist/page-1.0.7.json'
  const entryUrl = base + 'plugins/' + enhanceId + '.plugin.js'
  const requests: string[] = []
  const responses = [
    new Response('missing', { status: 404 }),
    new Response('modified'),
    new Response(fixtures.get(page)),
    new Response(fixtures.get(previous)),
    new Response('wrong entry'),
    new Response(fixtures.get(entry)),
  ]
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push(url)
    assert.equal(init.redirect, 'error')
    assert.equal(init.credentials, 'omit')
    assert.ok(init.signal)
    return responses.shift()
  })
  const build = (local = false) => enhanceAssets(root, local, '')
  const cache = join(root, 'build', 'enhance', pageDigest)
  await assert.rejects(build(), /Cannot load reviewed/)
  await assert.rejects(build(), /Cannot load reviewed/)
  assert.equal(existsSync(cache), false)
  const expected = new Map([
    [page, fixtures.get(page)],
    [previous, fixtures.get(previous)],
  ])
  assert.deepEqual(await build(), expected)
  assert.deepEqual(await build(), expected)
  assert.deepEqual(requests, [pageUrl, pageUrl, pageUrl, previousUrl])
  await assert.rejects(build(true), /Cannot load reviewed/)
  assert.deepEqual(await build(true), fixtures)
  assert.deepEqual(requests.slice(4), [entryUrl, entryUrl])
  writeFileSync(cache, 'modified')
  await assert.rejects(build(), /Cannot load reviewed/)
  const market = join(temp, 'haohanyh-community-market')
  await assert.rejects(enhanceAssets(root, false, market), /Cannot load reviewed/)
  const dist = join(market, enhanceId, 'dist')
  mkdirSync(dist, { recursive: true })
  writeFileSync(join(dist, pageFile), 'modified')
  await assert.rejects(build(), /Cannot load reviewed/)
  writeFileSync(join(dist, pageFile), fixtures.get(page)!)
  await assert.rejects(build(), /Cannot load reviewed/)
  writeFileSync(join(dist, 'page-1.0.7.json'), fixtures.get(previous)!)
  assert.deepEqual(await build(), expected)
  assert.equal(requests.length, 6)
})

test('page API rejects undeclared methods, stale sequence, unknown fields, wrong capability and oversized input', async () => {
  const { parseCall, checkResult, limits } = await import('../src/services/enhance/pageApi.ts')
  const request = { id: 1, api: '1.0.0', method: 'config.patch', params: { logging: true } }
  assert.deepEqual(parseCall(request, 1, () => true).params, { logging: true })
  for (const bad of [
    { method: 'db.read' },
    { method: '__proto__' },
    { method: 'fetch' },
    { api: '1.0.1' },
    { unknown: true },
    { id: 0 },
    { params: { logging: 'false' } },
    { params: { db: 'chat-demo' } },
    { method: 'browser.patch', params: { token: 'no' } },
    { method: 'assistant.settings', params: { command: 'x' } },
    { method: 'session.rename', params: { id: 'demo', title: 'bypass' } },
    { method: 'skill.save', params: { text: 'x'.repeat(1048577), source: 'test' } },
  ]) {
    assert.throws(() => parseCall({ ...request, ...bad }, 1, () => true))
  }
  for (const [method, params] of [
    ['browser.patch', { tasks: [] }],
    ['session.turns', { id: 'one' }],
    ['assistant.settings', {}],
    ['mcp.call', { name: 'test', input: '{}', session: 's' }],
    ['model.review', { session: 's', kind: 'automation', system: '', prompt: '' }],
  ] as const) {
    assert.throws(() => parseCall({ ...request, method, params }, 1, (k) => k === 'base'))
  }
  assert.throws(() => checkResult('a'.repeat(limits.output)))
})

test('nested storage metadata stays private and request pagination keeps identical timestamps', async () => {
  const { browserData, usagePage } = await import('../src/services/enhance/pageData.ts')
  const { library } = await import('../src/services/enhance/browser/library.ts')
  const { newScript } = await import('../src/services/enhance/scripts/library.ts')
  const old = {
    ...library(),
    scripts: [
      {
        ...newScript('a', 'x', 'demo'),
        extra: true,
        history: [{ code: 'b', source: 'chat', time: 1, future: 'secret' }],
      },
    ],
  }
  const page = browserData(old)
  assert.equal('extra' in page.scripts![0], false)
  assert.equal('future' in page.scripts![0].history[0], false)
  assert.deepEqual(browserData(page, old), old)
  await grant()
  const db = await pluginDB()
  const tx = db.transaction('requests', 'readwrite')
  for (let i = 0; i < 515; i++) {
    const id = 'pagination' + i
    await tx.store.put(
      {
        id,
        time: 123456,
        model: 'demo',
        kind: 'chat',
        protocol: 'demo',
        images: 0,
        mcp: 0,
        tools: [],
        status: 'done',
        extra: 'private',
      } as UsageRow,
      id
    )
  }
  await tx.done
  const query = { start: 123456, end: 123456 }
  const first = await usagePage(query)
  assert.equal(first.rows.length, 512)
  const last = await usagePage({ ...query, after: first.next })
  assert.equal(last.next, undefined)
  assert.equal(new Set([...first.rows, ...last.rows].map((row) => row.id)).size, 515)
  assert.ok(!('extra' in first.rows[0]))
})

test('stale revision and future schema stop writes while extra fields and migration marker survive', async () => {
  const db = await pluginDB()
  await grant()
  const marker = await db.get('enhance', 'historyBefore')
  const data = (await db.get('enhance', 'config')) as object
  await db.put('enhance', { ...data, custom: 7 }, 'config')
  assert.ok(await change({ logging: true }))
  const saved = (await db.get('enhance', 'config')) as { custom: number }
  assert.equal(saved.custom, 7)
  await db.put('enhance', state().access!.revision! + 1, 'revision')
  assert.equal(await change({ logging: false }), false)
  assert.deepEqual(await db.get('enhance', 'config'), saved)
  await grant()
  assert.equal(await db.get('enhance', 'historyBefore'), marker)
  await db.put('enhance', 2, 'schemaVersion')
  assert.equal(await change({ logging: false }), false)
  assert.deepEqual(await db.get('enhance', 'config'), saved)
  assert.equal(await db.get('enhance', 'schemaVersion'), 2)
})
