import type { CreateMessageRequest, ToolDefinition } from '../api/types.js'
import type { ResponseMetadata } from '../api/responseMetadata.js'
import type { AssistantMessage, Message, Session } from '../chat/types.js'
import { searchEnabled } from '../chat/sessionModels.js'
import type { ModelCapabilityOverride as Caps, ChatProtocol } from '../settings.js'
import { permissionFor, tools as registry } from '../tools/registry.js'
import type { WorkspaceRecord } from '../workspace/store.js'
import {
  safeLabel,
  workspaceLabel,
  type RequestProfile,
  type RuntimeSnapshot,
  type Feature,
} from './types.js'

// The exact Messages definitions, shared by dispatch, accounting and disclosure.
export function messageTools(
  protocol: ChatProtocol,
  cap: Caps,
  local?: ToolDefinition[]
): CreateMessageRequest['tools'] {
  if (protocol !== 'anthropic') {
    return
  }
  const definitions: NonNullable<CreateMessageRequest['tools']> = []
  if (cap.supportsDeepseekExtensions) {
    definitions.push({ type: 'deepseek_read_url', name: 'deepseek_read_url' })
    if (searchEnabled(protocol, cap)) {
      definitions.push({ type: 'deepseek_web_search', name: 'deepseek_web_search' })
    }
  }
  for (const { name, description, inputSchema } of local ?? []) {
    definitions.push({ name, description, input_schema: inputSchema })
  }
  return definitions.length ? definitions : undefined
}

export function workspaceFacts(
  session: Pick<Session, 'permissionMode' | 'workspaceId'> | undefined,
  folder: WorkspaceRecord | undefined,
  local: ToolDefinition[] | undefined,
  key: string
): RuntimeSnapshot['workspace'] {
  const permission = session?.permissionMode === 'full' ? 'full' : 'ask'
  const bound = folder && folder.id === session?.workspaceId ? folder : undefined
  const binding = !session?.workspaceId
    ? 'none'
    : !bound
      ? 'unavailable'
      : bound.fs
        ? 'authorized'
        : 'reauthorize'
  const read: string[] = [],
    write: string[] = [],
    confirm: string[] = []
  for (const { name } of binding === 'authorized' ? (local ?? []) : []) {
    const tool = registry.find((t) => t.name === name)
    if (!tool) {
      continue
    }
    if (tool.readOnly) {
      read.push(name)
    } else {
      write.push(name)
    }
    if (tool && permissionFor(permission, tool) === 'ask') {
      confirm.push(name)
    }
  }
  return {
    binding,
    name: workspaceLabel(bound?.name, key),
    permission,
    read,
    write,
    confirm,
    access:
      binding === 'authorized' && (read.length || write.length)
        ? 'enabled'
        : binding === 'reauthorize'
          ? 'authorization_required'
          : 'limited',
  }
}

export function historyState(reply: AssistantMessage): RuntimeSnapshot['history'] {
  if (reply.contextTrimmed) {
    return 'trimmed'
  }
  const memory = reply.contextMemory
  return memory?.kind === 'summary' && memory.partial ? 'partial' : (memory?.kind ?? 'full')
}
export function previouslyCompacted(history: Message[]) {
  return history.some(
    (m) =>
      m.role === 'assistant' &&
      (historyState(m) !== 'full' ||
        m.toolResultsShortened ||
        (m.runtime && (m.runtime.history !== 'full' || m.runtime.shortened)))
  )
}

export function runtimeForAttempt(options: {
  profile: RequestProfile
  workspace: RuntimeSnapshot['workspace']
  plugins?: RuntimeSnapshot['plugins']
  definitions: CreateMessageRequest['tools']
  mode: RuntimeSnapshot['mode']
  memory: 'auto' | 'local'
  previouslyCompacted: boolean
  imageActions?: boolean
  attempts: number
  toolRounds: number
}): RuntimeSnapshot {
  const {
    profile,
    workspace,
    definitions,
    mode,
    memory,
    previouslyCompacted,
    attempts,
    toolRounds,
  } = options
  const hosted = (definitions ?? []).flatMap((t) => ('type' in t ? [t.name] : []))
  const messages = profile.protocol === 'anthropic'
  function service(name: string, evidence: Feature): Feature {
    if (hosted.some((n) => n === name)) {
      return { ...evidence, state: 'enabled', reason: evidence.reason ?? 'auto' }
    }
    if (evidence.state === 'enabled') {
      return { ...evidence, state: 'limited', reason: 'protocol' }
    }
    return evidence
  }
  return {
    version: 1,
    imageActions: options.imageActions,
    profile,
    mode,
    attempts,
    toolRounds,
    workspace,
    ...(options.plugins?.length ? { plugins: options.plugins } : {}),
    hosted,
    search: service('deepseek_web_search', profile.search),
    links: service('deepseek_read_url', profile.links),
    attachments: messages
      ? 'files_api'
      : profile.vision.state === 'enabled'
        ? 'images_only'
        : 'none',
    compression: mode === 'chat' ? memory : 'trim',
    previouslyCompacted,
    history: 'full',
    shortened: false,
    input: profile.input,
    estimatedInput: 0,
  }
}

// Repeated chunks often contain the same ID. Preserve referential equality on that hot path.
export function withResponseMetadata(
  reply: AssistantMessage,
  metadata: ResponseMetadata,
  key: string
): AssistantMessage {
  const current = reply.runtime
  if (!current) {
    return reply
  }
  const { model, input, output } = metadata
  const provider = model && model !== current.provider ? safeLabel(model, key) : current.provider
  const providerHidden = model ? !provider || undefined : current.providerHidden
  if (
    provider === current.provider &&
    providerHidden === current.providerHidden &&
    (input === undefined || input === current.reportedInput) &&
    (output === undefined || output === current.reportedOutput)
  ) {
    return reply
  }
  return {
    ...reply,
    runtime: {
      ...current,
      provider,
      providerHidden,
      reportedInput: input ?? current.reportedInput,
      reportedOutput: output ?? current.reportedOutput,
    },
  }
}
