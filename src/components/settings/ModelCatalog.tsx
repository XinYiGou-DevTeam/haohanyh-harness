import { useEffect, useRef, useState } from 'react'
import {
  applyDetection,
  enabledModels,
  sortedModelIds,
  updateConnections,
} from '../../services/connections.js'
import { resolveModel } from '../../services/models/capabilities.js'
import { formats, type ThinkingFormat } from '../../services/models/detection.js'
import { modelMatcher } from '../../services/models/registry.js'
import {
  saveProfile,
  scopedKey,
  useSettings,
  type Connection,
  type ModelParameters,
  type ThinkingLevel,
} from '../../services/settings.js'
import { ModelLabel } from '../base/ModelLabel.js'
import { ProtocolNote, useProtocolDetection } from './ProtocolDetection.js'
import { contextPresets, efforts, thinkingFormats, useCopy } from './providerCopy.js'
import s from './Providers.module.css'

function TokenInput({
  value,
  max,
  min,
  label,
  onSave,
}: {
  value: number
  max: number
  min: number
  label: string
  onSave: (value: number) => void
}) {
  const [draft, setDraft] = useState<string>()
  return (
    <input
      type="number"
      aria-label={label}
      title={label}
      min={min}
      max={max}
      value={draft ?? value}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onBlur={() => {
        if (draft && Number.isSafeInteger(Number(draft))) {
          onSave(Math.max(min, Math.min(max, Number(draft))))
        }
        setDraft(undefined)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur()
        }
        if (e.key === 'Escape') {
          e.stopPropagation()
          setDraft(undefined)
        }
      }}
    />
  )
}

