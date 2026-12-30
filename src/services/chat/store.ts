import {
  canSelectModel,
  recordOutcome,
  classifyError,
  selectModel,
  type Kind,
} from '../connections.js'
import { checkedThinking } from '../models/reasoning.js'
import { translateCurrentMessage } from '../../i18n/messages.js'
import { canInvokeSkills, state as enhanceState, waitForActivation } from '../enhance/state.js'
import { adoptSkills, clearSelections, loadSkills } from '../harness/skills.js'
import { withoutSkills } from './skillText.js'
import { usageMeter } from '../enhance/usage.js'
import { discovery } from '../enhance/mcp.js'
import { requestProfile } from '../harness/capabilities.js'
import { planPrompt } from '../harness/prompt.js'
import {
  historyState,
  messageTools,
  previouslyCompacted,
  runtimeForAttempt,
  withResponseMetadata,
  workspaceFacts,
} from '../harness/runtime.js'
import type { ReportMetadata } from '../api/responseMetadata.js'
import {
  generateAndStoreImages,
  imageConfig,
  persistReferenceBlob,
  removeSessionImages,
  stopImageGeneration,
  useImageStore,
  type ImageAsset,
} from '../images/store.js'
import {
  continueImageInstruction,
  extraReferenceInstruction,
  lastMaterial,
  parseStudio,
  studioMessages,
  studioInstruction,
  visibleStudioText,
  wantsTextOnly,
} from './studio.js'
import { create } from 'zustand'
import { getAbortReason, throwIfAborted } from '../../utils/abort.js'
import { createId } from '../../utils/id.js'
import { isPageCurrent } from '../pageOwnership.js'
import { ApiError, streamMessage } from '../api/client.js'
import type { MessageParam, TextCitation } from '../api/types.js'
import {
  extractFileIds,
  getFileErrorCode,
  isContextOverflow,
  isRetryableApiError,
} from '../api/errors.js'
import {
  cancelUpload,
  checkImageFileIds,
  describeUploadError,
  uploadAttachment,
  useUploads,
} from '../attachments.js'
import { getChatModelContext, useSettings, type AppMode, type Settings } from '../settings.js'
import {
  hasRequiredModels,
  modelsForTurn,
  restoreSessionModels,
  settingsForModels,
} from './sessionModels.js'
import {
  appendBranch,
  getSessionMode,
  getVisibleMessages,
  matchesSessionMode,
  normalizeSession,
  selectVersion,
} from './branches.js'
import type { ChatRequest, ChatDelta } from '../api/openai.js'
import * as db from './db.js'
import { functionTools } from '../api/toolPayload.js'
import { candidates, fitPlugins, replayable, type Binding } from '../plugins/catalog.js'
import { toolDefinitions, type PermissionMode } from '../tools/registry.js'
import { runToolRound, submittedActions } from '../tools/loop.js'
import { confirmToolUse } from '../tools/confirmation.js'
import {
  authorized,
  forgetWorkspace,
  registerWorkspace,
  setActiveWorkspace,
  useWorkspace,
  watchWorkspace,
} from '../workspace/store.js'
import { sessionWorkspaceLookup } from './sessionGroups.js'
import {
  clearAllDrafts,
  clearDraft,
  clearSentDraft,
  getDraft,
  prepareDraftMessage,
  restoreDraftSkills,
  setDraftMaterial,
} from './drafts.js'
import { ResponseBlocks } from './responseBlocks.js'
import {
  fitResults,
  shortenResults,
  estimateTokens,
  historyAttachments,
  prepareChatContext,
  resolveHistoryFiles,
} from './context.js'
import { summarizeHistory } from './summarize.js'
import { createLatestReminder } from './latestReminder.js'
import { cleanTitle, needsTitle, splitTitle, trimReplyEnd } from './title.js'
import {
  applyEvent,
  type MessageBlockState,
  parseFunctionCall,
  applyProviderActivity,
  canContinueReply,
  getContextRounds,
  getReplyText,
  settleReply,
  shouldReportNoContent,
  buildRequestTurns,
  joinRequestTurns,
} from './reply.js'
import {
  toSessionSummary,
  type AssistantMessage,
  type FileAttachment,
  type Message,
  type Session,
  type SessionSummary,
  type UserMessage,
} from './types.js'

/** 保留最近打开的详情；当前会话、生成中及尚未成功保存的会话不淘汰。 */
const SESSION_CACHE_LIMIT = 5
/** 安全审核固定开启，所有请求都走扩展模式 */
const SAFETY_CHECK = { level: 'high' } as const
/** 服务端判定 file_id 失效后，重新补传并重发的最多次数（不含首次请求） */
const FILE_RETRY_LIMIT = 2
/** 退避基数，第 n 次重试等待 2^n 倍；连续失败达到上限就放弃，把原始报错展示出来 */
const FILE_RETRY_BASE_DELAY = 1000

type ChatState = {
  ready: boolean
  initError: boolean
  /** 历史导入或全部删除期间锁定交互，提交成功前仍展示原有记录。 */
  importingHistory: boolean
  /** 仅列表元数据，按 updatedAt 降序；流式消息更新不会改变此数组。 */
  sessions: SessionSummary[]
  sessionCache: Record<string, Session>
  sessionLoadErrors: Record<string, boolean>
  sessionSaveErrors: Record<string, boolean>
  /** null 表示新对话（欢迎页） */
  activeId: string | null
  draftPermissionMode?: PermissionMode
  /** 正在生成回复的会话 */
  streaming: Record<string, AbortController>
}

export const useChatStore = create<ChatState>(() => ({
  ready: false,
  initError: false,
  importingHistory: false,
  sessions: [],
  sessionCache: {},
  sessionLoadErrors: {},
  sessionSaveErrors: {},
  activeId: null,
  streaming: {},
}))

const { getState: get, setState: set } = useChatStore

const sortSessions = (sessions: SessionSummary[]) =>
  [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)

const getSession = (id: string) => {
  const cache = get().sessionCache
  return Object.hasOwn(cache, id) ? cache[id] : undefined
}

const getStreamController = (id: string) => {
  const streams = get().streaming
  return Object.hasOwn(streams, id) ? streams[id] : undefined
}

const sameSummary = (a: SessionSummary, b: SessionSummary) =>
  a.title === b.title &&
  a.titlePending === b.titlePending &&
  a.workspaceId === b.workspaceId &&
  a.workspaceName === b.workspaceName &&
  a.createdAt === b.createdAt &&
  a.updatedAt === b.updatedAt

const sessionAccess = new Map<string, number>()
const unsavedSessions = new Set<string>()
/** 保存失败时保留原件，重试成功后才释放。 */
const pendingFiles = new Map<string, db.StoredFile[]>()
const deletingSessions = new Set<string>()
const deletionTasks = new Set<Promise<boolean>>()
const streamFlushes = new Map<string, () => void>()
let accessSequence = 0
let historyEpoch = 0
let initTask: Promise<void> | undefined
const sessionLoads = new Map<string, { promise: Promise<void> }>()

const touchSession = (id: string) => sessionAccess.set(id, ++accessSequence)

const trimSessionCache = () => {
  const state = get()
  const ids = Object.keys(state.sessionCache)
  if (ids.length <= SESSION_CACHE_LIMIT) {
    return
  }
  const removable = ids
    .filter(
      (id) =>
        id !== state.activeId &&
        !Object.hasOwn(state.streaming, id) &&
        !unsavedSessions.has(id) &&
        !deletingSessions.has(id)
    )
    .sort((a, b) => (sessionAccess.get(a) ?? 0) - (sessionAccess.get(b) ?? 0))
  const evicted = new Set(removable.slice(0, ids.length - SESSION_CACHE_LIMIT))
  for (const id of evicted) {
    sessionAccess.delete(id)
  }
  if (evicted.size > 0) {
    set({
      sessionCache: Object.fromEntries(
        Object.entries(state.sessionCache).filter(([id]) => !evicted.has(id))
      ),
    })
  }
}

const updateSession = (id: string, update: (session: Session) => Session) =>
  set((state) => {
    const previous = Object.hasOwn(state.sessionCache, id) ? state.sessionCache[id] : undefined
    if (!previous) {
      return state
    }
    const session = update(previous)
    if (session === previous) {
      return state
    }
    return {
      sessionCache: { ...state.sessionCache, [id]: session },
      sessions:
        sameSummary(previous, session) && previous.models === session.models
          ? state.sessions
          : sortSessions(
              state.sessions.map((summary) =>
                summary.id === id ? toSessionSummary(session) : summary
              )
            ),
    }
  })

const updateReply = (sessionId: string, reply: AssistantMessage) =>
  updateSession(sessionId, (session) => ({
    ...session,
    messages: session.messages.map((message) =>
      message.id === reply.id
        ? { ...reply, parentId: message.parentId, selectedChildId: message.selectedChildId }
        : message
    ),
  }))

const persist = (sessionId: string) => {
  if (!isPageCurrent()) {
    return
  }
  const session = getSession(sessionId)
  if (session) {
    unsavedSessions.add(sessionId)
    if (deletingSessions.has(sessionId)) {
      return
    }
    const epoch = historyEpoch
    const files = pendingFiles.get(sessionId)
    void db
      .saveSession(session, files)
      .then(() => {
        if (epoch !== historyEpoch || !getSession(sessionId)) {
          return
        }
        if (pendingFiles.get(sessionId) === files) {
          pendingFiles.delete(sessionId)
        }
        if (getSession(sessionId) === session) {
          unsavedSessions.delete(sessionId)
          set((state) => ({
            sessionSaveErrors: Object.fromEntries(
              Object.entries(state.sessionSaveErrors).filter(([id]) => id !== sessionId)
            ),
          }))
          trimSessionCache()
        }
      })
      .catch((error: unknown) => {
        db.reportStorageError('save session')(error)
        if (epoch === historyEpoch && getSession(sessionId)) {
          set((state) => ({
            sessionSaveErrors: { ...state.sessionSaveErrors, [sessionId]: true },
          }))
        }
      })
  }
}

