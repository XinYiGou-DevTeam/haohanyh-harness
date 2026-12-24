import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AssistantMessage, UserMessage } from '../src/services/chat/types.js'
import type { ToolUseBlock } from '../src/services/api/types.js'
import type { WorkspaceFileSystem, Entry } from '../src/services/workspace/fileSystem.js'
const storage = new Map<string, string>()
Object.assign(globalThis, {
  __API_ORIGIN__: 'https://example.invalid',
  __LOCAL_GATEWAY__: false,
  location: { protocol: 'file:' },
  localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) },
  sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
})
const { relativePath } = await import('../src/services/workspace/fileSystem.js')
const { fileTimestamp } = await import('../src/utils/format.js')
const { saveWorkspaceImage } = await import('../src/services/images/workspace.js')
const { executeTool, permissionFor, tools } = await import('../src/services/tools/registry.js')
const { runToolRound } = await import('../src/services/tools/loop.js')
const { settleReply, toRequestMessages } = await import('../src/services/chat/reply.js')
const { buildChatCompletionBody } = await import('../src/services/api/openai.js')
const { alternateBody } = await import('../src/services/api/alternate.js')

class MemoryFS implements WorkspaceFileSystem {
  files = new Map<string, string>()
  dirs = new Set([''])
  entries = new Map<string, Entry[]>()
  async *list(path: string[]) {
    for (const item of this.entries.get(path.join('/')) ?? []) {
      yield item
    }
  }
  async read(path: string[]) {
    const key = path.join('/')
    if (!this.files.has(key)) {
      throw new Error('Missing file ' + key)
    }
    return new Blob([this.files.get(key)!], { type: 'text/plain' })
  }
  async write(path: string[], content: string) {
    for (let i = 1; i < path.length; i++) {
      this.dirs.add(path.slice(0, i).join('/'))
    }
    if (this.dirs.has(path.join('/'))) {
      throw new Error('Path is a directory')
    }
    this.files.set(path.join('/'), content)
  }
  add(path: string, content: string) {
    const parts = path.split('/')
    this.files.set(path, content)
    for (let i = 1; i < parts.length; i++) {
      this.dirs.add(parts.slice(0, i).join('/'))
    }
    const parent = parts.slice(0, -1).join('/')
    const list = this.entries.get(parent) ?? []
    list.push({ name: parts.at(-1)!, type: 'file', size: new TextEncoder().encode(content).length })
    this.entries.set(parent, list)
  }
}
class ImageMemoryFS implements WorkspaceFileSystem {
  blobs = new Map<string, Blob | string>()
  async *list() {}
  async read(path: string[]) {
    const blob = this.blobs.get(path.join('/'))
    if (!blob) throw new Error('Missing file ' + path.join('/'))
    return typeof blob === 'string' ? new Blob([blob], { type: 'text/plain' }) : blob
  }
  async write(path: string[], content: string | Blob) {
    this.blobs.set(path.join('/'), content)
  }
}
const context = (
  fs: MemoryFS,
  permission: 'ask' | 'full' = 'ask',
  signal = new AbortController().signal,
  confirm?: (call: ToolUseBlock) => Promise<boolean>
) => ({ fs, permission, signal, confirm })
const call = (name: string, id = 'call', input: unknown = {}): ToolUseBlock => ({ type: 'tool_use', id, name, input })
const execute = (
  fs: MemoryFS,
  value: ToolUseBlock,
  permission: 'ask' | 'full' = 'ask',
  confirm?: (call: ToolUseBlock) => Promise<boolean>
) => executeTool(value, context(fs, permission, new AbortController().signal, confirm))

