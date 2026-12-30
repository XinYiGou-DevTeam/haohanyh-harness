import { pluginDB } from '../plugins/db.js'
import { check } from '../plugins/schema.js'
import type { Library } from './browser/library.js'
import type { UsageRow } from './usageView.js'
import { visibleRequests } from './usage.js'
import type { PageArgs } from './pageApi.js'

// Project only fields in this API. On write, match the same record before
// restoring unknown storage fields. Deleted records stay deleted.
function fields<T extends object>(value: T, keys: readonly (keyof T)[], previous?: T): T {
  const result = { ...previous } as T
  for (const key of keys) {
    if (Object.hasOwn(value, key)) {
      result[key] = value[key]
    } else {
      Reflect.deleteProperty(result, key)
    }
  }
  return result
}
function mapRecord<T extends object>(
  values: Record<string, T>,
  prior: Record<string, T> | undefined,
  keys: readonly (keyof T)[]
) {
  return Object.fromEntries(
    Object.entries(values).map(([k, v]) => [k, fields(v, keys, prior?.[k])])
  ) as Record<string, T>
}
export function browserData(input: Partial<Library>, prior?: Library) {
  const result = { ...input }
  if (input.marks) {
    result.marks = mapRecord(input.marks, prior?.marks, [
      'alias',
      'group',
      'locked',
      'favorite',
      'count',
      'time',
    ])
  }
  if (input.projects) {
    result.projects = mapRecord(input.projects, prior?.projects, ['scene', 'scripts'])
  }
  if (input.scenes) {
    result.scenes = input.scenes.map((s) =>
      fields(
        s,
        ['name', 'icon', 'states'],
        prior?.scenes.find((x) => x.name === s.name)
      )
    )
  }
  if (input.logs) {
    result.logs = input.logs.map((l) =>
      fields(
        l,
        [
          'name',
          'site',
          'start',
          'end',
          'steps',
          'progress',
          'status',
          'error',
          'rows',
          'trial',
          'scriptId',
        ],
        prior?.logs.find((x) => x.start === l.start && x.site === l.site)
      )
    )
  }
  if (input.tasks) {
    result.tasks = input.tasks.map((t) => {
      const old = prior?.tasks.find((x) => x.id === t.id)
      const steps = t.steps.map((step, i) =>
        fields(step, ['action', 'selector', 'when', 'repeat', 'value'], old?.steps[i])
      )
      return { ...fields(t, ['id', 'name', 'site', 'steps'], old), steps }
    })
  }
  if (input.scripts) {
    result.scripts = input.scripts.map((s) => {
      const old = prior?.scripts.find((x) => x.id === s.id)
      const row = fields(
        s,
        [
          'id',
          'name',
          'code',
          'group',
          'source',
          'manager',
          'tags',
          'target',
          'session',
          'created',
          'history',
          'exported',
        ],
        old
      )
      if (s.created) {
        row.created = fields(s.created, ['source', 'session'], old?.created)
      }
      const history = new Map(old?.history.map((h) => [h.time, h]))
      row.history = s.history.map((h) =>
        fields(h, ['source', 'session', 'time', 'code'], history.get(h.time))
      )
      return row
    })
  }
  return result
}
export async function usagePage({ start, end, after }: PageArgs['usage.list']) {
  check(start <= end && (!after || (after.time >= start && after.time <= end)))
  const db = await pluginDB()
  const index = db.transaction('requests').store.index('time')
  let cursor = await index.openCursor(IDBKeyRange.bound(after?.time ?? start, end))
  if (cursor && after && cursor.key === after.time) {
    if (indexedDB.cmp(cursor.primaryKey, after.key) < 0) {
      cursor = await cursor.continuePrimaryKey(after.time, after.key)
    }
    if (cursor?.key === after.time && cursor.primaryKey === after.key) {
      cursor = await cursor.continue()
    }
  }
  const rows: UsageRow[] = []
  let next: typeof after
  while (cursor && rows.length < 512) {
    rows.push(
      fields(cursor.value, [
        'id',
        'time',
        'kind',
        'historical',
        'model',
        'protocol',
        'provider',
        'sessionId',
        'status',
        'input',
        'output',
        'total',
        'estimatedInput',
        'tools',
        'mcp',
        'images',
        'cacheRead',
        'cacheWrite',
        'durationMs',
        'firstTokenMs',
        'httpStatus',
      ])
    )
    next = { time: cursor.key, key: cursor.primaryKey }
    cursor = await cursor.continue()
  }
  return { rows: visibleRequests(rows), next: cursor ? next : undefined }
}
