import type { ButtonHTMLAttributes, ReactNode } from 'react'
import clsx from 'clsx'
import { IconChevronRightOutline14 } from '../base/icons.js'
import s from './Sessions.module.css'

export function Action({
  label,
  children,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      className={clsx(s.action, className)}
      title={label}
      aria-label={label}
      {...props}
    >
      {children}
    </button>
  )
}
export function Segments<T extends string>({
  choices,
  value,
  set,
}: {
  choices: [T, string][]
  value: T
  set: (value: T) => void
}) {
  return (
    <div className={s.segments}>
      {choices.map(([key, label]) => (
        <button key={key} aria-pressed={key === value} onClick={() => set(key)}>
          {label}
        </button>
      ))}
    </div>
  )
}
export function Arrow({ left = false }: { left?: boolean }) {
  return (
    <span className={left ? s.left : s.right} aria-hidden>
      <IconChevronRightOutline14 />
    </span>
  )
}
function Glyph({ children }: { children: ReactNode }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  )
}
export const FilterIcon = () => (
  <Glyph>
    <path d="M3 6h6m4 0h8M3 18h11m4 0h3M3 12h2m4 0h12" />
    <circle cx="11" cy="6" r="2" />
    <circle cx="16" cy="18" r="2" />
    <circle cx="7" cy="12" r="2" />
  </Glyph>
)
export const HistoryIcon = () => (
  <Glyph>
    <path d="M3 4v5h5 M3 9a9 9 0 1 1 0 6 M12 7v5l3 2" />
  </Glyph>
)
export const CheckListIcon = () => (
  <Glyph>
    <path d="m3 6 1.5 1.5L8 4M11 6h10M3 12l1.5 1.5L8 10m3 2h10M3 18l1.5 1.5L8 16m3 2h10" />
  </Glyph>
)
export const OutlineIcon = () => (
  <Glyph>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M15 4v16" />
  </Glyph>
)
export const DownIcon = () => (
  <Glyph>
    <path d="M12 4v16m-7-7 7 7 7-7" />
  </Glyph>
)
