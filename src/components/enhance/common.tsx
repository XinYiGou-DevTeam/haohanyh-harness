import { useRef, useState, type ReactNode } from 'react'
import { useSettings } from '../../services/settings.js'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import styles from '../plugins/Plugins.module.css'
import css from './Enhance.module.css'
export function useText() {
  const en = useSettings((s) => s.locale === 'en-US')
  return (zh: string, english: string) => (en ? english : zh)
}
export function download(name: string, blob: Blob) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
export function ImportFile({
  accept,
  children,
  onRead,
}: {
  accept: string
  children: ReactNode
  onRead: (text: string, name: string) => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  const [error, set] = useState('')
  const l = useText()
  return (
    <>
      <Button variant="outlined" size="s" onClick={() => ref.current?.click()}>
        {children}
      </Button>
      <input
        hidden
        type="file"
        accept={accept}
        ref={ref}
        onChange={async (e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) {
            return
          }
          set('')
          try {
            if (file.size > 256 * 1024) {
              throw Error()
            }
            onRead(
              new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()),
              file.name
            )
          } catch {
            set(l('请使用不超过 256 KiB 的 UTF-8 文件', 'Choose a UTF-8 file up to 256 KiB'))
          }
        }}
      />
      {error && <span role="alert">{error}</span>}
    </>
  )
}
export function Confirm({
  title,
  children,
  close,
  run,
}: {
  title: string
  children: ReactNode
  close: () => void
  run: () => void | Promise<void>
}) {
  const t = useTranslate()
  const [busy, set] = useState(false)
  return (
    <Modal
      title={title}
      onClose={() => {
        if (!busy) {
          close()
        }
      }}
      footer={
        <>
          <Button size="m" disabled={busy} variant="outlined" onClick={close}>
            {t('cancel')}
          </Button>
          <Button
            size="m"
            disabled={busy}
            variant="danger"
            onClick={async () => {
              set(true)
              try {
                await run()
              } finally {
                close()
              }
            }}
          >
            {t('delete')}
          </Button>
        </>
      }
    >
      <div className={css.warn}>{children}</div>
    </Modal>
  )
}
export function usePage<T>(items: T[], key = '', size = 12) {
  const [pos, set] = useState({ index: 0, key })
  const l = useText()
  const pages = Math.ceil(items.length / size)
  const index = Math.max(0, Math.min(pages - 1, pos.key === key ? pos.index : 0))
  const pager =
    pages > 1 ? (
      <div className={styles.actions}>
        <Button
          size="s"
          variant="outlined"
          disabled={!index}
          onClick={() => set({ index: index - 1, key })}
        >
          {l('上一页', 'Previous')}
        </Button>
        {index + 1} / {pages}
        <Button
          size="s"
          variant="outlined"
          disabled={index + 1 >= pages}
          onClick={() => set({ index: index + 1, key })}
        >
          {l('下一页', 'Next')}
        </Button>
      </div>
    ) : null
  return { page: items.slice(index * size, (index + 1) * size), pager }
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className={css.empty}>{children}</div>
}
export function Select({
  label,
  values,
  value,
  set,
  all = true,
}: {
  label: string
  values: (string | [string, string])[]
  value: string
  set: (v: string) => void
  all?: boolean
}) {
  return (
    <select aria-label={label} value={value} onChange={(e) => set(e.target.value)}>
      {all && <option value="">{label}</option>}
      {values.map((v) => {
        const [id, name] = typeof v === 'string' ? [v, v] : v
        return (
          <option key={id} value={id}>
            {name}
          </option>
        )
      })}
    </select>
  )
}
export function dates(
  start: string,
  end: string,
  from: (v: string) => void,
  to: (v: string) => void,
  a: string,
  b: string
) {
  return (
    <>
      <input
        type="date"
        value={start}
        max={end}
        aria-label={a}
        title={a}
        onChange={(e) => from(e.target.value)}
      />
      <input
        type="date"
        value={end}
        min={start}
        aria-label={b}
        title={b}
        onChange={(e) => to(e.target.value)}
      />
    </>
  )
}
