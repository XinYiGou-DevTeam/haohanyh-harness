import { readServerSentEvents } from '../api/sse.js'
import { enhanceVersion } from './release.js'
import { publicUrl, decode, limitedBytes, digest } from '../plugins/network.js'
import { check, record, bounded, PluginError, jsonSize, validateSchema } from '../plugins/schema.js'
import { translateCurrentMessage as t } from '../../i18n/messages.js'
import type { ToolDefinition } from '../api/types.js'

const versions = ['2025-11-25', '2025-06-18', '2025-03-26']
const limit = 1024 * 1024
export type Server = {
  id: string
  name: string
  url: string
  token?: string
  enabled: boolean
  disabled: string[]
}
export type RemoteTool = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  definition?: ToolDefinition
}
export function endpoint(raw: string) {
  const url = publicUrl(raw)
  check(
    !url.search &&
      !url.hostname.includes(':') &&
      url.origin !== globalThis.location?.origin &&
      !url.pathname.startsWith('/_hm/'),
    'pluginURL'
  )
  return url.href
}
export function serverConfig(raw: unknown, previous?: Server): Server {
  record(raw, ['name', 'url', 'token', 'enabled', 'disabled'])
  bounded(raw.name, 80)
  bounded(raw.url, 2048)
  const url = endpoint(raw.url)
  if (raw.token !== undefined) {
    check(typeof raw.token === 'string' && /^[!-~]{1,4096}$/.test(raw.token))
  }
  if (raw.enabled !== undefined) {
    check(typeof raw.enabled === 'boolean')
  }
  if (raw.disabled !== undefined) {
    check(
      Array.isArray(raw.disabled) &&
        raw.disabled.length <= 256 &&
        raw.disabled.every((v) => typeof v === 'string' && v.length <= 128)
    )
  }
  return {
    id: previous?.id ?? crypto.randomUUID(),
    name: raw.name.trim(),
    url,
    token: (raw.token as string) || undefined,
    enabled: raw.enabled === true,
    disabled: (raw.disabled as string[] | undefined) ?? [],
  }
}
export function exportServers(servers: Server[]) {
  return JSON.stringify(
    {
      servers: servers.map(({ name, url, enabled, disabled }) => ({
        name,
        url,
        enabled,
        disabled,
      })),
    },
    null,
    2
  )
}
export function importServers(text: string, existing: Server[]) {
  const data: unknown = JSON.parse(text)
  record(data, ['mcpServers', 'servers'])
  check(Object.hasOwn(data, 'mcpServers') !== Object.hasOwn(data, 'servers'))
  if ('mcpServers' in data) {
    record(data.mcpServers)
  }
  const list = data.mcpServers
    ? Object.entries(data.mcpServers).map(([name, config]) => {
        record(config, ['url', 'type', 'headers'])
        check(!config.type || config.type === 'http' || config.type === 'streamable-http')
        let token: string | undefined
        if (config.headers) {
          record(config.headers, ['Authorization'])
          const auth = config.headers.Authorization
          check(typeof auth === 'string' && auth.startsWith('Bearer '))
          token = auth.slice(7)
        }
        return { name, url: config.url, token }
      })
    : data.servers
  check(Array.isArray(list) && list.length > 0 && list.length + existing.length <= 32)
  const names = new Set(existing.map((s) => s.name))
  return [
    ...existing,
    ...list.map((raw) => {
      const server = serverConfig(raw)
      check(!names.has(server.name), 'pluginConflict', server.name)
      names.add(server.name)
      return { ...server, enabled: false }
    }),
  ]
}
function cleanSchema(raw: unknown, depth = 0): Record<string, unknown> {
  check(depth <= 5)
  record(raw)
  const s = Object.fromEntries(
    Object.entries(raw).filter(
      ([key]) => !['title', 'default', '$schema', 'examples'].includes(key)
    )
  )
  if (s.type === 'object') {
    const props = s.properties ?? {}
    record(props)
    s.properties = Object.fromEntries(
      Object.entries(props).map(([k, v]) => [k, cleanSchema(v, depth + 1)])
    )
    if (s.additionalProperties === true) {
      s.additionalProperties = false
    }
  } else if (s.type === 'array') {
    s.items = cleanSchema(s.items, depth + 1)
  }
  return s
}
async function tool(raw: unknown, server: Server): Promise<RemoteTool> {
  record(raw)
  const { name, inputSchema } = raw
  bounded(name, 128)
  check([...name].every((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127))
  if (server.token) {
    check(
      !JSON.stringify(raw).includes(JSON.stringify(server.token).slice(1, -1)),
      'enhanceMcpError'
    )
  }
  record(inputSchema)
  const description = typeof raw.description === 'string' ? raw.description.slice(0, 1024) : ''
  const result: RemoteTool = { name, description, inputSchema }
  try {
    const schema = cleanSchema(inputSchema)
    validateSchema(schema)
    const hash = await digest(new TextEncoder().encode(JSON.stringify([server.id, name])))
    const alias =
      'mcp_' + hash.slice(0, 12) + '_' + name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 47)
    const definition = {
      name: alias,
      description: ('MCP · ' + server.name + ' · ' + name + ' ' + description).slice(0, 1024),
      inputSchema: schema,
    }
    jsonSize(definition, 16 * 1024)
    result.definition = definition
  } catch {
    /* Unsupported schema remains inspectable but cannot be dispatched. */
  }
  return result
}
class Expired extends PluginError {}
export function failure(error: unknown) {
  return error instanceof PluginError
    ? error.message
    : error instanceof DOMException && error.name === 'TimeoutError'
      ? t('enhanceTimeout')
      : t('enhanceMcpError')
}
export class McpClient {
  private version?: string
  private session?: string
  constructor(readonly server: Server) {}
  private headers() {
    const headers = new Headers({
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    })
    if (this.version) {
      headers.set('MCP-Protocol-Version', this.version)
    }
    if (this.session) {
      headers.set('Mcp-Session-Id', this.session)
    }
    if (this.server.token) {
      headers.set('Authorization', 'Bearer ' + this.server.token)
    }
    return headers
  }
  async close() {
    if (!this.session) {
      return
    }
    const headers = this.headers()
    this.session = undefined
    this.version = undefined
    try {
      const response = await fetch(endpoint(this.server.url), {
        method: 'DELETE',
        headers,
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
        credentials: 'omit',
        signal: AbortSignal.timeout(3000),
      })
      await response.body?.cancel()
    } catch {
      /* Some servers reject client-initiated termination. */
    }
  }
  private async post(method: string, params: object, signal: AbortSignal, id?: string) {
    signal.throwIfAborted()
    const headers = this.headers()
    const response = await fetch(endpoint(this.server.url), {
      method: 'POST',
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      headers,
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      credentials: 'omit',
      signal,
    })
    if (!response.ok) {
      await response.body?.cancel()
    }
    if (response.status === 404 && this.session) {
      throw new Expired('MCP · HTTP 404')
    }
    if (!response.ok) {
      throw new PluginError('MCP · ' + method + ' · HTTP ' + response.status)
    }
    if (!id) {
      check(response.status === 202, 'enhanceMcpError')
      await response.body?.cancel()
      return
    }
    if (method === 'initialize') {
      const session = response.headers.get('mcp-session-id')
      if (session !== null) {
        check(/^[!-~]{1,2048}$/.test(session), 'enhanceMcpError')
        this.session = session
      }
    }
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
    if (type === 'application/json') {
      return JSON.parse(decode(await limitedBytes(response, limit))) as unknown
    }
    check(type === 'text/event-stream' && response.body, 'enhanceMcpError')
    let bytes = 0
    const stream = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          bytes += chunk.length
          check(bytes <= limit, 'pluginLimit', '1 MiB')
          controller.enqueue(chunk)
        },
      })
    )
    for await (const event of readServerSentEvents(stream, signal)) {
      if (!event.data) {
        continue
      }
      const part: unknown = JSON.parse(event.data)
      record(part)
      if (part.id === id && !('method' in part)) {
        return part
      }
    }
    signal.throwIfAborted()
    throw new PluginError(t('enhanceMcpError'))
  }
  private async request(method: string, params: object, signal: AbortSignal) {
    const id = crypto.randomUUID()
    try {
      const value = await this.post(method, params, signal, id)
      record(value)
      check(value.id === id && value.jsonrpc === '2.0' && !('method' in value), 'enhanceMcpError')
      if (value.error) {
        record(value.error)
        throw new PluginError('MCP · ' + method + ' · RPC ' + Number(value.error.code))
      }
      record(value.result)
      return value.result
    } catch (e) {
      if (signal.aborted && method !== 'initialize' && this.version) {
        void this.post(
          'notifications/cancelled',
          { requestId: id },
          AbortSignal.timeout(3000)
        ).catch(() => {})
      }
      throw signal.aborted ? signal.reason : e
    }
  }
  async discover(signal: AbortSignal) {
    if (!this.version) {
      const hello = await this.request(
        'initialize',
        {
          protocolVersion: versions[0],
          capabilities: {},
          clientInfo: { name: 'Haohanyh Harness', version: enhanceVersion },
        },
        signal
      )
      check(
        typeof hello.protocolVersion === 'string' && versions.includes(hello.protocolVersion),
        'enhanceMcpError',
        'protocolVersion'
      )
      record(hello.capabilities)
      check(hello.capabilities.tools, 'enhanceMcpError', 'tools')
      record(hello.capabilities.tools)
      this.version = hello.protocolVersion
      await this.post('notifications/initialized', {}, signal)
    }
    const tools: RemoteTool[] = []
    let cursor: unknown
    const seen = new Set<unknown>()
    do {
      check(!seen.has(cursor) && seen.size < 32, 'pluginLimit')
      seen.add(cursor)
      const result = await this.request('tools/list', cursor ? { cursor } : {}, signal)
      signal.throwIfAborted()
      check(
        Array.isArray(result.tools) && tools.length + result.tools.length <= 256,
        'pluginLimit',
        '256'
      )
      for (const raw of result.tools) {
        signal.throwIfAborted()
        const next = await tool(raw, this.server)
        check(!tools.some((t) => t.name === next.name), 'pluginConflict', next.name)
        tools.push(next)
      }
      cursor = result.nextCursor
      if (cursor !== undefined) {
        bounded(cursor, 2048)
      }
    } while (cursor)
    return tools
  }
  async call(name: string, args: unknown, signal: AbortSignal) {
    check(this.version, 'enhanceMcpError')
    const result = await this.request('tools/call', { name, arguments: args }, signal)
    check(Array.isArray(result.content), 'enhanceMcpError')
    let text = result.content
      .map((part) => {
        record(part)
        if (part.type === 'text' && typeof part.text === 'string') {
          return part.text
        }
        if (part.type === 'resource' || part.type === 'resource_link') {
          return JSON.stringify(part)
        }
        return '[MCP ' + String(part.type) + ' · ' + String(part.mimeType ?? '') + ']'
      })
      .join('\n')
    if (result.structuredContent) {
      text += '\n' + JSON.stringify(result.structuredContent)
    }
    if (this.server.token) {
      text = text.replaceAll(this.server.token, '***')
    }
    if (result.isError) {
      throw new PluginError(text.slice(0, 4096) || t('enhanceMcpError'))
    }
    return { text: text || '[]' }
  }
}
export { Expired }
