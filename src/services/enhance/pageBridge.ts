import { check, PluginError } from '../plugins/schema.js'
import { acceptsHandshake } from '../plugins/rpc.js'
import { usePlugins } from '../plugins/manager.js'
import { ownsStorage } from '../pageOwnership.js'
import { useSettings } from '../settings.js'
import { useWorkspace } from '../workspace/store.js'
import { useChatStore } from '../chat/store.js'
import { useImageStore } from '../images/store.js'
import { translateCurrentMessage as t } from '../../i18n/messages.js'
import { allowed, can, useEnhance, type Access } from './state.js'
import { connect, useBrowser } from './browser/client.js'
import { useLinks } from './mcp.js'
import { openPage } from './pageArtifact.js'
import { type EnhanceTab } from './slash.js'
import { pageViews } from './pageViews.js'
import { parseCall, checkResult, limits } from './pageApi.js'
import { dispatch, current, type Review } from './pageActions.js'
import { hostApi } from './versions.js'

// The bootstrap has no applications or URLs to choose from. Only the original
// opaque document receives this port. Navigation never re-establishes a grant.
export function mountPage(
  container: HTMLElement,
  access: Access,
  tab: EnhanceTab | undefined,
  review: (r: Review, signal: AbortSignal) => Promise<string | null>,
  close: () => void,
  updates: () => void,
  fail: (message: string) => void
) {
  const frame = document.createElement('iframe')
  const instance = crypto.randomUUID(),
    nonce = crypto.randomUUID().replaceAll('-', '')
  const life = new AbortController(),
    signal = life.signal
  let port: MessagePort | undefined,
    stop: (() => void) | undefined,
    loaded = false,
    timer = 0
  const live = () => !signal.aborted && allowed(access) && ownsStorage()
  const clean: (() => void)[] = []
  const dispose = () => {
    if (signal.aborted) {
      return
    }
    life.abort()
    port?.close()
    stop?.()
    clearTimeout(timer)
    frame.remove()
    access.controller.signal.removeEventListener('abort', dispose)
    for (const fn of clean) {
      fn()
    }
  }
  const failed = (e: unknown) => {
    if (live()) {
      fail(e instanceof PluginError ? e.message : t('enhancePageMissing'))
    }
    dispose()
  }
  access.controller.signal.addEventListener('abort', dispose, { once: true })
  window.addEventListener('pagehide', dispose, { once: true, signal })
  const watch = (enabled: boolean) => {
    if (enabled) {
      stop ??= connect()
    } else {
      stop?.()
      stop = undefined
    }
  }
  const inflight = new Map<number, AbortController>()
  let seq = 0,
    windowStart = 0,
    calls = 0
  async function handle(raw: unknown) {
    check(live(), 'pluginStale')
    const now = performance.now()
    if (now - windowStart >= 1000) {
      windowStart = now
      calls = 0
    }
    check(++calls <= limits.calls, 'pluginLimit')
    const request = parseCall(raw, ++seq, (k) => can(k, access))
    const id = seq
    if (request.method === 'cancel') {
      inflight.get(request.params.request)?.abort()
      port?.postMessage({ id })
      return
    }
    if (inflight.size >= limits.concurrent) {
      port?.postMessage({ id, error: t('pluginLimit') })
      return
    }
    const controller = new AbortController()
    inflight.set(id, controller)
    const task = AbortSignal.any([signal, controller.signal])
    try {
      await current({ access, signal: task })
      const result = await dispatch(request, {
        access,
        signal: task,
        review,
        close,
        updates,
        watch,
        cancel: (n) => inflight.get(n)?.abort(),
      })
      if (live()) {
        checkResult(result)
        port?.postMessage({ id, result })
      }
    } catch (e) {
      if (live()) {
        const reason = e instanceof Error ? e.message : ''
        const error =
          e instanceof PluginError ||
          [
            'duplicate',
            'truncated',
            'Cancelled',
            'Timeout',
            'Denied',
            'Busy',
            'Invalid plan',
            'Result too large',
            'Trial failed',
            'Enable Allow User Scripts · Chrome 135+',
            'Restricted element or invalid selector',
          ].includes(reason)
            ? reason
            : t('pluginFailed')
        port?.postMessage({ id, error })
        if (error === t('enhanceSchema')) {
          failed(e)
        } else if (error === t('pluginStale')) {
          // Concurrent removal may invalidate a preview without invalidating this installation.
          await current({ access, signal }).catch(failed)
        }
      }
    } finally {
      inflight.delete(id)
    }
  }
  let sent = '',
    queued = false
  const publish = () => {
    if (!live() || !port) {
      return
    }
    try {
      const views = pageViews(access)
      const json = checkResult(views)
      if (sent !== json) {
        sent = json
        port.postMessage({ views, tab, api: hostApi })
      }
    } catch (e) {
      failed(e)
    }
  }
  function update() {
    if (!queued) {
      queued = true
      queueMicrotask(() => {
        queued = false
        publish()
      })
    }
  }
  void openPage(access.item, signal)
    .then(async ({ bundle, version }) => {
      await current({ access, signal })
      if (!live()) {
        return
      }
      access.pageVersion = version
      frame.title = t('enhanceTitle')
      frame.dataset.enhancePage = ''
      frame.sandbox.add('allow-scripts', 'allow-downloads')
      frame.allow =
        "camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; clipboard-read 'none'; clipboard-write 'none'; fullscreen 'none'; usb 'none'"
      frame.referrerPolicy = 'no-referrer'
      // Keep the host surface visible through about:blank, CSS injection and React's first commit.
      frame.style.cssText =
        'border:0;display:block;width:100%;height:100%;min-height:240px;visibility:hidden;background:var(--dsw-alias-bg-base)'
      const dark = document.body.classList.contains('dark')
      const theme = dark ? 'dark' : 'light'
      const csp =
        "default-src 'none'; script-src 'nonce-" +
        nonce +
        "'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; frame-src 'none'; worker-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'"
      // Only host-selected literals and random identifiers enter srcdoc. The reviewed page
      // still arrives via the original private port, including for cached 1.0.7 installations.
      frame.srcdoc = `<!doctype html><html style="color-scheme:${theme}">
        <meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">
        <meta name="referrer" content="no-referrer">
        <body class="${theme}" ${dark ? 'data-ds-dark-theme="dark"' : ''}>
        <main id="root" data-plugin-view></main><script nonce="${nonce}">
        (() => {
          const script = document.currentScript, nonce = script.nonce
          script.remove()
          const channel = new MessageChannel(), port = channel.port1
          const root = document.getElementById('root')
          const mounted = new MutationObserver(() => {
            if (!root.firstElementChild) return
            mounted.disconnect()
            port.postMessage({ mounted: '${instance}' })
          })
          mounted.observe(root, { childList: true })
          port.onmessage = ({ data }) => {
            port.onmessage = null
            const style = document.createElement('style')
            style.textContent = data['page.css']
            document.head.append(style)
            const run = document.createElement('script')
            run.nonce = nonce
            run.textContent = data['page.js']
            window.enhancePort = port
            document.body.append(run)
            run.remove()
          }
          parent.postMessage({ instance: '${instance}' }, '*', [channel.port2])
        })()</script>`
      frame.onload = () => {
        if (loaded) {
          failed(new PluginError(t('enhanceIntegrity')))
        }
        loaded = true
      }
      const ready = (event: MessageEvent) => {
        if (!live() || port || !acceptsHandshake(event, frame.contentWindow, instance)) {
          return
        }
        window.removeEventListener('message', ready)
        port = event.ports[0]
        port.onmessageerror = failed
        port.postMessage(bundle)
        let initialized = false
        port.onmessage = (e) => {
          if (!initialized) {
            if (e.data?.ready !== hostApi) {
              failed(new PluginError(t('enhanceApi')))
              return
            }
            initialized = true
            for (const store of [
              usePlugins,
              useSettings,
              useEnhance,
              useChatStore,
              useImageStore,
              useWorkspace,
              useLinks,
              useBrowser,
            ]) {
              clean.push(store.subscribe(update))
            }
            const observer = new MutationObserver(update)
            observer.observe(document.body, { attributes: true, attributeFilter: ['class'] })
            clean.push(() => observer.disconnect())
            publish()
            return
          }
          if (
            frame.style.visibility === 'hidden' &&
            e.data?.mounted === instance &&
            Object.keys(e.data).length === 1 &&
            live()
          ) {
            clearTimeout(timer)
            frame.style.removeProperty('visibility')
            return
          }
          void handle(e.data).catch(failed)
        }
        window.addEventListener(
          'message',
          (e) => {
            if (
              live() &&
              can('automation', access) &&
              e.source === window &&
              e.origin === location.origin &&
              e.data?.channel === 'hh.browser.reply' &&
              e.data.event === 'progress'
            ) {
              const { index, n, status } = e.data
              if (
                Number.isInteger(index) &&
                Number.isInteger(n) &&
                ['running', 'ok', 'skip'].includes(status)
              ) {
                port?.postMessage({ progress: { index, n, status } })
              }
            }
          },
          { signal }
        )
      }
      window.addEventListener('message', ready, { signal })
      timer = window.setTimeout(() => failed(new PluginError(t('pluginSandbox'))), 12000)
      container.append(frame)
    })
    .catch(failed)
  return dispose
}
