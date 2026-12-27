import { memo, useState } from 'react'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import type { AssistantMessage } from '../../services/chat/types.js'
import { host } from '../../services/harness/identity.js'
import { asksAboutRuntime } from '../../services/harness/intent.js'
import {
  readRuntime,
  safeLabel,
  type Feature,
  type RuntimeSnapshot,
} from '../../services/harness/types.js'
import { protocols } from '../../services/models/registry.js'
import { efforts } from '../settings/providerCopy.js'
import styles from './RuntimeDetails.module.css'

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
  const count = (n?: number) => (Number.isSafeInteger(n) ? String(n) : unknown)
  const target = (saved?: number, auto?: number) =>
    saved
      ? join(saved, t('uiCustom'), auto && t('uiRecommended') + ' ' + count(auto))
      : auto
        ? join(auto, t('uiAuto'))
        : unknown
  const spec = (value?: NonNullable<typeof p>['window']) =>
    value ? join(value.value, t(sources[value.source])) : unknown
  const feature = (f: Feature) =>
    join(
      t(states[f.state]),
      f.reason === 'auto' && t('uiAuto'),
      f.reason === 'manual' && f.source !== 'manual' && t('uiCustom'),
      f.reason === 'protocol' && t('runtimeProtocol'),
      f.source !== 'unknown' && t(sources[f.source]),
      f.evidence && f.evidence !== f.source && t(sources[f.evidence])
    )
  const row = (key: TranslationKey, value?: string) => (
    <div>
      <dt>{t(key)}</dt>
      <dd dir="auto">{value || unknown}</dd>
    </div>
  )
  const protocol = p?.protocol ?? message.protocol
  const legacy = message.capabilitySnapshot
  const mode = r?.mode ?? message.mode
  const thinking = p
    ? join(
        feature(p.thinking),
        p.adaptive && t('runtimeAdaptive'),
        p.level && p.level !== 'auto' && t(efforts[p.level]),
        p.thinkingBudget && t('uiThinkingBudget2') + ' ' + count(p.thinkingBudget)
      )
    : (safeLabel(message.thinkingLevel) ?? (message.thinking ? t('uiEnabled') : undefined))
  return (
    <div className={styles.facts}>
      {!r && <p>{t('runtimeLegacy')}</p>}
      {r && r.attempts > 1 && (
        <p>{t('runtimeRounds', { count: r.attempts, tools: r.toolRounds })}</p>
      )}
      <dl>
        {row('runtimeConfigured', p ? p.configured : safeLabel(message.model))}
        {row('runtimeRequest', p?.request)}
        {row(
          'runtimeProvider',
          r ? (r.provider ?? t(r.providerHidden ? 'runtimeHidden' : 'runtimeMissing')) : unknown
        )}
        {row('runtimeHost', r ? join(host.framework, host.code) : unknown)}
        {row(
          'runtimeProtocol',
          protocol && Object.hasOwn(protocols, protocol) ? protocols[protocol] : unknown
        )}
        {row('runtimeInput', count(r?.input ?? message.contextBudget))}
        {row('runtimeWindow', p ? spec(p.window) : count(legacy?.contextWindow))}
        {row('uiMaxOutputTokens', count(p?.output ?? message.maxOutputTokens))}
        {row('uiThinking2', thinking)}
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
      <p>{t('runtimeNote')}</p>
      {p && r && w && (
        <details>
          <summary>{t('runtimeMore')}</summary>
          <dl>
            {row('runtimeMode', mode && t(mode))}
            {r.imageActions !== undefined &&
              row('runtimeImageActions', t(r.imageActions ? 'uiEnabled' : 'uiDisabled'))}
            {row('runtimeInputTarget', target(p.savedInput, p.autoInput))}
            {r.input < p.input && row('runtimeBeforeRetry', count(p.input))}
            {row('runtimeOutputTarget', target(p.savedOutput, p.autoOutput))}
            {row('runtimeLimits', spec(p.maxInput) + ' / ' + spec(p.maxOutput))}
            {p.windowCap && row('uiContextLimit', count(p.windowCap))}
            {p.inputCap && row('uiInputLimit', count(p.inputCap))}
            {p.outputCap && row('uiOutputLimit', count(p.outputCap))}
            {row('uiAvailableInput', count(p.room))}
            {row(
              'runtimeEstimate',
              count(r.estimatedInput) + ' / ' + count(Math.max(0, r.input - r.estimatedInput))
            )}
            {row('runtimeUsage', count(r.reportedInput) + ' / ' + count(r.reportedOutput))}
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
            {!!p.levels.length &&
              row('runtimeLevels', p.levels.map((level) => t(efforts[level])).join(', '))}
            {row('uiVision2', feature(p.vision))}
            {row('runtimeAttachments', t(attachments[r.attachments]))}
            {row('uiSearch', feature(r.search))}
            {row('runtimeLinks', feature(r.links))}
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
    </div>
  )
}

export const RuntimeDetails = memo(function RuntimeDetails({
  message,
  question,
}: {
  message: AssistantMessage
  question: string
}) {
  const t = useTranslate()
  const [open, setOpen] = useState(() => asksAboutRuntime(question))
  return (
    <details
      className={styles.details}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>{join(host.framework, t('runtimeDetails'))}</summary>
      {open && <Facts message={message} snapshot={readRuntime(message.runtime)} />}
    </details>
  )
})