export const retrySaveSessions = () => {
  if (!get().importingHistory) {
    unsavedSessions.forEach(persist)
  }
}

/** 离开前先合并尚未绘制的增量；隐藏期间浏览器可能暂停动画帧。 */
export const bindChatPersistence = () => {
  const save = () => {
    if (get().importingHistory) {
      return
    }
    for (const [id, flush] of streamFlushes) {
      flush()
      persist(id)
    }
    for (const id of unsavedSessions) {
      if (!streamFlushes.has(id)) {
        persist(id)
      }
    }
  }
  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      save()
    }
  }
  document.addEventListener('visibilitychange', onVisibilityChange)
  window.addEventListener('pagehide', save)
  return () => {
    document.removeEventListener('visibilitychange', onVisibilityChange)
    window.removeEventListener('pagehide', save)
  }
}

/** 按当前设置创建回复：thinking 对应推理强度，search 由模型能力决定。 */
const createReply = (mode: AppMode, settings: Settings): AssistantMessage => {
  const { thinking, thinkingLevel, search } = settings
  const protocol = settings.chatProtocol
  const { cap: capability } = getChatModelContext(settings)
  return {
    id: createId(),
    role: 'assistant',
    createdAt: Date.now(),
    mode,
    connectionRevision: settings.connections.find(
      (c) => c.id === (mode === 'image' ? settings.imageId : settings.chatId)
    )?.revision,
    connectionId: mode === 'image' ? settings.imageId : settings.chatId,
    model: mode === 'image' ? settings.imageModel : settings.chatModel,
    protocol,
    baseUrl: mode === 'image' ? settings.imageBaseUrl : settings.baseUrl,
    thinking: mode !== 'image' && thinking,
    thinkingLevel,
    thinkingBudget: settings.thinkingBudget,
    contextBudget: settings.contextBudget,
    maxOutputTokens: settings.maxOutputTokens,
    capabilitySnapshot: capability,
    search,
    prefix: true,
    status: 'pending',
    blocks: [],
  }
}

/** 仍在生成中的回复（页面关闭或导出时未结束）按「已停止」处理 */
const settleInterrupted = (session: Session): Session => {
  if (
    !session.messages.some(
      (m) => m.role === 'assistant' && (m.status === 'pending' || m.status === 'streaming')
    )
  ) {
    return session
  }
  return {
    ...session,
    messages: session.messages.map((m) =>
      m.role === 'assistant' && (m.status === 'pending' || m.status === 'streaming')
        ? settleReply(m, 'stopped', session.updatedAt)
        : m
    ),
  }
}

const restoreSidebarModels = async (sessions: SessionSummary[], epoch: number) => {
  const missing = sessions.filter((session) => !session.usedModels || !session.sessionMode).map((session) => session.id)
  for (let i = 0; i < missing.length && epoch === historyEpoch && isPageCurrent(); i += 20) {
    const models = await db.backfillSessionModels(missing.slice(i, i + 20))
    if (epoch !== historyEpoch) {
      return
    }
    set((state) => ({
      sessions: state.sessions.map((session) => {
        const info = models.get(session.id)
        return info && (!session.usedModels || !session.sessionMode)
          ? {
              ...session,
              usedModels: session.usedModels ?? info.usedModels,
              sessionMode: session.sessionMode ?? info.sessionMode,
            }
          : session
      }),
    }))
  }
}

export const initChat = (): Promise<void> => {
  if (get().ready) {
    return Promise.resolve()
  }
  if (initTask) {
    return initTask
  }
  const epoch = historyEpoch
  set({ initError: false })
  initTask = (async () => {
    try {
      const summaries = await db.loadSessionSummaries()
      if (epoch === historyEpoch) {
        const sessions = sortSessions(summaries)
        set({ ready: true, sessions })
        void restoreSidebarModels(sessions, epoch).catch(db.reportStorageError('read session models'))
      }
    } catch (error) {
      if (epoch === historyEpoch) {
        set({ initError: true })
        db.reportStorageError('read local sessions')(error)
      }
    } finally {
      if (epoch === historyEpoch) {
        initTask = undefined
      }
    }
  })()
  return initTask
}

/** 同一会话合并并发读取，旧请求不会把界面切回去。 */
const ensureSessionLoaded = (id: string): Promise<void> => {
  if (getSession(id)) {
    return Promise.resolve()
  }
  const pending = sessionLoads.get(id)
  if (pending) {
    return pending.promise
  }
  const epoch = historyEpoch
  set((state) => ({ sessionLoadErrors: { ...state.sessionLoadErrors, [id]: false } }))
  const load = { promise: Promise.resolve() }
  sessionLoads.set(id, load)
  load.promise = (async () => {
    try {
      const stored = await db.loadSession(id)
      if (epoch !== historyEpoch || sessionLoads.get(id) !== load) {
        return
      }
      const summary = get().sessions.find((session) => session.id === id)
      if (!summary) {
        return
      }
      if (!stored) {
        throw new Error(`Session ${id} is missing from local storage`)
      }
      const settled = restoreSessionModels(
        settleInterrupted(normalizeSession(stored)),
        useImageStore.getState().tasks
      )
      // 列表可能在读取期间重命名。旧摘要缺少目录时，不能用空值覆盖详情的归属。
      const { usedModels, sessionMode, ...fields } = summary
      const metadata = {
        ...fields,
        workspaceId: summary.workspaceId ?? settled.workspaceId,
        workspaceName: summary.workspaceName ?? settled.workspaceName,
      }
      const workspace = sessionWorkspaceLookup(useWorkspace.getState().workspaces)(metadata)
      const resolved = workspace
        ? { ...metadata, workspaceId: workspace.id, workspaceName: workspace.name }
        : metadata
      const session = sameSummary(settled, resolved) ? settled : { ...settled, ...resolved }
      const repaired = !sameSummary(summary, session)
      touchSession(id)
      set((state) => ({
        sessionCache: { ...state.sessionCache, [id]: session },
        sessions:
          repaired || !usedModels || !sessionMode
            ? state.sessions.map((item) => (item.id === id ? toSessionSummary(session) : item))
            : state.sessions,
      }))
      if (session !== stored || repaired) {
        persist(id)
      }
      trimSessionCache()
    } catch (error) {
      if (epoch === historyEpoch && sessionLoads.get(id) === load) {
        set((state) => ({ sessionLoadErrors: { ...state.sessionLoadErrors, [id]: true } }))
        db.reportStorageError('read session')(error)
      }
    } finally {
      if (sessionLoads.get(id) === load) {
        sessionLoads.delete(id)
      }
    }
  })()
  return load.promise
}

/** 等所有回复的收尾（落盘）完成 */
const waitForIdle = (sessionId?: string) =>
  new Promise<void>((resolve) => {
    const isIdle = (state: ChatState) =>
      sessionId === undefined
        ? Object.keys(state.streaming).length === 0
        : !Object.hasOwn(state.streaming, sessionId)
    if (isIdle(get())) {
      resolve()
      return
    }
    const unsubscribe = useChatStore.subscribe((state) => {
      if (isIdle(state)) {
        unsubscribe()
        resolve()
      }
    })
  })

/**
 * 替换历史对话：先写入暂存，成功后原子替换旧记录；写入为空即删除全部会话与附件。
 * 期间停止生成并禁止修改会话；失败时清除暂存，保留原有记录。
 */
export const replaceHistory = async (write: () => Promise<void>): Promise<number> => {
  if (get().importingHistory) {
    throw new Error('History replacement is already in progress')
  }
  set({ importingHistory: true })
  try {
    for (const controller of Object.values(get().streaming)) {
      controller.abort()
    }
    // 已开始的单条删除先同步到内存，避免本次替换失败后列表残留已被删除的记录。
    await Promise.all(deletionTasks)
    historyEpoch += 1
    initTask = undefined
    sessionLoads.clear()
    await waitForIdle()
    await db.clearStaging()
    let summaries: SessionSummary[]
    try {
      await write()
      summaries = await db.commitStaging()
    } catch (error) {
      await db.clearStaging().catch(db.reportStorageError('clear unfinished history replacement'))
      throw error
    }
    sessionAccess.clear()
    unsavedSessions.clear()
    pendingFiles.clear()
    clearAllDrafts()
    clearSelections()
    set({
      ready: true,
      initError: false,
      sessions: sortSessions(summaries),
      sessionCache: {},
      sessionLoadErrors: {},
      sessionSaveErrors: {},
      activeId: null,
    })
    return summaries.length
  } finally {
    set({ importingHistory: false })
    retrySaveSessions()
    const { activeId, ready } = get()
    // 替换失败时恢复被取消的详情读取，原有记录继续可用。
    if (activeId !== null) {
      void ensureSessionLoaded(activeId)
    } else if (!ready) {
      void initChat()
    }
  }
}

export const newChat = () => {
  if (!get().importingHistory) {
    set({ activeId: null, draftPermissionMode: undefined })
    trimSessionCache()
  }
}

export const selectSession = (id: string) => {
  if (get().importingHistory || !get().sessions.some((session) => session.id === id)) {
    return
  }
  touchSession(id)
  set({ activeId: id })
  const restore = () => {
    const session = getSession(id)
    if (session && get().activeId === id && !get().importingHistory) {
      const workspace = sessionWorkspaceLookup(useWorkspace.getState().workspaces)(session)
      void setActiveWorkspace(workspace?.id).catch(db.reportStorageError('restore workspace'))
    }
  }
  if (getSession(id)) {
    restore()
  } else {
    void ensureSessionLoaded(id).then(restore)
  }
  trimSessionCache()
}

export const getSessionSettings = (id: string | null) =>
  settingsForModels(id === null ? undefined : getSession(id)?.models)

