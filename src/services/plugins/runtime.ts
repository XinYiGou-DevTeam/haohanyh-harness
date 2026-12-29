import { trackActivation } from '../enhance/state.js'
import { startEnhance } from '../enhance/start.js'
import { remoteBindings } from '../enhance/mcp.js'
import { useSettings } from '../settings.js'
import { useChatStore } from '../chat/store.js'
import type { ToolResultPart } from '../chat/types.js'
import { getDraft, setDraftContent } from '../chat/drafts.js'
import { authorized, useWorkspace } from '../workspace/store.js'
import { confirmToolUse, type Preview } from '../tools/confirmation.js'
import { PluginDenied, type ToolContext } from '../tools/registry.js'
import type { ToolUseBlock } from '../api/types.js'
import { bindCatalog, type Binding } from './catalog.js'
import { dimensions, pluginResult } from './contract.js'
import { storage, type Installed } from './db.js'
import { active, initPlugins, installed, lease, usePlugins, verifiedSource } from './manager.js'
import { check, bounded } from './schema.js'
import { Sandbox } from './sandbox.js'
import { fileOperation } from './files.js'
import { pluginFetch } from './network.js'
import { modelAccess } from './model.js'

const queues = new Map<string, Promise<void>>()
async function serial<T>(id: string, signal: AbortSignal, run: () => Promise<T>) {
  const previous = queues.get(id) ?? Promise.resolve()
  // A stopped session must not wait for another session's confirmation. Keep its
  // place in the queue until the preceding task ends so later calls cannot overlap.
  let started = false
  const task = previous.then(() => {
    started = true
    signal.throwIfAborted()
    return run()
  })
  const tail = task.then(
    () => {},
    () => {}
  )
  queues.set(id, tail)
  void tail.then(() => {
    if (queues.get(id) === tail) {
      queues.delete(id)
    }
  })
  let detach = () => {}
  try {
    const stopped = new Promise<never>((_, reject) => {
      signal.throwIfAborted()
      const cancel = () => {
        if (!started) {
          reject(signal.reason)
        }
      }
      signal.addEventListener('abort', cancel, { once: true })
      detach = () => signal.removeEventListener('abort', cancel)
    })
    return await Promise.race([task, stopped])
  } finally {
    detach()
  }
}
function environment(item: Installed) {
  const s = useSettings.getState()
  return {
    config: installed(item.id)?.config ?? item.config,
    locale: s.locale === 'zh-CN' ? 'zh' : 'en',
    theme:
      s.themePreference === 'system'
        ? matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light'
        : s.themePreference,
  }
}
type Task = { call: ToolUseBlock; context: ToolContext; touch: () => void }
async function start(
  box: Sandbox,
  item: Installed,
  current: () => boolean,
  sessionId: string | undefined,
  container?: HTMLElement,
  task?: Task,
  part?: ToolResultPart
) {
  const { purpose, signal } = box
  check(!signal.aborted && current(), 'pluginStale')
  const { permissions: p } = item.manifest
  const scope = task?.context.scope
  const session = () => (sessionId ? useChatStore.getState().sessionCache[sessionId] : undefined)
  const bound = session()?.workspaceId
  const initial = useWorkspace.getState()
  const folder = initial.workspaces.find((w) => w.id === bound)
  const fs = task
    ? task.context.fs
    : bound === initial.activeId && (!part || part.workspaceId)
      ? folder?.fs
      : undefined
  // A queued tool keeps the workspace of the original request, including no workspace.
  const workspaceId = task ? scope?.workspaceId : fs ? bound : undefined
  if (part) {
    check(
      part.plugin?.sessionId === sessionId &&
        (part.observation === 'workspace'
          ? !!workspaceId && part.workspaceId === workspaceId
          : part.observation === 'pure' && !part.workspaceId),
      'pluginStale'
    )
  }
  const valid = () =>
    current() &&
    !useChatStore.getState().importingHistory &&
    !signal.aborted &&
    (!sessionId || !!session()) &&
    ((!part?.workspaceId && purpose === 'card') || session()?.workspaceId === bound) &&
    (purpose === 'tool' || (useChatStore.getState().activeId ?? undefined) === sessionId) &&
    (purpose !== 'page' || usePlugins.getState().page === item.id)
  const verify = async () => !!p.files && valid() && (await authorized(workspaceId, fs)) && valid()
  const complete =
    p.model && sessionId
      ? modelAccess(item.id, sessionId, scope, task?.context.submitted)
      : undefined
  if (task && p.files) {
    check(!fs || (workspaceId && workspaceId === bound && folder?.fs === fs), 'pluginStale')
  }
  const revoke = usePlugins.subscribe(() => {
    if (!valid()) {
      box.destroy()
    }
  })
  const stop = useChatStore.subscribe(() => {
    if (!valid()) {
      box.destroy()
    }
  })
  const detach =
    fs && p.files
      ? useWorkspace.subscribe((s) => {
          if (!s.workspaces.some((w) => w.fs === fs) || (purpose !== 'tool' && s.fs !== fs)) {
            box.destroy()
          }
        })
      : undefined
  signal.addEventListener(
    'abort',
    () => {
      stop()
      revoke()
      detach?.()
    },
    { once: true }
  )
  check(!signal.aborted, 'pluginStale')
  const code = await verifiedSource(item, valid, signal)
  if (p.files && workspaceId) {
    check(await verify(), 'pluginSensitive')
  }
  const manifest = await box.initialize(code, container)
  check(valid() && JSON.stringify(manifest) === JSON.stringify(item.manifest), 'pluginStale')
  let remaining = 60000,
    started = 0,
    timer = 0,
    denied = false,
    timedOut = false
  const resume = () => {
    if (task && !signal.aborted) {
      started = performance.now()
      timer = window.setTimeout(() => {
        timedOut = true
        box.destroy()
      }, remaining)
    }
  }
  const pause = () => {
    if (task) {
      clearTimeout(timer)
      remaining -= performance.now() - started
    }
  }
  const ask = async (call: ToolUseBlock, kind?: Preview['kind']) => {
    check(valid() && sessionId, 'pluginDenied')
    pause()
    const timeout = window.setTimeout(() => {
      timedOut = true
      box.destroy()
    }, 180000)
    try {
      const allowed = await confirmToolUse(scope?.messageId ?? box.token, call, signal, {
        plugin: item.name,
        session: session()?.title || sessionId,
        folder: folder?.name,
        parentId: task?.call.id,
        modal: !task || !!kind,
        kind,
      })
      return allowed && valid()
    } finally {
      clearTimeout(timeout)
      resume()
    }
  }
  let resized = 0,
    requests = 0,
    windowStart = 0
  let queue = Promise.resolve()
  const handle = async (method: string, args: unknown[]) => {
    check(valid() && !denied, 'pluginStale')
    const [a, b] = args
    if (method === 'resize') {
      check(
        container &&
          args.length === 2 &&
          dimensions({ width: a, height: b }) &&
          Date.now() - resized >= 80
      )
      resized = Date.now()
      container.style.flex = 'none'
      container.style.minHeight = '0'
      container.style.width = String(a) + 'px'
      container.style.height = String(b) + 'px'
      return null
    }
    check(purpose !== 'card', 'pluginDenied')
    switch (method) {
      case 'get':
      case 'set': {
        bounded(a, 128)
        check(args.length === (method === 'get' ? 1 : 2))
        if (p.files && workspaceId) {
          check(await verify(), 'pluginSensitive')
          task?.touch()
        }
        if (method === 'set') {
          task?.context.submitted?.()
        }
        return storage(item, workspaceId, a, method === 'set' ? { value: b } : undefined, valid)
      }
      case 'fetch':
        check(p.network?.length && args.length <= 2, 'pluginDenied')
        task?.context.submitted?.()
        return pluginFetch(p.network, a, b === undefined ? {} : b, signal)
      case 'complete':
        check(
          complete &&
            args.length === 1 &&
            (purpose !== 'page' || document.activeElement === box.frame),
          'pluginModel'
        )
        return complete(a, signal, (content) =>
          ask(
            { type: 'tool_use', name: 'complete', id: crypto.randomUUID(), input: { content } },
            'model'
          )
        )
      case 'sendMessage': {
        bounded(a, 16000)
        check(
          p.sendMessage &&
            args.length === 1 &&
            sessionId &&
            useChatStore.getState().activeId === sessionId,
          'pluginDenied'
        )
        const previous = getDraft(sessionId).text
        check(
          (await ask(
            {
              type: 'tool_use',
              name: 'sendMessage',
              id: crypto.randomUUID(),
              input: { content: a },
            },
            previous ? 'append' : 'draft'
          )) &&
            useChatStore.getState().activeId === sessionId &&
            getDraft(sessionId).text === previous,
          'pluginDenied'
        )
        task?.context.submitted?.()
        setDraftContent(sessionId, {
          text: previous ? previous + '\n' + a : a,
          skillRefs: getDraft(sessionId).skillRefs,
        })
        return true
      }
      case 'listDir':
      case 'readFile':
      case 'writeFile':
      case 'editFile': {
        const context: ToolContext = {
          fs,
          signal,
          verify,
          submitted: task?.context.submitted,
          get permission() {
            return session()?.permissionMode ?? 'ask'
          },
          confirm: (call) => ask(call),
        }
        try {
          return await fileOperation(method, args, p.files, context, task?.touch ?? (() => {}))
        } catch (error) {
          if (error instanceof PluginDenied && task) {
            denied = true
            box.destroy()
          }
          throw error
        }
      }
      default:
        check(false, 'pluginDenied')
    }
  }
  box.handler = (method, args) => {
    if (Date.now() - windowStart >= 1000) {
      windowStart = Date.now()
      requests = 0
    }
    check(++requests <= 200, 'pluginLimit')
    const op = queue.then(() => handle(method, args))
    queue = op.then(
      () => {},
      () => {}
    )
    return op
  }
  let state = environment(item)
  const update = () => {
    const next = environment(item)
    if (valid() && JSON.stringify(next) !== JSON.stringify(state)) {
      state = next
      void box.request('update', state).catch(box.destroy)
    }
  }
  const media = matchMedia('(prefers-color-scheme: dark)')
  media.addEventListener('change', update, { signal })
  const unwatch = [useSettings.subscribe(update), usePlugins.subscribe(update)]
  signal.addEventListener(
    'abort',
    () => {
      for (const unsub of unwatch) {
        unsub()
      }
      clearTimeout(timer)
    },
    { once: true }
  )
  resume()
  try {
    const result = part
      ? { text: part.content, data: part.plugin?.data, card: part.plugin?.card }
      : undefined
    const raw = await box.request(
      purpose,
      { state, result, name: task?.call.name, input: task?.call.input },
      task ? 0 : 10000
    )
    if (task) {
      await queue
      check(valid(), 'pluginStale')
      return pluginResult(raw, manifest.renderCard)
    }
    return undefined
  } catch (e) {
    if (denied) {
      throw new PluginDenied()
    }
    check(!timedOut, 'pluginTimeout')
    throw e
  }
}
export async function display(
  item: Installed,
  container: HTMLElement,
  signal: AbortSignal,
  sessionId?: string,
  part?: ToolResultPart
) {
  const box = new Sandbox(part ? 'card' : 'page', item.id, signal)
  try {
    await start(box, item, lease(item), sessionId, container, undefined, part)
    return box
  } catch (e) {
    box.destroy()
    throw e
  }
}
function bindings(item: Installed): Binding[] {
  const { id, name, version, source, sha256 } = item
  const { permissions: p } = item.manifest
  const current = lease(item)
  const grants: Binding['facts']['grants'] = []
  if (p.files) {
    grants.push(p.files)
  }
  for (const key of ['network', 'model', 'sendMessage'] as const) {
    if (p[key]) {
      grants.push(key)
    }
  }
  return item.manifest.tools.map(({ requiresWorkspace, ...definition }) => ({
    ref: { id, name, version, source, sha256 },
    current,
    definition,
    requiresWorkspace: requiresWorkspace ?? !!p.files,
    facts: { name: definition.name, grants },
    run(call, context, touch) {
      return serial(id, context.signal, async () => {
        check(current() && !context.signal.aborted && context.scope, 'pluginStale')
        const box = new Sandbox('tool', id, context.signal)
        try {
          const value = await start(box, item, current, context.scope.sessionId, undefined, {
            call,
            context,
            touch,
          })
          check(value, 'pluginFailed')
          return value
        } finally {
          box.destroy()
        }
      })
    },
  }))
}
export function startPlugins() {
  startEnhance()
  bindCatalog(() => {
    const list = usePlugins.getState().items.filter(active).flatMap(bindings)
    return list.concat(remoteBindings(new Set(list.map((b) => b.definition.name))))
  })
  trackActivation(initPlugins())
}
