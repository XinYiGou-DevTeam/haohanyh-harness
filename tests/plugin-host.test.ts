import 'fake-indexeddb/auto'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { digest } from '../src/services/plugins/network.js'
import { releaseInfo } from '../src/services/plugins/releaseInfo.js'
import { availableUpdate, compareVersions, meetsMinimum } from '../src/services/plugins/version.js'
import { marketName, marketIndex, readIndex } from '../src/services/plugins/indexList.js'
import assert from 'node:assert/strict'
import { validateManifest, configFor, pluginResult } from '../src/services/plugins/contract.js'
import { storage, type Installed } from '../src/services/plugins/db.js'
import { publicUrl, pluginFetch, script, limitedBytes } from '../src/services/plugins/network.js'
import { fileOperation, allowedPath } from '../src/services/plugins/files.js'
import { PluginDenied } from '../src/services/tools/registry.js'
const raw = {
  id: 'test',
  name: 'A',
  version: '1.0',
  description: 'test',
  renderPage: true,
  renderCard: false,
  permissions: { files: 'read' },
  config: [{ type: 'number', key: 'limit', label: 'N', min: 1, max: 10, default: 4 }],
}
const manifest = validateManifest(raw)
const item = { ...raw, source: 'file', sha256: 'test', manifest } as Installed
test('plugin versions compare numeric components, including optional fourth components', () => {
  assert.equal(compareVersions('1.0.10', '1.0.9'), 1)
  assert.equal(compareVersions('1.0.3', '1.0.3.1'), -1)
  assert.equal(compareVersions('1.0.3.0', '1.0.3'), 0)
  assert.equal(compareVersions('1.9007199254740993', '1.9007199254740992'), 1)
  assert.equal(compareVersions('beta', '1.0'), undefined)
  assert.equal(meetsMinimum('1.0.3', '1.0.3'), true)
  assert.equal(meetsMinimum('1.0.3.0', '1.0.3+'), false)
  assert.equal(meetsMinimum('1.0.3.1', '1.0.3+'), true)
  assert.equal(meetsMinimum('1.0.2', '1.0.3'), false)
})
test('a minimum is optional and must permit the published release itself', () => {
  const release = { ...raw, version: '1.0.4' }
  for (const minVersion of ['', '1.0.3+', '1.0.4']) {
    assert.equal(validateManifest({ ...release, minVersion }).minVersion, minVersion)
  }
  for (const minVersion of [null, 1, ' ', '1..3', '1.0.3++', '1.0.4+', '1.0.5', 'v1.0.3']) {
    assert.throws(() => validateManifest({ ...release, minVersion }))
  }
  assert.equal(availableUpdate('1.0.5', 'hash', release), undefined)
  assert.deepEqual(availableUpdate('1.0.3', 'hash'), { sha256: 'hash' })
  assert.deepEqual(availableUpdate('1.0.3', 'hash', release), { sha256: 'hash', version: '1.0.4' })
  for (const minVersion of ['', '1.0.3', '1.0.5', 'oops']) {
    assert.equal(availableUpdate('1.0.3', 'hash', { ...release, minVersion })?.required, undefined)
  }
  const strict = { ...release, minVersion: '1.0.3+' }
  assert.equal(availableUpdate('1.0.3', 'hash', strict)?.required, '1.0.3+')
  assert.equal(availableUpdate('legacy', 'hash', strict)?.required, undefined)
})
test('background checks read one literal registration without executing downloaded code', () => {
  const read = (source: string) => releaseInfo(new TextEncoder().encode(source), 'test')
  const registration =
    "definePlugin({id:'test', 'version':'1.0.4', minVersion:'1.0.3+', renderPage(){}})"
  assert.deepEqual(read("throw Error('never execute');" + registration), {
    version: '1.0.4',
    minVersion: '1.0.3+',
  })
  for (const source of [
    '//' + registration,
    'function nested(){' + registration + '}',
    registration + ';' + registration,
    registration.replace('test', 'other'),
    registration.replace("'1.0.3+'", 'minimum()'),
    registration.replace('renderPage(){}', "version:'2'"),
    registration.replace('renderPage(){}', '...other'),
    registration.replace('renderPage(){}', "[key]:'2'"),
  ]) {
    assert.equal(read(source), undefined)
  }
})
test('strict manifest, reserved names, config migration, display fallback', () => {
  for (const patch of [
    { id: 'Bad' },
    { renderPage: false },
    { extra: 1 },
    { config: [...raw.config, ...raw.config] },
    { permissions: { network: ['*'] } },
    { permissions: { model: 1 } },
    {
      tools: [
        { name: 'web_search', description: 'ok', inputSchema: { type: 'object', properties: {} } },
      ],
    },
  ]) {
    assert.throws(() => validateManifest({ ...raw, ...patch }))
  }
  assert.deepEqual(configFor(manifest, { limit: 11, old: 'x' }), { limit: 4 })
  for (const card of [
    { width: 100, height: -1 },
    { width: 2049, height: 12 },
    { width: 100, height: 80, src: 'x' },
  ]) {
    assert.deepEqual(pluginResult({ text: 'ok', card }, true), { text: 'ok' })
  }
  assert.deepEqual(
    pluginResult({ text: 'ok', card: { width: 88, height: 50 }, data: 'x'.repeat(131072) }, true),
    { text: 'ok' }
  )
})
test('transactional private quota across folders, origin isolation and overwrite', async () => {
  await storage(item, 'a', 'x', { value: 'x'.repeat(1048573) })
  await assert.rejects(storage(item, 'b', 'x', { value: 0 }))
  assert.equal(await storage(item, 'b', 'x'), null)
  assert.equal(await storage({ ...item, sha256: 'z' }, 'a', 'x'), null)
  await storage(item, 'a', 'x', { value: 'a' })
  await storage(item, 'b', 'x', { value: 'b' })
  assert.equal(await storage(item, 'a', 'x'), 'a')
  assert.equal(await storage(item, 'b', 'x'), 'b')
})
test('approved HTTPS only, credentialless bounded text fetch and direct link exception', async (t) => {
  for (const bad of [
    'https://[::1]/',
    'http://a.test',
    'https://localhost',
    'https://user:pass@a.test',
    'https://127.1',
    'https://0xa000001',
    'https://192.168.1.1',
    'https://foo.local',
    'https://host.test/#',
  ]) {
    assert.throws(() => publicUrl(bad))
  }
  assert.equal(publicUrl('http://127.0.0.1:8000/plugin.js', true).port, '8000')
  for (const bad of ['http://127.1/plugin.js', 'http://localhost/plugin.js']) {
    assert.throws(() => publicUrl(bad, true))
  }
  assert.throws(() => script(new Uint8Array(524289)))
  assert.throws(() => script(new TextEncoder().encode('<html>')))
  await assert.rejects(limitedBytes(new Response('1234'), 3))
  const call = (url: string, opts = {}) =>
    pluginFetch(['https://foo.test'], url, opts, new AbortController().signal)
  await assert.rejects(call('https://foo.test:44'))
  await assert.rejects(call('https://foo.test', { headers: { Authorization: 'bad' } }))
  const old = fetch
  t.after(() => {
    globalThis.fetch = old
  })
  globalThis.fetch = async (_, opts) => {
    assert.equal(opts?.credentials, 'omit')
    assert.equal(opts?.redirect, 'error')
    return new Response('ok', { headers: { secret: 'private' } })
  }
  const data = await call('https://foo.test/a')
  assert.equal(data.text, 'ok')
  assert.doesNotMatch(JSON.stringify(data), /private/)
})
test('plugin file operations check path, reject before writing, recheck permission and paginate', async () => {
  const values = new Map([['a', '😀'.repeat(20000) + '\nend']])
  let valid = true
  const ctx = {
    signal: new AbortController().signal,
    verify: async () => valid,
    permission: 'ask' as const,
    confirm: async () => false,
    fs: {
      async *list() {
        for (const name of ['.env', 'a']) {
          yield { name, type: 'file' as const, size: 1 }
        }
      },
      async read([p]: string[]) {
        return new Blob([values.get(p)!])
      },
      async write([p]: string[], v: string | Blob) {
        values.set(p, String(v))
      },
    },
  }
  const run = (method: string, args: unknown[], access: 'read' | 'read-write' = 'read') =>
    fileOperation(method, args, access, ctx, () => {})
  for (const path of ['.GiT', 'id_rsa', '.env.X', '.SsH', 'a.pem', 'credentials.json']) {
    assert.equal(allowedPath([path]), false)
  }
  for (const path of ['../b', '/x', '.ENV', 'a/.aws/x']) {
    await assert.rejects(run('readFile', [path]))
  }
  assert.equal((await run('listDir', ['.'])).entries.length, 1)
  const first = await run('readFile', ['a'])
  const second = await run('readFile', ['a', first.next])
  assert.equal(first.text + second.text, values.get('a'))
  await assert.rejects(run('writeFile', ['b', 'body']))
  await assert.rejects(run('writeFile', ['b', 'body'], 'read-write'), PluginDenied)
  ctx.confirm = async () => {
    valid = false
    return true
  }
  await assert.rejects(run('writeFile', ['b', 'body'], 'read-write'))
  assert.equal(values.has('b'), false)
})

