import { addModelAliases, customBase } from '../../services/connections.js'
import type { ProviderDraft } from '../../services/models/detectionJobs.js'
import {
  providerCatalog,
  validProviderId,
  type ProviderPreset,
} from '../../services/models/registry.js'
import type { Connection } from '../../services/settings.js'

export function newDraft(id: string, preset?: ProviderPreset): ProviderDraft {
  return {
    mode: preset ? 'catalog' : 'custom',
    key: '',
    draft: {
      id,
      name: preset?.name ?? '',
      providerId: preset?.id,
      protocol: preset?.protocol ?? 'openai',
      baseUrl: preset?.baseUrl ?? '',
      key: '',
      models: [],
    },
  }
}

export function providerIdError(id: string, connections: Connection[]) {
  if (!validProviderId(id)) {
    return 'uiProviderIdInvalid'
  }
  if (
    providerCatalog.some((p) => p.id === id) ||
    connections.some((c) => (c.providerId ?? c.id).toLowerCase() === id)
  ) {
    return 'uiProviderIdTaken'
  }
  return undefined
}

export function manualModelIds(value = '') {
  return [
    ...new Set(
      value
        .split(/[,，\r\n]+/)
        .map((id) => id.trim())
        .filter(Boolean)
    ),
  ]
}

export function withManualModels(c: Connection, ids: string[], manualOnly: boolean) {
  const next = addModelAliases(manualOnly ? { ...c, enabledModels: [] } : c, ids)
  // A missing directory endpoint says nothing about support for an explicitly named model.
  if (c.status === 'unavailable' && !c.catalog?.length && !c.checks?.length) {
    next.status = undefined
    next.error = undefined
  }
  return next
}

export function targetUrl(draft: Connection) {
  try {
    return draft.managed ? draft.baseUrl : customBase(draft.baseUrl)
  } catch {
    return ''
  }
}

// Never reuse credentials or a checked catalog across endpoints. Restoring a missing
// key on an existing connection keeps its ID and selection, but invalidates checks.
export function providerCandidate(item: Connection, form: ProviderDraft) {
  const { draft, key, mode, preview } = form
  const baseUrl = targetUrl(draft)
  const sameUrl = mode === 'edit' && baseUrl === item.baseUrl
  const token = key.trim() || (sameUrl ? item.key : '')
  const sameRoute = sameUrl && draft.protocol === item.protocol
  const fillingKey = sameRoute && !item.key && !!token
  const changed = !sameRoute || (!fillingKey && token !== item.key)
  const connection: Connection = {
    ...(preview ??
      (changed
        ? {
            id: mode === 'edit' && !item.managed ? crypto.randomUUID() : item.id,
            models: [],
            managed: item.managed,
            upstreamBaseUrl: item.upstreamBaseUrl,
            visionModels: item.visionModels,
            revision: item.revision,
          }
        : item)),
    providerId: draft.providerId,
    baseUrl,
    name: draft.name.trim() || (mode === 'custom' ? (draft.providerId ?? '') : ''),
    key: token,
    protocol: draft.protocol,
    ...(fillingKey && !preview ? { checks: undefined } : {}),
  }
  return { connection, changed, fillingKey }
}
