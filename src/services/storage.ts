/**
 * Browser storage namespace for this application.
 *
 * The first versions of the app used both chat-demo: and haohanyh:. Keep
 * the migration here so every service, including the key vault, sees one
 * canonical namespace before it reads its first value.
 */
export const storagePrefix = 'haohanyh-harness:'
const legacyPrefixes = ['haohanyh:', 'chat-demo:'] as const
export const storageKey = (suffix: string) => storagePrefix + suffix

type StorageArea = Storage

export function getStorageArea(kind: 'local' | 'session'): StorageArea | null {
  try {
    const area = kind === 'local' ? localStorage : sessionStorage
    return typeof area === 'undefined' ? null : area
  } catch {
    return null
  }
}

const areas = (): StorageArea[] => {
  const result: StorageArea[] = []
  const local = getStorageArea('local')
  if (local) {
    result.push(local)
  }
  const session = getStorageArea('session')
  if (session && session !== result[0]) {
    result.push(session)
  }
  return result
}

const canonicalKey = (key: string) => (key.startsWith(storagePrefix) ? key : storageKey(key))

const oldKeysFor = (key: string) => {
  if (!key.startsWith(storagePrefix)) {
    return []
  }
  const suffix = key.slice(storagePrefix.length)
  return legacyPrefixes.map((prefix) => prefix + suffix)
}

function migrateArea(area: StorageArea) {
  let keys: string[]
  try {
    keys = Array.from({ length: area.length }, (_, index) => area.key(index)).filter(
      (key): key is string => key !== null
    )
  } catch {
    return
  }

  for (const prefix of legacyPrefixes) {
    for (const oldKey of keys) {
      if (!oldKey.startsWith(prefix)) {
        continue
      }
      let value: string | null
      try {
        value = area.getItem(oldKey)
      } catch {
        continue
      }
      if (value === null) {
        continue
      }
      const nextKey = storagePrefix + oldKey.slice(prefix.length)
      let copied = false
      try {
        copied = area.getItem(nextKey) !== null
        if (!copied) {
          area.setItem(nextKey, value)
          copied = area.getItem(nextKey) === value
        }
      } catch {
        // Leave the old value in place so a later startup can retry.
      }
      // A canonical value always wins a collision. Remove the legacy copy
      // only after the canonical value is present and verified.
      if (copied) {
        try {
          area.removeItem(oldKey)
        } catch {
          // The copied value remains usable even when cleanup is blocked.
        }
      }
    }
  }
}

/** Copy legacy values without overwriting a value already in the new namespace. */
export function migrateLegacyStorage() {
  for (const area of areas()) {
    migrateArea(area)
  }
}

/** Read a canonical key and retry a single-key migration when enumeration is unavailable. */
export function readStorage(key: string, area?: StorageArea | null): string | null {
  const canonical = canonicalKey(key)
  const target = area === undefined ? getStorageArea('local') : area
  if (!target) {
    return null
  }
  try {
    const current = target.getItem(canonical)
    if (current !== null) {
      return current
    }
    for (const oldKey of oldKeysFor(canonical)) {
      const oldValue = target.getItem(oldKey)
      if (oldValue === null) {
        continue
      }
      try {
        target.setItem(canonical, oldValue)
        if (target.getItem(canonical) === oldValue) {
          target.removeItem(oldKey)
        }
      } catch {
        // The old value is still returned for this run and retried next time.
      }
      return oldValue
    }
  } catch {
    // Storage is unavailable. Callers already provide in-memory defaults.
  }
  return null
}

/** Write only the canonical key. Legacy values are cleaned by the migration pass. */
export function writeStorage(key: string, value: string | null, area?: StorageArea | null) {
  const canonical = canonicalKey(key)
  const target = area === undefined ? getStorageArea('local') : area
  if (!target) {
    return false
  }
  try {
    if (value === null) {
      target.removeItem(canonical)
    } else {
      target.setItem(canonical, value)
    }
  } catch {
    return false
  }
  // Cleanup is best effort after the canonical write. A browser extension or
  // quota policy may block removal even though the new value is durable.
  for (const oldKey of oldKeysFor(canonical)) {
    try {
      target.removeItem(oldKey)
    } catch {
      // A later startup can retry legacy cleanup.
    }
  }
  return true
}

/** Remove a canonical key and any legacy aliases, used by destructive reset actions. */
export function removeStorageKey(key: string, area?: StorageArea | null) {
  const canonical = canonicalKey(key)
  const target = area === undefined ? getStorageArea('local') : area
  if (!target) {
    return
  }
  try {
    target.removeItem(canonical)
    for (const oldKey of oldKeysFor(canonical)) {
      target.removeItem(oldKey)
    }
  } catch {
    // A blocked storage area is already treated as unavailable by the caller.
  }
}

// Run before any service reads its constants. The operation is idempotent and
// safe to repeat when a browser temporarily exposes storage later in startup.
migrateLegacyStorage()
