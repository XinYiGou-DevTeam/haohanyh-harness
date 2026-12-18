import { useEffect, useRef, useState } from 'react'
import { imageModelFor } from '../../services/connections.js'
import {
  detectBatch,
  pendingDetectionPlan,
  type DetectionPlan,
  type DetectionProgress,
} from '../../services/models/protocolBatch.js'
import { hasSuccessfulCheck } from '../../services/models/detection.js'
import { protocols } from '../../services/models/registry.js'
import {
  detectionConcurrency,
  MAX_DETECTION_CONCURRENCY,
  saveDetectionConcurrency,
  type Connection,
  type ModelCheck,
  type ModelProtocol,
} from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { statuses, useCopy } from './providerCopy.js'
import s from './Providers.module.css'

const names = { ...protocols, images: 'OpenAI Images' }
const shortNames: Record<ModelProtocol, string> = {
  openai: 'Chat Completions',
  responses: 'Responses',
  anthropic: 'Anthropic',
  images: 'Images',
  gemini: 'Gemini',
}

export function ProtocolNote({
  c,
  id,
  progress,
  full = false,
}: {
  c: Connection
  id: string
  progress?: DetectionProgress
  full?: boolean
}) {
  const tr = useCopy()
  const active = progress?.active.get(id)
  if (active) {
    return <span className={s.checking}>{shortNames[active]}…</span>
  }
  const image = imageModelFor(c, id)
  const checks =
    c.checks?.filter((m) => m.id === id && m.protocol && (m.protocol === 'images') === image) ?? []
  const ok = checks.find((m) => m.status === 'ok')
  const failure =
    checks.find((m) => m.status === 'limited' || m.httpStatus === 402) ??
    checks.find((m) => m.status !== 'unavailable') ??
    checks[0]
  const explain = (check: ModelCheck) =>
    [names[check.protocol ?? c.protocol], check.httpStatus, describe(check)]
      .filter(Boolean)
      .join(' · ')
  function describe(check: ModelCheck) {
    if (check.streamingDisabled) {
      return tr('流式输出未启用', 'Streaming disabled')
    }
    // Earlier builds stored 402 as "unavailable". Keep existing records readable.
    if (check.httpStatus === 402 || check.status === 'billing') {
      switch (check.billingIssue) {
        case 'balance':
          return tr('余额不足', 'Insufficient balance')
        case 'quota':
          return tr('额度不足', 'Insufficient quota')
        case 'subscription':
          return tr('请检查套餐', 'Check subscription')
        default:
          return tr(...statuses.billing)
      }
    }
    if (check.status === 'unavailable' && !check.httpStatus) {
      return image ? tr('未返回图片', 'No image') : tr('未收到有效回复', 'No valid reply')
    }
    return tr(...statuses[check.status])
  }
  const note = checks.map(explain).join('\n')
  if (full && checks.length) {
    return (
      <div className={s.meta}>
        {checks.map((m) => (
          <small key={m.protocol} className={m.status === 'ok' ? s.pass : s.failure}>
            {m.status === 'ok' && '✓ '}
            {explain(m)} · {new Date(m.time).toLocaleString()}
          </small>
        ))}
      </div>
    )
  }
  if (ok?.protocol) {
    return (
      <span className={s.pass} title={note}>
        ✓ {shortNames[ok.protocol]}
      </span>
    )
  }
  if (failure) {
    return (
      <span className={s.failure} title={note}>
        {failure.httpStatus && failure.httpStatus + ' · '}
        {describe(failure)}
      </span>
    )
  }
  const declared = c.catalog
    ?.find((m) => m.id === id)
    ?.protocols?.filter((p) => (p === 'images') === image)
  const hint = declared?.length ? declared.map((p) => names[p]).join(' / ') : ''
  return (
    <span className={s.note} title={hint || undefined}>
      {declared?.length
        ? (full ? hint : shortNames[declared[0]]) + ' · '
        : image
          ? 'Images · '
          : ''}
      {tr('待验证', 'Untested')}
    </span>
  )
}