test('generated image bytes save under a timestamped workspace output path', async () => {
  const asset = {
    id: '12345678-aaaa-bbbb-cccc-dddddddddddd',
    dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
    mimeType: 'image/png',
    prompt: 'test image',
    model: 'image-fixture',
    parameters: { n: 1, size: 'auto', quality: 'high', outputFormat: 'png' },
    createdAt: new Date(2026, 11, 23, 13, 9, 7, 42).getTime(),
    persisted: false,
  }
  const fs = new ImageMemoryFS()
  let current: ImageMemoryFS | undefined = fs
  const workspace = () => current
  const signal = new AbortController().signal
  const saved = await saveWorkspaceImage(asset, workspace, signal)
  assert.equal(saved, 'out/image/' + fileTimestamp(new Date(asset.createdAt)) + '_' + asset.id + '.png')
  const blob = await fs.read(saved!.split('/'), signal)
  assert.deepEqual([...new Uint8Array(await blob.arrayBuffer()).slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10])
  current = undefined
  assert.equal(await saveWorkspaceImage(asset, workspace, signal), null)
  current = { ...fs, write: async () => { throw new Error('Write denied') } }
  assert.equal(await saveWorkspaceImage(asset, workspace, signal), null)
  assert.equal(await saveWorkspaceImage({ ...asset, dataUrl: 'https://example.invalid/image.png' }, () => fs, signal), null)
})

test('workspace image saving can include a same-basename prompt text file', async () => {
  const asset = {
    id: '12345678-aaaa-bbbb-cccc-dddddddddddd',
    dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
    mimeType: 'image/png',
    prompt: 'a quiet harbor at dawn',
    model: 'image-fixture',
    parameters: { n: 1, size: 'auto', quality: 'high', outputFormat: 'png' },
    createdAt: new Date(2026, 11, 23, 13, 9, 7, 42).getTime(),
    persisted: false,
  }
  const fs = new ImageMemoryFS()
  const path = await saveWorkspaceImage(asset, () => fs, new AbortController().signal, true)
  assert.ok(path?.endsWith('.png'))
  assert.equal(fs.blobs.get(path!.replace(/\.png$/, '.txt')), asset.prompt)
})

test('image generation saves every returned image to its session workspace', async (t) => {
  const { useSettings } = await import('../src/services/settings.js')
  const { generateAndStoreImages, useImageStore } = await import('../src/services/images/store.js')
  const originalFetch = globalThis.fetch
  const originalSettings = useSettings.getState()
  const originalImages = useImageStore.getState()
  t.after(() => {
    globalThis.fetch = originalFetch
    useSettings.setState(originalSettings, true)
    useImageStore.setState(originalImages, true)
  })
  const fs = new ImageMemoryFS()
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB'
  useSettings.setState((state) => ({
    ...state,
    customProxy: false,
    deploymentProxy: false,
    imageWorkspaceSaveMode: 'silent',
    imagePromptSaveMode: 'silent',
  }))
  globalThis.fetch = async (input, init) => String(input).startsWith('data:')
    ? originalFetch(input, init)
    : Response.json({ data: [{ b64_json: png }, { b64_json: png }] })
  const assets = await generateAndStoreImages('two test pictures', undefined, undefined, undefined, {
    baseUrl: 'https://images.example.test/v1', apiKey: 'fixture', model: 'image-fixture',
    n: 2, size: 'auto', quality: 'high', outputFormat: 'png',
  }, { sessionId: 'session-fixture', messageId: 'message-fixture', workspace: () => fs })
  assert.equal(assets.length, 2)
  const paths = assets.map((item) => item.workspacePath)
  assert.ok(paths.every((path) => path?.startsWith('out/image/') && path.endsWith('.png')))
  assert.notEqual(paths[0], paths[1])
  for (const path of paths) {
    const blob = await fs.read(path!.split('/'), new AbortController().signal)
    assert.equal(Buffer.from(await blob.arrayBuffer()).toString('base64'), png)
    const promptFile = await fs.read(
      path!.replace(/\.png$/, '.txt').split('/'),
      new AbortController().signal
    )
    assert.equal(await promptFile.text(), 'two test pictures')
  }
  const savedFileCount = fs.blobs.size
  useSettings.setState((state) => ({ ...state, imageWorkspaceSaveMode: 'disabled' }))
  await generateAndStoreImages('do not save this picture', undefined, undefined, undefined, {
    baseUrl: 'https://images.example.test/v1', apiKey: 'fixture', model: 'image-fixture',
    n: 1, size: 'auto', quality: 'high', outputFormat: 'png',
  }, { sessionId: 'session-fixture', messageId: 'message-disabled-fixture', workspace: () => fs })
  assert.equal(fs.blobs.size, savedFileCount)
})

