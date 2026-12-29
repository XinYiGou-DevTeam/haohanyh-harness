import { classifyError, recordOutcome } from '../connections.js'
import { ApiError } from '../api/client.js'
import { getDraft, setDraftMaterial } from '../chat/drafts.js'
import { create } from 'zustand'
import { openDB, type DBSchema } from 'idb'
import { usageMeter } from '../enhance/usage.js'
import { generateImage, resolveImageData } from '../api/openai.js'
import { normalizeBaseUrl, useSettings, type ImageQuality } from '../settings.js'
import { translateCurrentMessage } from '../../i18n/messages.js'
import { downloadGeneratedImage, saveWorkspaceImage, type ImageWorkspace } from './workspace.js'

export type ImageAsset = {
  requestId?: string
  expiresAt?: string
  id: string
  dataUrl: string
  mimeType: string
  prompt: string
  model: string
  parameters: { n: number; size: string; quality: string; outputFormat: string }
  createdAt: number
  sourceId?: string
  sessionId?: string
  messageId?: string
  width?: number
  height?: number
  persisted: boolean
  /** 未选工作区时省略，写入失败时为 null。 */
  workspacePath?: string | null
}
export type ImageTask = {
  id: string
  prompt: string
  sourceId?: string
  config: Omit<ImageGenerationConfig, 'apiKey'>
  association: { sessionId: string; messageId: string }
  idempotencyKey: string
  status: 'running' | 'done' | 'error' | 'stopped'
  error?: string
}
interface ImageDB extends DBSchema {
  assets: { key: string; value: ImageAsset }
  tasks: { key: string; value: ImageTask }
}
const dbPromise =
  typeof indexedDB === 'undefined'
    ? null
    : openDB<ImageDB>('chat-demo-images', 2, {
        upgrade(db) {
          if (!db.objectStoreNames.contains('assets')) {
            db.createObjectStore('assets', { keyPath: 'id' })
          }
          if (!db.objectStoreNames.contains('tasks')) {
            db.createObjectStore('tasks', { keyPath: 'id' })
          }
        },
      })
export const saveImageAsset = async (asset: ImageAsset) => {
  if (!dbPromise || !asset.dataUrl.startsWith('data:image/')) {
    return false
  }
  try {
    await (await dbPromise).put('assets', { ...asset, persisted: true })
    return true
  } catch {
    return false
  }
}
export const loadImageAssets = async () =>
  dbPromise
    ? (await (await dbPromise).getAll('assets')).sort((a, b) => a.createdAt - b.createdAt)
    : []
export const clearImageAssets = async () => {
  stopImageGeneration()
  if (dbPromise) {
    const tx = (await dbPromise).transaction(['assets', 'tasks'], 'readwrite')
    await Promise.all([tx.objectStore('assets').clear(), tx.objectStore('tasks').clear(), tx.done])
  }
  useImageStore.setState({ assets: [], tasks: {}, lastRequest: null, error: null })
}

const blobToDataUrl = async (blob: Blob): Promise<string> => {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return `data:${blob.type || 'image/png'};base64,${btoa(binary)}`
}
const imageDimensions = (src: string): Promise<{ width?: number; height?: number }> =>
  new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve({})
      return
    }
    const image = new Image()
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight })
    image.onerror = () => resolve({})
    image.src = src
  })

export const persistReferenceBlob = async (
  blob: Blob,
  model: string
): Promise<ImageAsset | null> => {
  try {
    const dataUrl = await blobToDataUrl(blob)
    const existing = useImageStore
      .getState()
      .assets.find((asset) => asset.persisted && asset.dataUrl === dataUrl)
    if (existing) {
      return existing
    }
    const asset: ImageAsset = {
      id: crypto.randomUUID(),
      dataUrl,
      mimeType: blob.type || 'image/png',
      prompt: translateCurrentMessage('uiReferenceImage'),
      model,
      parameters: {
        n: 1,
        size: 'reference',
        quality: 'reference',
        outputFormat: blob.type.split('/')[1] || 'png',
      },
      createdAt: Date.now(),
      persisted: false,
    }
    asset.persisted = await saveImageAsset(asset)
    useImageStore.setState((state) => ({ assets: [...state.assets, asset] }))
    return asset
  } catch {
    return null
  }
}

