import { create } from 'zustand'
import { allowed, state, saveBrowser } from '../state.js'
import { changes, type Extension, type States } from './library.js'
export type Site = {
  id: string
  tab: number
  site: string
  pick: boolean
  run: boolean
  trial: boolean
}
export type Status = { sites?: Site[]; version: string; read: boolean; manage: boolean }
type Connection = {
  status?: Status
  items: Extension[]
  busy: boolean
  message: string
  checking: boolean
}
const initial = { items: [], message: '', busy: false, checking: false, status: undefined }
export const useBrowser = create<Connection>(() => initial)
const update = useBrowser.setState
const origin = () => location.origin
function send(type: string, id: string, data?: unknown) {
  window.postMessage({ channel: 'hh.browser', type, id, data }, origin())
}
export function rpc<T = void>(
  type: string,
  data?: unknown,
  timeout = 100000,
  signal?: AbortSignal
) {
  const access = state().access
  return new Promise<T>((resolve, reject) => {
    if (!access || !allowed(access) || signal?.aborted) {
      return reject(Error('Expired'))
    }
    const id = crypto.randomUUID()
    const timer = setTimeout(() => {
      if (['run', 'trial', 'pick', 'check'].includes(type)) {
        send('stop', 'stop')
      }
      finish('Timeout')
    }, timeout)
    const abort = () => {
      if (['run', 'trial', 'pick', 'check'].includes(type)) {
        send('stop', 'stop')
      }
      finish('Cancelled')
    }
    function receive(e: MessageEvent) {
      if (
        e.source === window &&
        e.origin === origin() &&
        e.data?.channel === 'hh.browser.reply' &&
        (e.data.id === id || e.data.event === 'closed')
      ) {
        finish(e.data.event === 'closed' ? 'Disconnected' : e.data.error, e.data.data)
      }
    }
    function finish(error?: string, result?: T) {
      clearTimeout(timer)
      window.removeEventListener('message', receive)
      access?.controller.signal.removeEventListener('abort', abort)
      signal?.removeEventListener('abort', abort)
      if (error || !allowed(access)) {
        reject(Error(error || 'Expired'))
      } else {
        resolve(result as T)
      }
    }
    window.addEventListener('message', receive)
    access.controller.signal.addEventListener('abort', abort)
    signal?.addEventListener('abort', abort)
    send(type, id, data)
  })
}
let generation = 0
export async function refresh() {
  const current = ++generation
  update({ checking: true })
  try {
    const status = await rpc<Status>('status', undefined, 1200)
    const items = status.read ? await rpc<Extension[]>('list', undefined, 12000) : []
    if (current === generation && allowed()) {
      update({ status, items, checking: false })
    }
  } catch (e) {
    if (current === generation) {
      update({
        ...initial,
        message: e instanceof Error && e.message !== 'Timeout' ? e.message : '',
      })
    }
  }
}
export function connect() {
  const access = state().access
  if (!access || !allowed(access)) {
    return
  }
  function changed(e: MessageEvent) {
    if (
      e.source !== window ||
      e.origin !== origin() ||
      e.data?.channel !== 'hh.browser.reply' ||
      !allowed(access)
    ) {
      return
    }
    if (e.data.event === 'changed') {
      void refresh()
    }
    if (e.data.event === 'closed') {
      generation++
      update(initial)
    }
  }
  const ping = setInterval(() => {
    if (allowed(access) && useBrowser.getState().status?.sites?.length) {
      send('status', 'keepalive')
    }
  }, 20000)
  window.addEventListener('message', changed)
  void refresh()
  const dispose = () => {
    clearInterval(ping)
    generation++
    window.removeEventListener('message', changed)
    access?.controller.signal.removeEventListener('abort', dispose)
    send('close', 'close')
    update(initial)
  }
  access.controller.signal.addEventListener('abort', dispose)
  return dispose
}
export async function command(type: string, data?: unknown) {
  try {
    await rpc(type, data, 5000)
    if (type === 'disconnect') {
      generation++
      send('close', 'close')
      update(initial)
    }
  } catch (e) {
    update({ message: String(e) })
  }
}
export async function apply(states: States, mode: 'scene' | 'restore' | 'toggle' | 'uninstall') {
  const { items, status, busy } = useBrowser.getState(),
    { browser, access } = state()
  const plan = changes(items, browser.marks, states)
  if (!plan.length || !status?.manage || busy) {
    return
  }
  update({ busy: true, message: '请在助手窗口确认 / Review in the extension' })
  try {
    const result = await rpc<{ id: string; ok: boolean; error?: string }[]>(
      mode === 'uninstall' ? 'uninstall' : 'toggle',
      plan
    )
    if (!allowed(access)) {
      return
    }
    const marks = { ...state().browser.marks },
      previous: States = {}
    for (const { id, ok } of result) {
      if (ok) {
        marks[id] = { ...marks[id], time: Date.now(), count: (marks[id]?.count ?? 0) + 1 }
        previous[id] = !!items.find((e) => e.id === id)?.enabled
      }
    }
    void saveBrowser({
      marks,
      ...(mode === 'scene' && Object.keys(previous).length ? { previous } : {}),
    })
    update({
      message: result
        .map(
          (r) => (items.find((e) => e.id === r.id)?.name ?? r.id) + ' · ' + (r.ok ? '✓' : r.error)
        )
        .join(' / '),
    })
  } catch (e) {
    if (allowed(access)) {
      update({ message: String(e) })
    }
  } finally {
    if (allowed(access)) {
      update({ busy: false })
      void refresh()
    }
  }
}
