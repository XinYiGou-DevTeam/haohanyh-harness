import { parse, stringify } from 'smol-toml'
import { parseListing } from '../models/detection.js'
import type { ChatProtocol } from '../settings.js'
import {
  array,
  externalBase,
  modelData,
  record,
  str,
  unique,
  type ExportAsset,
  type Asset,
} from './schema.js'
import { dump, providerRows } from './sql.js'

function protocolOf(value: unknown, fallback: ChatProtocol): ChatProtocol {
  switch (str(value).toLowerCase()) {
    case 'openai_responses':
    case 'openai-responses':
    case 'responses':
    case '@ai-sdk/openai':
      return 'responses'
    case 'anthropic':
    case 'messages':
    case 'claude':
    case 'anthropic-messages':
    case 'anthropic_messages':
    case '@ai-sdk/anthropic':
      return 'anthropic'
    case 'google-generative-ai':
    case 'gemini_native':
    case '@ai-sdk/google':
      return 'gemini'
    case 'openai_chat':
    case 'openai-chat':
    case 'openai_chat_completions':
    case 'chat-completions':
    case 'openai-completions':
    case 'chat':
    case 'chat_completions':
      return 'openai'
    default:
      return fallback
  }
}

function readRow(row: Record<string, string>): Asset | undefined {
  const config = record(JSON.parse(row.settings_config)),
    env = record(config.env),
    meta = record(JSON.parse(row.meta || '{}'))
  let key = '',
    base = '',
    protocol: ChatProtocol,
    primary = ''
  const other: string[] = []
  switch (row.app_type) {
    case 'claude':
    case 'claude-desktop':
      protocol = protocolOf(meta.apiFormat, 'anthropic')
      key =
        str(env.ANTHROPIC_AUTH_TOKEN) ||
        str(env.ANTHROPIC_API_KEY) ||
        str(config.anthropicApiKey) ||
        str(config.apiKey)
      base =
        str(env.ANTHROPIC_BASE_URL) ||
        str(config.baseUrl) ||
        (key && protocol === 'anthropic' ? 'https://api.anthropic.com' : '')
      primary = str(env.ANTHROPIC_MODEL) || str(config.model)
      for (const [k, v] of Object.entries(env)) {
        if (/^ANTHROPIC_(?:DEFAULT_\w+|SMALL_FAST)_MODEL$/.test(k)) {
          other.push(str(v))
        }
      }
      for (const route of Object.values(record(meta.claudeDesktopModelRoutes))) {
        other.push(str(record(route).model))
      }
      break
    case 'codex':
    case 'grokbuild': {
      const toml =
        typeof config.config === 'string'
          ? parse(config.config, { unsafeKeyBehaviour: 'drop', maxDepth: 64 })
          : record(config.config)
      const providers = record(toml.model_providers),
        ref = str(toml.model_provider)
      // An unrelated [model_providers.*] section must never receive the active key.
      const active = record(ref ? providers[ref] : undefined)
      key =
        str(record(config.auth).OPENAI_API_KEY) ||
        str(env.OPENAI_API_KEY) ||
        str(active.experimental_bearer_token) ||
        str(toml.experimental_bearer_token) ||
        str(config.apiKey)
      base =
        str(active.base_url) ||
        str(toml.base_url) ||
        str(toml.openai_base_url) ||
        str(config.baseUrl) ||
        str(env.OPENAI_BASE_URL)
      if (
        !base &&
        key &&
        (!ref || ref === 'openai') &&
        row.app_type === 'codex' &&
        !Object.keys(providers).length
      ) {
        base = 'https://api.openai.com/v1'
      }
      primary = str(toml.model) || str(config.model)
      protocol = protocolOf(
        meta.apiFormat,
        protocolOf(active.wire_api ?? toml.wire_api, 'responses')
      )
      break
    }
    case 'gemini':
    case 'agy':
      protocol = 'gemini'
      key = str(env.GEMINI_API_KEY) || str(env.GOOGLE_API_KEY)
      base =
        str(env.GOOGLE_GEMINI_BASE_URL) ||
        str(env.GEMINI_BASE_URL) ||
        (key ? 'https://generativelanguage.googleapis.com' : '')
      primary = str(env.GEMINI_MODEL) || str(record(record(config.config).model).name)
      break
    default: {
      const options = record(config.options)
      base =
        str(options.baseURL) || str(config.baseUrl) || str(config.baseURL) || str(config.base_url)
      key = str(options.apiKey) || str(config.apiKey) || str(config.api_key)
      primary = str(config.model)
      protocol = protocolOf(
        meta.apiFormat,
        protocolOf(config.api ?? config.npm ?? config.api_mode, 'openai')
      )
    }
  }
  if (!base || (!key && row.category === 'official')) {
    return
  }
  const entries = [...array(config.modelCatalog), ...array(meta.stackModels)].map((x) => {
    const m = record(x)
    return {
      id: str(m.model) || str(m.id) || str(x),
      displayName: m.displayName,
      contextWindow: Number(m.contextWindow),
      input_modalities: m.inputModalities,
      reasoning_efforts: m.reasoningLevels,
    }
  })
  const catalog = [
    ...parseListing({ models: config.models }, protocol, 'file'),
    ...parseListing({ data: entries }, protocol, 'file'),
  ]
  const models = unique(
    [primary, ...other, ...catalog.map((m) => m.id)]
      .filter(Boolean)
      .map((id) => id.replace(/\[1m\]$/i, ''))
  )
  if (/^\$|^\{(?:env|file):|^PROXY_MANAGED$|^\*+$/.test(key)) {
    key = ''
  }
  return {
    name: row.name || row.id,
    baseUrl: externalBase(base, protocol),
    protocol,
    key,
    models,
    aliases: models,
    catalog,
    defaults: models.length ? { chat: models[0] } : undefined,
  }
}

export function* readCCSwitch(sql: string) {
  for (const row of providerRows(sql)) {
    try {
      yield readRow(row)
    } catch {
      yield undefined
    }
  }
}

export function writeCCSwitch(assets: ExportAsset[]) {
  return dump(
    assets.map((a, sort_index) => {
      const { ids, first, info, cap } = modelData(a)
      const modelCatalog = ids.map((model) => ({
        model,
        displayName: info.get(model)?.name,
        contextWindow: cap(model).contextWindow,
      }))
      let app_type: string, settings: object, meta: object
      if (a.protocol === 'anthropic') {
        app_type = 'claude'
        settings = {
          env: {
            ANTHROPIC_BASE_URL: a.baseUrl.replace(/\/v1$/, ''),
            ANTHROPIC_API_KEY: a.key,
            ANTHROPIC_MODEL: first,
          },
        }
        meta = {
          apiFormat: 'anthropic',
          apiKeyField: 'ANTHROPIC_API_KEY',
          stackModels: modelCatalog.map(({ model, displayName }) => ({ model, displayName })),
        }
      } else if (a.protocol === 'gemini') {
        app_type = 'gemini'
        settings = {
          env: {
            GOOGLE_GEMINI_BASE_URL: a.baseUrl.replace(/\/v1beta$/, ''),
            GEMINI_API_KEY: a.key,
            GEMINI_MODEL: first,
          },
          config: first ? { model: { name: first } } : {},
          modelCatalog,
        }
        meta = {}
      } else {
        app_type = 'codex'
        const config = stringify({
          model_provider: 'custom',
          ...(first ? { model: first } : {}),
          model_providers: {
            custom: {
              name: a.name,
              base_url: a.baseUrl,
              wire_api: 'responses',
              requires_openai_auth: true,
            },
          },
        })
        settings = { auth: { OPENAI_API_KEY: a.key }, config, modelCatalog }
        // Codex still speaks Responses. CC Switch's local proxy translates Chat upstream.
        meta = { apiFormat: a.protocol === 'openai' ? 'openai_chat' : 'openai_responses' }
      }
      return {
        id: a.id,
        app_type,
        name: a.name,
        settings_config: JSON.stringify(settings),
        category: 'custom',
        created_at: Date.now(),
        sort_index,
        meta: JSON.stringify(meta),
        is_current: 0,
      }
    })
  )
}