export const exportImageAssets = async (): Promise<Blob> => {
  const assets = await loadImageAssets()
  const tasks = dbPromise ? await (await dbPromise).getAll('tasks') : []
  return new Blob([JSON.stringify({ version: 2, assets, tasks })], { type: 'application/json' })
}

export const importImageAssets = async (file: File): Promise<number> => {
  if (file.size > 200 * 1024 * 1024) {
    throw new Error(translateCurrentMessage('uiErrorImageArchiveTooLarge'))
  }
  const parsed: unknown = JSON.parse(await file.text())
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    ![1, 2].includes(Number((parsed as { version?: unknown }).version)) ||
    !Array.isArray((parsed as { assets?: unknown }).assets)
  ) {
    throw new Error(translateCurrentMessage('uiErrorImageArchiveInvalid'))
  }
  const assets = (parsed as { assets: unknown[] }).assets.map((value): ImageAsset => {
    if (!value || typeof value !== 'object') {
      throw new Error(translateCurrentMessage('uiErrorImageAssetRecordInvalid'))
    }
    const asset = value as Partial<ImageAsset>
    if (
      typeof asset.id !== 'string' ||
      typeof asset.dataUrl !== 'string' ||
      !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(asset.dataUrl) ||
      typeof asset.prompt !== 'string' ||
      typeof asset.model !== 'string' ||
      !asset.parameters ||
      !Number.isFinite(asset.createdAt)
    ) {
      throw new Error(translateCurrentMessage('uiErrorImageAssetInvalid'))
    }
    // A workspace path from another device or folder does not prove this copy was saved.
    return { ...asset, workspacePath: undefined, persisted: false } as ImageAsset
  })
  const taskData =
    (parsed as { version: number; tasks?: unknown }).version === 2
      ? (parsed as { tasks?: unknown }).tasks
      : []
  if (!Array.isArray(taskData)) {
    throw new Error(translateCurrentMessage('uiErrorImageTaskExportInvalid'))
  }
  const tasks: ImageTask[] = taskData.map((value) => {
    if (!value || typeof value !== 'object') {
      throw new Error(translateCurrentMessage('uiErrorImageTaskInvalid'))
    }
    const task = value as ImageTask
    if (
      typeof task.id !== 'string' ||
      typeof task.prompt !== 'string' ||
      typeof task.idempotencyKey !== 'string' ||
      !task.association ||
      task.association.messageId !== task.id ||
      typeof task.association.sessionId !== 'string' ||
      !task.config ||
      typeof task.config.baseUrl !== 'string' ||
      typeof task.config.model !== 'string' ||
      !['running', 'done', 'error', 'stopped'].includes(task.status)
    ) {
      throw new Error(translateCurrentMessage('uiErrorImageTaskInvalid'))
    }
    const { baseUrl, model, n, size, quality, outputFormat } = task.config
    return {
      id: task.id,
      prompt: task.prompt,
      sourceId: task.sourceId,
      association: task.association,
      idempotencyKey: task.idempotencyKey,
      status: task.status === 'running' ? 'stopped' : task.status,
      error: task.error,
      config: {
        connectionId: task.config.connectionId,
        revision: typeof task.config.revision === 'string' ? task.config.revision : undefined,
        baseUrl,
        model,
        n,
        size,
        quality,
        outputFormat,
      },
    }
  })
  if (!dbPromise) {
    throw new Error(translateCurrentMessage('uiErrorImageStorageUnavailable'))
  }
  const tx = (await dbPromise).transaction(['assets', 'tasks'], 'readwrite')
  await Promise.all([
    ...assets.map((asset) => tx.objectStore('assets').put({ ...asset, persisted: true })),
    ...tasks.map((task) => tx.objectStore('tasks').put(task)),
    tx.done,
  ])
  await initImageAssets()
  return assets.length
}

