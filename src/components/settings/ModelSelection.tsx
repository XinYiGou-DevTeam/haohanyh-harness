import { useMemo, useRef, useState } from 'react'
import { enabledModels, sortedModelIds, withDetection } from '../../services/connections.js'
import { ProtocolNote, useProtocolDetection } from './ProtocolDetection.js'
import { modelMatcher } from '../../services/models/registry.js'
import type { Connection } from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { ModelLabel } from '../base/ModelLabel.js'
import { useCopy } from './providerCopy.js'
import s from './Providers.module.css'

export function ModelSelection({
  connection,
  onUpdate,
  onClose,
}: {
  connection: Connection
  onUpdate: (next: Connection) => void
  onClose: () => void
}) {
  const tr = useCopy()
  const [query, setQuery] = useState('')
  // Only an explicit selection or a successful check should preselect a model here.
  const [draft, setDraft] = useState<Connection>(() => ({
    ...connection,
    enabledModels:
      connection.enabledModels ??
      connection.models.filter((id) =>
        connection.checks?.some((m) => m.id === id && m.status === 'ok' && m.protocol)
      ),
  }))
  const checked = useMemo(() => new Set(enabledModels(draft)), [draft])
  const detection = useProtocolDetection(draft, (results) =>
    setDraft((current) => withDetection(current, results))
  )
  const list = useRef<HTMLUListElement>(null)
  const models = useMemo(() => sortedModelIds(connection.models), [connection.models])
  const catalog = useMemo(
    () => new Map(connection.catalog?.map((item) => [item.id, item])),
    [connection.catalog]
  )
  const names = useMemo(
    () => new Map([...catalog].map(([id, item]) => [id, item.name])),
    [catalog]
  )
  const matches = modelMatcher(query)
  const visible = models.filter((id) => matches(id) || matches(names.get(id) ?? ''))
  const all = visible.length > 0 && visible.every((id) => checked.has(id))
  const toggle = (ids: string[], selected: boolean) => {
    const next = new Set(checked)
    for (const id of ids) {
      if (selected) {
        next.add(id)
      } else {
        next.delete(id)
      }
    }
    setDraft({ ...draft, enabledModels: connection.models.filter((id) => next.has(id)) })
  }
  const search = tr('uiSearchModels2')
  return (
    <Modal
      title={tr('uiSelectModels')}
      closable
      onClose={onClose}
      className={s.picker}
      mainClassName={s.pickerBody}
      footer={
        <>
          <span className={s.count} role="status">
            {tr('uiSelected')} {checked.size} / {connection.models.length}
          </span>
          <Button size="s" variant="outlined" onClick={onClose}>
            {tr('uiCancel')}
          </Button>
          <Button
            size="s"
            disabled={!!detection.progress || (!checked.size && !draft.checks?.length)}
            onClick={() =>
              onUpdate({
                ...draft,
                enabledModels: connection.models.filter((id) => checked.has(id)),
              })
            }
          >
            {tr('uiUpdateList')}
          </Button>
        </>
      }
    >
      {detection.confirmation}
      <p>
        <strong title={connection.name}>
          {connection.name || tr('uiCustomModelAPI')}
        </strong>
        {tr('uiCheckedModelsAppearIn')}
      </p>
      <div className={s.filter}>
        <input
          type="search"
          aria-label={search}
          placeholder={search}
          value={query}
          onChange={(event) => {
            list.current?.scrollTo(0, 0)
            setQuery(event.target.value)
          }}
        />
        {detection.control(visible)}
        <button
          type="button"
          className={s.link}
          disabled={!visible.length || !!detection.progress}
          onClick={() => toggle(visible, !all)}
        >
          {all ? tr('uiDeselectAll') : tr('uiSelectAll')}
        </button>
      </div>
      {detection.feedback}
      <ul
        ref={list}
        className={s.candidates}
        style={{ height: 'calc(' + connection.models.length + ' * var(--model-row-height))' }}
      >
        {visible.map((id) => (
          <li key={id}>
            <label title={names.get(id) || id}>
              <input
                type="checkbox"
                aria-label={id}
                disabled={!!detection.progress}
                checked={checked.has(id)}
                onChange={(event) => toggle([id], event.target.checked)}
              />
              <ModelLabel
                id={id}
                name={catalog.get(id)?.name}
                provider={catalog.get(id)?.ownedBy ?? connection.name}
                title={names.get(id) && names.get(id) !== id ? id + ' · ' + names.get(id) : id}
              />
              {connection.aliases?.includes(id) && <small>{tr('uiManual')}</small>}
              <small className={s.pickerNote}>
                <ProtocolNote c={draft} id={id} progress={detection.progress} />
              </small>
            </label>
          </li>
        ))}
        {!visible.length && (
          <li className={s.empty}>{tr('uiNoMatchingModels2')}</li>
        )}
      </ul>
    </Modal>
  )
}
