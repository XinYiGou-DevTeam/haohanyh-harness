import { browserData } from './pageData.js'
import { useChatStore } from '../chat/store.js'
import { useWorkspace } from '../workspace/store.js'
import { useSettings } from '../settings.js'
import { useImageStore } from '../images/store.js'
import { sessionImageModels } from '../chat/sessionGroups.js'
import { toSessionSummary } from '../chat/types.js'
import { loadSession } from '../chat/db.js'
import { modelRoute } from '../plugins/model.js'
import { installed } from '../plugins/manager.js'
import { check } from '../plugins/schema.js'
import { isKeyVaultUnlocked } from '../keyVault.js'
import { ownsStorage } from '../pageOwnership.js'
import {
  assistantSupports,
  assistantVersion,
  browserProtocol,
  dataVersion,
  enhanceVersion,
  hostApi,
  pageVersion,
  releases,
  reviewed,
} from './versions.js'
import { state, can, type Access } from './state.js'
import { useLinks, remoteBindings } from './mcp.js'
import { useBrowser } from './browser/client.js'
import { sessionTurns } from './sessionProjection.js'

export function securityView(access: Access) {
  const { id, version, generation } = access.item
  const live = installed(id)
  const { status } = useBrowser.getState()
  return {
    id,
    version,
    generation,
    owner: ownsStorage(),
    permissions: ['enhance'],
    capabilities: releases.flatMap((r) => [...r.adds]).filter((k) => can(k, access)),
    enhanceVersion,
    pageVersion: access.pageVersion ?? access.item.manifest.enhancePage ?? pageVersion,
    hostApi,
    dataVersion,
    assistantVersion,
    browserProtocol,
    assistant: {
      version: status?.version,
      extensions: assistantSupports(status, 'extensions'),
      automation: assistantSupports(status, 'automation'),
      read: !!status?.read,
      manage: !!status?.manage,
    },
    offline: live?.offline,
    marketVersion: live?.marketVersion,
    update: live?.update?.version,
    unreviewed:
      !!live?.update && reviewed(live.update.version ?? '')?.sha256 !== live.update.sha256,
  }
}
export function pageViews(access: Access) {
  const { servers, skills, slash, logging, range, columns, from, to, filter, revision, browser } =
    state()
  const { groupBy, expandedProjects, search, model, mode, sort, ascending } = filter
  const settingsFilter: typeof filter = {
    groupBy,
    expandedProjects,
    search,
    model,
    mode,
    sort,
    ascending,
    from: filter.from,
    to: filter.to,
  }
  const { activeId, sessions, streaming, ready, importingHistory } = useChatStore.getState()
  const images = sessionImageModels(useImageStore.getState().tasks)
  const work = useWorkspace.getState()
  const settings = useSettings.getState()
  const route = activeId ? modelRoute(activeId) : undefined
  const links = Object.fromEntries(
    Object.entries(useLinks.getState().links).map(([key, { pending, error, tools }]) => [
      key,
      { pending: !!pending, error, tools },
    ])
  )
  const { items, status, busy, checking, message } = useBrowser.getState()
  const companion = can('extensions', access)
    ? {
        items: status?.read
          ? items.map(
              ({
                id,
                name,
                description,
                version,
                enabled,
                icon,
                reason,
                options,
                homepageUrl,
                permissions,
                hostPermissions,
                installType,
              }) => ({
                id,
                name,
                description,
                version,
                enabled,
                icon,
                reason,
                options,
                homepageUrl,
                permissions,
                hostPermissions,
                installType,
              })
            )
          : [],
        status: status && {
          version: status.version,
          protocol: status.protocol,
          capabilities: status.capabilities,
          read: status.read,
          manage: status.manage,
          sites: can('automation', access)
            ? status.sites?.map(({ id, tab, site, pick, run, trial }) => ({
                id,
                tab,
                site,
                pick,
                run,
                trial,
              }))
            : [],
        },
        busy,
        checking,
        message,
      }
    : { items: [], status: undefined, busy: false, checking: false, message: '' }
  return {
    security: securityView(access),
    enhance: {
      servers: servers.map(({ id, name, url, enabled, disabled, token }) => ({
        id,
        name,
        url,
        enabled,
        disabled,
        hasToken: !!token,
      })),
      skills: skills.map(({ id, name, description, enabled, source }) => ({
        id,
        name,
        description,
        enabled,
        source,
      })),
      slash,
      logging,
      range,
      columns,
      from,
      to,
      filter: settingsFilter,
      revision,
      browser: browserData(browser) as typeof browser,
    },
    chat: {
      activeId,
      ready,
      importingHistory,
      streaming: Object.fromEntries(Object.keys(streaming).map((id) => [id, true])),
      sessions: sessions.map((row) => ({
        ...toSessionSummary(row),
        usedModels: [...new Set([...(row.usedModels ?? []), ...(images.get(row.id) ?? [])])],
      })),
    },
    workspaces: {
      activeId: work.activeId,
      workspaces: work.workspaces.map(({ id, name }) => ({ id, name })),
    },
    preferences: {
      locale: settings.locale,
      theme: document.body.classList.contains('dark') ? 'dark' : 'light',
      configured: !!settings.connections.length,
      locked: settings.saveKeysInBrowser && !isKeyVaultUnlocked(),
      route: route ? { provider: route.provider, model: route.model } : undefined,
    },
    mcp: {
      links,
      tools: remoteBindings(new Set(), 'automation').map((b) => ({ definition: b.definition })),
    },
    companion,
  }
}
export type PageViews = ReturnType<typeof pageViews>
export function existing(id: string) {
  const chat = useChatStore.getState()
  const summary = chat.sessions.find((row) => row.id === id)
  check(!chat.importingHistory && summary, 'pluginStale')
  return summary
}
export async function readChat(id: string) {
  existing(id)
  const { sessionCache } = useChatStore.getState()
  const session = Object.hasOwn(sessionCache, id) ? sessionCache[id] : await loadSession(id)
  check(session?.id === id, 'pluginStale')
  return session
}
export async function transcript(id: string) {
  const turns = sessionTurns(await readChat(id), (zh, en) =>
    useSettings.getState().locale === 'en-US' ? en : zh
  )
  const answers = new Set(turns.flatMap((turn) => turn.answers.map((a) => a.id)))
  const assets = useImageStore
    .getState()
    .assets.filter(
      (a) =>
        a.sessionId === id &&
        a.messageId &&
        answers.has(a.messageId) &&
        a.dataUrl.startsWith('data:image/')
    )
    .map(({ id, dataUrl, messageId, sessionId, prompt, parameters }) => ({
      id,
      dataUrl,
      messageId,
      sessionId,
      prompt,
      parameters: { outputFormat: parameters.outputFormat },
    }))
  return { turns, assets }
}
