import { useLayoutEffect, useRef, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { Skill } from '../../services/harness/skills.js'
import { useTranslate } from '../../i18n/index.js'
import { allowed } from '../../services/enhance/state.js'
import { enhanceId } from '../../services/enhance/release.js'
import { openPlugin } from '../plugins/PluginView.js'
import css from '../chatInput/ChatInput.module.css'

export function SkillPicker({
  anchor,
  results,
  highlight,
  confirm,
  close,
}: {
  anchor: RefObject<HTMLDivElement>
  results: Skill[]
  highlight: number
  confirm: (skill: Skill) => void
  close: () => void
}) {
  const t = useTranslate()
  const popup = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const input = anchor.current
    const menu = popup.current
    if (!input || !menu) {
      return
    }
    const viewport = window.visualViewport
    const position = () => {
      const rect = input.getBoundingClientRect()
      const left = viewport?.offsetLeft ?? 0
      const top = viewport?.offsetTop ?? 0
      const width = viewport?.width ?? window.innerWidth
      const height = viewport?.height ?? window.innerHeight
      const w = Math.min(rect.width, width - 16)
      const above = rect.top - top - 14
      const below = top + height - rect.bottom - 14
      const flip = above < 80 && below > above
      menu.style.width = w + 'px'
      menu.style.left = Math.max(left + 8, Math.min(rect.left, left + width - w - 8)) + 'px'
      menu.style.maxHeight = Math.max(0, Math.min(288, flip ? below : above)) + 'px'
      menu.style.top = (flip ? rect.bottom + 6 : rect.top - menu.offsetHeight - 6) + 'px'
    }
    position()
    const observer = new ResizeObserver(position)
    observer.observe(input)
    observer.observe(menu)
    window.addEventListener('scroll', position, true)
    viewport?.addEventListener('resize', position)
    viewport?.addEventListener('scroll', position)
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', position, true)
      viewport?.removeEventListener('resize', position)
      viewport?.removeEventListener('scroll', position)
    }
  }, [anchor])
  useLayoutEffect(() => {
    popup.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [highlight, results])
  return createPortal(
    <div className={css.skillMenu} ref={popup} onMouseDown={(event) => event.preventDefault()}>
      <div className={css.skillMenuTitle}>{t('skills')}</div>
      {results.length ? (
        <div role="listbox" id="skill-options" aria-label={t('skills')}>
          {results.map((skill, index) => (
            <button
              key={skill.id}
              type="button"
              role="option"
              id={'skill-option-' + index}
              tabIndex={-1}
              aria-selected={highlight === index}
              className={css.skillOption}
              onClick={() => confirm(skill)}
            >
              <strong>/{skill.name}</strong>
              <span title={skill.description}>{skill.description}</span>
            </button>
          ))}
        </div>
      ) : (
        <button
          type="button"
          className={css.skillManage}
          onClick={(event) => {
            close()
            if (allowed()) {
              openPlugin(enhanceId, event.currentTarget, 'skills')
            }
          }}
        >
          {t('manageSkills')}
        </button>
      )}
    </div>,
    document.body
  )
}
