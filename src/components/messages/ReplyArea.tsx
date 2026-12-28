import { useTranslate } from '../../i18n/index.js'
import clsx from 'clsx'
import { memo, useEffect, useId, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import {
  IconBrowseOutline16,
  IconBrowseWarningOutline16,
  IconChevronDownOutline14,
  IconChevronRightOutline14,
  IconCheckedOutline14,
  IconCloseFill14,
  IconLinkOutline16,
  IconRightUpOutline14,
  IconSearchOutline16,
  IconSearchWarningOutline16,
  IconThinkOutline16,
} from '../base/icons.js'
import { modelActivityColor } from '../base/ModelLabel.js'
import { replyModelId, type AssistantMessage } from '../../services/chat/types.js'
import { useSettings } from '../../services/settings.js'
import { openModelDetail } from '../settings/settingsDialogState.js'
import { requestSummary } from '../../services/models/reasoning.js'
import {
  groupWorkDetails,
  workDetailsPolicy,
  type ProcessGroup as ProcessGroupType,
} from '../../services/chat/presentation.js'
import {
  getAreaTitle,
  isDeepSearchKind,
  isImageSearchKind,
  type FindStep,
  type OpenStep,
  type PageItem,
  type ReadLinkStep,
  type ReplyView,
  type SearchStep,
  type Source,
  type Step,
} from '../../services/chat/view.js'
import { FileToolCard } from './FileToolCard.js'
import { Tooltip } from '../base/Tooltip.js'
import { Markdown } from '../markdown/Markdown.js'
import { SiteThumbnails } from '../search/SiteLogo.js'
import { toggleSearchPanel, useSearchPanel } from '../search/searchPanelState.js'
import styles from './ReplyArea.module.css'
import { useWorkDetailsDisclosure } from './useWorkDetailsDisclosure.js'
import { stripClarificationDirective } from './clarification.js'
import './thinking.markdown.css'

/** 进行中时每秒刷新，用于思考用时与搜索词轮播 */
const useTicker = (active: boolean, interval: number) => {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!active) {
      return
    }
    const timer = setInterval(() => setTick((value) => value + 1), interval)
    return () => clearInterval(timer)
  }, [active, interval])
  return tick
}

