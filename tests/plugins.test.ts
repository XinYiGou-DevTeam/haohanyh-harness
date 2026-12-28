import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  bindCatalog,
  candidates,
  fitPlugins,
  replayable,
  type Binding,
} from '../src/services/plugins/catalog.js'
import { validateSchema, validInput, size } from '../src/services/plugins/schema.js'
import { toolDefinitions, executeTool } from '../src/services/tools/registry.js'
import { runToolRound } from '../src/services/tools/loop.js'
import { buildRequestTurns } from '../src/services/chat/reply.js'
import type { AssistantMessage } from '../src/services/chat/types.js'
const inputSchema = {
  type: 'object',
  properties: { n: { type: 'integer', minimum: 1 } },
  required: ['n'],
}
const definition = { name: 'add_one', description: 'add', inputSchema }
const ref = { name: 'Math', id: 'math', version: '1', source: 'file', sha256: 'a'.repeat(64) }
const call = { type: 'tool_use' as const, id: 'c', name: definition.name, input: { n: 3 } }
const binding: Binding = {
  ref,
  definition,
  requiresWorkspace: false,
  current: () => true,
  facts: { name: definition.name, grants: [] },
  run: async () => ({ text: '汉😀'.repeat(20000) }),
}
const context = {
  scope: { sessionId: 's', messageId: 'm', usage: { calls: 0 }, publishUsage() {} },
  permission: 'full' as const,
  signal: new AbortController().signal,
  bindings: [binding],
  declared: toolDefinitions(false, [binding]),
}
test('plugin schema, workspace gating, request budget and stale dispatch', async () => {
  validateSchema(inputSchema)
  assert.equal(validInput(inputSchema, call.input), true)
  for (const bad of [{}, { n: 0 }, { n: 1.5 }, { n: 1, path: 'a' }]) {
    assert.equal(validInput(inputSchema, bad), false)
  }
  for (const bad of [
    { ...inputSchema, oneOf: [] },
    { ...inputSchema, required: ['x'] },
    { ...inputSchema, properties: { x: { type: 'file' } } },
  ]) {
    assert.throws(() => validateSchema(bad))
  }
  bindCatalog(() => [binding, { ...binding, requiresWorkspace: true }])
  assert.deepEqual(candidates(false, true), [])
  assert.deepEqual(candidates(true, false), [binding])
  bindCatalog(() => [])
  assert.deepEqual(
    fitPlugins([binding], 100, (items) => ({ prompt: { limit: 120 - items.length * 21 } })).omitted,
    ['add_one']
  )
  for (const ctx of [
    { ...context, declared: [] },
    { ...context, bindings: [{ ...binding, current: () => false }] },
  ]) {
    assert.equal((await executeTool(call, ctx)).status, 'failed')
  }
  const done = await executeTool(call, context)
  assert.equal(done.status, 'done')
  assert.ok(size(done.content) <= 51200)
  assert.ok(!done.content.includes('�'))
})
test('mixed workspace and pure plugin pairs project separately, without card or source metadata', async () => {
  let reply = {
    id: 'm',
    role: 'assistant',
    status: 'done',
    prefix: true,
    blocks: [call, { ...call, id: 'd' }],
  } as AssistantMessage
  const bindings = [
    {
      ...binding,
      run: async (c, ctx, touch) => {
        if (c.id === 'd') {
          touch()
        }
        return {
          text: c.id === 'd' ? 'sensitive' : 'plain',
          card: { width: 100, height: 100 },
          data: { secret: 1 },
        }
      },
    },
  ] as Binding[]
  await runToolRound(
    reply,
    0,
    { ...context, bindings, scope: { ...context.scope, workspaceId: 'a' } },
    (r) => {
      reply = r
    }
  )
  for (const ws of ['a', 'b', undefined]) {
    const turns = buildRequestTurns(
      [],
      { role: 'user', id: 'u', createdAt: 1, files: [], content: 'query' },
      reply,
      false,
      undefined,
      undefined,
      true,
      'openai',
      undefined,
      (r, b) => replayable(r, b, ws)
    )
    const text = JSON.stringify(turns.current)
    assert.match(text, /plain/)
    assert.doesNotMatch(text, /secret|sha256|Math/)
    assert.equal(text.includes('sensitive'), ws === 'a')
    assert.equal((text.match(/tool_result/g) ?? []).length, ws === 'a' ? 2 : 1)
  }
})

