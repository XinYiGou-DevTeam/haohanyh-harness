import { test } from 'node:test'
import assert from 'node:assert/strict'
import 'fake-indexeddb/auto'
import worker from '../worker.js'
import {
  exportList,
  parseList,
  importList,
  clearPending,
  putPending,
  rejectPending,
  visiblePending,
  validateOp,
  fold,
} from '../src/services/plugins/list.js'
import { pluginDB, transaction } from '../src/services/plugins/db.js'

const app = 'https://chat.567890123.xyz',
  local = 'http://127.0.0.1:8091'
test('static assets and deployment-specific CORS are independent of sync availability', async () => {
  const env = {
    PLUGIN_APP_ORIGIN: 'https://host.test',
    ASSETS: { fetch: async (req: Request) => new Response(new URL(req.url).pathname) },
  }
  const preflight = (origin: string) =>
    worker.fetch(
      new Request('https://host.test/_hm/plugin-sync/pull', {
        method: 'OPTIONS',
        headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' },
      }),
      env
    )
  assert.equal((await preflight(app)).status, 403)
  for (const origin of [local, env.PLUGIN_APP_ORIGIN]) {
    assert.equal((await preflight(origin)).status, 204)
  }
  assert.equal(
    await (await worker.fetch(new Request('https://host.test/static/image.png'), env)).text(),
    '/static/image.png'
  )
  assert.equal(
    (await worker.fetch(new Request('https://host.test/_hm/profiles'), env)).headers.get(
      'X-Haohanyh-Proxy-Mode'
    ),
    'deployment'
  )
})
const sample = {
  source: 'https://public.test/a.js',
  version: '1.0.0',
  sha256: 'c'.repeat(64),
  id: 'alpha',
  enabled: true,
}
const next = () => crypto.randomUUID()
const install = {
  ...sample,
  action: 'install' as const,
  device: next(),
  clock: 1,
  generation: next(),
  opId: next(),
}
const op = (action: 'remove' | 'toggle', clock: number) => ({
  id: install.id,
  source: install.source,
  device: next(),
  clock,
  opId: next(),
  generation: install.generation,
  action,
  ...(action === 'toggle' ? { enabled: false } : {}),
})
class KV {
  data = new Map<string, string>()
  lag = new Set<string>()
  puts = 0
  async get(k: string) {
    return this.lag.has(k) ? null : (this.data.get(k) ?? null)
  }
  async put(k: string, v: string, options: { expiration: number }) {
    assert.ok(options.expiration > Date.now() / 1000)
    this.puts++
    this.data.set(k, v)
  }
  async list({ prefix, cursor, limit }: { prefix: string; cursor?: string; limit: number }) {
    const all = [...this.data.keys()].filter((k) => k.startsWith(prefix) && !this.lag.has(k)).sort()
    const i = Number(cursor ?? 0)
    return {
      keys: all.slice(i, i + limit).map((name) => ({ name })),
      cursor: String(i + limit),
      list_complete: i + limit >= all.length,
    }
  }
}
function client(kv?: KV) {
  const secret = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex')
  const send = (
    path: string,
    data: unknown = {},
    origin = local,
    method = 'POST',
    code = secret,
    mime = 'application/json'
  ) =>
    worker.fetch(
      new Request(app + '/_hm/plugin-sync/' + path, {
        method,
        headers: {
          ...(origin ? { Origin: origin } : {}),
          'X-Plugin-Code': code,
          'Content-Type': mime,
          'Access-Control-Request-Method': 'POST',
        },
        body:
          method === 'POST' ? (typeof data === 'string' ? data : JSON.stringify(data)) : undefined,
      }),
      { PLUGIN_SYNC_KV: kv }
    )
  return { send, secret }
}
test('Worker route restricts origins, methods, actual bytes, shape, preflight, auth and quota', async () => {
  const kv = new KV(),
    { send, secret } = client(kv)
  for (const origin of [
    '',
    'null',
    'https://other.test',
    'http://localhost:8091',
    'http://127.0.0.1:8092',
  ]) {
    assert.equal((await send('create', {}, origin)).status, 403)
  }
  for (const origin of [local, app]) {
    const response = await send('pull', {}, origin, 'OPTIONS')
    assert.equal(response.status, 204)
    assert.equal(response.headers.get('Vary'), 'Origin')
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin)
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
  }
  assert.equal((await client().send('pull')).status, 503)
  assert.equal((await send('pull', {}, app, 'GET')).status, 405)
  assert.equal((await send('pull', {}, app, 'POST', secret, 'text/plain')).status, 415)
  assert.equal((await send('pull')).status, 401)
  assert.equal(kv.puts, 0)
  assert.equal((await send('create', ' '.repeat(65535) + '{}')).status, 413)
  assert.equal((await send('create', ' '.repeat(65534) + '{}')).status, 200)
  assert.equal((await send('pull', {}, app, 'POST', 'incorrect')).status, 401)
  for (const op of [
    { ...install, source: 'https://host.test/p.js?token=x' },
    { ...install, enabled: 0 },
    { ...install, config: {} },
    { ...install, device: 'wrong' },
  ]) {
    assert.equal((await send('push', { ops: [op] })).status, 400)
  }
  assert.equal((await send('push', { ops: Array(21).fill(install) })).status, 400)
  for (let i = 0; i < 125; i++) {
    await send('pull')
  }
  assert.equal((await send('pull')).status, 429)
  assert.ok(!JSON.stringify([...kv.data]).includes(secret))
})
test('real Worker with delayed KV visibility, idempotent retry, paging, tombstones and revocation', async () => {
  const kv = new KV(),
    { send } = client(kv)
  const start = Math.floor(Date.now() / 1000)
  const { expires } = await (await send('create')).json()
  assert.ok(
    expires >= start + 180 * 86400 && expires <= Math.floor(Date.now() / 1000) + 180 * 86400
  )
  assert.equal((await (await send('create')).json()).expires, expires)
  const ops = Array.from({ length: 20 }, (_, i) => ({ ...install, id: 'test-' + i, opId: next() }))
  for (let i = 0; i < 2; i++) {
    assert.equal((await send('push', { ops })).status, 200)
  }
  assert.equal(kv.puts, 21)
  assert.equal((await send('push', { ops: [{ ...ops[0], enabled: false }] })).status, 409)
  const remove = op('remove', 2),
    toggle = op('toggle', 3)
  await send('push', { ops: [toggle, remove, install] })
  const key = [...kv.data.keys()].find((k) => k.endsWith(remove.opId))!
  kv.lag.add(key)
  async function pull() {
    let cursor,
      all = []
    do {
      const page = await (await send('pull', { cursor })).json()
      all.push(...page.ops)
      cursor = page.cursor
    } while (cursor)
    return all
  }
  const first = await pull()
  assert.equal(first.length, 22)
  kv.lag.clear()
  const second = await pull()
  assert.equal(second.length, 23)
  const id = JSON.stringify([install.id, install.source])
  const result = fold([...second.reverse(), ...first])
  assert.equal(result.heads.size, 21)
  assert.ok(result.removed.has(id + install.generation))
  const reinstall = { ...install, clock: 4, opId: next(), generation: next() }
  assert.equal(fold([reinstall, ...second]).heads.get(id)?.generation, reinstall.generation)
  await send('revoke')
  const rev = [...kv.data.keys()].find((k) => k.endsWith('revoked'))!
  kv.lag.add(rev)
  assert.equal((await send('pull')).status, 200)
  kv.lag.clear()
  assert.equal((await send('pull')).status, 401)
  assert.equal((await send('create')).status, 401)
})
test('concurrent device toggles have a deterministic order independent of arrival and duplication', () => {
  const a = { ...op('toggle', 3), device: 'aaaaaaaa-0000-4000-8000-000000000000', enabled: false }
  const b = { ...op('toggle', 3), device: 'bbbbbbbb-0000-4000-8000-000000000000', enabled: true }
  const old = { ...op('toggle', 2), device: b.device, enabled: false }
  const key = JSON.stringify([install.id, install.source])
  for (const ops of [
    [install, a, b, old],
    [b, old, a, install, a],
  ]) {
    assert.equal(fold(ops).heads.get(key)?.enabled, true)
    assert.ok(fold([...ops, op('remove', 2)]).removed.has(key + install.generation))
  }
})

