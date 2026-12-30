import { create } from 'zustand'
import { can, allowed, state, useEnhance } from './state.js'
import { Expired, failure, McpClient, type RemoteTool, type Server } from './protocol.js'
import { confirmToolUse } from '../tools/confirmation.js'
import { PluginDenied } from '../tools/registry.js'
import { check, PluginError } from '../plugins/schema.js'
import type { Binding } from '../plugins/catalog.js'
export type { Server } from './protocol.js'
type Link = {
  client: McpClient
  tools: RemoteTool[]
  controller: AbortController
  pending?: Promise<void>
  error?: string
}
export const useLinks = create<{ links: Record<string, Link> }>(() => ({ links: {} }))
const get = (id: string) => useLinks.getState().links[id]
function publish(id: string, link: Link) {
  useLinks.setState((s) => ({ links: { ...s.links, [id]: link } }))
}
export function disconnect(id: string, reuse?: McpClient) {
  const link = get(id)
  link?.controller.abort()
  if (link && link.client !== reuse) {
    void link.client.close()
  }
  useLinks.setState(({ links }) => {
    return { links: Object.fromEntries(Object.entries(links).filter(([key]) => key !== id)) }
  })
}
export function connect(server: Server, refresh = false): Promise<void> | undefined {
  const access = state().access
  if (!access || !allowed(access) || !state().servers.includes(server)) {
    return
  }
  const client = (refresh && get(server.id)?.client) || new McpClient(server)
  disconnect(server.id, client)
  const controller = new AbortController()
  const signal = AbortSignal.any([
    controller.signal,
    access.controller.signal,
    AbortSignal.timeout(20000),
  ])
  const link: Link = { controller, client, tools: [] }
  link.pending = client
    .discover(signal)
    .then((tools) => {
      if (!controller.signal.aborted && allowed(access)) {
        publish(server.id, { client, controller, tools })
      }
    })
    .catch(async (error) => {
      if (controller.signal.aborted || !allowed(access)) {
        return
      }
      if (refresh && error instanceof Expired) {
        await connect(server)
        return
      }
      publish(server.id, { client, controller, tools: [], error: failure(error) })
    })
  publish(server.id, link)
  return link.pending
}
export function watchServers() {
  useEnhance.subscribe((next, prev) => {
    if (next.access === prev.access && next.servers === prev.servers) {
      return
    }
    for (const server of prev.servers) {
      if (!next.servers.includes(server)) {
        disconnect(server.id)
      }
    }
    for (const server of next.servers) {
      if (server.enabled && !prev.servers.includes(server)) {
        void connect(server)
      }
    }
  })
}
export async function discovery(signal: AbortSignal) {
  signal.throwIfAborted()
  const pending = state().servers.flatMap((s) =>
    s.enabled && get(s.id)?.pending ? [get(s.id).pending] : []
  )
  if (!pending.length) {
    return
  }
  let stop: () => void = () => {}
  try {
    await Promise.race([
      Promise.all(pending),
      new Promise<void>((resolve) => {
        stop = resolve
        signal.addEventListener('abort', stop, { once: true })
      }),
    ])
    signal.throwIfAborted()
  } finally {
    signal.removeEventListener('abort', stop)
  }
}
export function remoteBindings(
  used: Set<string>,
  origin: 'chat' | 'automation' = 'chat'
): Binding[] {
  const { access, servers } = state()
  if (!access || !allowed(access) || (origin === 'automation' && !can('integration', access))) {
    return []
  }
  const { id, name, source, version, sha256 } = access.item
  const bindings: Binding[] = []
  for (const server of servers) {
    const link = get(server.id)
    if (!server.enabled || !link) {
      continue
    }
    for (const tool of link.tools) {
      const { definition } = tool
      if (!definition || server.disabled.includes(tool.name) || used.has(definition.name)) {
        continue
      }
      used.add(definition.name)
      const current = () =>
        allowed(access) &&
        (origin === 'chat' || can('integration', access)) &&
        get(server.id) === link &&
        state().servers.includes(server) &&
        !link.controller.signal.aborted
      bindings.push({
        ref: { id, name, source, version, sha256 },
        current,
        definition,
        mcp: true,
        requiresWorkspace: false,
        facts: { name: definition.name, grants: ['network'] },
        async run(call, context) {
          const scope = context.scope
          check(scope && current(), 'pluginStale')
          const parent = AbortSignal.any([
            context.signal,
            access.controller.signal,
            link.controller.signal,
          ])
          const approved = await confirmToolUse(
            scope.messageId,
            call,
            AbortSignal.any([parent, AbortSignal.timeout(180000)]),
            {
              kind: 'mcp',
              plugin: 'MCP · ' + server.name + ' / ' + tool.name,
              session: scope.sessionId,
              folder: server.url,
              modal: true,
            }
          )
          if (!approved) {
            throw new PluginDenied()
          }
          check(current() && !parent.aborted, 'pluginStale')
          const signal = AbortSignal.any([parent, AbortSignal.timeout(60000)])
          try {
            context.submitted?.()
            context.recordTool?.(definition.name, true)
            return await link.client.call(tool.name, call.input, signal)
          } catch (error) {
            // Never replay a side-effecting call. Re-negotiate an expired session for the next turn.
            if (error instanceof Expired && current()) {
              void connect(server)
            }
            throw new PluginError(failure(error))
          }
        },
      })
    }
  }
  return bindings
}
