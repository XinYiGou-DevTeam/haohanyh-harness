import { identify } from '../models/registry.js'
import type { Range } from './state.js'
import { dayKey, reportedTokens, summarize, type UsageRow } from './usage.js'

const companies: Record<string, string> = {
  GPT: 'OpenAI',
  'OpenAI o': 'OpenAI',
  'GPT Image': 'OpenAI',
  DALL·E: 'OpenAI',
  Claude: 'Anthropic',
  Gemini: 'Google',
  Gemma: 'Google',
  Qwen: 'Alibaba',
  Kimi: 'Moonshot AI',
  GLM: 'Zhipu AI',
  Grok: 'xAI',
  Llama: 'Meta',
  MiMo: 'Xiaomi',
  Seed: 'ByteDance',
  Doubao: 'ByteDance',
  Seedream: 'ByteDance',
  Hunyuan: 'Tencent',
  ERNIE: 'Baidu',
  'Stable Diffusion': 'Stability AI',
  FLUX: 'Black Forest Labs',
}
// Resolve once per distinct model, independent of the user's gateway/connection name.
export function modelSuppliers(rows: UsageRow[]) {
  const names = new Map<string, string | undefined>()
  for (const { model } of rows) {
    if (names.has(model)) {
      continue
    }
    const { family } = identify(model.split('/').at(-1) || model, model)
    names.set(
      model,
      ['Compatible', 'Router', 'Images'].includes(family)
        ? undefined
        : (companies[family] ?? family)
    )
  }
  return (r: UsageRow) => names.get(r.model) ?? r.provider ?? '?'
}

export function usageBounds(range: Range, from: string, to: string, now: Date) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (range === 'all') {
    return [0, Number.MAX_SAFE_INTEGER]
  }
  if (range === 'custom') {
    const parse = (s: string, end: boolean) =>
      new Date(
        s.includes('T') ? s + (end ? ':59.999' : ':00') : s + (end ? 'T23:59:59.999' : 'T00:00:00')
      ).getTime()
    return [from ? parse(from, false) : 0, to ? parse(to, true) : Number.MAX_SAFE_INTEGER]
  }
  if (range === '24h') {
    return [+now - 86400000, +now]
  }
  const start = new Date(today)
  if (range === 'current') {
    start.setDate(1)
  } else {
    start.setDate(
      start.getDate() - { today: 0, yesterday: 1, week: 6, fortnight: 13, month: 29 }[range]
    )
  }
  if (range !== 'yesterday') {
    today.setDate(today.getDate() + 1)
  }
  return [+start, +today - 1]
}

export function groupUsage(rows: UsageRow[], key: (r: UsageRow) => string) {
  const groups = new Map<string, UsageRow[]>()
  for (const r of rows) {
    const name = key(r)
    const group = groups.get(name)
    if (group) {
      group.push(r)
    } else {
      groups.set(name, [r])
    }
  }
  return Array.from(groups, ([name, entries]) => {
    const s = summarize(entries)
    let done = 0,
      finished = 0,
      elapsed = 0,
      output = 0,
      first = 0,
      responses = 0
    for (const r of entries) {
      if (r.status === 'done') {
        done++
      }
      if (r.status !== 'pending') {
        finished++
      }
      if (r.durationMs && r.output && r.kind !== 'image') {
        elapsed += r.durationMs
        output += r.output
      }
      if (r.firstTokenMs !== undefined) {
        first += r.firstTokenMs
        responses++
      }
    }
    return {
      name,
      requests: s.requests,
      cost: s.estimatedCny,
      priced: s.priced,
      tokens: s.reported ? s.total : undefined,
      success: finished ? done / finished : undefined,
      speed: elapsed ? (output * 1000) / elapsed : undefined,
      first: responses ? first / responses : undefined,
    }
  })
}

export type DayUsage = {
  requests: number
  tokens: number
  missing: number
  models: Map<string, { tokens: number; requests: number }>
}
export function usageDays(rows: UsageRow[]) {
  const days = new Map<string, DayUsage>()
  for (const row of rows) {
    const key = dayKey(new Date(row.time))
    let day = days.get(key)
    if (!day) {
      day = { requests: 0, tokens: 0, missing: 0, models: new Map() }
      days.set(key, day)
    }
    const value = reportedTokens(row)
    day.requests++
    day.tokens += value ?? 0
    if (value === undefined) {
      day.missing++
    }
    const model = day.models.get(row.model) ?? { tokens: 0, requests: 0 }
    model.tokens += value ?? 0
    model.requests++
    day.models.set(row.model, model)
  }
  return days
}

// A narrow blend straddles each true share boundary. Keep the middle of even a
// small slice solid, and use the same absolute intensity scale across the year.
export function dayGradient(day: DayUsage, max: number, color: (model: string) => string) {
  const total = day.tokens || day.requests
  const byColor = new Map<string, number>()
  for (const [model, usage] of day.models) {
    const value = day.tokens ? usage.tokens : usage.requests
    if (value) {
      const c = color(model)
      byColor.set(c, (byColor.get(c) ?? 0) + value)
    }
  }
  const parts = [...byColor].sort((a, b) => b[1] - a[1])
  const stops: string[] = []
  let pos = 0
  for (const [i, [c, n]] of parts.entries()) {
    const intensity = Math.round(24 + 76 * Math.pow(n / Math.max(max, total), 0.36))
    const fill = 'color-mix(in srgb, ' + c + ' ' + intensity + '%, var(--dsw-alias-bg-base))'
    if (parts.length === 1) {
      return fill
    }
    const start = pos + (30 * Math.min(n, parts[i - 1]?.[1] ?? 0)) / total
    pos += (n * 100) / total
    const end = pos - (30 * Math.min(n, parts[i + 1]?.[1] ?? 0)) / total
    stops.push(fill + ' ' + start.toFixed(2) + '% ' + end.toFixed(2) + '%')
  }
  return 'linear-gradient(105deg, ' + stops.join(', ') + ')'
}

export function calendarDays(anchor: Date, offset = 0) {
  const d = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate())
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 7 * (52 + 53 * offset))
  return Array.from({ length: 53 * 7 }, () => {
    const date = new Date(d)
    d.setDate(d.getDate() + 1)
    return dayKey(date)
  })
}
