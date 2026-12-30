import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useIsMobile } from '../../app/viewport.js'
import {
  defaultModel,
  discover,
  enabledModels,
  keepNewerChecks,
  sortedModelIds,
  updateConnections,
} from '../../services/connections.js'
import { providerCatalog } from '../../services/models/registry.js'
import {
  dismissDetection,
  newProvider,
  useDetectionJob,
  type ProviderDraft,
} from '../../services/models/detectionJobs.js'
import { useSettings, type Connection } from '../../services/settings.js'
import { isDeploymentProxyBase } from '../../services/api/providerUrl.js'
import { Button } from '../base/Button.js'
import { IconCloseOutline16, IconPlusOutline16 } from '../base/icons.js'
import { ModelLabel } from '../base/ModelLabel.js'
import { ApiKeyInput } from './ApiKeyInput.js'
import { ModelSelection } from './ModelSelection.js'
import { BackgroundDetection } from './ProtocolDetection.js'
import { ConnectionFields, PresetField, ProviderMode } from './ProviderFields.js'
import {
  manualModelIds,
  newDraft,
  providerCandidate,
  providerIdError,
  targetUrl,
  withManualModels,
} from './providerDraft.js'
import { useCopy, statuses } from './providerCopy.js'
import s from './Providers.module.css'