export type ImageGenerationConfig = {
  connectionId?: string
  revision?: string
  baseUrl: string
  apiKey: string
  model: string
  n: number
  size: string
  quality: ImageQuality
  outputFormat: 'png' | 'jpeg' | 'webp'
}
type ImageRequestSnapshot = {
  prompt: string
  source?: ImageAsset
  referenceBlob?: Blob
  mask?: Blob
  config: Omit<ImageGenerationConfig, 'apiKey'>
  association?: ImageTask['association'] & { workspace?: ImageWorkspace }
  idempotencyKey: string
}
type ImageState = {
  assets: ImageAsset[]
  tasks: Record<string, ImageTask>
  busy: boolean
  error: string | null
  controller: AbortController | null
  taskId: string | null
  lastRequest: ImageRequestSnapshot | null
}
export const useImageStore = create<ImageState>(() => ({
  assets: [],
  tasks: {},
  busy: false,
  error: null,
  controller: null,
  taskId: null,
  lastRequest: null,
}))
const saveTask = async (task: ImageTask) => {
  useImageStore.setState((state) => ({ tasks: { ...state.tasks, [task.id]: task } }))
  if (dbPromise) {
    await (await dbPromise).put('tasks', task)
  }
}
export const initImageAssets = async () => {
  const assets = await loadImageAssets()
  const tasks = dbPromise ? await (await dbPromise).getAll('tasks') : []
  const restored = tasks.map((task) =>
    task.status === 'running'
      ? {
          ...task,
          status: 'stopped' as const,
          error: translateCurrentMessage('uiImageTaskInterrupted'),
        }
      : task
  )
  useImageStore.setState({
    assets,
    tasks: Object.fromEntries(restored.map((task) => [task.id, task])),
  })
  await Promise.all(restored.filter((task, index) => task !== tasks[index]).map(saveTask))
}
export const retryImageSave = async (asset: ImageAsset) => {
  const resolved = asset.dataUrl.startsWith('data:')
    ? { dataUrl: asset.dataUrl, mimeType: asset.mimeType, persisted: true }
    : await resolveImageData({ url: asset.dataUrl, mimeType: asset.mimeType })
  const updated = {
    ...asset,
    dataUrl: resolved.dataUrl,
    mimeType: resolved.mimeType,
    persisted: false,
  }
  updated.persisted = resolved.persisted && (await saveImageAsset(updated))
  useImageStore.setState((state) => ({
    assets: state.assets.map((item) => (item.id === asset.id ? updated : item)),
  }))
  return updated.persisted
}
export const stopImageGeneration = () => {
  const state = useImageStore.getState()
  state.controller?.abort()
  const association = state.lastRequest?.association
  const task = association && state.tasks[association.messageId]
  if (task?.status === 'running') {
    void saveTask({
      ...task,
      status: 'stopped',
      error: translateCurrentMessage('uiImageWaitStopped'),
    }).catch(() => {})
  }
  useImageStore.setState({ controller: null, busy: false, taskId: null })
}
export const imageConfig = (settings = useSettings.getState()): ImageGenerationConfig => ({
  connectionId: settings.imageId,
  revision: settings.connections.find((c) => c.id === settings.imageId)?.revision,
  baseUrl: settings.imageBaseUrl ?? settings.baseUrl,
  apiKey: settings.imageKey ?? settings.apiKey ?? '',
  model: settings.imageModel,
  n: settings.imageCount,
  size: settings.imageSize,
  quality: settings.imageQuality,
  outputFormat: settings.imageFormat,
})
const retryConfig = (config: Omit<ImageGenerationConfig, 'apiKey'>, current = imageConfig()) => {
  if (
    normalizeBaseUrl(config.baseUrl) !== normalizeBaseUrl(current.baseUrl) ||
    (config.revision && config.revision !== current.revision) ||
    (config.connectionId && config.connectionId !== current.connectionId)
  ) {
    throw new Error(translateCurrentMessage('uiErrorImageConnectionChanged'))
  }
  return { ...config, baseUrl: current.baseUrl, apiKey: current.apiKey }
}
export const generateAndStoreImages = async (
  prompt: string,
  source?: ImageAsset,
  referenceBlob?: Blob,
  mask?: Blob,
  config?: ImageGenerationConfig,
  target?: ImageTask['association'] & { workspace?: ImageWorkspace },
  idempotencyKey: string = crypto.randomUUID()
) => {
  // 工作区只在运行时解析，不写进图片任务或备份。
  const association = target && { sessionId: target.sessionId, messageId: target.messageId }
  const settings = useSettings.getState()
  const selected = config ?? imageConfig(settings)
  const connection = settings.connections.find(
    (c) => c.id === selected.connectionId && c.revision === selected.revision && c.baseUrl === selected.baseUrl
  )
  if (!selected.apiKey) {
    const error = translateCurrentMessage('uiErrorImageApiKeyRequired')
    useImageStore.setState({ error })
    throw new Error(error)
  }
  if (useImageStore.getState().busy) {
    throw new Error(translateCurrentMessage('uiErrorImageAlreadyGenerating'))
  }
  const controller = new AbortController()
  const taskId = crypto.randomUUID()
  const safeConfig = {
    connectionId: selected.connectionId,
    revision: selected.revision,
    baseUrl: selected.baseUrl,
    model: selected.model,
    n: selected.n,
    size: selected.size,
    quality: selected.quality,
    outputFormat: selected.outputFormat,
  }
  const snapshot: ImageRequestSnapshot = {
    prompt,
    source,
    referenceBlob,
    mask,
    config: safeConfig,
    association: target,
    idempotencyKey,
  }
  useImageStore.setState({ busy: true, error: null, controller, taskId, lastRequest: snapshot })
  try {
    if (association) {
      await saveTask({
        id: association.messageId,
        prompt,
        sourceId: source?.id,
        config: safeConfig,
        association,
        idempotencyKey,
        status: 'running',
      })
      if (controller.signal.aborted) {
        const task = useImageStore.getState().tasks[association.messageId]
        if (task?.status === 'running') {
          await saveTask({
            ...task,
            status: 'stopped',
            error: translateCurrentMessage('uiImageWaitStopped'),
          })
        }
      }
    }
    if (controller.signal.aborted) {
      return []
    }
    const results = await generateImage(selected.baseUrl, selected.apiKey, {
      meter: usageMeter(
        { kind: 'image', provider: connection?.name, sessionId: association?.sessionId },
        selected.model,
        'images',
        selected.apiKey
      ),
      prompt,
      revision: selected.revision,
      model: selected.model,
      n: selected.n,
      size: selected.size,
      quality: selected.quality,
      outputFormat: selected.outputFormat,
      image: source ? await (await fetch(source.dataUrl)).blob() : referenceBlob,
      mask,
      signal: controller.signal,
      idempotencyKey,
    })
    if (results.length === 0) {
      throw new Error(translateCurrentMessage('uiErrorNoImageReturned'))
    }
    const referenceData = referenceBlob ? await blobToDataUrl(referenceBlob) : undefined
    const sourceId =
      source?.id ??
      (referenceData
        ? useImageStore.getState().assets.find((item) => item.dataUrl === referenceData)?.id
        : undefined)
    const assets: ImageAsset[] = []
    for (const result of results) {
      if (controller.signal.aborted || useImageStore.getState().taskId !== taskId) {
        return []
      }
      const resolved = await resolveImageData(result, controller.signal)
      if (controller.signal.aborted || useImageStore.getState().taskId !== taskId) {
        return []
      }
      if (!resolved.dataUrl) {
        throw new Error(translateCurrentMessage('uiErrorCannotReadImage'))
      }
      const dimensions = await imageDimensions(resolved.dataUrl)
      const asset: ImageAsset = {
        requestId: result.requestId,
        expiresAt: result.expiresAt,
        id: crypto.randomUUID(),
        dataUrl: resolved.dataUrl,
        mimeType: resolved.mimeType,
        prompt,
        model: selected.model,
        parameters: {
          n: selected.n,
          size: selected.size,
          quality: selected.quality,
          outputFormat: selected.outputFormat,
        },
        createdAt: Date.now(),
        sourceId,
        ...association,
        ...dimensions,
        persisted: false,
      }
      if (target?.workspace && !controller.signal.aborted) {
        const imageSaveMode = useSettings.getState().imageWorkspaceSaveMode
        const savePrompt = useSettings.getState().imagePromptSaveMode === 'silent'
        if (imageSaveMode === 'silent') {
          asset.workspacePath = await saveWorkspaceImage(
            asset,
            target.workspace,
            controller.signal,
            savePrompt
          )
        } else if (imageSaveMode === 'download') {
          await downloadGeneratedImage(asset, savePrompt, controller.signal)
        }
      }
      asset.persisted = resolved.persisted && (await saveImageAsset(asset))
      if (controller.signal.aborted || useImageStore.getState().taskId !== taskId) {
        if (asset.persisted && dbPromise) {
          await (await dbPromise).delete('assets', asset.id)
        }
        return []
      }
      assets.push(asset)
    }
    if (useImageStore.getState().taskId === taskId) {
      useImageStore.setState((state) => ({
        assets: [...state.assets, ...assets],
        busy: false,
        controller: null,
        taskId: null,
      }))
      if (association) {
        // 正常出图与重试共用此处。等待期间用户可能已退出连续生图或改选了其他图片。
        if (source && getDraft(association.sessionId).materialId === source.id) {
          setDraftMaterial(association.sessionId, assets[0].id)
        }
        const task = useImageStore.getState().tasks[association.messageId]
        if (task) {
          await saveTask({ ...task, status: 'done' })
        }
      }
    }
    recordOutcome(connection, selected.model, 'ok', 'images')
    return assets
  } catch (error) {
    if ((error as Error).name === 'AbortError') {
      return []
    }
    if (!controller.signal.aborted && error instanceof ApiError && error.kind === 'http') {
      recordOutcome(connection, selected.model, classifyError(error), 'images', error.status)
    }
    if (useImageStore.getState().taskId === taskId) {
      const message = error instanceof Error ? error.message : String(error)
      useImageStore.setState({ busy: false, controller: null, taskId: null, error: message })
      if (association) {
        const task = useImageStore.getState().tasks[association.messageId]
        if (task) {
          await saveTask({ ...task, status: 'error', error: message }).catch(() => {})
        }
      }
    }
    throw error
  } finally {
    if (useImageStore.getState().taskId === taskId) {
      useImageStore.setState({ busy: false, controller: null, taskId: null })
    }
  }
}

