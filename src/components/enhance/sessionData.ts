import { useEffect, useRef, useState } from 'react'
import { loadSession } from '../../services/chat/db.js'
import { useChatStore } from '../../services/chat/store.js'
import type { Session, SessionSummary } from '../../services/chat/types.js'
import { can, useEnhance } from '../../services/enhance/state.js'
import { preview, type Preview } from './sessionView.js'
import { pluginDB } from '../../services/plugins/db.js'
import { visibleRequests, summarize } from '../../services/enhance/usage.js'

const cached = (cache: Record<string, Session>, id: string) =>
  Object.hasOwn(cache, id) ? cache[id] : undefined

// Read small batches without selecting chats, connecting workspaces or retaining full sessions.
export function usePreviews(sessions: SessionSummary[]) {
  const access = useEnhance((s) => s.access)
  const previous = useRef(new WeakMap<SessionSummary, Preview>())
  const [data, set] = useState({ index: new Map<string, Preview>(), loading: true, failed: false })
  useEffect(() => {
    let active = true
    const current = () => active && !!access && can('review', access)
    async function scan() {
      const index = new Map<string, Preview>()
      const pending: SessionSummary[] = []
      for (const row of sessions) {
        const known = previous.current.get(row)
        if (known) {
          index.set(row.id, known)
        } else {
          pending.push(row)
        }
      }
      let failed = false
      if (current()) {
        set({ index: new Map(index), loading: !!pending.length, failed })
      }
      for (let i = 0; i < pending.length && current(); i += 12) {
        await Promise.all(
          pending.slice(i, i + 12).map(async (row) => {
            try {
              const session =
                cached(useChatStore.getState().sessionCache, row.id) ?? (await loadSession(row.id))
              if (!current()) {
                return
              }
              if (!session) {
                failed = true
                return
              }
              const snippet = preview(session)
              previous.current.set(row, snippet)
              index.set(row.id, snippet)
            } catch {
              failed = true
            }
          })
        )
        if (current() && (i === 0 || i % 96 === 0 || i + 12 >= pending.length)) {
          set({ index: new Map(index), loading: i + 12 < pending.length, failed })
        }
      }
    }
    if (current()) {
      void scan()
    } else {
      set({ index: new Map(), loading: false, failed: false })
    }
    return () => {
      active = false
    }
  }, [access, sessions])
  return data
}

export function useSessionDetail(id: string) {
  const live = useChatStore((s) => cached(s.sessionCache, id))
  const [stored, setStored] = useState<Session | null>()
  const access = useEnhance((s) => s.access)
  useEffect(() => {
    if (live || !access || !can('review', access)) {
      return
    }
    let active = true
    void loadSession(id)
      .then((value) => {
        if (active && can('review', access)) {
          setStored(value ?? null)
        }
      })
      .catch(() => {
        if (active) {
          setStored(null)
        }
      })
    return () => {
      active = false
    }
  }, [id, live, access])
  return can('review', access) ? (live ?? stored) : undefined
}

export function useSessionUsage(id: string, created: number) {
  const revision = useEnhance((s) => s.revision)
  const access = useEnhance((s) => s.access)
  const [usage, set] = useState<ReturnType<typeof summarize> & { lastRequest: number }>()
  useEffect(() => {
    let active = true
    if (!access || !can('review', access)) {
      return
    }
    void pluginDB()
      .then((db) => db.getAllFromIndex('requests', 'time', IDBKeyRange.lowerBound(created)))
      .then((rows) => {
        if (active && can('review', access)) {
          const requests = visibleRequests(rows).filter((r) => r.sessionId === id)
          const lastRequest = requests.reduce(
            (time, r) => Math.max(time, r.time + (r.durationMs ?? 0)),
            0
          )
          set({ ...summarize(requests), lastRequest })
        }
      })
      .catch(() => {
        if (active) {
          set(undefined)
        }
      })
    return () => {
      active = false
    }
  }, [access, id, created, revision])
  return usage
}