/** 按展示偏好组织思考、工具步骤和阶段回复，保留原始时间顺序。 */
export const ReplyArea = memo(function ReplyArea({
  message,
  view,
  streaming,
  hasResponse,
  isLatestTurn,
}: {
  message: AssistantMessage
  view: ReplyView
  streaming: boolean
  hasResponse: boolean
  isLatestTurn: boolean
}) {
  const t = useTranslate()
  const mode = useSettings((state) => state.transcriptView)
  const timing = useSettings((state) => state.collapseTiming)
  const replies = useSettings((state) => state.foldedReplies)
  const model = message.model
  const connection = useSettings((state) =>
    state.connections.find(
      (c) => c.id === message.connectionId && c.revision === message.connectionRevision
    )
  )
  const connectionId = model && connection?.models.includes(model) ? connection.id : undefined
  const modelId = replyModelId(message)
  const savedName = message.runtime?.profile.configured
  const activityColor = useMemo(
    () => modelActivityColor(modelId, connection, savedName),
    [modelId, connection, savedName]
  )
  const policy = workDetailsPolicy(mode, timing, message, streaming, isLatestTurn)
  const disclosure = useWorkDetailsDisclosure(policy.turnOpen, mode === 'verbose' || streaming)
  const contentId = useId()
  const items = useMemo(() => groupWorkDetails(view.steps), [view.steps])
  const lastReplyKey = view.steps.findLast((step) => step.type === 'text')?.key
  const titleActive = streaming && !hasResponse
  useTicker(titleActive, 1000)
  const hasThinking = view.steps.some((step) => step.type === 'thinking')
  const chatHint =
    message.protocol === 'openai' &&
    /(?:^|\/)(?:gpt-[56]|o[34])(?:[-.]|$)/i.test(message.model ?? '')
  const askedForSummary =
    (message.protocol === 'responses' ||
      message.protocol === 'anthropic' ||
      message.protocol === 'gemini') &&
    requestSummary({
      ...message,
      model: message.model ?? '',
      capability: message.capabilitySnapshot,
    })
  const noSummary =
    !hasThinking &&
    message.mode !== 'image' &&
    message.stopReason !== 'refusal' &&
    message.status === 'done' &&
    message.thinkingLevel !== 'none' &&
      (message.reasoningUsed ||
      message.thinking ||
      message.blocks.some((block) => block.type === 'thinking') ||
        askedForSummary ||
        (policy.groupsOpen && !items.length && chatHint))
  if (view.steps.length === 0 && !noSummary && !(message.thinking && streaming && !hasResponse)) {
    return null
  }
  const title =
    message.status === 'error'
      ? t('workDetailsFailed')
      : noSummary && !items.length
        ? t('workDetailsUnavailable')
        : hasThinking
          ? getAreaTitle(view, streaming, Date.now(), hasResponse)
          : t(
              streaming
                ? 'workDetails'
                : message.status === 'stopped'
                  ? 'messageThinkStopped'
                  : 'workDetailsDone'
            )
  const canFold =
    noSummary ||
    items.some((item) => item.type === 'process') ||
    (replies === 'final' &&
      items.some((item) => item.type === 'text' && (!!view.answer || item.key !== lastReplyKey)))
  const showTitle = !streaming && canFold
  const stopped = message.status === 'error' || message.status === 'stopped'
  const { open } = disclosure
  return (
    <div
      className={styles.area}
      data-work-details={mode}
      style={{ '--thinking-color': activityColor } as CSSProperties}
    >
      {showTitle ? (
        <button
          type="button"
          className={styles.title}
          aria-label={t('workDetails')}
          aria-expanded={open}
          aria-controls={contentId}
          disabled={mode === 'verbose'}
          onClick={(event) => disclosure.toggle(event.currentTarget)}
        >
          <span className={clsx(styles.titleIcon, stopped && styles.stoppedIcon)}>
            <IconThinkOutline16 />
          </span>
          <span className={clsx(styles.titleText, titleActive && styles.shimmer)}>{title}</span>
          {mode === 'verbose' ? null : open ? (
            <IconChevronDownOutline14 />
          ) : (
            <IconChevronRightOutline14 />
          )}
        </button>
      ) : null}
      <div id={contentId} ref={disclosure.contentRef}>
        {noSummary && open ? (
          <small className={styles.summaryNote}>
            {t('workDetailsNoSummary')} {chatHint ? t('workDetailsChatHint') : null}
            {connectionId && model ? (
              <button type="button" onClick={() => openModelDetail(connectionId, model)}>
                {t('uiModelDetails')}
              </button>
            ) : null}
          </small>
        ) : null}
        {items.map((item, index) =>
          item.type === 'file' || item.type === 'plugin' ? (
            <FileToolCard key={item.key} step={item} message={message} />
          ) : item.type === 'text' ? (
            <div
              key={item.key}
              data-work-reply
              hidden={!open && replies === 'final' && (!!view.answer || item.key !== lastReplyKey)}
            >
              <Markdown
                className="ds-assistant-message-main-content"
                content={stripClarificationDirective(item.markdown)}
                loading={false}
                cacheKey={`${message.id}-${item.key}`}
                disableLink={false}
                sources={view.sources}
              />
            </div>
          ) : (
            <div key={item.key} hidden={!open}>
              <ProcessGroup
                group={item}
                message={message}
                view={view}
                streaming={streaming && !view.answer && index === items.length - 1}
                policy={policy}
                reset={!open}
              />
            </div>
          )
        )}
        {items.length === 0 && streaming ? (
          <div className={clsx(styles.title, styles.shimmer)}>{t('messageThinking')}</div>
        ) : null}
      </div>
    </div>
  )
})

