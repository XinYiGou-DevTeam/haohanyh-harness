import { useTranslate } from '../../i18n/index.js'
import type { AssistantMessage } from '../../services/chat/types.js'
import type { FileStep } from '../../services/chat/view.js'
import { useToolConfirmation } from '../../services/tools/confirmation.js'
import { Button } from '../base/Button.js'
import styles from './ReplyArea.module.css'

const statusLabels = {
  done: 'workspaceDone', rejected: 'workspaceRejected', failed: 'workspaceFailed', stopped: 'workspaceStopped',
} as const

/** 工具结果和写入预览只按纯文本展示。 */
export function FileToolCard({step, message}: {step: FileStep; message: AssistantMessage}) {
  const t = useTranslate()
  const {call, result} = step
  const pending = useToolConfirmation(state => state.pending.find(p => p.messageId === message.id && p.call === call))
  const input = call.input as Record<string, unknown> | null
  const path = typeof input?.path === 'string' ? input.path : ''
  const status = result ? statusLabels[result.status] : pending ? 'workspaceWaiting' :
    message.status === 'stopped' ? 'workspaceStopped' : message.status === 'error' || message.status === 'done' ? 'workspaceFailed' : 'workspaceRunning'
  const summary = <><strong>{call.name}</strong> <bdi>{path}</bdi> <span>{t(status)}</span></>
  return (
    <div className={styles.fileTool} data-state={status}>
      {result ? (
        <details><summary>{summary}</summary><pre>{result.content}</pre></details>
      ) : <div>{summary}</div>}
      {pending ? (
        <section>
          <strong>{t('workspaceConfirm')}</strong>
          {call.name === 'edit_file' ? (
            <>
              <div>{t('workspaceBefore')}</div><pre>{String(input?.oldText ?? '')}</pre>
              <div>{t('workspaceAfter')}</div><pre>{String(input?.newText ?? '')}</pre>
            </>
          ) : (
            <><div>{t('workspaceOverwrite')}</div><pre>{String(input?.content ?? '')}</pre></>
          )}
          <footer>
            <Button variant="outlined" size="s" onClick={() => pending.answer(false)}>{t('workspaceConfirmNo')}</Button>
            <Button variant="primary" size="s" onClick={() => pending.answer(true)}>{t('workspaceConfirmYes')}</Button>
          </footer>
        </section>
      ) : null}
    </div>
  )
}
