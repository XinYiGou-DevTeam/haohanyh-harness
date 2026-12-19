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
            <small>{tr('uiFromLocalEnv')}</small>
          ) : !c.key ? (
            <small>{tr('uiKeyRequired')}</small>
          ) : !saveKeysInBrowser ? (
            <small>{tr('uiKeyInThisTab')}</small>
          ) : null}
          <small role="status" className={c.status === 'ok' ? s.ok : s.state}>
            {busy
              ? tr('uiChecking')
              : c.status
                ? tr(statuses[c.status])
                : tr('uiUnchecked')}
          </small>
        </div>
        <div className={settings.actionGroup} role="group" aria-label={c.name}>
          <Button
            variant="outlined"
            size="m"
            disabled={busy || detecting || !c.key}
            onClick={() => void refresh()}
          >
            {tr('uiRefresh')}
          </Button>
          <Button
            variant="outlined"
            size="m"
            disabled={busy || detecting || (!c.key && !c.models.length)}
            onClick={() => (c.models.length ? setPicking(c) : void refresh(true))}
          >
            {c.models.length
              ? tr('uiSelectModels')
              : tr('uiFetchAvailableModels')}
          </Button>
          <Button
            variant="outlined"
            size="m"
            disabled={busy || detecting}
            onClick={lockedKeyIds && !c.managed ? openKeyDialog : edit}
          >
            {tr('uiEdit')}
          </Button>
          <Button
            variant="dangerOutlined"
            size="m"
            disabled={busy || detecting}
            onClick={() => setRemove(true)}
          >
            {tr('uiDelete')}
          </Button>
        </div>
      </div>
      {!c.key && (
        <small>
          {tr('uiSelectEditToAddKey')}
        </small>
      )}
      {remove && (
        <Modal
          title={tr('uiDeleteProvider')}
          className={settings.deleteConfirm}
          onClose={() => setRemove(false)}
          footer={
            <div className={settings.deleteActions}>
              <Button variant="outlined" autoFocus onClick={() => setRemove(false)}>
                {tr('uiCancel')}
              </Button>
              <Button variant="danger" onClick={() => removeConnection(c)}>
                {tr('uiConfirmDeletion')}
              </Button>
            </div>
          }
        >
          {tr('uiDeleteProviderQuestion', { name: c.name })}
          {c.managed
            ? tr('uiProviderRemovedAndRestorable')
            : tr('uiProviderAndKeyAreRemoved')}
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
          {tr('uiModelCatalog')} ({models.length}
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
            placeholder={tr('uiModelAliasID')}
            value={alias}
            onChange={(e) => setAlias(e.target.value)}
          />
          <Button type="submit" size="s" variant="outlined" disabled={!alias.trim() || busy}>
            {tr('uiAdd')}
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
      {tr('uiAddProvider')}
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
        {tr('uiRemovedProviders')} ({removed.length})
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
              {restoring === profile.id ? tr('uiRestoring') : tr('uiRestore')}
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
      <small>{tr('uiBrowserKeyVaultLocked')}</small>
      <Button variant="outlined" size="m" onClick={openKeyDialog}>
        {tr('uiUnlockWithPasskey')}
      </Button>
    </div>
  )
  return (
    <section ref={root} className={s.root}>
      {(edit || selected) && vaultActions}
      {storageError && (
        <small role="alert">
          {storageError === 'local'
            ? tr('uiProviderStorageUnavailable')
            : storageError === 'session'
              ? tr('uiTabStorageUnavailableEnterKey')
              : tr('uiKeyCouldNotBeSaved')}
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
        <div className={s.stack} data-provider-list>
          <div className={s.head}>
            <h3>{tr('uiModelProviderHeader')}</h3>
            {vaultActions}
          </div>
          {connections.map((c) =>
            isLocked(c) ? (
              <div className={s.card} key={c.id}>
                <div className={s.identity}>
                  <b>***</b>
                  <small>{tr('uiKeyLocked')}</small>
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
            {tr('uiExpandCatalogInstructions')}
          </small>
        </div>
      )}
    </section>
  )
}
