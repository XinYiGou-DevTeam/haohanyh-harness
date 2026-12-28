import { useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import type { Pending, Shared } from '../../services/plugins/db.js'
import { reloadPlugins, usePlugins } from '../../services/plugins/manager.js'
import { shareable } from '../../services/plugins/indexList.js'
import {
  exportList,
  importList,
  parseList,
  pendingKey,
  rejectPending,
} from '../../services/plugins/list.js'
import {
  pair,
  revealCode,
  stopSync,
  syncNow,
  syncOrigin,
  useSync,
} from '../../services/plugins/sync.js'
import { check } from '../../services/plugins/schema.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import styles from './Plugins.module.css'

export function PendingItems({ inspect }: { inspect: (item: Pending) => void }) {
  const t = useTranslate(),
    { pending, items } = usePlugins()
  const [failed, error] = useState(false)
  return (
    <>
      {failed && <p role="alert">{t('pluginStore')}</p>}
      {pending.map((item) => {
        const conflict = items.some((i) => i.id === item.id && i.source !== item.source)
        return (
          <article className={styles.entry} key={pendingKey(item)}>
            <h4>
              {item.id} · {item.version}
            </h4>
            <p>
              {t(item.rejected ? 'pluginRejected' : 'pluginPending')} ·{' '}
              {t(item.imported ? 'pluginFromImport' : 'pluginFromSync')} ·{' '}
              {t(item.enabled ? 'pluginAfterEnabled' : 'pluginAfterDisabled')}
            </p>
            <p>{item.source}</p>
            <code>{item.sha256}</code>
            {conflict && <p role="alert">{t('pluginConflictRemote')}</p>}
            <div className={styles.actions}>
              <Button size="s" disabled={conflict} onClick={() => inspect(item)}>
                {t('pluginCheck')}
              </Button>
              {!item.rejected && (
                <Button
                  size="s"
                  variant="outlined"
                  onClick={() =>
                    void rejectPending(item)
                      .then(reloadPlugins)
                      .catch(() => error(true))
                  }
                >
                  {t('pluginDecline')}
                </Button>
              )}
            </div>
          </article>
        )
      })}
    </>
  )
}
export function ListSettings() {
  const t = useTranslate(),
    items = usePlugins((s) => s.items),
    sync = useSync()
  const [code, setCode] = useState(''),
    [input, setInput] = useState(''),
    [preview, setPreview] = useState<Shared[]>(),
    [error, fail] = useState(false),
    [rotate, setRotate] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const work = (fn: () => Promise<void>) => {
    fail(false)
    void fn().catch(() => fail(true))
  }
  function save() {
    const url = URL.createObjectURL(new Blob([exportList(items)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'haohanyh-plugins.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
  return (
    <>
      <section className={styles.entry}>
        <h4>{t('pluginBackup')}</h4>
        <p>{t('pluginImportHelp')}</p>
        <small>
          {t('pluginSkip')} ·{' '}
          {items
            .filter((i) => !shareable(i.source))
            .map((i) => i.name)
            .join(', ') || '0'}
        </small>
        <div className={styles.actions}>
          <Button size="m" variant="outlined" onClick={() => work(async () => save())}>
            {t('pluginExport')}
          </Button>
          <Button size="m" variant="outlined" onClick={() => file.current?.click()}>
            {t('pluginImport')}
          </Button>
        </div>
        <input
          hidden
          ref={file}
          type="file"
          accept=".json"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) {
              work(async () => {
                check(f.size <= 524288)
                setPreview(parseList(await f.text()))
              })
            }
          }}
        />
        {error && <p role="alert">{t('pluginInvalid')}</p>}
      </section>
      <section className={styles.entry}>
        <h4>
          {t('pluginSync')} · {t(sync.enabled ? 'uiEnabled' : 'uiDisabled')}
        </h4>
        <p>{t('pluginSyncHelp')}</p>
        <p>{t('pluginRetention')}</p>
        <code>{syncOrigin || t('pluginNoSync')}</code>
        {sync.enabled ? (
          <>
            <p>
              {t('pluginQueue')} · {sync.queued} · {t('pluginLast')} ·{' '}
              {sync.success ? new Date(sync.success).toLocaleString() : '—'}
            </p>
            {sync.expires && (
              <small>
                {t('pluginExpires')} · {new Date(sync.expires * 1000).toLocaleDateString()}
              </small>
            )}
            <label>
              {t('pluginCode')}
              <input
                readOnly
                autoComplete="off"
                type={code ? 'text' : 'password'}
                value={code || '••••••••'}
              />
            </label>
            <div className={styles.actions}>
              <Button
                size="s"
                variant="outlined"
                onClick={() => work(async () => setCode(code ? '' : ((await revealCode()) ?? '')))}
              >
                {t(code ? 'pluginHide' : 'pluginView')}
              </Button>
              <Button
                size="s"
                variant="outlined"
                onClick={() =>
                  work(async () => navigator.clipboard.writeText((await revealCode()) ?? ''))
                }
              >
                {t('pluginCopy')}
              </Button>
              <Button size="s" disabled={sync.busy} onClick={() => void syncNow()}>
                {t('pluginSyncNow')}
              </Button>
              <Button
                size="s"
                variant="outlined"
                disabled={sync.busy || sync.rotating}
                onClick={() => setRotate(true)}
              >
                {t('pluginRotate')}
              </Button>
              <Button
                size="s"
                variant="dangerOutlined"
                onClick={() => {
                  setCode('')
                  work(stopSync)
                }}
              >
                {t('pluginSyncOff')}
              </Button>
            </div>
          </>
        ) : (
          <>
            <label>
              {t('pluginCode')}
              <input
                type="password"
                autoComplete="off"
                value={input}
                onChange={(e) => setInput(e.target.value)}
              />
            </label>
            <div className={styles.actions}>
              <Button
                size="m"
                disabled={!syncOrigin || sync.busy}
                onClick={() => {
                  setInput('')
                  void pair()
                }}
              >
                {t('pluginSyncOn')}
              </Button>
              <Button
                size="m"
                variant="outlined"
                disabled={!input || !syncOrigin || sync.busy}
                onClick={() => {
                  setInput('')
                  void pair(input)
                }}
              >
                {t('pluginPair')}
              </Button>
            </div>
          </>
        )}
        {sync.busy && <p role="status">{t('pluginSyncing')}</p>}
        {sync.rotating && <p>{t('pluginBusyRotate')}</p>}
        {sync.failed && <p role="alert">{t('pluginSyncError')}</p>}
      </section>
      {rotate && (
        <Modal
          title={t('pluginRotate')}
          onClose={() => setRotate(false)}
          footer={
            <>
              <Button autoFocus variant="outlined" size="m" onClick={() => setRotate(false)}>
                {t('cancel')}
              </Button>
              <Button
                size="m"
                onClick={() => {
                  setRotate(false)
                  setCode('')
                  void pair(undefined, true)
                }}
              >
                {t('pluginRotate')}
              </Button>
            </>
          }
        >
          {t('pluginRetention')}
        </Modal>
      )}
      {preview && (
        <Modal
          title={t('pluginImport')}
          className={styles.review}
          onClose={() => setPreview(undefined)}
          footer={
            <>
              <Button size="s" variant="outlined" onClick={() => setPreview(undefined)}>
                {t('cancel')}
              </Button>
              <Button
                size="s"
                onClick={() =>
                  work(async () => {
                    await importList(preview)
                    await reloadPlugins()
                    setPreview(undefined)
                  })
                }
              >
                {t('pluginMerge')}
              </Button>
            </>
          }
        >
          <p>{t('pluginImportHelp')}</p>
          {preview.map((item) => (
            <section key={item.id + item.source} className={styles.entry}>
              <strong>
                {item.id} · {item.version} · {t(item.enabled ? 'uiEnabled' : 'uiDisabled')}
              </strong>
              <p>{item.source}</p>
              <code>{item.sha256}</code>
            </section>
          ))}
        </Modal>
      )}
    </>
  )
}
