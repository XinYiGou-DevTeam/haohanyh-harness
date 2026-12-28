import { useLayoutEffect, useRef, useState } from 'react'
import {
  discover,
  imageModelFor,
  sortedModelIds,
  updateConnections,
} from '../../services/connections.js'
import { resolveModel } from '../../services/models/capabilities.js'
import {
  chatProtocolFor,
  formats,
  openAIEfforts,
  standardEfforts,
  type ThinkingFormat,
} from '../../services/models/detection.js'
import { protocols } from '../../services/models/registry.js'
import {
  saveProfile,
  scopedKey,
  useSettings,
  type Connection,
  type ModelCapabilityOverride as Caps,
  type ModelParameters,
  type ThinkingLevel,
} from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { ProtocolNote, useProtocolDetection } from './ProtocolDetection.js'
import { contextPresets, efforts, statuses, thinkingFormats, useCopy } from './providerCopy.js'
import s from './Providers.module.css'

export function ModelDetails({
  c,
  model,
  focusTools,
  inspect,
  close,
}: {
  c: Connection
  model: string
  focusTools: boolean
  inspect: (id: string, model: string) => void
  close: () => void
}) {
  const tr = useCopy(),
    key = scopedKey(c, model)
  const [route, setRoute] = useState<'' | 'openai' | 'responses' | 'anthropic'>(
    () => c.modelProtocols?.[model] ?? ''
  )
  const withRoute = (connection: Connection, selected = route) => {
    const modelProtocols = { ...connection.modelProtocols }
    if (selected) {
      return { ...connection, modelProtocols: { ...modelProtocols, [model]: selected } }
    }
    return {
      ...connection,
      modelProtocols: Object.fromEntries(
        Object.entries(modelProtocols).filter(([id]) => id !== model)
      ),
    }
  }
  const [params, setParams] = useState<Partial<ModelParameters>>(
    () => useSettings.getState().modelParameters[key] ?? {}
  )
  const [refreshing, setRefreshing] = useState(false),
    busy = refreshing || !!c.unlockProbe,
    [message, setMessage] = useState('')
  const preview = withRoute(c)
  const auto = resolveModel(preview, model)
  const [manual, setManual] = useState<Caps>(() => {
    const saved = useSettings.getState().modelOverrides[key] ?? {}
    // The workspace shortcut only prepares a draft. An explicit choice always wins.
    return focusTools && saved.supportsTools === undefined && auto.cap.supportsTools === undefined
      ? { ...saved, supportsTools: true }
      : saved
  })
  const current = resolveModel(preview, model, manual, params)
  const toolInput = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    if (focusTools && toolInput.current) {
      toolInput.current.focus({ preventScroll: true })
      toolInput.current.scrollIntoView({ block: 'center' })
    }
  }, [focusTools])
  const { limits, info, cap, image, levels, parameters, availableInput } = current
  const limitFields = [
    ['contextWindow', tr('uiContextLimit'), limits?.context],
    ['maxInputTokens', tr('uiInputLimit'), limits?.input],
    ['maxOutputTokens', tr('uiOutputLimit'), limits?.output],
  ] as const
  const presets = contextPresets(current.family)
  const fixedProtocol =
    auto.origin('thinkingProtocol') === 'recommended' ? undefined : auto.cap.thinkingProtocol
  const editableEfforts: ThinkingLevel[] =
    cap.thinkingProtocol === 'openai-effort'
      ? ['minimal', ...openAIEfforts]
      : ['minimal', ...standardEfforts, 'xhigh', 'max']
  const detection = useProtocolDetection(c)
  const unknown = tr('uiUnknown'),
    recommended = tr('uiRecommended'),
    custom = tr('uiCustom')
  const kind = image ? 'image' : 'chat'
  const sources = {
    official: tr('uiOfficial'),
    gateway: tr('uiGateway'),
    tested: tr('uiTested'),
    manual: custom,
    unknown,
    recommended,
  }
  const update = (next: Connection) =>
    updateConnections(useSettings.getState().connections.map((x) => (x === c ? next : x)))
  async function refresh() {
    setRefreshing(true)
    const next = await discover(c)
    update(next)
    setMessage(tr(statuses[next.status ?? 'network']) + ' ' + (next.error ?? ''))
    setRefreshing(false)
  }
  function save(reset = false) {
    const saveRoute = (selected: typeof route) => {
      if (manual.kind || selected !== (c.modelProtocols?.[model] ?? '')) {
        updateConnections(
          useSettings
            .getState()
            .connections.map((item) =>
              scopedKey(item, model) === key ? withRoute(item, selected) : item
            )
        )
      }
    }
    if (reset) {
      setManual({})
      setParams({})
      saveProfile(key, {}, {})
      setRoute('')
      saveRoute('')
      setMessage(tr('uiDefaultsRestored'))
      return false
    }
    if (
      !fixedProtocol &&
      cap.reasoningEffortValues?.some((level) => manual.reasoningEffortMap?.[level] === '')
    ) {
      setMessage(tr('uiFillInTheWire'))
      return false
    }
    if (
      !image &&
      limitFields.some(([k, , max]) => {
        const n = manual[k]
        return n !== undefined && (!Number.isSafeInteger(n) || n < 1 || n > (max ?? Infinity))
      })
    ) {
      setMessage(tr('uiUsePositiveIntegersWithin'))
      return false
    }
    if (
      !image &&
      (['maxOutputTokens', 'thinkingBudget'] as const).some(
        (k) =>
          (k !== 'thinkingBudget' || (current.thinking && cap.supportsThinkingBudget)) &&
          params[k] != null &&
          params[k] !== parameters[k]
      )
    ) {
      setMessage(tr('uiOutsideLimitsCheckThe'))
      return false
    }
    if (
      cap.supportsThinkingBudget &&
      current.thinking &&
      parameters.thinkingBudget >= parameters.maxOutputTokens
    ) {
      setMessage(tr('uiThinkingBudgetMustBe'))
      return false
    }
    saveProfile(key, manual, params)
    saveRoute(route)
    setMessage(tr('uiSaved'))
    return true
  }
  const numeric = (k: 'maxOutputTokens' | 'thinkingBudget', label: string) => (
    <label>
      {label}
      <input
        type="number"
        min={1}
        value={params[k] ?? parameters[k]}
        onChange={(e) => {
          setMessage('')
          setParams({ ...params, [k]: Number(e.target.value) })
        }}
      />
      <small>
        {params[k] != null
          ? custom
          : k === 'maxOutputTokens' && !cap.maxOutputTokens
            ? tr('uiDefaultBudget')
            : recommended}{' '}
        · {tr('uiEffective')} {parameters[k]}
      </small>
    </label>
  )
  return (
    <div className={s.modelDetails}>
      <div className={s.head}>
        <button className={s.link} onClick={close}>
          {tr('uiBack')}
        </button>
        <h3>{tr('uiModelDetails')}</h3>
        <Button
          size="s"
          variant="outlined"
          disabled={busy || !c.key || !!detection.progress}
          onClick={() => void refresh()}
        >
          {busy ? tr('uiRefreshing') : tr('uiRefreshCatalog')}
        </Button>
      </div>
      <select
        aria-label={tr('uiModelId')}
        disabled={!!detection.progress}
        title={model}
        value={model}
        onChange={(e) => inspect(c.id, e.target.value)}
      >
        {sortedModelIds(new Set([model, ...c.models])).map((id) => (
          <option key={id}>{id}</option>
        ))}
      </select>
      <div className={s.meta}>
        <b>{info?.name ?? model}</b>
        {info?.name && info.name !== model && <small>{model}</small>}
        <small>
          {c.name} · {current.family} · {image ? tr('uiImage') : tr('uiChat')} ·{' '}
          {image ? 'OpenAI Images' : protocols[current.protocol]}
        </small>
      </div>
      {detection.confirmation}
      {detection.feedback}
      <div className={s.head}>
        <ProtocolNote c={c} id={model} progress={detection.progress} full />
        {detection.control(busy || route !== (c.modelProtocols?.[model] ?? '') || current.image !== imageModelFor(c, model) ? [] : [model], true)}
      </div>
      {!image && (
        <>
          {c.protocol !== 'gemini' && (
            <label>
              {tr('workDetailsProtocol')}
              <select
                value={route}
                disabled={!!detection.progress}
                onChange={(e) => {
                  const nextRoute = e.target.value as typeof route
                  const nextProtocol = chatProtocolFor(withRoute(c, nextRoute), model)
                  if (manual.thinkingProtocol && manual.thinkingProtocol !== 'none' &&
                    !formats[nextProtocol].includes(manual.thinkingProtocol)) {
                    const next = { ...manual }
                    delete next.thinkingProtocol
                    delete next.supportsThinking
                    delete next.supportsThinkingBudget
                    delete next.reasoningEffortValues
                    delete next.reasoningEffortMap
                    delete next.thinkingLevels
                    setManual(next)
                    setParams({ ...params, thinkingLevel: 'auto', thinkingBudget: undefined })
                  }
                  setRoute(nextRoute)
                  setMessage('')
                }}
              >
                <option value="">{tr('uiAuto')}</option>
                {(['openai', 'responses', 'anthropic'] as const).map((p) => (
                  <option key={p} value={p}>
                    {protocols[p]}
                  </option>
                ))}
              </select>
              <small>{tr('workDetailsProtocolHint')}</small>
            </label>
          )}
          <div className={s.facts}>
            <span>{tr('uiBuiltInContextWindow')}</span>
            <b>{limits?.context ?? unknown}</b>
            <span>{tr('uiSeparateInputLimit')}</span>
            <b>{limits?.input ?? (limits?.context ? tr('uiBasedOnWindow') : unknown)}</b>
            <span>
              {limits?.reference ? tr('uiReferenceOutputLimit') : tr('uiBuiltInOutputLimit')}
            </span>
            <b title={limits?.id}>{limits?.output ?? unknown}</b>
            <span>{tr('uiAvailableInput')}</span>
            <b>{availableInput ?? unknown}</b>
            <span>{tr('uiOutputSettingSource')}</span>
            <b>
              {params.maxOutputTokens != null || manual.maxOutputTokens != null
                ? custom
                : limits?.reference
                  ? tr('uiLocalReference')
                  : limits?.output
                    ? tr('uiBuiltInModelSpecs')
                    : tr('uiDefaultBudget')}
            </b>
          </div>
          <small>{tr('uiLimitsComeFromThe')}</small>
          <div className={s.grid}>
            <label>
              {tr('uiContextBudget')}
              <select
                value={params.contextBudget ?? ''}
                onChange={(e) => {
                  setMessage('')
                  setParams({ ...params, contextBudget: Number(e.target.value) || undefined })
                }}
              >
                <option value="">{recommended}</option>
                {params.contextBudget != null &&
                  !presets.some((p) => p.tokens === params.contextBudget) && (
                    <option value={params.contextBudget} disabled>
                      {tr('uiPrevious')} · {params.contextBudget}
                    </option>
                  )}
                {presets.map(({ tokens, label }) => (
                  <option key={tokens} value={tokens}>
                    {label}
                  </option>
                ))}
              </select>
              <small>
                {tr('uiEffectiveInput')} · {parameters.contextBudget}
              </small>
            </label>
            <div>
              {numeric('maxOutputTokens', tr('uiMaxOutputTokens'))}
              {(params.maxOutputTokens != null || manual.maxOutputTokens != null) && (
                <button
                  type="button"
                  className={s.link}
                  onClick={() => {
                    const nextParams = { ...params },
                      nextManual = { ...manual }
                    delete nextParams.maxOutputTokens
                    delete nextManual.maxOutputTokens
                    setParams(nextParams)
                    setManual(nextManual)
                    setMessage('')
                  }}
                >
                  {tr('uiRestoreAutomaticOutput')}
                </button>
              )}
            </div>
            {levels.length > 1 && (
              <label>
                {cap.supportsThinkingBudget || levels.includes('on')
                  ? tr('uiThinking2')
                  : tr('uiReasoningEffort3')}
                <select
                  value={parameters.thinkingLevel}
                  onChange={(e) =>
                    setParams({ ...params, thinkingLevel: e.target.value as ThinkingLevel })
                  }
                >
                  {levels.map((level) => (
                    <option key={level} value={level}>
                      {tr(efforts[level])}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {cap.supportsThinkingBudget &&
              parameters.thinkingLevel === 'on' &&
              numeric('thinkingBudget', tr('uiThinkingBudget2'))}
          </div>
          {current.protocol === 'openai' && ['GPT', 'OpenAI o'].includes(current.family) && (
            <small>{tr('workDetailsChatHint')}</small>
          )}
          <small>
            {(
              [
                ['supportsVision', tr('uiVision')],
                ['supportsTools', tr('uiTools')],
                ['supportsStreaming', tr('uiStreaming')],
              ] as const
            ).map(([field, label]) => (
              <span key={field}>
                {label} · {show(cap[field])}
                {cap[field] !== undefined ? ' (' + sources[current.origin(field)] + ')' : ''}　
              </span>
            ))}
          </small>
        </>
      )}
      <details open={focusTools}>
        <summary>{tr('uiAdvancedSettings2')}</summary>
        <div className={s.stack}>
          <label>
            {tr('uiModelType')}
            <select
              value={kind}
              onChange={(e) => setManual({ ...manual, kind: e.target.value as 'image' | 'chat' })}
            >
              <option value="chat">{tr('uiChat')}</option>
              <option value="image">{tr('uiImage')}</option>
            </select>
          </label>
          {!image && (
            <>
              {current.protocol !== 'openai' && !cap.thinkingProtocol?.startsWith('deepseek-') && (
                <label>
                  {tr('workDetailsRequest')}
                  <select
                    value={String(manual.requestReasoningSummary ?? 'auto')}
                    onChange={(e) => {
                      const next = { ...manual }
                      if (e.target.value === 'auto') {
                        delete next.requestReasoningSummary
                      } else {
                        next.requestReasoningSummary = e.target.value === 'true'
                      }
                      setManual(next)
                    }}
                  >
                    <option value="auto">{tr('workDetailsDefaultRequest')}</option>
                    <option value="true">{tr('workDetailsAlwaysRequest')}</option>
                    <option value="false">{tr('workDetailsSkipRequest')}</option>
                  </select>
                  <small>{tr('workDetailsRequestHint')}</small>
                </label>
              )}
              <div className={s.grid}>
                {limitFields.map(([k, label, max]) => (
                  <label key={k}>
                    {label}
                    <input
                      type="number"
                      min={1}
                      value={manual[k] ?? ''}
                      placeholder={String(max ?? unknown)}
                      onChange={(e) => {
                        setMessage('')
                        setManual({
                          ...manual,
                          [k]: e.target.value ? Number(e.target.value) : undefined,
                        })
                      }}
                    />
                  </label>
                ))}
              </div>
              <div className={s.grid}>
                {current.protocol === 'openai' && (
                  <label>
                    {tr('uiOutputField')}
                    <select
                      disabled={!!auto.cap.outputTokenField}
                      value={cap.outputTokenField ?? 'max_tokens'}
                      onChange={(e) =>
                        setManual({
                          ...manual,
                          outputTokenField: e.target.value as Caps['outputTokenField'],
                        })
                      }
                    >
                      <option>max_tokens</option>
                      <option>max_completion_tokens</option>
                    </select>
                  </label>
                )}
                <label>
                  {tr('uiThinkingFormat3')}
                  <select
                    value={cap.thinkingProtocol ?? 'none'}
                    onChange={(e) => {
                      const f = e.target.value as ThinkingFormat
                      setManual({
                        ...manual,
                        thinkingProtocol: f,
                        supportsThinking: f !== 'none',
                        reasoningEffortValues:
                          f === auto.cap.thinkingProtocol
                            ? (auto.cap.reasoningEffortValues ?? [])
                            : f === 'openai-effort'
                              ? [...openAIEfforts]
                              : [],
                        reasoningEffortMap:
                          f === auto.cap.thinkingProtocol ? auto.cap.reasoningEffortMap : undefined,
                      })
                      setParams({ ...params, thinkingLevel: 'auto', thinkingBudget: undefined })
                    }}
                  >
                    <option value="none">{tr(thinkingFormats.none)}</option>
                    {(fixedProtocol ? [fixedProtocol] : formats[current.protocol])
                      .filter((f) => f !== 'none')
                      .map((f) => (
                        <option key={f} value={f}>
                          {tr(thinkingFormats[f])} · {f}
                        </option>
                      ))}
                  </select>
                </label>
              </div>
              {!fixedProtocol &&
                ['openai-effort', 'deepseek-effort', 'anthropic-adaptive'].includes(
                  cap.thinkingProtocol ?? ''
                ) && (
                  <div className={s.grid}>
                    {editableEfforts.map((l) => (
                      <label key={l} className={s.check}>
                        <input
                          type="checkbox"
                          checked={cap.reasoningEffortValues?.includes(l) ?? false}
                          onChange={(e) =>
                            setManual({
                              ...manual,
                              thinkingProtocol: cap.thinkingProtocol,
                              reasoningEffortValues: e.target.checked
                                ? [...(cap.reasoningEffortValues ?? []), l]
                                : cap.reasoningEffortValues?.filter((x) => x !== l),
                              reasoningEffortMap: { ...cap.reasoningEffortMap },
                            })
                          }
                        />
                        {tr(efforts[l])}
                      </label>
                    ))}
                  </div>
                )}
              {!fixedProtocol &&
              cap.reasoningEffortValues?.length &&
              cap.thinkingProtocol === 'openai-effort' ? (
                <div className={s.grid}>
                  {cap.reasoningEffortValues.map((level) => (
                    <label key={level}>
                      {tr(efforts[level])} · reasoning_effort
                      <input
                        value={cap.reasoningEffortMap?.[level] ?? level}
                        onChange={(e) =>
                          setManual({
                            ...manual,
                            thinkingProtocol: cap.thinkingProtocol,
                            reasoningEffortValues: cap.reasoningEffortValues,
                            reasoningEffortMap: {
                              ...cap.reasoningEffortMap,
                              [level]: e.target.value.trim(),
                            },
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
              ) : null}
              <div className={s.grid}>
                {(
                  [
                    ['supportsVision', tr('uiVision2')],
                    ['supportsTools', tr('uiTools2')],
                    ['supportsStreaming', tr('uiStreaming2')],
                    ['supportsSearch', tr('uiSearch')],
                    ['supportsDeepseekExtensions', tr('uiDeepSeekExtensions')],
                  ] as const
                ).map(([k, label]) =>
                  current.protocol !== 'anthropic' &&
                  (k === 'supportsSearch' || k === 'supportsDeepseekExtensions') ? null : (
                    <label
                      className={s.check}
                      key={k}
                      data-highlight={k === 'supportsTools' && focusTools ? '' : undefined}
                    >
                      <input
                        ref={k === 'supportsTools' ? toolInput : undefined}
                        type="checkbox"
                        disabled={auto.cap[k] === false}
                        checked={!!cap[k]}
                        onChange={(e) => {
                          setMessage('')
                          setManual({ ...manual, [k]: e.target.checked })
                        }}
                      />
                      {label}
                    </label>
                  )
                )}
              </div>
              {focusTools && !message && (
                <small className={s.toolHint}>
                  {tr(
                    auto.cap.supportsTools === false ? 'workspaceToolsBlocked' : 'workspaceToolsSaveHint',
                    { model }
                  )}
                </small>
              )}
              <small>{tr('uiOnlyEnableDocumentedFeatures')}</small>
            </>
          )}
        </div>
      </details>
      {message && <small role="status">{message}</small>}
      <div className={s.actions}>
        <Button size="s" variant="outlined" onClick={() => save(true)}>
          {tr('uiRestoreDefaults')}
        </Button>
        <Button size="s" onClick={() => save()}>
          {tr('uiSave')}
        </Button>
      </div>
    </div>
  )
  function show(value?: boolean) {
    return value == null ? unknown : value ? tr('uiYes') : tr('uiNo')
  }
}
