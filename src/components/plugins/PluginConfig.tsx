import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { configValue, type Field } from '../../services/plugins/contract.js'
import type { Installed } from '../../services/plugins/db.js'
import { configure } from '../../services/plugins/manager.js'

export function PluginConfig({ item }: { item: Installed }) {
  const [error, report] = useState('')
  return (
    <>
      {item.manifest.config.map((field) => (
        <Setting key={field.key} item={item} field={field} report={report} />
      ))}
      {error && <p role="alert">{error}</p>}
    </>
  )
}

function Setting({
  item,
  field,
  report,
}: {
  item: Installed
  field: Field
  report: (s: string) => void
}) {
  const t = useTranslate()
  const value = item.config[field.key]
  const [local, setLocal] = useState(value)
  function update(next: typeof value) {
    setLocal(next)
    if (!configValue(field, next)) {
      report(t('pluginInvalid'))
      return
    }
    report('')
    void configure(item, field.key, next).catch(() => {
      setLocal(value)
      report(t('pluginStore'))
    })
  }
  return (
    <label>
      {field.label}
      {field.type === 'boolean' ? (
        <input type="checkbox" checked={!!local} onChange={(e) => update(e.target.checked)} />
      ) : field.type === 'select' ? (
        <select value={String(local)} onChange={(e) => update(e.target.value)}>
          {field.options?.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      ) : (
        <input
          type={field.type}
          step={field.type === 'number' ? 'any' : undefined}
          min={field.min}
          max={field.max}
          maxLength={2048}
          value={String(local)}
          onChange={(e) =>
            update(
              field.type === 'number' && e.target.value !== ''
                ? Number(e.target.value)
                : e.target.value
            )
          }
          onBlur={() => {
            if (!configValue(field, local)) {
              setLocal(value)
            }
          }}
        />
      )}
    </label>
  )
}
