import type {
  AssistantBlockParam,
  FileBlockParam,
  MessageParam,
  MessageStreamEvent,
  OutputBlockStart,
  TextBlockParam,
} from '../api/types.js'
import type {
  AssistantMessage,
  FileAttachment,
  Message,
  ReplyBlock,
  ReplyStatus,
  ToolCallPart,
  ToolResultPart,
  UserMessage,
} from './types.js'
import { translateCurrentMessage } from '../../i18n/messages.js'

/**
 * 文件按 Files API 的 file_id（附件的 serverId）引用：图片用 image 块，其余用 document 块。
 * 发送前 streamReply 会先补齐 serverId；仍为 null 的是本地没有原件的附件，不进入请求。
 */
const toFileBlocks = (files: FileAttachment[]): FileBlockParam[] =>
  files.flatMap(({ serverId, isImage }) =>
    serverId
      ? [
          {
            type: isImage ? 'image' : 'document',
            source: { type: 'file', file_id: serverId },
          },
        ]
      : []
  )

const toReplyBlock = (block: OutputBlockStart, now: number): ReplyBlock | null => {
  switch (block.type) {
    case 'text':
      return { type: 'text', text: block.text, citations: block.citations ?? [] }
    case 'thinking':
      return {
        type: 'thinking',
        thinking: block.thinking,
        signature: block.signature,
        startedAt: now,
      }
    case 'tool_use':
      return block
    case 'provider_activity':
    case 'server_tool_use':
    case 'web_search_tool_result':
    case 'web_fetch_tool_result':
      return block
    default:
      return null
  }
}

export function parseFunctionCall(call: { id?: string; name?: string; arguments?: string; thoughtSignature?: string }): ToolCallPart {
  const {id = '', name = '', thoughtSignature} = call
  const block = { type: 'tool_use' as const, id, name, ...(thoughtSignature ? { thoughtSignature } : {}) }
  try {
    return { ...block, input: JSON.parse(call.arguments ?? '') }
  } catch {
    return { ...block, input: null, partialJson: call.arguments ?? '' }
  }
}

const updateBlock = (
  reply: AssistantMessage,
  index: number,
  update: (block: ReplyBlock) => ReplyBlock
): AssistantMessage => {
  const block = reply.blocks[index]
  if (!block) {
    return reply
  }
  const blocks = [...reply.blocks]
  blocks[index] = update(block)
  return { ...reply, blocks }
}

export type MessageBlockState = {
  position: number
  stopped?: boolean
  replay?: { text: number; signature: number; citations: number; json: number }
}

// A restarted block can replay an existing prefix with different chunk boundaries.
// Consume only that prefix. Ordinary deltas, including identical tokens, pass through.
function replaySuffix(
  replay: MessageBlockState['replay'],
  field: 'text' | 'signature' | 'json',
  existing: string,
  value: string
) {
  if (!replay) {
    return value
  }
  const offset = replay[field]
  const size = Math.min(existing.length - offset, value.length)
  if (size > 0 && existing.slice(offset, offset + size) === value.slice(0, size)) {
    replay[field] += value.length
    return value.slice(size)
  }
  replay[field] = existing.length + value.length
  return value
}

