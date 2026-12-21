import { createId } from '../../utils/id.js'
import { portableBase, updateConnections } from '../connections.js'
import { replaceProfiles, scopedKey, useSettings, type Connection } from '../settings.js'
import { readCCSwitch, writeCCSwitch } from './ccSwitch.js'
import { readMagpie, writeMagpie, openMagpie } from './magpie.js'
import {
  array,
  cleanAsset,
  maxBytes,
  maxConnections,
  maxModels,
  nativeFormat,
  record,
  unique,
  type Asset,
  type AssetFormat,
  type Profile,
} from './schema.js'

export type Preview = {
  format: AssetFormat
  assets: Asset[]
  skipped: number
  merging: (selected: number[], connections: Connection[]) => Set<number>
}
class AssetError extends Error {}

export async function parseAssets(file: Blob, pass = ''): Promise<Preview> {
  if (file.size > maxBytes) {
    throw new AssetError('limit')
  }
  const text = (await file.text()).trim()
  let format: AssetFormat, source: Iterable<unknown> | AsyncIterable<unknown>
  if (text.startsWith('{')) {
    let doc = record(JSON.parse(text))
    if (doc.format === nativeFormat && doc.version === 1) {
      format = 'native'
      source = array(doc.connections)
    } else {
      if (doc.format === 'magpie-backup') {
        if (!pass) {
          throw new AssetError('password')
        }
        doc = await openMagpie(doc, pass)
      } else if (doc.format || !Array.isArray(doc.providers)) {
        throw new AssetError('file')
      }
      format = 'magpie'
      source = readMagpie(doc)
    }
  } else {
    format = 'cc-switch'
    source = readCCSwitch(text)
  }
  let skipped = 0,
    count = 0
  const assets: Asset[] = []
  for await (const item of source) {
    if (assets.length >= maxConnections) {
      throw new AssetError('limit')
    }
    try {
      const asset = cleanAsset(item)
      count += asset.models.length
      assets.push(asset)
    } catch {
      skipped++
    }
    if (count > maxModels) {
      throw new AssetError('limit')
    }
  }
  if (!assets.length && !skipped) {
    throw new AssetError('file')
  }
  function merging(selected: number[], connections: Connection[]) {
    const seen = new Set(connections.filter((c) => !c.managed).map(identity))
    const checked = new Set(selected)
    const matches = new Set<number>()
    assets.forEach((asset, i) => {
      const key = identity(asset)
      if (seen.has(key)) {
        matches.add(i)
      }
      if (checked.has(i)) {
        seen.add(key)
      }
    })
    return matches
  }
  return { format, assets, skipped, merging }
}

function portable(c: Connection, includeKeys: boolean) {
  const state = useSettings.getState()
  const profiles: Profile[] = []
  for (const id of c.models) {
    const scope = scopedKey(c, id)
    const manual = state.modelOverrides[scope],
      params = state.modelParameters[scope]
    if (manual || params) {
      profiles.push({ id, manual, params })
    }
  }
  const selected = {
    chat: state.chatId === c.id ? state.chatModel || undefined : undefined,
    image: state.imageId === c.id ? state.imageModel || undefined : undefined,
  }
  const declaredVision = new Set(c.managed && c.protocol === 'openai' ? c.visionModels : [])
  const infoById = new Map(c.catalog?.map((m) => [m.id, m]))
  const catalog = declaredVision.size
    ? c.models.map((id) => {
        const info = infoById.get(id)
        return declaredVision.has(id)
          ? { ...info, id, capabilities: { supportsVision: true, ...info?.capabilities } }
          : (info ?? { id })
      })
    : c.catalog
  return cleanAsset({
    ...c,
    catalog,
    baseUrl: portableBase(c),
    key: includeKeys && !c.managed ? c.key : '',
    profiles,
    selected,
  })
}

export async function exportAssets(
  format: AssetFormat,
  connections: Connection[],
  includeKeys = false,
  pass = ''
) {
  if (!connections.length) {
    throw new AssetError('empty')
  }
  const selected = connections.map((c) => portable(c, includeKeys))
  const assets = selected.map((a, i) => ({ ...a, id: connections[i].id }))
  const content =
    format === 'cc-switch'
      ? writeCCSwitch(assets)
      : JSON.stringify(
          format === 'magpie'
            ? await writeMagpie(assets, pass)
            : {
                format: nativeFormat,
                version: 1,
                created: new Date().toISOString(),
                connections: selected,
              },
          null,
          2
        )
  const name = {
    native: 'haohanyh-models.json',
    'cc-switch': 'cc-switch.sql',
    magpie: 'haohanyh.magpie-backup',
  }[format]
  return {
    name,
    blob: new Blob([content], {
      type: format === 'cc-switch' ? 'application/sql' : 'application/json',
    }),
  }
}

function identity(c: Asset) {
  return JSON.stringify([c.protocol, c.baseUrl, c.key, c.key ? '' : c.name])
}

// Recheck against the live state on confirmation. Preserve existing credentials,
// active selections, manual overrides and explicitly deselected models.
export function importAssets(assets: Asset[]) {
  const state = useSettings.getState(),
    connections = state.connections.slice()
  const overrides = { ...state.modelOverrides },
    parameters = { ...state.modelParameters }
  const indexes = new Map(
    connections.flatMap((c, i) => (c.managed ? [] : [[identity(c), i] as const]))
  )
  const selection = {
    chatId: state.chatId,
    imageId: state.imageId,
    chatModel: state.chatModel,
    imageModel: state.imageModel,
  }
  let added = 0,
    merged = 0,
    profilesChanged = false
  for (const asset of assets) {
    const { profiles, selected, ...incoming } = asset
    const index = indexes.get(identity(asset))
    let target: Connection
    if (index === undefined) {
      added++
      target = {
        ...incoming,
        id: createId(),
        status: asset.key ? undefined : 'unconfigured',
      }
      indexes.set(identity(asset), connections.length)
      connections.push(target)
    } else {
      merged++
      const current = connections[index],
        known = new Set(current.models)
      const catalog = new Map(
        [...(asset.catalog ?? []), ...(current.catalog ?? [])].map((m) => [m.id, m])
      )
      target = {
        ...current,
        models: unique([...current.models, ...asset.models]),
        modelProtocols: { ...asset.modelProtocols, ...current.modelProtocols },
        catalog: [...catalog.values()],
        aliases: unique([
          ...(current.aliases ?? []),
          ...(asset.aliases ?? []).filter((id) => !known.has(id)),
        ]),
        enabledModels:
          (current.enabledModels || asset.enabledModels) &&
          unique([
            ...(current.enabledModels ?? current.models),
            ...(asset.enabledModels ?? asset.models).filter((id) => !known.has(id)),
          ]),
        defaults: { ...asset.defaults, ...current.defaults },
      }
      connections[index] = target
    }
    for (const profile of profiles ?? []) {
      const key = scopedKey(target, profile.id)
      if (profile.manual) {
        overrides[key] = { ...profile.manual, ...overrides[key] }
        profilesChanged = true
      }
      if (profile.params) {
        parameters[key] = { ...profile.params, ...parameters[key] }
        profilesChanged = true
      }
    }
    if (!selection.chatId && selected?.chat && target.key) {
      selection.chatId = target.id
      selection.chatModel = selected.chat
    }
    if (!selection.imageId && selected?.image && target.key) {
      selection.imageId = target.id
      selection.imageModel = selected.image
    }
  }
  const profilesSaved = !profilesChanged || replaceProfiles(overrides, parameters)
  const saved = updateConnections(connections, selection)
  return { added, merged, saved: saved && profilesSaved }
}
