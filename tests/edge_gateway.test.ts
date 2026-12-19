import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { test } from 'node:test'
import { handleEdgeRequest } from '../server/edgeGateway.ts'

const audience = 'edge-relay-audience'
const teamDomain = 'example.cloudflareaccess.com'
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const accessJwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256', use: 'sig' }
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
const now = Math.floor(Date.now() / 1000)
const signedInput = encode({ alg: 'RS256', typ: 'JWT', kid: 'test-key' }) + '.' + encode({ iss: 'https://' + teamDomain, aud: [audience], exp: now + 600, iat: now })
const token = signedInput + '.' + sign('RSA-SHA256', Buffer.from(signedInput), privateKey).toString('base64url')

const env = {
  ACCESS_TEAM_DOMAIN: teamDomain,
  ACCESS_AUD: audience,
  ASSETS: { fetch: async () => new Response('static asset') },
}
const accessHeaders = { 'Cf-Access-Jwt-Assertion': token }
const certs = async (input: RequestInfo | URL) => {
  assert.equal(new URL(String(input)).hostname, teamDomain)
  return Response.json({ keys: [accessJwk] })
}

test('relay routes deny requests without a valid Cloudflare Access JWT', async () => {
  const response = await handleEdgeRequest(
    new Request('https://chat.example.com/_hm/custom/models', {
      headers: {
        'X-Haohanyh': '1',
        'X-Haohanyh-Base': 'https://api.example.net/v1',
        Authorization: 'Bearer fixture-secret',
      },
    }),
    env,
    certs as typeof fetch
  )
  assert.equal(response.status, 403)
  assert.equal(response.headers.get('X-Haohanyh-Access'), 'required')
})

test('relay rejects a correctly signed token with an unconfigured audience', async () => {
  const badAudience = encode({ alg: 'RS256', typ: 'JWT', kid: 'test-key' }) + '.' + encode({
    iss: 'https://' + teamDomain,
    aud: ['another-worker'],
    exp: now + 600,
    iat: now,
  })
  const badToken = badAudience + '.' + sign('RSA-SHA256', Buffer.from(badAudience), privateKey).toString('base64url')
  const response = await handleEdgeRequest(
    new Request('https://chat.example.com/_hm/custom/models', {
      headers: {
        ...accessHeaders,
        'Cf-Access-Jwt-Assertion': badToken,
        'X-Haohanyh': '1',
        'X-Haohanyh-Base': 'https://api.example.net/v1',
        Authorization: 'Bearer fixture-secret',
      },
    }),
    env,
    certs as typeof fetch
  )
  assert.equal(response.status, 403)
})

test('authenticated profile discovery enables the same-origin relay', async () => {
  const response = await handleEdgeRequest(
    new Request('https://chat.example.com/_hm/profiles', { headers: accessHeaders }),
    env,
    certs as typeof fetch
  )
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('X-Haohanyh-Proxy'), '1')
  assert.deepEqual(await response.json(), [])
})

test('authenticated Access sign-in route returns the browser to the public site', async () => {
  const response = await handleEdgeRequest(
    new Request('https://chat.example.com/_hm/custom/auth', { headers: accessHeaders }),
    env,
    certs as typeof fetch
  )
  assert.equal(response.status, 303)
  assert.equal(response.headers.get('location'), 'https://chat.example.com/')
})

test('authenticated custom relay preserves provider paths and redacts echoed credentials', async () => {
  let upstreamUrl = ''
  let upstreamInit: RequestInit | undefined
  const fetcher: typeof fetch = async (input, init) => {
    if (String(input).includes('/cdn-cgi/access/certs')) {
      return certs(input)
    }
    upstreamUrl = String(input)
    upstreamInit = init
    return new Response('{"data":[{"id":"fixture"}],"debug":"fixture-secret"}', {
      headers: { 'content-type': 'application/json' },
    })
  }
  const headers = new Headers({
    ...accessHeaders,
    'X-Haohanyh': '1',
    'X-Haohanyh-Base': 'https://api.example.net/openai/v1',
    Authorization: 'Bearer fixture-secret',
    Cookie: 'must-not-forward=1',
    Origin: 'https://chat.example.com',
  })
  const response = await handleEdgeRequest(
    new Request('https://chat.example.com/_hm/custom/models', { headers }),
    env,
    fetcher
  )
  assert.equal(response.status, 200)
  assert.equal(upstreamUrl, 'https://api.example.net/openai/v1/models')
  const forwarded = new Headers(upstreamInit?.headers)
  assert.equal(forwarded.get('authorization'), 'Bearer fixture-secret')
  assert.equal(forwarded.get('cookie'), null)
  assert.equal(forwarded.get('origin'), null)
  assert.equal(await response.text(), '{"data":[{"id":"fixture"}],"debug":"[redacted]"}')
})

test('relay rejects unsupported operations and non-HTTPS upstream targets', async () => {
  let upstreamCalled = false
  const fetcher: typeof fetch = async (input) => {
    if (String(input).includes('/cdn-cgi/access/certs')) {
      return certs(input)
    }
    upstreamCalled = true
    return new Response('{}')
  }
  const makeRequest = (path: string, base: string) => new Request('https://chat.example.com/_hm/custom/' + path, {
    headers: {
      ...accessHeaders,
      'X-Haohanyh': '1',
      'X-Haohanyh-Base': base,
      Authorization: 'Bearer fixture-secret',
    },
  })
  assert.equal((await handleEdgeRequest(makeRequest('admin', 'https://api.example.net/v1'), env, fetcher)).status, 400)
  assert.equal((await handleEdgeRequest(makeRequest('models', 'http://127.0.0.1/v1'), env, fetcher)).status, 400)
  assert.equal(upstreamCalled, false)
})
