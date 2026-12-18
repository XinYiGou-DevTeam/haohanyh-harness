import { useState } from 'react'
import {
  discover,
  applyDetection,
  imageModelFor,
  sortedModelIds,
  updateConnections,
} from '../../services/connections.js'
import { resolveModel } from '../../services/models/capabilities.js'
import { formats, type ThinkingFormat } from '../../services/models/detection.js'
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
  inspect,
  close,
}: {
  c: Connection
  model: string
  inspect: (id: string, model: string) => void
  close: () => void
}) {
  const tr = useCopy(),
    key = scopedKey(c, model)
  const [manual, setManual] = useState<Caps>(() => useSettings.getState().modelOverrides[key] ?? {})
  const [params, setParams] = useState<Partial<ModelParameters>>(
    () => useSettings.getState().modelParameters[key] ?? {}
  )
  const [refreshing, setRefreshing] = useState(false),
    busy = refreshing || !!c.unlockProbe,
    [message, setMessage] = useState('')
  const current = resolveModel(c, model, manual, params),
    auto = resolveModel(c, model)
  const { limits, info, cap, image, levels, parameters, availableInput } = current
  const limitFields = [
    ['contextWindow', tr('自定义上下文上限', 'Context limit'), limits?.context],
    ['maxInputTokens', tr('自定义输入上限', 'Input limit'), limits?.input],
    ['maxOutputTokens', tr('自定义输出上限', 'Output limit'), limits?.output],
  ] as const
  const presets = contextPresets(current.family)
  const fixedProtocol =
    auto.origin('thinkingProtocol') === 'recommended' ? undefined : auto.cap.thinkingProtocol
  const detection = useProtocolDetection(c, (results) => applyDetection(c, results))
  const unknown = tr('未知', 'Unknown'),
    recommended = tr('自动推荐', 'Recommended'),
    custom = tr('用户自定义', 'Custom')
  const kind = image ? 'image' : 'chat'
  const sources = {
    official: tr('官方资料', 'Official'),
    gateway: tr('网关声明', 'Gateway'),
    tested: tr('实测', 'Tested'),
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
    setMessage(tr(...statuses[next.status ?? 'network']) + ' ' + (next.error ?? ''))
    setRefreshing(false)
  }
  function save(reset = false) {
    if (reset) {
      setManual({})
      setParams({})
      saveProfile(key, {}, {})
      if (manual.kind) {
        updateConnections(useSettings.getState().connections)
      }
      setMessage(tr('已恢复自动推荐', 'Defaults restored'))
      return false
    }
    if (
      !fixedProtocol &&
      cap.reasoningEffortValues?.some((level) => manual.reasoningEffortMap?.[level] === '')
    ) {
      setMessage(tr('请填写已启用档位的请求值。', 'Fill in the wire values for enabled levels.'))
      return false
    }
    if (
      !image &&
      limitFields.some(([k, , max]) => {
        const n = manual[k]
        return n !== undefined && (!Number.isSafeInteger(n) || n < 1 || n > (max ?? Infinity))
      })
    ) {
      setMessage(
        tr(
          '自定义上限需为正整数，且不能超过已知限制。',
          'Use positive integers within the known limits.'
        )
      )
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
      setMessage(
        tr(
          '参数超过允许范围，请按下方有效预算调整。',
          'Outside limits. Check the effective budgets below.'
        )
      )
      return false
    }
    if (
      cap.supportsThinkingBudget &&
      current.thinking &&
      parameters.thinkingBudget >= parameters.maxOutputTokens
    ) {
      setMessage(tr('思考预算必须小于最大输出。', 'Thinking budget must be below output.'))
      return false
    }
    saveProfile(key, manual, params)
    if (manual.kind) {
      updateConnections(useSettings.getState().connections)
    }
    setMessage(tr('已保存', 'Saved'))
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
            ? tr('默认预算', 'Default budget')
            : recommended}{' '}
        · {tr('有效', 'Effective')} {parameters[k]}
      </small>
    </label>
  )
  return (
    <div className={s.stack}>
      <div className={s.head}>
        <button className={s.link} onClick={close}>
          {tr('‹ 返回', '‹ Back')}
        </button>
        <h3>{tr('模型详情', 'Model details')}</h3>
        <Button
          size="s"
          variant="outlined"
          disabled={busy || !c.key || !!detection.progress}
          onClick={() => void refresh()}
        >
          {busy ? tr('刷新中…', 'Refreshing…') : tr('刷新目录', 'Refresh catalog')}
        </Button>
      </div>
      <select
        aria-label="Model ID"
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
          {c.name} · {current.family} · {image ? tr('生图', 'Image') : tr('对话', 'Chat')} ·{' '}
          {image ? 'OpenAI Images' : protocols[current.protocol]}
        </small>
      </div>
      {detection.confirmation}
      {detection.feedback}
      <div className={s.head}>
        <ProtocolNote c={c} id={model} progress={detection.progress} full />
        {detection.control(busy || current.image !== imageModelFor(c, model) ? [] : [model], true)}
      </div>
      {!image && (
        <>
          <div className={s.facts}>
            <span>{tr('内置上下文窗口', 'Built-in context window')}</span>
            <b>{limits?.context ?? unknown}</b>
            <span>{tr('独立输入上限', 'Separate input limit')}</span>
            <b>
              {limits?.input ?? (limits?.context ? tr('按窗口计算', 'Based on window') : unknown)}
            </b>
            <span>
              {limits?.reference
                ? tr('内置参考输出上限', 'Reference output limit')
                : tr('内置输出上限', 'Built-in output limit')}
            </span>
            <b title={limits?.id}>{limits?.output ?? unknown}</b>
            <span>{tr('当前可用输入', 'Available input')}</span>
            <b>{availableInput ?? unknown}</b>
            <span>{tr('输出设置来源', 'Output setting source')}</span>
            <b>
              {params.maxOutputTokens != null || manual.maxOutputTokens != null
                ? custom
                : limits?.reference
                  ? tr('本地参考表', 'Local reference')
                  : limits?.output
                    ? tr('内置型号规格', 'Built-in model specs')
                    : tr('默认预算', 'Default budget')}
            </b>
          </div>
          <small>
            {tr(
              '长度按本地模型表匹配。已知窗口会预留本次输出和 5% 余量，实际输入还受所选预算限制。',
              'Limits come from the local model table. A known window reserves the output and a 5% margin. Your input budget also applies.'
            )}
          </small>
          <div className={s.grid}>
            <label>
              {tr('上下文预算', 'Context budget')}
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
                      {tr('原设置', 'Previous')} · {params.contextBudget}
                    </option>
                  )}
                {presets.map(({ tokens, label }) => (
                  <option key={tokens} value={tokens}>
                    {label}
                  </option>
                ))}
              </select>
              <small>
                {tr('有效输入', 'Effective input')} · {parameters.contextBudget}
              </small>
            </label>
            <div>
              {numeric('maxOutputTokens', tr('最大输出 Token', 'Max output tokens'))}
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
                  {tr('恢复自动输出', 'Restore automatic output')}
                </button>
              )}
            </div>
            {levels.length > 1 && (
              <label>
                {cap.supportsThinkingBudget || levels.includes('on')
                  ? tr('思考模式', 'Thinking')
                  : tr('思考强度', 'Reasoning effort')}
                <select
                  value={parameters.thinkingLevel}
                  onChange={(e) =>
                    setParams({ ...params, thinkingLevel: e.target.value as ThinkingLevel })
                  }
                >
                  {levels.map((level) => (
                    <option key={level} value={level}>
                      {tr(...efforts[level])}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {cap.supportsThinkingBudget &&
              parameters.thinkingLevel === 'on' &&
              numeric('thinkingBudget', tr('思考预算', 'Thinking budget'))}
          </div>
          <small>
            {(
              [
                ['supportsVision', tr('视觉', 'Vision')],
                ['supportsTools', tr('工具', 'Tools')],
                ['supportsStreaming', tr('流式', 'Streaming')],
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
      <details>
        <summary>{tr('高级配置', 'Advanced settings')}</summary>
        <div className={s.stack}>
          <label>
            {tr('模型类型', 'Model type')}
            <select
              value={kind}
              onChange={(e) => setManual({ ...manual, kind: e.target.value as 'image' | 'chat' })}
            >
              <option value="chat">{tr('对话', 'Chat')}</option>
              <option value="image">{tr('生图', 'Image')}</option>
            </select>
          </label>
          {!image && (
            <>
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
                    {tr('输出字段', 'Output field')}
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
                  {tr('思考协议', 'Thinking format')}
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
                            : [],
                        reasoningEffortMap:
                          f === auto.cap.thinkingProtocol ? auto.cap.reasoningEffortMap : undefined,
                      })
                      setParams({ ...params, thinkingLevel: 'auto', thinkingBudget: undefined })
                    }}
                  >
                    <option value="none">{tr(...thinkingFormats.none)}</option>
                    {(fixedProtocol ? [fixedProtocol] : formats[current.protocol])
                      .filter((f) => f !== 'none')
                      .map((f) => (
                        <option key={f} value={f}>
                          {tr(...thinkingFormats[f])} · {f}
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
                    {(['minimal', 'low', 'medium', 'high', 'ultra', 'max'] as const).map((l) => (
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
                              reasoningEffortMap: {
                                ultra: 'xhigh',
                                max: 'max',
                                ...manual.reasoningEffortMap,
                              },
                            })
                          }
                        />
                        {tr(...efforts[l])}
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
                      {tr(...efforts[level])} · reasoning_effort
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
                    ['supportsVision', tr('视觉输入', 'Vision')],
                    ['supportsTools', tr('工具调用', 'Tools')],
                    ['supportsStreaming', tr('流式输出', 'Streaming')],
                    ['supportsSearch', tr('搜索', 'Search')],
                    ['supportsDeepseekExtensions', tr('DeepSeek 扩展', 'DeepSeek extensions')],
                  ] as const
                ).map(([k, label]) =>
                  current.protocol !== 'anthropic' &&
                  (k === 'supportsSearch' || k === 'supportsDeepseekExtensions') ? null : (
                    <label className={s.check} key={k}>
                      <input
                        type="checkbox"
                        disabled={auto.cap[k] === false}
                        checked={!!cap[k]}
                        onChange={(e) => setManual({ ...manual, [k]: e.target.checked })}
                      />
                      {label}
                    </label>
                  )
                )}
              </div>
              <small>
                {tr(
                  '请仅声明网关已支持的能力。关闭流式输出会阻止当前模型发起请求。',
                  'Only enable documented features. Disabling streaming blocks requests for this model.'
                )}
              </small>
            </>
          )}
        </div>
      </details>
      {message && <small role="status">{message}</small>}
      <div className={s.actions}>
        <Button size="s" variant="outlined" onClick={() => save(true)}>
          {tr('恢复自动推荐', 'Restore defaults')}
        </Button>
        <Button size="s" onClick={() => save()}>
          {tr('保存', 'Save')}
        </Button>
      </div>
    </div>
  )
  function show(value?: boolean) {
    return value == null ? unknown : value ? tr('支持', 'Yes') : tr('不支持', 'No')
  }
}
