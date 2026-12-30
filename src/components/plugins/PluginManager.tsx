import { enhanceId, enhanceSource } from '../../services/enhance/release.js'
import { VersionInfo } from '../enhance/VersionInfo.js'
import { ListSettings, PendingItems } from './ListSettings.js'
import { useEffect, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { readStorage, writeStorage } from '../../services/storage.js'
import { PluginError } from '../../services/plugins/schema.js'
import { syncNow, useSync } from '../../services/plugins/sync.js'
import type { Installed, Shared, Pending } from '../../services/plugins/db.js'
import {
  marketIndex,
  marketName,
  marketRepo,
  readIndex,
  shareable,
  type IndexEntry,
} from '../../services/plugins/indexList.js'
import {
  needsUpdate,
  checkUpdate,
  blocked,
  refreshSources,
  active,
  reloadPlugins,
  prepareInstall,
  toggle,
  uninstall,
  usePlugins,
  type Candidate,
} from '../../services/plugins/manager.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { IconRefreshOutline16, IconSettingsOutline16, PluginIcon } from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import { OpenSiderButton } from '../sider/OpenSiderButton.js'
import { useMobileSider, closeMobileSider } from '../sider/mobileSiderState.js'
import { ManagerPrompts } from '../messages/FileToolCard.js'
import { PluginConfig } from './PluginConfig.js'
import { Details, PluginReview, UpdateNotice } from './PluginReview.js'
import { AddButton, PluginLogo } from './PluginControls.js'
import { exampleFile, examples } from './examples.js'
import { closePlugin, PLUGIN_MANAGER, usePluginFocus, openPlugin } from './PluginView.js'
import css from './PluginManager.module.css'
import styles from './Plugins.module.css'

const sections = ['pluginInstalled', 'pluginBrowse'] as const
type Section = (typeof sections)[number] | 'pluginSync'
type Source = 'market' | 'custom' | 'offline'
export function PluginManager({ collapsed, mobile }: { collapsed: boolean; mobile: boolean }) {
  const t = useTranslate()
  const { items, pending, error, issue, ready } = usePlugins()
  const header = usePluginFocus(PLUGIN_MANAGER)
  const [section, select] = useState<Section>('pluginInstalled')
  const [adding, add] = useState(false)
  const requestedId = usePlugins((s) => s.expandId)
  const [expanded, expand] = useState<string | undefined>()
  useEffect(() => {
    if (!requestedId) {
      return
    }
    const requested = items.find((x) => x.id === requestedId)
    if (requested) {
      expand(requested.id + ':' + requested.generation)
      usePlugins.setState({ expandId: undefined })
    }
  }, [items, requestedId])
  const [url, setUrl] = useState('')
  const [index, setIndex] = useState(() => readStorage('plugin-index') ?? '')
  const [source, setSource] = useState<Source>(index ? 'custom' : 'market')
  const [sources, showSources] = useState(false)
  const [entries, setEntries] = useState<IndexEntry[] | 'offline'>()
  const [notice, report] = useState(''),
    [busy, setBusy] = useState(false)
  const [candidate, review] = useState<Candidate>(),
    [removing, remove] = useState<Installed>(),
    [erase, setErase] = useState(false)
  const controller = useRef<AbortController>(),
    file = useRef<HTMLInputElement>(null),
    trigger = useRef<HTMLElement>(),
    updateId = useRef<string>()
  const fileInput = (id?: string) => {
    updateId.current = id
    file.current?.click()
  }
  function restoreFocus() {
    requestAnimationFrame(() => {
      if (document.querySelector('[role=dialog]')) {
        return
      }
      const target = trigger.current?.isConnected
        ? trigger.current
        : header.current?.querySelector<HTMLElement>('[data-initial-focus]')
      target?.focus({ preventScroll: true })
    })
  }
  function cancelRequest() {
    controller.current?.abort()
    setBusy(false)
    report('')
  }
  const close = () => {
    review(undefined)
    remove(undefined)
    setErase(false)
    report('')
    restoreFocus()
  }
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        document.querySelector('[role=dialog],[role=menu]')
      ) {
        return
      }
      if (useMobileSider.getState().open) {
        closeMobileSider()
      } else {
        closePlugin()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      controller.current?.abort()
      document.removeEventListener('keydown', onKey)
    }
  }, [])
  async function run(
    fn: (signal: AbortSignal) => Promise<unknown>,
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
  function inspect(input: string | File, expected?: Partial<Shared>, pendingItem?: Pending) {
    if (!adding) {
      trigger.current = document.activeElement as HTMLElement
    }
    void run(async (signal) => {
      const result = await prepareInstall(input, expected, pendingItem, signal)
      if (!signal.aborted) {
        add(false)
        review(result)
      }
    }, 'pluginDownload')
  }
  async function load(signal: AbortSignal, target: Source) {
    setEntries(undefined)
    if (target === 'offline') {
      setEntries('offline')
      return true
    }
    const custom = target === 'custom'
    let result: IndexEntry[]
    try {
      result = await readIndex(custom ? index.trim() : marketIndex, signal)
    } catch (e) {
      if (custom || signal.aborted) {
        throw e
      }
      setEntries('offline')
      return false
    }
    if (!signal.aborted) {
      if (custom && !writeStorage('plugin-index', index.trim())) {
        report(t('pluginStore'))
      }
      setEntries(result)
    }
    return true
  }
  function change(next: Section, target = source) {
    cancelRequest()
    select(next)
    setSource(target)
    if (next === 'pluginBrowse') {
      if (target === 'custom' && !index.trim()) {
        setEntries(undefined)
        showSources(true)
      } else {
        void run((signal) => load(signal, target), 'pluginIndexError')
      }
    }
  }
  function refresh() {
    void run(async (signal) => {
      if (useSync.getState().enabled) {
        await syncNow()
      }
      await reloadPlugins()
      if (signal.aborted) {
        return
      }
      let refreshed = true
      if (section === 'pluginInstalled') {
        await refreshSources()
      }
      if (section === 'pluginBrowse' && (source !== 'custom' || index.trim())) {
        refreshed = await load(signal, source)
      }
      if (!signal.aborted) {
        if (useSync.getState().enabled && useSync.getState().failed) {
          report(t('pluginSyncError'))
        } else if (refreshed && !usePlugins.getState().error) {
          showToast({ key: 'pluginRefreshed', type: 'success' })
        }
      }
    }, 'pluginIndexError')
  }
  function update(item: Installed) {
    if (item.source === 'file') {
      return fileInput(item.id)
    }
    trigger.current = document.activeElement as HTMLElement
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
  }
  const feedback = busy ? (
    <p role="status">{t('pluginFetching')}</p>
  ) : notice ? (
    <p role="status">{notice}</p>
  ) : null
  const discover = section === 'pluginBrowse'
  const local = entries === 'offline'
  const catalog = local ? examples : entries
  const installedById = new Map(items.map((item) => [item.id, item]))
  return (
    <section
      aria-label={t('plugins')}
      data-plugin-view
      className={css.page}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        e.stopPropagation()
        const f = e.dataTransfer.files[0]
        if (f && !busy && !document.querySelector('[role=dialog]')) {
          inspect(f)
        }
      }}
    >
      <div className={css.content + ' ' + styles.panel}>
        <header ref={header} className={css.header} data-collapsed={collapsed}>
          <div className={css.title}>
            {mobile && <OpenSiderButton mobile />}
            <h1 tabIndex={-1} data-initial-focus>
              {t('plugins')}
            </h1>
          </div>
          <p>{t('pluginSubtitle')}</p>
          <div className={css.toolbar}>
            <button className={css.refresh} onClick={refresh} disabled={busy}>
              <IconRefreshOutline16 />
              {t('uiRefresh')}
            </button>
            <AddButton
              onAdd={() => {
                cancelRequest()
                trigger.current = document.activeElement as HTMLElement
                add(true)
              }}
              onFile={() => fileInput()}
            />
            <input
              type="file"
              hidden
              accept=".js"
              ref={file}
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) {
                  inspect(f, updateId.current ? { id: updateId.current } : undefined)
                }
              }}
            />
          </div>
        </header>
        <ManagerPrompts />
        <div className={css.bar}>
          <div className={css.tabs} role="group" aria-label={t('plugins')}>
            {sections.map((k) => (
              <button key={k} aria-pressed={k === section} onClick={() => change(k)}>
                {t(k)}
              </button>
            ))}
          </div>
          <button
            className={css.sync}
            aria-pressed={section === 'pluginSync'}
            onClick={() => change('pluginSync')}
          >
            <IconSettingsOutline16 />
            {t('pluginSync')}
          </button>
        </div>
        <div role="region" aria-label={t(section)}>
          {error && <p role="alert">{issue ?? t('pluginStore')}</p>}
          {section === 'pluginSync' ? (
            <ListSettings />
          ) : (
            <>
              <div className={css.market}>
                <h2>{t('pluginMarket')}</h2>
                <div className={css.guides}>
                  <a href={marketRepo} target="_blank" rel="noopener noreferrer">
                    {t('pluginGuide')}
                  </a>
                  <a
                    href={marketRepo + '/blob/main/CONTRIBUTING.md'}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t('pluginSubmit')}
                  </a>
                </div>
                <button
                  className={css.sourceToggle}
                  aria-expanded={sources}
                  onClick={() => showSources(!sources)}
                >
                  {t('pluginSources')}
                  <span className={css.switch} data-on={sources} />
                </button>
              </div>
              <div className={css.sources}>
                <button
                  aria-pressed={discover && source === 'market'}
                  onClick={() => change('pluginBrowse', 'market')}
                >
                  <strong>{marketName}</strong>
                  <small>{t('pluginMarketHelp')}</small>
                </button>
                <button
                  aria-pressed={discover && source === 'custom'}
                  onClick={() => change('pluginBrowse', 'custom')}
                >
                  <strong>{t('pluginCustom')}</strong>
                  <small className={css.address}>{index || t('pluginCustomHelp')}</small>
                </button>
              </div>
              {sources && (
                <form
                  className={css.index}
                  onSubmit={(e) => {
                    e.preventDefault()
                    change('pluginBrowse', 'custom')
                  }}
                >
                  <p>{t('pluginIndexHelp')}</p>
                  <label>
                    {t('pluginIndex')}
                    <input
                      type="url"
                      placeholder="https://…/index.json"
                      value={index}
                      onChange={(e) => {
                        if (source === 'custom') {
                          cancelRequest()
                          setEntries(undefined)
                        }
                        setIndex(e.target.value)
                      }}
                    />
                  </label>
                  <div className={styles.actions}>
                    <Button type="submit" size="s" disabled={!index.trim() || busy}>
                      {t('pluginLoad')}
                    </Button>
                    <Button
                      variant="outlined"
                      size="s"
                      onClick={() => {
                        change(section, 'market')
                        setIndex('')
                        if (!writeStorage('plugin-index', null)) {
                          report(t('pluginStore'))
                        }
                      }}
                    >
                      {t('pluginClear')}
                    </Button>
                    <Button
                      variant="outlined"
                      size="s"
                      aria-pressed={discover && source === 'offline'}
                      onClick={() => change('pluginBrowse', 'offline')}
                    >
                      {t('pluginBundled')}
                    </Button>
                  </div>
                </form>
              )}
            </>
          )}
          {!adding && !candidate && !removing && feedback}
          {section === 'pluginInstalled' && (
            <>
              <PendingItems inspect={(item) => inspect(item.source, item, item)} />
              {ready && !items.length && !pending.length && !error && (
                <div className={css.empty}>
                  <PluginIcon />
                  <p>{t('pluginEmpty')}</p>
                  <Button size="m" variant="outlined" onClick={() => change('pluginBrowse')}>
                    {t('pluginExplore')}
                  </Button>
                </div>
              )}
              {items.map((item) => {
                const configurable = !!item.manifest.config.length
                const key = item.id + ':' + item.generation
                const details = expanded === key
                return (
                  <article key={key} className={css.row}>
                    <div className={css.line}>
                      <PluginLogo id={item.id} />
                      <div className={css.description}>
                        <h3>
                          {item.name}
                          <small>{item.version}</small>
                        </h3>
                        <p>{item.manifest.description}</p>
                        {item.manifest.permissions.enhance && <VersionInfo item={item} />}
                        <small>
                          {item.source === 'file' ? t('pluginFilename') : item.source}
                          {!shareable(item.source) && ' · ' + t('pluginLocal')}
                        </small>
                        {item.blocked === 'pluginHash' ? (
                          <p role="alert">{t('pluginHash')}</p>
                        ) : (
                          needsUpdate(item) && <UpdateNotice item={item} />
                        )}
                        {item.offline && (
                          <p>{t(blocked(item) ? 'pluginDownload' : 'pluginOffline')}</p>
                        )}
                      </div>
                      <div className={css.buttons}>
                        {needsUpdate(item) && (
                          <Button size="s" disabled={busy} onClick={() => update(item)}>
                            {t('pluginUpdateNow')}
                          </Button>
                        )}
                        <button
                          className={css.configure}
                          aria-expanded={details}
                          onClick={() => expand(details ? undefined : key)}
                        >
                          {t(configurable ? 'pluginConfigure' : 'pluginInfo')}
                        </button>
                        <button
                          role="switch"
                          className={css.switch}
                          data-on={item.enabled}
                          aria-checked={item.enabled}
                          aria-label={t(item.enabled ? 'pluginDisable' : 'pluginEnable')}
                          disabled={busy || (!item.enabled && blocked(item))}
                          onClick={() => void run(() => toggle(item, !item.enabled))}
                        />
                      </div>
                    </div>
                    {details && (
                      <div className={css.details} role="region" aria-label={t('pluginDetails')}>
                        {configurable && <PluginConfig item={item} />}
                        <Details item={item} />
                        {item.checked && (
                          <small>
                            {t('pluginCheckTime')} · {new Date(item.checked).toLocaleString()}
                          </small>
                        )}
                        <div className={styles.actions}>
                          {item.manifest.renderPage && active(item) && (
                            <Button size="s" onClick={(e) => openPlugin(item.id, e.currentTarget)}>
                              {t('pluginOpen')}
                            </Button>
                          )}
                          {!needsUpdate(item) && (
                            <Button
                              size="s"
                              variant="outlined"
                              disabled={busy}
                              onClick={() => update(item)}
                            >
                              {t('pluginUpdate')}
                            </Button>
                          )}
                          <Button
                            size="s"
                            variant="dangerOutlined"
                            disabled={busy}
                            onClick={(e) => {
                              trigger.current = e.currentTarget
                              remove(item)
                            }}
                          >
                            {t('pluginRemove')}
                          </Button>
                        </div>
                      </div>
                    )}
                  </article>
                )
              })}
            </>
          )}
          {discover && local && (
            <p role="status">
              {t(source === 'market' ? 'pluginMarketFallback' : 'pluginBuiltinHelp')}
            </p>
          )}
          {discover && catalog?.length === 0 && <p>{t('pluginIndexEmpty')}</p>}
          {discover &&
            catalog?.map((entry) => {
              const existing = installedById.get(entry.id)
              const switchSource =
                existing?.source === 'file' &&
                entry.id === enhanceId &&
                entry.source === enhanceSource &&
                source === 'market'
              return (
                <article key={entry.id} className={css.row}>
                  <div className={css.line}>
                    <PluginLogo id={entry.id} />
                    <div className={css.description}>
                      <h3>
                        {entry.name}
                        <small>{entry.version}</small>
                      </h3>
                      <p>{entry.description}</p>
                      <small>
                        {entry.author} ·{' '}
                        {local ? t('pluginLocal') : source === 'market' ? marketName : entry.source}
                      </small>
                    </div>
                    <div className={css.buttons}>
                      <button
                        className={css.configure}
                        disabled={busy}
                        onClick={() => {
                          if (existing && !switchSource) {
                            change('pluginInstalled')
                            expand(existing.id + ':' + existing.generation)
                          } else {
                            inspect(local ? exampleFile(entry.id) : entry.source, entry)
                          }
                        }}
                      >
                        {t(existing && !switchSource ? 'pluginInfo' : 'pluginCheck')}
                      </button>
                    </div>
                  </div>
                </article>
              )
            })}
        </div>
      </div>
      {adding && (
        <Modal
          className={styles.review}
          closable
          title={t('pluginInstall')}
          onClose={() => {
            cancelRequest()
            add(false)
            restoreFocus()
          }}
        >
          <p>{t('pluginWarning')}</p>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              inspect(url.trim())
            }}
          >
            <label>
              {t('pluginLink')}
              <input
                type="url"
                autoFocus
                required
                placeholder="https://…/plugin.js"
                value={url}
                onChange={(e) => {
                  cancelRequest()
                  setUrl(e.target.value)
                }}
              />
            </label>
            <Button type="submit" size="m" disabled={!url.trim() || busy}>
              {t('pluginCheck')}
            </Button>
          </form>
          <div
            data-plugin-install
            className={styles.drop}
            onDrop={(e) => {
              e.preventDefault()
              e.stopPropagation()
              const f = e.dataTransfer.files[0]
              if (f && !busy) {
                inspect(f)
              }
            }}
          >
            <Button size="m" variant="outlined" disabled={busy} onClick={() => fileInput()}>
              {t('pluginFile')}
            </Button>
            <p>{t('pluginProbe')}</p>
          </div>
          {feedback}
        </Modal>
      )}
      {candidate && (
        <PluginReview
          candidate={candidate}
          onClose={close}
          onApproved={() => {
            close()
            select('pluginInstalled')
          }}
        />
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
          {notice && <p role="alert">{notice}</p>}
          <label>
            {t(removing.manifest.permissions.enhance ? 'enhanceDelete' : 'pluginDelete')}
            <input type="checkbox" checked={erase} onChange={(e) => setErase(e.target.checked)} />
          </label>
        </Modal>
      )}
    </section>
  )
}
