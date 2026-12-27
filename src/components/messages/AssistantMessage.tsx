import { useTypedText } from './useTypedText.js'
import { replyText } from '../../services/chat/presentation.js'
import { useTranslate } from '../../i18n/index.js'
import clsx from 'clsx'
import { memo } from 'react'
import { IconRefreshOutline16, IconWarningOutline16 } from '../base/icons.js'
import { describeReply } from '../../services/chat/describe.js'
import { canContinueReply } from '../../services/chat/reply.js'
import { continueReply, regenerateReply } from '../../services/chat/store.js'
import type { AssistantMessage as AssistantMessageType } from '../../services/chat/types.js'
import { ensureApiKey, openSettings } from '../settings/settingsDialogState.js'
import { IconButton } from '../base/IconButton.js'
import { Button } from '../base/Button.js'
import { useToolConfirmation } from '../../services/tools/confirmation.js'
import { Markdown } from '../markdown/Markdown.js'
import { SiteThumbnails } from '../search/SiteLogo.js'
import { toggleSearchPanel, useSearchPanel } from '../search/searchPanelState.js'
import { CopyButton } from './CopyButton.js'
import { RuntimeDetails } from './RuntimeDetails.js'
import { ReplyArea } from './ReplyArea.js'
import { useReplyView } from './useReplyView.js'
import { ClarificationPrompt } from './ClarificationPrompt.js'
import { parseClarification, stripClarificationDirective } from './clarification.js'
import {
  BranchSwitcher,
  type MessageVersions,
  type SelectMessageVersion,
} from './BranchSwitcher.js'
import styles from './AssistantMessage.module.css'