/** Track block positions only for this request, including stopped blocks for replay detection. */
export const applyEvent = (
  reply: AssistantMessage,
  event: MessageStreamEvent,
  now: number,
  blockIndexes: Map<number, MessageBlockState>
): AssistantMessage => {
  const next: AssistantMessage =
    reply.status === 'streaming' ? reply : { ...reply, status: 'streaming' }
  switch (event.type) {
    case 'message_start':
      return { ...next, usage: event.message.usage ?? next.usage }
    case 'content_block_start': {
      if (event.content_block.type === 'thinking' && reply.thinkingLevel === 'none') {
        return next
      }
      const block = toReplyBlock(event.content_block, now)
      if (!block) {
        return next
      }
      if (block.type === 'thinking' && /(?:^|\/)claude-/i.test(reply.model ?? '')) {
        block.summary = true
      }
      const known = blockIndexes.get(event.index)
      if (known) {
        if (known.stopped) {
          return next
        }
        const replay = { text: 0, signature: 0, citations: 0, json: 0 }
        known.replay = replay
        return updateBlock(next, known.position, (previous) => {
          if (previous.type === 'thinking' && block.type === 'thinking') {
            replay.text = block.thinking.length
            replay.signature = block.signature?.length ?? 0
            return {
              ...previous,
              thinking: block.thinking.startsWith(previous.thinking) ? block.thinking : previous.thinking,
              signature: block.signature?.startsWith(previous.signature ?? '') ? block.signature : previous.signature,
            }
          }
          if (previous.type === 'text' && block.type === 'text') {
            replay.text = block.text.length
            replay.citations = block.citations?.length ?? 0
            return {
              ...previous,
              text: block.text.startsWith(previous.text) ? block.text : previous.text,
              citations: replay.citations > (previous.citations?.length ?? 0) ? block.citations : previous.citations,
            }
          }
          return previous
        })
      }
      // Claude sends the start and result of a hosted tool at different indices.
      // Keep its single row at the earlier position, even if the result arrived first.
      const blocks = [...next.blocks]
      let inserted = block
      if (block.type === 'provider_activity') {
        for (const [key, state] of blockIndexes) {
          const other = blocks[state.position]
          if (other.type !== 'provider_activity' || other.id !== block.id) {
            continue
          }
          const merged = block.status === 'wip' ? other : block
          if (key < event.index) {
            blocks[state.position] = merged
            return { ...next, blocks }
          }
          inserted = merged
          blocks.splice(state.position, 1)
          blockIndexes.delete(key)
          for (const entry of blockIndexes.values()) {
            if (entry.position > state.position) {
              entry.position--
            }
          }
          break
        }
      }
      let position = blocks.length
      for (const [key, state] of blockIndexes) {
        if (key > event.index) {
          position = Math.min(position, state.position)
          state.position++
        }
      }
      blockIndexes.set(event.index, { position })
      blocks.splice(position, 0, inserted)
      return { ...next, blocks }
    }
    case 'content_block_delta': {
      const state = blockIndexes.get(event.index)
      if (!state || state.stopped) {
        return next
      }
      const { delta } = event
      const { replay } = state
      return updateBlock(next, state.position, (block) => {
        if (block.type === 'tool_use' && delta.type === 'input_json_delta') {
          const json = block.partialJson ?? ''
          return { ...block, partialJson: json + replaySuffix(replay, 'json', json, delta.partial_json) }
        }
        if (block.type === 'text' && delta.type === 'text_delta') {
          return { ...block, text: block.text + replaySuffix(replay, 'text', block.text, delta.text) }
        }
        if (block.type === 'thinking' && delta.type === 'thinking_delta') {
          return { ...block, thinking: block.thinking + replaySuffix(replay, 'text', block.thinking, delta.thinking) }
        }
        if (block.type === 'thinking' && delta.type === 'signature_delta') {
          const signature = block.signature ?? ''
          return { ...block, signature: signature + replaySuffix(replay, 'signature', signature, delta.signature) }
        }
        if (block.type === 'text' && delta.type === 'citations_delta') {
          if (replay && block.citations?.[replay.citations++]?.url === delta.citation.url) {
            return block
          }
          return { ...block, citations: [...(block.citations ?? []), delta.citation] }
        }
        return block
      })
    }
    case 'content_block_stop': {
      const state = blockIndexes.get(event.index)
      if (!state || state.stopped) {
        return next
      }
      state.stopped = true
      const index = state.position
      const call = next.blocks[index]
      if (call?.type === 'tool_use' && call.partialJson !== undefined) {
        return updateBlock(next, index, () => parseFunctionCall({ ...call, arguments: call.partialJson }))
      }
      return updateBlock(next, index, (block) =>
        block.type === 'thinking' && block.startedAt !== undefined && block.endedAt === undefined
          ? { ...block, endedAt: now }
          : block
      )
    }
    case 'message_delta':
      return {
        ...next,
        stopReason: event.delta.stop_reason,
        stopDetails: event.delta.stop_details,
        usage: event.usage ?? next.usage,
      }
    default:
      return next
  }
}

export function applyProviderActivity(
  reply: AssistantMessage,
  activity: import('../api/types.js').ProviderActivity,
  now: number,
  start = 0
): AssistantMessage {
  const index = reply.blocks.findIndex((block, i) => i >= start && block.type === 'provider_activity' && block.id === activity.id)
  if (index >= 0) {
    return updateBlock(reply, index, () => activity)
  }
  const blocks = [...reply.blocks]
  const last = blocks.at(-1)
  if (blocks.length > start && last?.type === 'thinking' && last.endedAt === undefined) {
    blocks[blocks.length - 1] = { ...last, endedAt: now }
  }
  // Grounding metadata and completed tool snapshots can follow the final text.
  let position = blocks.length
  while (activity.status !== 'wip' && position > start && blocks[position - 1].type === 'text') {
    position--
  }
  blocks.splice(position, 0, activity)
  return { ...reply, blocks }
}

