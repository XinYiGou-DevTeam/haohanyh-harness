import { useEffect, useRef, useState } from 'react'
import { useIsMobile } from '../../app/viewport.js'
import {
  addModelAlias,
  customBase,
  defaultModel,
  discover,
  enabledModels,
  keepNewerChecks,
  sortedModelIds,
  updateConnections,
} from '../../services/connections.js'
import { presets, protocols } from '../../services/models/registry.js'
import { dismissDetection, newProvider, useDetectionJob } from '../../services/models/detectionJobs.js'
import { useSettings, type ChatProtocol, type Connection } from '../../services/settings.js'
import { isDeploymentProxyBase } from '../../services/api/providerUrl.js'
import { Button } from '../base/Button.js'
import { ModelLabel } from '../base/ModelLabel.js'
import { ApiKeyInput } from './ApiKeyInput.js'
import { ModelSelection } from './ModelSelection.js'
import { BackgroundDetection } from './ProtocolDetection.js'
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
  const tr = useCopy(),
    customProxy = useSettings((state) => state.customProxy),
    deploymentProxy = useSettings((state) => state.deploymentProxy),
    existing = useSettings((state) => state.connections.some((c) => c.id === item.id))
  const owner = existing ? item.id : newProvider
  const job = useDetectionJob(owner)
  const editor = job?.editor
  const [draft, set] = useState(editor?.draft ?? item),
    [key, setKey] = useState(editor?.key ?? ''),
    [inputFocused, setInputFocused] = useState(false),
    [checking, setChecking] = useState<'auto' | 'manual'>(),
    [error, setError] = useState('')
  const deferUntilBlur = useIsMobile() || window.matchMedia('(pointer: coarse)').matches
  const waitForBlur = deferUntilBlur && inputFocused
  const busy = !!checking
  // 禁用 fieldset 会让正在输入的控件失焦，自动检测期间保持表单可编辑。
  const fieldsDisabled = checking === 'manual' || !!editor
  const deploymentProxyRoute = deploymentProxy && isDeploymentProxyBase(draft.baseUrl)
  const [preview, setPreview] = useState(editor?.preview)
  const [picking, setPicking] = useState(resume ? job?.draft : undefined)
  const active = useRef(true)
  const probeVersion = useRef(0)
  const probeTimer = useRef<ReturnType<typeof setTimeout>>()
  const autoProbeSignature = useRef(
    editor && job.draft ? [job.draft.baseUrl, job.draft.key, job.draft.protocol].join('\0') : ''
  )
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  useEffect(() => {
    if (item.managed || waitForBlur) {
      return
    }
    let baseUrl: string
    try {
      baseUrl = customBase(draft.baseUrl)
    } catch {
      return
    }
    const token = key.trim() || (baseUrl === item.baseUrl ? item.key : '')
    if (
      !token ||
      (baseUrl === item.baseUrl && token === item.key && draft.protocol === item.protocol)
    ) {
      return
    }
    const signature = `${baseUrl}\0${token}\0${draft.protocol}`
    if (signature === autoProbeSignature.current) {
      return
    }
    const timer = setTimeout(() => {
      probeTimer.current = undefined
      autoProbeSignature.current = signature
      const fillingKey =
        existing && !item.key && baseUrl === item.baseUrl && draft.protocol === item.protocol
      const changed =
        !fillingKey &&
        (token !== item.key || baseUrl !== item.baseUrl || draft.protocol !== item.protocol)
      const candidate: Connection = {
        ...(preview ??
          (changed
            ? {
                id: item.managed ? item.id : crypto.randomUUID(),
                models: [],
                providerId: draft.providerId,
                managed: item.managed,
                upstreamBaseUrl: item.upstreamBaseUrl,
                visionModels: item.visionModels,
                revision: item.revision,
              }
            : item)),
        baseUrl,
        name: draft.name.trim(),
        key: token,
        protocol: draft.protocol,
        // A manually entered key may differ from the one that was tested.
        ...(fillingKey && !preview ? { checks: undefined } : {}),
      }
      const version = ++probeVersion.current
      setChecking('auto')
      void discover(candidate).then((result) => {
        if (active.current && version === probeVersion.current) {
          setPreview(result)
          setChecking(undefined)
        }
      })
    }, 500)
    probeTimer.current = timer
    return () => {
      clearTimeout(timer)
      if (probeTimer.current === timer) {
        probeTimer.current = undefined
      }
    }
  }, [
    draft.baseUrl,
    draft.name,
    draft.providerId,
    draft.protocol,
    key,
    item,
    existing,
    preview,
    waitForBlur,
  ])
  const [alias, setAlias] = useState(editor?.alias ?? '')
  function resetPreview() {
    // 输入变化时立即作废旧请求，即使新值为空或仍在等待失焦。
    probeVersion.current++
    autoProbeSignature.current = ''
    setChecking(undefined)
    setPreview(undefined)
  }
  function change(patch: Partial<Connection>) {
    set({ ...draft, ...patch })
    if ('baseUrl' in patch || 'protocol' in patch) {
      resetPreview()
    }
    setError('')
  }
  async function submit(action: 'test' | 'select' | 'save') {
    if (editor) {
      setPicking(job.draft)
      return
    }
    if (probeTimer.current) {
      clearTimeout(probeTimer.current)
      probeTimer.current = undefined
    }
    probeVersion.current++
    setError('')
    try {
      const baseUrl = item.managed ? item.baseUrl : customBase(draft.baseUrl)
      const token = key.trim() || (baseUrl === item.baseUrl ? item.key : '')
      autoProbeSignature.current = `${baseUrl}\0${token}\0${draft.protocol}`
      if (
        (action === 'save' && !draft.name.trim()) ||
        !token ||
        (!item.managed && token === '@local')
      ) {
        throw new Error(
          tr('uiEnterANameAnd')
        )
      }
      const fillingKey =
        existing && !item.key && baseUrl === item.baseUrl && draft.protocol === item.protocol
      const changed =
        !fillingKey &&
        (token !== item.key || baseUrl !== item.baseUrl || draft.protocol !== item.protocol)
      setChecking('manual')
      // 修改名称、记住密钥或重新检测时，沿用本次编辑中已勾选的列表。
      const candidate: Connection = {
        ...(preview ??
          (changed
            ? {
                id: item.managed ? item.id : crypto.randomUUID(),
                models: [],
                providerId: draft.providerId,
                managed: item.managed,
                upstreamBaseUrl: item.upstreamBaseUrl,
                visionModels: item.visionModels,
                revision: item.revision,
              }
            : item)),
        baseUrl,
        name: draft.name.trim(),
        key: token,
        protocol: draft.protocol,
        ...(fillingKey && !preview ? { checks: undefined } : {}),
      }
      const connection =
        action === 'save' && preview
          ? { ...candidate, status: preview?.status, error: preview?.error }
          : await discover(candidate)
      if (!active.current) {
        return
      }
      if (action === 'select' && connection.status === 'ok') {
        setPicking(connection)
        return
      }
      setPreview(connection)
      if (
        action !== 'save' ||
        (existing && changed && connection.status !== 'ok' && !alias.trim())
      ) {
        return
      }
      const id = alias.trim()
      const next = id ? addModelAlias(connection, id) : connection
      const { connections, chatId, imageId } = useSettings.getState()
      const list = existing
        ? connections.map((c) => (c.id === item.id ? keepNewerChecks(next, c) : c))
        : [...connections, next]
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
      setChecking(undefined)
    }
  }
  const listed =
    preview ??
    (!key.trim() && draft.baseUrl === item.baseUrl && draft.protocol === item.protocol
      ? item
      : undefined)
  const models = listed && sortedModelIds(enabledModels(listed))
  return (
    <>
      {picking && (
        <ModelSelection
          connection={picking}
          editor={{ owner, draft, key, alias, preview }}
          onClose={() => setPicking(undefined)}
          onUpdate={(next) => {
            setPreview(next)
            setPicking(undefined)
          }}
        />
      )}
      <form
        className={s.panel}
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault()
          void submit('save')
        }}
      >
        <h3>
          {existing
            ? tr('uiEditConnection')
            : tr('uiAddModelProvider')}
        </h3>
        <fieldset
          disabled={fieldsDisabled}
          className={s.stack}
          onFocus={(event) => setInputFocused(event.target instanceof HTMLInputElement)}
          onBlur={() => setInputFocused(false)}
        >
          {!existing && (
            <label>
              {tr('uiProvider')}
              <select
                value={draft.providerId ?? ''}
                onChange={(e) => {
                  const preset = presets.find((p) => p[0] === e.target.value)
                  setKey('')
                  change({
                    name: preset?.[0] ?? '',
                    providerId: preset?.[0],
                    baseUrl: preset?.[1] ?? '',
                    protocol: preset?.[2] ?? 'openai',
                  })
                }}
              >
                <option value="">{tr('uiCustomModelAPI')}</option>
                {presets.map(([name]) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
          )}
          <div className={s.grid}>
            <label>
              {tr('uiConnectionName')}
              <input
                required
                disabled={item.managed}
                value={draft.name}
                onChange={(e) => change({ name: e.target.value })}
              />
            </label>
            <label>
              {tr('uiDefaultProtocol')}
              <select
                disabled={item.managed && item.protocol === 'gemini'}
                value={draft.protocol}
                onChange={(e) => change({ protocol: e.target.value as ChatProtocol })}
              >
                {Object.entries(protocols)
                  .filter(([p]) => !item.managed || p !== 'gemini' || item.protocol === 'gemini')
                  .filter(([p]) => !deploymentProxyRoute || p === 'openai' || p === 'responses')
                  .map(([p, name]) => (
                    <option key={p} value={p}>
                      {name}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          {item.managed && (
            <small>{tr('uiManagedLocallyEditThe')}</small>
          )}
          {!item.managed && (
            <>
              <label>
                Base URL
                <input
                  required
                  type="url"
                  value={draft.baseUrl}
                  placeholder="https://api.example.com/v1"
                  onChange={(e) => change({ baseUrl: e.target.value })}
                />
              </label>
              <small>
                {tr('uiAHostAloneDefaults')}
              </small>
              <small>
                {customProxy || deploymentProxyRoute
                  ? tr('uiTheCurrentServiceForwards')
                  : tr('uiDirectBrowserAccessRequires')}
              </small>
              <label>
                API Key
                <ApiKeyInput
                  value={key}
                  placeholder={
                    item.key
                      ? tr('uiLeaveBlankToKeep')
                      : tr('uiEnterYourKey')
                  }
                  onValueChange={(value) => {
                    setKey(value)
                    resetPreview()
                    setError('')
                  }}
                />
              </label>
              <small>
                {tr(deferUntilBlur ? 'uiCheckConnectionOnBlur' : 'uiTheModelCatalogAnd')}
              </small>
            </>
          )}
        </fieldset>
        <div className={s.head}>
          <span className={s.identity}>
            {tr('uiModelCatalog')}
            {listed && !!listed.models.length && (
              <small>
                {tr('uiSelected')} {models?.length} / {listed.models.length}
              </small>
            )}
          </span>
          <Button size="s" variant="outlined" disabled={busy} onClick={() => void submit('select')}>
            {tr('uiFetchAvailableModels')}
          </Button>
        </div>
        {job?.draft && !picking && (
          <BackgroundDetection job={job} reopen={() => setPicking(job.draft)} />
        )}
        <fieldset disabled={fieldsDisabled} className={s.stack}>
          {!!models?.length && (
            <div className={s.preview}>
              {models.map((id) => (
                <ModelLabel
                  key={id}
                  id={id}
                  title={id}
                  name={listed?.catalog?.find((item) => item.id === id)?.name}
                  provider={listed?.catalog?.find((item) => item.id === id)?.ownedBy ?? listed?.name}
                />
              ))}
            </div>
          )}
          <details>
            <summary>{tr('uiAddAliasManually')}</summary>
            <label>
              {tr('uiModelAliasID')}
              <input
                value={alias}
                placeholder={tr('uiModelId')}
                onChange={(e) => setAlias(e.target.value)}
              />
            </label>
          </details>
        </fieldset>
        {preview && (
          <small role="status">
            {tr(statuses[preview.status ?? 'unconfigured'])} ·{' '}
            {tr('uiModelCountLabel', { count: preview.models.length })} {preview.error}
          </small>
        )}
        {preview?.error && existing && !alias.trim() && (
          <small>
            {tr('uiPreviousSettingsRetainedOn')}
          </small>
        )}
        {error && <small role="alert">{error}</small>}
        <div className={s.actions}>
          <Button
            size="s"
            variant="outlined"
            disabled={busy || !!editor}
            onClick={() => void submit('test')}
          >
            {busy ? tr('uiChecking') : tr('uiTestConnection')}
          </Button>
          <Button
            size="s"
            variant="outlined"
            onClick={() => {
              active.current = false
              dismissDetection(owner)
              close()
            }}
          >
            {job?.controller ? tr('uiRunInBackground') : tr('uiCancel')}
          </Button>
          <Button size="s" type="submit" disabled={busy || !!editor}>
            {tr('uiSave')}
          </Button>
        </div>
      </form>
    </>
  )
}
