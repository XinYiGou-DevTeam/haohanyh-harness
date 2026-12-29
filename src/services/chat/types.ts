import { getSessionMode } from './branches.js'
import type { TranslationMessage } from '../../i18n/index.js'
import type { ApiErrorKind } from '../api/client.js'
import type {
  ChatModel,
  MessageUsage,
  ServerToolBlock,
  StopDetails,
  StopReason,
  TextCitation,
  ToolUseBlock,
  ToolResultBlock,
} from '../api/types.js'
import type { PermissionMode } from '../tools/registry.js'

/**
 * 消息附件。id 是本地标识（IndexedDB files 表的主键，原件按它存储，所有引用同一 id 的消息共用一份），
 * 导入的附件沿用导出产物里的文件 ID；本地没有原件的附件只展示文件名，不进入请求。
 * serverId 是 Files API 返回的 file_id，导入的数据或尚未上传成功的文件为 null，发送前补传。
 */
export type FileAttachment = {
  id: string
  serverId: string | null
  /** 当前 serverId 对应的上传图片已确认符合长边限制。旧记录缺少此字段。 */
  imageSizeChecked?: boolean
  name: string
  size: number
  /** 附件类别；导入时沿用归档的 is_image，不由 MIME 识别结果决定。 */
  isImage: boolean
  /** 具体 MIME；导入时没有原件或无法识别的为空字符串，不影响图片身份。 */
  mimeType: string
}

/** 本地消息的分支关系；字段缺省时按线性消息列表处理。 */
type MessageBranch = {
  parentId?: string | null
  /** 当前选中的下一条消息；切换版本时保留每条分支原有的选择。 */
  selectedChildId?: string
}

export type UserMessage = MessageBranch & {
  id: string
  role: 'user'
  materialId?: string
  content: string
  files: FileAttachment[]
  createdAt: number
}

/** 思考块：thinking_delta 累积，签名随 signature_delta 到达；仅在协议和同一连接的模型明确要求时回传历史思考 */
export type ThinkingPart = {
  type: 'thinking'
  thinking: string
  summary?: boolean
  signature?: string
  /** content_block_start 的时间；没有事件时间的历史块缺省 */
  startedAt?: number
  /** content_block_stop（或回复结束）的时间 */
  endedAt?: number
  /** 仅有耗时、没有事件时间时保存秒数。 */
  elapsedSeconds?: number
}

/** 文本块：text_delta 累积，citations_delta 追加引用 */
export type TextPart = {
  type: 'text'
  text: string
  citations?: TextCitation[]
  /** 服务端提示文案，仅用于展示，不作为模型回答参与上下文或续写。 */
  isTemplate?: boolean
}

export type ToolCallPart = ToolUseBlock & { partialJson?: string; pluginName?: string }
export type ToolResultPart = ToolResultBlock & {
  /** A side effect was submitted, even if its eventual outcome is unknown. */
  submitted?: boolean
  plugin?: import('../plugins/catalog.js').PluginCall
  observation?: 'pure' | 'workspace'
  origin?: 'builtin' | 'plugin' | 'undeclared'
  workspaceId?: string
  status: 'done' | 'rejected' | 'failed' | 'stopped'
}
export type ReplyBlock = ThinkingPart | TextPart | ServerToolBlock | ToolCallPart | ToolResultPart

/**
 * pending：已发出请求，还没收到事件；streaming：正在接收；
 * done：收到 message_stop；stopped：用户停止或页面关闭；error：请求或流出错
 */
export type ReplyStatus = 'pending' | 'streaming' | 'done' | 'stopped' | 'error'

/** 仅在当前路径的前缀仍以 throughId 结束时复用。原始消息始终保留。 */
export type ChatMemory = {
  throughId: string
  rounds: number
  kind: 'summary' | 'excerpt'
  /** 含工作区工具观察的摘要只能在该工作区内复用。 */
  toolWorkspaceId?: string
  /** 摘要输入过长，已从原文中摘取部分内容，或沿用了这样的摘要。 */
  partial?: boolean
  /** 仅供本轮参考的原文，下一轮根据新问题重新检索。 */
  quotes?: string
  text: string
}