/**
 * 回复结束：未结束的思考块以当前时间收尾。
 * 安全拒绝（stop_reason: refusal）时已下发的思考与正文不能撤回，按协议要求由客户端丢弃，只保留工具块。
 */
export const settleReply = (
  reply: AssistantMessage,
  status: Extract<ReplyStatus, 'done' | 'stopped' | 'error'>,
  now: number,
  error?: AssistantMessage['error']
): AssistantMessage => {
  const blocks = reply.blocks.flatMap((block): ReplyBlock[] => {
    if (reply.stopReason === 'refusal' && (block.type === 'thinking' || block.type === 'text')) {
      return []
    }
    return block.type === 'thinking' && block.startedAt !== undefined && block.endedAt === undefined
      ? [{ ...block, endedAt: now }]
      : [block]
  })
  const matched = new Set(
    blocks.flatMap((block) => (block.type === 'tool_result' ? [block.tool_use_id] : []))
  )
  const unresolved = blocks.filter(
    (block): block is ToolCallPart => block.type === 'tool_use' && !matched.has(block.id)
  )
  if (unresolved.length) {
    const resultStatus = status === 'stopped' ? 'stopped' : 'failed'
    const content = translateCurrentMessage(
      resultStatus === 'stopped' ? 'workspaceStopped' : 'workspaceBadCall'
    )
    blocks.push(
      ...unresolved.map(
        (call): ToolResultPart => ({
          type: 'tool_result',
          tool_use_id: call.id,
          status: resultStatus,
          content,
        })
      )
    )
  }
  return { ...reply, status, error, blocks, summarizing: undefined }
}

/** 回复里所有文本块拼起来，用于复制与判断是否有回答 */
export const getReplyText = (reply: AssistantMessage) =>
  reply.blocks.map((block) => (block.type === 'text' ? block.text : '')).join('')

/** 推理可能在生成第一个正文 Token 前耗尽预算，保留截断状态供续写。 */
export const shouldReportNoContent = (
  protocol: AssistantMessage['protocol'],
  reply: AssistantMessage
) =>
  protocol !== 'anthropic' &&
  reply.stopReason !== 'refusal' &&
  reply.stopReason !== 'max_tokens' &&
  !getReplyText(reply).trim()

/**
 * 只有正常达到输出上限或被停止的回复可续写，报错回复不能续写。
 * 末条限制由调用方判断。达到上限时仅允许复用已有结果的工作区调用。
 * 本轮含服务端工具调用或结果（含 READ_LINK 和孤立结果块）的回复不能续写。
 * 服务端模板提示不能作为续写前缀。
 */
export const canContinueReply = (reply: AssistantMessage): boolean => {
  const truncated = reply.status === 'done' && reply.stopReason === 'max_tokens'
  const completed = new Set(
    reply.blocks.flatMap((block) =>
      block.type === 'tool_result' && block.status === 'done' ? [block.tool_use_id] : []
    )
  )
  if (
    !reply.prefix ||
    reply.stopReason === 'refusal' ||
    reply.stopReason === 'tool_use' ||
    reply.blocks.some(
      (block) =>
        (block.type === 'tool_use' && (!truncated || !completed.has(block.id))) ||
        block.type === 'server_tool_use' ||
        block.type === 'web_search_tool_result' ||
        block.type === 'web_fetch_tool_result' ||
        (block.type === 'text' && block.isTemplate)
    )
  ) {
    return false
  }
  return reply.status === 'stopped' || truncated
}

/**
 * 已结束或停止且有回答文本的回复才放进上下文；被安全拒绝的轮次不回传。
 * 服务端模板提示不进入上下文。
 */
const isUsableReply = (message: Message): message is AssistantMessage =>
  message.role === 'assistant' &&
  (message.status === 'done' || message.status === 'stopped') &&
  message.blocks.filter((call) => call.type === 'tool_use').every((call) => message.blocks.some((block) => block.type === 'tool_result' && block.tool_use_id === call.id)) &&
  message.stopReason !== 'refusal' &&
  !message.blocks.some((block) => block.type === 'text' && block.isTemplate) &&
  (getReplyText(message) !== '' || message.blocks.some((block) => block.type === 'tool_result'))

