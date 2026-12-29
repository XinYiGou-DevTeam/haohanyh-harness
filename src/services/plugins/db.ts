import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction } from 'idb'
import { storageKey } from '../storage.js'
import { isPageCurrent } from '../pageOwnership.js'
import type { PluginRef } from './catalog.js'
import type { Config, Manifest } from './contract.js'
import { check, jsonSize, size } from './schema.js'

export type Installed = PluginRef & {
  manifest: Manifest
  enabled: boolean
  approval: string
  generation: string
  checked?: number
  blocked?: 'pluginHash' | 'pluginChanged'
  offline?: boolean
  config: Config
}
export type Shared = Pick<Installed, 'id' | 'source' | 'version' | 'sha256' | 'enabled'>
export type Pending = Shared & {
  generation: string
  rejected?: boolean
  imported?: boolean
  // A random local pairing ID, never a sync credential.
  pairing?: string
}
interface Plugins extends DBSchema {
  installed: { key: string; value: Installed }
  code: { key: string; value: Uint8Array<ArrayBuffer> }
  config: { key: string; value: Config }
  data: { key: string; value: Record<string, Record<string, unknown>> }
  pending: { key: string; value: Pending }
  enhance: { key: string; value: unknown }
  requests: {
    key: string
    value: import('../enhance/usage.js').UsageRow
    indexes: { time: number }
  }
  sync: { key: string; value: unknown }
}
const tables = [
  'installed',
  'code',
  'config',
  'data',
  'pending',
  'sync',
  'enhance',
  'requests',
] as const
export type Transaction = IDBPTransaction<Plugins, typeof tables, 'readwrite'>
let database: Promise<IDBPDatabase<Plugins>> | undefined
export function pluginDB() {
  return (database ??= new Promise<IDBPDatabase<Plugins>>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('blocked')), 4000)
    openDB<Plugins>(storageKey('plugins'), 2, {
      upgrade(db) {
        for (const name of tables) {
          if (!db.objectStoreNames.contains(name)) {
            if (name === 'requests') {
              db.createObjectStore(name).createIndex('time', 'time')
            } else {
              db.createObjectStore(name)
            }
          }
        }
      },
      blocked() {
        reject(new Error('blocked'))
      },
      blocking() {
        void database?.then((db) => db.close())
        database = undefined
      },
      terminated() {
        database = undefined
      },
    }).then((db) => {
      clearTimeout(timer)
      resolve(db)
    }, reject)
  }).catch((e) => {
    database = undefined
    throw e
  }))
}
export async function clearPluginStorage() {
  await transaction(async (tx) => {
    for (const name of tables) {
      await tx.objectStore(name).clear()
    }
  })
}
export async function transaction<T>(run: (tx: Transaction) => Promise<T>) {
  const db = await pluginDB()
  check(isPageCurrent(), 'pluginStale')
  const tx = db.transaction(tables, 'readwrite')
  try {
    const result = await run(tx)
    check(isPageCurrent(), 'pluginStale')
    await tx.done
    return result
  } catch (e) {
    try {
      tx.abort()
    } catch {
      /* already closed */
    }
    await tx.done.catch(() => {})
    throw e
  }
}
export function identity(item: Pick<Installed, 'id' | 'source' | 'sha256'>) {
  return JSON.stringify([item.id, item.source === 'file' ? item.sha256 : item.source])
}
export function approval(item: Pick<Installed, 'id' | 'source' | 'sha256' | 'manifest'>) {
  return JSON.stringify([identity(item), item.sha256, item.manifest])
}
export async function storage(
  item: Installed,
  workspace: string | undefined,
  key: string,
  set?: { value: unknown },
  current = () => true
) {
  check(key.length > 0 && key.length <= 128 && !Object.hasOwn(Object.prototype, key))
  const area = item.manifest.permissions.files ? 'folder:' + (workspace ?? '') : 'global'
  return transaction(async (tx) => {
    const store = tx.objectStore('data')
    const id = identity(item)
    const all = (await store.get(id)) ?? {}
    check(current(), 'pluginStale')
    const bucket = (all[area] ??= {})
    if (!set) {
      return bucket[key] ?? null
    }
    jsonSize(set.value, 1048576)
    bucket[key] = set.value
    let total = 0
    for (const values of Object.values(all)) {
      for (const [k, v] of Object.entries(values)) {
        total += size(k) + size(JSON.stringify(v))
      }
    }
    check(total <= 1048576, 'pluginLimit', '1 MiB')
    await store.put(all, id)
    return null
  })
}