const ProcessGroup = ({
  group,
  message,
  view,
  streaming,
  policy,
  reset,
}: {
  group: ProcessGroupType
  message: AssistantMessage
  view: ReplyView
  streaming: boolean
  policy: ReturnType<typeof workDetailsPolicy>
  reset: boolean
}) => {
  const t = useTranslate()
  const disclosure = useWorkDetailsDisclosure(policy.groupsOpen, !policy.groupHeaders, reset)
  const contentId = useId()
  useTicker(streaming, 1000)
  const groupView = { ...view, steps: group.steps }
  const categories = [
    ...new Set(
      group.steps.map((step) => {
        switch (step.type) {
          case 'activity':
            return step.name
          case 'thinking':
            return t(step.blocks[0].summary ? 'workDetailsSummary' : 'workDetailsThinking')
          case 'search':
            return t('workDetailsSearch')
          case 'open':
            return t('workDetailsBrowse')
          case 'find':
            return t('toolFindIntro')
          case 'read_link':
            return t('readingLink')
        }
      })
    ),
  ]
  const title = streaming
    ? getAreaTitle(groupView, streaming, Date.now(), false)
    : categories.slice(0, 3).join(' · ')
  const last = group.steps.at(-1)
  const detail =
    streaming && policy.liveDetail && !disclosure.open
      ? last?.type === 'search'
        ? last.queries.join(' · ')
        : last?.type === 'open'
          ? last.pages.map((page) => page.title).join(' · ')
          : last?.type === 'find'
            ? last.patterns.map((item) => item.pattern).join(' · ')
            : last?.type === 'read_link'
              ? last.links.map((link) => link.title).join(' · ')
              : last?.type === 'thinking'
                ? last.blocks
                    .map((block) => block.thinking)
                    .join('')
                    .trim()
                    .split('\n')[0]
                : ''
      : ''
  return (
    <div className={styles.group} data-work-group>
      {policy.groupHeaders ? (
        <button
          type="button"
          className={styles.title}
          aria-expanded={disclosure.open}
          aria-controls={contentId}
          onClick={(event) => disclosure.toggle(event.currentTarget)}
        >
          <span className={styles.titleIcon}>
            <IconThinkOutline16 />
          </span>
          <span className={clsx(styles.titleText, streaming && styles.shimmer)}>{title}</span>
          {detail ? <span className={styles.detail}>{detail}</span> : null}
          {disclosure.open ? <IconChevronDownOutline14 /> : <IconChevronRightOutline14 />}
        </button>
      ) : null}
      <div id={contentId} ref={disclosure.contentRef} hidden={!disclosure.open}>
        {group.steps.map((step, index) => (
          <StepItem
            key={stepKey(step, index)}
            step={step}
            message={message}
            sources={view.sources}
            streaming={streaming}
            isLast={index === group.steps.length - 1}
            reasoningPreview={policy.reasoningPreview}
            reasoningOpen={policy.groupsOpen}
            reset={reset || !disclosure.open}
          />
        ))}
      </div>
    </div>
  )
}

const stepKey = (step: Step, index: number) => ('key' in step ? step.key : `${step.type}-${index}`)

const StepItem = ({
  step,
  message,
  sources,
  streaming,
  isLast,
  reasoningPreview,
  reasoningOpen,
  reset,
}: {
  step: Exclude<Step, {type: 'file' | 'plugin'}>
  message: AssistantMessage
  sources: Source[]
  streaming: boolean
  isLast: boolean
  reasoningPreview: boolean
  reasoningOpen: boolean
  reset: boolean
}) => {
  const t = useTranslate()
  switch (step.type) {
    case 'activity': {
      const label = {
        wip: 'workDetailsInProgress',
        unknown: 'workDetailsNoResult',
        done: 'workspaceDone',
        failed: 'workspaceFailed',
      } as const
      return (
        <ToolRow
          isLast={isLast}
          icon={
            step.status === 'done' ? (
              <IconCheckedOutline14 />
            ) : step.status === 'failed' ? (
              <IconBrowseWarningOutline16 />
            ) : (
              <IconBrowseOutline16 />
            )
          }
        >
          <span>
            {step.name} · {t(label[step.status])}
          </span>
        </ToolRow>
      )
    }
    case 'thinking': {
      return (
        <ThinkingItem
          step={step}
          message={message}
          streaming={streaming}
          isLast={isLast}
          preview={reasoningPreview}
          defaultOpen={reasoningOpen}
          reset={reset}
        />
      )
    }
    case 'text':
      return (
        <ContentItem isLast={isLast} active={false}>
          <Markdown
            content={step.markdown}
            loading={streaming && isLast}
            cacheKey={`${message.id}-${step.key}`}
            disableLink={false}
            sources={sources}
          />
        </ContentItem>
      )
    case 'search':
      return <SearchRow step={step} message={message} streaming={streaming} isLast={isLast} />
    case 'open':
      return <OpenRow step={step} sources={sources} isLast={isLast} />
    case 'find':
      return <FindRow step={step} isLast={isLast} />
    case 'read_link':
      return <ReadLinkRow step={step} isLast={isLast} />
    default:
      return null
  }
}

