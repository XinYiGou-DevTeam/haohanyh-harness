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

test('deployment Worker advertises its same-origin proxy', async () => {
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

test('model catalog and streaming requests forward to arbitrary HTTPS endpoints and redact credentials', async (t) => {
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

test('deployment proxy forwards Anthropic, Gemini and custom HTTPS credentials', async (t) => {
  const originalFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = originalFetch })
  const calls: Array<{ url: string; headers: Headers }> = []
  globalThis.fetch = async (input, init) => {
    calls.push({ url: String(input), headers: new Headers(init?.headers) })
    return Response.json({ data: [{ id: 'demo-model' }] })
  }
  const assets = { fetch: async () => new Response('not used') }
  const anthropicRequest = request('/_hm/custom/models', {
    headers: { 'X-Haohanyh-Base': 'https://anthropic.example/v1' },
  })
  const anthropicHeaders = new Headers(anthropicRequest.headers)
  anthropicHeaders.delete('authorization')
  anthropicHeaders.set('x-api-key', 'anthropic-secret')
  anthropicHeaders.set('anthropic-version', '2023-06-01')
  const anthropic = await worker.fetch(new Request(anthropicRequest, { headers: anthropicHeaders }), { ASSETS: assets } as never)
  assert.equal(anthropic.status, 200)
  const geminiRequest = request('/_hm/custom/models', {
    headers: { 'X-Haohanyh-Base': 'https://generativelanguage.example/v1beta' },
  })
  const geminiHeaders = new Headers(geminiRequest.headers)
  geminiHeaders.delete('authorization')
  geminiHeaders.set('x-goog-api-key', 'gemini-secret')
  const gemini = await worker.fetch(new Request(geminiRequest, { headers: geminiHeaders }), { ASSETS: assets } as never)
  assert.equal(gemini.status, 200)
  assert.equal(calls[0].url, 'https://anthropic.example/v1/models')
  assert.equal(calls[0].headers.get('x-api-key'), 'anthropic-secret')
  assert.equal(calls[1].url, 'https://generativelanguage.example/v1beta/models')
  assert.equal(calls[1].headers.get('x-goog-api-key'), 'gemini-secret')
})

test('deployment proxy supports application routes for Messages, Gemini, files and image status', async (t) => {
  const originalFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = originalFetch })
  const calls: Array<{ url: string; method?: string; key: string | null }> = []
  globalThis.fetch = async (input, init) => {
    calls.push({
      url: String(input),
      method: init?.method,
      key: new Headers(init?.headers).get('x-api-key') ??
        new Headers(init?.headers).get('x-goog-api-key') ??
        new Headers(init?.headers).get('authorization'),
    })
    return Response.json({ ok: true })
  }
  const assets = { fetch: async () => new Response('not used') }
  const call = async (path: string, options: RequestInit, baseUrl: string, keyName: string, key: string) => {
    const initial = request('/_hm/custom' + path, {
      ...options,
      headers: { 'X-Haohanyh-Base': baseUrl },
    })
    const headers = new Headers(initial.headers)
    headers.delete('authorization')
    headers.set(keyName, key)
    return worker.fetch(new Request(initial, { headers }), { ASSETS: assets } as never)
  }
  assert.equal((await call('/messages', { method: 'POST', body: '{}' }, 'https://messages.example/v1', 'x-api-key', 'messages-secret')).status, 200)
  assert.equal((await call('/models/gemini-flash:streamGenerateContent?alt=sse', { method: 'POST', body: '{}' }, 'https://gemini.example/v1beta', 'x-goog-api-key', 'gemini-secret')).status, 200)
  assert.equal((await call('/files', { method: 'POST', body: 'file-body' }, 'https://messages.example/v1', 'x-api-key', 'messages-secret')).status, 200)
  assert.equal((await call('/files/file-123', { method: 'DELETE' }, 'https://messages.example/v1', 'x-api-key', 'messages-secret')).status, 200)
  assert.equal((await call('/images/generations/job-123', { method: 'GET' }, 'https://images.example/v1', 'authorization', 'Bearer image-secret')).status, 200)
  assert.deepEqual(calls, [
    { url: 'https://messages.example/v1/messages', method: 'POST', key: 'messages-secret' },
    { url: 'https://gemini.example/v1beta/models/gemini-flash:streamGenerateContent?alt=sse', method: 'POST', key: 'gemini-secret' },
    { url: 'https://messages.example/v1/files', method: 'POST', key: 'messages-secret' },
    { url: 'https://messages.example/v1/files/file-123', method: 'DELETE', key: 'messages-secret' },
    { url: 'https://images.example/v1/images/generations/job-123', method: 'GET', key: 'Bearer image-secret' },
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
  assert.equal(otherHost.status, 200)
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
  const insecure = await worker.fetch(request('/_hm/custom/models', {
    headers: { 'X-Haohanyh-Base': 'http://insecure.example/v1' },
  }), { ASSETS: assets } as never)
  assert.equal(insecure.status, 403)
  const credentialInUrl = await worker.fetch(request('/_hm/custom/models', {
    headers: { 'X-Haohanyh-Base': 'https://user:pass@example.com/v1' },
  }), { ASSETS: assets } as never)
  assert.equal(credentialInUrl.status, 403)
  assert.equal(calls, 2)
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
