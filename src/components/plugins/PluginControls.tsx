import { useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  IconChevronDownOutline14,
  IconLinkOutline16,
  IconPlusOutline16,
  IconUploadOutline14,
  PluginIcon,
} from '../base/icons.js'
import css from './PluginManager.module.css'

export function AddButton({ onAdd, onFile }: { onAdd: () => void; onFile: () => void }) {
  const t = useTranslate()
  const [expanded, setExpanded] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  function close() {
    setExpanded(false)
    toggle.current?.focus()
  }
  function show() {
    setExpanded(true)
    requestAnimationFrame(() => list.current?.querySelector('button')?.focus())
  }
  return (
    <div
      className={css.split}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          setExpanded(false)
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && expanded) {
          e.stopPropagation()
          close()
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          const buttons = list.current?.querySelectorAll('button')
          if (!buttons) {
            show()
          } else {
            const current = Array.from(buttons).findIndex((b) => b === document.activeElement)
            buttons[
              (current + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
            ]?.focus()
          }
        }
      }}
    >
      <button
        onClick={() => {
          setExpanded(false)
          onAdd()
        }}
      >
        <IconPlusOutline16 />
        {t('pluginInstall')}
      </button>
      <button
        ref={toggle}
        aria-expanded={expanded}
        aria-label={t('pluginMore')}
        aria-haspopup="menu"
        onClick={() => (expanded ? close() : show())}
      >
        <IconChevronDownOutline14 />
      </button>
      {expanded && (
        <div className={css.menu} role="menu" ref={list}>
          <button
            role="menuitem"
            onClick={() => {
              close()
              onAdd()
            }}
          >
            <IconLinkOutline16 />
            {t('pluginFromUrl')}
          </button>
          <button
            role="menuitem"
            onClick={() => {
              close()
              onFile()
            }}
          >
            <IconUploadOutline14 />
            {t('pluginFromFile')}
          </button>
        </div>
      )}
    </div>
  )
}

export function PluginLogo({ id }: { id: string }) {
  return (
    <span aria-hidden className={css.logo} data-icon={id}>
      {id === 'file-insights' ? (
        <svg viewBox="0 0 28 28" fill="currentColor">
          <rect x="3" y="14" width="5" height="11" rx="2" />
          <rect x="11.5" y="3" width="5" height="22" rx="2" />
          <rect x="20" y="9" width="5" height="16" rx="2" />
        </svg>
      ) : id === 'line-counter' ? (
        <svg
          viewBox="0 0 28 28"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m8 8-6 6 6 6m12-12 6 6-6 6M16 4l-4 20" />
        </svg>
      ) : id === 'text-stats' ? (
        <svg
          viewBox="0 0 28 28"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
        >
          <path d="M4 8V5h13v3M10.5 5v17M7 22h7M17 12h7m-7 5h7m-7 5h4" />
        </svg>
      ) : id === 'plugin-demo' ? (
        <svg
          viewBox="0 0 28 28"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M9 3h10m-8 0v8L4 22a2 2 0 0 0 2 3h16a2 2 0 0 0 2-3l-7-11V3M8 16c5-3 8 3 12 0" />
          <circle cx="12" cy="20" r=".6" />
        </svg>
      ) : (
        <PluginIcon />
      )}
    </span>
  )
}