const ThinkingItem = ({
  step,
  message,
  streaming,
  isLast,
  preview,
  defaultOpen,
  reset,
}: {
  step: Extract<Step, { type: 'thinking' }>
  message: AssistantMessage
  streaming: boolean
  isLast: boolean
  preview: boolean
  defaultOpen: boolean
  reset: boolean
}) => {
  const t = useTranslate()
  const disclosure = useWorkDetailsDisclosure(defaultOpen, false, reset)
  const contentId = useId()
  const lastBlock = step.blocks.at(-1)
  const thinking =
    streaming && lastBlock?.startedAt !== undefined && lastBlock.endedAt === undefined
  const text = step.blocks.map((block) => block.thinking).join('')
  return (
    <ContentItem isLast={isLast} active={thinking}>
      <button
        type="button"
        className={styles.reasoningTitle}
        aria-expanded={disclosure.open}
        aria-controls={contentId}
        onClick={(event) => disclosure.toggle(event.currentTarget)}
      >
        <span>{t(step.blocks[0].summary ? 'workDetailsSummary' : 'workDetailsThinking')}</span>
        {preview && !disclosure.open ? (
          <span className={styles.detail}>{text.trim().split('\n')[0]}</span>
        ) : null}
        {disclosure.open ? <IconChevronDownOutline14 /> : <IconChevronRightOutline14 />}
      </button>
      <div id={contentId} ref={disclosure.contentRef} hidden={!disclosure.open}>
        <Markdown
          content={text}
          loading={thinking}
          cacheKey={`${message.id}-${step.key}`}
          disableLink
        />
      </div>
    </ContentItem>
  )
}

/** 思考或过程性文字：左侧圆点 + 竖线，小号 markdown */
const ContentItem = ({
  children,
  active,
  isLast,
}: {
  children: ReactNode
  active: boolean
  isLast: boolean
}) => (
  <div className={clsx(styles.content, 'ds-think-content', isLast && styles.lastItem)}>
    <span className={styles.dot}>
      <span className={clsx(styles.dotInner, !active && styles.inactive)} />
    </span>
    {children}
  </div>
)

/** 搜索：普通搜索为「已阅读 N 个网页」，边想边搜为「搜索到 N 个网页」，点击打开搜索结果 */
const SearchRow = ({
  step,
  message,
  streaming,
  isLast,
}: {
  step: SearchStep
  message: AssistantMessage
  streaming: boolean
  isLast: boolean
}) => {
  const t = useTranslate()
  const entry = useSearchPanel((state) => state.entry)
  const wip = step.status === 'wip'
  const tick = useTicker(wip && step.queries.length > 1, 2000)
  const count = step.results.length
  const clickable = !wip && count > 0
  const panelEntry = `${message.id}-search-${step.key}`
  const failed = step.status === 'failed'
  const interrupted = failed && !streaming && message.status === 'stopped'

  let body: ReactNode
  if (wip) {
    body =
      step.queries.length > 0 ? (
        <>
          <span className={styles.prefix}>{t('toolSearchIntro')}</span>
          <span className={styles.query} key={tick}>
            {step.queries[tick % step.queries.length]}
          </span>
        </>
      ) : (
        <span>{t(isImageSearchKind(step.kind) ? 'imageSearching' : 'messageSearching')}</span>
      )
  } else if (interrupted) {
    body = <span>{t('searchStopped')}</span>
  } else if (failed) {
    body = <span>{t('toolSearchFail')}</span>
  } else if (count === 0) {
    body = (
      <span>{t(isDeepSearchKind(step.kind) ? 'toolSearchNoResult' : 'messageSearchNoResult')}</span>
    )
  } else {
    const text = t(
      isDeepSearchKind(step.kind)
        ? count === 1
          ? 'toolSearch1Result'
          : 'toolSearchResults'
        : count === 1
          ? 'messageSearchResult'
          : 'messageSearchResults',
      { count }
    )
    body = (
      <>
        <span className={styles.summary}>{text}</span>
        <SiteThumbnails sources={step.results} />
      </>
    )
  }
  return (
    <div
      className={clsx(
        styles.row,
        !isLast && styles.withLine,
        clickable && styles.clickable,
        entry === panelEntry && styles.active
      )}
      onClick={clickable ? () => toggleSearchPanel(panelEntry, step.results) : undefined}
    >
      <span className={styles.rowIcon}>
        {failed ? <IconSearchWarningOutline16 /> : <IconSearchOutline16 />}
      </span>
      {body}
    </div>
  )
}