export const AssistantMessage = memo(function AssistantMessage({
  sessionId,
  message,
  question,
  canRetry,
  isLast,
  streaming,
  busy,
  versions,
  onSelectVersion,
}: {
  sessionId: string
  message: AssistantMessageType
  question: string
  canRetry: boolean
  isLast: boolean
  streaming: boolean
  busy: boolean
  versions: MessageVersions
  onSelectVersion: SelectMessageVersion
}) {
  const t = useTranslate()
  const waitingFor = useToolConfirmation((state) => state.pending.find(p => p.messageId === message.id))
  const view = useReplyView(message, streaming)
  const files = view.steps.filter(step => step.type === 'file')
  const current = files.findIndex(step => !step.result)
  const fileStatus = [
    streaming && current >= 0 && t('workspaceStep', { step: current + 1 }),
    waitingFor ? t('workspaceWaiting') : message.status === 'stopped' && t('workspaceStopped'),
  ].filter(Boolean).join(' · ')
  const clarification = parseClarification(
    message.blocks.map((block) => (block.type === 'text' ? block.text : '')).join('')
  ).request
  const answer = view.answer
    ? {
        ...view.answer,
        markdown: stripClarificationDirective(view.answer.markdown),
        text: stripClarificationDirective(view.answer.text),
      }
    : null
  const panelEntry = useSearchPanel((state) => state.entry)
  const notice = streaming ? null : describeReply(message)
  // 安全拒绝：已下发的思考与正文按协议丢弃，只显示模板答复。
  const refused = message.stopReason === 'refusal'
  const displayAnswer = refused ? null : answer?.markdown.trim() ? answer : null
  const typed = useTypedText(displayAnswer?.markdown ?? '', streaming)
  const responseText = [
    refused ? null : stripClarificationDirective(replyText(view)),
    notice?.presentation === 'response' ? notice.text : null,
  ]
    .filter(Boolean)
    .join('\n\n')
  const copyText = responseText || notice?.text
  const waiting = streaming && view.steps.length === 0 && !view.answer && !message.thinking
  const summaryEntry = `${message.id}-summary`
  return (
    <div className={styles.message}>
      {files.length && fileStatus ? <small role="status">{fileStatus}</small> : null}
      {streaming && message.summarizing ? (
        <small role="status">{t('chatMemorySummarizing')}</small>
      ) : message.contextMemory ? (
        <details className={styles.memory}>
          <summary>
            {t(
              message.contextMemory.kind === 'excerpt'
                ? 'chatMemoryExcerpt'
                : message.contextMemory.partial ? 'chatMemoryPartial' : 'chatMemorySummary',
              { count: message.contextMemory.rounds }
            )}
          </summary>
          <div>
            <span>{message.contextMemory.text}</span>
            {message.contextMemory.quotes && (
              <>
                <br /><br />
                <strong>{t('chatMemoryQuotes')}</strong>
                <br />
                {message.contextMemory.quotes}
              </>
            )}
          </div>
        </details>
      ) : message.contextTrimmed ? (
        <small role="status">{t('uiModelContextTrimmed')}</small>
      ) : null}
      {message.toolResultsShortened && <small role="status">{t('chatMemoryTools')}</small>}
      {refused ? null : (
        <ReplyArea
          message={message}
          view={view}
          streaming={streaming}
          hasResponse={!!responseText}
          isLatestTurn={isLast}
        />
      )}
      {displayAnswer ? (
        <Markdown
          className="ds-assistant-message-main-content"
          content={typed}
          loading={streaming}
          cacheKey={message.id}
          disableLink={false}
          sources={view.sources}
        />
      ) : null}
      {!streaming && isLast && clarification && message.mode !== 'image' ? (
        <ClarificationPrompt
          request={clarification}
          sessionId={sessionId}
          mode={message.mode ?? 'chat'}
        />
      ) : null}
      {waiting && message.mode !== 'image' ? (
        <div className={styles.waiting}>
          {[0, 1, 2].map((index) => (
            <span key={index} className={styles.waitingDot} />
          ))}
        </div>
      ) : null}
      {notice?.presentation === 'response' ? (
        <Markdown
          className="ds-assistant-message-main-content"
          content={notice.text}
          loading={false}
          cacheKey={`${message.id}-template`}
          disableLink={false}
        />
      ) : notice ? (
        <div className={styles.notice}>
          <IconWarningOutline16 />
          <span>
            {notice.text}
            {notice.action === 'apiKey' ? (
              <>
                {' '}
                <button
                  type="button"
                  className={styles.noticeAction}
                  onClick={() => openSettings('models')}
                >
                  {t('changeApiKey')}
                </button>
              </>
            ) : null}
            {notice.action === 'topUp' ? (
              <button
                type="button"
                className={styles.noticeAction}
                onClick={() => openSettings('models')}
              >
                {t('uiSwitchConnection')}
              </button>
            ) : null}
          </span>
        </div>
      ) : null}
      {!streaming && !refused && view.searchResults.length > 0 ? (
        <div
          className={clsx(styles.summary, panelEntry === summaryEntry && styles.summaryActive)}
          onClick={() => toggleSearchPanel(summaryEntry, view.searchResults)}
        >
          <SiteThumbnails sources={view.searchResults} />
          <span>
            {t(
              view.searchResults.length === 1 ? 'messageSearchSummary' : 'messageSearchSummaries',
              { count: view.searchResults.length }
            )}
          </span>
        </div>
      ) : null}
      {!streaming && message.mode !== 'image' && (
        <RuntimeDetails message={message} question={question} />
      )}
      {streaming || message.mode === 'image' ? null : (
        <div className={styles.bottom}>
          <BranchSwitcher versions={versions} disabled={busy} onSelect={onSelectVersion} />
          <div className={clsx(styles.actions, isLast && styles.alwaysShow)}>
            {copyText ? <CopyButton text={copyText} /> : null}
            <IconButton
              icon={<IconRefreshOutline16 />}
              tooltip={t('regenerate')}
              tooltipPlacement="bottom"
              disabled={busy || refused || !canRetry}
              onClick={() => {
                if (ensureApiKey(message.mode ?? 'chat', sessionId)) {
                  regenerateReply(sessionId, message.id)
                }
              }}
            />
          </div>
          {canRetry && isLast && canContinueReply(message) ? (
            <Button
              variant="outlined"
              size="s"
              className={styles.continueButton}
              disabled={busy}
              onClick={() => {
                continueReply(sessionId, message.id)
              }}
            >
              {t('continueGenerating')}
            </Button>
          ) : null}
        </div>
      )}
    </div>
  )
})