export function ProviderEditor({
  item,
  close,
  resume,
}: {
  item: Connection
  close: () => void
  resume?: boolean
}) {
  const tr = useCopy()
  const customProxy = useSettings((state) => state.customProxy)
  const deploymentProxy = useSettings((state) => state.deploymentProxy)
  const connections = useSettings((state) => state.connections)
  const existing = connections.some((c) => c.id === item.id)
  const owner = existing ? item.id : newProvider
  const job = useDetectionJob(owner)
  const editor = job?.editor
  const [form, setForm] = useState<ProviderDraft>(
    () =>
      editor ??
      (existing ? { mode: 'edit', draft: item, key: '' } : newDraft(item.id, providerCatalog[0]))
  )
  const otherMode = useRef<ProviderDraft>()
  const panel = useRef<HTMLFormElement>(null)
  const failure = useRef<HTMLElement>(null)
  const { draft, key, preview, manual, mode } = form
  const [checking, setChecking] = useState<'auto' | 'manual'>()
  const [error, setError] = useState('')
  const [picking, setPicking] = useState(resume ? job?.draft : undefined)
  const [inputFocused, setInputFocused] = useState(false)
  const [urlFocused, setUrlFocused] = useState(false)
  const deferUntilBlur = useIsMobile() || window.matchMedia('(pointer: coarse)').matches
  const waitForBlur = urlFocused || (deferUntilBlur && inputFocused)
  const request = useRef<AbortController>()
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const fieldsDisabled = checking === 'manual' || !!editor
  const custom = mode === 'custom'
  const preset = mode === 'catalog'
  const idError = custom && draft.providerId && providerIdError(draft.providerId, connections)
  const { connection, changed, fillingKey } = useMemo(
    () => providerCandidate(item, form),
    [item, form]
  )
  const validKey = !!connection.key && (item.managed || connection.key !== '@local')
  const ready = !!connection.baseUrl && validKey && !idError
  const proxy = customProxy || (deploymentProxy && isDeploymentProxyBase(draft.baseUrl))
  const manualIds = manualModelIds(manual)
  const manualOnly = !connection.enabledModels && changed
  const models = useMemo(() => sortedModelIds(enabledModels(connection)), [connection])
  const catalog = useMemo(
    () => new Map(connection.catalog?.map((m) => [m.id, m])),
    [connection.catalog]
  )
  const showCatalog = !(manualIds.length && manualOnly)

  useLayoutEffect(() => {
    if (mode !== 'edit') {
      panel.current?.scrollIntoView({ block: 'start' })
    }
  }, [mode])
  useLayoutEffect(() => {
    if (error) {
      failure.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [error])
  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    if (
      !ready ||
      checking ||
      waitForBlur ||
      manual !== undefined ||
      preview ||
      editor ||
      picking ||
      item.managed ||
      (!changed && !fillingKey)
    ) {
      return
    }
    const handle = setTimeout(() => {
      const controller = new AbortController()
      request.current = controller
      setChecking('auto')
      void discover(connection, controller.signal).then((result) => {
        if (!controller.signal.aborted) {
          setForm((current) => ({ ...current, preview: result }))
          setChecking(undefined)
        }
      })
    }, 500)
    timer.current = handle
    return () => clearTimeout(handle)
  }, [
    item.managed,
    connection,
    ready,
    checking,
    waitForBlur,
    manual,
    preview,
    editor,
    picking,
    changed,
    fillingKey,
  ])

  function cancelRequest() {
    clearTimeout(timer.current)
    request.current?.abort()
    setChecking(undefined)
  }
  function replace(next: ProviderDraft) {
    cancelRequest()
    setError('')
    setForm(next)
  }
  function switchMode(next: 'catalog' | 'custom') {
    if (next !== mode) {
      const saved = otherMode.current
      otherMode.current = form
      replace(saved ?? newDraft(item.id, next === 'catalog' ? providerCatalog[0] : undefined))
    }
  }
  function change(patch: Partial<Connection>) {
    const updated = { ...draft, ...patch }
    if ('protocol' in patch || 'baseUrl' in patch) {
      const newAddress =
        'baseUrl' in patch && connection.baseUrl && targetUrl(updated) !== connection.baseUrl
      replace({ ...form, draft: updated, key: newAddress ? '' : key, preview: undefined })
    } else {
      setError('')
      setForm({ ...form, draft: updated })
    }
  }

  async function submit(action: 'test' | 'select' | 'save') {
    if (editor) {
      setPicking(job.draft)
      return
    }
    setError('')
    if (custom && action === 'save' && !draft.providerId) {
      setError(tr('uiProviderIdInvalid'))
      return
    }
    if (!ready) {
      setError(
        tr(idError || (!connection.baseUrl ? 'uiErrorProviderUrl' : 'uiProviderKeyRequired'))
      )
      return
    }
    if (action === 'save' && !connection.name) {
      setError(tr('uiConnectionNameRequired'))
      return
    }
    if (action === 'save' && manual !== undefined) {
      if (!manualIds.length && !connection.models.length) {
        setError(tr('uiManualIdRequired'))
        return
      }
      if (manualIds.some((id) => id.length > 2048 || [...id].some((c) => c < ' '))) {
        setError(tr('uiInvalidManualModel'))
        return
      }
    }
    cancelRequest()
    const controller = new AbortController()
    request.current = controller
    setChecking('manual')
    try {
      const skipListing = action === 'save' && (preview || manualIds.length > 0)
      const result = skipListing ? connection : await discover(connection, controller.signal)
      if (controller.signal.aborted) {
        return
      }
      setForm({ ...form, preview: result })
      if (action === 'select' && result.status === 'ok') {
        setPicking(result)
      }
      if (action !== 'save') {
        return
      }
      if (
        !manualIds.length &&
        ((!existing && !result.models.length) || (existing && changed && result.status !== 'ok'))
      ) {
        setError(tr(existing ? 'uiPreviousSettingsRetainedOn' : 'uiMissingCatalog'))
        return
      }
      const next = manualIds.length ? withManualModels(result, manualIds, manualOnly) : result
      const { connections: current, chatId, imageId } = useSettings.getState()
      const list = existing
        ? current.map((c) => (c.id === item.id ? keepNewerChecks(next, c) : c))
        : [...current, next]
      updateConnections(list, {
        ...(chatId === item.id && changed
          ? { chatId: next.id, chatModel: defaultModel(next, 'chat') }
          : {}),
        ...(imageId === item.id && changed
          ? { imageId: next.id, imageModel: defaultModel(next, 'image') }
          : {}),
      })
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : tr('uiConnectionFailed'))
    } finally {
      if (!controller.signal.aborted) {
        setChecking(undefined)
      }
    }
  }
  const fields = (
    <ConnectionFields
      draft={draft}
      custom={custom}
      idError={idError ? tr(idError) : undefined}
      change={change}
      onUrlFocus={setUrlFocused}
    />
  )
  return (
    <>
      {picking && (
        <ModelSelection
          connection={picking}
          editor={{ ...form, owner }}
          onClose={() => setPicking(undefined)}
          onUpdate={(next) => {
            setForm({ ...form, preview: next })
            setPicking(undefined)
          }}
        />
      )}
      <form
        ref={panel}
        data-provider-editor
        className={s.panel}
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault()
          void submit('save')
        }}
      >
        <h3>{tr(existing ? 'uiEditConnection' : 'uiAddModelProvider')}</h3>
        <fieldset
          disabled={fieldsDisabled}
          className={s.providerFields}
          onFocus={(event) => setInputFocused(event.target instanceof HTMLInputElement)}
          onBlur={() => setInputFocused(false)}
        >
          {!existing && (
            <div className={s.modeHeader}>
              <ProviderMode mode={mode} onChange={switchMode} />
              <small>{tr(preset ? 'uiProviderCatalogHelp' : 'uiCustomProviderHelp')}</small>
            </div>
          )}
          {preset ? (
            <PresetField draft={draft} onChange={(p) => replace(newDraft(item.id, p))} />
          ) : (
            fields
          )}
          {!item.managed && (
            <div className={s.meta}>
              <label>
                API Key
                <ApiKeyInput
                  value={key}
                  placeholder={
                    item.key && connection.baseUrl === item.baseUrl && existing
                      ? tr('uiLeaveBlankToKeep')
                      : tr('uiEnterYourKey')
                  }
                  onValueChange={(value) => replace({ ...form, key: value, preview: undefined })}
                />
              </label>
              <small>
                {manual !== undefined
                  ? tr('uiCatalogPaused')
                  : tr(deferUntilBlur ? 'uiCheckConnectionOnBlur' : 'uiTheModelCatalogAnd')}
              </small>
            </div>
          )}
        </fieldset>
        <div className={s.modelSection}>
          <div className={s.head}>
            <span className={s.identity}>
              <b>{tr('uiModelCatalog')}</b>
              {showCatalog && connection.models.length > 0 && (
                <small>
                  {connection.enabledModels
                    ? tr('uiSelected') + ' ' + models.length + ' / ' + connection.models.length
                    : tr('uiAllCatalogModels', { count: models.length })}
                </small>
              )}
            </span>
            <Button
              size="s"
              variant="outlined"
              disabled={!!checking || (!editor && !ready && !existing)}
              onClick={() => void submit('select')}
            >
              {tr('uiFetchAvailableModels')}
            </Button>
          </div>
          {job?.draft && !picking && (
            <BackgroundDetection job={job} reopen={() => setPicking(job.draft)} />
          )}
          {preview && (
            <small role="status" className={preview.status === 'ok' ? s.ok : s.state}>
              {tr(statuses[preview.status ?? 'unconfigured'])} ·{' '}
              {tr('uiModelCountLabel', { count: preview.models.length })} {preview.error}
            </small>
          )}
          {showCatalog && !!models.length && (
            <div className={s.preview}>
              {models.slice(0, 40).map((id) => (
                <ModelLabel
                  key={id}
                  id={id}
                  title={id}
                  name={catalog.get(id)?.name}
                  provider={catalog.get(id)?.ownedBy ?? connection.name}
                />
              ))}
              {models.length > 40 && <span>+{models.length - 40}</span>}
            </div>
          )}
          {manual === undefined ? (
            <>
              {!error && !models.length && (preset || preview?.error) && (
                <small className={s.catalogHint}>
                  {tr(preview?.error ? 'uiMissingCatalog' : 'uiModelCatalogHint')}
                </small>
              )}
              <Button
                className={s.addModel}
                size="s"
                variant="outlined"
                disabled={fieldsDisabled}
                onClick={() => replace({ ...form, manual: '' })}
              >
                <IconPlusOutline16 />
                {tr('uiAddModel')}
              </Button>
            </>
          ) : (
            <fieldset disabled={fieldsDisabled} className={s.meta}>
              <div className={s.head}>
                <b>{tr('uiManualModels')}</b>
                {!!manualIds.length && (
                  <small>{tr('uiModelCountLabel', { count: manualIds.length })}</small>
                )}
                <button
                  className={s.link}
                  type="button"
                  aria-label={tr('uiCancelManualModels')}
                  onClick={() => replace({ ...form, manual: undefined })}
                >
                  <IconCloseOutline16 />
                </button>
              </div>
              <textarea
                autoFocus
                rows={3}
                value={manual}
                spellCheck={false}
                autoCapitalize="none"
                aria-label={tr('uiModelAliasID')}
                placeholder={tr('uiManualModelsPlaceholder')}
                onChange={(e) => {
                  setError('')
                  setForm({ ...form, manual: e.target.value })
                }}
              />
              <small>{tr(manualOnly ? 'uiManualOnlyHelp' : 'uiManualModelsHelp')}</small>
            </fieldset>
          )}
        </div>
        {preset ? (
          <details key={draft.providerId} className={s.providerAdvanced}>
            <summary>{tr('uiAdvancedSettings')}</summary>
            <fieldset disabled={fieldsDisabled} className={s.providerFields}>
              {fields}
              <small>
                {tr(proxy ? 'uiTheCurrentServiceForwards' : 'uiDirectBrowserAccessRequires')}
              </small>
            </fieldset>
          </details>
        ) : (
          !item.managed && (
            <small>
              {tr(proxy ? 'uiTheCurrentServiceForwards' : 'uiDirectBrowserAccessRequires')}
            </small>
          )
        )}
        {error && (
          <small ref={failure} role="alert">
            {error}
          </small>
        )}
        <div className={s.actions}>
          <Button
            size="s"
            variant="outlined"
            disabled={!!checking || !!editor || (!ready && !existing)}
            onClick={() => void submit('test')}
          >
            {tr(checking ? 'uiChecking' : 'uiTestConnection')}
          </Button>
          <Button
            size="s"
            variant="outlined"
            onClick={() => {
              cancelRequest()
              dismissDetection(owner)
              close()
            }}
          >
            {tr(job?.controller ? 'uiRunInBackground' : 'uiCancel')}
          </Button>
          <Button size="s" type="submit" disabled={!!checking || !!editor || !!idError}>
            {tr(custom ? 'uiCreateProvider' : 'uiSave')}
          </Button>
        </div>
      </form>
    </>
  )
}
