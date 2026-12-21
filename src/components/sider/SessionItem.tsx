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
import { renameSession, selectSession } from '../../services/chat/store.js'
import type { SessionSummary } from '../../services/chat/types.js'
import { useWorkspace } from '../../services/workspace/store.js'
import { IconButton } from '../base/IconButton.js'
import { Menu } from '../base/Menu.js'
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

const ActivityIcon = ({ activity }: { activity: SessionActivity }) => {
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
  active,
  activity,
  onDelete,
}: {
  session: SessionSummary
  active: boolean
  activity?: SessionActivity
  onDelete: (session: SessionSummary) => void
}) {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  // 旧会话可能没有工作区记录。仅当前会话可借用选择器显示的目录名。
  const workspaceName = useWorkspace(
    (state) => session.workspaceName ?? (active ? state.name : undefined)
  )
  const anchorRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const { open, setOpen, schedule, cancel } = useDelayedOpen()
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)
  const [editingTitle, setEditingTitle] = useState<string | null>(null)
  const [entering, setEntering] = useState(
    active && session.createdAt === session.updatedAt && activity === 'generating'
  )
  // 提示结束时保留图形直到淡出，读屏状态立即清除。
  const [icon, setIcon] = useState(activity)
  if (activity && activity !== icon) {
    setIcon(activity)
  }
  const displayTitle = session.title || t('untitledChat')
  const label = activity && t(activityLabels[activity])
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

  const relativeLastChat = () => {
    const deltaMinutes = Math.max(0, Math.floor((Date.now() - session.updatedAt) / 60_000))
    if (deltaMinutes < 1) {
      return t('sessionJustNow')
    }
    const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
    if (deltaMinutes < 60) {
      return relative.format(-deltaMinutes, 'minute')
    }
    const hours = Math.floor(deltaMinutes / 60)
    if (hours < 24) {
      return relative.format(-hours, 'hour')
    }
    const days = Math.floor(hours / 24)
    if (days < 30) {
      return relative.format(-days, 'day')
    }
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
      session.updatedAt
    )
  }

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
          aria-description={label}
          aria-current={active ? 'true' : undefined}
          aria-describedby={open ? infoId : undefined}
          onClick={() => {
            selectSession(session.id)
            closeMobileSider()
          }}
        >
          <span
            className={styles.activity}
            data-state={activity}
            data-icon={icon}
            role={activity && 'status'}
            aria-hidden={!activity}
            aria-label={label}
            title={label}
            onTransitionEnd={!activity && icon ? () => setIcon(undefined) : undefined}
          >
            {icon && <ActivityIcon activity={icon} />}
          </span>
          <span className={styles.title}>{displayTitle}</span>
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
                <div className={cardStyles.workspace} title={workspaceName}>
                  <span>{t('sessionWorkspace')}</span>
                  <bdi>{workspaceName}</bdi>
                </div>
              ) : null}
              <div className={cardStyles.lastChat}>
                {t('sessionLastChat', { time: relativeLastChat() })}
              </div>
              <div className={cardStyles.status} data-state={activity ?? 'idle'}>
                <span className={cardStyles.statusDot} aria-hidden="true" />
                {label ?? t('sessionStatusIdle')}
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  )
})
