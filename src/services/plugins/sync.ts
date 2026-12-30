import { enhanceId } from '../enhance/versions.js'
import { create } from 'zustand'
import { isPageCurrent, subscribeOwnership } from '../pageOwnership.js'
import {
  checkEnhanceData,
  identity,
  pluginDB,
  transaction,
  type Installed,
  type Pending,
  type Transaction,
} from './db.js'
import { noConflict, observeChanges, reloadPlugins, invalidate } from './manager.js'
import { shareable } from './indexList.js'
import {
  clearPending,
  fold,
  listKey,
  matches,
  pendingKey,
  putPending,
  shared,
  syncOrigin,
  validateOp,
  type Operation,
} from './list.js'
import { decode, limitedBytes } from './network.js'
import { check, record, size } from './schema.js'

export { syncOrigin }
const codeFormat = /^[a-f0-9]{64}$/
const newCode = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
    n.toString(16).padStart(2, '0')
  ).join('')
type List = {
  code: string
  device: string
  clock: number
  queue: Operation[]
  ops: Operation[]
  success?: number
  expires?: number
  rotateFrom?: string
  creating?: boolean
}
type Status = {
  enabled: boolean
  busy: boolean
  failed: boolean
  rotating: boolean
  success?: number
  expires?: number
  queued: number
}
export const useSync = create<Status>(() => ({
  enabled: false,
  busy: false,
  failed: false,
  rotating: false,
  queued: 0,
}))
let connection: AbortController | undefined,
  again = false
const read = async (tx?: Transaction) =>
  (tx
    ? await tx.objectStore('sync').get(listKey)
    : await (await pluginDB()).get('sync', listKey)) as List | undefined