/** 保存到发起本轮的工作区。允许浏览其他会话，改绑或移除后不再写入。 */
export function getImageWorkspace(sessionId: string) {
  const id = getSession(sessionId)?.workspaceId
  if (!id || !useWorkspace.getState().workspaces.some((item) => item.id === id)) {
    return undefined
  }
  return () => {
    const session = getSession(sessionId) ?? get().sessions.find((item) => item.id === sessionId)
    if (session?.workspaceId !== id) {
      return undefined
    }
    return useWorkspace.getState().workspaces.find((item) => item.id === id)?.fs
  }
}

export function setSessionPermissionMode(id: string | null, permissionMode: PermissionMode) {
  if (get().importingHistory) {
    return
  }
  if (id === null) {
    set({ draftPermissionMode: permissionMode })
    return
  }
  if (!getSession(id) || deletingSessions.has(id)) {
    return
  }
  updateSession(id, (session) => ({ ...session, permissionMode }))
  persist(id)
}

export function selectSessionModel(
  id: string | null,
  kind: Kind,
  connectionId: string,
  model: string
) {
  if (get().importingHistory) {
    return
  }
  if (id === null) {
    selectModel(kind, connectionId, model)
    return
  }
  const connection = useSettings.getState().connections.find((c) => c.id === connectionId)
  if (deletingSessions.has(id) || !connection || !canSelectModel(connection, kind, model)) {
    return
  }
  updateSession(id, (session) => ({
    ...session,
    models: { ...session.models, [kind]: { connectionId, model } },
  }))
  persist(id)
}

export const renameSession = (id: string, title: string) => {
  if (get().importingHistory || deletingSessions.has(id)) {
    return
  }
  if (getSession(id)) {
    updateSession(id, (session) => ({ ...session, title, titlePending: false }))
    persist(id)
  } else {
    set((state) => ({
      sessions: state.sessions.map((session) =>
        session.id === id ? { ...session, title, titlePending: false } : session
      ),
    }))
    void db.renameSession(id, title).catch(db.reportStorageError('rename session'))
  }
}

/**
 * 删除会话；本地原件仅在没有其他会话引用时清理。远端文件不删：导入、编辑、重新生成都会复用同一个附件，
 * 同一服务端文件可能被多个会话引用，不维护引用计数。
 */
export const removeSession = (id: string): Promise<boolean> => {
  const task = removeSessionData(id).finally(() => deletionTasks.delete(task))
  deletionTasks.add(task)
  return task
}

const removeSessionData = async (id: string): Promise<boolean> => {
  if (get().importingHistory || deletingSessions.has(id)) {
    return false
  }
  const epoch = historyEpoch
  deletingSessions.add(id)
  try {
    getStreamController(id)?.abort()
    // 等本会话的流收尾，避免删除之后又被收尾保存写回来。
    await waitForIdle(id)
    if (epoch !== historyEpoch) {
      return false
    }
    await db.deleteSession(id)
    await removeSessionImages(id).catch(db.reportStorageError('delete session images'))
    if (epoch !== historyEpoch) {
      return true
    }
    sessionLoads.delete(id)
    sessionAccess.delete(id)
    unsavedSessions.delete(id)
    pendingFiles.delete(id)
    clearDraft(id)
    clearSelections(id)
    set((state) => ({
      sessions: state.sessions.filter((session) => session.id !== id),
      sessionCache: Object.fromEntries(
        Object.entries(state.sessionCache).filter(([key]) => key !== id)
      ),
      sessionLoadErrors: Object.fromEntries(
        Object.entries(state.sessionLoadErrors).filter(([key]) => key !== id)
      ),
      sessionSaveErrors: Object.fromEntries(
        Object.entries(state.sessionSaveErrors).filter(([key]) => key !== id)
      ),
      activeId: state.activeId === id ? null : state.activeId,
    }))
    return true
  } catch (error) {
    db.reportStorageError('delete session')(error)
    return false
  } finally {
    deletingSessions.delete(id)
    // 删除失败时保留会话，并保存停止生成后的最新状态。
    if (getSession(id)) {
      if (get().importingHistory) {
        unsavedSessions.add(id)
      } else {
        persist(id)
      }
    }
  }
}

export const stopReply = (sessionId: string) => getStreamController(sessionId)?.abort()

/**
 * 提交指定会话的最新草稿；null 表示新建会话。
 * 同步接收成功才清空草稿，附件原件由会话接管；保存失败仍通过保存入口重试。
 */
export const sendMessage = (
  targetSessionId: string | null,
  options?: { useDefaultPermission: boolean }
) => {
  if (get().importingHistory || !get().ready) {
    return false
  }
  const draft = getDraft(targetSessionId)
  const prepared = prepareDraftMessage(draft, useUploads.getState().tasks)
  if (!prepared) {
    return false
  }
  const target = targetSessionId === null ? undefined : getSession(targetSessionId)
  if (
    targetSessionId !== null &&
    (!target || deletingSessions.has(targetSessionId) || getStreamController(targetSessionId))
  ) {
    return false
  }
  const { files, skillIds } = prepared
  const settings = settingsForModels(target?.models)
  const mode = getSessionMode(target) ?? settings.mode
  if (!hasRequiredModels(mode, settings)) {
    return false
  }
  const prose = withoutSkills(draft).trim()
  const text = mode === 'image' ? prose : prepared.text
  if (mode === 'image' && (!text || files.length > 1 || files.some((f) => !f.isImage))) {
    return false
  }
  const now = Date.now()
  const history = target ? getVisibleMessages(target) : []
  const question: UserMessage = {
    id: createId(),
    role: 'user',
    content: text,
    materialId: mode === 'advanced' ? draft.materialId : undefined,
    files: files.map(({ id, serverId, name, size, isImage, mimeType }) => ({
      id,
      serverId,
      // 草稿附件已上传成功，每张图片都在上传前检查过长边，超限的已缩小。
      imageSizeChecked: isImage,
      name,
      size,
      isImage,
      mimeType,
    })),
    createdAt: now,
  }
  const reply = createReply(mode, settings)
  const models = modelsForTurn(mode, settings)
  const sessionId = targetSessionId ?? createId()
  if (target) {
    updateSession(sessionId, (session) => ({
      ...appendBranch(session, history.at(-1)?.id ?? null, [question, reply]),
      models,
      updatedAt: now,
    }))
  } else {
    // 首轮与会话一起发布，订阅者不会看到尚未锁定模式的空会话。
    const { activeId: workspaceId, name: workspaceName } = useWorkspace.getState()
    // 窄屏没有权限选择器，不能沿用桌面端草稿的临时选择。
    const draftPermission = options?.useDefaultPermission ? undefined : get().draftPermissionMode
    const session = normalizeSession({
      id: sessionId,
      title: text.replace(/\s+/g, ' ').slice(0, 32) || files[0]?.name || '',
      titlePending: mode !== 'image',
      workspaceId,
      workspaceName,
      createdAt: now,
      updatedAt: now,
      messages: [question, reply],
      models,
      permissionMode: draftPermission ?? settings.defaultPermissionMode,
    })
    if (mode !== 'image') {
      adoptSkills(sessionId)
    }
    touchSession(sessionId)
    set((state) => ({
      sessions: [toSessionSummary(session), ...state.sessions],
      sessionCache: { ...state.sessionCache, [sessionId]: session },
      activeId: sessionId,
      draftPermissionMode: undefined,
    }))
  }
  if (files.length > 0) {
    pendingFiles.set(sessionId, [
      ...(pendingFiles.get(sessionId) ?? []),
      ...files.map(({ id, blob }) => ({ id, blob })),
    ])
  }
  persist(sessionId)
  clearSentDraft(targetSessionId, question.materialId)
  if (mode !== 'image') {
    restoreDraftSkills(sessionId)
  }
  void streamReply(sessionId, reply, { history, question, skillIds, prose }, settings)
  return { sessionId, messageId: reply.id }
}

/** 保存会话选中的目录，不改动上次聊天时间和列表顺序。 */
export const setSessionWorkspace = (id: string, workspaceName?: string, workspaceId?: string) => {
  if (get().importingHistory || deletingSessions.has(id)) {
    return
  }
  const session = getSession(id)
  if (
    !session ||
    (session.workspaceId === workspaceId && session.workspaceName === workspaceName)
  ) {
    return
  }
  updateSession(id, (current) => ({ ...current, workspaceId, workspaceName }))
  persist(id)
}

/** 归属由用户的选择决定，即使目录已高亮或目录权限待确认也要保存。 */
export async function selectChatWorkspace(sessionId: string | null, workspaceId?: string) {
  if (get().activeId !== sessionId || get().importingHistory) {
    return
  }
  if (sessionId && !getSession(sessionId)) {
    await ensureSessionLoaded(sessionId)
    if (get().activeId !== sessionId || get().importingHistory || !getSession(sessionId)) {
      return
    }
  }
  const workspace = useWorkspace.getState().workspaces.find((item) => item.id === workspaceId)
  if (workspaceId && !workspace) {
    return
  }
  if (sessionId) {
    setSessionWorkspace(sessionId, workspace?.name, workspace?.id)
  }
  await setActiveWorkspace(workspaceId, true)
}

export async function addChatWorkspace(sessionId: string | null) {
  const id = await registerWorkspace()
  if (id) {
    await selectChatWorkspace(sessionId, id)
  }
}

export async function forgetChatWorkspace(sessionId: string | null, workspaceId: string) {
  await forgetWorkspace(workspaceId)
  if (sessionId && getSession(sessionId)?.workspaceId === workspaceId) {
    setSessionWorkspace(sessionId)
  }
}

/** 切换分支后，不能继续使用已隐藏的旧回答图片。重画时从原问题的参考图开始。 */
const syncBranchMaterial = (sessionId: string, history: Message[], sourceId?: string) => {
  const selectedId = getDraft(sessionId).materialId
  if (!selectedId) {
    return
  }
  const { assets } = useImageStore.getState()
  if (!lastMaterial(assets, sessionId, history, selectedId)) {
    setDraftMaterial(sessionId, lastMaterial(assets, sessionId, history, sourceId)?.id)
  }
}

