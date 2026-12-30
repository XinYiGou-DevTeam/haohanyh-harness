import { check, PluginError } from '../plugins/schema.js'
import { browserData, usagePage } from './pageData.js'
import { transaction, checkEnhanceWriter } from '../plugins/db.js'
import { copyText } from '../../utils/clipboard.js'
import { useChatStore, selectSession, removeSession, renameSession } from '../chat/store.js'
import { loadFile } from '../chat/db.js'
import { exportHistory } from '../chat/backup.js'
import { useSettings } from '../settings.js'
import { getVisibleMessages } from '../chat/branches.js'
import { standaloneText } from '../chat/summarize.js'
import { modelRoute } from '../plugins/model.js'
import { useWorkspace } from '../workspace/store.js'
import { saveSkill, setSkillEnabled, removeSkill, skillSource } from '../harness/skills.js'
import { executeTool } from '../tools/registry.js'
import { ownsStorage } from '../pageOwnership.js'
import { importServers, serverConfig } from './protocol.js'
import { remoteBindings, connect, disconnect } from './mcp.js'
import { useBrowser, command, apply, rpc, refresh } from './browser/client.js'
import { backfillUsage } from './history.js'
import { preview } from './sessionProjection.js'
import { canRequest } from './usage.js'
import { allowed, can, change, state, saveBrowser, type Access } from './state.js'
import { assistantVersion, dataVersion } from './versions.js'
import { validate } from './automation/library.js'
import { existing, readChat, securityView, transcript } from './pageViews.js'
import { limits, type Request, type PageArgs } from './pageApi.js'

