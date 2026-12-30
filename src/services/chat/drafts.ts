import { canInvokeSkills, useEnhance } from '../enhance/state.js'
import { skillsEnabled } from '../enhance/slash.js'
import { choose } from '../harness/skills.js'
import { reconcile, retained, withoutSkills, type SkillText } from './skillText.js'
import { create } from 'zustand'
import type { TranslationMessage } from '../../i18n/index.js'
import { createId } from '../../utils/id.js'
import {
  cancelUpload,
  isImage,
  resolveMimeType,
  uploadAttachment,
  validateFiles,
  type UploadTask,
} from '../attachments.js'
import type { FileAttachment } from './types.js'
import { useSettings, type AppMode, type Settings } from '../settings.js'

export type DraftAttachment = {
  /** 本地标识，也是 IndexedDB 原件与上传任务的 key */
  id: string
  file: File
  isImage: boolean
  localOnly?: boolean
}

type Draft = SkillText & { materialId?: string; attachments: DraftAttachment[] }

export const EMPTY_DRAFT: Draft = { text: '', skillRefs: [], attachments: [] }

/** 草稿只保存在本次页面的内存中，独立于会话详情缓存；null 是新对话的草稿。 */
export const useDrafts = create<{ drafts: Map<string | null, Draft> }>(() => ({
  drafts: new Map(),
}))

export const getDraft = (sessionId: string | null): Draft =>
  useDrafts.getState().drafts.get(sessionId) ?? EMPTY_DRAFT

const updateDraft = (sessionId: string | null, update: (draft: Draft) => Draft) =>
  useDrafts.setState((state) => {
    const draft = update(state.drafts.get(sessionId) ?? EMPTY_DRAFT)
    const drafts = new Map(state.drafts)
    if (draft.text || draft.attachments.length > 0 || draft.materialId) {
      drafts.set(sessionId, draft)
    } else {
      drafts.delete(sessionId)
    }
    return { drafts }
  })

export const setDraftMaterial = (sessionId: string, materialId?: string) =>
  updateDraft(sessionId, (draft) => ({ ...draft, materialId }))

export function setDraftContent(sessionId: string | null, value: SkillText) {
  const previous = getDraft(sessionId)
  updateDraft(sessionId, (draft) => ({ ...draft, text: value.text, skillRefs: value.skillRefs }))
  if (value.skillRefs.length || previous.skillRefs.length) {
    void choose(
      sessionId,
      value.skillRefs.map((ref) => ref.id)
    )
  }
}

export const setDraftText = (sessionId: string | null, text: string) =>
  setDraftContent(sessionId, { text, skillRefs: [] })

// A clarification answer or reused prompt replaces only the prose. Never parse IDs from it.
export function setDraftProse(sessionId: string, text: string) {
  const ids = getDraft(sessionId).skillRefs.map((ref) => ref.id)
  const prefix = retained(useEnhance.getState().skills, ids)
  setDraftContent(sessionId, { ...prefix, text: prefix.text + text })
}

// Draft prose is in memory. Reloads restore only the persisted selections, visibly and once.
export function restoreDraftSkills(sessionId: string | null) {
  if (!canInvokeSkills()) {
    return
  }
  const draft = getDraft(sessionId)
  const { skills, selected } = useEnhance.getState()
  const ids = selected[sessionId ?? '']
  if (ids?.length && !draft.skillRefs.length) {
    const prefix = retained(skills, ids)
    updateDraft(sessionId, (current) => ({
      ...current,
      ...prefix,
      text: prefix.text + current.text,
    }))
  }
}

useEnhance.subscribe(({ skills, slash }, before) => {
  const enabled = skillsEnabled(slash)
  if (skills !== before.skills || enabled !== skillsEnabled(before.slash)) {
    // Pausing slash skills removes references from every draft without deleting saved choices.
    const available = enabled ? skills : []
    for (const [key, draft] of useDrafts.getState().drafts) {
      const next = reconcile(draft, available)
      if (next !== draft) {
        updateDraft(key, (current) => ({ ...current, ...next }))
      }
    }
  }
})

