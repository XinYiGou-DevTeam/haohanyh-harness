import bridge from './bridge.sandbox.txt'
import { translateCurrentMessage as t } from '../../i18n/messages.js'
import { isPageCurrent, subscribeOwnership } from '../pageOwnership.js'
import { acceptsHandshake, receiveMessage } from './rpc.js'
import { check, PluginError } from './schema.js'
import { validateManifest } from './contract.js'

export type Purpose = 'page' | 'tool' | 'card' | 'probe'
type Handler = (method: string, params: unknown[]) => Promise<unknown>
type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: number }
const active = new Set<Sandbox>()
export class Sandbox {
  readonly controller = new AbortController()
  readonly signal = this.controller.signal
  readonly frame = document.createElement('iframe')
  readonly token = crypto.randomUUID()
  private port?: MessagePort
  private pending = new Map<number, Pending>()
  private sent = 0
  private received = 0
  private handling = 0
  private loaded = false
  private detach: () => void = () => {}
  handler?: Handler
  constructor(
    readonly purpose: Purpose,
    readonly pluginId: string,
    readonly parent?: AbortSignal
  ) {
    if (parent?.aborted) {
      this.destroy()
    } else {
      parent?.addEventListener('abort', this.destroy, { once: true })
    }
  }
  async initialize(source: string, container?: HTMLElement) {
    check(!this.signal.aborted && isPageCurrent() && !this.parent?.aborted, 'pluginStale')
    check(
      active.size < 24 &&
        (this.purpose !== 'card' || [...active].filter((x) => x.purpose === 'card').length < 16),
      'pluginLimit'
    )
    active.add(this)
    const { frame, token, signal } = this
    frame.sandbox.add('allow-scripts')
    frame.referrerPolicy = 'no-referrer'
    frame.allow =
      "camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; clipboard-read 'none'; clipboard-write 'none'; fullscreen 'none'; usb 'none'"
    frame.title = this.pluginId || t('pluginTools')
    frame.hidden = !container
    frame.style.cssText = 'border:0;max-width:100%;width:100%;height:100%'
    const nonce = crypto.randomUUID().replaceAll('-', '')
    const policy =
      "default-src 'none'; script-src 'nonce-" +
      nonce +
      "'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; font-src 'none'"
    frame.srcdoc =
      '<!doctype html><meta http-equiv="Content-Security-Policy" content="' +
      policy +
      '"><meta name="referrer" content="no-referrer"><style>body{margin:8px;font:14px system-ui;overflow-wrap:anywhere}*{box-sizing:border-box;max-width:100%}</style><body><script nonce="' +
      nonce +
      '">' +
      bridge.replace('INSTANCE_TOKEN', token) +
      '</script></body>'
    frame.onload = () => {
      if (this.loaded) {
        this.destroy()
      }
      this.loaded = true
    }
    this.detach = subscribeOwnership(() => {
      if (!isPageCurrent()) {
        this.destroy()
      }
    })
    window.addEventListener('pagehide', this.destroy, { once: true, signal })
    try {
      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => this.destroy(), 5000)
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timeout)
            reject(new PluginError(t('pluginSandbox')))
          },
          { once: true }
        )
        const ready = (event: MessageEvent) => {
          if (signal.aborted || this.port || !acceptsHandshake(event, frame.contentWindow, token)) {
            return
          }
          clearTimeout(timeout)
          window.removeEventListener('message', ready)
          this.port = event.ports[0]
          this.port.onmessage = (e) => {
            void this.receive(e.data).catch(this.destroy)
          }
          this.port.onmessageerror = this.destroy
          resolve()
        }
        window.addEventListener('message', ready, { signal })
        ;(container ?? document.body).append(frame)
      })
      return validateManifest(
        await this.request('initialize', { source, purpose: this.purpose }, 5000)
      )
    } catch (e) {
      this.destroy()
      throw e
    }
  }
  private async receive(msg: unknown) {
    check(!this.signal.aborted && isPageCurrent(), 'pluginStale')
    const packet = receiveMessage(msg, this.received + 1, this.pending)
    const { id } = packet
    if (packet.kind === 'request') {
      const { method, params } = packet
      check(this.handling < 8, 'pluginLimit')
      this.received = id
      this.handling++
      try {
        check(this.handler && this.purpose !== 'probe', 'pluginDenied')
        const result = await this.handler(method, params)
        this.port?.postMessage({ id, result: result ?? null })
      } catch (e) {
        this.port?.postMessage({
          id,
          error: e instanceof PluginError ? e.message : t('pluginFailed'),
        })
      } finally {
        this.handling--
      }
      return
    }
    const task = this.pending.get(id)
    check(task)
    this.pending.delete(id)
    clearTimeout(task.timer)
    if (packet.failed) {
      task.reject(new PluginError(t('pluginFailed')))
    } else {
      task.resolve(packet.result)
    }
  }
  request(method: Purpose | 'initialize' | 'update', params: unknown, ms = 10000) {
    return new Promise<unknown>((resolve, reject) => {
      check(this.port && !this.signal.aborted && this.pending.size < 8, 'pluginStale')
      const id = ++this.sent
      const timer = ms
        ? window.setTimeout(() => {
            reject(new PluginError(t('pluginTimeout')))
            this.destroy()
          }, ms)
        : 0
      this.pending.set(id, { resolve, reject, timer })
      this.port.postMessage({ id, method, params })
    })
  }
  destroy = () => {
    if (this.signal.aborted) {
      return
    }
    this.controller.abort()
    this.detach()
    this.parent?.removeEventListener('abort', this.destroy)
    active.delete(this)
    this.frame.onload = null
    this.frame.remove()
    this.port?.close()
    this.port = undefined
    for (const item of this.pending.values()) {
      clearTimeout(item.timer)
      item.reject(new PluginError(t('pluginStale')))
    }
    this.pending.clear()
    this.handler = undefined
  }
}
export function revokeInstances(id: string) {
  for (const item of active) {
    if (item.pluginId === id) {
      item.destroy()
    }
  }
}
