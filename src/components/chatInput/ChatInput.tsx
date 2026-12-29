import { SkillComposer } from './SkillComposer.js'
import { withoutSkills } from '../../services/chat/skillText.js'
import clsx from 'clsx'
import { memo, useCallback, useMemo, useRef } from 'react'
import {
  IconPaperclipOutline16,
  IconSendOutline16,
  IconStopFill16,
} from '../base/icons.js'
import {
  getChatModelContext,
  setMode,
  useSettings,
  type AppMode,
} from '../../services/settings.js'
import { useIsMobile } from '../../app/viewport.js'
import {
  getSessionSettings,
  setSessionPermissionMode,
  sendMessage,
  stopReply,
  useChatStore,
} from '../../services/chat/store.js'
import { settingsForModels } from '../../services/chat/sessionModels.js'
import {
  addDraftFiles,
  EMPTY_DRAFT,
  getDraft,
  prepareDraftMessage,
  removeDraftAttachment,
  retryDraftAttachment,
  setDraftText,
  setDraftMaterial,
  useDrafts,
} from '../../services/chat/drafts.js'
import { IconButton } from '../base/IconButton.js'
import {
  dismissToolNotice,
  ensureApiKey,
  openModelDetail,
  useSettingsDialog,
} from '../settings/settingsDialogState.js'
import { DragMask, useFileDrop } from './DragMask.js'
import { showToast } from '../base/toastState.js'
import { ACCEPT, useUploads } from '../../services/attachments.js'
import { DraftAttachments } from './DraftAttachments.js'
import { useTranslate } from '../../i18n/index.js'
import styles from './ChatInput.module.css'
import { WorkspacePicker } from './WorkspacePicker.js'
import { canPickDirectory, useWorkspace } from '../../services/workspace/store.js'
import { useImageStore } from '../../services/images/store.js'
import { ImageParameters } from './ImageParameters.js'
import { ModelPicker } from './ModelPicker.js'
import { PermissionSelect } from '../settings/PermissionSelect.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'

type ChatInputProps = { sessionId: string | null; lockedMode?: AppMode }

/** 输入框：自适应高度的文本框、模式切换、附件和发送 / 停止 */
export const ChatInput = memo(function ChatInput(props: ChatInputProps) {
  // 切换目标时保留文字与附件草稿。
  return <Input key={props.sessionId === null ? 'new' : `session:${props.sessionId}`} {...props} />
})

