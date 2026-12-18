import { useEffect, useRef, useState } from 'react'
import {
  addModelAlias,
  discover,
  enabledModels,
  removeConnection,
  restoreManaged,
  updateConnections,
} from '../../services/connections.js'
import { useSettings, type Connection } from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { ModelCatalog } from './ModelCatalog.js'
import { ProviderEditor } from './ProviderEditor.js'
import { ModelDetails } from './ModelDetails.js'
import { ModelSelection } from './ModelSelection.js'
import { statuses, useCopy } from './providerCopy.js'
import { openKeyDialog } from './settingsDialogState.js'
import s from './Providers.module.css'
import settings from './Settings.module.css'

function Provider({
  c,
  inspect,
  edit,
  expanded,
  onExpandedChange,
}: {
  c: Connection
  inspect: (id: string, model: string) => void
  edit: () => void
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
}) {
  const tr = useCopy(),
    saveKeysInBrowser = useSettings((state) => state.saveKeysInBrowser),
    lockedKeyIds = useSettings((state) => state.lockedKeyIds),
    [refreshing, setRefreshing] = useState(false),
    busy = refreshing || !!c.unlockProbe,
    [picking, setPicking] = useState<Connection>(),
    [remove, setRemove] = useState(false),
    [alias, setAlias] = useState('')
  const models = enabledModels(c)
  const [detecting, setDetecting] = useState(false)
  const change = (next: Connection) =>
    updateConnections(useSettings.getState().connections.map((item) => (item === c ? next : item)))
  const refresh = async (pick = false) => {
    setRefreshing(true)
    const next = await discover(c)
    if (pick && next.status === 'ok') {
      setPicking(next)
    } else {
      change(next)
    }
    setRefreshing(false)
  }
  return (
    <div className={s.card}>
      <div className={s.head}>
        <div className={s.identity}>
          <b>{c.name}</b>
          {c.managed ? (
            <small>{tr('来自本机 .env', 'From local .env')}</small>
          ) : !c.key ? (
            <small>{tr('需补填密钥', 'Key required')}</small>
          ) : !saveKeysInBrowser ? (
            <small>{tr('密钥仅此标签页', 'Key in this tab')}</small>
          ) : null}
          <small role="status" className={c.status === 'ok' ? s.ok : s.state}>
            {busy
              ? tr('检测中…', 'Checking…')
              : c.status
                ? tr(...statuses[c.status])
                : tr('待检测', 'Unchecked')}
          </small>
        </div>
        <div className={settings.actionGroup} role="group" aria-label={c.name}>
          <Button
            variant="outlined"
            size="m"
            disabled={busy || detecting || !c.key}
            onClick={() => void refresh()}
          >
            {tr('刷新', 'Refresh')}
          </Button>
          <Button
            variant="outlined"
            size="m"
            disabled={busy || detecting || (!c.key && !c.models.length)}
            onClick={() => (c.models.length ? setPicking(c) : void refresh(true))}
          >
            {c.models.length
              ? tr('选择模型', 'Select models')
              : tr('获取可用模型', 'Fetch available models')}
          </Button>
          <Button
            variant="outlined"
            size="m"
            disabled={busy || detecting}
            onClick={lockedKeyIds && !c.managed ? openKeyDialog : edit}
          >
            {tr('编辑', 'Edit')}
          </Button>
          <Button
            variant="dangerOutlined"
            size="m"
            disabled={busy || detecting}
            onClick={() => setRemove(true)}
          >
            {tr('删除', 'Delete')}
          </Button>
        </div>
      </div>
      {!c.key && (
        <small>
          {tr(
            '请点击「编辑」补填 API Key 后使用。',
            'Edit this connection to add an API key before use.'
          )}
        </small>
      )}
      {remove && (
        <Modal
          title={tr('删除提供商', 'Delete provider')}
          className={settings.deleteConfirm}
          onClose={() => setRemove(false)}
          footer={
            <div className={settings.deleteActions}>
              <Button variant="outlined" autoFocus onClick={() => setRemove(false)}>
                {tr('取消', 'Cancel')}
              </Button>
              <Button variant="danger" onClick={() => removeConnection(c)}>
                {tr('确认删除', 'Confirm deletion')}
              </Button>
            </div>
          }
        >
          {tr(`确定要删除「${c.name}」吗？`, `Delete “${c.name}”?`)}
          {c.managed
            ? tr(
                '仅从当前浏览器移除，可在提供商列表下方恢复。',
                ' This only removes it from this browser. You can restore it below the provider list.'
              )
            : tr(
                '此操作会清除该连接及其在浏览器中保存的密钥。',
                ' This removes the connection and any key saved for it in this browser.'
              )}
        </Modal>
      )}
      {c.error && <small role="alert">{c.error}</small>}
      {picking && (
        <ModelSelection
          connection={picking}
          onClose={() => setPicking(undefined)}
          onUpdate={(next) => {
            change(next)
            setPicking(undefined)
          }}
        />
      )}
      <details
        name="provider-model-catalog"
        open={expanded}
        onToggle={(e) => onExpandedChange(e.currentTarget.open)}
      >
        <summary>
          {tr('模型目录', 'Model catalog')} ({models.length}
          {models.length !== c.models.length && ' / ' + c.models.length})
        </summary>
        {expanded && !!c.models.length && (
          <ModelCatalog
            c={c}
            busy={busy}
            onDetecting={setDetecting}
            inspect={(id) => inspect(c.id, id)}
          />
        )}
        <form
          className={s.head}
          onSubmit={(e) => {
            e.preventDefault()
            const id = alias.trim()
            if (!id || c.models.includes(id)) {
              return
            }
            change(addModelAlias(c, id))
            setAlias('')
          }}
        >
          <input
            placeholder={tr('模型别名 / ID', 'Model alias / ID')}
            value={alias}
            onChange={(e) => setAlias(e.target.value)}
          />
          <Button type="submit" size="s" variant="outlined" disabled={!alias.trim() || busy}>
            {tr('添加', 'Add')}
          </Button>
        </form>
      </details>
    </div>
  )
}
function AddProvider() {
  const tr = useCopy()
  const locked = useSettings((state) => !!state.lockedKeyIds)
  const [draft, setDraft] = useState<Connection>()
  if (draft && !locked) {
    return <ProviderEditor item={draft} close={() => setDraft(undefined)} />
  }
  return (
    <Button
      className={s.addProvider}
      variant="outlined"
      onClick={() => {
        if (locked) {
          openKeyDialog()
          return
        }
        setDraft({
          id: crypto.randomUUID(),
          baseUrl: '',
          name: '',
          key: '',
          models: [],
          protocol: 'openai',
        })
      }}
    >
      {tr('＋ 添加提供商', '＋ Add provider')}
    </Button>
  )
}
function RemovedProviders() {
  const tr = useCopy()
  const removed = useSettings((st) => st.removedManaged)
  const [restoring, setRestoring] = useState<string>()
  if (!removed.length) {
    return null
  }
  return (
    <details>
      <summary>
        {tr('已移除的提供商', 'Removed providers')} ({removed.length})
      </summary>
      <div className={s.stack}>
        {removed.map((profile) => (
          <div className={s.head} key={profile.id}>
            <span className={s.identity}>{profile.name}</span>
            <Button
              variant="outlined"
              size="m"
              disabled={!!restoring}
              onClick={() => {
                setRestoring(profile.id)
                void restoreManaged(profile).finally(() => setRestoring(undefined))
              }}
            >
              {restoring === profile.id ? tr('恢复中…', 'Restoring…') : tr('恢复', 'Restore')}
            </Button>
          </div>
        ))}
      </div>
    </details>
  )
}
export function Connections() {
  const tr = useCopy(),
    connections = useSettings((st) => st.connections),
    locked = useSettings((st) => st.lockedKeyIds),
    storageError = useSettings((st) => st.connectionStorageError)
  const [editId, setEditId] = useState<string>(),
    [detail, setDetail] = useState<{ id: string; model: string }>(),
    [expandedId, setExpandedId] = useState<string>()
  const root = useRef<HTMLElement>(null)
  useEffect(() => {
    root.current?.parentElement?.scrollTo(0, 0)
  }, [editId, detail])
  const inspect = (id: string, model: string) => {
    setExpandedId(undefined)
    setDetail({ id, model })
  }
  const isLocked = (c: Connection) => !c.managed && locked?.has(c.id)
  const edit = connections.find((c) => c.id === editId && (!locked || c.managed))
  const selected = connections.find((c) => c.id === detail?.id && !isLocked(c))
  const vaultActions = locked && (
    <div className={settings.actionGroup}>
      <small>{tr('浏览器密钥库已锁定', 'Browser key vault locked')}</small>
      <Button variant="outlined" size="m" onClick={openKeyDialog}>
        {tr('使用 Passkey 解锁', 'Unlock with passkey')}
      </Button>
    </div>
  )
  return (
    <section ref={root} className={s.root}>
      {(edit || selected) && vaultActions}
      {storageError && (
        <small role="alert">
          {storageError === 'local'
            ? tr(
                '浏览器存储不可用或空间不足，提供商更改未保存。请检查站点存储后重试。',
                'Provider changes were not saved. Check site storage permissions and free space, then retry.'
              )
            : storageError === 'session'
              ? tr(
                  '标签页存储不可用，刷新后需要重新填写临时密钥。',
                  'Tab storage is unavailable. Enter temporary keys again after refreshing.'
                )
              : tr(
                  '密钥未能保存到浏览器。请检查密钥库和站点存储后重试。',
                  'Keys could not be saved. Check the vault and site storage, then retry.'
                )}
        </small>
      )}
      {edit ? (
        <ProviderEditor item={edit} close={() => setEditId(undefined)} />
      ) : selected && detail ? (
        <ModelDetails
          c={selected}
          model={detail.model}
          key={JSON.stringify(detail)}
          inspect={inspect}
          close={() => setDetail(undefined)}
        />
      ) : (
        <div className={s.stack}>
          <div className={s.head}>
            <h3>{tr('模型提供商', 'Model providers')}</h3>
            {vaultActions}
          </div>
          {connections.map((c) =>
            isLocked(c) ? (
              <div className={s.card} key={c.id}>
                <div className={s.identity}>
                  <b>***</b>
                  <small>{tr('密钥已锁定', 'Key locked')}</small>
                </div>
              </div>
            ) : (
              <Provider
                key={c.id}
                c={c}
                inspect={inspect}
                edit={() => {
                  setExpandedId(undefined)
                  setEditId(c.id)
                }}
                expanded={expandedId === c.id}
                onExpandedChange={(expanded) =>
                  setExpandedId((current) =>
                    expanded ? c.id : current === c.id ? undefined : current
                  )
                }
              />
            )
          )}
          <AddProvider />
          <RemovedProviders />
          <small>
            {tr(
              '展开模型目录即可调整设置。点模型名进入高级设置，点右侧协议单独检测。刷新只读取目录。',
              'Expand a catalog to edit models. Select a name for advanced settings or a protocol to test it. Refresh only lists models.'
            )}
          </small>
        </div>
      )}
    </section>
  )
}
