import clsx from 'clsx'
import { memo, useCallback, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSettings } from '../../services/settings.js'
import { useDelayedOpen } from '../base/anchored.js'
import { useTranslate } from '../../i18n/index.js'
import {
  IconEditOutline16,
  IconEllipsisOutline16,
  IconTrashOutline16,
  IconWarningOutline16,
} from '../base/icons.js'
import { closePlugin } from '../plugins/PluginView.js'
import { renameSession, selectSession } from '../../services/chat/store.js'
import type { SessionSummary } from '../../services/chat/types.js'
import { relativeTime } from '../../utils/format.js'
import { IconButton } from '../base/IconButton.js'
import { Menu } from '../base/Menu.js'
import { ModelIcon } from '../base/ModelLabel.js'
import { closeMobileSider } from './mobileSiderState.js'
import type { SessionActivity } from './SessionActivity.js'
import styles from './SessionItem.module.css'
import cardStyles from './SessionHoverCard.module.css'

const activityLabels = {
  generating: 'sessionGenerating',
  done: 'sessionCompleted',
  unread: 'sessionUnread',
  error: 'sessionFailed',
} as const

const visibleModelCount = 3

const ActivityIcon = ({ activity }: { activity: SessionActivity['status'] }) => {
  if (activity === 'error') {
    return <IconWarningOutline16 />
  }
  if (activity === 'unread') {
    return <span className={styles.dot} />
  }
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {activity === 'generating' ? (
        <>
          <circle cx="8" cy="8" r="6" opacity="0.2" />
          <path className={styles.arc} d="M8 2a6 6 0 0 1 6 6" />
        </>
      ) : (
        <path className={styles.check} pathLength="1" d="m2.75 8.3 3.4 3.4 7.1-7.4" />
      )}
    </svg>
  )
}

