import type { Pending, Shared, Transaction } from './db.js'
import { identity, transaction } from './db.js'
import { pluginId } from './contract.js'
import { shareable, verifyEntry } from './indexList.js'
import { publicUrl } from './network.js'
import { check, record, size } from './schema.js'

function endpoint() {
  if (typeof __PLUGIN_SYNC_ORIGIN__ === 'undefined') {
    return ''
  }
  const value = __PLUGIN_SYNC_ORIGIN__ === 'self' ? location.origin : __PLUGIN_SYNC_ORIGIN__
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.origin === value ? url.origin : ''
  } catch {
    return ''
  }
}
export const syncOrigin = endpoint()
export const listKey = 'service:' + syncOrigin

export function shared({ id, source, sha256, version, enabled }: Shared) {
  return { id, source, sha256, version, enabled }
}
export function exportList(items: Shared[]) {
  const plugins = items.filter((i) => shareable(i.source)).map(shared)
  const json = JSON.stringify({ format: 'haohanyh-plugins', version: 1, plugins }, null, 2)
  check(plugins.length <= 200 && size(json) <= 524288, 'pluginLimit')
  return json
}
export function parseList(text: string) {
  check(size(text) <= 524288, 'pluginLimit')
  const list: unknown = JSON.parse(text)
  record(list, ['format', 'version', 'plugins'])
  check(
    list.format === 'haohanyh-plugins' &&
      list.version === 1 &&
      Array.isArray(list.plugins) &&
      list.plugins.length <= 200
  )
  const ids = new Set<string>()
  return list.plugins.map((item: unknown) => {
    record(item, ['id', 'source', 'version', 'sha256', 'enabled'])
    const enabled = item.enabled
    verifyEntry(item)
    const source = publicUrl(item.source).href
    check(shareable(source) && typeof enabled === 'boolean' && item.sha256, 'pluginURL')
    const value = { ...item, source, sha256: item.sha256.toLowerCase(), enabled }
    const key = identity(value)
    check(!ids.has(key), 'pluginConflict')
    ids.add(key)
    return shared(value)
  })
}
export function matches(a: Shared | undefined, b: Shared) {
  return (
    !!a &&
    a.source === b.source &&
    a.id === b.id &&
    a.sha256 === b.sha256 &&
    a.version === b.version
  )
}
// An import can outlive a pairing. Keep it even if the remote list offers the same file.
export function pendingKey(item: Pending) {
  return (item.pairing ? item.pairing + ':' : '') + identity(item)
}
export function visiblePending(items: Pending[], pairing?: string) {
  const remote = new Map(
    items.filter((i) => pairing && i.pairing === pairing).map((i) => [identity(i), i])
  )
  return items.filter((i) =>
    i.imported ? !matches(remote.get(identity(i)), i) : !!pairing && i.pairing === pairing
  )
}
export async function clearPending(tx: Transaction, pairing: string) {
  const store = tx.objectStore('pending')
  for (const item of await store.getAll()) {
    if (!item.imported && (!item.pairing || item.pairing === pairing)) {
      await store.delete(pendingKey(item))
    }
  }
}
export async function putPending(tx: Transaction, item: Pending) {
  const store = tx.objectStore('pending')
  const key = pendingKey(item),
    prior = await store.get(key)
  if (matches(prior, item) && prior?.generation === item.generation) {
    item.rejected = prior.rejected
  }
  await store.put(item, key)
}
export function importList(items: Shared[]) {
  return transaction(async (tx) => {
    for (const item of items) {
      if (
        matches(await tx.objectStore('installed').get(item.id), item) ||
        matches(await tx.objectStore('pending').get(identity(item)), item)
      ) {
        continue
      }
      await putPending(tx, { ...shared(item), generation: crypto.randomUUID(), imported: true })
    }
  })
}
export function rejectPending(item: Pending) {
  return transaction(async (tx) => {
    const store = tx.objectStore('pending')
    const key = pendingKey(item),
      live = await store.get(key)
    if (live && matches(live, item) && live.generation === item.generation) {
      await store.put({ ...live, rejected: true }, key)
    }
  })
}
export type Operation = Pick<Pending, 'generation' | 'id' | 'source'> & {
  device: string
  clock: number
  opId: string
} & (
    | { action: 'install'; version: string; sha256: string; enabled: boolean }
    | { action: 'remove' }
    | { action: 'toggle'; enabled: boolean }
  )
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
export function validateOp(op: unknown): asserts op is Operation {
  record(op)
  const { action } = op
  record(op, [
    'generation',
    'id',
    'source',
    'device',
    'clock',
    'opId',
    'action',
    ...(action === 'install' ? ['version', 'sha256'] : []),
    ...(action === 'remove' ? [] : ['enabled']),
  ])
  check(
    [op.device, op.opId, op.generation].every((x) => typeof x === 'string' && uuid.test(x)) &&
      typeof op.clock === 'number' &&
      Number.isSafeInteger(op.clock) &&
      op.clock > 0 &&
      op.clock <= 1e12
  )
  check(
    ['install', 'toggle', 'remove'].includes(String(action)) &&
      typeof action === 'string' &&
      (action === 'remove' || typeof op.enabled === 'boolean')
  )
  if (action === 'install') {
    verifyEntry(op)
  } else {
    check(typeof op.id === 'string' && pluginId.test(op.id))
  }
  check(typeof op.source === 'string' && shareable(op.source), 'pluginURL')
}
const compare = (a: Operation, b: Operation) =>
  a.clock - b.clock ||
  (a.device === b.device
    ? a.opId === b.opId
      ? 0
      : a.opId > b.opId
        ? 1
        : -1
    : a.device > b.device
      ? 1
      : -1)
export function fold(ops: Operation[]) {
  const heads = new Map<string, Pending>(),
    removed = new Set<string>()
  for (const op of [...ops].sort(compare)) {
    const key = JSON.stringify([op.id, op.source]),
      head = heads.get(key)
    if (op.action === 'install') {
      heads.set(key, { ...shared(op), generation: op.generation })
    } else if (op.action === 'remove') {
      removed.add(key + op.generation)
    } else if (head && head.generation === op.generation) {
      head.enabled = op.enabled
    }
  }
  return { heads, removed }
}