/** 工具行外壳：左侧图标，右侧可换行的内容 */
const ToolRow = ({
  icon,
  children,
  isLast,
}: {
  icon: ReactNode
  children: ReactNode
  isLast: boolean
}) => (
  <div className={clsx(styles.tool, !isLast && styles.withLine)}>
    <span className={clsx(styles.rowIcon, styles.toolIcon)}>{icon}</span>
    <div className={styles.toolBody}>{children}</div>
  </div>
)

const PageLink = ({ page, failedTip }: { page: PageItem; failedTip?: string }) => (
  <span
    className={clsx(
      styles.page,
      page.status === 'failed' || !page.url ? styles.pageFailed : styles.pageDone
    )}
  >
    {page.status === 'failed' ? (
      <Tooltip content={failedTip}>
        <span className={styles.pageText}>{page.title}</span>
      </Tooltip>
    ) : (
      <a className={styles.pageText} href={page.url} target="_blank" rel="noreferrer">
        {page.title}
      </a>
    )}
    <span className={styles.pageIcon}>
      <IconRightUpOutline14 />
    </span>
  </span>
)

/** 边想边搜打开的网页：「浏览 N 个页面」+ 最多 5 个页面 */
const OpenRow = ({
  step,
  sources,
  isLast,
}: {
  step: OpenStep
  sources: Source[]
  isLast: boolean
}) => {
  const t = useTranslate()
  const allFailed = step.pages.every((page) => page.status === 'failed')
  const count = step.pages.length
  const intro = t(count === 1 ? 'toolOpenOneIntro' : 'toolOpensIntro', { count })
  const panelEntry = `open-${step.pages[0]?.id}`
  return (
    <ToolRow
      icon={allFailed ? <IconBrowseWarningOutline16 /> : <IconBrowseOutline16 />}
      isLast={isLast}
    >
      {allFailed ? (
        t('toolOpenFail')
      ) : (
        <>
          <span className={styles.intro}>{intro}</span>
          {step.pages.slice(0, 5).map((page) => (
            <PageLink key={page.id} page={page} failedTip={t('toolOpenFailTooltip')} />
          ))}
          {count > 5 ? (
            <span
              className={styles.chip}
              onClick={() =>
                toggleSearchPanel(
                  panelEntry,
                  sources.filter((source) => step.pages.some((page) => page.url === source.url))
                )
              }
            >
              {t('toolOpenViewAll')}
            </span>
          ) : null}
        </>
      )}
    </ToolRow>
  )
}

/** 边想边搜的页内查找：「查找关键词」+ 关键词标签 */
const FindRow = ({ step, isLast }: { step: FindStep; isLast: boolean }) => {
  const t = useTranslate()
  const allFailed = step.patterns.every((item) => item.status === 'failed')
  return (
    <ToolRow
      icon={allFailed ? <IconBrowseWarningOutline16 /> : <IconBrowseOutline16 />}
      isLast={isLast}
    >
      {allFailed ? (
        t('toolFindFail')
      ) : (
        <>
          <span className={styles.intro}>{t('toolFindIntro')}</span>
          {step.patterns.map((item) => (
            <Tooltip
              key={item.id}
              content={item.status === 'failed' ? t('toolFindFailTooltip') : null}
            >
              <span className={clsx(styles.chip, item.status === 'failed' && styles.chipFailed)}>
                {item.status === 'wip' ? null : (
                  <span className={styles.chipIcon}>
                    {item.status === 'failed' ? <IconCloseFill14 /> : <IconCheckedOutline14 />}
                  </span>
                )}
                <span className={styles.chipText}>{item.pattern}</span>
              </span>
            </Tooltip>
          ))}
        </>
      )}
    </ToolRow>
  )
}

/** 阅读用户消息中的链接：视图只保留仍在读取的链接。 */
const ReadLinkRow = ({ step, isLast }: { step: ReadLinkStep; isLast: boolean }) => {
  const t = useTranslate()
  return (
    <ToolRow icon={<IconLinkOutline16 />} isLast={isLast}>
      <span className={clsx(styles.intro, styles.shimmer)}>{t('readingLink')}</span>
      {step.links.map((link) => (
        <PageLink key={link.id} page={link} />
      ))}
    </ToolRow>
  )
}