/** 有文件时用内容块数组：先文件后文本，文件按 Files API 的 file_id 引用 */
const toUserParam = ({ content, files }: UserMessage): MessageParam => {
  const blocks = toFileBlocks(files)
  return blocks.length === 0
    ? { role: 'user', content }
    : {
        role: 'user',
        content: [...blocks, ...(content ? [{ type: 'text' as const, text: content }] : [])],
      }
}

/**
 * assistant 的内容块按历史与续写场景转换：
 * - 默认省略历史思考；明确要求保留的同模型历史与续写可携带非空白思考；
 * - 文本块去掉 citations（服务端忽略）。相邻文本直接拼接，被思考或工具隔开的文本用空行连接；
 *   省略历史思考后仍保留其前后正文的空行；
 * - 服务端工具只保留 kind 为 read_link 的块，客户端工具由外层按轮次配对；
 * - 阅读链接结果原样回传，保留 signature：服务端解密后将页面拼回该轮提问末尾；
 */
const toAssistantParam = (
  { blocks }: AssistantMessage,
  prefix = false,
  thinking = false,
  gemini = false
): Extract<MessageParam, { role: 'assistant' }> => {
  const content: AssistantBlockParam[] = []
  // 成功阅读的网页靠签名恢复正文；缺少有效签名时，调用与结果都不回传。
  const unsignedReadLinks = new Set(
    blocks.flatMap((block) =>
      block.type === 'web_fetch_tool_result' &&
      block.kind === 'read_link' &&
      block.content.type === 'web_fetch_result' &&
      !block.signature?.trim()
        ? [block.tool_use_id]
        : []
    )
  )
  /** 正在拼接的文本块；遇到任何非文本块（含不回传的思考块）就结束 */
  let text: TextBlockParam | null = null
  for (const block of blocks) {
    // 空思考不改变续写位置，也不应把两段正文隔开，导致后端额外插入空行。
    if (prefix && block.type === 'thinking' && !block.thinking.trim()) {
      continue
    }
    if (block.type === 'text') {
      if (text) {
        text.text += block.text
      } else {
        const previous = content.at(-1)
        text = {
          type: 'text',
          text: `${previous?.type === 'text' ? '\n\n' : ''}${block.text}`,
        }
        content.push(text)
      }
      continue
    }
    text = null
    if (prefix && thinking && block.type === 'thinking' && (!block.summary || (block.signature && blocks.some(b => b.type === 'tool_use')))) {
      // 仅保留调用方明确请求的推理内容。
      const { type, thinking, signature } = block
      content.push({ type, thinking, signature: signature ?? '' })
    } else if (
      block.type === 'tool_use' &&
      !block.partialJson &&
      block.input &&
      typeof block.input === 'object'
    ) {
      content.push({ type: 'tool_use', id: block.id, name: block.name, input: block.input, ...(gemini && block.thoughtSignature ? { thoughtSignature: block.thoughtSignature } : {}) })
    } else if (
      block.type === 'server_tool_use' &&
      block.kind === 'read_link' &&
      !unsignedReadLinks.has(block.id)
    ) {
      const { type, id, name, input, kind } = block
      content.push({ type, id, name, input, kind })
    } else if (
      block.type === 'web_fetch_tool_result' &&
      block.kind === 'read_link' &&
      !unsignedReadLinks.has(block.tool_use_id)
    ) {
      content.push(block)
    }
  }
  return {
    role: 'assistant',
    content: content.filter((block) => block.type !== 'text' || block.text !== ''),
  }
}

/** 历史中会进入请求上下文的轮次：提问后紧跟可用回答的才保留 */
export const getContextRounds = (history: Message[]): [UserMessage, AssistantMessage][] => {
  const rounds: [UserMessage, AssistantMessage][] = []
  for (let i = 0; i + 1 < history.length; i++) {
    const [user, reply] = [history[i], history[i + 1]]
    if (user.role === 'user' && isUsableReply(reply)) {
      rounds.push([user, reply])
      i++
    }
  }
  return rounds
}

