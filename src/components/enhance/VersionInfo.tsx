import { useTranslate } from '../../i18n/index.js'
import type { Installed } from '../../services/plugins/db.js'
import { compareVersions } from '../../services/plugins/version.js'
import { enhanceVersion, reviewed } from '../../services/enhance/versions.js'
import { useEnhance } from '../../services/enhance/state.js'
import { usePlugins } from '../../services/plugins/manager.js'

export function VersionInfo({ item }: { item: Installed }) {
  const t = useTranslate()
  const reason = useEnhance((s) => s.reason)
  const live = usePlugins((s) => s.items.find((i) => i.id === item.id)) ?? item
  const market = live.marketVersion
  const update = live.update
  const pending =
    update?.version && compareVersions(update.version, enhanceVersion) === 1
      ? t('enhanceHost')
      : update && (!update.version || reviewed(update.version)?.sha256 !== update.sha256)
        ? t('enhanceVersion')
        : undefined
  const status =
    reason ??
    (live.blocked === 'pluginHash' || update?.required
      ? t('enhanceIncompatible')
      : t('enhanceCompatible'))
  return (
    <div>
      <small>
        {t('pluginInstalled')} {live.version} · {t('enhanceModule')} {enhanceVersion} · {status}
      </small>
      {market && (
        <div>
          <small>
            {t('enhanceMarket')} {market}
            {market === live.version && !live.offline && !update && ' · ' + t('pluginLatest')}
          </small>
        </div>
      )}
      {live.offline && <p>{t('enhanceOffline')}</p>}
      {pending && <p role="alert">{pending}</p>}
      {live.version !== enhanceVersion && (
        <div>
          <small>
            {t('enhanceNewer')} {enhanceVersion} · {t('enhanceChanges')}
          </small>
        </div>
      )}
    </div>
  )
}
