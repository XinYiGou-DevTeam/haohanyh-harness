import { useLayoutEffect, useRef, useState } from 'react'
import { portableBase, unlockBrowserKeys } from '../../services/connections.js'
import { hasKeyVault, isKeyVaultUnlocked, keyVaultErrorMessage } from '../../services/keyVault.js'
import type { Preview } from '../../services/modelAssets/index.js'
import type { Asset, AssetFormat } from '../../services/modelAssets/schema.js'
import { protocols } from '../../services/models/registry.js'
import { useSettings, type Connection } from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { IconChevronRightOutline14 } from '../base/icons.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { useCopy } from './providerCopy.js'
import s from './Providers.module.css'
import settings from './Settings.module.css'

const service = () => import('../../services/modelAssets/index.js')
export function ModelAssetActions({ disabled }: { disabled: boolean }) {
  const tr = useCopy(),
    input = useRef<HTMLInputElement>(null)
  const [snapshot, setSnapshot] = useState<Connection[]>()
  const exporting = !!snapshot
  const [file, setFile] = useState<File>()
  const connections = useSettings((state) => state.connections)
  const vaultLocked = useSettings((state) => !!state.lockedKeyIds)
  const locale = useSettings((state) => state.locale)
  const formats = {
    native: tr('uiNativeBackupJSON'),
    'cc-switch': 'CC Switch · SQL',
    magpie: tr('uiMagpieEncryptedBackup'),
  }
  const [format, setFormat] = useState<AssetFormat>('native')
  const [preview, setPreview] = useState<Preview>()
  const [selected, setSelected] = useState<number[]>([])
  const [includeKeys, setIncludeKeys] = useState(false)
  const [pass, setPass] = useState(''),
    [repeat, setRepeat] = useState('')
  const [locked, setLocked] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const rows = snapshot ?? preview?.assets ?? []
  const name = exporting
    ? tr('uiExportModelsAPIs')
    : tr('uiImportModelsAPIs')
  const magpie = exporting && format === 'magpie'
  const hasKeys = rows.some((c, i) => selected.includes(i) && c.key && c.key !== '@local')
  const mismatch = magpie && repeat !== pass
  const merging = preview?.merging(selected, connections)
  function close() {
    setFile(undefined)
    setPreview(undefined)
    setSnapshot(undefined)
    setLocked(false)
    setError('')
    setPass('')
    setRepeat('')
    setIncludeKeys(false)
    setFormat('native')
  }
  // Drop the export snapshot, including its decrypted keys, as soon as the vault locks.
  useLayoutEffect(() => {
    if (vaultLocked && exporting) {
      close()
    }
  }, [vaultLocked, exporting])
  async function inspect(source: File) {
    setFile(source)
    setBusy(true)
    setError('')
    try {
      const { parseAssets } = await service()
      const result = await parseAssets(source, pass)
      setPreview(result)
      setSelected(result.assets.map((_, i) => i))
      setPass('')
      setLocked(false)
    } catch (reason) {
      const failure = reason instanceof Error ? reason.message : ''
      if (failure === 'password') {
        setLocked(true)
      } else if (failure === 'limit') {
        setError(
          tr('uiFileTooLargeSplitBackup')
        )
      } else {
        setError(
          locked
            ? tr('uiIncorrectPassphraseOrBackup')
            : tr('uiCannotParseChooseSupportedBackup')
        )
      }
    } finally {
      setBusy(false)
    }
  }
  async function confirm() {
    if (locked && file) {
      await inspect(file)
      return
    }
    setBusy(true)
    setError('')
    try {
      const { exportAssets, importAssets } = await service()
      if (!exporting && useSettings.getState().saveKeysInBrowser && hasKeyVault()) {
        await unlockBrowserKeys()
      }
      if (exporting) {
        const protectedExport = hasKeys && includeKeys && useSettings.getState().saveKeysInBrowser
        const { name, blob } = await exportAssets(
          format,
          snapshot.filter((_, i) => selected.includes(i)),
          hasKeys && includeKeys,
          pass
        )
        if (protectedExport && !isKeyVaultUnlocked()) {
          throw new Error('passkey-locked')
        }
        const link = document.createElement('a')
        const url = URL.createObjectURL(blob)
        link.href = url
        link.download = name
        link.click()
        setTimeout(() => URL.revokeObjectURL(url), 10000)
      } else if (preview) {
        const { added, merged, saved } = importAssets(
          preview.assets.filter((_, i) => selected.includes(i))
        )
        const note = saved
          ? tr('uiSavedLocally')
          : tr('uiStorageUnavailableSomeDataTemporary')
        showToast(tr('uiAddedAndMergedItems', { added, merged }) + ' ' + note)
      }
      close()
    } catch (reason) {
      setError(
        reason instanceof Error && reason.message.startsWith('passkey-')
          ? keyVaultErrorMessage(reason, locale)
            : tr('uiUnableToTransferAssets')
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={settings.actionGroup}>
      <Button
        variant="outlined"
        size="m"
        disabled={disabled || !connections.length}
        onClick={() => {
          setBusy(true)
          setError('')
          void (async () => {
            if (useSettings.getState().saveKeysInBrowser && hasKeyVault()) {
              await unlockBrowserKeys()
            }
            const list = useSettings.getState().connections.filter(portableBase)
            setSelected(list.map((_, i) => i))
            setSnapshot(list)
            if (list.length !== useSettings.getState().connections.length) {
              setError(
                tr('uiNoPublicAddressManagedConnection')
              )
            }
          })()
            .catch((reason) =>
              setError(
                reason instanceof Error && reason.message.startsWith('passkey-')
                  ? keyVaultErrorMessage(reason, locale)
                : tr('uiUnableToTransferAssets')
              )
            )
            .finally(() => setBusy(false))
        }}
      >
        {tr('uiExportModels')}
      </Button>
      <Button
        variant="outlined"
        size="m"
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        {tr('uiImportModels')}
      </Button>
      <input
        hidden
        type="file"
        accept=".sql,.magpie-backup,.json,application/json,application/sql"
        ref={input}
        onChange={(event) => {
          const source = event.target.files?.[0]
          event.target.value = ''
          if (source) {
            void inspect(source)
          }
        }}
      />
      {(exporting || file) && (
        <Modal
          title={name}
          closable
          className={s.transfer}
          mainClassName={s.transferBody}
          onClose={() => {
            if (!busy) {
              close()
            }
          }}
          footer={
            <>
              <Button size="m" variant="outlined" disabled={busy} onClick={close}>
                {tr('uiCancel')}
              </Button>
              <Button
                size="m"
                disabled={
                  busy ||
                  disabled ||
                  (locked ? !pass : !rows.length || !selected.length) ||
                  (magpie && (!pass || mismatch))
                }
                onClick={() => void confirm()}
              >
                {busy
                  ? tr('uiWorking')
                  : locked
                    ? tr('uiUnlockPreview')
                    : exporting
                      ? tr('uiDownload')
                      : tr('uiImport')}
              </Button>
            </>
          }
        >
          <section className={s.root} data-transfer={rows.length > 0 || undefined}>
            <div className={s.options}>
              {exporting && (
                <>
                  <label>
                    {tr('uiFileFormat')}
                    <select
                      value={format}
                      disabled={busy}
                      onChange={(e) => {
                        setFormat(e.target.value as AssetFormat)
                        setIncludeKeys(false)
                        setError('')
                        setPass('')
                        setRepeat('')
                      }}
                    >
                      {Object.entries(formats).map(([key, value]) => (
                        <option key={key} value={key}>
                          {value}
                        </option>
                      ))}
                    </select>
                  </label>
                  {format === 'cc-switch' ? (
                    <div className={s.warning}>
                      {tr('uiBackUpCCSwitch')}
                    </div>
                  ) : (
                    <small>
                      {magpie
                        ? tr('uiOnlyProvidersAreExported')
                        : tr('uiIncludesTheFullCatalog')}
                    </small>
                  )}
                </>
              )}
              {preview && (
                <>
                  <b>{preview.format === 'magpie' ? 'Magpie' : formats[preview.format]}</b>
                  <small>
                    {tr('uiReviewAddressesMatchingURLs')}
                  </small>
                  {preview.skipped > 0 && (
                    <div className={s.warning}>
                      {tr('uiSkippedInvalidConfigurationCount', { count: preview.skipped })}
                    </div>
                  )}
                </>
              )}
              {(locked || magpie) && (
                <div className={magpie ? s.grid : s.stack}>
                  <label>
                    {tr('uiMagpiePassphrase')}
                    <input
                      type="password"
                      value={pass}
                      disabled={busy}
                      autoComplete="new-password"
                      onChange={(e) => {
                        setError('')
                        setPass(e.target.value)
                      }}
                    />
                  </label>
                  {magpie && (
                    <label>
                      {tr('uiRepeatPassphrase')}
                      <input
                        type="password"
                        value={repeat}
                        disabled={busy}
                        autoComplete="new-password"
                        onChange={(e) => setRepeat(e.target.value)}
                      />
                    </label>
                  )}
                </div>
              )}
              {mismatch && repeat && (
                <small role="alert">{tr('uiPassphrasesDoNotMatch')}</small>
              )}
              {error && <small role="alert">{error}</small>}
            </div>
            {!!rows.length && (
              <div className={s.choices}>
                <AssetList
                  rows={rows}
                  selected={selected}
                  onChange={setSelected}
                  busy={busy}
                  merging={merging}
                />
                {exporting ? (
                  <>
                    {hasKeys && (
                      <label className={s.check}>
                        <input
                          type="checkbox"
                          disabled={busy}
                          checked={includeKeys}
                          onChange={(e) => setIncludeKeys(e.target.checked)}
                        />
                        {magpie
                          ? tr('uiIncludeEncryptedAPIKeys')
                          : tr('uiIncludePlaintextAPIKeys')}
                      </label>
                    )}
                    {snapshot.some((c, i) => c.managed && selected.includes(i)) && (
                      <small>
                        {tr('uiManagedConnectionTargetKeyWarning')}
                      </small>
                    )}
                  </>
                ) : (
                  <small>
                    {useSettings.getState().saveKeysInBrowser
                      ? tr('uiConnectionsAndModelsAre')
                      : tr('uiConnectionsAndModelsAre2')}
                  </small>
                )}
              </div>
            )}
          </section>
        </Modal>
      )}
    </div>
  )
}

// The available space changes with the format, translation and key warnings. Keep the
// first visible item on screen when the number of rows per page changes.
function usePages(total: number, rowHeight: number, max: number) {
  const ref = useRef<HTMLDivElement>(null)
  const tr = useCopy()
  const [anchor, setAnchor] = useState(0)
  const [size, setSize] = useState(max)
  useLayoutEffect(() => {
    const box = ref.current
    if (!box) {
      return
    }
    const measure = () => setSize(Math.max(1, Math.floor(box.clientHeight / rowHeight)))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [rowHeight])
  const page = Math.floor(anchor / size)
  const pages = Math.ceil(total / size)
  const start = page * size
  const pager = pages > 1 && (
    <div className={s.pager}>
      <IconButton
        icon={<IconChevronRightOutline14 />}
        aria-label={tr('uiPreviousPage')}
        disabled={!page}
        onClick={() => setAnchor(start - size)}
      />
      <small aria-live="polite">
        {page + 1} / {pages}
      </small>
      <IconButton
        icon={<IconChevronRightOutline14 />}
        aria-label={tr('uiNextPage')}
        disabled={page + 1 >= pages}
        onClick={() => setAnchor(start + size)}
      />
    </div>
  )
  const style = { height: Math.min(total, max) * rowHeight, minHeight: total ? rowHeight : 0 }
  return { ref, start, size, pager, style }
}

function AssetList({
  rows,
  selected,
  onChange,
  busy,
  merging,
}: {
  rows: (Asset | Connection)[]
  selected: number[]
  onChange: (indices: number[]) => void
  busy: boolean
  merging?: Set<number>
}) {
  const tr = useCopy()
  const [details, setDetails] = useState<Asset>()
  const { ref, start, size, pager, style } = usePages(rows.length, 70, 6)
  const all = selected.length === rows.length
  return (
    <>
      <div className={s.head}>
        <b>
          {tr('uiSelected')} {selected.length} / {rows.length}
        </b>
        {pager}
        <button
          className={s.link}
          disabled={busy}
          onClick={() => onChange(all ? [] : rows.map((_, i) => i))}
        >
          {all ? tr('uiSelectNone') : tr('uiSelectAll')}
        </button>
      </div>
      <div className={s.pages} ref={ref} style={style}>
        <div className={s.transferList}>
          {rows.slice(start, start + size).map((a, offset) => {
            const i = start + offset
            const address = 'id' in a ? portableBase(a) : a.baseUrl
            const count = a.enabledModels?.length ?? a.models.length
            const models = count === a.models.length ? count : count + ' / ' + a.models.length
            return (
              <div key={i} className={s.assetRow}>
                <label className={s.check}>
                  <input
                    type="checkbox"
                    checked={selected.includes(i)}
                    disabled={busy}
                    onChange={(e) =>
                      onChange(
                        e.target.checked ? [...selected, i] : selected.filter((id) => id !== i)
                      )
                    }
                  />
                  <span>
                    <b title={a.name}>{a.name}</b>
                    <small title={address}>{address}</small>
                    <small>
                      {a.protocol === 'openai'
                        ? 'OpenAI Chat'
                        : a.protocol === 'anthropic'
                          ? 'Anthropic'
                          : a.protocol === 'gemini'
                            ? 'Gemini'
                            : 'Responses'}{' '}
                      ·{' '}
                      {a.key && a.key !== '@local'
                        ? tr('uiHasKey')
                        : tr('uiKeyNeeded')}
                    </small>
                  </span>
                </label>
                <div className={s.assetInfo}>
                  {merging && (
                    <small>{merging.has(i) ? tr('uiMerge') : tr('uiNew')}</small>
                  )}
                  <button
                    className={s.link}
                    disabled={busy}
                    onClick={() => setDetails({ ...a, baseUrl: address })}
                  >
                    {tr('uiModelCountLabel', { count: models })} <IconChevronRightOutline14 />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </div>
      {details && <AssetDetails asset={details} close={() => setDetails(undefined)} />}
    </>
  )
}

function AssetDetails({ asset, close }: { asset: Asset; close: () => void }) {
  const tr = useCopy()
  const { ref, start, size, pager, style } = usePages(asset.models.length, 36, 12)
  const enabled = new Set(asset.enabledModels ?? asset.models)
  return (
    <Modal
      title={tr('uiModelCatalog')}
      closable
      onClose={close}
      className={s.transfer}
      mainClassName={s.transferBody}
    >
      <section className={s.root}>
        <div>
          <b>{asset.name}</b>
          <small>{asset.baseUrl}</small>
          <small>{protocols[asset.protocol]}</small>
        </div>
        <div className={s.head}>
          <b>
            {tr('uiEnabled')} {enabled.size} / {asset.models.length}
          </b>
          {pager}
        </div>
        <div className={s.pages} ref={ref} style={style}>
          <div className={s.transferList}>
            {asset.models.slice(start, start + size).map((id) => (
              <div key={id} className={s.assetModel}>
                <span title={id}>{id}</span>
                {!enabled.has(id) && <small>{tr('uiDisabled')}</small>}
              </div>
            ))}
          </div>
        </div>
      </section>
    </Modal>
  )
}
