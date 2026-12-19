type EdgeEnvironment = {
  ASSETS: { fetch(request: Request): Promise<Response> }
  ACCESS_TEAM_DOMAIN?: string
  ACCESS_AUD?: string
}

type AccessKey = JsonWebKey & { kid?: string }
type AccessKeySet = { keys: AccessKey[]; expires: number }
type AccessClaims = { iss?: string; aud?: string | string[]; exp?: number; iat?: number; nbf?: number }

const accessKeys = new Map<string, AccessKeySet>()
const json = (status: number, message: string) =>
  Response.json({ error: { message } }, { status, headers: { 'Cache-Control': 'no-store' } })

function allowedOperation(method: string, path: string) {
  const [endpoint, query] = path.split('?', 2)
  return (
    (method === 'GET' && endpoint === '/models') ||
    (method === 'GET' && /^\/images\/(?:generations|edits)\/[\w-]+$/.test(endpoint)) ||
    (method === 'POST' &&
      ([
        '/chat/completions',
        '/responses',
        '/messages',
        '/images/generations',
        '/images/edits',
        '/files',
      ].includes(endpoint) ||
        (/^\/models\/[\w.%-]+:streamGenerateContent$/.test(endpoint) && query === 'alt=sse'))) ||
    (method === 'DELETE' && /^\/files\/[\w-]+$/.test(endpoint))
  )
}

function decodeBase64Url(input: string) {
  const normalized = input.replaceAll('-', '+').replaceAll('_', '/')
  const binary = atob(normalized + '='.repeat((4 - (normalized.length % 4)) % 4))
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}

async function accessJwks(teamDomain: string, fetcher: typeof fetch) {
  const cached = accessKeys.get(teamDomain)
  if (cached && cached.expires > Date.now()) {
    return cached.keys
  }
  const response = await fetcher(`https://${teamDomain}/cdn-cgi/access/certs`, {
    headers: { Accept: 'application/json' },
    redirect: 'error',
  })
  if (!response.ok) {
    throw new Error('Access signing keys unavailable')
  }
  const value = (await response.json()) as { keys?: AccessKey[] }
  if (!Array.isArray(value.keys)) {
    throw new Error('Invalid Access signing keys')
  }
  accessKeys.set(teamDomain, { keys: value.keys, expires: Date.now() + 5 * 60 * 1000 })
  return value.keys
}

async function authorized(request: Request, env: EdgeEnvironment, fetcher: typeof fetch) {
  const teamDomain = env.ACCESS_TEAM_DOMAIN?.trim().toLowerCase()
  const audience = env.ACCESS_AUD?.trim()
  if (!teamDomain || !audience || !/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(teamDomain)) {
    return false
  }
  const token = request.headers.get('Cf-Access-Jwt-Assertion')
  if (!token) {
    return false
  }
  try {
    const parts = token.split('.')
    if (parts.length !== 3) {
      return false
    }
    const header = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0]))) as {
      alg?: string
      kid?: string
    }
    const claims = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1]))) as AccessClaims
    const now = Math.floor(Date.now() / 1000)
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud]
    if (
      header.alg !== 'RS256' ||
      !header.kid ||
      claims.iss !== `https://${teamDomain}` ||
      !audiences.includes(audience) ||
      !claims.exp ||
      claims.exp <= now ||
      (claims.iat !== undefined && claims.iat > now + 60) ||
      (claims.nbf !== undefined && claims.nbf > now + 60)
    ) {
      return false
    }
    let keys = await accessJwks(teamDomain, fetcher)
    let jwk = keys.find((key) => key.kid === header.kid)
    if (!jwk) {
      accessKeys.delete(teamDomain)
      keys = await accessJwks(teamDomain, fetcher)
      jwk = keys.find((key) => key.kid === header.kid)
    }
    if (!jwk) {
      return false
    }
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    )
    return crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      decodeBase64Url(parts[2]),
      new TextEncoder().encode(parts[0] + '.' + parts[1])
    )
  } catch {
    return false
  }
}

