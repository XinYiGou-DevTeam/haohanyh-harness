import clsx from 'clsx'
import { useId, useLayoutEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useAnchoredPosition, useDismiss } from '../base/anchored.js'
import { IconChevronDownOutline14 } from '../base/icons.js'
import styles from './ChatInput.module.css'

export const Picker = ({
  label,
  value,
  children,
}: {
  label: string
  value: string
  children: (close: () => void) => ReactNode
}) => {
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const { anchorRef, floatingRef, position } = useAnchoredPosition<
    HTMLButtonElement,
    HTMLDivElement
  >(open, { side: 'top', align: 'end', offset: 8, maxHeight: 360, minSpace: 180 })
  const close = () => {
    setOpen(false)
    anchorRef.current?.focus({ preventScroll: true })
  }
  useDismiss(open, [anchorRef, floatingRef], () => setOpen(false))
  // 等视口限高生效后再聚焦，确保长列表中已选的项也能滚到可见区域。
  const positioned = open && position !== null
  useLayoutEffect(() => {
    const menu = floatingRef.current
    if (positioned && menu) {
      const current = menu.querySelector<HTMLButtonElement>('[aria-checked="true"]')
      const initial = current ?? menu.querySelector('button')
      initial?.focus()
    }
  }, [positioned, floatingRef])

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        className={styles.parameterPicker}
        aria-label={label}
        aria-description={value}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        title={value}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setOpen(true)
          }
        }}
      >
        <span>{value}</span>
        <IconChevronDownOutline14 />
      </button>
      {open
        ? createPortal(
            <div
              id={menuId}
              ref={floatingRef}
              className={styles.parameterMenu}
              style={position ?? undefined}
              role="menu"
              aria-label={label}
              onKeyDown={(event) => {
                if (event.key === 'Escape' || event.key === 'Tab') {
                  close()
                  return
                }
                const items = Array.from(event.currentTarget.querySelectorAll('button'))
                const index = items.findIndex((item) => item === document.activeElement)
                const next = {
                  ArrowDown: (index + 1) % items.length,
                  ArrowUp: (index + items.length - 1) % items.length,
                  Home: 0,
                  End: items.length - 1,
                }[event.key]
                if (next !== undefined) {
                  event.preventDefault()
                  items[next]?.focus()
                }
              }}
            >
              {children(close)}
            </div>,
            document.body
          )
        : null}
    </>
  )
}

export const PickerOption = ({
  label,
  selected,
  onSelect,
}: {
  label: ReactNode
  selected?: boolean
  onSelect: () => void
}) => (
  <button
    type="button"
    role={selected === undefined ? 'menuitem' : 'menuitemradio'}
    tabIndex={-1}
    aria-checked={selected}
    className={clsx(styles.modelOption, selected && styles.modelOptionSelected)}
    onClick={onSelect}
  >
    {typeof label === 'string' ? <span>{label}</span> : label}
    {selected ? <span aria-hidden>✓</span> : null}
  </button>
)