export const SessionItem = memo(function SessionItem({
  session,
  imageModels,
  workspaceName,
  active,
  activity: indicator,
  now,
  onDelete,
}: {
  session: SessionSummary
  imageModels?: ReadonlySet<string>
  workspaceName?: string
  active: boolean
  activity?: SessionActivity
  now: number
  onDelete: (session: SessionSummary) => void
}) {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const anchorRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const { open, setOpen, schedule, cancel } = useDelayedOpen()
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)
  const [editingTitle, setEditingTitle] = useState<string | null>(null)
  const activity = indicator?.status
  const [entering, setEntering] = useState(
    active && session.createdAt === session.updatedAt && activity === 'generating'
  )
  // 提示结束时保留图形和本轮颜色直到淡出，读屏状态立即清除。
  const [icon, setIcon] = useState(indicator)
  if (indicator && indicator !== icon) {
    setIcon(indicator)
  }
  const displayTitle = session.title || t('untitledChat')
  const label = activity && t(activityLabels[activity])
  const used = session.usedModels ?? []
  const models = imageModels ? [...new Set([...used, ...imageModels])] : used
  const showModels = models.length > 0 && (!activity || activity === 'unread')
  const more = models.length - visibleModelCount
  const infoId = 'session-info-' + session.id
  const updatePosition = useCallback(() => {
    const anchor = anchorRef.current?.getBoundingClientRect()
    const card = cardRef.current
    if (!anchor || !card) {
      return
    }
    const { width, height } = card.getBoundingClientRect()
    const gap = 8
    const left =
      anchor.right + gap + width <= window.innerWidth - gap
        ? anchor.right + gap
        : Math.max(gap, anchor.left - width - gap)
    setPosition({
      left,
      top: Math.max(
        gap,
        Math.min(anchor.top + anchor.height / 2 - height / 2, window.innerHeight - height - gap)
      ),
    })
  }, [])

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null)
      return
    }
    updatePosition()
    const observer = new ResizeObserver(updatePosition)
    if (anchorRef.current) {
      observer.observe(anchorRef.current)
    }
    if (cardRef.current) {
      observer.observe(cardRef.current)
    }
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [open, updatePosition])

  const relativeLastChat = (compact = false) =>
    relativeTime(session.updatedAt, now, locale, t('sessionJustNow'), compact) ?? ''

  if (editingTitle !== null) {
    const finish = (title: string) => {
      setEditingTitle(null)
      // 输入期间可能收到自动标题。未编辑就失焦时保留新标题。
      if (title.trim() && title.trim() !== editingTitle) {
        renameSession(session.id, title.trim())
      }
    }
    return (
      <input
        className={styles.renameInput}
        defaultValue={editingTitle}
        autoFocus
        onFocus={(event) => event.target.select()}
        onBlur={(event) => finish(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            finish(event.currentTarget.value)
          } else if (event.key === 'Escape') {
            setEditingTitle(null)
          }
        }}
      />
    )
  }

  return (
    <>
      <div
        ref={anchorRef}
        className={clsx(styles.item, active && styles.active, entering && styles.entering)}
        onAnimationEnd={entering ? () => setEntering(false) : undefined}
        onMouseEnter={() => {
          if (window.matchMedia('(hover: hover)').matches) {
            schedule(true, 260)
          }
        }}
        onMouseLeave={() => schedule(false, 120)}
        onFocus={() => {
          if (window.matchMedia('(hover: hover)').matches) {
            schedule(true, 180)
          }
        }}
        onBlur={(event) => {
          if (
            !event.currentTarget.matches(':hover') &&
            !event.currentTarget.contains(event.relatedTarget as Node | null)
          ) {
            schedule(false, 0)
          }
        }}
      >
        <button
          className={styles.select}
          type="button"
          aria-label={displayTitle}
          aria-description={label ?? (models.length ? models.join(' · ') : undefined)}
          aria-current={active ? 'true' : undefined}
          aria-describedby={open ? infoId : undefined}
          onClick={() => {
            closePlugin()
            selectSession(session.id)
            closeMobileSider()
          }}
        >
          <span
            className={styles.leading}
            data-extra={more > 0 ? String(more).length : undefined}
            data-count={showModels ? Math.min(models.length, visibleModelCount + 1) : undefined}
            data-active={activity ? '' : undefined}
          >
            {models.length > 0 && (
              <span className={styles.modelStack} aria-hidden="true">
                {models.slice(0, visibleModelCount).map((id) => (
                  <span key={id} className={styles.logo} data-model={id}>
                    <ModelIcon id={id} bare />
                  </span>
                ))}
                {more > 0 && <span className={styles.more}>+{more}</span>}
              </span>
            )}
            <span
              className={styles.activity}
              data-state={activity}
              data-icon={icon?.status}
              style={{ color: icon?.color }}
              role={activity && 'status'}
              aria-hidden={!activity}
              aria-label={label}
              title={label}
              onTransitionEnd={!activity && icon ? () => setIcon(undefined) : undefined}
            >
              {icon && <ActivityIcon activity={icon.status} />}
            </span>
          </span>
          <span className={styles.title}>{displayTitle}</span>
          <span className={styles.time}>{relativeLastChat(models.length > 0)}</span>
        </button>
        <div className={styles.action}>
          <Menu
            options={[
              {
                key: 'rename',
                label: t('sessionItemMenuRenameOption'),
                icon: <IconEditOutline16 />,
                onSelect: () => {
                  setOpen(false)
                  setEditingTitle(displayTitle)
                },
              },
              {
                key: 'delete',
                label: t('delete'),
                icon: <IconTrashOutline16 />,
                danger: true,
                onSelect: () => {
                  setOpen(false)
                  onDelete(session)
                },
              },
            ]}
          >
            {({ open, toggle }) => (
              <IconButton
                icon={<IconEllipsisOutline16 />}
                aria-label={t('more')}
                aria-expanded={open}
                onClick={() => {
                  setOpen(false)
                  toggle()
                }}
              />
            )}
          </Menu>
        </div>
      </div>
      {open
        ? createPortal(
            <div
              ref={cardRef}
              id={infoId}
              role="tooltip"
              className={cardStyles.card}
              style={position ?? { top: 0, left: 0, visibility: 'hidden' }}
              onMouseEnter={cancel}
              onMouseLeave={() => schedule(false, 120)}
            >
              <strong className={cardStyles.title}>{displayTitle}</strong>
              {workspaceName ? (
                <bdi className={cardStyles.workspace} title={workspaceName}>
                  {workspaceName}
                </bdi>
              ) : null}
              <div className={cardStyles.lastChat}>
                {t('sessionLastChat', { time: relativeLastChat() })}
              </div>
              <div className={cardStyles.status} data-state={activity ?? 'idle'}>
                <span
                  className={cardStyles.statusDot}
                  style={{ color: indicator?.color }}
                  aria-hidden="true"
                />
                {label ?? t('sessionStatusIdle')}
              </div>
              {models.length > 0 && (
                <ul className={cardStyles.models} aria-label={t('sessionModelsUsed')}>
                  {models.map((id) => (
                    <li key={id}>
                      <span className={styles.logo} aria-hidden="true">
                        <ModelIcon id={id} bare />
                      </span>
                      <bdi>{id}</bdi>
                    </li>
                  ))}
                </ul>
              )}
            </div>,
            document.body
          )
        : null}
    </>
  )
})
