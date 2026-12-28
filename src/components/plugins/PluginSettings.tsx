import { ListSettings, PendingItems } from './ListSettings.js'
import { useEffect, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { readStorage, writeStorage } from '../../services/storage.js'
import { PluginError } from '../../services/plugins/schema.js'
import { configValue, type Field } from '../../services/plugins/contract.js'
import type { Installed, Shared } from '../../services/plugins/db.js'
import { readIndex, shareable, type IndexEntry } from '../../services/plugins/indexList.js'
import {
  approve,
  checkUpdate,
  configure,
  prepareInstall,
  toggle,
  uninstall,
  usePlugins,
  type Candidate,
} from '../../services/plugins/manager.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { Permissions } from './PluginView.js'
import styles from './Plugins.module.css'

function Details({ item }: { item: Installed }) {
  const t = useTranslate(),
    m = item.manifest
  return (
    <section className={styles.entry}>
      <h4>
        {item.name} · {item.version}
      </h4>
      <p>{m.description}</p>
      <p>
        {t('pluginSource')} · {item.source === 'file' ? t('pluginFilename') : item.source}
      </p>
      <code>SHA-256 · {item.sha256}</code>
      <p>
        {t('pluginToolList')} · {m.tools.map((tool) => tool.name).join(', ') || '—'}{' '}
        {m.renderCard && ' · ' + t('pluginCard')} {m.renderPage && ' · ' + t('pluginPage')}
      </p>
      <div>
        {t('pluginPermissions')} · <Permissions item={item} />
      </div>
      {m.permissions.files && (m.permissions.network?.length || m.permissions.model) ? (
        <p role="alert">{t('pluginRisk')}</p>
      ) : null}
    </section>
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
const sections = ['pluginInstalled', 'pluginInstall', 'pluginBrowse', 'pluginSync'] as const
export function PluginSettings() {
  const t = useTranslate(),
    { items, error, ready } = usePlugins()
  const [section, select] = useState<(typeof sections)[number]>('pluginInstalled')
  const [url, setUrl] = useState(''),
    [index, setIndex] = useState(() => readStorage('plugin-index') ?? '')
  const [entries, setEntries] = useState<IndexEntry[]>([])
  const [notice, report] = useState(''),
    [busy, setBusy] = useState(false)
  const [candidate, review] = useState<Candidate>(),
    [removing, remove] = useState<Installed>(),
    [erase, setErase] = useState(false)
  const controller = useRef<AbortController>(),
    file = useRef<HTMLInputElement>(null),
    trigger = useRef<HTMLElement>()
  const close = () => {
    review(undefined)
    remove(undefined)
    setErase(false)
    requestAnimationFrame(() => trigger.current?.focus())
  }
  useEffect(() => () => controller.current?.abort(), [])
  async function run(
    fn: (signal: AbortSignal) => Promise<void>,
    fallback: 'pluginStore' | 'pluginDownload' | 'pluginIndexError' = 'pluginStore'
  ) {
    controller.current?.abort()
    const c = new AbortController()
    controller.current = c
    report('')
    setBusy(true)
    try {
      await fn(c.signal)
    } catch (e) {
      if (!c.signal.aborted) {
        report(e instanceof PluginError ? e.message : t(fallback))
      }
    } finally {
      if (!c.signal.aborted) {
        setBusy(false)
      }
    }
  }
  function inspect(input: string | File, expected?: Partial<Shared>) {
    trigger.current = document.activeElement as HTMLElement
    void run(async (signal) => {
      const result = await prepareInstall(input, expected, undefined, signal)
      if (!signal.aborted) {
        review(result)
      }
    }, 'pluginDownload')
  }
  function load() {
    setEntries([])
    if (!index) {
      writeStorage('plugin-index', null)
      return
    }
    void run(async (signal) => {
      const result = await readIndex(index, signal)
      if (!signal.aborted) {
        writeStorage('plugin-index', index)
        setEntries(result)
      }
    }, 'pluginIndexError')
  }
  return (
    <div className={styles.panel}>
      <div className={styles.tabs}>
        {sections.map((k) => (
          <Button
            key={k}
            size="s"
            variant={section === k ? 'primary' : 'outlined'}
            aria-pressed={section === k}
            onClick={() => {
              controller.current?.abort()
              setBusy(false)
              select(k)
              report('')
              if (k === 'pluginBrowse' && index) {
                load()
              }
            }}
          >
            {t(k)}
          </Button>
        ))}
      </div>
      {error && <p role="alert">{t('pluginStore')}</p>}
      {busy && <p role="status">{t('pluginFetching')}</p>}
      {notice && (
        <p role="status" aria-live="polite">
          {notice}
        </p>
      )}
      {section === 'pluginSync' && <ListSettings />}
      {section === 'pluginInstalled' && (
        <>
          <PendingItems
            inspect={(item) => {
              trigger.current = document.activeElement as HTMLElement
              void run(async (signal) => {
                const candidate = await prepareInstall(item.source, item, item, signal)
                if (!signal.aborted) {
                  review(candidate)
                }
              }, 'pluginDownload')
            }}
          />
          {ready && !items.length && <p>{t('pluginEmpty')}</p>}
          {items.map((item) => (
            <article key={item.id + ':' + item.generation} className={styles.entry}>
              <h4>
                {item.name} · {item.version}
              </h4>
              <small>
                {t(item.enabled ? 'uiEnabled' : 'uiDisabled')} ·{' '}
                {item.source === 'file' ? t('pluginFilename') : item.source}{' '}
                {!shareable(item.source) && ' · ' + t('pluginLocal')}
              </small>
              {item.blocked && <p role="alert">{t(item.blocked)}</p>}
              {item.offline && <p>{t('pluginOffline')}</p>}
              <div className={styles.actions}>
                <Button
                  size="s"
                  variant="outlined"
                  disabled={busy || (!item.enabled && !!item.blocked)}
                  onClick={() => void run(() => toggle(item, !item.enabled))}
                >
                  {t(item.enabled ? 'pluginDisable' : 'pluginEnable')}
                </Button>
                {item.source === 'file' ? (
                  <Button
                    size="s"
                    variant="outlined"
                    onClick={() => {
                      trigger.current = document.activeElement as HTMLElement
                      const input = document.createElement('input')
                      input.type = 'file'
                      input.accept = '.js'
                      input.onchange = () => {
                        const f = input.files?.[0]
                        if (f) {
                          inspect(f, { id: item.id })
                        }
                      }
                      input.click()
                    }}
                  >
                    {t('pluginUpdate')}
                  </Button>
                ) : (
                  <Button
                    size="s"
                    variant="outlined"
                    disabled={busy}
                    onClick={(e) => {
                      trigger.current = e.currentTarget
                      void run(async (signal) => {
                        const next = await checkUpdate(item, signal)
                        if (!signal.aborted) {
                          if (next) {
                            review(next)
                          } else {
                            report(t('pluginLatest'))
                          }
                        }
                      }, 'pluginDownload')
                    }}
                  >
                    {t('pluginUpdate')}
                  </Button>
                )}
                <Button
                  size="s"
                  variant="dangerOutlined"
                  onClick={(e) => {
                    trigger.current = e.currentTarget
                    remove(item)
                  }}
                >
                  {t('pluginRemove')}
                </Button>
              </div>
              <details>
                <summary>{t('pluginDetails')}</summary>
                <Details item={item} />
                {item.checked && (
                  <small>
                    {t('pluginCheckTime')} · {new Date(item.checked).toLocaleString()}
                  </small>
                )}
                {!!item.manifest.config.length && <p>{t('pluginConfig')}</p>}
                {item.manifest.config.map((field) => (
                  <Setting key={field.key} item={item} field={field} report={report} />
                ))}
              </details>
            </article>
          ))}
        </>
      )}
      {section === 'pluginInstall' && (
        <>
          <p>{t('pluginWarning')}</p>
          <label>
            {t('pluginLink')}
            <input
              type="url"
              placeholder="https://…/plugin.js"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </label>
          <Button size="m" disabled={!url || busy} onClick={() => inspect(url)}>
            {t('pluginCheck')}
          </Button>
          <div
            data-plugin-install
            className={styles.drop}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              e.stopPropagation()
              const f = e.dataTransfer.files[0]
              if (f && !busy) {
                inspect(f)
              }
            }}
          >
            <input
              type="file"
              hidden
              accept=".js"
              ref={file}
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) {
                  inspect(f)
                }
                e.target.value = ''
              }}
            />
            <Button
              size="m"
              variant="outlined"
              disabled={busy}
              onClick={() => file.current?.click()}
            >
              {t('pluginFile')}
            </Button>
            <p>{t('pluginProbe')}</p>
          </div>
        </>
      )}
      {section === 'pluginBrowse' && (
        <>
          <p>{t('pluginIndexHelp')}</p>
          <label>
            {t('pluginIndex')}
            <input
              type="url"
              placeholder="https://…/index.json"
              value={index}
              onChange={(e) => {
                controller.current?.abort()
                setBusy(false)
                setEntries([])
                setIndex(e.target.value)
              }}
            />
          </label>
          <Button size="m" disabled={busy} onClick={load}>
            {t('pluginLoad')}
          </Button>
          {entries.map((entry) => (
            <article key={entry.id} className={styles.entry}>
              <h4>
                {entry.name} · {entry.version}
              </h4>
              <small>
                {entry.author} · {entry.source}
              </small>
              <p>{entry.description}</p>
              <Button size="s" disabled={busy} onClick={() => inspect(entry.source, entry)}>
                {t('pluginCheck')}
              </Button>
            </article>
          ))}
        </>
      )}
      {candidate && (
        <Modal
          className={styles.review}
          title={t('pluginReview')}
          onClose={close}
          footer={
            <>
              <Button size="m" variant="outlined" autoFocus onClick={close}>
                {t('cancel')}
              </Button>
              <Button
                size="m"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await approve(candidate)
                    close()
                    select('pluginInstalled')
                  })
                }
              >
                {t(candidate.previous ? 'pluginReplace' : 'pluginApprove')}
              </Button>
            </>
          }
        >
          <div className={styles.notice}>{t('pluginWarning')}</div>
          {candidate.previous && (
            <>
              <h4>{t('pluginOld')}</h4>
              <Details item={candidate.previous} />
            </>
          )}
          <Details item={candidate.item} />
          <p>{t(candidate.item.enabled ? 'pluginAfterEnabled' : 'pluginAfterDisabled')}</p>
          {notice && <p role="alert">{notice}</p>}
        </Modal>
      )}
      {removing && (
        <Modal
          title={t('pluginRemove') + ' · ' + removing.name}
          className={styles.review}
          onClose={close}
          footer={
            <>
              <Button autoFocus size="m" variant="outlined" onClick={close}>
                {t('cancel')}
              </Button>
              <Button
                size="m"
                variant="danger"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await uninstall(removing, erase)
                    close()
                  })
                }
              >
                {t('pluginRemove')}
              </Button>
            </>
          }
        >
          <p>{t('pluginRetain')}</p>
          <label>
            {t('pluginDelete')}
            <input type="checkbox" checked={erase} onChange={(e) => setErase(e.target.checked)} />
          </label>
        </Modal>
      )}
    </div>
  )
}
