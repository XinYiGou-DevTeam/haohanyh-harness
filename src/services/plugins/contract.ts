import type { ToolDefinition } from '../api/types.js'
import { safeLabel } from '../harness/types.js'
import type { CardSize, PluginResult } from './catalog.js'
import { publicUrl } from './network.js'
import { meetsMinimum } from './version.js'
import { check, bounded, record, toolName, reserved, validateSchema, jsonSize } from './schema.js'

export type Grants = {
  files?: 'read' | 'read-write'
  network?: string[]
  model?: true
  sendMessage?: true
  enhance?: true
}
export type Config = Record<string, string | boolean | number>
export type Field = {
  key: string
  label: string
  type: 'text' | 'number' | 'boolean' | 'select'
  default: Config[string]
  min?: number
  max?: number
  options?: string[]
}
export type Manifest = {
  id: string
  name: string
  pageTitle?: string
  enhancePage?: string
  version: string
  minVersion?: string
  description: string
  permissions: Grants
  config: Field[]
  tools: (ToolDefinition & { requiresWorkspace?: boolean })[]
  renderPage: boolean
  renderCard: boolean
}
export const pluginId = /^[a-z0-9][a-z0-9-]{0,63}$/
export const versionId = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,47}$/
export function configValue(f: Field, v: unknown): v is Config[string] {
  switch (f.type) {
    case 'boolean':
      return typeof v === 'boolean'
    case 'number':
      return (
        typeof v === 'number' && Number.isFinite(v) && v >= (f.min ?? -1e12) && v <= (f.max ?? 1e12)
      )
    case 'text':
      return typeof v === 'string' && v.length <= 2048
    case 'select':
      return typeof v === 'string' && !!f.options?.includes(v)
  }
}
export function configFor(m: Manifest, saved: Config = {}): Config {
  return Object.fromEntries(
    m.config.map((f) => [f.key, configValue(f, saved[f.key]) ? saved[f.key] : f.default])
  )
}
function list(value: unknown, max: number): asserts value is unknown[] {
  check(Array.isArray(value) && value.length <= max, 'pluginLimit', String(max))
}
export function validateManifest(m: unknown): Manifest {
  jsonSize(m, 64 * 1024)
  record(m, [
    'id',
    'name',
    'pageTitle',
    'enhancePage',
    'version',
    'minVersion',
    'description',
    'permissions',
    'config',
    'tools',
    'renderCard',
    'renderPage',
  ])
  bounded(m.id, 64)
  bounded(m.name, 80)
  bounded(m.description, 1024)
  bounded(m.version, 48)
  if ('minVersion' in m) {
    check(typeof m.minVersion === 'string' && m.minVersion.length <= 49)
    check(!m.minVersion || meetsMinimum(m.version, m.minVersion))
  }
  if ('pageTitle' in m) {
    bounded(m.pageTitle, 80)
    check(m.renderPage === true)
  }
  check(
    pluginId.test(m.id) &&
      versionId.test(m.version) &&
      typeof m.renderPage === 'boolean' &&
      typeof m.renderCard === 'boolean'
  )
  const { permissions: p = {}, config = [], tools = [] } = m
  record(p, ['files', 'network', 'model', 'sendMessage', 'enhance'])
  check(!('files' in p) || p.files === 'read' || p.files === 'read-write')
  for (const k of ['model', 'sendMessage', 'enhance']) {
    check(!(k in p) || p[k] === true)
  }
  if ('network' in p) {
    list(p.network, 16)
    check(p.network.length && new Set(p.network).size === p.network.length)
    for (const origin of p.network) {
      const url = publicUrl(origin)
      check(url.origin === origin && url.origin !== globalThis.location?.origin, 'pluginURL')
    }
  }
  if ('enhancePage' in m) {
    check(
      p.enhance &&
        typeof m.enhancePage === 'string' &&
        /^\d+\.\d+\.\d+(?:\.\d+)?$/.test(m.enhancePage),
      'enhanceVersion'
    )
  }
  if (p.enhance) {
    check(m.renderPage && !!m.pageTitle && Object.keys(p).length === 1)
  }
  list(config, 32)
  list(tools, 16)
  check(tools.length || m.renderPage)
  const keys = new Set<string>()
  for (const f of config) {
    record(f)
    bounded(f.key, 64)
    bounded(f.label, 100)
    check(toolName.test(f.key) && !Object.hasOwn(Object.prototype, f.key) && !keys.has(f.key))
    keys.add(f.key)
    const fields = ['type', 'key', 'label', 'default']
    if (f.type === 'number') {
      fields.push('min', 'max')
      for (const k of ['min', 'max']) {
        if (k in f) {
          check(Number.isFinite(f[k]) && Math.abs(Number(f[k])) <= 1e12)
        }
      }
    } else if (f.type === 'select') {
      fields.push('options')
      list(f.options, 64)
      check(f.options.length && new Set(f.options).size === f.options.length)
      for (const option of f.options) {
        bounded(option, 128)
      }
    } else {
      check(f.type === 'boolean' || f.type === 'text')
    }
    record(f, fields)
    check(configValue(f as Field, f.default))
  }
  const names = new Set<string>()
  for (const tool of tools) {
    record(tool, ['name', 'description', 'inputSchema', 'requiresWorkspace'])
    bounded(tool.name, 64)
    bounded(tool.description, 1024)
    check(toolName.test(tool.name) && safeLabel(tool.name) === tool.name)
    check(!reserved.has(tool.name) && !names.has(tool.name), 'pluginConflict', tool.name)
    names.add(tool.name)
    check(!('requiresWorkspace' in tool) || typeof tool.requiresWorkspace === 'boolean')
    validateSchema(tool.inputSchema)
    jsonSize(tool, 16 * 1024)
  }
  return { ...m, permissions: p, config, tools } as Manifest
}
export function dimensions(card: unknown): card is CardSize {
  if (!card || typeof card !== 'object') {
    return false
  }
  const { width, height } = card as CardSize
  return (
    Object.keys(card).length === 2 &&
    [width, height].every((n) => Number.isSafeInteger(n) && n > 0 && n <= 2048)
  )
}
export function pluginResult(raw: unknown, render: boolean): PluginResult {
  if (typeof raw === 'string') {
    return { text: raw }
  }
  record(raw, ['text', 'data', 'card'])
  check(typeof raw.text === 'string')
  const { text, data, card } = raw
  if (render && dimensions(card)) {
    try {
      if (data !== undefined) {
        jsonSize(data, 128 * 1024)
      }
      return { text, data, card }
    } catch {
      return { text }
    }
  }
  return { text }
}
