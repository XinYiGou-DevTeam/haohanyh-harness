import { canSelectModel, type Kind } from '../connections.js'
import type { ImageTask } from '../images/store.js'
import {
  connectionSettings,
  getChatModelContext,
  useSettings,
  type AppMode,
  type Settings,
} from '../settings.js'
import { getSessionMode, matchesSessionMode } from './branches.js'
import type { Session, SessionModel, SessionModels } from './types.js'

export function modelsForTurn(mode: AppMode, settings: Settings): SessionModels {
  const models: SessionModels = {}
  if (mode !== 'image') {
    models.chat = { connectionId: settings.chatId, model: settings.chatModel }
  }
  if (mode !== 'chat') {
    models.image = { connectionId: settings.imageId, model: settings.imageModel }
  }
  return models
}

/** 旧会话按请求创建顺序恢复。进阶模式的生图连接只记录在图片任务里。 */
export function restoreSessionModels(session: Session, tasks: Record<string, ImageTask>) {
  const mode = getSessionMode(session)
  if (!mode || session.models) {
    return session
  }
  const models: SessionModels = {}
  const kind = mode === 'image' ? 'image' : 'chat'
  for (let i = session.messages.length - 1; i >= 0; i--) {
    const reply = session.messages[i]
    if (reply.role !== 'assistant' || !matchesSessionMode(mode, reply)) {
      continue
    }
    if (!models[kind] && reply.model) {
      models[kind] = { connectionId: reply.connectionId ?? '', model: reply.model }
    }
    if (mode === 'advanced' && !models.image) {
      const task = tasks[reply.id]
      if (task?.association.sessionId === session.id) {
        const { connectionId, model } = task.config
        models.image = { connectionId: connectionId ?? '', model }
      }
    }
    if (models[kind] && (mode !== 'advanced' || models.image)) {
      break
    }
  }
  return models.chat || models.image ? { ...session, models } : session
}

/** 只有模型名的历史记录必须唯一匹配，已知连接失效时不能把消息改发给另一家。 */
function resolveConnection(settings: Settings, kind: Kind, selected: SessionModel) {
  const matches = settings.connections.filter(
    (c) =>
      (!selected.connectionId || c.id === selected.connectionId) &&
      canSelectModel(c, kind, selected.model)
  )
  return matches.length === 1 ? matches[0].id : ''
}

/** 联网搜索没有用户开关：Anthropic 协议且模型声明支持 DeepSeek 扩展与搜索时始终声明搜索工具。 */
export const searchEnabled = (
  protocol: Settings['chatProtocol'],
  cap: ReturnType<typeof getChatModelContext>['cap']
) => protocol === 'anthropic' && !!cap.supportsDeepseekExtensions && !!cap.supportsSearch

/** 输入框与请求共用同一份选择，不改写新对话的默认设置。 */
export function settingsForModels(
  models?: SessionModels,
  defaults = useSettings.getState()
): Settings {
  if (!models) {
    const { cap } = getChatModelContext(defaults)
    return { ...defaults, search: searchEnabled(defaults.chatProtocol, cap) }
  }
  const { chat, image } = models
  const selected = connectionSettings(
    defaults.connections,
    chat ? resolveConnection(defaults, 'chat', chat) : defaults.chatId,
    image ? resolveConnection(defaults, 'image', image) : defaults.imageId,
    chat?.model ?? defaults.chatModel,
    image?.model ?? defaults.imageModel
  )
  const settings = { ...defaults, ...selected }
  const { parameters, thinking, cap } = getChatModelContext(settings)
  return { ...settings, ...parameters, thinking, search: searchEnabled(settings.chatProtocol, cap) }
}

export const hasRequiredModels = (mode: AppMode, settings: Settings) =>
  (mode === 'image' || !!(settings.apiKey && settings.chatModel)) &&
  (mode === 'chat' || !!(settings.imageKey && settings.imageModel))