function customTarget(request: Request, route: URL) {
  const path = route.pathname.slice('/_hm/custom'.length) + route.search
  if (!allowedOperation(request.method, path)) {
    return
  }
  const base = request.headers.get('X-Haohanyh-Base')
  const credentials = ['authorization', 'x-api-key', 'x-goog-api-key'].filter((name) =>
    request.headers.has(name)
  )
  if (!base || credentials.length !== 1) {
    return
  }
  const keyHeader = credentials[0]
  const credential = request.headers.get(keyHeader)
  const key = keyHeader === 'authorization' ? /^Bearer (.+)$/i.exec(credential ?? '')?.[1] : credential
  if (!credential || !key || key === '@local') {
    return
  }
  try {
    const url = new URL(base)
    const hostname = url.hostname.toLowerCase()
    const ipv4 = hostname.split('.').map(Number)
    const privateIpv4 =
      ipv4.length === 4 &&
      ipv4.every((part) => Number.isInteger(part) && part >= 0 && part <= 255) &&
      (ipv4[0] === 0 ||
        ipv4[0] === 10 ||
        ipv4[0] === 127 ||
        (ipv4[0] === 169 && ipv4[1] === 254) ||
        (ipv4[0] === 172 && ipv4[1] >= 16 && ipv4[1] <= 31) ||
        (ipv4[0] === 192 && ipv4[1] === 168) ||
        (ipv4[0] === 100 && ipv4[1] >= 64 && ipv4[1] <= 127) ||
        ipv4[0] >= 224)
    const ipv6 = hostname.replace(/^\[|\]$/g, '')
    const privateIpv6 =
      ipv6.includes(':') &&
      (ipv6 === '::' || ipv6 === '::1' || /^(fc|fd|fe[89ab])/i.test(ipv6) || ipv6.startsWith('::ffff:'))
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !url.hostname ||
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      privateIpv4 ||
      privateIpv6
    ) {
      return
    }
    url.pathname = url.pathname.replace(/\/+$/, '') + route.pathname.slice('/_hm/custom'.length)
    url.search = route.search
    return { url, keyHeader, credential, key }
  } catch {
    return
  }
}

function redactBody(body: ReadableStream<Uint8Array>, key: string) {
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  let tail = ''
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        const data = (tail + decoder.decode(chunk, { stream: true })).replaceAll(key, '[redacted]')
        let count = Math.min(data.length, key.length - 1)
        while (count > 0 && !data.endsWith(key.slice(0, count))) {
          count--
        }
        tail = data.slice(data.length - count)
        controller.enqueue(encoder.encode(data.slice(0, data.length - count)))
      },
      flush(controller) {
        const data = (tail + decoder.decode()).replaceAll(key, '[redacted]')
        controller.enqueue(encoder.encode(data))
      },
    })
  )
}

async function proxy(request: Request, route: URL, fetcher: typeof fetch) {
  if (request.headers.get('X-Haohanyh') !== '1') {
    return json(400, 'Invalid proxy request')
  }
  const target = customTarget(request, route)
  if (!target) {
    return json(400, 'Check the provider URL, key, and API operation.')
  }
  const headers = new Headers({ [target.keyHeader]: target.credential })
  for (const name of [
    'content-type',
    'idempotency-key',
    'anthropic-version',
    'anthropic-beta',
    'accept',
  ]) {
    const value = request.headers.get(name)
    if (value) {
      headers.set(name, value)
    }
  }
  try {
    const upstream = await fetcher(target.url, {
      method: request.method,
      headers,
      ...(request.method === 'POST' ? { body: request.body } : {}),
      redirect: 'error',
      signal: request.signal,
    })
    const responseHeaders = new Headers({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    const contentType = upstream.headers.get('content-type')
    if (contentType) {
      responseHeaders.set('Content-Type', contentType)
    }
    for (const name of ['retry-after', 'x-oho-replay']) {
      const value = upstream.headers.get(name)
      if (value) {
        responseHeaders.set(name, value.replaceAll(target.key, '[redacted]'))
      }
    }
    let body: ReadableStream<Uint8Array> | null = upstream.body as ReadableStream<Uint8Array> | null
    if (body && /^(application\/(?:[^;]+\+)?json|text\/|application\/x-ndjson)/i.test(contentType ?? '')) {
      body = redactBody(body, target.key)
    }
    return new Response(body, { status: upstream.status, headers: responseHeaders })
  } catch {
    return json(502, 'The provider could not be reached. Check its URL and network.')
  }
}

export async function handleEdgeRequest(
  request: Request,
  env: EdgeEnvironment,
  fetcher: typeof fetch = fetch
) {
  const url = new URL(request.url)
  if (url.protocol === 'http:') {
    url.protocol = 'https:'
    return Response.redirect(url.href, 308)
  }
  if (!url.pathname.startsWith('/_hm/')) {
    return env.ASSETS.fetch(request)
  }
  if (url.pathname === '/_hm/profiles' && request.method === 'GET') {
    return Response.json([], {
      headers: {
        'Cache-Control': 'no-store',
        'X-Haohanyh-Proxy': '1',
        'X-Profile-Revisions': '{}',
      },
    })
  }
  if (!(await authorized(request, env, fetcher))) {
    return new Response(JSON.stringify({ error: { message: 'Sign in to use the API relay.' } }), {
      status: 403,
      headers: {
        'Cache-Control': 'no-store',
        'Content-Type': 'application/json',
        'X-Haohanyh-Access': 'required',
      },
    })
  }
  if (url.pathname === '/_hm/auth' && request.method === 'GET') {
    return Response.redirect(new URL('/', request.url), 303)
  }
  if (url.pathname === '/_hm/custom/auth' && request.method === 'GET') {
    return Response.redirect(new URL('/', request.url), 303)
  }
  if (url.pathname.startsWith('/_hm/custom/')) {
    return proxy(request, url, fetcher)
  }
  return json(404, 'Unknown API relay route')
}
