// Each list has one fixed expiry. Tombstones live as long as the corresponding installs.
const ttl = 180 * 86400
const rates = new Map()
const encoder = new TextEncoder()
const hex = /^[a-f0-9]{64}$/
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
function allowed(key) {
  const minute = Math.floor(Date.now() / 60000)
  const prev = rates.get(key)
  if (!prev || prev.minute !== minute) {
    if (rates.size >= 4096) {
      rates.delete(rates.keys().next().value)
    }
    rates.set(key, { minute, count: 1 })
    return true
  }
  return ++prev.count <= 120
}
async function sha(value) {
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(value))
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
}
function fields(value, names) {
  return (
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).every((k) => names.includes(k))
  )
}
function valid(op) {
  if (
    !fields(op, [
      'id',
      'source',
      'opId',
      'device',
      'clock',
      'generation',
      'action',
      ...(op?.action === 'install' ? ['version', 'sha256'] : []),
      ...(op?.action === 'remove' ? [] : ['enabled']),
    ])
  ) {
    return false
  }
  if (
    !['install', 'toggle', 'remove'].includes(op.action) ||
    ![op.opId, op.device, op.generation].every((x) => typeof x === 'string' && uuid.test(x)) ||
    !Number.isSafeInteger(op.clock) ||
    op.clock < 1 ||
    op.clock > 1e12
  ) {
    return false
  }
  if (op.action !== 'remove' && typeof op.enabled !== 'boolean') {
    return false
  }
  if (
    op.action === 'install' &&
    !(
      typeof op.version === 'string' &&
      /^[\w.-]{1,48}$/.test(op.version.replaceAll('+', '-')) &&
      /^[a-z0-9]/i.test(op.version) &&
      typeof op.sha256 === 'string' &&
      hex.test(op.sha256)
    )
  ) {
    return false
  }
  if (
    typeof op.id !== 'string' ||
    !/^[a-z0-9][a-z0-9-]{0,63}$/.test(op.id) ||
    typeof op.source !== 'string' ||
    op.source.length > 2048
  ) {
    return false
  }
  let u
  try {
    u = new URL(op.source)
  } catch {
    return false
  }
  const host = u.hostname.replace(/\.$/, '')
  return (
    u.protocol === 'https:' &&
    u.href === op.source &&
    !u.username &&
    !u.password &&
    !/[?#]/.test(op.source) &&
    /\.js$/i.test(u.pathname) &&
    !/\/_hm\//i.test(u.pathname) &&
    host.includes('.') &&
    !/(?:^|\.)(?:localhost|local|internal|lan|home|arpa|localdomain)$|^(?:0|10|127|169\.254|192\.(?:168|0)|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])|198\.(?:18|19)|2(?:2[4-9]|[3-5]\d))\./i.test(
      host
    )
  )
}
async function bodyOf(request) {
  const reader = request.body?.getReader()
  if (!reader) {
    return null
  }
  let length = 0
  const buffer = new Uint8Array(65536)
  for (;;) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    if (length + value.length > buffer.length) {
      void reader.cancel()
      return 'large'
    }
    buffer.set(value, length)
    length += value.length
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length)))
}
export async function pluginSync(request, env, url) {
  const origin = request.headers.get('Origin'),
    app = env.PLUGIN_APP_ORIGIN ?? 'https://chat.567890123.xyz'
  const headers = new Headers({ Vary: 'Origin', 'Cache-Control': 'no-store' })
  const respond = (status, data = {}) => Response.json(data, { status, headers })
  const action = url.pathname.slice('/_hm/plugin-sync/'.length)
  if (
    url.protocol !== 'https:' ||
    url.search ||
    !origin ||
    origin === 'null' ||
    !(origin === 'http://127.0.0.1:8091' || (app.startsWith('https://') && origin === app))
  ) {
    return respond(403)
  }
  headers.set('Access-Control-Allow-Origin', origin)
  if (!['create', 'pull', 'push', 'revoke'].includes(action)) {
    return respond(404)
  }
  if (request.method === 'OPTIONS') {
    if (request.headers.get('Access-Control-Request-Method') !== 'POST') {
      return respond(405)
    }
    headers.set('Access-Control-Allow-Methods', 'POST')
    headers.set('Access-Control-Allow-Headers', 'Content-Type, X-Plugin-Code')
    return new Response(null, { status: 204, headers })
  }
  if (request.method !== 'POST') {
    return respond(405)
  }
  const kv = env.PLUGIN_SYNC_KV
  if (!kv) {
    return respond(503, { error: 'sync_unavailable' })
  }
  if (
    request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json'
  ) {
    return respond(415)
  }
  const code = request.headers.get('X-Plugin-Code')
  if (!code || !hex.test(code)) {
    return respond(401)
  }
  const key = 'p:' + (await sha('hm-plugin-list-v1:' + code)) + ':'
  if (!allowed('ip:' + (request.headers.get('CF-Connecting-IP') ?? key)) || !allowed(key)) {
    return respond(429)
  }
  let data
  try {
    data = await bodyOf(request)
  } catch {
    return respond(400)
  }
  if (data === 'large') {
    return respond(413)
  }
  if (!fields(data, action === 'push' ? ['ops'] : action === 'pull' ? ['cursor'] : [])) {
    return respond(400)
  }
  try {
    const revoked = await kv.get(key + 'revoked')
    if (revoked) {
      return respond(action === 'revoke' ? 200 : 401)
    }
    const now = Math.floor(Date.now() / 1000)
    const expiry = Number(await kv.get(key + 'list'))
    if (action === 'create') {
      if (!expiry) {
        await kv.put(key + 'list', String(now + ttl), { expiration: now + ttl })
      }
      return respond(200, { expires: expiry || now + ttl })
    }
    if (!expiry || expiry <= now + 60) {
      return respond(401)
    }
    const prefix = key + 'op:'
    if (action === 'revoke') {
      await kv.put(key + 'revoked', '1', { expiration: expiry })
      return respond(200)
    }
    if (action === 'push') {
      if (
        !Array.isArray(data.ops) ||
        !data.ops.length ||
        data.ops.length > 20 ||
        !data.ops.every(valid) ||
        new Set(data.ops.map((op) => op.opId)).size !== data.ops.length
      ) {
        return respond(400)
      }
      for (const op of data.ops) {
        const name = prefix + op.opId,
          encoded = JSON.stringify(op)
        const old = await kv.get(name)
        if (old && old !== encoded) {
          return respond(409)
        }
        if (!old) {
          await kv.put(name, encoded, { expiration: expiry })
        }
      }
      return respond(200)
    }
    if ('cursor' in data && (typeof data.cursor !== 'string' || data.cursor.length > 2048)) {
      return respond(400)
    }
    const page = await kv.list({ prefix, limit: 20, cursor: data.cursor })
    const values = await Promise.all(page.keys.map(({ name }) => kv.get(name)))
    return respond(200, {
      ops: values.filter(Boolean).map((value) => JSON.parse(value)),
      cursor: page.list_complete ? undefined : page.cursor,
      expires: expiry,
    })
  } catch {
    return respond(503, { error: 'sync_unavailable' })
  }
}