test('relative workspace paths reject absolute, traversal, empty and platform-specific separators', () => {
  assert.deepEqual(relativePath('src/app.ts'), ['src', 'app.ts'])
  assert.deepEqual(relativePath('.', true), [])
  for (const value of ['', '  ', '/etc/passwd', '../secret', 'a/../b', 'a\\b', 'C:/secret', 'a//b']) {
    assert.throws(() => relativePath(value))
  }
  assert.throws(() => relativePath('.', false))
})

test('all four built-in tools use the file-system interface and exact edits', async () => {
  const fs = new MemoryFS()
  fs.add('docs/readme.txt', 'one\ntwo\nthree')
  fs.entries.set('', [{ name: 'docs', type: 'directory', size: null }])
  fs.entries.set('docs', [{ name: 'readme.txt', type: 'file', size: 13 }])
  const listing = await execute(fs, call('list_dir', 'l', { path: '.', recursive: true }))
  assert.equal(listing.status, 'done')
  assert.match(listing.content, /docs\/readme\.txt/)
  const read = await execute(fs, call('read_file', 'r', { path: 'docs/readme.txt', offset: 1, limit: 1 }))
  assert.ok(read.content.startsWith('two\n'))
  const write = await execute(fs, call('write_file', 'w', { path: 'nested/new/file.txt', content: 'hello' }), 'full')
  assert.equal(write.status, 'done')
  assert.equal(fs.files.get('nested/new/file.txt'), 'hello')
  const edit = await execute(fs, call('edit_file', 'e', { path: 'docs/readme.txt', oldText: 'two', newText: '$&' }), 'full')
  assert.equal(edit.status, 'done')
  assert.equal(fs.files.get('docs/readme.txt'), 'one\n$&\nthree')
  assert.match((await execute(fs, call('edit_file', 'missing', { path: 'docs/readme.txt', oldText: 'absent', newText: 'x' }), 'full')).content, /not found|未找到/i)
  fs.add('docs/repeated.txt', 'same and same')
  assert.match((await execute(fs, call('edit_file', 'repeat', { path: 'docs/repeated.txt', oldText: 'same', newText: 'x' }), 'full')).content, /more than one|多次/i)
  fs.files.set('docs/binary.bin', 'binary\0data')
  assert.match((await execute(fs, call('read_file', 'b', { path: 'docs/binary.bin' }))).content, /non-UTF-8|二进制/)
  assert.equal(tools.length, 4)
})

test('list and read results paginate within the 50 KiB text cap', async () => {
  const fs = new MemoryFS()
  fs.entries.set('', Array.from({ length: 700 }, (_, i) => ({ name: 'file-' + i + '.txt', type: 'file' as const, size: 1 })))
  const listing = await execute(fs, call('list_dir', 'l', { path: '.' }))
  assert.ok(new TextEncoder().encode(listing.content).length <= 50 * 1024)
  assert.match(listing.content, /offset=\d+/)
  assert.match((await execute(fs, call('list_dir', 'l2', { path: '.', offset: 500 }))).content, /file-500/)
  fs.files.set('long.txt', 'x'.repeat(80 * 1024))
  const read = await execute(fs, call('read_file', 'r', { path: 'long.txt' }))
  assert.ok(new TextEncoder().encode(read.content).length <= 50 * 1024)
  assert.match(read.content, /column=\d+/)
  fs.files.set('many.txt', Array.from({ length: 2500 }, (_, i) => String(i)).join('\n'))
  const lines = await execute(fs, call('read_file', 'many', { path: 'many.txt' }))
  assert.equal(lines.content.split('\n').filter(line => /^\d+$/.test(line)).length, 2000)
  const tail = await execute(fs, call('read_file', 'tail', { path: 'many.txt', offset: 2000 }))
  assert.equal(tail.content.split('\n').filter(line => /^\d+$/.test(line)).length, 500)
  fs.files.set('split.txt', 'x'.repeat(70 * 1024) + '\nsecond\nthird')
  assert.match((await execute(fs, call('read_file', 'split', { path: 'split.txt', offset: 1, limit: 1 }))).content, /^second\n/)
  fs.files.set('unicode.txt', '😀'.repeat(30_000))
  const unicode = await execute(fs, call('read_file', 'unicode', { path: 'unicode.txt' }))
  assert.ok(new TextEncoder().encode(unicode.content).length <= 50 * 1024)
})