import { fitResults, estimateTokens, prepareChatContext } from '../src/services/chat/context.js'
test('narrow budgets keep all live tool pairs, with whole Unicode characters', async () => {
  let schema: object = { type: 'string' }
  for (let i = 0; i < 5; i++) {
    schema = { type: 'array', items: schema }
  }
  assert.throws(() => validateSchema({ type: 'object', properties: { x: schema } }))
  const calls = Array.from({ length: 8 }, (_, i) => ({ ...call, id: 'c' + i }))
  const reply = {
    id: 'm',
    role: 'assistant',
    status: 'done',
    prefix: true,
    blocks: [
      ...calls,
      ...calls.map((c) => ({
        type: 'tool_result',
        tool_use_id: c.id,
        status: 'done',
        content: '😀文'.repeat(4000),
      })),
    ],
  } as AssistantMessage
  const turns = buildRequestTurns(
    [],
    { role: 'user', id: 'u', createdAt: 1, files: [], content: 'query' },
    reply,
    false
  )
  const limit = 1950
  const ctx = await prepareChatContext(turns, {
    limit,
    outputBudget: 512,
    signal: new AbortController().signal,
  })
  for (const result of [ctx.messages, fitResults(turns.current, limit)]) {
    const text = JSON.stringify(result)
    assert.ok(estimateTokens(result) <= limit)
    assert.match(text, /query/)
    assert.doesNotMatch(text, /\\ud[89abdef]/i)
    for (const name of ['tool_result', 'tool_use']) {
      assert.equal(text.split('"type":"' + name + '"').length, 9)
    }
  }
})
test('folder-bound plugin summaries cannot supply observations to a new folder or a detached session', async () => {
  const user = (i: number) => ({
    role: 'user' as const,
    id: 'u' + i,
    files: [],
    content: 'question ' + i,
    createdAt: i,
  })
  const history = Array.from({ length: 11 }, (_, i) => [
    user(i),
    {
      role: 'assistant',
      id: 'a' + i,
      createdAt: i,
      prefix: false,
      status: 'done',
      blocks: [{ type: 'text', text: 'public-' + i + ' ' + 'a'.repeat(450) }],
    } as AssistantMessage,
  ]).flat()
  const reply = history[1] as AssistantMessage
  reply.blocks.unshift(call, {
    type: 'tool_result',
    tool_use_id: 'c',
    status: 'done',
    content: 'folder-only',
    origin: 'plugin',
    observation: 'workspace',
    workspaceId: 'a',
    plugin: { ...ref, callId: 'c', sessionId: 'session', messageId: reply.id, data: 'card-only' },
  })
  const turns = (id?: string) =>
    buildRequestTurns(
      history,
      user(12),
      undefined,
      false,
      undefined,
      undefined,
      true,
      'openai',
      undefined,
      (r, b) => replayable(r, b, id, 'session')
    )
  const options = { limit: 2200, outputBudget: 1024, signal: new AbortController().signal }
  let inputText = ''
  const prior = await prepareChatContext(turns('a'), {
    ...options,
    toolWorkspaceId: 'a',
    summarize: async ({ transcript }) => {
      inputText = transcript
      return 'summary-a'
    },
  })
  assert.match(inputText, /folder-only/)
  assert.doesNotMatch(inputText, /card-only/)
  assert.equal(prior.memory?.toolWorkspaceId, 'a')
  for (const id of [undefined, 'b']) {
    const rebuilt = await prepareChatContext(turns(id), {
      ...options,
      previous: prior.memory,
      toolWorkspaceId: id,
      summarize: async ({ transcript }) => {
        inputText = transcript
        return 'new summary'
      },
    })
    assert.match(inputText, /public-0/)
    assert.equal(rebuilt.memory?.text, 'new summary')
    const local = await prepareChatContext(turns(id), {
      ...options,
      previous: prior.memory,
      toolWorkspaceId: id,
      localOnly: true,
    })
    assert.doesNotMatch(
      JSON.stringify([rebuilt, local, inputText]),
      /folder-only|card-only|summary-a/
    )
  }
})

test('request declaration limits apply in stable order across plugins', () => {
  const entries = Array.from({ length: 65 }, (_, i) => ({
    ...binding,
    definition: { ...definition, name: 'item_' + i },
  }))
  const unlimited = () => ({ prompt: { limit: 100000 } })
  const result = fitPlugins(entries, 0, unlimited)
  assert.equal(result.bindings.length, 64)
  assert.deepEqual(result.omitted, ['item_64'])
  for (const entry of entries) {
    entry.definition.description = 'x'.repeat(1024)
  }
  const limited = fitPlugins(entries, 0, unlimited)
  const bytes = (items: Binding[]) =>
    items.reduce((n, b) => n + size(JSON.stringify(b.definition)), 0)
  assert.ok(bytes(limited.bindings) <= 65536)
  assert.ok(bytes(entries.slice(0, limited.bindings.length + 1)) > 65536)
  assert.deepEqual(limited.bindings, entries.slice(0, limited.bindings.length))
})
test('same reply cannot replay settled calls, stopped calls retain their original binding', async () => {
  let count = 0
  const ctx = {
    ...context,
    bindings: [
      {
        ...binding,
        run: async () => {
          count++
          return { text: 'ok' }
        },
      },
    ],
  }
  let reply = {
    id: 'm',
    role: 'assistant',
    status: 'streaming',
    prefix: true,
    blocks: [call],
  } as AssistantMessage
  const publish = (r: AssistantMessage) => {
    reply = r
  }
  assert.equal(await runToolRound(reply, 0, ctx, publish), 'continue')
  const start = reply.blocks.length
  assert.equal(
    await runToolRound({ ...reply, blocks: [...reply.blocks, call] }, start, ctx, publish),
    'invalid'
  )
  assert.equal(count, 1)
  const controller = new AbortController()
  controller.abort()
  const previous = reply.blocks.length
  assert.equal(
    await runToolRound(
      { ...reply, blocks: [...reply.blocks, { ...call, id: 'stopped' }] },
      previous,
      { ...ctx, signal: controller.signal },
      publish
    ),
    'stopped'
  )
  const last = reply.blocks.at(-1)
  assert.ok(
    last?.type === 'tool_result' && last.status === 'stopped' && last.plugin?.sha256 === ref.sha256
  )
  assert.equal(count, 1)
})
