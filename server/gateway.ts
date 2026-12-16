import { existsSync, readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { providerBaseUrl } from '../src/services/api/providerUrl.js'

import { readProfiles, revision, type Profile } from './profiles.js'
export { readProfiles } from './profiles.js'

const envPath = fileURLToPath(new URL('../.env', import.meta.url))
const configuredProfiles = () =>
  readProfiles(existsSync(envPath) ? readFileSync(envPath, 'utf8') : '', process.env)

function allowedOperation(method: string | undefined, path: string) {
  return (
    (method === 'GET' && path === '/models') ||
    (method === 'POST' &&
      ([
        '/chat/completions', '/responses', '/messages', '/images/generations', '/images/edits', '/files',
      ].includes(path) || /^\/models\/[\w.%-]+:streamGenerateContent\?alt=sse$/.test(path))) ||
    (method === 'DELETE' && /^\/files\/[\w-]+$/.test(path))
  )
}

function customTarget(req: IncomingMessage, path: string) {
  const allowed = allowedOperation(req.method, path)
  const base = req.headers['x-haohanyh-base']
  if (!allowed || typeof base !== 'string') {return}
  const auth = ['authorization', 'x-api-key', 'x-goog-api-key'].filter((name) => req.headers[name])
  const name = auth[0]
  const value = req.headers[name]
  if (auth.length !== 1 || typeof value !== 'string') {return}
  const key = name === 'authorization' ? /^Bearer (.+)$/i.exec(value)?.[1] : value
  if (!key || key === '@local') {return}
  try {
    const url = providerBaseUrl(base)
    return { url: url.href.replace(/\/+$/, '') + path, headers: new Headers({ [name]: value }), key }
  } catch {
    return
  }
}

function safeProfile({ id, name, baseUrl, protocol, visionModels, previousRevision }: Profile) {
  return { id, name, baseUrl, protocol, visionModels, previousRevision }
}

// Remove credential echoes even when a value is split across response chunks.
function redact(key: string) {
  let tail = ''
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      const data = (tail + chunk.toString('latin1')).replaceAll(key, '[redacted]')
      let n = Math.min(data.length, key.length - 1)
      while (n > 0 && !data.endsWith(key.slice(0, n))) {n--}
      tail = data.slice(data.length - n)
      callback(null, Buffer.from(data.slice(0, data.length - n), 'latin1'))
    },
    flush(callback) {
      callback(null, Buffer.from(tail, 'latin1'))
    },
  })
}

export const createGateway = (profiles = configuredProfiles()) =>
  async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const route = req.url ?? ''
    if (!route.startsWith('/_hm/')) {return void next()}
    const { host, origin } = req.headers
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.removeHeader('Access-Control-Allow-Origin')
    const fail = (status: number, message: string) => {
      if (res.headersSent) {return void res.destroy()}
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: { message } }))
    }
    if (
      !host ||
      !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) ||
      (origin && origin !== 'http://' + host) ||
      req.headers['x-haohanyh'] !== '1' ||
      (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')
    ) {return void fail(403, '仅供本机同源使用')}
    if (route === '/_hm/profiles' && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json')
      res.setHeader('X-Haohanyh-Proxy', '1')
      res.setHeader('X-Profile-Revisions', JSON.stringify(Object.fromEntries(profiles.map((p) => [p.id, revision(p)]))))
      return void res.end(JSON.stringify(profiles.map(safeProfile)))
    }
    let target
    const custom = route.startsWith('/_hm/custom/')
    if (custom) {
      target = customTarget(req, route.slice('/_hm/custom'.length))
      if (!target) {return void fail(400, '请检查自定义提供商的 API 地址、密钥和接口。')}
    } else {
      const match = /^\/_hm\/([a-z0-9_-]+)\/v1(\/.+)$/.exec(route)
      const profile = profiles.find((p) => p.id === match?.[1])
      const path = match?.[2] ?? ''
      const imageStatus = req.method === 'GET' && /^\/images\/(?:generations|edits)\/[\w-]+$/.test(path)
      if (
        !profile ||
        !(allowedOperation(req.method, path) || imageStatus) ||
        (path.startsWith('/files') && profile.protocol !== 'anthropic') ||
        (path.startsWith('/models/') && profile.protocol !== 'gemini')
      ) {return void fail(404, '该连接或接口不可用')}
      if (req.headers['x-profile-revision'] !== revision(profile)) {
        return void fail(409, '本机连接已变更，请刷新页面。Reload to update the local connection.')
      }
      const headers = new Headers()
      if (profile.protocol === 'anthropic') {
        headers.set('x-api-key', profile.key)
        headers.set('anthropic-version', '2023-06-01')
      } else if (profile.protocol === 'gemini') {
        headers.set('x-goog-api-key', profile.key)
      } else {
        headers.set('authorization', 'Bearer ' + profile.key)
      }
      target = {
        url: profile.baseUrl.replace(/\/+$/, '') + path,
        key: profile.key,
        headers,
      }
    }
    const { headers, key, url } = target
    const abort = new AbortController()
    res.once('close', () => abort.abort())
    try {
      for (const name of ['content-type', 'content-length', 'idempotency-key', 'anthropic-version', 'anthropic-beta', 'accept']) {
        const value = req.headers[name]
        if (typeof value === 'string' && !headers.has(name)) {headers.set(name, value)}
      }
      const options: RequestInit & { duplex?: 'half' } = {
        method: req.method,
        headers,
        redirect: 'error',
        signal: AbortSignal.any([abort.signal, AbortSignal.timeout(370000)]),
        ...(req.method === 'POST' ? { body: Readable.toWeb(req) as ReadableStream<Uint8Array>, duplex: 'half' as const } : {}),
      }
      const response = await fetch(url, options)
      res.statusCode = response.status
      res.setHeader('Content-Type', /^text\/event-stream\b/i.test(response.headers.get('content-type') ?? '') ? 'text/event-stream' : 'application/json')
      for (const name of ['retry-after', 'x-oho-replay']) {
        const value = response.headers.get(name)
        if (value) {res.setHeader(name, value.replaceAll(key, '[redacted]'))}
      }
      if (!response.body) {return void res.end()}
      await pipeline(Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]), redact(key), res)
    } catch {
      if (!abort.signal.aborted) {fail(502, custom ? '本机服务无法连接提供商，请检查 API 地址和网络。' : '本机提供商连接中断，请检查网络或稍后重试。')}
    }
  }