export function useProtocolDetection(c: Connection, onResult: (checks: ModelCheck[]) => void) {
  const tr = useCopy()
  const [plan, setPlan] = useState<DetectionPlan>()
  const [concurrency, setConcurrency] = useState(4)
  const [includeImages, setIncludeImages] = useState(false)
  const [progress, setProgress] = useState<DetectionProgress>()
  const [summary, setSummary] = useState('')
  const [error, setError] = useState('')
  const controller = useRef<AbortController>()
  useEffect(() => () => controller.current?.abort(), [])
  function request(ids: string[], retest = false) {
    if (!c.key || controller.current || !ids.length) {
      return
    }
    const chat: string[] = [],
      image: string[] = []
    for (const id of new Set(ids)) {
      const group = imageModelFor(c, id) ? image : chat
      group.push(id)
    }
    const requested = { chat, image }
    const pending = retest ? requested : pendingDetectionPlan(c, requested)
    if (!pending.chat.length && !pending.image.length) {
      return
    }
    setIncludeImages(!pending.chat.length)
    setConcurrency(detectionConcurrency(c.id))
    setPlan({ ...pending, retest })
  }
  async function run() {
    if (controller.current || !plan) {
      return
    }
    setPlan(undefined)
    setError('')
    setSummary('')
    if (plan.chat.length > 1) {
      saveDetectionConcurrency(c.id, concurrency)
    }
    const job = new AbortController()
    controller.current = job
    try {
      const { blocked, completed, passed, total } = await detectBatch(
        c,
        { ...plan, image: includeImages ? plan.image : [] },
        { concurrency, signal: job.signal, onResult, onProgress: setProgress }
      )
      if (blocked === 'billing') {
        setError(
          tr(
            '提供商返回 402，无法确认协议。请检查该连接的账户余额、密钥额度和套餐。已停止检测，未完成的模型保持原设置。',
            'The provider returned 402. Protocol unverified. Check the account balance, key quota and plan. Detection stopped. Unfinished models are unchanged.'
          )
        )
      } else if (blocked === 'limited') {
        setError(
          tr(
            '提供商限流，已停止检测。未完成的模型保持原设置。请稍后降低并发数再试。',
            'Rate limit reached. Detection stopped. Unfinished models are unchanged. Try again later with lower concurrency.'
          )
        )
      }
      if (total > 1) {
        const result = completed === total ? tr('检测完成', 'Finished') : tr('已停止', 'Stopped')
        setSummary(
          tr(
            `${result} ${completed} / ${total} · 通过 ${passed} · 未通过 ${completed - passed}`,
            `${result} ${completed} / ${total} · ${passed} passed · ${completed - passed} failed`
          )
        )
      }
    } catch {
      if (!job.signal.aborted) {
        setError(tr('检测中断，请重试。', 'Detection interrupted. Try again.'))
      }
    } finally {
      controller.current = undefined
      setProgress(undefined)
    }
  }
  const confirmation = plan && (
    <Modal
      title={tr('自动检测协议', 'Detect protocols')}
      className={s.confirm}
      onClose={() => setPlan(undefined)}
      footer={
        <>
          <Button size="s" variant="outlined" autoFocus onClick={() => setPlan(undefined)}>
            {tr('取消', 'Cancel')}
          </Button>
          <Button size="s" onClick={() => void run()}>
            {tr('开始检测', 'Start detection')}
          </Button>
        </>
      }
    >
      <div className={s.stack}>
        <b>
          {c.name} ·{' '}
          {plan.chat.length + plan.image.length === 1
            ? (plan.chat[0] ?? plan.image[0])
            : tr(
                '共 ' + (plan.chat.length + plan.image.length) + ' 个模型',
                plan.chat.length + plan.image.length + ' models'
              )}
        </b>
        {!!plan.chat.length && (
          <span>
            {c.protocol === 'gemini'
              ? tr(
                  '每个文本模型发送 1 次 Gemini 短请求。',
                  'Send one short Gemini request per text model.'
                )
              : tr(
                  '将检测 ' +
                    plan.chat.length +
                    ' 个文本模型。每个模型依次尝试 Chat Completions、Responses 或 Anthropic Messages，最多发送 3 次短请求，首次通过即停止。',
                  'Try Chat Completions, Responses or Anthropic Messages for ' +
                    plan.chat.length +
                    ' text models. Up to 3 short requests each, stopping at the first success.'
                )}
          </span>
        )}
        {!!plan.skipped && (
          <small>
            {tr(
              '已跳过 ' + plan.skipped + ' 个此前检测成功的模型。',
              'Skipped ' + plan.skipped + ' models with a previous successful check.'
            )}
          </small>
        )}
        {plan.chat.length > 1 && (
          <div className={s.concurrency}>
            <label>
              {tr('文本模型并发数', 'Concurrent text models')}
              <select value={concurrency} onChange={(e) => setConcurrency(Number(e.target.value))}>
                {Array.from({ length: MAX_DETECTION_CONCURRENCY }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {i + 1}
                  </option>
                ))}
              </select>
            </label>
            <small>
              {tr(
                '并发越高，越容易触发限流。选 1 可逐个检测。',
                'Higher concurrency may trigger rate limits. Choose 1 to check one at a time.'
              )}
            </small>
          </div>
        )}
        {!!plan.image.length && (
          <label className={s.imageNotice}>
            {!!plan.chat.length && (
              <input
                type="checkbox"
                checked={includeImages}
                onChange={(e) => setIncludeImages(e.target.checked)}
              />
            )}
            {tr(
              '逐个检测 OpenAI Images，每个图片模型实际生成 1 张测试图，共 ' +
                plan.image.length +
                ' 张。',
              'Check OpenAI Images one at a time, generating one test image per model, ' +
                plan.image.length +
                ' total.'
            )}
          </label>
        )}
        <span>
          {tr(
            '请求可能计费。通过的模型会自动勾选，未通过的会取消勾选。停止后，已发出的请求仍可能计费。',
            'Requests may incur charges. Passing models will be checked and failed models unchecked. Stopping does not reverse charges for requests already sent.'
          )}
        </span>
      </div>
    </Modal>
  )
  const control = (ids: string[], allowRetest = false) =>
    progress ? (
      <button type="button" className={s.link} onClick={() => controller.current?.abort()}>
        {tr('停止', 'Stop')} {progress.completed} / {progress.total}
      </button>
    ) : (
      <button
        type="button"
        className={s.link}
        disabled={
          !c.key ||
          (!allowRetest && !ids.some((id) => !hasSuccessfulCheck(c, id, imageModelFor(c, id))))
        }
        onClick={() => request(ids, allowRetest)}
      >
        {tr('自动检测', 'Auto-detect')}
      </button>
    )
  const feedback = (
    <>
      {progress && progress.total > 1 && (
        <div className={s.batchProgress}>
          <progress
            aria-label={tr('检测进度', 'Detection progress')}
            value={progress.completed}
            max={progress.total}
          />
          <span>
            {tr(
              `检测中 ${progress.active.size} · 通过 ${progress.passed} · 未通过 ${progress.completed - progress.passed}`,
              `${progress.active.size} active · ${progress.passed} passed · ${progress.completed - progress.passed} failed`
            )}
          </span>
        </div>
      )}
      {summary && (
        <small className={s.note} role="status">
          {summary}
        </small>
      )}
      {error && (
        <small role="alert" className={s.failure}>
          {error}
        </small>
      )}
    </>
  )
  return { confirmation, request, control, progress, feedback }
}