const save = (tx: Transaction, state: List) => tx.objectStore('sync').put(state, listKey)
export async function revealCode() {
  const list = await read()
  return list?.code
}
async function status() {
  const state = await read()
  useSync.setState({
    enabled: !!state,
    rotating: !!state?.rotateFrom,
    success: state?.success,
    queued: state?.queue.length ?? 0,
    expires: state?.expires,
  })
}
function queue(state: List, action: Operation['action'], item: Installed | Pending) {
  const base = {
    clock: ++state.clock,
    device: state.device,
    opId: crypto.randomUUID(),
    generation: item.generation,
    id: item.id,
    source: item.source,
  }
  const op: Operation =
    action === 'install'
      ? { ...base, action, ...shared(item) }
      : action === 'toggle'
        ? { ...base, action, enabled: item.enabled }
        : { ...base, action }
  validateOp(op)
  state.queue.push(op)
}
async function request(code: string, path: string, body: unknown, signal: AbortSignal) {
  check(
    isPageCurrent() && syncOrigin && codeFormat.test(code) && !signal.aborted,
    'pluginSyncError'
  )
  const json = JSON.stringify(body)
  check(size(json) <= 65536, 'pluginLimit')
  const result = await fetch(syncOrigin + '/_hm/plugin-sync/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Plugin-Code': code },
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    cache: 'no-store',
    body: json,
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  })
  check(result.ok, 'pluginSyncError')
  const data: unknown = JSON.parse(decode(await limitedBytes(result, 65536)))
  record(data, ['ops', 'cursor', 'expires'])
  return data
}
async function pull(code: string, signal: AbortSignal) {
  let cursor: string | undefined, expires: number | undefined
  const ops: Operation[] = [],
    seen = new Set<string>()
  do {
    const page = await request(code, 'pull', { cursor }, signal)
    check(
      Array.isArray(page.ops) && page.ops.length <= 20 && typeof page.expires === 'number',
      'pluginSyncError'
    )
    expires = page.expires
    for (const op of page.ops) {
      validateOp(op)
      ops.push(op)
    }
    check(ops.length <= 10000 && seen.size < 600, 'pluginLimit')
    check(
      page.cursor === undefined ||
        (typeof page.cursor === 'string' && !!page.cursor && !seen.has(page.cursor)),
      'pluginSyncError'
    )
    cursor = page.cursor
    if (cursor) {
      seen.add(cursor)
    }
    // Stay below the per-minute rate limit even for a large multi-page list.
    if (cursor && seen.size % 90 === 0) {
      await new Promise<void>((resolve, reject) => {
        signal.throwIfAborted()
        const abort = () => {
          clearTimeout(timer)
          reject(signal.reason)
        }
        const timer = setTimeout(() => {
          signal.removeEventListener('abort', abort)
          resolve()
        }, 60000)
        signal.addEventListener('abort', abort, { once: true })
      })
    }
  } while (cursor)
  return { ops, expires }
}
async function reconcile(tx: Transaction, state: List, remote: Operation[]) {
  const byId = new Map([...state.ops, ...remote].map((op) => [op.opId, op]))
  state.ops = [...byId.values()]
  for (const op of remote) {
    state.clock = Math.max(state.clock, op.clock)
  }
  const { heads, removed } = fold([...state.ops, ...state.queue])
  const installed = tx.objectStore('installed'),
    pending = tx.objectStore('pending')
  // A removal can become visible before its install on this replica.
  for (const item of await pending.getAll()) {
    const key = identity(item)
    if (item.imported || (item.pairing && item.pairing !== state.device)) {
      continue
    }
    const head = heads.get(key)
    if (removed.has(key + item.generation) || !head || item.generation !== head.generation) {
      await pending.delete(pendingKey(item))
    } else if (!item.pairing && matches(item, head)) {
      await pending.delete(key)
      await putPending(tx, { ...item, pairing: state.device })
    }
  }
  for (const item of await installed.getAll()) {
    if (removed.has(identity(item) + item.generation)) {
      invalidate(item.id)
      await installed.delete(item.id)
      await tx.objectStore('code').delete(item.id)
    }
  }
  for (const [key, head] of heads) {
    if (removed.has(key + head.generation)) {
      continue
    }
    const live = await installed.get(head.id)
    const review = { ...head, pairing: state.device }
    const old = await pending.get(pendingKey(review))
    if (!live || !matches(live, head) || live.generation !== head.generation) {
      // A pending replacement does not revoke the approved local version.
      if (live?.source === head.source && live.id !== enhanceId && live.enabled && !head.enabled) {
        invalidate(live.id)
        await installed.put({ ...live, enabled: false }, live.id)
      }
      await putPending(tx, review)
      continue
    }
    if (live.enabled !== head.enabled) {
      if (head.enabled) {
        try {
          check(!old?.rejected, 'pluginDenied')
          if (live.id === enhanceId) {
            await checkEnhanceData(tx, live.version)
          }
          noConflict({ ...live, enabled: true }, await installed.getAll())
        } catch {
          await putPending(tx, review)
          continue
        }
      }
      if (!head.enabled) {
        invalidate(live.id)
      }
      await installed.put({ ...live, enabled: head.enabled }, live.id)
    }
    if (old) {
      await pending.delete(pendingKey(old))
    }
  }
}
async function update(code: string, fn: (state: List, tx: Transaction) => Promise<void>) {
  await transaction(async (tx) => {
    const state = await read(tx)
    check(state?.code === code, 'pluginSyncError')
    await fn(state, tx)
    await save(tx, state)
  })
}
async function flush(signal: AbortSignal) {
  const state = await read()
  if (!state) {
    return
  }
  const { code } = state
  if (state.creating) {
    await request(code, 'create', {}, signal)
    await update(code, async (s) => {
      delete s.creating
    })
  }
  const outgoing = [...state.queue]
  while (outgoing.length) {
    const batch = outgoing.splice(0, 20)
    await request(code, 'push', { ops: batch }, signal)
    await update(code, async (s) => {
      const sent = new Set(batch.map((o) => o.opId))
      s.ops.push(...s.queue.filter((o) => sent.has(o.opId)))
      s.queue = s.queue.filter((o) => !sent.has(o.opId))
    })
  }
  const page = await pull(code, signal)
  if (state.rotateFrom) {
    await request(state.rotateFrom, 'revoke', {}, signal)
  }
  await update(code, async (s, tx) => {
    check(!signal.aborted, 'pluginStale')
    await reconcile(tx, s, page.ops)
    s.success = Date.now()
    s.expires = page.expires
    delete s.rotateFrom
  })
  await reloadPlugins()
}
async function operate(fn: (signal: AbortSignal) => Promise<void>) {
  if (connection) {
    again = true
    return
  }
  const run = (connection = new AbortController())
  useSync.setState({ busy: true, failed: false })
  try {
    await fn(run.signal)
  } catch {
    if (!run.signal.aborted) {
      useSync.setState({ failed: true })
    }
  } finally {
    if (connection === run) {
      connection = undefined
      useSync.setState({ busy: false })
      await status().catch(() => useSync.setState({ failed: true }))
      if (again) {
        again = false
        void syncNow()
      }
    }
  }
}
export function syncNow() {
  return operate(flush)
}
export function pair(input?: string, rotate = false) {
  return operate(async (signal) => {
    check(syncOrigin, 'pluginNoSync')
    // Include remote changes already visible before migrating the list.
    if (rotate) {
      await flush(signal)
    }
    const code = input === undefined ? newCode() : input.trim()
    const page = input === undefined ? { ops: [] } : await pull(code, signal)
    await transaction(async (tx) => {
      const old = await read(tx)
      check(rotate ? old && !old.rotateFrom : !old, 'pluginSyncError')
      const next: List = {
        device: old?.device ?? crypto.randomUUID(),
        clock: 0,
        ops: [],
        queue: [],
        code,
        creating: input === undefined,
        rotateFrom: rotate ? old?.code : undefined,
      }
      const { heads, removed } = fold(page.ops)
      for (const op of page.ops) {
        next.clock = Math.max(next.clock, op.clock)
      }
      const local = await tx.objectStore('installed').getAll()
      // An unapproved replacement may coexist with an older local install.
      // Migrate the desired remote version without granting the replacement locally.
      const prior = rotate && old ? fold([...old.ops, ...old.queue]) : undefined
      if (prior) {
        for (const [key, entry] of prior.heads) {
          if (!prior.removed.has(key + entry.generation)) {
            queue(next, 'install', entry)
          }
        }
      }
      for (const item of local) {
        if (prior?.heads.has(identity(item))) {
          continue
        }
        if (!shareable(item.source)) {
          continue
        }
        const key = identity(item),
          head = heads.get(key)
        if (!head && !removed.has(key + item.generation)) {
          queue(next, 'install', item)
        } else if (head && !removed.has(key + head.generation) && matches(item, head)) {
          await tx.objectStore('installed').put({ ...item, generation: head.generation }, item.id)
        }
      }
      check(!signal.aborted, 'pluginStale')
      await reconcile(tx, next, page.ops)
      await save(tx, next)
    })
    await reloadPlugins()
    await status()
    await flush(signal)
  })
}
export async function stopSync() {
  connection?.abort()
  connection = undefined
  again = false
  await transaction(async (tx) => {
    const state = await read(tx)
    if (state) {
      await clearPending(tx, state.device)
    }
    await tx.objectStore('sync').delete(listKey)
  })
  await reloadPlugins()
  useSync.setState({ busy: false, failed: false })
  await status()
}
export function initSync() {
  if (!syncOrigin) {
    return
  }
  observeChanges(async (tx, action, item) => {
    if (!shareable(item.source)) {
      return
    }
    const state = await read(tx)
    if (!state) {
      return
    }
    queue(state, action, item)
    await save(tx, state)
    void tx.done.then(() => syncNow()).catch(() => {})
  })
  const auto = () => {
    if (isPageCurrent() && useSync.getState().enabled && !connection) {
      void syncNow()
    }
  }
  subscribeOwnership(() => {
    if (!isPageCurrent()) {
      connection?.abort()
    }
  })
  window.addEventListener('focus', auto)
  window.addEventListener('online', auto)
  void status()
    .then(auto)
    .catch(() => useSync.setState({ failed: true }))
}
