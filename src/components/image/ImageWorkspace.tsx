import { useState } from 'react'
import {
  retryImageSave,
  retryImageTask,
  stopImageGeneration,
  useImageStore,
  type ImageAsset,
} from '../../services/images/store.js'
import type { AppMode } from '../../services/settings.js'
import { getImageWorkspace, getSessionSettings } from '../../services/chat/store.js'
import {
  addDraftFiles,
  getDraft,
  setDraftProse,
  setDraftText,
  setDraftMaterial,
} from '../../services/chat/drafts.js'
import { Modal } from '../base/Modal.js'
import { Button } from '../base/Button.js'
import { showToast } from '../base/toastState.js'
import { useTranslate, translate } from '../../i18n/index.js'
import styles from './ImageWorkspace.module.css'

const reference = async (asset: ImageAsset, sessionId: string) => {
  if (getDraft(sessionId).attachments.length) {
    showToast(translate('uiRemoveDraftAttachmentsFirst'))
    return
  }
  try {
    const blob = await (await fetch(asset.dataUrl)).blob()
    const file = new File([blob], 'reference.' + asset.parameters.outputFormat, { type: blob.type })
    const error = addDraftFiles(sessionId, [file], 'image')
    if (error) {
      showToast(error)
    }
  } catch {
    showToast(translate('uiUnableToReadImageDownloadAndAdd'))
  }
}
export const ImageWorkspace = ({
  messageId,
  sessionId,
  mode,
}: {
  messageId: string
  sessionId: string
  mode?: AppMode
}) => {
  const t = useTranslate()
  const { assets, tasks, busy } = useImageStore()
  const task = tasks[messageId]?.association.sessionId === sessionId ? tasks[messageId] : undefined
  const images = assets.filter((a) => a.messageId === messageId && a.sessionId === sessionId)
  const [preview, setPreview] = useState<ImageAsset>()
  const [error, setError] = useState('')
  return (
    <div className={styles.workspace}>
      {task && task.status !== 'done' ? (
        <div className={styles.status} role="status">
          {task.status === 'running' ? (
            <>
              <i />
              {t('uiGeneratingImage')} · {task.config.model}
              <Button variant="outlined" size="s" onClick={stopImageGeneration}>
                {t('uiStopWaiting')}
              </Button>
            </>
          ) : (
            <>
              {task.status === 'error' && t('uiImageGeneration') + ' · ' + task.config.model + ' — '}
              {task.error || t('uiNotCompleted')}
              {mode === 'image' || mode === 'advanced' ? (
                <Button
                  variant="outlined"
                  size="s"
                  disabled={busy}
                  onClick={() => {
                    setError('')
                    void retryImageTask(
                      messageId,
                      getSessionSettings(sessionId),
                      getImageWorkspace(sessionId)
                    ).catch((reason) => setError(reason.message))
                  }}
                >
                  {t('uiRetryThisTurn')}
                </Button>
              ) : null}
            </>
          )}
        </div>
      ) : null}
      {error ? <div role="alert">{error}</div> : null}
      {task?.status === 'done' && !images.length ? (
        <div role="status">{t('uiLocalImageUnavailableImportBackup')}</div>
      ) : null}
      <div className={styles.grid}>
        {images.map((asset, i) => (
          <article key={asset.id} className={styles.card}>
            <button type="button" className={styles.imageButton} onClick={() => setPreview(asset)}>
              <img loading="lazy" src={asset.dataUrl} alt={asset.prompt} />
            </button>
            <div className={styles.meta}>
              {asset.model} ·{' '}
              {asset.width ? asset.width + ' × ' + asset.height : asset.parameters.size} ·{' '}
              {asset.parameters.quality} · {asset.parameters.outputFormat.toUpperCase()} · {i + 1}/
              {images.length}
            </div>
            {asset.workspacePath === null ? (
              <small role="status">{t('uiImageWorkspaceSaveFailed')}</small>
            ) : null}
            <details>
              <summary>{t('uiGenerationDetails')}</summary>
              <p>{asset.prompt}</p>
              <small>
                {new Date(asset.createdAt).toLocaleString()} ·{' '}
                {asset.persisted ? t('uiSavedOnThisDevice') : t('uiDownloadSoon')}
                {asset.sourceId ? ' · ' + t('uiReferenceImageEdit') : ''}
              </small>
              {asset.workspacePath ? (
                <small>{t('uiImageWorkspaceSaved', { path: asset.workspacePath })}</small>
              ) : null}
              {asset.requestId ? <small>{t('uiRequestId')} · {asset.requestId}</small> : null}
            </details>
            <div className={styles.actions}>
              <a
                href={asset.dataUrl}
                download={'image-' + asset.id + '.' + asset.parameters.outputFormat}
              >
                {t('uiDownload')}
              </a>
              {mode === 'image' ? (
                <button type="button" onClick={() => void reference(asset, sessionId)}>
                  {t('uiSetAsReferenceImage')}
                </button>
              ) : null}
              {mode === 'advanced' ? (
                <button
                  type="button"
                  onClick={() => {
                    setDraftMaterial(sessionId, asset.id)
                    const input = document.querySelector<HTMLElement>('#chat-input')
                    input?.focus({ preventScroll: true })
                    input?.scrollIntoView({ block: 'nearest' })
                  }}
                >
                  {t('uiContinueImageConversation')}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  if (mode === 'advanced') {
                    setDraftProse(sessionId, asset.prompt)
                  } else {
                    setDraftText(sessionId, asset.prompt)
                  }
                }}
              >
                {t('uiReusePrompt')}
              </button>
              {!asset.persisted ? (
                <button
                  type="button"
                  onClick={() =>
                    void retryImageSave(asset).then((saved) =>
                      showToast(saved ? translate('uiSaved') : translate('uiSaveFailedDownloadImage'))
                    )
                  }
                >
                  {t('uiRetrySave')}
                </button>
              ) : null}
            </div>
          </article>
        ))}
      </div>
      {preview ? (
        <Modal
          title={t('uiImagePreview')}
          className={styles.preview}
          closable
          onClose={() => setPreview(undefined)}
        >
          <img src={preview.dataUrl} alt={preview.prompt} />
        </Modal>
      ) : null}
    </div>
  )
}
