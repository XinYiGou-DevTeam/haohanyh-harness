import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction } from 'idb'
import { storageKey } from '../storage.js'
import { dataVersion, enhanceId, reviewed } from '../enhance/versions.js'
import { ownsStorage } from '../pageOwnership.js'
import type { PluginRef } from './catalog.js'
import type { Config, Manifest } from './contract.js'
import type { PluginUpdate } from './version.js'
import { check, jsonSize, size } from './schema.js'

export type Installed = PluginRef & {
  manifest: Manifest
  enabled: boolean
  approval: string
  generation: string
  checked?: number
  marketVersion?: string
  update?: PluginUpdate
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
  skills: { key: string; value: unknown }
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
  'skills',
  'requests',
] as const
export type Transaction = IDBPTransaction<Plugins, typeof tables, 'readwrite'>
let database: Promise<IDBPDatabase<Plugins>> | undefined
export function pluginDB() {
  return (database ??= new Promise<IDBPDatabase<Plugins>>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('blocked')), 4000)
    openDB<Plugins>(storageKey('plugins'), 3, {
      upgrade(db, oldVersion, _version, tx) {
        for (const name of tables) {
          if (!db.objectStoreNames.contains(name)) {
            if (name === 'requests') {
              db.createObjectStore(name).createIndex('time', 'time')
            } else {
              db.createObjectStore(name)
            }
          }
        }
        // Move only the former skill fields and SKILL.md records in the upgrade transaction.
        if (oldVersion === 2) {
          const previous = tx.objectStore('enhance')
          const target = tx.objectStore('skills')
          void previous
            .get('config')
            .then(async (value) => {
              const { skills, selected, ...rest } = (value ?? {}) as Partial<
                import('../harness/skills.js').Library
              >
              if (!Array.isArray(skills)) {
                return
              }
              await target.put({ skills, selected: selected ?? {} }, 'config')
              for (const { id } of skills) {
                const body = await previous.get(id)
                if (typeof body === 'string') {
                  await target.put(body, id)
                  await previous.delete(id)
                }
              }
              await previous.put(rest, 'config')
            })
            .catch(() => {
              try {
                tx.abort()
              } catch {
                // A failed IDB request may already have aborted the upgrade.
              }
            })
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
// An absent marker is the original v3 storage layout. No payload conversion in schema 1.
export async function checkEnhanceData(tx: Transaction, target?: string) {
  const version = await tx.objectStore('enhance').get('schemaVersion')
  check(
    (version === undefined || version === dataVersion) &&
      (!target || reviewed(target)?.schema === dataVersion),
    'enhanceSchema'
  )
  return version
}
export async function checkEnhanceWriter(tx: Transaction, item: Installed) {
  const live = await tx.objectStore('installed').get(enhanceId)
  check(
    live?.enabled === true &&
      live.id === item.id &&
      live.source === item.source &&
      live.manifest.id === item.id &&
      live.manifest.version === item.version &&
      live.manifest.permissions.enhance === true &&
      live.generation === item.generation &&
      live.approval === item.approval &&
      live.approval === approval(live) &&
      live.version === item.version &&
      live.sha256 === item.sha256 &&
      live.blocked !== 'pluginHash' &&
      !live.update?.required,
    'pluginStale'
  )
  return checkEnhanceData(tx, item.version)
}
export async function clearPluginStorage() {
  await transaction(async (tx) => {
    await checkEnhanceData(tx)
    await Promise.all(tables.map((name) => tx.objectStore(name).clear()))
  })
}
export async function transaction<T>(run: (tx: Transaction) => Promise<T>) {
  const db = await pluginDB()
  check(ownsStorage(), 'pluginStale')
  const tx = db.transaction(tables, 'readwrite')
  try {
    const result = await run(tx)
    check(ownsStorage(), 'pluginStale')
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