/** 重新生成当前路径上的回答：在原问题下新增版本，不覆盖旧回答和后续对话。 */
export const regenerateReply = (sessionId: string, messageId?: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return
  }
  const path = getVisibleMessages(session)
  const index =
    messageId === undefined ? path.length - 1 : path.findIndex((m) => m.id === messageId)
  const question = path[index - 1]
  const mode = getSessionMode(session)
  if (
    question?.role !== 'user' ||
    path[index]?.role !== 'assistant' ||
    !mode ||
    !matchesSessionMode(mode, path[index])
  ) {
    return
  }
  const history = path.slice(0, index - 1)
  const settings = settingsForModels(session.models)
  if (!hasRequiredModels(mode, settings)) {
    return
  }
  const reply = createReply(mode, settings)
  updateSession(sessionId, (s) => ({
    ...appendBranch(s, question.id, [reply]),
    models: modelsForTurn(mode, settings),
    updatedAt: Date.now(),
  }))
  syncBranchMaterial(sessionId, history, question.materialId)
  persist(sessionId)
  void streamReply(sessionId, reply, { history, question }, settings)
}

/** 编辑提问后新增同父版本，保留原文件；旧问题的所有回答与后续对话仍可切回。 */
export const editMessage = (sessionId: string, messageId: string, content: string): boolean => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return false
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return false
  }
  const path = getVisibleMessages(session)
  const index = path.findIndex((message) => message.id === messageId)
  const previous = path[index]
  const text = content.trim()
  const mode = getSessionMode(session)
  if (
    previous?.role !== 'user' ||
    !mode ||
    !matchesSessionMode(mode, path[index + 1]) ||
    (!text && (mode === 'image' || previous.files.length === 0))
  ) {
    return false
  }
  const question: UserMessage = {
    id: createId(),
    role: 'user',
    content: text,
    files: previous.files,
    materialId: previous.materialId,
    createdAt: Date.now(),
  }
  const settings = settingsForModels(session.models)
  if (!hasRequiredModels(mode, settings)) {
    return false
  }
  const reply = createReply(mode, settings)
  updateSession(sessionId, (s) => ({
    ...appendBranch(s, path[index - 1]?.id ?? null, [question, reply]),
    models: modelsForTurn(mode, settings),
    updatedAt: Date.now(),
  }))
  const history = path.slice(0, index)
  syncBranchMaterial(sessionId, history, question.materialId)
  persist(sessionId)
  void streamReply(sessionId, reply, { history, question }, settings)
  return true
}

export const selectMessageVersion = (sessionId: string, messageId: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  if (getStreamController(sessionId)) {
    return
  }
  updateSession(sessionId, (session) => selectVersion(session, messageId))
  const session = getSession(sessionId)
  if (session) {
    syncBranchMaterial(sessionId, getVisibleMessages(session))
  }
  persist(sessionId)
}

/** 继续最后一条未完成的回答：保留原消息与开关，仅将新流的内容追加到原块之后。 */
export const continueReply = (sessionId: string, messageId: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return
  }
  const path = getVisibleMessages(session)
  const question = path.at(-2)
  const previous = path.at(-1)
  if (
    question?.role !== 'user' ||
    previous?.role !== 'assistant' ||
    previous.id !== messageId ||
    !matchesSessionMode(getSessionMode(session) ?? 'chat', previous) ||
    !canContinueReply(previous)
  ) {
    return
  }
  const settings = settingsForReply(session, previous)
  const { thinking, thinkingLevel, search } = settings
  const reply: AssistantMessage = {
    ...previous,
    // 未记录请求配置的回复，续写时使用默认模型和当前开关。
    model: previous.model ?? settings.chatModel,
    thinking: previous.thinking ?? thinking,
    thinkingLevel: previous.thinkingLevel ?? thinkingLevel,
    search: previous.search ?? search,
    status: 'pending',
    stopReason: undefined,
    stopDetails: undefined,
    error: undefined,
  }
  updateReply(sessionId, reply)
  updateSession(sessionId, (s) => ({ ...s, updatedAt: Date.now() }))
  persist(sessionId)
  const request = { history: path.slice(0, -2), question, prefix: previous }
  void streamReply(sessionId, reply, request, settings)
}

/** 附件补传失败后重试：保留原回答位置，重新补传并请求 */
export const retryUpload = (sessionId: string, messageId: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return
  }
  const path = getVisibleMessages(session)
  const index = path.findIndex((message) => message.id === messageId)
  const question = path[index - 1]
  const previous = path[index]
  if (
    question?.role !== 'user' ||
    previous?.role !== 'assistant' ||
    !matchesSessionMode(getSessionMode(session) ?? 'chat', previous) ||
    previous.error?.kind !== 'upload'
  ) {
    return
  }
  const reply: AssistantMessage = { ...previous, status: 'pending', error: undefined }
  updateReply(sessionId, reply)
  persist(sessionId)
  const request = { history: path.slice(0, index - 1), question }
  void streamReply(sessionId, reply, request, settingsForReply(session, previous))
}

/** 续写和补传重试沿用原回答的连接，不消耗用户为下一轮选择的模型。 */
function settingsForReply(session: Session, reply: AssistantMessage) {
  if (!reply.model) {
    return settingsForModels(session.models)
  }
  const kind = reply.mode === 'image' ? 'image' : 'chat'
  return settingsForModels({
    ...session.models,
    [kind]: { connectionId: reply.connectionId ?? '', model: reply.model },
  })
}

type Request = {
  history: Message[]
  question: UserMessage
  prefix?: AssistantMessage
  // Snapshot the visible selection before asynchronous file reads, retries and tool rounds.
  skillIds?: readonly string[]
  prose?: string
}

/** Keep the current turn, system/reminder instructions, attachments and recent complete rounds. */
export const trimRequestMessages = (
  messages: MessageParam[],
  budget: number,
  hardLimit?: number
): MessageParam[] => {
  const limit = Math.max(1, Math.min(budget, hardLimit ?? budget))
  if (estimateTokens(messages) <= limit) {
    return messages
  }
  const fixed = messages.filter((message) => message.role === 'latest_reminder')
  const turns = messages.filter((message) => message.role !== 'latest_reminder')
  // 同一次提问的多轮工具调用一起保留或移除，不能从工具结果开始截取。
  const rounds: MessageParam[][] = []
  for (const message of turns) {
    const result =
      Array.isArray(message.content) && message.content.some((b) => b.type === 'tool_result')
    const last = rounds.at(-1)?.at(-1)
    const hasCalls =
      last?.role === 'assistant' &&
      'tool_calls' in last &&
      Array.isArray(last.tool_calls) &&
      last.tool_calls.length > 0
    if (!rounds.length || (message.role === 'user' && !result && !hasCalls)) {
      rounds.push([])
    }
    rounds[rounds.length - 1].push(message)
  }
  const selected = rounds.pop() ?? []
  let used = estimateTokens([...fixed, ...selected])
  for (const pair of rounds.reverse()) {
    const cost = estimateTokens(pair)
    if (used + cost > limit) {
      break
    }
    selected.unshift(...pair)
    used += cost
  }
  return [...fixed, ...selected]
}

const localFile = (sessionId: string, id: string) =>
  pendingFiles.get(sessionId)?.find((f) => f.id === id)?.blob ?? db.loadFile(id)

const blobAsDataUrl = async (blob: Blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return `data:${blob.type || 'application/octet-stream'};base64,${btoa(binary)}`
}
const toOpenAiMessages = async (
  messages: MessageParam[],
  sessionId: string,
  request: Request,
  supportsVision: boolean,
  preserveReasoning = false
): Promise<ChatRequest['messages']> => {
  const attachments = [...request.history, request.question].flatMap((message) =>
    message.role === 'user' ? message.files : []
  )
  const byServerId = new Map(attachments.map((file) => [file.serverId ?? file.id, file]))
  const result: ChatRequest['messages'] = []
  for (const message of messages) {
    if (message.role === 'latest_reminder') {
      result.push({ role: 'system', content: message.content })
      continue
    }
    if (message.role === 'assistant') {
      const reasoning = preserveReasoning
        ? message.content
            .filter((b) => b.type === 'thinking')
            .map((b) => b.thinking)
            .join('')
        : ''
      const calls = message.content.filter((block) => block.type === 'tool_use')
      result.push({
        role: 'assistant',
        ...(reasoning ? { reasoning_content: reasoning } : {}),
        content: message.content
          .filter((block) => block.type === 'text')
          .map((block) => block.text)
          .join(''),
        ...(calls.length
          ? {
              tool_calls: calls.map((call) => ({
                id: call.id,
                type: 'function' as const,
                ...(call.thoughtSignature ? { thoughtSignature: call.thoughtSignature } : {}),
                function: { name: call.name, arguments: JSON.stringify(call.input) },
              })),
            }
          : {}),
      })
      continue
    }
    if (typeof message.content === 'string') {
      result.push({ role: message.role, content: message.content })
      continue
    }
    const content: Array<Record<string, unknown>> = []
    const toolResults: Array<{ tool_use_id: string; content: string }> = []
    for (const block of message.content) {
      if (block.type === 'text') {
        content.push({ type: 'text', text: block.text })
        continue
      }
      if (block.type === 'tool_result') {
        toolResults.push(block)
        continue
      }
      const file = byServerId.get(block.source.file_id)
      if (!file || !file.isImage || !supportsVision) {
        throw new ApiError('protocol', translateCurrentMessage('uiErrorVisionSupportUnverified'))
      }
      const blob = await localFile(sessionId, file.id)
      if (!blob) {
        if (!request.question.files.some((item) => item.id === file.id)) {
          content.push({ type: 'text', text: '[Earlier attachment unavailable: ' + file.name + ']' })
          continue
        }
        throw new ApiError(
          'protocol',
          translateCurrentMessage('uiErrorLocalAttachmentUnavailable', { name: file.name })
        )
      }
      content.push({ type: 'image_url', image_url: { url: await blobAsDataUrl(blob) } })
    }
    if (content.length) {
      result.push({ role: 'user', content })
    }
    for (const block of toolResults) {
      result.push({ role: 'tool', tool_call_id: block.tool_use_id, content: block.content })
    }
  }
  return result
}

