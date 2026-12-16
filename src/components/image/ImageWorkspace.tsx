import { useState } from 'react'
import {
  retryImageSave,
  retryImageTask,
  stopImageGeneration,
  useImageStore,
  type ImageAsset,
} from '../../services/images/store.js'
import type { AppMode } from '../../services/settings.js'
import { getSessionSettings } from '../../services/chat/store.js'
import {
  addDraftFiles,
  getDraft,
  setDraftText,
  setDraftMaterial,
} from '../../services/chat/drafts.js'
import { Modal } from '../base/Modal.js'
import { Button } from '../base/Button.js'
import { showToast } from '../base/toastState.js'
import styles from './ImageWorkspace.module.css'

const reference = async (asset: ImageAsset, sessionId: string) => {
  if (getDraft(sessionId).attachments.length) {
    showToast('请先移除草稿中的附件')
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
    showToast('无法读取图片，请下载后手动添加。')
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
              正在绘制 · {task.config.model}
              <Button variant="outlined" size="s" onClick={stopImageGeneration}>
                停止等待
              </Button>
            </>
          ) : (
            <>
              {task.status === 'error' && '生图 · ' + task.config.model + ' — '}
              {task.error || '未完成'}
              {mode === 'image' || mode === 'advanced' ? (
                <Button
                  variant="outlined"
                  size="s"
                  disabled={busy}
                  onClick={() => {
                    setError('')
                    void retryImageTask(messageId, getSessionSettings(sessionId)).catch((reason) =>
                      setError(reason.message)
                    )
                  }}
                >
                  重试本轮
                </Button>
              ) : null}
            </>
          )}
        </div>
      ) : null}
      {error ? <div role="alert">{error}</div> : null}
      {task?.status === 'done' && !images.length ? (
        <div role="status">本地图片不可用，请尝试导入图片备份。</div>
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
            <details>
              <summary>生成信息</summary>
              <p>{asset.prompt}</p>
              <small>
                {new Date(asset.createdAt).toLocaleString()} ·{' '}
                {asset.persisted ? '已保存在本机' : '请及时下载'}
                {asset.sourceId ? ' · 参考图编辑' : ''}
              </small>
              {asset.requestId ? <small>请求 ID · {asset.requestId}</small> : null}
            </details>
            <div className={styles.actions}>
              <a
                href={asset.dataUrl}
                download={'image-' + asset.id + '.' + asset.parameters.outputFormat}
              >
                下载
              </a>
              {mode === 'image' ? (
                <button type="button" onClick={() => void reference(asset, sessionId)}>
                  设为参考图
                </button>
              ) : null}
              {mode === 'advanced' ? (
                <button
                  type="button"
                  onClick={() => {
                    setDraftMaterial(sessionId, asset.id)
                    const input = document.querySelector<HTMLTextAreaElement>('#chat-input')
                    input?.focus({ preventScroll: true })
                    input?.scrollIntoView({ block: 'nearest' })
                  }}
                >
                  继续聊图
                </button>
              ) : null}
              <button type="button" onClick={() => setDraftText(sessionId, asset.prompt)}>
                复用提示词
              </button>
              {!asset.persisted ? (
                <button
                  type="button"
                  onClick={() =>
                    void retryImageSave(asset).then((saved) =>
                      showToast(saved ? '已保存' : '保存失败，请下载')
                    )
                  }
                >
                  重试保存
                </button>
              ) : null}
            </div>
          </article>
        ))}
      </div>
      {preview ? (
        <Modal
          title="图片预览"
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
