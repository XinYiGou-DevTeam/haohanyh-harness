import type { Installed } from '../plugins/db.js'
import { check } from '../plugins/schema.js'
import { marketIndex } from '../plugins/indexList.js'

import { enhanceId, enhanceVersion, reviewed, pageVersion, supports } from './versions.js'
import { compareVersions } from '../plugins/version.js'
export { enhanceId, enhanceVersion } from './versions.js'

export const enhanceSource = new URL('plugins/' + enhanceId + '.plugin.js', marketIndex).href
export function checkRelease(item: Installed) {
  if (!item.manifest.permissions.enhance && item.id !== enhanceId) {
    return
  }
  check(
    item.id === enhanceId &&
      item.manifest.id === enhanceId &&
      item.manifest.version === item.version &&
      item.manifest.renderPage &&
      !!item.manifest.pageTitle &&
      item.manifest.permissions.enhance === true &&
      Object.keys(item.manifest.permissions).length === 1 &&
      (item.source === 'file' || item.source === enhanceSource),
    'enhanceVersion'
  )
  check(compareVersions(item.version, enhanceVersion) !== 1, 'enhanceHost')
  const row = reviewed(item.version)
  check(row && item.sha256 === row.sha256, 'enhanceVersion')
  check(
    !item.manifest.renderCard &&
      !item.manifest.tools.length &&
      !item.manifest.config.length &&
      item.manifest.enhancePage ===
        (supports(item.version, 'isolatedPage') ? pageVersion : undefined),
    'enhanceVersion'
  )
}