test('list parsing and pending import are bounded, private and idempotent', async () => {
  const text = exportList([
    { ...sample, private: true },
    { ...sample, source: 'file' },
    { ...sample, source: sample.source + '?key=private' },
  ])
  assert.doesNotMatch(text, /private|file/)
  const entries = parseList(text)
  assert.deepEqual(entries, [sample])
  validateOp(install)
  for (const wrong of [
    { ...sample, source: 'http://127.0.0.1/a.js' },
    { ...sample, private: true },
    { ...sample, sha256: 'bad' },
  ]) {
    assert.throws(() =>
      parseList(JSON.stringify({ format: 'haohanyh-plugins', version: 1, plugins: [wrong] }))
    )
  }
  const db = await pluginDB()
  await importList(entries)
  const before = await db.getAll('pending')
  await importList(entries)
  assert.deepEqual(await db.getAll('pending'), before)
  assert.equal(await db.count('installed'), 0)
  assert.equal(await db.count('code'), 0)
})

test('unpairing removes only its own reviews and restores matching independent imports', async () => {
  const db = await pluginDB()
  const common = { ...sample, id: 'independent', source: 'https://public.test/independent.js' }
  const a = { ...common, pairing: next(), generation: next() }
  const b = { ...a, pairing: next(), enabled: false }
  const visible = async (pairing?: string) =>
    visiblePending(await db.getAll('pending'), pairing).filter((item) => item.id === common.id)
  await importList([common])
  const [local] = await visible()
  assert.equal(local.imported, true)
  await transaction(async (tx) => {
    await putPending(tx, a)
    await putPending(tx, b)
  })
  assert.deepEqual(await visible(a.pairing), [a])
  assert.deepEqual(await visible(b.pairing), [b])
  await rejectPending(a)
  assert.equal((await visible(a.pairing))[0].rejected, true)
  await transaction((tx) => clearPending(tx, a.pairing))
  assert.deepEqual(await visible(a.pairing), [local])
  assert.deepEqual(await visible(b.pairing), [b])
  assert.deepEqual(await visible(), [local])
  const changed = { ...b, version: '2.0', sha256: 'd'.repeat(64) }
  await transaction((tx) => putPending(tx, changed))
  await rejectPending(b)
  const entries = await visible(b.pairing)
  assert.equal(entries.length, 2)
  assert.ok(entries.every((item) => !item.rejected))
  assert.doesNotMatch(exportList(entries), /pairing|generation|rejected|imported/)
})
