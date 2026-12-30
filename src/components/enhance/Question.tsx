import { useState } from 'react'
import { Modal } from '../base/Modal.js'
import { useText } from './common.js'
import s from './Browser.module.css'
export function useQuestion() {
  const l = useText(),
    [q, set] = useState<{ title: string; initial?: string; done: (v: string | null) => void }>()
  function ask(title: string, initial?: string) {
    return new Promise<string | null>((done) => set({ title, initial, done }))
  }
  function close(v: string | null) {
    q?.done(v)
    set(undefined)
  }
  const dialog = q && (
    <Modal className={s.dialog} title={q.title} onClose={() => close(null)} closable>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          close(String(new FormData(e.currentTarget).get('value') ?? 'yes'))
        }}
      >
        {q.initial !== undefined && (
          <input
            autoFocus
            name="value"
            aria-label={q.title}
            maxLength={100}
            defaultValue={q.initial}
          />
        )}
        <div className={s.row}>
          <button className={s.primary}>{l('确认', 'Confirm')}</button>
          <button type="button" onClick={() => close(null)}>
            {l('取消', 'Cancel')}
          </button>
        </div>
      </form>
    </Modal>
  )
  return { ask, dialog }
}