const Input = ({ sessionId, lockedMode }: ChatInputProps) => {
  const t = useTranslate()
  const draft = useDrafts((state) => state.drafts.get(sessionId) ?? EMPTY_DRAFT)
  const { attachments } = draft
  const setText = (value: string) => setDraftText(sessionId, value)
  const draftReady = useUploads((state) => prepareDraftMessage(draft, state.tasks) !== null)
  const streaming = useChatStore(
    (state) => sessionId !== null && Object.hasOwn(state.streaming, sessionId)
  )
  const material = useImageStore((state) =>
    draft.materialId ? state.assets.find((a) => a.id === draft.materialId) : undefined
  )
  const imageBusy = useImageStore((state) => state.busy)
  const defaults = useSettings()
  const models = useChatStore((state) =>
    sessionId === null ? undefined : state.sessionCache[sessionId]?.models
  )
  const settings = useMemo(() => settingsForModels(models, defaults), [models, defaults])
  const { mode: newChatMode, chatProtocol } = settings
  const mode = lockedMode ?? newChatMode
  const text = mode === 'image' ? withoutSkills(draft) : draft.text
  const importingHistory = useChatStore((state) => state.importingHistory)
  const isMobile = useIsMobile()
  const { cap: capability, levels, key, image, detected } = getChatModelContext(settings)
  const activeWorkspaceId = useWorkspace((state) => state.activeId)
  const workspaceName = useWorkspace((state) => state.name)
  const sessionWorkspaceId = useChatStore((state) =>
    sessionId === null ? undefined : state.sessionCache[sessionId]?.workspaceId
  )
  const toolsUnavailable =
    mode !== 'image' &&
    !image &&
    !!workspaceName &&
    (sessionId === null || sessionWorkspaceId === activeWorkspaceId) &&
    !!settings.chatId &&
    !!settings.chatModel &&
    !!settings.apiKey &&
    capability.supportsTools !== true
  const hideNotice = useSettingsDialog(
    (state) => state.open || state.unlockOpen || state.dismissedToolNotices.has(key)
  )
  const showToolNotice = toolsUnavailable && capability.supportsTools === undefined && !hideNotice
  const configureTools = () => {
    dismissToolNotice(key)
    openModelDetail(settings.chatId, settings.chatModel, 'tools')
  }
  const fileInputRef = useRef<HTMLInputElement>(null)
  const wrapper = useRef<HTMLDivElement>(null)
  const imageInput = useRef<HTMLTextAreaElement>(null)
  const editor = useRef<HTMLDivElement>(null)
  const input = mode === 'image' ? imageInput : editor
  const acceptFiles = (files: File[]) => {
    if (
      files.length === 0 ||
      useChatStore.getState().importingHistory ||
      !ensureApiKey(mode, sessionId)
    ) {
      return
    }
    if (
      mode === 'image' &&
      (files.length + attachments.length > 1 || !/^image\/(png|jpeg|webp)$/.test(files[0].type))
    ) {
      showToast(t('uiPleaseUseOnePngJpegOrWebpReferenceImage'))
      return
    }
    if (
      mode !== 'image' &&
      chatProtocol !== 'anthropic' &&
      (!capability.supportsVision || files.some((f) => !f.type.startsWith('image/')))
    ) {
      showToast(t('uiSwitchToAVisionCapableChatModel'))
      return
    }
    const error = addDraftFiles(sessionId, files, mode, settings)
    if (error) {
      showToast(error)
    }
  }
  const retryFile = useCallback(
    (id: string) => {
      if (!useChatStore.getState().importingHistory && ensureApiKey(mode, sessionId)) {
        retryDraftAttachment(sessionId, id, getSessionSettings(sessionId))
      }
    },
    [sessionId, mode]
  )
  const removeFile = useCallback(
    (id: string) => {
      if (!useChatStore.getState().importingHistory) {
        removeDraftAttachment(sessionId, id)
      }
    },
    [sessionId]
  )
  const dragging = useFileDrop(acceptFiles)

  // 排队、上传中或上传失败的附件都留在输入框，全部上传成功后才能发送
  const canSend =
    !importingHistory &&
    !streaming &&
    !(mode !== 'chat' && imageBusy) &&
    draftReady &&
    (mode !== 'image' || !!text.trim())

  const send = () => {
    if (
      !canSend ||
      useChatStore.getState().importingHistory ||
      (mode !== 'chat' && useImageStore.getState().busy) ||
      !prepareDraftMessage(getDraft(sessionId), useUploads.getState().tasks)
    ) {
      return
    }
    // 文本与上传完成态由提交动作读取最新快照，不使用上一次渲染的草稿。
    if (!ensureApiKey(mode, sessionId)) {
      return
    }
    if (mode === 'image' && (attachments.length > 1 || attachments.some((item) => !item.isImage))) {
      showToast(t('uiImageGenerationSupportsOneReferenceImage'))
      return
    }
    if (!sendMessage(sessionId, { useDefaultPermission: isMobile })) {
      return
    }
    if (isMobile) {
      input.current?.blur()
    } else {
      input.current?.focus()
    }
  }

  return (
    <>
      <div
      ref={wrapper}
      className={clsx(styles.wrapper, sessionId === null ? styles.home : styles.session)}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          input.current?.focus({ preventScroll: true })
        }
      }}
    >
      {canPickDirectory() ? (
        <div className={styles.workspaceBar}>
          <WorkspacePicker sessionId={sessionId} />
          {toolsUnavailable && !showToolNotice && (
            <button type="button" className={styles.toolSettings} onClick={configureTools}>
              {t(detected.supportsTools === false
                ? 'workspaceToolsUnavailable'
                : 'workspaceConfigureTools')}
            </button>
          )}
        </div>
      ) : null}
      <div className={styles.inputExtras}>
        {mode !== 'chat' ? <ImageParameters /> : null}
        {mode === 'advanced' && sessionId && draft.materialId ? (
          <div className={styles.modelRow}>
            {material ? (
              <>
                <img src={material.dataUrl} width="36" height="36" alt={t('uiReferenceImageForTheCurrentTurn')} />
                <small
                  title={
                    capability.supportsVision &&
                    chatProtocol !== 'anthropic' &&
                    material.dataUrl.startsWith('data:image/')
                      ? t('uiBothModelsWillReceiveThisImage')
                      : t('uiOnlyTheImageModelReceives')
                  }
                >
                  {t('uiEachRoundIsBilledPerImage')}
                  {attachments.some((file) => file.isImage) && (
                    <span>{t('uiChatModelExtractsDetailsAndTheImageModelReceivesBaseImage')}</span>
                  )}
                </small>
              </>
            ) : (
              <small>{t('uiReferenceImageIsUnavailablePleaseSelectAgain')}</small>
            )}
            <button
              type="button"
              className={styles.exitMaterial}
              onClick={() => setDraftMaterial(sessionId)}
            >
              {t('uiExitContinuousImageCreation')}
            </button>
          </div>
        ) : null}
        <DraftAttachments items={attachments} onRetry={retryFile} onRemove={removeFile} />
      </div>
      <div className={styles.textareaWrapper}>
        {mode === 'image' ? (
          <>
            <textarea
              id="chat-input"
              ref={imageInput}
              className={styles.textarea}
              placeholder={
                attachments.length
                  ? t('uiDescribeTheChangesYouWant')
                  : t('uiDescribeAnImageOrAddAReference')
              }
              rows={2}
              // 移动端不自动聚焦，避免一打开就弹出键盘
              autoFocus={!isMobile}
              disabled={importingHistory}
              value={text}
              onChange={(event) => setText(event.target.value)}
              onMouseDown={(event) => {
                // 首次点击时手动聚焦，避免 Safari 把整个页面滚到输入框位置。
                if (
                  isMobile &&
                  event.button === 0 &&
                  document.activeElement !== event.currentTarget
                ) {
                  event.preventDefault()
                  event.currentTarget.focus({ preventScroll: true })
                }
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  send()
                }
              }}
              onPaste={(event) => {
                const files = Array.from(event.clipboardData.files)
                if (files.length > 0) {
                  event.preventDefault()
                  acceptFiles(files)
                }
              }}
            />
            <div className={styles.mirror} aria-hidden>
              {`${text}\n`}
            </div>
          </>
        ) : (
          <SkillComposer
            sessionId={sessionId}
            anchor={wrapper}
            editor={editor}
            value={draft}
            mobile={isMobile}
            disabled={importingHistory}
            placeholder={
              mode === 'chat'
                ? t('uiSendAMessageToTheAssistant')
                : material
                  ? t('uiContinueTheConversationAndImage')
                  : t('uiChatOrAskTheAssistantToDraw')
            }
            onFiles={acceptFiles}
            send={send}
          />
        )}
      </div>
      <div className={styles.functionRow} data-mode={mode}>
        {lockedMode === undefined ? <ModeSwitch mode={mode} /> : null}
        {!isMobile && mode !== 'image' ? (
          <PermissionControl sessionId={sessionId} />
        ) : null}
        <div className={styles.right}>
          <IconButton
            size="m"
            tone="primary"
            icon={<IconPaperclipOutline16 />}
            tooltip={t('uploadFile')}
            disabled={importingHistory}
            onClick={() => ensureApiKey(mode, sessionId) && fileInputRef.current?.click()}
          />
          <input
            ref={fileInputRef}
            type="file"
            multiple={mode !== 'image'}
            hidden
            accept={
              mode === 'image' || chatProtocol !== 'anthropic'
                ? 'image/png,image/jpeg,image/webp'
                : ACCEPT
            }
            onChange={(event) => {
              acceptFiles(Array.from(event.target.files ?? []))
              event.target.value = ''
            }}
          />
          {mode !== 'image' && (
            <ModelPicker kind="chat" sessionId={sessionId} settings={settings} levels={levels} />
          )}
          {mode !== 'chat' && (
            <ModelPicker kind="image" sessionId={sessionId} settings={settings} />
          )}
          {streaming && sessionId ? (
            <button
              type="button"
              className={styles.sendButton}
              aria-label={t('chatInputStopButtonTooltip')}
              onClick={() => {
                stopReply(sessionId)
              }}
            >
              <IconStopFill16 />
            </button>
          ) : (
            <button
              type="button"
              className={clsx(styles.sendButton, !canSend && styles.disabled)}
              aria-label={t('send')}
              aria-disabled={!canSend}
              onClick={send}
            >
              <IconSendOutline16 />
            </button>
          )}
        </div>
      </div>
      {dragging ? <DragMask /> : null}
      </div>
      {showToolNotice ? (
        <Modal
          title={t('workspaceUnsupportedModelTitle')}
          closable
          onClose={() => dismissToolNotice(key)}
          footer={
            <Button size="m" autoFocus onClick={configureTools}>
              {t('confirm')}
            </Button>
          }
        >
          <div className={styles.toolNotice}>
            {t('workspaceUnsupportedModelMessage', { model: settings.chatModel })}
          </div>
        </Modal>
      ) : null}
    </>
  )
}


