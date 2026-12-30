import type { ProviderDraft } from '../../services/models/detectionJobs.js'
import { protocols, providerCatalog, type ProviderPreset } from '../../services/models/registry.js'
import type { ChatProtocol, Connection } from '../../services/settings.js'
import { ModelIcon } from '../base/ModelLabel.js'
import { useCopy } from './providerCopy.js'
import { targetUrl } from './providerDraft.js'
import s from './Providers.module.css'

export function ProviderMode({
  mode,
  onChange,
}: {
  mode: ProviderDraft['mode']
  onChange: (mode: 'catalog' | 'custom') => void
}) {
  const tr = useCopy()
  return (
    <div className={s.modeSwitch} role="group" aria-label={tr('uiProviderSetupMode')}>
      {(['catalog', 'custom'] as const).map((choice) => (
        <button
          key={choice}
          type="button"
          aria-pressed={mode === choice}
          onClick={() => onChange(choice)}
        >
          {tr(choice === 'catalog' ? 'uiThirdPartyProvider' : 'uiCustomModelAPI')}
        </button>
      ))}
    </div>
  )
}

export function PresetField({
  draft,
  onChange,
}: {
  draft: Connection
  onChange: (preset: ProviderPreset) => void
}) {
  const tr = useCopy()
  const preset = providerCatalog.find((p) => p.id === draft.providerId)
  return (
    <div className={s.presetRow}>
      <label>
        {tr('uiProvider')}
        <span className={s.presetSelect}>
          <ModelIcon id={preset?.name ?? ''} />
          <select
            value={draft.providerId}
            onChange={(event) => {
              const next = providerCatalog.find((p) => p.id === event.target.value)
              if (next) {
                onChange(next)
              }
            }}
          >
            {(['official', 'gateway'] as const).map((category) => (
              <optgroup
                key={category}
                label={tr(category === 'official' ? 'uiOfficialProviders' : 'uiCompatibleGateways')}
              >
                {providerCatalog
                  .filter((p) => p.category === category)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </span>
      </label>
      <div className={s.destination}>
        <small>{protocols[draft.protocol]}</small>
        <small>{targetUrl(draft) || tr('uiErrorProviderUrl')}</small>
      </div>
    </div>
  )
}

export function ConnectionFields({
  draft,
  custom,
  idError,
  change,
  onUrlFocus,
}: {
  draft: Connection
  custom: boolean
  idError?: string
  change: (patch: Partial<Connection>) => void
  onUrlFocus: (focused: boolean) => void
}) {
  const tr = useCopy()
  return (
    <>
      <div className={s.grid}>
        {custom && (
          <label>
            Provider ID
            <input
              required
              maxLength={2048}
              autoCapitalize="none"
              spellCheck={false}
              placeholder="acme-gateway"
              aria-label="Provider ID"
              aria-invalid={!!idError}
              value={draft.providerId ?? ''}
              onChange={(e) => change({ providerId: e.target.value })}
            />
          </label>
        )}
        <label>
          {tr(custom ? 'uiDisplayName' : 'uiConnectionName')}
          <input
            required={!custom}
            disabled={draft.managed}
            maxLength={2048}
            value={draft.name}
            placeholder={custom ? draft.providerId || tr('uiDisplayNameOptional') : undefined}
            onChange={(e) => change({ name: e.target.value })}
          />
        </label>
        {!custom && draft.providerId && (
          <label>
            Provider ID
            <input disabled value={draft.providerId} />
          </label>
        )}
      </div>
      {custom && (
        <small role={idError ? 'alert' : undefined}>{idError || tr('uiProviderIdHelp')}</small>
      )}
      <div className={s.grid}>
        <label>
          {tr('uiDefaultProtocol')}
          <select
            disabled={draft.managed && draft.protocol === 'gemini'}
            value={draft.protocol}
            onChange={(e) => change({ protocol: e.target.value as ChatProtocol })}
          >
            {Object.entries(protocols)
              .filter(([p]) => !draft.managed || p !== 'gemini' || draft.protocol === 'gemini')
              .map(([p, name]) => (
                <option key={p} value={p}>
                  {name}
                </option>
              ))}
          </select>
        </label>
        {!draft.managed && (
          <label>
            {tr('uiProviderBaseUrl')}
            <input
              required
              type="url"
              onFocus={() => onUrlFocus(true)}
              onBlur={() => onUrlFocus(false)}
              spellCheck={false}
              autoCapitalize="none"
              value={draft.baseUrl}
              placeholder={
                draft.protocol === 'gemini'
                  ? 'https://gateway.example/v1beta'
                  : 'https://gateway.example/v1'
              }
              onChange={(e) => change({ baseUrl: e.target.value })}
            />
          </label>
        )}
      </div>
      {draft.managed ? (
        <small>{tr('uiManagedLocallyEditThe')}</small>
      ) : draft.baseUrl && !targetUrl(draft) ? (
        <small role="alert">{tr('uiErrorProviderUrl')}</small>
      ) : (
        <small>{tr('uiAHostAloneDefaults')}</small>
      )}
    </>
  )
}