test('permission mode asks before writes and a rejection leaves data untouched', async () => {
  const fs = new MemoryFS()
  assert.equal(permissionFor('ask', { readOnly: true }), 'allow')
  assert.equal(permissionFor('ask', { readOnly: false }), 'ask')
  assert.equal(permissionFor('full', { readOnly: false }), 'allow')
  const denied = await execute(fs, call('write_file', 'w', { path: 'a.txt', content: 'change' }), 'ask', async () => false)
  assert.equal(denied.status, 'rejected')
  assert.equal(denied.content, '用户拒绝了这次修改')
  assert.equal(fs.files.has('a.txt'), false)
  assert.equal((await execute(fs, call('write_file', 'w2', { path: 'a.txt', content: 'change' }), 'full')).status, 'done')
})

test('tool loop executes more than 50 calls and records a result for every call in one reply', async () => {
  const fs = new MemoryFS()
  const calls = Array.from({ length: 51 }, (_, i) => ({ ...call('list_dir', 'id-' + i, { path: '.' }), step: i + 1 }))
  let reply: AssistantMessage = { id: 'a', role: 'assistant', createdAt: 2, model: 'test', prefix: true, status: 'streaming', stopReason: 'tool_use', blocks: calls }
  let updates = 0
  const outcome = await runToolRound(reply, 0, context(fs, 'full'), next => { reply = next; updates++ })
  assert.equal(outcome, 'continue')
  assert.equal(reply.blocks.filter(b => b.type === 'tool_result').length, 51)
  assert.equal(reply.blocks.filter(b => b.type === 'tool_result' && b.status === 'done').length, 51)
  assert.equal(reply.blocks.filter(b => b.type === 'tool_result' && b.status === 'failed').length, 0)
  assert.equal(updates, 51)
})

test('malformed tool calls still receive failed results', async () => {
  const fs = new MemoryFS()
  let reply: AssistantMessage = { id: 'bad', role: 'assistant', createdAt: 2, model: 'test', prefix: true, status: 'streaming', stopReason: 'tool_use', blocks: [
    { type: 'tool_use', id: 'broken', name: 'read_file', input: null, partialJson: '{' },
  ] }
  const outcome = await runToolRound(reply, 0, context(fs, 'full'), next => { reply = next })
  assert.equal(outcome, 'invalid')
  assert.deepEqual(reply.blocks.at(-1), { type: 'tool_result', tool_use_id: 'broken', status: 'failed', content: '工具名称或参数无效，请检查后重试。' })
})

test('stopping before execution pairs every pending call with a stopped result', async () => {
  const fs = new MemoryFS()
  const controller = new AbortController()
  controller.abort()
  let reply: AssistantMessage = {
    id: 'stopped', role: 'assistant', createdAt: 2, model: 'test', prefix: true,
    status: 'streaming', stopReason: 'tool_use', blocks: [
      call('list_dir', 's1', { path: '.' }), call('read_file', 's2', { path: 'a.txt' }),
    ],
  }
  const outcome = await runToolRound(reply, 0, context(fs, 'full', controller.signal), next => { reply = next })
  assert.equal(outcome, 'stopped')
  assert.deepEqual(reply.blocks.slice(-2).map((block) => block.type === 'tool_result' ? [block.tool_use_id, block.status] : null), [['s1', 'stopped'], ['s2', 'stopped']])
})

