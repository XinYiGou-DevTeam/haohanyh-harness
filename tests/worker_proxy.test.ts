import assert from 'node:assert/strict'
import { test } from 'node:test'
import worker from '../worker.js'

const origin = 'https://chat.567890123.xyz'
const base = 'https://api.toumingren.xyz/v1'

const request = (path: string, options: RequestInit = {}) =>
  new Request(origin + path, {
    ...options,
    headers: {
      'X-Haohanyh': '1',
      'X-Haohanyh-Base': base,
      Authorization: 'Bearer sk-private-test',
      Origin: origin,
      'Sec-Fetch-Site': 'same-origin',
      ...(options.headers as Record<string, string> | undefined),
    },
  })

test('deployment Worker advertises its endpoint-specific same-origin proxy', async () => {
  const response = await worker.fetch(
    request('/_hm/profiles'),
    { ASSETS: { fetch: async () => new Response('not used') } } as never
  )

  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), [])
  assert.equal(response.headers.get('X-Haohanyh-Proxy'), '1')
  assert.equal(response.headers.get('X-Haohanyh-Proxy-Mode'), 'deployment')
  assert.equal(response.headers.get('Cache-Control'), 'no-store')
})

test('model catalog and streaming requests forward to the fixed endpoint and redact credentials', async (t) => {
  const originalFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = originalFetch })
  const calls: Array<{ url: string; authorization: string | null }> = []
  globalThis.fetch = async (input, init) => {
    calls.push({
      url: String(input),
      authorization: new Headers(init?.headers).get('authorization'),
    })
    if (String(input).endsWith('/models')) {
      return Response.json({ data: [{ id: 'demo-model' }] })
    }
    if (String(input).includes('/images/')) {
      return Response.json({ data: [{ b64_json: 'aW1hZ2U=' }] })
    }
    return new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: sk-private-'))
        controller.enqueue(new TextEncoder().encode('test\n\n'))
        controller.close()
      },
    }), { headers: { 'content-type': 'text/event-stream' } })
  }

  const assets = { fetch: async () => new Response('not used') }
  const models = await worker.fetch(request('/_hm/custom/models'), { ASSETS: assets } as never)
  assert.equal(models.status, 200)
  assert.deepEqual(await models.json(), { data: [{ id: 'demo-model' }] })
  const deepseek = await worker.fetch(request('/_hm/custom/models', {
    headers: { 'X-Haohanyh-Base': 'https://api.deepseek.com/v1' },
  }), { ASSETS: assets } as never)
  assert.equal(deepseek.status, 200)
  assert.deepEqual(await deepseek.json(), { data: [{ id: 'demo-model' }] })
  const stream = await worker.fetch(request('/_hm/custom/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'demo-model', stream: true }),
  }), { ASSETS: assets } as never)
  assert.equal(stream.headers.get('content-type'), 'text/event-stream')
  const content = await stream.text()
  assert.ok(content.includes('[redacted]'), JSON.stringify(content))
  assert.ok(!content.includes('sk-private-test'))
  for (const path of ['/responses', '/images/generations', '/images/edits']) {
    const response = await worker.fetch(request('/_hm/custom' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'demo-model' }),
    }), { ASSETS: assets } as never)
    assert.equal(response.status, 200)
    if (path.startsWith('/images/')) assert.deepEqual(await response.json(), { data: [{ b64_json: 'aW1hZ2U=' }] })
  }
  assert.deepEqual(calls, [
    { url: base + '/models', authorization: 'Bearer sk-private-test' },
    { url: 'https://api.deepseek.com/v1/models', authorization: 'Bearer sk-private-test' },
    { url: base + '/chat/completions', authorization: 'Bearer sk-private-test' },
    { url: base + '/responses', authorization: 'Bearer sk-private-test' },
    { url: base + '/images/generations', authorization: 'Bearer sk-private-test' },
    { url: base + '/images/edits', authorization: 'Bearer sk-private-test' },
  ])
})

test('deployment proxy rejects other hosts, unknown paths, and cross-origin calls', async (t) => {
  const originalFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = originalFetch })
  let calls = 0
  globalThis.fetch = async () => {
    calls++
    return Response.json({ ok: true })
  }
  const assets = { fetch: async () => new Response('asset') }

  const otherHost = await worker.fetch(request('/_hm/custom/models', {
    headers: { 'X-Haohanyh-Base': 'https://attacker.example/v1' },
  }), { ASSETS: assets } as never)
  assert.equal(otherHost.status, 403)
  const unknownPath = await worker.fetch(request('/_hm/custom/admin'), { ASSETS: assets } as never)
  assert.equal(unknownPath.status, 404)
  const crossOrigin = await worker.fetch(request('/_hm/custom/models', {
    headers: { Origin: 'https://evil.example' },
  }), { ASSETS: assets } as never)
  assert.equal(crossOrigin.status, 403)
  const mobileRequest = new Request(origin + '/_hm/custom/models', {
    headers: {
      'X-Haohanyh': '1',
      'X-Haohanyh-Base': base,
      Authorization: 'Bearer sk-private-test',
    },
  })
  const noFetchMetadata = await worker.fetch(mobileRequest, { ASSETS: assets } as never)
  assert.equal(noFetchMetadata.status, 200)
  const wrongFetchMetadata = await worker.fetch(request('/_hm/custom/models', {
    headers: { 'Sec-Fetch-Site': 'cross-site' },
  }), { ASSETS: assets } as never)
  assert.equal(wrongFetchMetadata.status, 403)
  assert.equal(calls, 1)
})

test('deployment proxy handles upstream redirects without following them', async (t) => {
  const originalFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = originalFetch })
  let redirectMode: RequestRedirect | undefined
  globalThis.fetch = async (_input, init) => {
    redirectMode = init?.redirect
    return new Response(null, { status: 302, headers: { location: 'https://attacker.example/' } })
  }

  const response = await worker.fetch(request('/_hm/custom/models'), {
    ASSETS: { fetch: async () => new Response('not used') },
  } as never)

  assert.equal(redirectMode, 'manual')
  assert.equal(response.status, 502)
  assert.equal(response.headers.get('location'), null)
})