import { acceptsHandshake, receiveMessage } from '../src/services/plugins/rpc.js'
test('only a dedicated port and live IDs can settle a message once', () => {
  const target = {} as Window,
    token = 'instance'
  const event = {
    source: target,
    origin: 'null',
    ports: [{}],
    data: { instance: token },
  } as unknown as MessageEvent
  assert.ok(acceptsHandshake(event, target, token))
  for (const extra of [
    { source: {} },
    { origin: 'https://other.test' },
    { data: { instance: 'old' } },
    { ports: [] },
  ]) {
    assert.equal(acceptsHandshake({ ...event, ...extra } as MessageEvent, target, token), false)
  }
  const pending = new Map([[1, {}]]),
    call = { method: 'readFile', params: ['a'], id: 1 },
    reply = { id: 1, result: 'ok' }
  assert.equal(receiveMessage(call, 1, pending).kind, 'request')
  for (const bad of [
    call,
    { ...call, id: 3 },
    { ...call, id: 2, method: 'unknown' },
    { ...reply, id: 2 },
    { ...reply, error: 'x' },
    { id: 0, result: null },
  ]) {
    assert.throws(() => receiveMessage(bad, 2, pending))
  }
  assert.equal(receiveMessage(reply, 2, pending).kind, 'response')
  pending.delete(1)
  assert.throws(() => receiveMessage(reply, 2, pending))
  assert.throws(() => receiveMessage({ id: 1, error: 'late' }, 2, pending))
})