export const retryLastImage = async () => {
  const request = useImageStore.getState().lastRequest
  if (!request) {
    return []
  }
  return generateAndStoreImages(
    request.prompt,
    request.source,
    request.referenceBlob,
    request.mask,
    retryConfig(request.config),
    request.association,
    request.idempotencyKey
  )
}
export const retryImageTask = async (
  id: string,
  settings = useSettings.getState(),
  workspace?: ImageWorkspace
) => {
  const state = useImageStore.getState()
  const task = state.tasks[id]
  if (!task || task.status === 'running') {
    return []
  }
  const source = task.sourceId
    ? state.assets.find((asset) => asset.id === task.sourceId)
    : undefined
  if (task.sourceId && !source) {
    throw new Error(translateCurrentMessage('uiErrorReferenceImageMissing'))
  }
  return generateAndStoreImages(
    task.prompt,
    source,
    undefined,
    undefined,
    retryConfig(task.config, imageConfig(settings)),
    { ...task.association, workspace },
    task.idempotencyKey
  )
}

export const removeSessionImages = async (sessionId: string) => {
  const state = useImageStore.getState()
  if (state.lastRequest?.association?.sessionId === sessionId) {
    stopImageGeneration()
    useImageStore.setState({ lastRequest: null })
  }
  const ids = state.assets.filter((a) => a.sessionId === sessionId).map((a) => a.id)
  const tasks = Object.values(state.tasks)
    .filter((t) => t.association.sessionId === sessionId)
    .map((t) => t.id)
  if (dbPromise) {
    const tx = (await dbPromise).transaction(['assets', 'tasks'], 'readwrite')
    await Promise.all([
      ...ids.map((id) => tx.objectStore('assets').delete(id)),
      ...tasks.map((id) => tx.objectStore('tasks').delete(id)),
      tx.done,
    ])
  }
  useImageStore.setState((current) => ({
    assets: current.assets.filter((a) => !ids.includes(a.id)),
    tasks: Object.fromEntries(Object.entries(current.tasks).filter(([id]) => !tasks.includes(id))),
  }))
}
