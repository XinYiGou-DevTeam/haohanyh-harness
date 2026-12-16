import { createHash } from 'node:crypto'
import * as util from 'node:util'
import { providerBaseUrl } from '../src/services/api/providerUrl.js'
import type { ManagedProfile } from '../src/services/settings.js'

export type Profile = ManagedProfile & { key: string; baseUrl: string }

const digest = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 24)
export const revision = ({ id, key, baseUrl, protocol }: Profile) =>
  digest(JSON.stringify([id, key, baseUrl, protocol ?? 'openai']))

// Node 22 includes parseEnv. The project's Node 20 type declarations predate it.
const { parseEnv } = util as typeof util & { parseEnv: (input: string) => Record<string, string> }

export function readProfiles(input: string, environment: NodeJS.ProcessEnv = {}): Profile[] {
  const groups = new Map<string, Record<string, string>>()
  // parseEnv sorts the keys. Keep the file order for the provider list and first selection.
  const parsed = parseEnv(input)
  const fields = Array.from(input.matchAll(/^\s*(?:export\s+)?(PROVIDER_\w+)\s*=/gim), (m) => m[1])
  for (const field of [...fields, ...Object.keys(environment)]) {
    const value = environment[field] ?? parsed[field]
    const match = /^PROVIDER_([a-z0-9][a-z0-9_]{0,63})_(NAME|BASE_URL|API_KEY|PROTOCOL|VISION_MODELS)$/i.exec(field)
    if (!match || value === undefined) {continue}
    const id = match[1].toLowerCase()
    if (['custom', 'profiles', 'legacy'].includes(id)) {continue}
    const group = groups.get(id) ?? {}
    group[match[2].toUpperCase()] = value.trim()
    groups.set(id, group)
  }
  const profiles: Profile[] = []
  for (const [id, group] of groups) {
    const { API_KEY: key, BASE_URL: base, PROTOCOL: configured, VISION_MODELS: vision } = group
    if (!key || !base || key === '@local' || !/^[!-~]+$/.test(key)) {continue}
    const protocol = configured || undefined
    if (protocol !== undefined && protocol !== 'openai' && protocol !== 'responses' && protocol !== 'anthropic' && protocol !== 'gemini') {continue}
    try {
      const url = providerBaseUrl(base)
      if (url.pathname === '/') {url.pathname = '/v1'}
      const baseUrl = url.href.replace(/\/+$/, '')
      const name = group.NAME || id
      if (name.includes(key) || baseUrl.includes(key) || vision?.includes(key)) {continue}
      profiles.push({
        id, name, baseUrl, key,
        protocol,
        visionModels: vision?.split(',').map((m) => m.trim()).filter(Boolean),
        // Allow old browser selections to migrate only for the same ID and credential.
        previousRevision: digest('haohanyh/' + id + '/' + key),
      })
    } catch {
      // A malformed entry must not block other configured providers.
    }
  }
  return profiles
}
