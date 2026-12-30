import * as v from 'valibot'
import { check, jsonSize, record, size } from '../plugins/schema.js'
import { hostApi, type Capability } from './versions.js'
import { validate } from './automation/library.js'

// MessagePort v1. Every request has a monotonically increasing sequence number.
// Read views arrive as host events. A page cannot choose a database, table or key.
const text = (max: number) => v.pipe(v.string(), v.maxLength(max))
const id = v.pipe(
  text(256),
  v.nonEmpty(),
  v.check((s) => !Object.hasOwn(Object.prototype, s))
)
const flag = v.boolean()
const number = v.pipe(v.number(), v.safeInteger(), v.minValue(0))
const ext = v.pipe(v.string(), v.regex(/^[a-p]{32}$/))
const list = <T extends v.GenericSchema>(type: T, max = 4096) =>
  v.pipe(v.array(type), v.maxLength(max))
const states = v.record(ext, flag)
const ref = { source: text(256), session: v.optional(id) }
const code = text(262144)
const script = v.strictObject({
  id,
  name: text(1024),
  manager: text(80),
  code,
  tags: text(4096),
  group: text(1024),
  target: text(262144),
  ...ref,
  created: v.optional(v.strictObject(ref)),
  exported: v.optional(code),
  history: list(v.strictObject({ ...ref, code, time: number })),
})
const step = v.strictObject({
  action: id,
  selector: text(240),
  when: text(240),
  value: text(500),
  repeat: number,
})
const plan = { name: text(100), site: text(2048), steps: list(step, 40) }
const log = v.strictObject({
  name: text(1024),
  site: text(2048),
  scriptId: v.optional(id),
  trial: v.optional(flag),
  start: number,
  end: number,
  steps: list(text(80), 40),
  progress: list(text(80), 40),
  status: v.picklist(['ok', 'cancel', 'failed']),
  error: text(256),
  rows: number,
})
const browser = v.partial(
  v.strictObject({
    projects: v.record(id, v.strictObject({ scene: text(80), scripts: list(id) })),
    tasks: list(v.strictObject({ id, ...plan })),
    logs: list(log, 200),
    record: flag,
    pageAI: flag,
    scripts: list(script),
    manager: text(80),
    groups: list(text(100)),
    marks: v.record(
      ext,
      v.partial(
        v.strictObject({
          alias: text(256),
          group: text(100),
          locked: flag,
          favorite: flag,
          count: number,
          time: number,
        })
      )
    ),
    order: list(ext),
    view: v.picklist(['grid', 'list', 'compact']),
    sort: v.picklist(['manual', 'frequency', 'recent', 'name']),
    scenes: list(v.strictObject({ name: text(80), icon: text(6), states })),
    previous: states,
  })
)
const config = v.partial(
  v.strictObject({
    slash: v.strictObject({
      enabled: flag,
      invokeSkills: flag,
      mcp: flag,
      skills: flag,
      extensions: flag,
      scripts: flag,
      sessions: flag,
      usage: flag,
      settings: flag,
    }),
    logging: flag,
    range: v.picklist([
      'all',
      'today',
      'yesterday',
      '24h',
      'week',
      'fortnight',
      'month',
      'current',
      'custom',
    ]),
    from: text(32),
    to: text(32),
    columns: v.nullable(
      list(
        v.picklist([
          'provider',
          'model',
          'cost',
          'newInput',
          'output',
          'cacheRead',
          'cacheWrite',
          'hitRate',
          'speed',
          'first',
          'duration',
          'status',
          'httpStatus',
          'kind',
          'requests',
          'tokens',
          'success',
        ]),
        32
      )
    ),
    filter: v.strictObject({
      groupBy: v.optional(v.picklist(['time', 'project'])),
      expandedProjects: v.optional(list(text(512))),
      search: text(4096),
      model: text(1024),
      mode: text(64),
      from: text(32),
      to: text(32),
      sort: v.picklist(['updatedAt', 'createdAt']),
      ascending: flag,
    }),
  })
)
const none = v.strictObject({})
const one = v.strictObject({ id })
const ids = v.strictObject({ ids: v.pipe(list(id), v.nonEmpty()) })
const methods = {
  'security.read': none,
  'page.close': none,
  'page.updates': none,
  'page.downloadAssistant': none,
  'config.patch': config,
  'browser.patch': browser,
  'mcp.save': v.strictObject({
    id: v.optional(id),
    name: text(80),
    url: text(2048),
    token: v.optional(text(4096)),
    keepToken: flag,
    enabled: flag,
    disabled: list(text(128), 256),
  }),
  'mcp.remove': one,
  'mcp.import': v.strictObject({ text: code }),
  'mcp.connect': v.strictObject({ id, refresh: flag }),
  'mcp.disconnect': one,
  'mcp.call': v.strictObject({ session: id, name: text(128), input: text(32000) }),
  'skill.read': one,
  'skill.remove': one,
  'skill.enable': v.strictObject({ id, enabled: flag }),
  'skill.save': v.strictObject({ id: v.optional(id), text: code, source: text(512) }),
  'usage.list': v.strictObject({
    start: v.pipe(v.number(), v.safeInteger()),
    end: number,
    after: v.optional(v.strictObject({ time: number, key: text(512) })),
  }),
  'usage.backfill': none,
  'session.previews': v.strictObject({ ids: list(id, 12) }),
  'session.turns': one,
  'session.open': one,
  'session.rename': one,
  'session.remove': ids,
  'session.export': ids,
  'session.file': v.strictObject({ id, file: id }),
  'assistant.watch': v.strictObject({ enabled: flag }),
  'assistant.refresh': none,
  'assistant.settings': none,
  'assistant.disconnect': none,
  'assistant.options': v.strictObject({ id: ext }),
  'assistant.revoke': one,
  'assistant.apply': v.strictObject({
    states,
    mode: v.picklist(['scene', 'restore', 'toggle', 'uninstall']),
  }),
  'assistant.pick': one,
  'assistant.check': v.strictObject({ id, selector: text(240) }),
  'assistant.run': v.strictObject({ id, plan: v.strictObject(plan) }),
  'assistant.trial': v.strictObject({ id, hash: v.pipe(v.string(), v.regex(/^[a-f0-9]{64}$/)) }),
  'model.review': v.strictObject({
    session: id,
    kind: v.picklist([
      'extensions',
      'grouping',
      'scene',
      'generate',
      'modify',
      'explain',
      'review',
      'automation',
    ]),
    system: text(4096),
    prompt: text(120000),
  }),
  'clipboard.copy': v.strictObject({ text: code }),
  'clipboard.paste': none,
  'page.link': v.strictObject({ url: text(2048) }),
  cancel: v.strictObject({ request: number }),
} as const
export type Method = keyof typeof methods
export type PageArgs = { [K in Method]: v.InferOutput<(typeof methods)[K]> }
export type Request = { [K in Method]: { method: K; params: PageArgs[K] } }[Method]
export const limits = {
  calls: 120,
  concurrent: 8,
  input: 8 * 1024 * 1024,
  output: 24 * 1024 * 1024,
}
export function parseCall(raw: unknown, next: number, can: (cap: Capability) => boolean) {
  record(raw, ['api', 'id', 'method', 'params'])
  const { api, id: seq, method, params } = raw
  check(
    api === hostApi && seq === next && typeof method === 'string' && Object.hasOwn(methods, method),
    'enhanceApi'
  )
  jsonSize(params, method === 'browser.patch' ? limits.input : 1024 * 1024)
  const name = method as Method
  const parsed = v.safeParse(methods[name], params, { abortEarly: true })
  check(parsed.success, 'pluginInvalid')
  const request = { method: name, params: parsed.output } as Request
  check(can('base'), 'pluginStale')
  if (
    method.startsWith('assistant.') ||
    method === 'page.downloadAssistant' ||
    method === 'browser.patch'
  ) {
    check(can('extensions'), 'pluginDenied')
  }
  if (
    [
      'assistant.pick',
      'assistant.check',
      'assistant.run',
      'assistant.trial',
      'assistant.revoke',
    ].includes(method)
  ) {
    check(can('automation'), 'pluginDenied')
  }
  if (['session.turns', 'session.previews', 'session.file'].includes(method)) {
    check(can('review'), 'pluginDenied')
  }
  if (request.method === 'model.review') {
    const kind = request.params.kind
    check(
      can(
        kind === 'automation'
          ? 'automation'
          : ['extensions', 'grouping', 'scene'].includes(kind)
            ? 'extensions'
            : 'scripts'
      ),
      'pluginDenied'
    )
  }
  if (method === 'mcp.call') {
    check(can('integration'), 'pluginDenied')
  }
  if (request.method === 'browser.patch') {
    for (const task of request.params.tasks ?? []) {
      validate(task)
    }
    for (const key of Object.keys(request.params)) {
      const required =
        key === 'projects'
          ? 'integration'
          : ['scripts', 'manager'].includes(key)
            ? 'scripts'
            : ['tasks', 'logs', 'pageAI', 'record'].includes(key)
              ? 'automation'
              : 'extensions'
      check(can(required), 'pluginDenied')
    }
  }
  if (request.method === 'config.patch') {
    check(!('columns' in request.params) || can('analytics'), 'pluginDenied')
    check(!request.params.slash || can('settings'), 'pluginDenied')
  }
  return request
}
export function checkResult(value: unknown) {
  const json = JSON.stringify(value ?? null)
  check(size(json) <= limits.output, 'pluginLimit')
  return json
}
