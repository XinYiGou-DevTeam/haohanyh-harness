import type { Installed } from '../plugins/db.js'
import { check } from '../plugins/schema.js'
import { marketIndex } from '../plugins/indexList.js'

export const enhanceId = 'haohanyh-harness-enhance'
// Pin reviewed bytes independently of mutable indexes and downloaded metadata.
export const enhanceVersion = '1.0.4.1'
// Keep previously reviewed releases visible so users can update without losing data.
const releases = new Map([
  ['1.0.0', 'a399cd4d4ca66970fb6a5934a4fb12225ec553061001ed2f0c15c445e5c103df'],
  ['1.0.1', '7b0f9fc4e748b9e2b8d8f0fbabedc05247ddff4683fe229bedcbeaff5ced5eea'],
  ['1.0.2', 'ed162d626015bc6238c7db20f6a7cdb24af95da1d506ed8067fdcbe4bafbb52c'],
  ['1.0.2.1', 'aa3d4d714f4a9f25dcd4ec36e03e2c9480d565d07779e230052533cda9f72ae3'],
  ['1.0.3', 'b0d9f2e6e9a08c5d320162b8f52f3435451fb136023064e0d4471b5e4f57b12c'],
  ['1.0.3.1', 'cb5379a769b205bf522171a641bc73dd86f63aca9815b9fd8b7921fa60c4892b'],
  ['1.0.4', '3cd9722d47e7408e8eae7d3660f31ff5bc141bdb35556c7c024d5cad46aba35f'],
  [enhanceVersion, '441ceb4d6bc48d7208be4f01b9c0f69f6eaaa7d23e616ca0e8454a96aa8e73cc'],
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