const upload = (attachment: DraftAttachment, settings: Settings) => {
  // 上传任务负责记录错误，输入框的附件卡片展示失败及重试入口。
  void uploadAttachment(
    settings,
    attachment.id,
    attachment.file,
    attachment.file.name,
    attachment.isImage
  ).catch(() => {})
}

/** 整批校验通过后才加入草稿并开始上传。 */
export const addDraftFiles = (
  sessionId: string | null,
  files: File[],
  mode: AppMode,
  settings = useSettings.getState()
): TranslationMessage | null => {
  if (files.length === 0) {
    return null
  }
  const error = validateFiles(files, getDraft(sessionId).attachments.length)
  if (error) {
    return error
  }
  const added = files.map(
    (file): DraftAttachment => ({
      id: createId(),
      file,
      isImage: isImage(resolveMimeType(file)),
      localOnly: mode === 'image' || settings.chatProtocol !== 'anthropic',
    })
  )
  updateDraft(sessionId, (draft) => ({ ...draft, attachments: [...draft.attachments, ...added] }))
  added.forEach((attachment) => {
    if (!attachment.localOnly) {
      upload(attachment, settings)
    }
  })
  return null
}

export const retryDraftAttachment = (
  sessionId: string | null,
  attachmentId: string,
  settings: Settings
) => {
  const attachment = getDraft(sessionId).attachments.find((item) => item.id === attachmentId)
  if (attachment) {
    upload(attachment, settings)
  }
}

/** 发送按钮和实际提交共用规则：有内容，且全部附件已上传成功。 */
export const prepareDraftMessage = (draft: Draft, tasks: Record<string, UploadTask>) => {
  const text = draft.text.trim()
  if (draft.attachments.length === 0 && !withoutSkills(draft, true).trim()) {
    return null
  }
  const files: (FileAttachment & { serverId: string; blob: Blob })[] = []
  for (const attachment of draft.attachments) {
    const task = tasks[attachment.id]
    if (!attachment.localOnly && (task?.status !== 'done' || !task.serverId)) {
      return null
    }
    files.push({
      id: attachment.id,
      serverId: attachment.localOnly
        ? attachment.id
        : task?.status === 'done'
          ? task.serverId
          : attachment.id,
      name: attachment.file.name,
      size: attachment.file.size,
      isImage: attachment.isImage,
      mimeType: resolveMimeType(attachment.file),
      blob: attachment.file,
    })
  }
  return { text, files, skillIds: [...new Set(draft.skillRefs.map((ref) => ref.id))] }
}

export const removeDraftAttachment = (sessionId: string | null, attachmentId: string) => {
  const attachment = getDraft(sessionId).attachments.find((item) => item.id === attachmentId)
  if (!attachment) {
    return
  }
  cancelUpload(attachment.id)
  updateDraft(sessionId, (draft) => ({
    ...draft,
    attachments: draft.attachments.filter((item) => item.id !== attachmentId),
  }))
}

/** 原件与 serverId 已交给会话。连续生图在新图成功前保留本轮参考图。 */
export const clearSentDraft = (sessionId: string | null, materialId?: string) => {
  updateDraft(sessionId, () => ({ ...EMPTY_DRAFT, materialId }))
}

/** 删除会话或替换历史成功后，释放尚未发送的草稿及上传任务。 */
export const clearDraft = (sessionId: string | null) => {
  getDraft(sessionId).attachments.forEach((attachment) => cancelUpload(attachment.id))
  updateDraft(sessionId, () => EMPTY_DRAFT)
}

export const clearAllDrafts = () => {
  for (const draft of useDrafts.getState().drafts.values()) {
    draft.attachments.forEach((attachment) => cancelUpload(attachment.id))
  }
  useDrafts.setState({ drafts: new Map() })
}
