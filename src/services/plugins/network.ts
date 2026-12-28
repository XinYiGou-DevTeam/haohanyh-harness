import { bounded, check, record, size, PluginError } from './schema.js'
import { translateCurrentMessage as t } from '../../i18n/messages.js'

export class SourceUnavailable extends PluginError {}

export function publicUrl(raw: unknown, local = false) {
  bounded(raw, 2048)
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    check(false, 'pluginURL')
  }
  const h = url.hostname.replace(/\.$/, '')
  const loop =
    local && /^http:\/\/127\.0\.0\.1(?::\d+)?\//.test(raw) && url.hostname === '127.0.0.1'
  const privateHost =
    !h.includes('.') ||
    /(?:^|\.)(?:localhost|local|internal|lan|home|arpa|localdomain)$|^(?:0|10|127|169\.254|192\.(?:168|0)|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])|198\.(?:18|19)|2(?:2[4-9]|[3-5]\d))\./i.test(
      h
    )
  check(
    (loop || (url.protocol === 'https:' && /^https:\/\//i.test(raw) && !privateHost)) &&
      url.href.length <= 2048 &&
      !url.username &&
      !url.password &&
      !raw.includes('#') &&
      !raw.includes('\\') &&
      !raw.split('/')[2]?.includes('@') &&
      !/\s/.test(raw) &&
      raw.trim() === raw,
    'pluginURL'
  )
  return url
}
export async function limitedBytes(response: Response, limit: number) {
  const reader = response.body?.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  if (reader) {
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) {
          break
        }
        length += value.length
        check(length <= limit, 'pluginLimit', String(limit) + ' B')
        chunks.push(value)
      }
    } finally {
      void reader.cancel().catch(() => {})
    }
  }
  const out = new Uint8Array(length)
  let pos = 0
  for (const chunk of chunks) {
    out.set(chunk, pos)
    pos += chunk.length
  }
  return out
}
export function decode(bytes: Uint8Array) {
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}
export async function digest(bytes: Uint8Array<ArrayBuffer>) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('')
}
export const scriptLimit = 512 * 1024
export function script(bytes: Uint8Array) {
  check(bytes.length > 0 && bytes.length <= scriptLimit, 'pluginProbe')
  try {
    const s = decode(bytes)
    check(!s.trimStart().startsWith('<') && !s.includes('\0'), 'pluginProbe')
    return s
  } catch {
    check(false, 'pluginProbe')
  }
}
export async function download(url: URL, limit = scriptLimit, signal?: AbortSignal, ms = 10000) {
  const response = await fetch(url, {
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.any([AbortSignal.timeout(ms), ...(signal ? [signal] : [])]),
  })
  if (!response.ok) {
    throw new SourceUnavailable(t('pluginDownload'))
  }
  check(
    !response.redirected && !/text\/html/i.test(response.headers.get('Content-Type') ?? ''),
    'pluginDownload'
  )
  return limitedBytes(response, limit)
}
export async function pluginFetch(
  origins: string[],
  raw: unknown,
  options: unknown,
  signal: AbortSignal
) {
  const url = publicUrl(raw)
  check(
    origins.includes(url.origin) &&
      url.origin !== globalThis.location?.origin &&
      !url.pathname.startsWith('/_hm/'),
    'pluginURL'
  )
  record(options, ['method', 'body', 'headers'])
  const { method = 'GET', headers = {}, body } = options
  check(method === 'GET' || method === 'POST')
  record(headers)
  const safe = new Headers()
  for (const [name, value] of Object.entries(headers)) {
    check(
      ['accept', 'content-type'].includes(name.toLowerCase()) &&
        typeof value === 'string' &&
        value.length <= 256
    )
    safe.set(name, value)
  }
  check(
    body === undefined ||
      (method === 'POST' && typeof body === 'string' && size(body) <= 64 * 1024),
    'pluginLimit'
  )
  const response = await fetch(url, {
    method,
    headers: safe,
    body,
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  })
  check(!response.redirected, 'pluginURL')
  return {
    status: response.status,
    headers: { 'content-type': response.headers.get('content-type')?.slice(0, 256) },
    text: decode(await limitedBytes(response, 512 * 1024)),
  }
}
