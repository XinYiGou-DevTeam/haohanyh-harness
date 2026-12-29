import type { Installed } from '../plugins/db.js'
import { check } from '../plugins/schema.js'
import { marketIndex } from '../plugins/indexList.js'

export const enhanceId = 'haohanyh-harness-enhance'
// Pin reviewed bytes independently of mutable indexes and downloaded metadata.
const release = 'a399cd4d4ca66970fb6a5934a4fb12225ec553061001ed2f0c15c445e5c103df'
export function checkRelease(item: Installed) {
  if (!item.manifest.permissions.enhance) {
    return
  }
  check(
    item.id === enhanceId &&
      item.version === '1.0.0' &&
      item.sha256 === release &&
      (item.source === 'file' ||
        item.source === new URL('plugins/' + enhanceId + '.plugin.js', marketIndex).href),
    'enhanceVersion'
  )
}