const ModeSwitch = ({ mode }: { mode: AppMode }) => {
  const t = useTranslate()
  return (
    <div className={styles.modeSwitch} role="tablist" aria-label={t('workMode')}>
      {(['chat', 'image', 'advanced'] as const).map((value) => (
        <button
          key={value}
          type="button"
          role="tab"
          aria-selected={mode === value}
          className={clsx(styles.modeButton, mode === value && styles.modeSelected)}
          onClick={() => setMode(value)}
        >
          {t(value)}
        </button>
      ))}
    </div>
  )
}

const PermissionControl = ({ sessionId }: { sessionId: string | null }) => {
  const defaultMode = useSettings((state) => state.defaultPermissionMode)
  const permission = useChatStore((state) =>
    sessionId === null
      ? (state.draftPermissionMode ?? defaultMode)
      : (state.sessionCache[sessionId]?.permissionMode ?? 'ask')
  )
  return (
    <div className={styles.workspaceControls}>
      <PermissionSelect
        className={styles.permissionButton}
        icon={<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" aria-hidden>
          <path d="M8 1.3 14 3.5V7c0 4-3 6.3-6 7.7C5 13.3 2 11 2 7V3.5Z" />
          <path d="m5.2 7.5 1.9 1.9 3.8-4" />
        </svg>}
        value={permission}
        onChange={(value) => setSessionPermissionMode(sessionId, value)}
      />
    </div>
  )
}
