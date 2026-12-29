import { create } from 'zustand'
import { getChatModelContext, useSettings } from '../settings.js'
import { getSessionSettings, useChatStore } from '../chat/store.js'
import { settingsForModels } from '../chat/sessionModels.js'
import { standaloneText } from '../chat/summarize.js'
import { canSelectModel } from '../connections.js'
import type { PluginUsage, Scope } from './catalog.js'
import { bounded, check, jsonSize, record, PluginError } from './schema.js'
import { translateCurrentMessage as t } from '../../i18n/messages.js'
import { isKeyVaultUnlocked } from '../keyVault.js'

const busy = new Set<string>()
const last = new Map<string, number>()
export const usePageUsage = create<{ usage: Record<string, PluginUsage> }>(() => ({ usage: {} }))
export function modelRoute(sessionId: string, model?: string) {
  const selected = useChatStore.getState().sessionCache[sessionId]?.models?.chat
  if (!selected) {
    return
  }
  const s = model
    ? settingsForModels({ chat: { ...selected, model } })
    : getSessionSettings(sessionId)
  const c = s.connections.find((entry) => entry.id === s.chatId)
  if (
    !c ||
    s.chatModel !== (model ?? selected.model) ||
    (selected.connectionId && selected.connectionId !== c.id) ||
    !s.apiKey ||
    !canSelectModel(c, 'chat', s.chatModel) ||
    (!c.managed && s.saveKeysInBrowser && !isKeyVaultUnlocked())
  ) {
    return
  }
  return {
    baseUrl: s.baseUrl,
    apiKey: s.apiKey,
    model: s.chatModel,
    protocol: s.chatProtocol,
    revision: c.revision,
    id: c.id,
    sessionId,
    provider: c.name,
    capability: getChatModelContext(s).cap,
    output: s.maxOutputTokens,
  }
}
export function modelAccess(id: string, sessionId: string, scope?: Scope, submitted?: () => void) {
  const initial = modelRoute(sessionId)
  const bound = scope?.route
  let calls = 0
  return async (
    raw: unknown,
    signal: AbortSignal,
    confirm: (summary: string) => Promise<boolean>
  ) => {
    record(raw, ['messages', 'model'])
    jsonSize(raw, 32768)
    if ('model' in raw) {
      bounded(raw.model, 256)
    }
    check(Array.isArray(raw.messages) && raw.messages.length >= 1 && raw.messages.length <= 16)
    const messages = raw.messages.map((m: unknown) => {
      record(m, ['role', 'content'])
      bounded(m.content, 16000)
      check(m.role === 'user' || m.role === 'assistant')
      return { role: m.role as 'user' | 'assistant', content: m.content }
    })
    const route = modelRoute(sessionId, raw.model as string | undefined)
    const valid = () => {
      const live = modelRoute(sessionId, route?.model)
      return (
        route &&
        initial &&
        live &&
        (!bound ||
          (bound.connectionId === initial.id &&
            bound.revision === initial.revision &&
            bound.model === initial.model &&
            bound.protocol === initial.protocol &&
            bound.baseUrl === initial.baseUrl)) &&
        initial.id === route.id &&
        initial.revision === route.revision &&
        initial.baseUrl === route.baseUrl &&
        initial.apiKey === route.apiKey &&
        live.revision === route.revision &&
        live.apiKey === route.apiKey &&
        live.id === route.id &&
        live.protocol === route.protocol &&
        live.baseUrl === route.baseUrl &&
        modelRoute(sessionId)?.model === initial.model
      )
    }
    check(
      route &&
        valid() &&
        !busy.has(id) &&
        (scope ? calls < 5 && scope.usage.calls < 12 : Date.now() - (last.get(id) ?? 0) >= 5000),
      'pluginModel'
    )
    busy.add(id)
    const controller = new AbortController()
    const revoke = () => {
      if (!valid()) {
        controller.abort()
      }
    }
    const detach = useSettings.subscribe(revoke),
      stop = useChatStore.subscribe(revoke)
    try {
      if (!scope) {
        check(
          await confirm(route.model + '\n' + messages.map((m) => m.content).join('\n')),
          'pluginDenied'
        )
        last.set(id, Date.now())
      }
      check(valid() && !signal.aborted && !controller.signal.aborted, 'pluginModel')
      const usage = scope?.usage ?? {
        ...usePageUsage.getState().usage[id],
        calls: usePageUsage.getState().usage[id]?.calls ?? 0,
      }
      const publish = () => {
        if (scope) {
          scope.publishUsage()
        } else {
          usePageUsage.setState((s) => ({ usage: { ...s.usage, [id]: { ...usage } } }))
        }
      }
      calls++
      submitted?.()
      usage.calls++
      publish()
      let input: number | undefined, output: number | undefined
      const combined = AbortSignal.any([signal, controller.signal, AbortSignal.timeout(45000)])
      const text = await standaloneText(
        { ...route, signal: combined },
        messages,
        Math.min(2048, route.output, route.capability.maxOutputTokens ?? 2048),
        undefined,
        (m) => {
          input = m.input ?? input
          output = m.output ?? output
        }
      ).catch(() => {
        throw new PluginError(t('pluginModel'))
      })
      check(valid() && text && !combined.aborted, 'pluginModel')
      if (input !== undefined) {
        usage.input = (usage.input ?? 0) + input
      }
      if (output !== undefined) {
        usage.output = (usage.output ?? 0) + output
      }
      publish()
      return { text: text.slice(0, 32768) }
    } finally {
      detach()
      stop()
      busy.delete(id)
    }
  }
}