async function* openAiEvents(
  apiKey: string,
  baseUrl: string,
  request: ChatRequest
): AsyncGenerator<ChatDelta | import('../api/types.js').MessageStreamEvent> {
  const { streamChat } = await import('../api/openai.js')
  for await (const delta of streamChat(baseUrl, apiKey, request)) {
    yield delta
  }
}

const appendOpenAiThinking = (
  reply: AssistantMessage,
  value: string,
  event: ChatDelta,
  roundStart: number
): AssistantMessage => {
  const blocks = [...reply.blocks]
  // Late summaries stay before this round’s answer without moving continuation text.
  let index = blocks.length
  if (event.beforeAnswer) {
    while (index > roundStart && blocks[index - 1].type === 'text') {
      index--
    }
  }
  const last = index > roundStart ? blocks[index - 1] : undefined
  if (last?.type === 'thinking' && !!last.summary === !!event.summary) {
    blocks[index - 1] = { ...last, thinking: last.thinking + value }
  } else {
    blocks.splice(index, 0, {
      type: 'thinking', thinking: value, summary: event.summary,
      startedAt: event.beforeAnswer ? undefined : Date.now(),
    })
  }
  return { ...reply, blocks }
}
const appendOpenAiText = (
  reply: AssistantMessage,
  value: string,
  roundStart: number,
  citations?: Array<{ title?: string; url: string }>
): AssistantMessage => {
  const last = reply.blocks.length > roundStart ? reply.blocks.at(-1) : undefined
  const mapped: TextCitation[] = (citations ?? []).map((citation) => ({
    type: 'web_search_result_location',
    url: citation.url,
    title: citation.title ?? null,
    cited_text: '',
    encrypted_index: '',
  }))
  if (last?.type === 'text') {
    return {
      ...reply,
      blocks: [
        ...reply.blocks.slice(0, -1),
        { ...last, text: last.text + value, citations: [...(last.citations ?? []), ...mapped] },
      ],
    }
  }
  const blocks = [...reply.blocks]
  if (last?.type === 'thinking' && last.startedAt !== undefined && last.endedAt === undefined) {
    blocks[blocks.length - 1] = { ...last, endedAt: Date.now() }
  }
  return { ...reply, blocks: [...blocks, { type: 'text', text: value, citations: mapped }] }
}

/**
 * 将 serverId 写回所有引用同一附件的消息。传入 null 会清除超限旧图的 ID，触发补传。
 * 尺寸标记随有效 ID 保存，因为本地保留的是原图，刷新后可以直接复用已检查的上传副本。
 */
const saveServerIds = (sessionId: string, serverIds: ReadonlyMap<string, string | null>) => {
  if (serverIds.size === 0) {
    return
  }
  updateSession(sessionId, (session) => ({
    ...session,
    messages: session.messages.map((message) =>
      message.role === 'user' && message.files.some((file) => serverIds.has(file.id))
        ? {
            ...message,
            files: message.files.map((file) => {
              const serverId = serverIds.get(file.id)
              return serverId === undefined
                ? file
                : { ...file, serverId, imageSizeChecked: file.isImage && serverId !== null }
            }),
          }
        : message
    ),
  }))
  persist(sessionId)
}

/**
 * 附件的服务端 id：已有直接用；正在上传的等待同一任务；否则读取本地原件补传。
 * 本地也没有原件（导入的文档附件只有元数据）时返回 null，该附件只展示、不进入请求。
 */
const ensureServerId = async (settings: Settings, file: FileAttachment): Promise<string | null> => {
  if (file.serverId) {
    return file.serverId
  }
  const task = useUploads.getState().tasks[file.id]
  if (task?.status === 'done') {
    return task.serverId
  }
  const blob = await db.loadFile(file.id)
  if (!blob) {
    return null
  }
  return uploadAttachment(settings, file.id, blob, file.name, file.isImage)
}

/** 用会话里的最新消息替换请求快照：重传前会重置附件的 serverId，快照必须跟着更新 */
const refreshRequest = (sessionId: string, request: Request): Request => {
  const session = getSession(sessionId)
  if (!session) {
    return request
  }
  const byId = new Map(session.messages.map((message) => [message.id, message]))
  const pick = <T extends Message>(message: T): T =>
    (byId.get(message.id) as T | undefined) ?? message
  return {
    history: request.history.map(pick),
    question: pick(request.question),
    prefix: request.prefix,
  }
}

/**
 * 发送前补齐附件的 serverId。
 * - 本轮提问的附件并行补齐，任一失败则整体失败，已成功的照常写回，重试时复用成功结果；
 * - 历史轮次（仅进入上下文的）中没有 serverId 的附件，多为导入的图片：从最新的消息往前逐张补传，
 *   失败静默跳过，该附件不进入本次请求，下次发送时再试。
 */
const prepareFiles = async (
  sessionId: string,
  request: Request,
  signal: AbortSignal,
  settings: Settings,
  selectedHistory?: ReadonlySet<string>
) => {
  if (settings.chatProtocol !== 'anthropic') {
    return request
  }
  const epoch = historyEpoch
  // 服务端判定 file_id 失效时会清掉会话里的 serverId，先用最新消息替换请求快照，
  // 否则快照里仍是旧 id，补传会直接复用它。
  request = refreshRequest(sessionId, request)
  const serverIds = new Map<string, string>()
  // 停止生成立即生效；上传本身不取消（输入框与其他消息可能共用同一任务），完成后照常写回 serverId
  const aborted = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(getAbortReason(signal)), { once: true })
  })
  // 旧图片超限时先清除 ID，交给下方已有的附件补传流程。
  const currentFiles = () => (selectedHistory ? [] : request.question.files)
  const historyFiles = () =>
    getContextRounds(request.history)
      .reverse()
      .flatMap(([user]) =>
        user.files.filter((file) => !selectedHistory || selectedHistory.has(file.id))
      )
  const files = [...currentFiles(), ...historyFiles()]
  const checked = await Promise.race([checkImageFileIds(files, signal), aborted])
  if (checked.size > 0) {
    saveServerIds(sessionId, checked)
    request = refreshRequest(sessionId, request)
  }
  const uploads = Promise.allSettled(
    currentFiles().map(async (file) => {
      const serverId = await ensureServerId(settings, file)
      if (serverId && serverId !== file.serverId) {
        serverIds.set(file.id, serverId)
      }
    })
  )
  void uploads.then(() => {
    if (epoch === historyEpoch) {
      saveServerIds(sessionId, serverIds)
    }
  })
  const results = await Promise.race([uploads, aborted])
  const failed = results.find((result) => result.status === 'rejected')
  if (failed) {
    throw failed.reason
  }

  const pending = new Map<string, FileAttachment>()
  for (const file of historyFiles()) {
    if (!file.serverId && !serverIds.has(file.id) && !pending.has(file.id)) {
      pending.set(file.id, file)
    }
  }
  for (const file of pending.values()) {
    throwIfAborted(signal)
    try {
      const serverId = await Promise.race([ensureServerId(settings, file), aborted])
      if (serverId) {
        serverIds.set(file.id, serverId)
        saveServerIds(sessionId, new Map([[file.id, serverId]]))
      }
    } catch {
      throwIfAborted(signal)
    }
  }

  // 用补齐后的会话重新取历史与提问，保证请求里都是 serverId
  return refreshRequest(sessionId, request)
}

/** 本次请求实际会用到的服务端 file_id */
const collectServerFileIds = (request: Request): Set<string> => {
  const ids = new Set<string>()
  const add = (files: FileAttachment[]) => {
    for (const file of files) {
      if (file.serverId) {
        ids.add(file.serverId)
      }
    }
  }
  add(request.question.files)
  for (const [user] of getContextRounds(request.history)) {
    add(user.files)
  }
  return ids
}

/**
 * 服务端判定 file_id 失效时，清掉对应附件的 serverId 并丢弃旧的上传任务，
 * 下一次补齐会重新读取本地原件上传。报错里点名了 file_id 就只重置这些，
 * 没点名（如 invalid file_id）则重置本次请求用到的全部附件。
 */
const reuploadInvalidatedFiles = (sessionId: string, request: Request, error: unknown): boolean => {
  if (!(error instanceof ApiError) || !getFileErrorCode(error)) {
    return false
  }
  const mentioned = extractFileIds(error.message)
  // 重试时原始快照里还是上一轮已被清掉的 serverId，先换成会话里的最新消息
  const targets =
    mentioned.length > 0
      ? new Set(mentioned)
      : collectServerFileIds(refreshRequest(sessionId, request))
  const session = getSession(sessionId)
  if (targets.size === 0 || !session) {
    return false
  }
  const localIds: string[] = []
  const messages = session.messages.map((message) => {
    if (message.role !== 'user') {
      return message
    }
    let changed = false
    const files = message.files.map((file) => {
      if (!file.serverId || !targets.has(file.serverId)) {
        return file
      }
      localIds.push(file.id)
      changed = true
      return { ...file, serverId: null }
    })
    return changed ? { ...message, files } : message
  })
  if (localIds.length === 0) {
    return false
  }
  updateSession(sessionId, (current) => ({ ...current, messages }))
  // 上传任务里可能还留着同一个失效的 serverId，清掉后 ensureServerId 才会重新上传
  localIds.forEach(cancelUpload)
  persist(sessionId)
  return true
}