export type Review = {
  action:
    | 'session.rename'
    | 'session.remove'
    | 'session.export'
    | 'model.review'
    | 'clipboard.paste'
    | 'page.link'
  summary: string
  initial?: string
}
type PageContext = {
  access: Access
  signal: AbortSignal
  close: () => void
  updates: () => void
  watch: (enabled: boolean) => void
  cancel: (id: number) => void
  review: (details: Review, signal: AbortSignal) => Promise<string | null>
}
async function confirm(ctx: PageContext, details: Review) {
  const answer = await ctx.review(details, ctx.signal)
  check(answer !== null, 'pluginDenied')
  ctx.signal.throwIfAborted()
  await current(ctx)
  return answer
}
export function current({ access, signal }: Pick<PageContext, 'access' | 'signal'>) {
  return transaction(async (tx) => {
    check((await checkEnhanceWriter(tx, access.item)) === dataVersion, 'enhanceSchema')
    check(
      ((await tx.objectStore('enhance').get('revision')) ?? 0) === access.revision,
      'pluginStale'
    )
    check(allowed(access) && ownsStorage() && !signal.aborted, 'pluginStale')
  })
}
function download(name: string, blob?: Blob) {
  const a = document.createElement('a')
  a.download = name
  a.href = blob ? URL.createObjectURL(blob) : '/static/' + name
  a.click()
  if (blob) {
    setTimeout(() => URL.revokeObjectURL(a.href), 30000)
  }
}
async function modelReview(ctx: PageContext, p: PageArgs['model.review']) {
  const { kind, session, prompt, system } = p
  const route = modelRoute(session)
  check(canRequest(kind) && route && useChatStore.getState().activeId === session, 'pluginDenied')
  const abort = new AbortController()
  const signal = AbortSignal.any([abort.signal, ctx.signal, AbortSignal.timeout(90000)])
  const valid = () => {
    const live = modelRoute(session)
    return (
      !signal.aborted &&
      allowed(ctx.access) &&
      canRequest(kind) &&
      live?.id === route.id &&
      live.revision === route.revision &&
      live.apiKey === route.apiKey &&
      live.baseUrl === route.baseUrl &&
      live.model === route.model &&
      live.protocol === route.protocol &&
      useChatStore.getState().activeId === session
    )
  }
  const cancel = () => {
    if (!valid()) {
      abort.abort()
    }
  }
  const stop = useSettings.subscribe(cancel),
    detach = useChatStore.subscribe(cancel)
  try {
    await confirm(
      { ...ctx, signal },
      { action: 'model.review', summary: [route.provider, route.model, system, prompt].join('\n') }
    )
    check(valid(), 'pluginStale')
    const answer = await standaloneText(
      { ...route, signal, kind },
      [{ role: 'user', content: prompt }],
      Math.min(16384, route.output, route.capability.maxOutputTokens ?? 8192),
      system
    )
    check(valid() && answer, 'pluginStale')
    return answer
  } finally {
    stop()
    detach()
  }
}
export async function dispatch(request: Request, ctx: PageContext) {
  const { access, signal } = ctx
  const { method, params: p } = request
  const { servers, skills } = state()
  const server = (id: string) => {
    const found = servers.find((s) => s.id === id)
    check(found, 'pluginStale')
    return found
  }
  const skill = (id: string) => {
    const found = skills.find((s) => s.id === id)
    check(found && id !== 'config', 'pluginStale')
    return found
  }
  const { status, items } = useBrowser.getState()
  switch (method) {
    case 'security.read':
      return securityView(access)
    case 'page.close':
      return ctx.close()
    case 'page.updates':
      return ctx.updates()
    case 'page.downloadAssistant':
      return download('harness-browser-' + assistantVersion + '.zip')
    case 'page.link': {
      const url = new URL(p.url)
      check(url.protocol === 'https:' && !url.username && !url.password, 'pluginURL')
      await confirm(ctx, { action: method, summary: url.href })
      window.open(url.href, '_blank', 'noopener,noreferrer')
      return
    }
    case 'clipboard.copy':
      return copyText(p.text)
    case 'clipboard.paste': {
      await confirm(ctx, { action: method, summary: 'Clipboard → Harness' })
      const text = await navigator.clipboard.readText()
      check(text.length <= 262144, 'pluginLimit')
      return text
    }
    case 'config.patch': {
      const { columns, ...rest } = p
      if (rest.filter && !can('review', access)) {
        const { groupBy, expandedProjects } = state().filter
        check(
          rest.filter.groupBy === groupBy &&
            JSON.stringify(rest.filter.expandedProjects) === JSON.stringify(expandedProjects),
          'pluginDenied'
        )
        rest.filter = { ...rest.filter, groupBy, expandedProjects }
      }
      return change({ ...rest, ...('columns' in p ? { columns: columns ?? undefined } : {}) })
    }
    case 'browser.patch': {
      const before = state().browser
      for (const [id, binding] of Object.entries(p.projects ?? {})) {
        check(
          (Object.hasOwn(before.projects, id) ||
            useWorkspace.getState().workspaces.some((w) => w.id === id)) &&
            (!binding.scene || before.scenes.some((s) => s.name === binding.scene)) &&
            binding.scripts.every((key) => before.scripts.some((s) => s.id === key)),
          'pluginStale'
        )
      }
      for (const script of p.scripts ?? []) {
        const old = before.scripts.find((s) => s.id === script.id)
        const refs = new Set([
          old?.created?.session,
          old?.session,
          ...(old?.history.map((h) => h.session) ?? []),
        ])
        for (const id of [
          script.created?.session,
          script.session,
          ...script.history.map((h) => h.session),
        ]) {
          if (id && !refs.has(id)) {
            existing(id)
          }
        }
      }
      return saveBrowser(browserData(p, before))
    }
    case 'mcp.save': {
      const { id, keepToken, ...input } = p
      const old = id ? server(id) : undefined
      check(old || servers.length < 32, 'pluginLimit')
      const next = serverConfig(
        { ...input, token: keepToken && old?.url === p.url ? old.token : p.token },
        old
      )
      if (servers.some((s) => s.id !== id && s.name === next.name)) {
        throw new PluginError('duplicate')
      }
      return change({
        servers: old ? servers.map((s) => (s === old ? { ...s, ...next } : s)) : [...servers, next],
      })
    }
    case 'mcp.import':
      return change({ servers: importServers(p.text, servers) })
    case 'mcp.remove':
      return change({ servers: servers.filter((s) => s.id !== p.id) })
    case 'mcp.connect':
      return connect(server(p.id), p.refresh)
    case 'mcp.disconnect':
      return disconnect(server(p.id).id)
    case 'mcp.call': {
      const binding = remoteBindings(new Set(), 'automation').find(
        (x) => x.definition.name === p.name
      )
      check(
        binding &&
          binding.current() &&
          binding.mcp &&
          useChatStore.getState().activeId === p.session,
        'pluginDenied'
      )
      const result = await executeTool(
        { id: crypto.randomUUID(), name: p.name, type: 'tool_use', input: JSON.parse(p.input) },
        {
          permission: 'ask',
          signal,
          bindings: [binding],
          declared: [binding.definition],
          scope: {
            sessionId: p.session,
            messageId: crypto.randomUUID(),
            usage: { calls: 0 },
            publishUsage: () => {},
          },
        }
      )
      return { status: result.status, content: result.content }
    }
    case 'skill.read':
      return skillSource(skill(p.id).id)
    case 'skill.save':
      return saveSkill(p.text, p.source, p.id ? skill(p.id) : undefined)
    case 'skill.enable':
      return setSkillEnabled(skill(p.id).id, p.enabled)
    case 'skill.remove':
      return removeSkill(skill(p.id).id)
    case 'usage.list':
      return usagePage(p)
    case 'usage.backfill':
      return backfillUsage(signal)
    case 'session.previews':
      return Promise.all(p.ids.map(async (id) => preview(await readChat(id))))
    case 'session.turns':
      return transcript(p.id)
    case 'session.file': {
      const messages = getVisibleMessages(await readChat(p.id))
      const file = messages
        .flatMap((m) => (m.role === 'user' ? m.files : []))
        .find((f) => f.id === p.file)
      check(file, 'pluginDenied')
      const blob = await loadFile(file.id)
      check(blob && blob.size <= limits.output && allowed(access) && !signal.aborted, 'pluginLimit')
      download(file.name, blob)
      return
    }
    case 'session.open':
      existing(p.id)
      selectSession(p.id)
      ctx.close()
      return
    case 'session.rename': {
      const old = existing(p.id)
      const title = await confirm(ctx, { action: method, summary: old.title, initial: old.title })
      check(title.trim() && title.length <= 512 && existing(p.id) === old, 'pluginStale')
      renameSession(p.id, title.trim())
      return
    }
    case 'session.remove':
    case 'session.export': {
      const rows = p.ids.map(existing)
      await confirm(ctx, {
        action: method,
        summary: rows.map((r) => r.title + ' · ' + r.id).join('\n'),
      })
      check(
        rows.every((r) => existing(r.id) === r),
        'pluginStale'
      )
      if (method === 'session.export') {
        const { blob, name } = await exportHistory(new Set(p.ids))
        await current(ctx)
        download(name, blob)
        return true
      }
      for (const row of rows) {
        await current(ctx)
        check(existing(row.id) === row, 'pluginStale')
        if (!(await removeSession(row.id))) {
          return false
        }
      }
      return true
    }
    case 'assistant.watch':
      return ctx.watch(p.enabled)
    case 'assistant.refresh':
      return refresh()
    case 'assistant.settings':
      return command('settings')
    case 'assistant.disconnect':
      return command('disconnect')
    case 'assistant.options':
      check(
        items.some((i) => i.id === p.id && i.enabled && i.options),
        'pluginDenied'
      )
      return command('options', p.id)
    case 'assistant.apply':
      check(status?.manage, 'pluginDenied')
      return apply(p.states, p.mode)
    case 'assistant.revoke':
      return command('revoke', p)
    case 'assistant.run':
    case 'assistant.check':
    case 'assistant.pick':
    case 'assistant.trial': {
      const site = status?.sites?.find((s) => s.id === p.id)
      check(site, 'pluginDenied')
      if (method === 'assistant.run') {
        check(site.run && site.site === p.plan.site, 'pluginDenied')
        return rpc('run', { id: p.id, plan: validate(p.plan) }, 245000, signal)
      }
      if (method === 'assistant.trial') {
        check(site.trial, 'pluginDenied')
        return rpc('trial', p, 245000, signal)
      }
      check(site.pick, 'pluginDenied')
      return rpc(method === 'assistant.pick' ? 'pick' : 'check', p, 100000, signal)
    }
    case 'model.review':
      return modelReview(ctx, p)
    case 'cancel':
      return ctx.cancel(p.request)
  }
}
