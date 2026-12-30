import { parseListing } from '../models/detection.js'
import { identify } from '../models/registry.js'
import {
  array,
  externalBase,
  maxConnections,
  maxModels,
  modelData,
  record,
  str,
  strings,
  unique,
  type Asset,
  type ExportAsset,
} from './schema.js'

const utf8 = new TextEncoder()
const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
const unbase64 = (input: unknown) => Uint8Array.from(atob(str(input)), (c) => c.charCodeAt(0))
function base64(bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 32768) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768))
  }
  return btoa(binary)
}

// Match internal/backup.Seal and Open, including the authenticated envelope header.
async function cipher(
  pass: string,
  version: number,
  iterations: number,
  salt: Uint8Array<ArrayBuffer>,
  iv: Uint8Array<ArrayBuffer>
) {
  if (
    !pass ||
    salt.length < 16 ||
    iv.length !== 12 ||
    !Number.isInteger(iterations) ||
    iterations < 100000 ||
    iterations > 10000000 ||
    ![1, 2, 3].includes(version)
  ) {
    throw new Error('envelope')
  }
  const material = await crypto.subtle.importKey('raw', utf8.encode(pass), 'PBKDF2', false, [
    'deriveKey',
  ])
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
  const header = ['magpie-backup', version, 'pbkdf2-sha256', iterations, hex(salt)].join('/')
  return { key, algorithm: { name: 'AES-GCM', iv, additionalData: utf8.encode(header) } }
}
export async function openMagpie(envelope: Record<string, unknown>, pass: string) {
  const { version, iterations, kdf, format } = envelope
  if (
    format !== 'magpie-backup' ||
    kdf !== 'pbkdf2-sha256' ||
    typeof version !== 'number' ||
    typeof iterations !== 'number'
  ) {
    throw new Error('envelope')
  }
  const { algorithm, key } = await cipher(
    pass,
    version,
    iterations,
    unbase64(envelope.salt),
    unbase64(envelope.nonce)
  )
  const plain = await crypto.subtle.decrypt(algorithm, key, unbase64(envelope.data))
  return record(JSON.parse(new TextDecoder().decode(plain)))
}

export async function writeMagpie(assets: ExportAsset[], pass: string) {
  const providers = assets.map((a) => {
    const { ids, info, cap } = modelData(a)
    const api = a.protocol === 'openai' ? 'chat' : a.protocol
    const images = new Set(
      a.models.filter(
        (id) =>
          (cap(id).kind ?? info.get(id)?.kind ?? (identify(id).image ? 'image' : 'chat')) ===
          'image'
      )
    )
    const models = ids.filter((id) => !images.has(id))
    const enabled = new Set(ids)
    const contexts = Object.fromEntries(
      a.models.flatMap((id) => (cap(id).contextWindow ? [[id, cap(id).contextWindow]] : []))
    )
    return {
      id:
        'hm-' +
        a.id
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, ''),
      name: a.name,
      key: a.key,
      baseAPI: api,
      [api]: api === 'anthropic' ? a.baseUrl.replace(/\/v1$/, '') : a.baseUrl,
      models,
      pickedFrom: a.models,
      noModels: !models.length && a.models.length > 0,
      contexts,
      hiddenDrawers: [...images].filter((id) => !enabled.has(id)),
    }
  })
  const plain = utf8.encode(
    JSON.stringify({
      version: 1,
      created: new Date().toISOString(),
      app: 'Haohanyh Harness',
      keys: providers.some((p) => !!p.key),
      providers,
    })
  )
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    nonce = crypto.getRandomValues(new Uint8Array(12)),
    iterations = 600000
  const { algorithm, key } = await cipher(pass, 1, iterations, salt, nonce)
  const data = await crypto.subtle.encrypt(algorithm, key, plain)
  return {
    format: 'magpie-backup',
    version: 1,
    kdf: 'pbkdf2-sha256',
    iterations,
    salt: base64(salt),
    nonce: base64(nonce),
    data: base64(new Uint8Array(data)),
  }
}

const apis = ['chat', 'responses', 'anthropic', 'gemini'] as const
export async function* readMagpie(bundle: Record<string, unknown>) {
  const settings = record(bundle.settings),
    names = record(settings.modelNames),
    kinds = record(settings.modelKinds)
  const withKeys = (bundle.providersKeys ?? bundle.keys) !== false
  for (const item of array(bundle.providers)) {
    const p = record(item)
    const routes = apis
      .filter((api) => str(p[api]))
      .sort((a, b) => Number(b === p.baseAPI) - Number(a === p.baseAPI))
    if (!routes.length || p.hidden === true || p.off === true) {
      yield undefined
      continue
    }
    const accounts = withKeys ? array(p.keys).map(record) : []
    if (accounts.length > maxConnections) {
      throw new Error('limit')
    }
    if (!accounts.length || str(p.key)) {
      accounts.unshift({ key: withKeys ? p.key : '', protocol: p.keyProtocol, name: p.keyName })
    }
    const picks = strings(p.models),
      all = unique([...strings(p.pickedFrom), ...picks, ...strings(p.hiddenDrawers)])
    const hidden = new Set(strings(p.hiddenDrawers)),
      contexts = record(p.contexts),
      limits = record(p.accountModels)
    if (all.length > maxModels) {
      throw new Error('limit')
    }
    for (const account of accounts) {
      const available = routes.filter((api) => !account.protocol || api === account.protocol)
      if (account.off === true || !available.length) {
        yield undefined
        continue
      }
      const key = str(account.key)
      let subset: string[] = []
      if (key && Object.keys(limits).length) {
        const fingerprint = hex(
          new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(key))).subarray(0, 5)
        )
        subset = strings(limits[fingerprint])
      }
      const models = unique([...all, ...subset]),
        allowed = new Set(subset),
        selected = new Set(picks)
      for (const api of available) {
        const protocol = api === 'chat' ? 'openai' : api
        const data = models.map((id) => {
          const ref = str(p.id) + '/' + id
          return {
            id,
            name: names[ref],
            type: kinds[ref],
            contextWindow: contexts[id] ?? contexts['*'],
            reasoning_efforts: record(settings.modelEfforts)[ref],
          }
        })
        const catalog = parseListing({ data }, protocol, 'file')
        const enabledModels = catalog
          .filter(({ id, kind }) => {
            if (allowed.size && !allowed.has(id)) {
              return false
            }
            if (kind === 'image' || identify(id).image) {
              return !hidden.has(id)
            }
            return p.noModels !== true && (!selected.size || selected.has(id))
          })
          .map((m) => m.id)
        const name = [str(p.name) || str(p.id), str(account.name), available.length > 1 ? api : '']
          .filter(Boolean)
          .join(' · ')
        yield {
          name,
          protocol,
          baseUrl: externalBase(str(p[api]), protocol),
          key,
          models,
          catalog,
          aliases: models,
          enabledModels:
            enabledModels.length === models.length && !p.noModels ? undefined : enabledModels,
        } satisfies Asset
      }
    }
  }
}