test('manifest and host payload limits include their exact boundaries', async () => {
  const tool = {
    name: 'sample',
    description: 'ok',
    inputSchema: { type: 'object', properties: {} },
  }
  const tools = Array.from({ length: 16 }, (_, i) => ({ ...tool, name: 'sample' + i }))
  assert.equal(validateManifest({ ...raw, tools }).tools.length, 16)
  for (const patch of [
    { tools: [...tools, tool] },
    { tools: [tool, tool] },
    { permissions: { network: Array.from({ length: 17 }, (_, i) => 'https://t' + i + '.test') } },
    { config: Array.from({ length: 33 }, (_, i) => ({ ...raw.config[0], key: 'n' + i })) },
  ]) {
    assert.throws(() => validateManifest({ ...raw, ...patch }))
  }
  assert.equal(script(new TextEncoder().encode('x'.repeat(524288))).length, 524288)
  assert.equal((await limitedBytes(new Response('x'.repeat(524288)), 524288)).length, 524288)
  await assert.rejects(limitedBytes(new Response('x'.repeat(524289)), 524288))
  await assert.rejects(
    pluginFetch(
      ['https://foo.test'],
      'https://foo.test',
      { method: 'POST', body: 'x'.repeat(65537) },
      new AbortController().signal
    )
  )
})

test('sample index identifies each actual JS file and the SHA-256 of its UTF-8 bytes', async () => {
  const dir = new URL('../examples/plugins/', import.meta.url)
  const index = JSON.parse(await readFile(new URL('index.json', dir), 'utf8'))
  assert.equal(index.name, marketName)
  assert.deepEqual(index.plugins.map((p) => p.id).sort(), [
    'file-insights',
    'line-counter',
    'plugin-demo',
    'text-stats',
  ])
  for (const entry of index.plugins) {
    const file = entry.id + '.plugin.js'
    assert.equal(entry.source, new URL('plugins/' + file, marketIndex).href)
    const bytes = await readFile(new URL(file, dir))
    assert.equal(await digest(new Uint8Array(bytes)), entry.sha256)
    assert.equal(releaseInfo(bytes, entry.id)?.version, entry.version)
    const source = script(bytes)
    for (const key of ['id', 'version', 'name', 'description']) {
      assert.ok(source.includes(key + ": '" + entry[key] + "'"))
    }
  }
})

test('official catalog requires the expected market, repository scripts and checksums', async (t) => {
  const index = JSON.parse(
    await readFile(new URL('../examples/plugins/index.json', import.meta.url), 'utf8')
  )
  const signal = new AbortController().signal
  t.mock.method(globalThis, 'fetch', async () => Response.json(index))
  assert.deepEqual(await readIndex(marketIndex, signal), index.plugins)
  const entry = index.plugins[0]
  index.name = 'other'
  await assert.rejects(readIndex(marketIndex, signal))
  index.name = marketName
  entry.source = 'https://other.example/text-stats.plugin.js'
  await assert.rejects(readIndex(marketIndex, signal))
  entry.source = new URL('plugins/' + entry.id + '.plugin.js', marketIndex).href
  delete entry.sha256
  await assert.rejects(readIndex(marketIndex, signal))
  assert.deepEqual(await readIndex('https://other.example/index.json', signal), index.plugins)
})
