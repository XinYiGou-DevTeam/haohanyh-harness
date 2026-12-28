import { translateCurrentMessage as t, type TranslationKey } from '../../i18n/messages.js'

export const size = (value: string) => new TextEncoder().encode(value).length
export class PluginError extends Error {}
export function check(ok: unknown, key: TranslationKey = 'pluginInvalid', detail = ''): asserts ok {
  if (!ok) {
    throw new PluginError(t(key) + (detail ? ' · ' + detail : ''))
  }
}
export function record(
  value: unknown,
  fields?: string[]
): asserts value is Record<string, unknown> {
  check(value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype)
  check(
    Object.keys(value).every(
      (k) =>
        !['__proto__', 'constructor', 'prototype'].includes(k) && (!fields || fields.includes(k))
    )
  )
}
export function bounded(value: unknown, max: number): asserts value is string {
  check(typeof value === 'string' && value.trim() && value.length <= max)
}
export function jsonSize(value: unknown, limit: number) {
  let nodes = 0
  function visit(item: unknown, depth: number) {
    check(++nodes <= 50000 && depth <= 16, 'pluginLimit')
    if (Array.isArray(item)) {
      for (const child of item) {
        visit(child, depth + 1)
      }
    } else if (item && typeof item === 'object') {
      record(item)
      for (const child of Object.values(item)) {
        visit(child, depth + 1)
      }
    } else {
      check(
        item === null ||
          typeof item === 'boolean' ||
          typeof item === 'string' ||
          Number.isFinite(item)
      )
    }
  }
  visit(value, 0)
  const n = size(JSON.stringify(value))
  check(n <= limit, 'pluginLimit', String(limit) + ' B')
  return n
}
export const toolName = /^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/
export const reserved = new Set([
  'list_dir',
  'read_file',
  'write_file',
  'edit_file',
  'deepseek_read_url',
  'deepseek_web_search',
  'web_search',
  'web_fetch',
  'file_search',
  'image_generation',
  'code_interpreter',
  'code_execution',
  'google_search',
  'url_context',
  'computer',
  'bash',
  'text_editor',
  'tool_search',
  'web_search_preview',
  'deep_search',
  'image_search',
  'deep_image_search',
  'read_link',
  'open_page',
  'find',
])
type Schema = Record<string, unknown>
export function validateSchema(value: unknown, depth = 0): asserts value is Schema {
  check(depth <= 5, 'pluginLimit', 'schema 5')
  record(value)
  const type = value.type
  check(
    typeof type === 'string' &&
      ['object', 'array', 'integer', 'number', 'boolean', 'string'].includes(type) &&
      (depth || type === 'object')
  )
  const fields = ['type', 'description']
  if ('description' in value) {
    bounded(value.description, 512)
  }
  if (type === 'object') {
    fields.push('properties', 'required', 'additionalProperties')
    record(value.properties)
    const props = value.properties
    check(
      Object.keys(props).length <= 32 &&
        (!('additionalProperties' in value) || value.additionalProperties === false)
    )
    for (const [key, child] of Object.entries(props)) {
      check(toolName.test(key))
      validateSchema(child, depth + 1)
    }
    const req = value.required === undefined ? [] : value.required
    check(
      Array.isArray(req) &&
        req.every((k) => typeof k === 'string' && Object.hasOwn(props, k)) &&
        new Set(req).size === req.length
    )
  } else if (type === 'array') {
    fields.push('items', 'minItems', 'maxItems')
    validateSchema(value.items, depth + 1)
  } else {
    fields.push('enum')
    if ('enum' in value) {
      const e = value.enum
      check(Array.isArray(e) && e.length && e.length <= 64 && new Set(e).size === e.length)
      for (const item of e) {
        match({ type }, item)
      }
    }
    if (type === 'string') {
      fields.push('minLength', 'maxLength')
    }
    if (type === 'number' || type === 'integer') {
      fields.push('minimum', 'maximum')
    }
  }
  for (const [lo, hi] of [
    ['minLength', 'maxLength'],
    ['minItems', 'maxItems'],
    ['minimum', 'maximum'],
  ]) {
    for (const k of [lo, hi]) {
      const v = value[k]
      if (k in value) {
        check(
          typeof v === 'number' &&
            Number.isFinite(v) &&
            (lo === 'minimum' || (v >= 0 && Number.isSafeInteger(v)))
        )
      }
    }
    if (lo in value && hi in value) {
      check(Number(value[lo]) <= Number(value[hi]))
    }
  }
  record(value, fields)
}
function match(schema: Schema, value: unknown) {
  function range(n: number, min: string, max: string) {
    check(n >= Number(schema[min] ?? -Infinity) && n <= Number(schema[max] ?? Infinity))
  }
  if (Array.isArray(schema.enum)) {
    check(schema.enum.includes(value))
  }
  switch (schema.type) {
    case 'object': {
      const props = schema.properties as Record<string, Schema>
      record(value, Object.keys(props))
      for (const key of (schema.required as string[] | undefined) ?? []) {
        check(Object.hasOwn(value, key))
      }
      for (const [key, v] of Object.entries(value)) {
        match(props[key], v)
      }
      break
    }
    case 'array':
      check(Array.isArray(value))
      range(value.length, 'minItems', 'maxItems')
      for (const v of value) {
        match(schema.items as Schema, v)
      }
      break
    case 'boolean':
      check(typeof value === 'boolean')
      break
    case 'string':
      check(typeof value === 'string')
      range([...value].length, 'minLength', 'maxLength')
      break
    default:
      check(
        typeof value === 'number' &&
          Number.isFinite(value) &&
          (schema.type === 'number' || Number.isSafeInteger(value))
      )
      range(value, 'minimum', 'maximum')
  }
}
export function validInput(schema: Schema, input: unknown) {
  try {
    jsonSize(input, 64 * 1024)
    match(schema, input)
    return true
  } catch {
    return false
  }
}
