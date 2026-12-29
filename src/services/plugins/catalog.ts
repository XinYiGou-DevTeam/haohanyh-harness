import type { ToolDefinition, ToolUseBlock } from '../api/types.js'
import type { AssistantMessage, ToolResultPart } from '../chat/types.js'
import type { RuntimeSnapshot } from '../harness/types.js'
import type { ToolContext } from '../tools/registry.js'
import { size } from './schema.js'

export type PluginRef = {
  id: string
  name: string
  source: string
  version: string
  sha256: string
}
export type CardSize = { width: number; height: number }
export type PluginResult = { text: string; data?: unknown; card?: CardSize }
export type PluginCall = PluginRef & {
  sessionId: string
  messageId: string
  callId: string
  hasData?: boolean
  card?: CardSize
  data?: unknown
}
export type PluginUsage = { calls: number; input?: number; output?: number }
export type Scope = {
  sessionId: string
  messageId: string
  workspaceId?: string
  route?: {
    connectionId: string
    revision?: string
    model: string
    protocol: string
    baseUrl: string
  }
  usage: PluginUsage
  publishUsage: () => void
}
export type Binding = {
  mcp?: true
  ref: PluginRef
  definition: ToolDefinition
  facts: NonNullable<RuntimeSnapshot['plugins']>[number]
  requiresWorkspace: boolean
  current: () => boolean
  run: (call: ToolUseBlock, context: ToolContext, touch: () => void) => Promise<PluginResult>
}
let catalog: () => Binding[] = () => []
export function bindCatalog(get: () => Binding[]) {
  catalog = get
}

// Snapshot the actual dispatch closures. A newly approved version cannot inherit an old call.
export function candidates(enabled: boolean, workspace: boolean) {
  return enabled ? catalog().filter((b) => b.current() && (workspace || !b.requiresWorkspace)) : []
}
export function fitPlugins<T extends { prompt: { limit: number } }>(
  items: Binding[],
  required: number,
  plan: (bindings: Binding[]) => T
) {
  const selected: Binding[] = []
  const omitted: string[] = []
  let total = 0
  let result = plan(selected)
  for (const item of items) {
    const cost = size(JSON.stringify(item.definition))
    if (total + cost <= 64 * 1024 && selected.length < 64) {
      const next = plan([...selected, item])
      if (next.prompt.limit >= required) {
        selected.push(item)
        total += cost
        result = next
        continue
      }
    }
    omitted.push(item.definition.name)
  }
  return { ...result, bindings: selected, omitted }
}
export function replayable(
  reply: AssistantMessage,
  result: ToolResultPart,
  workspaceId?: string,
  sessionId?: string
) {
  if (result.origin === 'undeclared') {
    return false
  }
  if (result.origin === 'plugin' && !result.plugin) {
    return false
  }
  if (
    result.plugin &&
    (result.plugin.callId !== result.tool_use_id ||
      result.plugin.messageId !== reply.id ||
      (sessionId !== undefined && result.plugin.sessionId !== sessionId))
  ) {
    return false
  }
  if (result.observation === 'pure') {
    return !!result.plugin && !result.workspaceId
  }
  if (
    result.observation === undefined &&
    !reply.blocks.some(
      (b) =>
        b.type === 'tool_use' &&
        b.id === result.tool_use_id &&
        ['list_dir', 'read_file', 'write_file', 'edit_file'].includes(b.name)
    )
  ) {
    return false
  }
  const bound =
    result.observation === 'workspace'
      ? result.workspaceId
      : result.plugin
        ? undefined
        : reply.toolWorkspaceId
  return !!bound && bound === workspaceId
}
