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

export function PluginLogo() {
  return (
    <span aria-hidden className={css.logo}>
      <PluginIcon />
    </span>
  )
}
