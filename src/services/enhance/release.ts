import type { Installed } from '../plugins/db.js'
import { check } from '../plugins/schema.js'
import { marketIndex } from '../plugins/indexList.js'

export const enhanceId = 'haohanyh-harness-enhance'
// Pin reviewed bytes independently of mutable indexes and downloaded metadata.
export const enhanceVersion = '1.0.2'
// Keep installed 1.0.0 and 1.0.1 copies visible so users can review the update without losing data.
const releases = new Map([
  ['1.0.0', 'a399cd4d4ca66970fb6a5934a4fb12225ec553061001ed2f0c15c445e5c103df'],
  [enhanceVersion, 'ed162d626015bc6238c7db20f6a7cdb24af95da1d506ed8067fdcbe4bafbb52c'],
  ['1.0.1', '7b0f9fc4e748b9e2b8d8f0fbabedc05247ddff4683fe229bedcbeaff5ced5eea'],
])
export function checkRelease(item: Installed) {
  if (!item.manifest.permissions.enhance) {
    return
  }
  check(
    item.id === enhanceId &&
      releases.has(item.version) &&
      item.sha256 === releases.get(item.version) &&
      (item.source === 'file' ||
        item.source === new URL('plugins/' + enhanceId + '.plugin.js', marketIndex).href),
    'enhanceVersion'
  )
}
