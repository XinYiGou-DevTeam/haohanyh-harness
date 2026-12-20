import { useState } from 'react'
import { imageModelFor } from '../../services/connections.js'
import {
  startDetection,
  useDetectionJob,
  type DetectionEditor,
  type DetectionJob,
} from '../../services/models/detectionJobs.js'
import {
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

export function BackgroundDetection({
  job,
  reopen,
}: {
  job: DetectionJob
  reopen: () => void
}) {
  const tr = useCopy()
  return (
    <div className={s.batchProgress}>
      <button type="button" className={s.link} onClick={reopen}>
        {job.progress
          ? tr('uiDetectionInBackground', {
              completed: job.progress.completed,
              total: job.progress.total,
            })
          : tr('uiReviewDetection')}
      </button>
      {job.controller && (
        <button type="button" className={s.link} onClick={() => job.controller?.abort()}>
          {tr('uiStop')}
        </button>
      )}
    </div>
  )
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
      return tr('uiStreamingDisabled')
    }
    // Earlier builds stored 402 as "unavailable". Keep existing records readable.
    if (check.httpStatus === 402 || check.status === 'billing') {
      switch (check.billingIssue) {
        case 'balance':
          return tr('uiInsufficientBalance')
        case 'quota':
          return tr('uiInsufficientQuota')
        case 'subscription':
          return tr('uiCheckSubscription')
        default:
          return tr(statuses.billing)
      }
    }
    if (check.status === 'unavailable' && !check.httpStatus) {
      return image ? tr('uiNoImage') : tr('uiNoValidReply')
    }
    return tr(statuses[check.status])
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
      {tr('uiUntested')}
    </span>
  )
}

export function useProtocolDetection(c: Connection, selection?: { editor?: DetectionEditor }) {
  const tr = useCopy()
  const [plan, setPlan] = useState<DetectionPlan>()
  const [concurrency, setConcurrency] = useState(4)
  const [includeImages, setIncludeImages] = useState(false)
  const job = useDetectionJob(selection?.editor?.owner ?? c.id)
  const { progress, result, failed, controller } = job && !!job.draft === !!selection ? job : {}
  const error = failed
    ? tr('uiModelAutoDetectStopped')
    : result?.blocked === 'billing'
      ? tr('replyInsufficientBalance')
      : result?.blocked === 'limited'
        ? tr('uiModelDetectionRateLimitStopped')
        : ''
  const summary =
    result && result.total > 1 &&
    tr('uiModelDetectionSummaryPassed', {
      result: result.completed === result.total ? tr('uiFinished') : tr('uiStopped'),
      completed: result.completed,
      total: result.total,
      passed: result.passed,
      failed: result.completed - result.passed,
    })
  function request(ids: string[], retest = false) {
    if (!c.key || job?.controller || !ids.length) {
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
  function run() {
    if (job?.controller || !plan) {
      return
    }
    setPlan(undefined)
    if (plan.chat.length > 1) {
      saveDetectionConcurrency(c.id, concurrency)
    }
    const confirmed = { ...plan, image: includeImages ? plan.image : [] }
    void startDetection(c, confirmed, concurrency, selection)
  }
  const confirmation = plan && (
    <Modal
      title={tr('uiDetectProtocols')}
      className={s.confirm}
      onClose={() => setPlan(undefined)}
      footer={
        <>
          <Button size="s" variant="outlined" autoFocus onClick={() => setPlan(undefined)}>
            {tr('uiCancel')}
          </Button>
          <Button size="s" onClick={run}>
            {tr('uiStartDetection')}
          </Button>
        </>
      }
    >
      <div className={s.stack}>
        <b>
          {c.name} ·{' '}
          {plan.chat.length + plan.image.length === 1
            ? (plan.chat[0] ?? plan.image[0])
            : tr('uiModelsCount', { count: plan.chat.length + plan.image.length })}
        </b>
        {!!plan.chat.length && (
          <span>
            {c.protocol === 'gemini'
              ? tr('uiSendOneShortGemini')
              : tr('uiTryProtocolsForTextModels', { count: plan.chat.length })}
          </span>
        )}
        {!!plan.skipped && (
          <small>
            {tr('uiSkippedPreviouslySuccessfulModels', { count: plan.skipped })}
          </small>
        )}
        {plan.chat.length > 1 && (
          <div className={s.concurrency}>
            <label>
              {tr('uiConcurrentTextModels')}
              <select value={concurrency} onChange={(e) => setConcurrency(Number(e.target.value))}>
                {Array.from({ length: MAX_DETECTION_CONCURRENCY }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {i + 1}
                  </option>
                ))}
              </select>
            </label>
            <small>
              {tr('uiHigherConcurrencyMayTrigger')}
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
            {tr('uiTestImagesForModels', { count: plan.image.length })}
          </label>
        )}
        <span>
          {tr('uiRequestsMayIncurCharges')} {tr('uiDetectionContinues')}
        </span>
      </div>
    </Modal>
  )
  const control = (ids: string[], allowRetest = false) =>
    progress ? (
      <button type="button" className={s.link} onClick={() => controller?.abort()}>
        {tr('uiStop')} {progress.completed} / {progress.total}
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
        {tr('uiAutoDetect')}
      </button>
    )
  const feedback = (
    <>
      {progress && progress.total > 1 && (
        <div className={s.batchProgress}>
          <progress
            aria-label={tr('uiModelDetectionProgress')}
            value={progress.completed}
            max={progress.total}
          />
          <span>
            {tr('uiModelDetectionProgress', {
              active: progress.active.size,
              passed: progress.passed,
              failed: progress.completed - progress.passed,
            })}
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