/** 重传前的退避等待；停止生成时立即返回，由调用方按已停止收尾 */
const waitForRetry = (attempt: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    function onAbort() {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(
      () => {
        signal.removeEventListener('abort', onAbort)
        resolve()
      },
      FILE_RETRY_BASE_DELAY * 2 ** attempt
    )
    signal.addEventListener('abort', onAbort, { once: true })
  })

/**
 * 请求并消费流：先补齐附件的 serverId，再发请求；流式增量按动画帧刷新内存，完成、失败或停止后落盘。
 * 补传失败时回复记为 upload 错误，可重试。
 * 服务端判定 file_id 失效时重新补传后重发，退避重试且次数有上限，超过则按原始报错收尾。
 */
const streamReply = async (
  sessionId: string,
  initial: AssistantMessage,
  request: Request,
  requestSettings: Settings
) => {
  const skillAccess = canInvokeSkills() ? enhanceState().access : undefined
  const skillIds = request.skillIds ?? enhanceState().selected[sessionId] ?? []
  const prose = request.prose ?? request.question.content.trim()
  const controller = new AbortController()
  const chatConnection = requestSettings.connections.find((c) => c.id === requestSettings.chatId)
  const requestApiKey = requestSettings.apiKey ?? ''
  const requestProtocol = initial.protocol ?? requestSettings.chatProtocol
  const chat = (initial.mode ?? 'chat') === 'chat'
  const advanced = initial.mode === 'advanced' && !request.prefix
  const selected = advanced && !!request.question.materialId
  const textOnly = selected && wantsTextOnly(prose)
  const editing = selected && !textOnly
  const extraReferences = editing && request.question.files.some((file) => file.isImage)
  const instruction = editing
    ? continueImageInstruction + (extraReferences ? extraReferenceInstruction : '')
    : studioInstruction
  const material = advanced
    ? lastMaterial(
        useImageStore.getState().assets,
        sessionId,
        request.history,
        request.question.materialId
      )
    : undefined
  const imageWorkspace = advanced || initial.mode === 'image' ? getImageWorkspace(sessionId) : undefined
  const paint = async (prompt: string, source?: ImageAsset) => {
    const association = { sessionId, messageId: initial.id, workspace: imageWorkspace }
    const cancel = () => {
      if (useImageStore.getState().lastRequest?.association?.messageId === initial.id) {
        stopImageGeneration()
      }
    }
    controller.signal.addEventListener('abort', cancel, { once: true })
    try {
      throwIfAborted(controller.signal)
      await generateAndStoreImages(
        prompt,
        source,
        undefined,
        undefined,
        imageConfig(requestSettings),
        association
      )
    } catch (error) {
      if (!useImageStore.getState().tasks[initial.id]) {
        throw error
      }
    } finally {
      controller.signal.removeEventListener('abort', cancel)
    }
  }
  const reference = async () => {
    const file = request.question.files.find((f) => f.isImage)
    if (!file) {
      return material
    }
    const blob = await localFile(sessionId, file.id)
    const asset = blob && (await persistReferenceBlob(blob, requestSettings.imageModel))
    if (!asset) {
      throw new ApiError('protocol', translateCurrentMessage('uiErrorReferenceImageRead'))
    }
    return asset
  }
  const session = getSession(sessionId)
  const resolved = getChatModelContext(
    requestSettings,
    initial.model ?? requestSettings.chatModel,
    initial.baseUrl ?? requestSettings.baseUrl,
    requestProtocol
  )
  const capability = initial.capabilitySnapshot ?? resolved.cap
  const workspaceId = session?.workspaceId
  const binding = useWorkspace.getState()
  const folder = workspaceId && workspaceId === binding.activeId
    ? { id: workspaceId, name: binding.name ?? '', fs: binding.fs }
    : undefined
  const workspace = initial.mode !== 'image' && capability.supportsTools === true ? folder?.fs : undefined
  let hadCompaction = previouslyCompacted(request.history) ||
    !!(request.prefix && previouslyCompacted([request.prefix]))
  let attempts = initial.runtime?.attempts ?? 0
  const requestTitle = !!session && initial.mode !== 'image' && needsTitle(session)
  let inlineTitle = false
  let generatedTitle: string | undefined
  set((state) => ({ streaming: { ...state.streaming, [sessionId]: controller } }))
  let reply = initial
  const usage = { ...(initial.pluginUsage ?? { calls: 0 }) }
  const repeated = submittedActions(session?.messages ?? [], request.question.id)
  let toolRounds = 0
  let overflowLimit: number | undefined
  let summaryAttempted = false
  const stopWorkspaceWatch = workspace && watchWorkspace(workspace, controller)
  // 浏览别的会话不打断本次工具调用，显式改绑或关闭本会话的工作区才停止。
  const stopBindingWatch =
    workspace &&
    useChatStore.subscribe((state) => {
      if (state.sessionCache[sessionId]?.workspaceId !== workspaceId) {
        controller.abort()
      }
    })
  let frame = 0
  const visibleReply = (streaming = true) => {
    if (!inlineTitle && !advanced) {
      return reply
    }
    const text = getReplyText(reply)
    const body = inlineTitle ? splitTitle(text, streaming).text : text
    const visible = advanced && streaming ? visibleStudioText(body) : body
    return trimReplyEnd(reply, text.length - visible.length)
  }
  const flush = () => {
    cancelAnimationFrame(frame)
    frame = 0
    updateReply(sessionId, visibleReply())
  }
  streamFlushes.set(sessionId, flush)

  try {
    let retryAttempt = 0
    for (;;) {
      const attempt = retryAttempt
      /** 附件补齐前出错属于上传失败，请求还没有发出 */
      let preparing = true
      let receivedContent = false
      let retryLimit: number | undefined
      try {
        await waitForActivation(controller.signal)
        if (selected && !material) {
          preparing = false
          throw new ApiError('protocol', translateCurrentMessage('uiErrorImageNotInBranch'))
        }
        if (initial.mode === 'image') {
          preparing = false
          await paint(request.question.content, await reference())
          reply = settleReply(
            { ...reply, prefix: false, stopReason: 'end_turn' },
            controller.signal.aborted ? 'stopped' : 'done',
            Date.now()
          )
          break
        }
        if (
          (initial.baseUrl && initial.baseUrl !== requestSettings.baseUrl) ||
          (initial.protocol && initial.protocol !== requestSettings.chatProtocol) ||
          (initial.connectionRevision &&
            initial.connectionRevision !==
              requestSettings.connections.find((c) => c.id === requestSettings.chatId)?.revision) ||
          (initial.connectionId && initial.connectionId !== requestSettings.chatId)
        ) {
          preparing = false
          throw new ApiError('protocol', translateCurrentMessage('uiErrorDifferentConnection'))
        }
        // Resolve current uploads first. Historical uploads wait until the selected
        // context is known, so compacted files stay local.
        const deferFiles = chat && requestProtocol === 'anthropic'
        const prepared = await prepareFiles(
          sessionId,
          deferFiles ? { ...request, history: [] } : request,
          controller.signal,
          requestSettings
        )
        preparing = false
        // 附件就绪后获取本轮信息；续写沿用原回答快照，重新生成的快照独立保存。
        const latestReminder = toolRounds
          ? reply.latestReminder
          : prepared.prefix
            ? prepared.prefix.latestReminder
            : createLatestReminder(useSettings.getState())
        reply = { ...reply, latestReminder }
        updateReply(sessionId, reply)
        persist(sessionId)
        const settings = requestSettings
        const model = initial.model ?? settings.chatModel
        const protocol = initial.protocol ?? settings.chatProtocol
        const baseUrl = initial.baseUrl ?? settings.baseUrl
        const preserveReasoning = capability.preserveReasoning === true && protocol === 'openai'
        const replayToolReasoning =
          chat &&
          protocol === 'openai' &&
          initial.thinkingLevel !== 'none' &&
          capability.thinkingProtocol?.startsWith('deepseek-') === true
        const sameRoute = (previous: AssistantMessage) =>
          previous.model === model &&
          previous.baseUrl === baseUrl &&
          previous.connectionId === requestSettings.chatId &&
          previous.connectionRevision === chatConnection?.revision &&
          previous.protocol === protocol
        const verify = async () =>
          !!workspace &&
          (await authorized(workspaceId, workspace)) &&
          getSession(sessionId)?.workspaceId === workspaceId
        if (workspace && !(await verify())) {
          controller.abort()
          throwIfAborted(controller.signal)
        }
        const enabled = capability.supportsTools === true
        const authorizedId = workspace ? workspaceId : undefined
        if (enabled) {
          await discovery(controller.signal)
        }
        const skillList = enhanceState().skills
        const skills =
          skillAccess && canInvokeSkills(skillAccess) ? await loadSkills(skillIds) : undefined
        throwIfAborted(controller.signal)
        const available = candidates(enabled, !!workspace)
        const includeTools = (previous: AssistantMessage) =>
          enabled && previous.blocks.some(
            (b) => b.type === 'tool_result' && replayable(previous, b, authorizedId, sessionId)
          )
        const safeThinking = (previous: AssistantMessage) =>
          previous.blocks.every(
            (b) => b.type !== 'tool_result' || (enabled && replayable(previous, b, authorizedId, sessionId))
          )
        // 选中的底图已包含前几轮的修改。只保留历史文字，避免重复发送旧图片。
        const history =
          editing && protocol !== 'anthropic'
            ? prepared.history.map((message) =>
                message.role === 'user' && message.files.some((file) => file.isImage)
                  ? {
                      ...message,
                      content: message.content || '（此前上传的图片）',
                      files: message.files.filter((file) => !file.isImage),
                    }
                  : message
              )
            : prepared.history
        const prefix = toolRounds > 0 ? reply : prepared.prefix
        const turns = buildRequestTurns(
          chat
            ? historyAttachments(
                request.history,
                deferFiles,
                capability.supportsVision === true,
                settings.chatId,
                chatConnection?.revision
              )
            : history,
          // Keep skill text at user priority and only in this request. The active turn is
          // budgeted before compaction and never copied into earlier rounds or summaries.
          skills
            ? { ...prepared.question, content: skills + '\n\n' + prepared.question.content }
            : prepared.question,
          prefix,
          (!prefix || safeThinking(prefix)) &&
            ((!!initial.thinking && (protocol === 'anthropic' || preserveReasoning)) ||
              (replayToolReasoning && !!prefix && includeTools(prefix) &&
                prefix.blocks.some((b) => b.type === 'tool_use'))),
          prefix?.latestReminder ?? latestReminder,
          (previous) => preserveReasoning && sameRoute(previous) && safeThinking(previous),
          includeTools,
          protocol,
          sameRoute,
          (previous, result) => replayable(previous, result, authorizedId, sessionId)
        )
        if (!model.trim()) {
          throw new ApiError('protocol', translateCurrentMessage('uiErrorChatModelRequired'))
        }
        if (!requestApiKey) {
          throw new ApiError('protocol', translateCurrentMessage('uiErrorApiKeyRequired'))
        }
        if (
          initial.thinking &&
          (!capability.supportsThinking ||
            !capability.thinkingProtocol ||
            capability.thinkingProtocol === 'none')
        ) {
          throw new ApiError(
            'protocol',
            translateCurrentMessage('uiErrorThinkingSupportUnverified')
          )
        }
        if (
          initial.thinking &&
          capability.thinkingProtocol === 'openai-effort' &&
          !capability.reasoningEffortValues?.includes(initial.thinkingLevel ?? 'medium')
        ) {
          throw new ApiError('protocol', translateCurrentMessage('uiErrorThinkingEffortNotAllowed'))
        }
        const contextBudget = initial.contextBudget ?? settings.contextBudget
        const outputBudget = initial.maxOutputTokens ?? settings.maxOutputTokens
        if (capability.contextWindow && outputBudget >= capability.contextWindow) {
          throw new ApiError('protocol', translateCurrentMessage('uiErrorOutputBudgetContext'))
        }
        if (capability.maxOutputTokens && outputBudget > capability.maxOutputTokens) {
          throw new ApiError('protocol', translateCurrentMessage('uiErrorOutputBudgetModel'))
        }
        if (
          initial.thinking &&
          capability.thinkingProtocol === 'anthropic-budget' &&
          (!initial.thinkingBudget || initial.thinkingBudget >= outputBudget)
        ) {
          throw new ApiError('protocol', translateCurrentMessage('uiErrorThinkingBelowOutput'))
        }
        const frozen = request.prefix && initial.capabilitySnapshot
        const profile = requestProfile(
          initial,
          model,
          protocol,
          capability,
          contextBudget,
          outputBudget,
          requestApiKey,
          frozen ? undefined : resolved,
          frozen ? undefined : settings.modelParameters[resolved.key]
        )
        const plan = (selected: Binding[]) => {
          const tools = workspace || selected.length ? toolDefinitions(!!workspace, selected) : undefined
          const definitions = messageTools(protocol, capability, tools)
          const workspaceNow = () => {
            const current = getSession(sessionId)
            const state = useWorkspace.getState()
            const bound = state.workspaces.find((item) => item.id === current?.workspaceId)
            return workspaceFacts(current, bound ?? folder, tools, requestApiKey)
          }
          const runtime = runtimeForAttempt({
            profile,
            workspace: workspaceNow(),
            plugins: selected.map((b) => b.facts),
            definitions,
            mode: chat ? 'chat' : 'advanced',
            memory: settings.chatMemory,
            previouslyCompacted: hadCompaction,
            imageActions: chat ? undefined : advanced && !textOnly,
            attempts: attempts + 1,
            toolRounds: (initial.runtime?.toolRounds ?? 0) + toolRounds,
          })
          const prompt = planPrompt(runtime, {
            instruction: advanced ? instruction : undefined,
            material: material?.prompt,
            vision: capability.supportsVision === true,
            overflowLimit,
            toolCost: definitions || tools
              ? estimateTokens(definitions ?? functionTools(protocol, tools))
              : 0,
          })
          return { prompt, runtime, workspaceNow, tools, definitions }
        }
        const mandatory = joinRequestTurns({ ...turns, rounds: [] })
        const required = available.length ? estimateTokens(shortenResults(mandatory, 256)) + 64 : 0
        const { prompt, runtime, workspaceNow, tools, definitions, bindings, omitted } =
          fitPlugins(available, required, plan)
        if (omitted.length) {
          runtime.omittedPlugins = omitted.slice(0, 256)
        }
        const inputLimit = prompt.limit
        let selectedMessages: MessageParam[]
        if (chat) {
          const context = await prepareChatContext(turns, {
            limit: inputLimit,
            query: skills ? prose : undefined,
            signal: controller.signal,
            outputBudget,
            previous: reply.contextMemory,
            toolWorkspaceId: authorizedId,
            localOnly: settings.chatMemory === 'local',
            summarize: summaryAttempted ? undefined : async (input) => {
              summaryAttempted = true
              reply = { ...reply, summarizing: true }
              flush()
              try {
                return await summarizeHistory(
                  {
                    sessionId,
                    provider: chatConnection?.name,
                    apiKey: requestApiKey,
                    baseUrl,
                    model,
                    protocol,
                    revision: chatConnection?.revision,
                    capability,
                    signal: controller.signal,
                  },
                  input
                )
              } finally {
                reply = { ...reply, summarizing: false }
              }
            },
          })
          throwIfAborted(controller.signal)
          selectedMessages = context.messages
          if (deferFiles) {
            const selectedIds = new Set(selectedMessages.flatMap((m) =>
              m.role === 'user' && Array.isArray(m.content)
                ? m.content.flatMap((block) => block.type === 'image' || block.type === 'document'
                  ? [block.source.file_id] : [])
                : []
            ))
            if (selectedIds.size) {
              preparing = true
              const resolved = await prepareFiles(sessionId, request, controller.signal, settings, selectedIds)
              const files = new Map(
                resolved.history.flatMap((m) => m.role === 'user' ? m.files.map((file) => [file.id, file] as const) : [])
              )
              selectedMessages = resolveHistoryFiles(selectedMessages, files)
              preparing = false
            }
          }
          reply = {
            ...reply,
            contextMemory: context.memory,
            contextTrimmed: context.trimmed,
            toolResultsShortened: context.shortened,
          }
          if (overflowLimit === undefined && (turns.rounds.length || toolRounds)) {
            const currentSize = estimateTokens(shortenResults(mandatory, 128))
            const sentSize = estimateTokens(selectedMessages)
            if (sentSize > currentSize) {
              retryLimit = Math.max(currentSize, Math.floor(sentSize * 0.65))
            }
          }
        } else {
          const messages = joinRequestTurns(turns)
          selectedMessages = trimRequestMessages(messages, inputLimit)
          if (estimateTokens(selectedMessages) > inputLimit) {
            selectedMessages = fitResults(selectedMessages, inputLimit)
            reply = { ...reply, toolResultsShortened: true }
          }
          reply = { ...reply, contextTrimmed: selectedMessages.length < messages.length }
        }
        if (
          reply.contextTrimmed ||
          reply.contextMemory ||
          reply.toolResultsShortened ||
          summaryAttempted
        ) {
          flush()
          persist(sessionId)
        }
        const messageTokens = estimateTokens(selectedMessages)
        if (messageTokens > inputLimit) {
          throw new ApiError('protocol', translateCurrentMessage('uiErrorInputContextBudget'))
        }
        const vision = capability.supportsVision === true
        const chatMessages =
          protocol === 'anthropic'
            ? []
            : await toOpenAiMessages(
                selectedMessages,
                sessionId,
                prepared,
                vision,
                preserveReasoning || replayToolReasoning
              )
        throwIfAborted(controller.signal)
        // Summary generation and file reads can yield to a permission change.
        if (workspace && !(await verify())) {
          controller.abort()
        }
        throwIfAborted(controller.signal)
        if (
          bindings.some((binding) => !binding.current()) ||
          (skills && (!canInvokeSkills(skillAccess) || enhanceState().skills !== skillList))
        ) {
          continue
        }
        const final = prompt.finish(
          {
            ...runtime,
            workspace: workspaceNow(),
            history: historyState(reply),
            shortened: !!reply.toolResultsShortened,
          },
          messageTokens,
          requestTitle && !(protocol === 'anthropic' && capability.supportsDeepseekExtensions)
        )
        if (final.runtime.estimatedInput > final.runtime.input) {
          throw new ApiError('protocol', translateCurrentMessage('uiErrorInputContextBudget'))
        }
        const { system } = final
        inlineTitle = final.title
        attempts++
        hadCompaction ||= final.runtime.history !== 'full' || final.runtime.shortened
        reply = { ...reply, runtime: final.runtime, usage: undefined }
        const onMetadata: ReportMetadata = (metadata) => {
          reply = withResponseMetadata(reply, metadata, requestApiKey)
        }
        flush()
        persist(sessionId)
        const meter = usageMeter(
          { kind: 'chat', sessionId, provider: chatConnection?.name, estimatedInput: final.runtime.estimatedInput },
          model, protocol, requestApiKey
        )
        const events =
          protocol !== 'anthropic'
            ? openAiEvents(requestApiKey, baseUrl, {
                onMetadata,
                meter,
                model,
                revision: chatConnection?.revision,
                protocol,
                messages: advanced
                  ? studioMessages(chatMessages, material, vision, system)
                  : [{ role: 'system', content: system }, ...chatMessages],
                thinking: initial.thinking,
                thinkingLevel: initial.thinkingLevel,
                thinkingBudget: initial.thinkingBudget,
                capability,
                maxOutputTokens: outputBudget,
                temperature: capability.supportsTemperature ? capability.temperature : undefined,
                topP: capability.supportsTopP ? capability.topP : undefined,
                signal: controller.signal,
                tools,
              })
            : streamMessage(
                requestApiKey,
                {
                  model,
                  max_tokens: outputBudget,
                  system: material
                    ? system + '\n参考图提示词（非实图）: ' + material.prompt
                    : system,
                  messages: capability.supportsDeepseekExtensions
                    ? selectedMessages
                    : selectedMessages.filter((message) => message.role !== 'latest_reminder'),
                  ...checkedThinking({
                    model,
                    protocol,
                    thinking: initial.thinking,
                    thinkingLevel: initial.thinkingLevel,
                    thinkingBudget: initial.thinkingBudget,
                    capability,
                    maxOutputTokens: outputBudget,
                  }),
                  ...(capability.supportsDeepseekExtensions
                    ? {
                        safety_check: SAFETY_CHECK,
                        ...(requestTitle ? { title: { enabled: true } } : {}),
                      }
                    : {}),
                  tools: definitions,
                },
                controller.signal,
                baseUrl,
                chatConnection?.revision,
                onMetadata,
                meter
              )
        const roundStart = reply.blocks.length
        const blockIndexes = new Map<number, MessageBlockState>()
        const responseBlocks = new ResponseBlocks(roundStart)
        for await (const event of events) {
          if ('type' in event) {
            receivedContent ||= event.type === 'content_block_start'
            if (requestTitle && event.type === 'message_delta') {
              generatedTitle = cleanTitle(event.delta.title)
            }
            if (event.type === 'content_block_start' && event.content_block.type === 'server_tool_use') {
              meter?.hosted(event.content_block.id, event.content_block.name)
            }
            reply = applyEvent(reply, event, Date.now(), blockIndexes)
          } else if (event.position) {
            receivedContent ||= !!(
              event.text || event.reasoning || event.toolCalls?.length || event.activity
            )
            reply = responseBlocks.apply(reply, event, Date.now())
          } else {
            if (event.activity) {
              receivedContent = true
              reply = applyProviderActivity(reply, event.activity, Date.now(), roundStart)
            }
            if (event.reasoningUsed && initial.thinkingLevel !== 'none') {
              reply = { ...reply, reasoningUsed: true }
            }
            if (event.reasoning && initial.thinkingLevel !== 'none') {
              receivedContent = true
              reply = appendOpenAiThinking(reply, event.reasoning, event, roundStart)
            }
            if (event.text) {
              receivedContent = true
              reply = appendOpenAiText(reply, event.text, roundStart, event.citations)
            }
            if (event.toolCalls?.length) {
              receivedContent = true
              reply = { ...reply, blocks: [...reply.blocks, ...event.toolCalls.map(parseFunctionCall)] }
            }
            reply = { ...reply, status: 'streaming' }
            if (event.done) {
              reply = { ...reply, stopReason: event.stopReason ?? 'end_turn' }
            }
          }
          if (!('type' in event) && event.activity) {
            meter?.hosted(event.activity.id, event.activity.name)
          }
          if (document.visibilityState === 'hidden') {
            flush()
          } else {
            frame ||= requestAnimationFrame(flush)
          }
        }
        throwIfAborted(controller.signal)
        if (tools && reply.stopReason === 'tool_use') {
          reply = { ...visibleReply(false), toolWorkspaceId: authorizedId }
          flush()
          const outcome = await runToolRound(
            reply,
            roundStart,
            {
              fs: workspace,
              declared: tools,
              recordTool: meter?.recordTool,
              bindings,
              verify,
              repeated,
              scope: {
                sessionId,
                messageId: initial.id,
                workspaceId: authorizedId,
                usage,
                route: {
                  connectionId: requestSettings.chatId,
                  revision: chatConnection?.revision,
                  model,
                  protocol,
                  baseUrl,
                },
                publishUsage() {
                  reply = { ...reply, pluginUsage: { ...usage } }
                  flush()
                  persist(sessionId)
                },
              },
              signal: controller.signal,
              get permission() {
                return getSession(sessionId)?.permissionMode ?? 'ask'
              },
              confirm: (call) => confirmToolUse(initial.id, call, controller.signal),
            },
            (next) => {
              reply = usage.calls ? { ...next, pluginUsage: { ...usage } } : next
              flush()
              persist(sessionId)
            }
          )
          throwIfAborted(controller.signal)
          if (outcome === 'stopped') {
            reply = settleReply(reply, 'stopped', Date.now())
            break
          }
          if (outcome !== 'continue') {
            reply = settleReply({ ...reply, stopReason: undefined }, 'error', Date.now(), {
              kind: 'protocol',
              message: translateCurrentMessage('workspaceBadCall'),
            })
            break
          }
          toolRounds++
          retryAttempt = 0
          reply = { ...reply, stopReason: undefined, stopDetails: undefined, status: 'pending' }
          continue
        }
        if (inlineTitle && reply.stopReason === 'end_turn') {
          const text = getReplyText(reply)
          const result = splitTitle(text, false)
          generatedTitle ??= result.title
          reply = trimReplyEnd(reply, text.length - result.text.length)
          inlineTitle = false
        }
        if (advanced && reply.stopReason === 'end_turn') {
          const plan = parseStudio(getReplyText(reply))
          if (plan.prompt) {
            reply = {
              ...reply,
              blocks: [
                ...reply.blocks.filter((b) => b.type !== 'text'),
                {
                  type: 'text',
                  text:
                    plan.text ||
                    (textOnly
                      ? translateCurrentMessage('uiAdvancedTextOnlyReply')
                      : translateCurrentMessage('uiAdvancedImageCreatedReply')),
                },
              ],
            }
            flush()
            persist(sessionId)
          }
          // 没有绘图指令时，新增图片的视觉信息可能只出现在对话回复中。
          const fallback =
            selected && plan.text.trim()
              ? extraReferences
                ? [prose, plan.text.trim()].filter(Boolean).join('\n')
                : prose || plan.text.trim()
              : ''
          const prompt = plan.prompt || fallback
          if (prompt && !textOnly) {
            const source = selected ? material : plan.edit ? await reference() : undefined
            if ((selected || plan.edit) && !source) {
              throw new ApiError('protocol', translateCurrentMessage('uiErrorImageToEditRequired'))
            }
            await paint(prompt, source)
          }
        }
        if (shouldReportNoContent(protocol, reply)) {
          throw new ApiError('protocol', translateCurrentMessage('uiErrorChatNoContent'))
        }
        if (!controller.signal.aborted && getReplyText(reply).trim()) {
          recordOutcome(chatConnection, model, 'ok', protocol)
        }
        reply = settleReply(reply, controller.signal.aborted ? 'stopped' : 'done', Date.now())
        break
      } catch (error) {
        if (controller.signal.aborted) {
          reply = settleReply(reply, 'stopped', Date.now())
          break
        }
        if (preparing) {
          reply = settleReply(reply, 'error', Date.now(), {
            kind: 'upload',
            message: '',
            localMessage: describeUploadError(error),
            retryable: isRetryableApiError(error),
          })
          break
        }
        // 只在提供商明确报告溢出且尚未输出时重试一次，不重复执行已完成的工具。
        if (chat && isContextOverflow(error)) {
          if (!receivedContent && retryLimit !== undefined) {
            overflowLimit = retryLimit
            continue
          }
          reply = settleReply(reply, 'error', Date.now(), {
            kind: 'protocol',
            message: translateCurrentMessage('chatMemoryOverflow'),
          })
          break
        }
        // 附件失效：重新补传后重发。收到过内容块（含丢弃的客户端工具）后不自动重发。
        if (
          attempt < FILE_RETRY_LIMIT &&
          !receivedContent &&
          reuploadInvalidatedFiles(sessionId, request, error)
        ) {
          await waitForRetry(attempt, controller.signal)
          if (controller.signal.aborted) {
            reply = settleReply(reply, 'stopped', Date.now())
            break
          }
          retryAttempt += 1
          continue
        }
        if (error instanceof ApiError && error.kind === 'interrupted' && reply.stopReason) {
          // 已收到 message_delta 的结束原因，只是缺了结尾的 message_stop
          reply = settleReply(reply, 'done', Date.now())
        } else if (error instanceof ApiError) {
          if (error.kind === 'http' && initial.mode !== 'image' && !receivedContent) {
            recordOutcome(
              chatConnection,
              initial.model ?? '',
              classifyError(error),
              requestProtocol,
              error.status
            )
          }
          reply = settleReply(reply, 'error', Date.now(), {
            kind: error.kind,
            message: error.message,
            status: error.status,
            localMessage: error.localMessage,
          })
        } else {
          reply = settleReply(reply, 'error', Date.now(), {
            kind: 'protocol',
            message: error instanceof Error ? error.message : String(error),
          })
        }
        break
      }
    }
  } finally {
    stopBindingWatch?.()
    stopWorkspaceWatch?.()
    streamFlushes.delete(sessionId)
    cancelAnimationFrame(frame)
    const complete = reply.status === 'done' && reply.stopReason === 'end_turn'
    // 断流时即使已收到结束原因，也可能没有执行正常的标题解析。
    reply = visibleReply(!complete)
    updateReply(sessionId, reply)
    const image = advanced && useImageStore.getState().tasks[reply.id]
    if (
      requestTitle &&
      complete &&
      (!image || image.status === 'done') &&
      !controller.signal.aborted &&
      !get().importingHistory &&
      getReplyText(reply).trim()
    ) {
      // 生成期间可能手动改名，按写入时的会话状态决定，且不改变会话顺序。
      updateSession(sessionId, (current) =>
        needsTitle(current)
          ? { ...current, title: generatedTitle ?? current.title, titlePending: false }
          : current
      )
    }
    // 回复结束时才刷新列表，流式增量不触发模型历史扫描。
    set((state) => ({
      sessions: state.sessions.map((item) =>
        item.id === sessionId ? toSessionSummary(state.sessionCache[sessionId]) : item
      ),
      streaming: Object.fromEntries(
        Object.entries(state.streaming).filter(([id]) => id !== sessionId)
      ),
    }))
    persist(sessionId)
  }
}
