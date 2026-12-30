import { useEffect, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { useEnhance } from '../../services/enhance/state.js'
import { useSettings } from '../../services/settings.js'
import { mountPage } from '../../services/enhance/pageBridge.js'
import type { Review } from '../../services/enhance/pageActions.js'
import type { EnhanceTab } from '../../services/enhance/slash.js'
import { Modal } from '../base/Modal.js'
import { Button } from '../base/Button.js'
import styles from '../plugins/Plugins.module.css'

type Prompt = Review & { finish: (answer: string | null) => void }
function Approval({ prompt }: { prompt: Prompt }) {
  const t = useTranslate(),
    en = useSettings((s) => s.locale === 'en-US')
  const [value, set] = useState(prompt.initial ?? '')
  const [title, label] = {
    'session.rename': [en ? 'Rename chat' : '重命名会话', en ? 'Save' : '保存'],
    'session.remove': [
      en ? 'Delete permanently?' : '永久删除以下会话及未引用的附件？',
      t('delete'),
    ],
    'session.export': [
      en ? 'Export selected chats and attachments?' : '导出选中会话和附件？',
      en ? 'Export' : '导出',
    ],
    'model.review': [
      en ? 'Send to this model? Charges may apply.' : '发送给此模型？可能产生费用。',
      en ? 'Confirm and send' : '确认发送',
    ],
    'clipboard.paste': [
      en ? 'Import clipboard text as a script draft?' : '读取剪贴板文本并导入为脚本草稿？',
      t('pluginAllow'),
    ],
    'page.link': [en ? 'Open external site?' : '打开外部网站？', t('pluginAllow')],
  }[prompt.action]
  return (
    <Modal
      title={title}
      className={styles.review}
      onClose={() => prompt.finish(null)}
      footer={
        <>
          <Button variant="outlined" size="m" onClick={() => prompt.finish(null)}>
            {t('cancel')}
          </Button>
          <Button
            variant={prompt.action === 'session.remove' ? 'danger' : 'primary'}
            size="m"
            disabled={prompt.initial !== undefined && !value.trim()}
            onClick={() => prompt.finish(value)}
          >
            {label}
          </Button>
        </>
      }
    >
      {prompt.initial !== undefined ? (
        <input maxLength={512} value={value} onChange={(e) => set(e.target.value)} />
      ) : (
        <pre
          style={{
            whiteSpace: 'pre-wrap',
            overflowWrap: 'anywhere',
            maxHeight: '55vh',
            overflow: 'auto',
          }}
        >
          {prompt.summary}
        </pre>
      )}
    </Modal>
  )
}
export function IsolatedPage({
  initialTab,
  close,
  updates,
}: {
  initialTab?: EnhanceTab
  close: () => void
  updates: () => void
}) {
  const t = useTranslate(),
    access = useEnhance((s) => s.access),
    reason = useEnhance((s) => s.reason),
    error = useEnhance((s) => s.error)
  const ref = useRef<HTMLDivElement>(null),
    pending = useRef<Prompt>()
  const [prompt, show] = useState<Prompt>(),
    [failure, fail] = useState('')
  useEffect(() => {
    if (!access || !ref.current) {
      return
    }
    fail('')
    return mountPage(
      ref.current,
      access,
      initialTab,
      (details, signal) =>
        new Promise((resolve) => {
          if (signal.aborted || pending.current) {
            resolve(null)
            return
          }
          const cancel = () => finish(null)
          const finish = (v: string | null) => {
            signal.removeEventListener('abort', cancel)
            pending.current = undefined
            show(undefined)
            resolve(v)
          }
          signal.addEventListener('abort', cancel, { once: true })
          pending.current = { ...details, finish }
          show(pending.current)
        }),
      close,
      updates,
      fail
    )
  }, [access, initialTab, close, updates])
  return (
    <>
      {failure || error ? (
        <p role="alert">{failure || reason || t('pluginStore')}</p>
      ) : (
        !access && <p role="status">…</p>
      )}
      <div ref={ref} style={{ flex: '1 1 0', minHeight: 240 }} />
      {prompt && <Approval prompt={prompt} />}
    </>
  )
}
