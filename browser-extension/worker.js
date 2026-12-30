import { web, stop, share, sites, revoke } from './session.js'
const origins = ['http://127.0.0.1:8091', 'https://chat.567890123.xyz']
const grants = new Map(),
  links = new Set(),
  pending = new Map()
const ready = chrome.storage.session.get('grants').then(({ grants: list = [] }) => {
  for (const [key, value] of list) grants.set(key, value)
})
const persist = () => chrome.storage.session.set({ grants: [...grants] })
const idPattern = /^[a-p]{32}$/
const optional = { permissions: ['management'] }
function requireThat(value, reason = 'Denied') {
  if (!value) throw Error(reason)
}
function broadcast() {
  for (const port of links) port.postMessage({ event: 'changed' })
}
function watch() {
  for (const event of ['onInstalled', 'onUninstalled', 'onDisabled', 'onEnabled']) {
    const hook = chrome.management?.[event]
    if (hook && !hook.hasListener(broadcast)) hook.addListener(broadcast)
  }
}
watch()
chrome.permissions.onAdded.addListener(() => {
  watch()
  broadcast()
})
chrome.permissions.onRemoved.addListener(async ({ permissions = [] }) => {
  await ready
  if (permissions.includes('userScripts')) revoke((t) => t.trial)
  if (permissions.includes('management')) {
    grants.clear()
    cancelManagement()
    await persist()
  }
  broadcast()
})
function cancelManagement(origin) {
  for (const request of pending.values())
    if (request.management && (!origin || request.lines[0] === origin)) request.finish(false)
}
function cancel(port) {
  for (const request of pending.values()) if (request.port === port) request.finish(false)
}
function review(port, lines, trial, management = false) {
  requireThat(!pending.size, 'Busy')
  const key = crypto.randomUUID()
  return new Promise((resolve) => {
    const finish = (accepted) => {
      clearTimeout(timer)
      pending.delete(key)
      if (request.window && !accepted) void chrome.windows.remove(request.window).catch(() => {})
      resolve(accepted)
    }
    const timer = setTimeout(() => finish(false), 90000)
    const request = { port, lines, finish, trial, management }
    pending.set(key, request)
    chrome.windows
      .create({
        url: chrome.runtime.getURL('review.html#' + key),
        type: 'popup',
        width: 480,
        height: 520,
      })
      .then(
        (w) => {
          if (pending.has(key)) request.window = w.id
          else void chrome.windows.remove(w.id).catch(() => {})
        },
        () => finish(false)
      )
  })
}
chrome.windows.onRemoved.addListener((id) => {
  for (const request of pending.values()) if (request.window === id) request.finish(false)
})
const page = (path) => chrome.runtime.getURL(path)
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(page(''))) return
  const url = new URL(sender.url),
    origin = url.hash.slice(1)
  if (url.pathname === '/review.html') {
    const request = pending.get(origin)
    if (m.type === 'details') reply(request && { lines: request.lines, trial: request.trial })
    if (m.type === 'decision') {
      request?.finish(m.ok === true ? (request.trial ? m.code : true) : false)
      reply(true)
    }
    return
  }
  if (url.pathname === '/target.html' && m.type === 'share') {
    share(m, origins).then(
      () => {
        broadcast()
        reply({ ok: true })
      },
      (e) => reply({ error: e.message })
    )
    return true
  }
  if (url.pathname !== '/settings.html' || !origins.includes(origin)) return
  ready.then(async () => {
    if (m.type === 'get') {
      reply(grants.get(origin) ?? {})
      return
    }
    if (m.type === 'grant') {
      cancelManagement(origin)
      grants.set(origin, { read: m.read === true, manage: m.read === true && m.manage === true })
      await persist()
      watch()
      broadcast()
      reply(true)
    }
  })
  return true
})
function reason(e) {
  if (e.id === chrome.runtime.id) return 'self'
  if (e.installType === 'admin') return 'policy'
  if (e.type !== 'extension') return e.type
  if (e.mayDisable === false || (!e.enabled && e.mayEnable === false)) return 'protected'
  return ''
}
let queue = Promise.resolve()
function icons(items) {
  const task = queue
    .then(async () => {
      if (!chrome.offscreen) return []
      const urls = items.map(
        (e) => e.icons?.find((i) => i.size >= 32)?.url ?? e.icons?.at(-1)?.url ?? ''
      )
      await chrome.offscreen.createDocument({
        url: 'icons.html',
        reasons: ['BLOBS'],
        justification: 'Decode Chromium extension icons locally for the authorized list',
      })
      try {
        return await chrome.runtime.sendMessage({ type: 'icons', urls })
      } finally {
        await chrome.offscreen.closeDocument()
      }
    })
    .catch(() => [])
  queue = task
  return task
}
function details(e, icon) {
  const {
    id,
    name,
    version,
    description,
    enabled,
    permissions,
    hostPermissions,
    homepageUrl,
    optionsUrl,
    installType,
  } = e
  return {
    id,
    name,
    version,
    description,
    enabled,
    permissions,
    hostPermissions,
    homepageUrl,
    options: !!optionsUrl,
    installType,
    icon,
    reason: reason(e),
  }
}
async function handle(port, origin, { type, data }) {
  await ready
  const grant = grants.get(origin)
  const connected = () => links.has(port)
  const live = () => connected() && grants.get(origin) === grant
  requireThat(connected())
  if (type === 'stop') {
    stop(port)
    cancel(port)
    return
  }
  if (['check', 'pick', 'run', 'revoke', 'trial'].includes(type))
    return web({
      port,
      origin,
      data,
      type,
      live: connected,
      review,
      broadcast,
      cancel: () => cancel(port),
    })
  const read = grant?.read && (await chrome.permissions.contains(optional))
  requireThat(live())
  if (type === 'status')
    return {
      sites: sites(origin),
      version: chrome.runtime.getManifest().version,
      protocol: 1,
      capabilities: ['extensions', 'automation'],
      read: !!read,
      manage: !!(read && grant.manage),
    }
  if (type === 'settings')
    return void (await chrome.tabs.create({ url: page('settings.html#' + origin) }))
  if (type === 'disconnect') {
    revoke((t) => t.origin === origin)
    grants.delete(origin)
    cancelManagement(origin)
    await persist()
    broadcast()
    if (
      chrome.runtime.getManifest().optional_permissions?.includes('management') &&
      ![...grants.values()].some((g) => g.read)
    )
      await chrome.permissions.remove(optional)
    if (
      chrome.runtime.getManifest().optional_permissions?.includes('userScripts') &&
      !origins.some((o) => sites(o).some((t) => t.trial))
    )
      await chrome.permissions.remove({ permissions: ['userScripts'] })
    return
  }
  requireThat(read)
  if (type === 'list') {
    const entries = await chrome.management.getAll(),
      images = await icons(entries)
    const items = entries.map((entry, i) => details(entry, images?.[i] ?? ''))
    requireThat(live())
    return items
  }
  if (type === 'options') {
    requireThat(typeof data === 'string' && idPattern.test(data))
    const info = await chrome.management.get(data)
    requireThat(
      info.enabled && info.optionsUrl?.startsWith('chrome-extension://' + info.id + '/') && live()
    )
    return void (await chrome.tabs.create({ url: info.optionsUrl }))
  }
  requireThat(
    grant.manage &&
      ['toggle', 'uninstall'].includes(type) &&
      Array.isArray(data) &&
      data.length > 0 &&
      data.length < 501 &&
      (type !== 'uninstall' || data.length === 1)
  )
  const all = await chrome.management.getAll()
  const plan = data.map(({ id, enabled }) => {
    requireThat(typeof id === 'string' && idPattern.test(id) && typeof enabled === 'boolean')
    const entry = all.find((e) => e.id === id)
    return { entry, id, enabled }
  })
  requireThat(
    live() &&
      (await review(
        port,
        [
          origin,
          ...plan.map(
            ({ entry, id, enabled }) =>
              (type === 'uninstall'
                ? '卸载 / Uninstall'
                : enabled
                  ? '启用 / Enable'
                  : '停用 / Disable') +
              ' · ' +
              (entry?.name ?? id) +
              ' · ' +
              id
          ),
        ],
        undefined,
        true
      )),
    'Cancelled'
  )
  const results = []
  for (const { entry, id, enabled } of plan) {
    try {
      const item = await chrome.management.get(id)
      requireThat(
        live() &&
          !reason(item) &&
          entry?.version === item.version &&
          entry.enabled === item.enabled,
        'Protected or changed'
      )
      if (type === 'uninstall') await chrome.management.uninstall(id, { showConfirmDialog: true })
      else await chrome.management.setEnabled(id, enabled)
      results.push({ id, ok: true })
    } catch (e) {
      results.push({ id, ok: false, error: e.message })
    }
  }
  return results
}
chrome.runtime.onConnect.addListener((port) => {
  const s = port.sender,
    url = new URL(s.url)
  if (
    port.name !== 'harness' ||
    s.id !== chrome.runtime.id ||
    s.frameId !== 0 ||
    !s.tab ||
    !origins.includes(url.origin) ||
    !['/', '/index.html'].includes(url.pathname)
  ) {
    port.disconnect()
    return
  }
  links.add(port)
  port.onDisconnect.addListener(() => {
    stop(port)
    links.delete(port)
    cancel(port)
  })
  port.onMessage.addListener((m) => {
    if (typeof m?.id !== 'string' || typeof m.type !== 'string') return
    const send = (value) => {
      if (links.has(port)) port.postMessage({ id: m.id, ...value })
    }
    handle(port, url.origin, m).then(
      (data) => send({ data }),
      (e) => send({ error: e.message })
    )
  })
})
chrome.tabs.onRemoved.addListener((tab) => {
  if (revoke((t) => t.tab === tab)) broadcast()
})
chrome.tabs.onUpdated.addListener((tab, change) => {
  if (change.status === 'loading' && revoke((t) => t.tab === tab)) broadcast()
})
