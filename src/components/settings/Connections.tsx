import { useEffect, useRef, useState } from 'react'
import {
  addModelAlias,
  discover,
  enabledModels,
  keepNewerChecks,
  removeConnection,
  restoreManaged,
  updateConnections,
} from '../../services/connections.js'
import { useSettings, type Connection } from '../../services/settings.js'
import { newProvider, useDetectionJob } from '../../services/models/detectionJobs.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { ModelCatalog } from './ModelCatalog.js'
import { ProviderEditor } from './ProviderEditor.js'
import { newDraft } from './providerDraft.js'
import { ModelDetails } from './ModelDetails.js'
import { ModelSelection } from './ModelSelection.js'
import { BackgroundDetection } from './ProtocolDetection.js'
import { statuses, useCopy } from './providerCopy.js'
import { openKeyDialog, useSettingsDialog } from './settingsDialogState.js'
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
  edit: (resume?: boolean) => void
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
  const job = useDetectionJob(c.id)
  const detecting = !!job?.controller
  const pending = !!job?.draft
  const openPicker = () => {
    if (job?.editor) {
      edit(true)
    } else if (job?.draft || c.models.length) {
      setPicking(job?.draft ?? c)
    } else {
      void refresh(true)
    }
  }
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
                : c.aliases?.length && !c.checks?.length
                  ? tr('uiManualCatalogOnly')
                  : tr('uiUnchecked')}
          </small>
        </div>
        <div className={settings.actionGroup} role="group" aria-label={c.name}>
          <Button
            variant="outlined"
            size="m"
            disabled={busy || detecting || pending || !c.key}
            onClick={() => void refresh()}
          >
            {tr('uiRefresh')}
          </Button>
          <Button
            variant="outlined"
            size="m"
            disabled={busy || (!pending && (detecting || (!c.key && !c.models.length)))}
            onClick={openPicker}
          >
            {c.models.length
              ? tr('uiSelectModels')
              : tr('uiFetchAvailableModels')}
          </Button>
          <Button
            variant="outlined"
            size="m"
            disabled={busy || (!job?.editor && (detecting || pending))}
            onClick={lockedKeyIds && !c.managed ? openKeyDialog : () => edit()}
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
      {!picking && job && (pending || (detecting && !expanded)) && (
        <BackgroundDetection job={job} reopen={pending ? openPicker : () => onExpandedChange(true)} />
      )}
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
            change(keepNewerChecks(next, c))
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
          <fieldset disabled={pending}>
            <ModelCatalog c={c} busy={busy} inspect={(id) => inspect(c.id, id)} />
          </fieldset>
        )}
        <form
          className={s.head}
          onSubmit={(e) => {
            e.preventDefault()
            const id = alias.trim()
            if (pending || !id || c.models.includes(id)) {
              return
            }
            change(addModelAlias(c, id))
            setAlias('')
          }}
        >
          <input
            placeholder={tr('uiModelAliasID')}
            disabled={pending}
            value={alias}
            onChange={(e) => setAlias(e.target.value)}
          />
          <Button
            type="submit"
            size="s"
            variant="outlined"
            disabled={!alias.trim() || busy || pending}
          >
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
  const job = useDetectionJob(newProvider)
  const [draft, setDraft] = useState<Connection>()
  const [resume, setResume] = useState(false)
  if (draft && !locked) {
    return <ProviderEditor item={draft} resume={resume} close={() => setDraft(undefined)} />
  }
  if (job?.editor && !locked) {
    const item = job.editor.draft
    return (
      <div className={s.card}>
        <b>{item.name || tr('uiAddModelProvider')}</b>
        <BackgroundDetection
          job={job}
          reopen={() => {
            setResume(true)
            setDraft(item)
          }}
        />
      </div>
    )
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
        setResume(false)
        setDraft(newDraft(crypto.randomUUID()).draft)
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
  const [editing, setEditing] = useState<{ id: string; resume: boolean }>(),
    [detail, setDetail] = useState(() => useSettingsDialog.getState().modelDetail),
    [expandedId, setExpandedId] = useState<string>()
  const root = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!detail?.focus) {
      root.current?.parentElement?.scrollTo(0, 0)
    }
  }, [editing, detail])
  const inspect = (id: string, model: string) => {
    setExpandedId(undefined)
    setDetail({ id, model })
  }
  const isLocked = (c: Connection) => !c.managed && locked?.has(c.id)
  const edit = connections.find((c) => c.id === editing?.id && (!locked || c.managed))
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
        <ProviderEditor item={edit} resume={editing?.resume} close={() => setEditing(undefined)} />
      ) : selected && detail ? (
        <ModelDetails
          c={selected}
          model={detail.model}
          focusTools={detail.focus === 'tools'}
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
                edit={(resume = false) => {
                  setExpandedId(undefined)
                  setEditing({ id: c.id, resume })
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