export type AssistantMessage = MessageBranch & {
  id: string
  role: 'assistant'
  createdAt: number
  /** 未记录模型时为 null，续写使用当前默认模型。 */
  model: ChatModel | null
  mode?: import('../settings.js').AppMode
  connectionId?: string
  connectionRevision?: string
  protocol?: import('../settings.js').ChatProtocol
  baseUrl?: string
  /** 请求时是否开启深度思考 */
  thinking?: boolean
  /** The provider reported reasoning activity, even if it returned no visible text. */
  reasoningUsed?: boolean
  /** 用户提交本轮时选择的思考强度，仅在网关明确支持时由适配层映射。 */
  thinkingLevel?: import('../settings.js').ThinkingLevel
  thinkingBudget?: number
  contextBudget?: number
  maxOutputTokens?: number
  contextTrimmed?: boolean
  contextMemory?: ChatMemory
  /** 本次工具调用实际使用的目录，切换目录后不再回传旧调用与结果。 */
  toolWorkspaceId?: string
  pluginUsage?: import('../plugins/catalog.js').PluginUsage
  summarizing?: boolean
  toolResultsShortened?: boolean
  capabilitySnapshot?: import('../settings.js').ModelCapabilityOverride
  /** Disclosure facts retained across continuations. Never select a route or replay as content. */
  runtime?: import('../harness/types.js').RuntimeSnapshot
  /** 请求时是否声明 deepseek_web_search，由协议与模型能力决定；未声明时仍声明 deepseek_read_url */
  search?: boolean
  /** 本轮请求的系统信息快照；各回答版本独立保存，续写沿用。历史消息中缺省的快照保持为空。 */
  latestReminder?: string
  /** 是否允许作为续写前缀；仍需满足回复状态与内容限制。 */
  prefix: boolean
  status: ReplyStatus
  /** 可识别的内容块按接收顺序排列；续写产生的块追加在已有块之后 */
  blocks: ReplyBlock[]
  stopReason?: StopReason
  stopDetails?: StopDetails
  /** 最近一次请求的用量，续写后更新 */
  usage?: MessageUsage
  error?: {
    /** upload：发送前补传附件失败，请求没有发出 */
    kind: ApiErrorKind | 'upload'
    message: string
    status?: number
    localMessage?: TranslationMessage
    /** 仅 upload：重新上传是否可能成功（网络、限流、服务端繁忙）；过大、格式不支持为 false */
    retryable?: boolean
  }
}

export type Message = UserMessage | AssistantMessage

/** 只记录模型与连接标识，密钥和协议从当前连接配置读取。 */
export type SessionModel = { connectionId: string; model: string }
export type SessionModels = { chat?: SessionModel; image?: SessionModel }

export type Session = {
  permissionMode?: PermissionMode
  id: string
  title: string
  /** 浏览器保存的目录句柄 ID。目录名只用于展示和兼容早期会话。 */
  workspaceId?: string
  workspaceName?: string
  /** 首次成功回复可替换临时标题。旧记录仅在标题为空时允许补齐。 */
  titlePending?: boolean
  createdAt: number
  updatedAt: number
  /** 下一轮使用的模型，包含尚未发送的手动选择。 */
  models?: SessionModels
  /** 包含所有分支的消息，按创建顺序存储。 */
  messages: Message[]
  /** undefined 表示线性消息列表；null 表示空会话。 */
  rootMessageId?: string | null
}

/** 会话列表元数据；消息只在打开会话时加载。 */
export type SessionSummary = Pick<
  Session,
  'id' | 'title' | 'titlePending' | 'workspaceId' | 'workspaceName' | 'createdAt' | 'updatedAt'
> & {
  /** 已使用的模型 ID。旧摘要缺少此字段，空数组表示已检查过但没有模型记录。 */
  usedModels?: string[]
  sessionMode?: import('../settings.js').AppMode
}

/** 旧消息可能只在请求快照里记录了模型。 */
export function replyModelId({ model, runtime }: AssistantMessage) {
  return model || runtime?.profile.request || runtime?.profile.configured || runtime?.provider
}

/** 包含所有分支，按最近使用去重。切回用过的模型时置顶，未发送的新选择不计入。 */
export function sessionModelIds(session: Session): string[] {
  const used = new Set<string>()
  for (let i = session.messages.length - 1; i >= 0; i--) {
    const reply = session.messages[i]
    if (reply.role !== 'assistant' || reply.status !== 'done') {
      continue
    }
    const model = replyModelId(reply)
    if (model?.trim()) {
      used.add(model.trim())
    }
  }
  const current = session.models?.chat?.model ?? session.models?.image?.model
  return current && used.delete(current) ? [current, ...used] : [...used]
}

/** 显式提取字段，避免将完整会话的消息带进列表。 */
export const toSessionSummary = (session: Session | SessionSummary): SessionSummary => ({
  id: session.id,
  title: session.title,
  titlePending: session.titlePending,
  workspaceId: session.workspaceId,
  workspaceName: session.workspaceName,
  createdAt: session.createdAt,
  updatedAt: session.updatedAt,
  ...('messages' in session
    ? session.messages.length ? { sessionMode: getSessionMode(session) } : {}
    : session.sessionMode ? { sessionMode: session.sessionMode } : {}),
  usedModels: 'messages' in session ? sessionModelIds(session) : session.usedModels,
})