test('stopping or failing a stream pairs tool calls that never reached execution', () => {
  const pending: AssistantMessage = {
    id: 'pending', role: 'assistant', createdAt: 2, model: 'test', prefix: true,
    status: 'streaming', stopReason: 'tool_use', blocks: [
      call('write_file', 'never-ran', { path: 'a.txt', content: 'change' }),
    ],
  }
  for (const [status, expected] of [['stopped', 'stopped'], ['error', 'failed']] as const) {
    const settled = settleReply(pending, status, 3)
    assert.deepEqual(
      settled.blocks.filter(block => block.type === 'tool_result').map(block => block.type === 'tool_result' ? [block.tool_use_id, block.status] : null),
      [['never-ran', expected]]
    )
    assert.ok(toRequestMessages([], { id: 'question', role: 'user', content: 'test', files: [], createdAt: 1 }, settled).every(message =>
      message.role !== 'assistant' || message.content.every(block => block.type !== 'tool_use') ||
      (message.content.filter(block => block.type === 'tool_use').every(callBlock =>
        settled.blocks.some(block => block.type === 'tool_result' && block.tool_use_id === callBlock.id))))
    )
  }
})

test('tool history is returned as paired calls and results for native and OpenAI protocols', () => {
  const first = call('read_file', 'c1', { path: 'a.txt' })
  const second = call('list_dir', 'c2', { path: '.' })
  const user: UserMessage = { id: 'u', role: 'user', content: 'inspect', files: [], createdAt: 1 }
  const answer: AssistantMessage = { id: 'a', role: 'assistant', createdAt: 2, model: 'test', prefix: false, status: 'done', stopReason: 'end_turn', blocks: [
    { type: 'text', text: 'Before' }, first, second,
    { type: 'tool_result', tool_use_id: 'c1', content: 'contents', status: 'done' },
    { type: 'tool_result', tool_use_id: 'c2', content: 'listing', status: 'done' },
    { type: 'text', text: 'After' },
  ] }
  const next: UserMessage = { id: 'u2', role: 'user', content: 'next', files: [], createdAt: 3 }
  const messages = toRequestMessages([user, answer], next)
  const calls = messages.flatMap(m => m.role === 'assistant' ? m.content.filter(b => b.type === 'tool_use').map(b => b.id) : [])
  const results = messages.flatMap(m => m.role === 'user' && Array.isArray(m.content) ? m.content.filter(b => b.type === 'tool_result').map(b => b.tool_use_id) : [])
  assert.deepEqual(calls, ['c1', 'c2'])
  assert.deepEqual(results, ['c1', 'c2'])
  assert.equal(messages.at(-1)?.role, 'user')
  assert.equal(messages.filter(m => m.role === 'assistant').length, 2)
  const chat = buildChatCompletionBody({ model: 'm', messages: [{ role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.txt"}' } }] }, { role: 'tool', tool_call_id: 'c1', content: 'contents' }], tools: [{ name: 'read_file', description: 'read', inputSchema: { type: 'object' } }] })
  assert.equal((chat.messages[0].tool_calls?.[0] as { id: string }).id, 'c1')
  assert.equal(chat.messages[1].tool_call_id, 'c1')
  const responses = alternateBody({ model: 'm', protocol: 'responses', messages: [{ role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.txt"}' } }] }, { role: 'tool', tool_call_id: 'c1', content: 'contents' }] })
  assert.deepEqual((responses.input as { type: string; call_id: string }[]).map(item => [item.type, item.call_id]), [['function_call', 'c1'], ['function_call_output', 'c1']])
  const gemini = alternateBody({ model: 'm', protocol: 'gemini', messages: [{ role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.txt"}' }, thoughtSignature: 'sig' }] }, { role: 'tool', tool_call_id: 'c1', content: 'contents' }] })
  const contents = gemini.contents as { role: string; parts: Record<string, unknown>[] }[]
  assert.equal((contents[0].parts[0].functionCall as { id: string }).id, 'c1')
  assert.equal(contents[0].role, 'model')
  assert.equal((contents[1].parts[0].functionResponse as { id: string }).id, 'c1')
  const unsupported = toRequestMessages([], next, answer, false, undefined, undefined, false)
  assert.ok(unsupported.every(m => m.role !== 'assistant' || m.content.every(b => b.type !== 'tool_use')))
})
