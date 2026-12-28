import { pluginSync } from './plugin-sync-worker.js'

const API_KEY_HEADERS = ['authorization', 'x-api-key', 'x-goog-api-key']
const ALLOWED_POSTS = new Set([
  '/chat/completions', '/responses', '/messages', '/images/generations', '/images/edits', '/files',
])

function allowedOperation(method, path, search) {
  return (
    (method === 'GET' && path === '/models' && !search) ||
    (method === 'POST' && ALLOWED_POSTS.has(path) && !search) ||
    (method === 'POST' && /^\/models\/[\w.%-]+:streamGenerateContent$/.test(path) && search === '?alt=sse') ||
    (method === 'DELETE' && /^\/files\/[\w-]+$/.test(path) && !search) ||
    (method === 'GET' && /^\/images\/(?:generations|edits)\/[\w-]+$/.test(path) && !search)
  )
}

function credential(request) {
  const present = API_KEY_HEADERS.filter((name) => request.headers.has(name))
  if (present.length !== 1) {return undefined}
  const name = present[0]
  const value = request.headers.get(name)?.trim()
  if (!value || (name === 'authorization' && !/^Bearer\s+\S+/i.test(value))) {return undefined}
  return { name, value }
}

function redactStream(body, secret) {
  if (!body || !secret) {return body}
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  let pending = ''
  const keep = Math.max(0, secret.length - 1)
  return body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      pending += decoder.decode(chunk, { stream: true })
      let split = Math.max(0, pending.length - keep)
      for (let start = Math.max(0, split - secret.length + 1); start < split; start++) {
        const suffix = pending.slice(start, Math.min(pending.length, start + secret.length))
        if (secret.startsWith(suffix)) {
          split = start
          break
        }
      }
      if (split > 0 && split < pending.length) {
        const previous = pending.charCodeAt(split - 1)
        const next = pending.charCodeAt(split)
        if (previous >= 0xd800 && previous <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {split--}
      }
      if (split > 0) {
        controller.enqueue(encoder.encode(pending.slice(0, split).replaceAll(secret, '[redacted]')))
        pending = pending.slice(split)
      }
    },
    flush(controller) {
      pending += decoder.decode()
      if (pending) {controller.enqueue(encoder.encode(pending.replaceAll(secret, '[redacted]')))}
    },
  }))
}

function errorResponse(status, message) {
  return Response.json({ error: { message } }, { status, headers: { 'Cache-Control': 'no-store' } })
}

async function proxyDeploymentProvider(request, url) {
  const path = url.pathname.slice('/_hm/custom'.length)
  if (!allowedOperation(request.method, path, url.search)) {
    return errorResponse(404, '该提供商接口不可用')
  }
  if (request.headers.get('X-Haohanyh') !== '1') {
    return errorResponse(403, '请求未授权')
  }
  const origin = request.headers.get('Origin')
  const fetchSite = request.headers.get('Sec-Fetch-Site')?.toLowerCase()
  // Some mobile browsers omit Fetch Metadata headers. Origin and the private
  // request marker still protect this endpoint when those headers are absent.
  if ((origin && origin !== url.origin) || (fetchSite && fetchSite !== 'same-origin')) {
    return errorResponse(403, '仅供同源使用')
  }
  let base
  try {
    base = new URL(request.headers.get('X-Haohanyh-Base') || '')
  } catch {
    return errorResponse(400, '请检查提供商 API 地址')
  }
  const normalizedBase = base.href.replace(/\/+$/, '')
  if (base.protocol !== 'https:' || base.search || base.hash || base.username || base.password) {
    return errorResponse(403, '部署版转发只支持无账号、无参数的 HTTPS 提供商地址')
  }
  const auth = credential(request)
  if (!auth) {return errorResponse(400, '请检查 API Key')}

  const headers = new Headers()
  for (const name of [...API_KEY_HEADERS, 'content-type', 'accept', 'anthropic-version', 'anthropic-beta', 'idempotency-key']) {
    const value = request.headers.get(name)
    if (value) {headers.set(name, value)}
  }
  const secret = auth.name === 'authorization' ? auth.value.replace(/^Bearer\s+/i, '') : auth.value
  const target = normalizedBase + path + url.search
  try {
    const upstream = await fetch(target, {
      method: request.method,
      headers,
      ...(request.method === 'POST' ? { body: request.body } : {}),
      redirect: 'manual',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(370_000)]),
    })
    if (upstream.status >= 300 && upstream.status < 400) {
      return errorResponse(502, '提供商返回了不受支持的重定向')
    }
    const responseHeaders = new Headers({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    for (const name of ['content-type', 'retry-after', 'x-oho-replay']) {
      const value = upstream.headers.get(name)
      if (value) {responseHeaders.set(name, value.replaceAll(secret, '[redacted]'))}
    }
    return new Response(redactStream(upstream.body, secret), {
      status: upstream.status,
      headers: responseHeaders,
    })
  } catch (error) {
    const detail = error instanceof Error
      ? { name: error.name, message: error.message.replaceAll(secret, '[redacted]') }
      : { name: 'UnknownError', message: 'Unknown upstream connection error' }
    // eslint-disable-next-line no-console
    console.error('Deployment upstream request failed', detail)
    return errorResponse(502, '无法连接提供商，请检查网络后重试')
  }
}

// Cloudflare loads the module Worker's fetch handler from its default export.
// eslint-disable-next-line import/no-default-export
export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/_hm/plugin-sync/')) {return pluginSync(request, env, url)}
    if (url.protocol === 'http:') {
      url.protocol = 'https:'
      return Response.redirect(url.href, 308)
    }

    if (url.pathname === '/_hm/profiles' && request.method === 'GET') {
      return Response.json([], {
        headers: {
          'Cache-Control': 'no-store',
          'X-Haohanyh-Proxy': '1',
          'X-Haohanyh-Proxy-Mode': 'deployment',
          'X-Profile-Revisions': '{}',
        },
      })
    }
    if (url.pathname.startsWith('/_hm/custom/')) {
      return proxyDeploymentProvider(request, url)
    }
    return env.ASSETS.fetch(request)
  },
}
