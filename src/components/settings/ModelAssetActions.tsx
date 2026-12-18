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
    native: tr('本站备份 · JSON', 'Native backup · JSON'),
    'cc-switch': 'CC Switch · SQL',
    magpie: tr('Magpie · 加密备份', 'Magpie · Encrypted backup'),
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
    ? tr('导出模型与 API', 'Export models & APIs')
    : tr('导入模型与 API', 'Import models & APIs')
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
          tr(
            '文件过大，请分批导入。最多 64 MB、1,000 条连接和 50,000 个模型。',
            'Split the backup into files of up to 64 MB, 1,000 connections and 50,000 models.'
          )
        )
      } else {
        setError(
          locked
            ? tr(
                '口令不正确或备份已损坏，请重试。',
                'Incorrect passphrase or damaged backup. Try again.'
              )
            : tr(
                '无法解析文件。请选择本站 JSON、CC Switch SQL 或 Magpie 备份。',
                'Choose a valid native JSON, CC Switch SQL or Magpie backup.'
              )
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
          ? tr('已保存到本机', 'Saved locally')
          : tr(
              '存储空间不足或不可用，部分数据仅本页有效',
              'Storage unavailable. Some data is temporary.'
            )
        showToast(
          tr(
            '新增 ' + added + ' 条，合并 ' + merged + ' 条。',
            added + ' added, ' + merged + ' merged. '
          ) + note
        )
      }
      close()
    } catch (reason) {
      setError(
        reason instanceof Error && reason.message.startsWith('passkey-')
          ? keyVaultErrorMessage(reason, locale)
          : tr(
              '处理失败，请检查文件和浏览器设置后重试。',
              'Could not transfer assets. Check the file and browser settings.'
            )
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
                tr(
                  '已跳过没有公开地址的托管连接。',
                  'Skipped managed connections without a public URL.'
                )
              )
            }
          })()
            .catch((reason) =>
              setError(
                reason instanceof Error && reason.message.startsWith('passkey-')
                  ? keyVaultErrorMessage(reason, locale)
                  : tr(
                      '处理失败，请检查文件和浏览器设置后重试。',
                      'Could not transfer assets. Check the file and browser settings.'
                    )
              )
            )
            .finally(() => setBusy(false))
        }}
      >
        {tr('导出模型', 'Export models')}
      </Button>
      <Button
        variant="outlined"
        size="m"
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        {tr('导入模型', 'Import models')}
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
                {tr('取消', 'Cancel')}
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
                  ? tr('处理中…', 'Working…')
                  : locked
                    ? tr('解密并预览', 'Unlock preview')
                    : exporting
                      ? tr('下载文件', 'Download')
                      : tr('确认导入', 'Import')}
              </Button>
            </>
          }
        >
          <section className={s.root} data-transfer={rows.length > 0 || undefined}>
            <div className={s.options}>
              {exporting && (
                <>
                  <label>
                    {tr('导出格式', 'File format')}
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
                      {tr(
                        '导入 SQL 会替换整个数据库，包括提示词和 MCP 设置。请先备份 CC Switch。仅导出已启用模型，OpenAI Chat 需开启本地代理。',
                        'Back up CC Switch first. SQL replaces its entire database, including prompts and MCP settings. Only enabled models transfer. OpenAI Chat needs the local proxy.'
                      )}
                    </div>
                  ) : (
                    <small>
                      {magpie
                        ? tr(
                            '仅导出提供商。Magpie 会更新相同 ID 的提供商。',
                            'Only providers are exported. Magpie updates matching provider IDs.'
                          )
                        : tr(
                            '保留完整模型目录、勾选、别名、默认模型和自定义参数。',
                            'Includes the full catalog, selections, aliases, defaults and custom settings.'
                          )}
                    </small>
                  )}
                </>
              )}
              {preview && (
                <>
                  <b>{preview.format === 'magpie' ? 'Magpie' : formats[preview.format]}</b>
                  <small>
                    {tr(
                      '请核对地址。相同地址、协议和密钥的连接将合并，保留已有设置。导入不会发起 API 请求。',
                      'Review addresses. Matching URLs, protocols and keys merge without overwriting local settings. Import makes no API requests.'
                    )}
                  </small>
                  {preview.skipped > 0 && (
                    <div className={s.warning}>
                      {tr(
                        '已跳过 ' + preview.skipped + ' 条不支持、已停用或无效的配置。',
                        preview.skipped + ' unsupported, disabled or invalid entries skipped.'
                      )}
                    </div>
                  )}
                </>
              )}
              {(locked || magpie) && (
                <div className={magpie ? s.grid : s.stack}>
                  <label>
                    {tr('Magpie 备份口令', 'Magpie passphrase')}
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
                      {tr('再次输入口令', 'Repeat passphrase')}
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
                <small role="alert">{tr('两次口令不一致', 'Passphrases do not match')}</small>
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
                          ? tr('加密导出 API Key', 'Include encrypted API keys')
                          : tr(
                              '以明文导出 API Key，请妥善保管文件',
                              'Include plaintext API keys. Keep this file private.'
                            )}
                      </label>
                    )}
                    {snapshot.some((c, i) => c.managed && selected.includes(i)) && (
                      <small>
                        {tr(
                          '本机托管连接只导出地址和模型配置，需在目标工具补填密钥。',
                          'Managed keys stay on the server. Enter them in the destination app.'
                        )}
                      </small>
                    )}
                  </>
                ) : (
                  <small>
                    {useSettings.getState().saveKeysInBrowser
                      ? tr(
                          '连接和目录保存在本机。密钥由 Passkey 保护，导出或使用前需要验证。',
                          'Connections and models are saved locally. Passkey-protected keys require verification before export or use.'
                        )
                      : tr(
                          '连接和目录保存在本机，密钥只在当前标签页有效。可在「模型与 API」补填密钥或刷新目录。',
                          'Connections and models are saved locally. Keys stay in this tab. Add missing keys or refresh in Models & API.'
                        )}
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
        aria-label={tr('上一页', 'Previous page')}
        disabled={!page}
        onClick={() => setAnchor(start - size)}
      />
      <small aria-live="polite">
        {page + 1} / {pages}
      </small>
      <IconButton
        icon={<IconChevronRightOutline14 />}
        aria-label={tr('下一页', 'Next page')}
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
          {tr('已选', 'Selected')} {selected.length} / {rows.length}
        </b>
        {pager}
        <button
          className={s.link}
          disabled={busy}
          onClick={() => onChange(all ? [] : rows.map((_, i) => i))}
        >
          {all ? tr('取消全选', 'Select none') : tr('全选', 'Select all')}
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
                        ? tr('有密钥', 'Has key')
                        : tr('需补填密钥', 'Key needed')}
                    </small>
                  </span>
                </label>
                <div className={s.assetInfo}>
                  {merging && (
                    <small>{merging.has(i) ? tr('合并', 'Merge') : tr('新增', 'New')}</small>
                  )}
                  <button
                    className={s.link}
                    disabled={busy}
                    onClick={() => setDetails({ ...a, baseUrl: address })}
                  >
                    {tr(models + ' 个模型', models + ' models')} <IconChevronRightOutline14 />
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
      title={tr('模型目录', 'Model catalog')}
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
            {tr('已启用', 'Enabled')} {enabled.size} / {asset.models.length}
          </b>
          {pager}
        </div>
        <div className={s.pages} ref={ref} style={style}>
          <div className={s.transferList}>
            {asset.models.slice(start, start + size).map((id) => (
              <div key={id} className={s.assetModel}>
                <span title={id}>{id}</span>
                {!enabled.has(id) && <small>{tr('未启用', 'Disabled')}</small>}
              </div>
            ))}
          </div>
        </div>
      </section>
    </Modal>
  )
}
