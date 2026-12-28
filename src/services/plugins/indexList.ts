import { pluginId, versionId } from './contract.js'
import { publicUrl, decode, download } from './network.js'
import { check, bounded, record } from './schema.js'
import type { Shared } from './db.js'

export const marketName = 'haohanyh-community-market'
const repository = 'XinYiGou-DevTeam/' + marketName
export const marketRepo = 'https://github.com/' + repository
const marketRoot = 'https://raw.githubusercontent.com/' + repository + '/main/'
export const marketIndex = marketRoot + 'index.json'

export type IndexEntry = Omit<Shared, 'enabled' | 'sha256'> & {
  sha256?: string
  name: string
  description: string
  author: string
}
export function verifyEntry(
  v: unknown,
  optional = false
): asserts v is Omit<IndexEntry, 'description' | 'author' | 'name'> {
  record(v)
  bounded(v.id, 64)
  bounded(v.version, 48)
  check(pluginId.test(v.id) && versionId.test(v.version))
  if (!optional || 'sha256' in v) {
    check(typeof v.sha256 === 'string' && /^[\da-f]{64}$/i.test(v.sha256), 'pluginHash')
  }
  check(/\.js$/i.test(publicUrl(v.source).pathname), 'pluginURL')
}
export function shareable(source: string) {
  try {
    const u = publicUrl(source)
    return (
      u.href === source &&
      !source.includes('?') &&
      !u.hash &&
      /\.js$/i.test(u.pathname) &&
      !/\/_hm\//i.test(u.pathname)
    )
  } catch {
    return false
  }
}
export async function readIndex(source: string, signal: AbortSignal) {
  const data: unknown = JSON.parse(decode(await download(publicUrl(source), 256 * 1024, signal)))
  record(data, ['name', 'plugins'])
  bounded(data.name, 128)
  const official = source === marketIndex
  if (official) {
    check(data.name === marketName, 'pluginIndexError')
  }
  check(Array.isArray(data.plugins) && data.plugins.length <= 200, 'pluginLimit', '200')
  const ids = new Set<string>()
  for (const item of data.plugins) {
    record(item, ['id', 'name', 'description', 'author', 'version', 'source', 'sha256'])
    bounded(item.name, 80)
    bounded(item.description, 1024)
    bounded(item.author, 100)
    verifyEntry(item, !official)
    if (official) {
      check(item.source === marketRoot + 'plugins/' + item.id + '.plugin.js', 'pluginURL')
    }
    check(!ids.has(item.id), 'pluginConflict', item.id)
    ids.add(item.id)
  }
  return data.plugins as IndexEntry[]
}