function ContextWindow({
  id,
  family,
  target,
  effective,
  onChange,
}: {
  id: string
  family: string
  target?: number
  effective: number
  onChange: (tokens: number) => void
}) {
  const tr = useCopy()
  const presets = contextPresets(family)
  // Keep the selected tier stable when the local model limits reduce usable input.
  // Show existing custom budgets at the nearest stop without rewriting them.
  const value = target ?? effective
  const index = presets.reduce(
    (best, preset, i) =>
      Math.abs(preset.tokens - value) < Math.abs(presets[best].tokens - value) ? i : best,
    0
  )
  const label = tr('上下文窗口', 'Context window')
  const hint = tr(
    `当前可用输入 ${effective} Token，已计入模型限制、输出预留和安全余量。`,
    `Effective input: ${effective} tokens after model limits, output and safety margin.`
  )
  return (
    <div className={s.window} title={hint}>
      <span>{label}</span>
      <input
        type="range"
        min={0}
        max={presets.length - 1}
        step={1}
        value={index}
        aria-label={label + ' ' + id}
        aria-valuetext={presets[index].label}
        style={{ backgroundSize: (100 * index) / (presets.length - 1) + '% 100%' }}
        onChange={(e) => onChange(presets[e.currentTarget.valueAsNumber].tokens)}
      />
      <div>
        {presets.map(({ tokens, label }, i) => (
          <button
            type="button"
            key={tokens}
            aria-pressed={i === index}
            onClick={() => onChange(tokens)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}

function Switch({
  label,
  on,
  change,
  hint,
  disabled,
  caption,
}: {
  label: string
  on: boolean
  change: (value: boolean) => void
  hint?: string
  disabled?: boolean
  caption: string
}) {
  return (
    <label className={s.toggle} title={hint ?? label}>
      <span>{caption}</span>
      <input
        type="checkbox"
        role="switch"
        checked={on}
        aria-label={label}
        disabled={disabled}
        onChange={(e) => change(e.currentTarget.checked)}
      />
    </label>
  )
}

function Parameters({
  c,
  id,
  visible,
  show,
}: {
  c: Connection
  id: string
  visible: boolean
  show: (value: boolean) => void
}) {
  const tr = useCopy(),
    key = scopedKey(c, id)
  const manual = useSettings((state) => state.modelOverrides[key])
  const params = useSettings((state) => state.modelParameters[key])
  const [unsaved, setUnsaved] = useState(false)
  const current = resolveModel(c, id, manual, params)
  const { cap, levels, parameters, thinking, image, protocol } = current
  const { contextBudget, maxOutputTokens, thinkingBudget, thinkingLevel } = parameters
  const onLevel = levels.includes('medium')
    ? 'medium'
    : levels.find((v) => v !== 'auto' && v !== 'none')
  const offLevel = levels.includes('none') ? 'none' : 'auto'
  const minThink = cap.thinkingProtocol === 'anthropic-budget' ? 1024 : 1
  const maxThink = Math.min(
    maxOutputTokens - 1,
    cap.thinkingProtocol === 'gemini-budget' ? 24576 : Infinity
  )
  const invalid = !!cap.supportsThinkingBudget && maxThink < minThink
  const remember = useRef<ThinkingLevel>()
  const save = (change: Partial<ModelParameters>) => {
    if (thinking) {
      remember.current = thinkingLevel
    }
    setUnsaved(!saveProfile(key, manual ?? {}, { ...params, ...change }))
  }
  function setFormat(format: ThinkingFormat | 'reset') {
    if (format === 'reset') {
      const next = { ...manual }
      delete next.supportsThinking
      delete next.thinkingProtocol
      delete next.reasoningEffortValues
      delete next.reasoningEffortMap
      setUnsaved(!saveProfile(key, next, { ...params, thinkingLevel: 'auto' }))
      return
    }
    const effort = format.endsWith('-effort') || format === 'anthropic-adaptive'
    setUnsaved(
      !saveProfile(
        key,
        {
          ...manual,
          supportsThinking: true,
          thinkingProtocol: format,
          reasoningEffortValues: effort
            ? (current.gateway.reasoningEffortValues ?? ['low', 'medium', 'high'])
            : undefined,
          reasoningEffortMap: undefined,
        },
        { ...params, thinkingLevel: 'auto' }
      )
    )
  }
  const configure = !image && !onLevel && cap.supportsThinking !== false && !cap.thinkingProtocol
  const manualFormat =
    !!manual?.thinkingProtocol &&
    !current.gateway.thinkingProtocol &&
    !(current.direct && current.entry?.cap.thinkingProtocol)
  const formatChoices = (
    <optgroup label={tr('思考选项', 'Thinking format')}>
      {manualFormat && <option value="reset">{tr('恢复自动识别', 'Reset format')}</option>}
      {formats[protocol].map((v) => (
        <option value={v} key={v} disabled={manual?.thinkingProtocol === v}>
          {tr(...thinkingFormats[v])}
        </option>
      ))}
    </optgroup>
  )
  const thinkingHint = invalid
    ? tr('请先在高级设置中增加最大输出', 'Increase output in advanced settings')
    : offLevel === 'auto'
      ? tr('关闭后沿用提供商默认值', 'Off uses the provider default')
      : undefined
  const toggle = (
    <Switch
      caption={tr('显示', 'Show')}
      label={tr('显示 ', 'Show ') + id}
      on={visible}
      change={show}
    />
  )
  return (
    <>
      {image ? (
        <span className={s.kind}>{tr('图片生成', 'Image generation')}</span>
      ) : (
        <>
          {onLevel ? (
            <Switch
              caption={tr('思考', 'Think')}
              label={tr('思考 ', 'Thinking ') + id}
              on={thinking}
              disabled={invalid}
              hint={thinkingHint}
              change={(on) =>
                save({
                  thinkingLevel: on
                    ? remember.current && levels.includes(remember.current)
                      ? remember.current
                      : onLevel
                    : offLevel,
                })
              }
            />
          ) : (
            <span className={s.na}>—</span>
          )}
          <div className={s.effort} title={thinkingHint}>
            {onLevel ? (
              cap.supportsThinkingBudget && thinking && !invalid ? (
                <TokenInput
                  min={minThink}
                  max={maxThink}
                  label={tr('思考预算 ', 'Thinking budget ') + id}
                  value={thinkingBudget}
                  onSave={(thinkingBudget) => save({ thinkingBudget })}
                />
              ) : (
                <select
                  aria-label={tr('思考强度 ', 'Reasoning effort ') + id}
                  value={thinkingLevel}
                  disabled={invalid}
                  onChange={(e) => {
                    const value = e.currentTarget.value
                    if (value === 'reset' || formats[protocol].includes(value as ThinkingFormat)) {
                      setFormat(value as ThinkingFormat | 'reset')
                    } else {
                      save({ thinkingLevel: value as ThinkingLevel })
                    }
                  }}
                >
                  {levels.map((v) => (
                    <option value={v} key={v}>
                      {tr(...efforts[v])}
                    </option>
                  ))}
                  {manualFormat && formatChoices}
                </select>
              )
            ) : configure || manualFormat ? (
              <select
                aria-label={tr('思考协议 ', 'Thinking format ') + id}
                value=""
                title={tr('仅选择网关已支持的思考协议', 'Choose a supported thinking format')}
                onChange={(e) => setFormat(e.currentTarget.value as ThinkingFormat)}
              >
                <option value="" disabled>
                  {tr('配置', 'Set up')}
                </option>
                {formatChoices}
              </select>
            ) : cap.thinkingProtocol === 'automatic' ? (
              tr('自动', 'Auto')
            ) : (
              '—'
            )}
          </div>
        </>
      )}
      {toggle}
      {image ? (
        <span className={s.na}>—</span>
      ) : (
        <ContextWindow
          id={id}
          family={current.family}
          target={params?.contextBudget}
          effective={contextBudget}
          onChange={(contextBudget) => save({ contextBudget })}
        />
      )}
      {unsaved && (
        <small className={s.unsaved} role="alert">
          {tr(
            '存储不可用，本次修改仅当前页面有效',
            'Storage unavailable. Changes apply to this page only.'
          )}
        </small>
      )}
    </>
  )
}

export function ModelCatalog({
  c,
  inspect,
  busy,
  onDetecting,
}: {
  c: Connection
  inspect: (id: string) => void
  busy: boolean
  onDetecting: (value: boolean) => void
}) {
  const tr = useCopy()
  const [query, setQuery] = useState('')
  const matches = modelMatcher(query)
  const names = new Map(c.catalog?.map((m) => [m.id, m.name]))
  const ids = sortedModelIds(c.models.filter((id) => matches(id) || matches(names.get(id) ?? '')))
  const enabled = new Set(enabledModels(c))
  const detection = useProtocolDetection(c, (results) => applyDetection(c, results))
  const running = !!detection.progress
  useEffect(() => {
    onDetecting(running)
    return () => onDetecting(false)
  }, [running, onDetecting])
  function show(id: string, value: boolean) {
    if (value) {
      enabled.add(id)
    } else {
      enabled.delete(id)
    }
    updateConnections(
      useSettings
        .getState()
        .connections.map((item) =>
          item === c ? { ...c, enabledModels: c.models.filter((id) => enabled.has(id)) } : item
        )
    )
  }
  const search = tr('搜索模型', 'Search models')
  return (
    <>
      {detection.confirmation}
      {detection.feedback}
      <div className={s.filter}>
        <input
          type="search"
          aria-label={search}
          placeholder={search}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {detection.control(busy ? [] : ids)}
      </div>
      <div className={s.catalog}>
        <div className={s.columns}>
          <span>{tr('模型', 'Model')}</span>
          <span>{tr('思考', 'Think')}</span>
          <span>{tr('强度 / 预算', 'Effort')}</span>
          <span>{tr('显示', 'Show')}</span>
          <span>{tr('上下文窗口', 'Context window')}</span>
          <span>{tr('协议 / 备注', 'Protocol')}</span>
        </div>
        {ids.map((id) => (
          <div className={s.modelRow} key={id} data-model={id}>
            <button
              className={s.modelName}
              disabled={running}
              type="button"
              title={id}
              aria-label={id + ' · ' + tr('高级设置', 'Advanced settings')}
              onClick={() => inspect(id)}
            >
              <ModelLabel
                id={id}
                name={c.catalog?.find((item) => item.id === id)?.name}
                provider={c.catalog?.find((item) => item.id === id)?.ownedBy ?? c.name}
              />
              <i aria-hidden="true">›</i>
            </button>
            <Parameters c={c} id={id} visible={enabled.has(id)} show={(value) => show(id, value)} />
            <button
              className={s.protocol}
              type="button"
              disabled={busy || !c.key || !!detection.progress}
              aria-label={tr('检测协议 ', 'Check protocol ') + id}
              onClick={() => detection.request([id], true)}
            >
              <ProtocolNote c={c} id={id} progress={detection.progress} />
            </button>
          </div>
        ))}
        {!ids.length && (
          <small className={s.empty}>{tr('没有匹配的模型', 'No matching models')}</small>
        )}
      </div>
    </>
  )
}