/** 每轮以连续的结果块为界。仅回传本轮能配对的调用，过滤停止时的残缺参数和孤立结果。 */
function appendToolBlocks(
  output: MessageParam[], reply: AssistantMessage, prefix: boolean, thinking: boolean,
  includeTools: boolean, gemini: boolean,
  allowed?: (reply: AssistantMessage, result: ToolResultPart) => boolean
) {
  const blocks = includeTools ? reply.blocks : reply.blocks.filter((block) => block.type !== 'tool_use' && block.type !== 'tool_result')
  let index = 0
  while (index < blocks.length) {
    const pending: ReplyBlock[] = []
    while (index < blocks.length && blocks[index].type !== 'tool_result') {
      pending.push(blocks[index++])
    }
    const results = new Map<string, ToolResultPart>()
    while (index < blocks.length && blocks[index].type === 'tool_result') {
      const result = blocks[index++]
      if (result.type === 'tool_result') {
        results.set(result.tool_use_id, result)
      }
    }
    const assistant = toAssistantParam({ ...reply, blocks: pending }, prefix, thinking, gemini)
    const matched: import('../api/types.js').ToolResultBlock[] = []
    assistant.content = assistant.content.filter((block) => {
      if (block.type !== 'tool_use') {
        return true
      }
      const result = results.get(block.id)
      if (!result || (allowed && !allowed(reply, result))) {
        return false
      }
      results.delete(block.id)
      matched.push({ type: 'tool_result', tool_use_id: block.id, content: result.content })
      return true
    })
    const hasContent = assistant.content.some((block) =>
      block.type === 'text' ? !!block.text.trim() : block.type === 'thinking' && !!block.thinking.trim()
    )
    if (matched.length || hasContent) {
      output.push(assistant)
    }
    if (matched.length) {
      output.push({ role: 'user', content: matched })
    }
  }
}

/** 保留原始轮次边界，压缩时工具调用、结果和对应提问必须一起处理。 */
export const buildRequestTurns = (
  history: Message[],
  question: UserMessage,
  prefix?: AssistantMessage,
  thinking = prefix?.thinking ?? false,
  latestReminder?: string,
  preserveReasoning?: (reply: AssistantMessage) => boolean,
  includeTools: boolean | ((reply: AssistantMessage) => boolean) = true,
  protocol?: AssistantMessage['protocol'],
  sameRoute: (reply: AssistantMessage) => boolean = () => true,
  allowed?: (reply: AssistantMessage, result: ToolResultPart) => boolean
) => {
  const canReplay = (reply: AssistantMessage) =>
    typeof includeTools === 'function' ? includeTools(reply) : includeTools
  const rounds = []
  for (const [user, reply] of getContextRounds(history)) {
    // 历史提问没有文字、附件也都没有 serverId 时，提问为空，连同回答一起省略。
    if (!user.content && toFileBlocks(user.files).length === 0) {
      continue
    }
    const preserve = preserveReasoning?.(reply) === true
    const messages: MessageParam[] = [toUserParam(user)]
    appendToolBlocks(
      messages,
      reply,
      preserve,
      preserve,
      canReplay(reply),
      protocol === 'gemini' && sameRoute(reply),
      allowed
    )
    if (messages.length > 1) {
      rounds.push({ user, reply, messages })
    }
  }
  const current: MessageParam[] = [toUserParam(question)]
  if (prefix?.prefix) {
    appendToolBlocks(current, prefix, true, thinking, canReplay(prefix), protocol === 'gemini', allowed)
  }
  return { rounds, current, latestReminder }
}

export type RequestTurns = ReturnType<typeof buildRequestTurns>

export function joinRequestTurns({ rounds, current, latestReminder }: RequestTurns) {
  const messages: MessageParam[] = []
  let previousReminder: string | undefined
  const appendReminder = (reminder: string | undefined) => {
    if (reminder && reminder !== previousReminder) {
      messages.push({ role: 'latest_reminder', content: reminder })
      previousReminder = reminder
    }
  }
  for (const round of rounds) {
    appendReminder(round.reply.latestReminder)
    messages.push(...round.messages)
  }
  appendReminder(latestReminder)
  messages.push(...current)
  return messages
}

export const toRequestMessages = (...args: Parameters<typeof buildRequestTurns>) =>
  joinRequestTurns(buildRequestTurns(...args))

/** 思考用时（秒），至少 1 秒 */
export const getThinkingSeconds = (startedAt: number, endedAt: number) =>
  Math.max(1, Math.round((endedAt - startedAt) / 1000))
