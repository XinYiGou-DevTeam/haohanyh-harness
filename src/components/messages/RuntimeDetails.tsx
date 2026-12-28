import { memo, useId, useLayoutEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import type { AssistantMessage } from '../../services/chat/types.js'
import { host } from '../../services/harness/identity.js'
import {
  readRuntime,
  safeLabel,
  type Feature,
  type RuntimeSnapshot,
} from '../../services/harness/types.js'
import { protocols } from '../../services/models/registry.js'
import { formatTokenCount } from '../../utils/format.js'
import { useAnchoredPosition, useDismiss } from '../base/anchored.js'
import { IconButton } from '../base/IconButton.js'
import { IconChevronDownOutline14 } from '../base/icons.js'
import { ModelLabel } from '../base/ModelLabel.js'
import { Tooltip } from '../base/Tooltip.js'
import { efforts } from '../settings/providerCopy.js'
import styles from './RuntimeDetails.module.css'

const DatabaseIcon = () => (
  <svg
    aria-hidden="true"
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.25"
  >
    <ellipse cx="8" cy="3.5" rx="5.75" ry="2.4" />
    <path d="M2.25 3.5v9c0 1.33 2.57 2.4 5.75 2.4s5.75-1.07 5.75-2.4v-9M2.25 8c0 1.33 2.57 2.4 5.75 2.4s5.75-1.07 5.75-2.4" />
  </svg>
)

const sources = {
  official: 'uiOfficial',
  reference: 'uiLocalReference',
  manual: 'uiCustom',
  gateway: 'uiGateway',
  tested: 'uiTested',
  recommended: 'uiRecommended',
  unknown: 'uiUnknown',
} as const
const states = {
  enabled: 'uiEnabled',
  supported_disabled: 'runtimeOff',
  limited: 'runtimeLimited',
  authorization_required: 'runtimeAuthorize',
  unknown: 'uiUnknown',
  unsupported: 'uiNo',
  provider_default: 'runtimeDefault',
} as const
const bindings = {
  none: 'runtimeDisconnected',
  reauthorize: 'runtimeAuthorize',
  unavailable: 'runtimeUnavailable',
  authorized: 'runtimeAuthorized',
} as const
const history = {
  full: 'runtimeAll',
  summary: 'runtimeSummary',
  excerpt: 'runtimeExcerpt',
  partial: 'runtimePartial',
  trimmed: 'runtimeTrimmed',
} as const
const compression = {
  auto: 'runtimeCompress',
  local: 'runtimeExcerpt',
  trim: 'runtimeTrim',
} as const
const attachments = {
  files_api: 'runtimeFiles',
  images_only: 'runtimeImages',
  none: 'runtimeNone',
} as const
const join = (...parts: (string | number | undefined | false)[]) =>
  parts.filter(Boolean).join(' · ')
const grantLabels = {
  read: 'pluginFilesRead',
  'read-write': 'pluginFilesWrite',
  network: 'pluginNetwork',
  model: 'pluginComplete',
  sendMessage: 'pluginSend',
} as const

function Facts({
  message,
  snapshot: r,
}: {
  message: AssistantMessage
  snapshot?: RuntimeSnapshot
}) {
  const t = useTranslate()
  const p = r?.profile,
    w = r?.workspace
  const unknown = t('uiUnknown')
  const model = (id?: string) => id && <ModelLabel id={id} compact />
  const count = (n?: number, basis?: number) => {
    if (n === undefined || !Number.isSafeInteger(n) || n < 0) {
      return unknown
    }
    const exact = n + ' Token'
    return (
      <data value={n} title={exact} aria-label={exact}>
        {formatTokenCount(n, basis)}
      </data>
    )
  }
  const pair = (input: ReactNode, output: ReactNode) => (
    <>
      {input} / {output}
    </>
  )
  const target = (saved?: number, auto?: number) => {
    if (!saved && !auto) {
      return unknown
    }
    return (
      <>
        {count(saved ?? auto)} · {t(saved ? 'uiCustom' : 'uiAuto')}
        {!!saved && !!auto && (
          <>
            {' '}
            · {t('uiRecommended')} {count(auto)}
          </>
        )}
      </>
    )
  }
  const spec = (value?: NonNullable<typeof p>['window']) =>
    value ? (
      <>
        {count(value.value)} · {t(sources[value.source])}
      </>
    ) : (
      unknown
    )
  const featureSource = (f: Feature) =>
    join(
      f.reason === 'auto' && t('uiAuto'),
      f.reason === 'manual' && f.source !== 'manual' && t('uiCustom'),
      f.reason === 'protocol' && t('runtimeProtocol'),
      f.source !== 'unknown' && t(sources[f.source]),
      f.evidence && f.evidence !== f.source && t(sources[f.evidence])
    )
  const feature = (f: Feature) => join(t(states[f.state]), featureSource(f))
  const row = (key: TranslationKey, value?: ReactNode, valueClass?: string) => (
    <div>
      <dt>{t(key)}</dt>
      <dd dir="auto" className={valueClass}>
        {value || unknown}
      </dd>
    </div>
  )
  const protocol = p?.protocol ?? message.protocol
  const protocolName =
    protocol && Object.hasOwn(protocols, protocol) ? protocols[protocol] : unknown
  const legacy = message.capabilitySnapshot
  const share = r && r.input > 0 ? (100 * r.estimatedInput) / r.input : undefined
  const thinkingSource = p && featureSource(p.thinking)
  const thinking = p
    ? join(
        t(states[p.thinking.state]),
        p.adaptive && t('runtimeAdaptive'),
        p.thinking.state === 'enabled' &&
          p.level &&
          p.level !== 'auto' &&
          p.level !== 'on' &&
          p.level !== 'none' &&
          t(efforts[p.level])
      )
    : (safeLabel(message.thinkingLevel) ?? (message.thinking ? t('uiEnabled') : undefined))
  return (
    <>
      <header>
        <strong>
          <DatabaseIcon />
          {t('runtimeDetails')}
        </strong>
        {r && <small>{t(r.mode)}</small>}
        {r && <b>{host.framework}</b>}
      </header>
      {r && <div className={styles.subtitle}>{protocolName}</div>}
      {!r && <p>{t('runtimeLegacy')}</p>}
      {r && r.attempts > 1 && (
        <p>{t('runtimeRounds', { count: r.attempts, tools: r.toolRounds })}</p>
      )}
      <div className={styles.note}>
        <svg
          aria-hidden="true"
          width="14"
          height="14"
          viewBox="0 0 14 14"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
        >
          <circle cx="7" cy="7" r="5.6" />
          <path strokeLinecap="round" d="M7 6.4v3M7 4.4v.1" />
        </svg>
        {t('runtimeNote')}
      </div>
      <dl className={styles.models}>
        {row('runtimeConfigured', model(p ? p.configured : safeLabel(message.model)))}
        {row('runtimeRequest', model(p?.request))}
        {row(
          'runtimeProvider',
          r
            ? (model(r.provider) ?? t(r.providerHidden ? 'runtimeHidden' : 'runtimeMissing'))
            : unknown
        )}
        {!r && row('runtimeHost', unknown)}
        {!r && row('runtimeProtocol', protocolName)}
        {row('uiThinking2', thinking)}
      </dl>
      <dl>
        {row('runtimeInput', count(r?.input ?? message.contextBudget), styles.tokens)}
        {row('runtimeWindow', p ? spec(p.window) : count(legacy?.contextWindow), styles.tokens)}
        {row('uiMaxOutputTokens', count(p?.output ?? message.maxOutputTokens), styles.tokens)}
        {row(
          'runtimeTools',
          w
            ? join(
                w.name,
                t(bindings[w.binding]),
                w.binding === 'authorized' && t(states[w.access])
              )
            : undefined
        )}
        {row(
          'runtimePermission',
          w
            ? t(w.permission === 'full' ? 'workspacePermissionFull' : 'workspacePermissionAsk')
            : undefined
        )}
      </dl>
      {w?.permission === 'full' && <p>{t('runtimeFull')}</p>}
      {p && r && w && (
        <details>
          <summary>
            {t('runtimeMore')}
            <IconChevronDownOutline14 />
          </summary>
          <dl>
            {row('runtimeHost', join(host.framework, host.code))}
            {row('runtimeProtocol', protocolName)}
            {row('runtimeMode', t(r.mode))}
            {r.imageActions !== undefined &&
              row('runtimeImageActions', t(r.imageActions ? 'uiEnabled' : 'uiDisabled'))}
            {row('runtimeInputTarget', target(p.savedInput, p.autoInput))}
            {r.input < p.input && row('runtimeBeforeRetry', count(p.input))}
            {row('runtimeOutputTarget', target(p.savedOutput, p.autoOutput))}
            {row('runtimeLimits', pair(spec(p.maxInput), spec(p.maxOutput)))}
            {p.windowCap && row('uiContextLimit', count(p.windowCap))}
            {p.inputCap && row('uiInputLimit', count(p.inputCap))}
            {p.outputCap && row('uiOutputLimit', count(p.outputCap))}
            {row('uiAvailableInput', count(p.room, p.windowCap ?? p.window?.value))}
            {row(
              'runtimeEstimate',
              pair(
                count(r.estimatedInput, r.input),
                count(Math.max(0, r.input - r.estimatedInput), r.input)
              )
            )}
            {row(
              'runtimeUsage',
              pair(count(r.reportedInput, r.input), count(r.reportedOutput, p.output))
            )}
            {row('runtimeCompression', t(compression[r.compression]))}
            {row(
              'runtimeHistory',
              join(
                t(history[r.history]),
                r.previouslyCompacted && t('runtimeEarlier'),
                r.shortened && t('chatMemoryTools')
              )
            )}
            {row('uiTools2', feature(p.tools))}
            {row('uiStreaming2', feature(p.streaming))}
            {p.temperature !== undefined && row('runtimeTemperature', String(p.temperature))}
            {p.topP !== undefined && row('runtimeTopP', String(p.topP))}
            {thinkingSource && row('runtimeThinkingSource', thinkingSource)}
            {!!p.thinkingBudget && row('uiThinkingBudget2', count(p.thinkingBudget))}
            {!!p.levels.length &&
              row('runtimeLevels', p.levels.map((level) => t(efforts[level])).join(', '))}
            {row('uiVision2', feature(p.vision))}
            {row('runtimeAttachments', t(attachments[r.attachments]))}
            {row('uiSearch', feature(r.search))}
            {row('runtimeLinks', feature(r.links))}
            {!!r.plugins?.length &&
              row(
                'pluginTools',
                r.plugins
                  .map((x) => join(x.name, ...x.grants.map((g) => t(grantLabels[g]))))
                  .join(', ')
              )}
            {!!r.omittedPlugins?.length && row('pluginOmitted', r.omittedPlugins.join(', '))}
            {!!message.pluginUsage?.calls &&
              row(
                'pluginUsage',
                <>
                  {message.pluginUsage.calls} ·{' '}
                  {pair(count(message.pluginUsage.input), count(message.pluginUsage.output))}
                </>
              )}
            {!!r.hosted.length && row('runtimeHosted', r.hosted.join(', '))}
            {row('runtimeClarification', t('uiEnabled'))}
            {w.access === 'enabled' && (
              <>
                {row('runtimeRead', w.read.join(', ') || t('runtimeNone'))}
                {row('runtimeWrite', w.write.join(', ') || t('runtimeNone'))}
                {row('runtimeConfirm', w.confirm.join(', ') || t('runtimeNone'))}
              </>
            )}
          </dl>
        </details>
      )}
      {share !== undefined && (
        <footer>
          <svg
            aria-hidden="true"
            width="14"
            height="14"
            viewBox="0 0 14 14"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          >
            <circle cx="7" cy="7" r="5.9" opacity="0.32" />
            <circle
              cx="7"
              cy="7"
              r="5.9"
              pathLength="100"
              strokeDasharray={Math.min(share, 100) + ' 100'}
              transform="rotate(-90 7 7)"
            />
          </svg>
          {t('runtimeBudgetShare', { percent: Math.round(share * 10) / 10 })}
        </footer>
      )}
    </>
  )
}

export const RuntimeDetails = memo(function RuntimeDetails({
  message,
}: {
  message: AssistantMessage
}) {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const id = useId()
  const label = t('runtimeDetails')
  const { anchorRef, floatingRef, position } = useAnchoredPosition<HTMLSpanElement, HTMLDivElement>(
    open,
    {
      side: 'top',
      align: 'center',
      maxHeightAlign: 'start',
      maxHeight: 560,
      minSpace: 460,
      offset: 7,
    }
  )
  const close = () => {
    setOpen(false)
    if (floatingRef.current?.contains(document.activeElement)) {
      anchorRef.current?.querySelector('button')?.focus({ preventScroll: true })
    }
  }
  useDismiss(open, [anchorRef, floatingRef], close, { captureEscape: true })
  const positioned = open && !!position
  useLayoutEffect(() => {
    const anchor = anchorRef.current
    if (!positioned || !anchor) {
      return
    }
    floatingRef.current?.focus({ preventScroll: true })
    // Dismiss if the message scrolls out of view, including behind the composer.
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) {
        setOpen(false)
      }
    })
    observer.observe(anchor)
    return () => observer.disconnect()
  }, [positioned, anchorRef, floatingRef])
  return (
    <>
      <span className={styles.anchor} ref={anchorRef}>
        <Tooltip content={open ? null : label} placement="bottom">
          <IconButton
            icon={<DatabaseIcon />}
            aria-label={label}
            aria-expanded={open}
            aria-haspopup="dialog"
            aria-controls={open ? id : undefined}
            onClick={() => setOpen((current) => !current)}
          />
        </Tooltip>
      </span>
      {open &&
        createPortal(
          <div
            ref={floatingRef}
            id={id}
            role="dialog"
            aria-label={label}
            tabIndex={-1}
            className={styles.panel}
            style={position ?? { visibility: 'hidden' }}
            onKeyDown={(event) => {
              if (event.key !== 'Tab') {
                return
              }
              const controls = event.currentTarget.querySelectorAll('button, summary')
              const edge = event.shiftKey ? controls[0] : controls[controls.length - 1]
              if (
                !edge ||
                event.target === edge ||
                (event.shiftKey && event.target === event.currentTarget)
              ) {
                close()
              }
            }}
          >
            <Facts message={message} snapshot={readRuntime(message.runtime)} />
          </div>,
          document.body
        )}
    </>
  )
})
