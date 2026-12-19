import { translate } from '../../i18n/index.js'

export type ClarificationOption = {
  label: string
  description?: string
  recommended?: boolean
}

export type ClarificationStep = {
  id: string
  eyebrow?: string
  question: string
  options: ClarificationOption[]
  multiple?: boolean
  required?: boolean
  placeholder?: string
}

export type ClarificationRequest = {
  title: string
  steps: ClarificationStep[]
}

type UnknownRecord = Record<string, unknown>

const DIRECTIVE_PATTERN =
  /<!--\s*flow-mythos:clarify\s*([\s\S]*?)\s*-->|<flow-mythos-clarify\b[^>]*>([\s\S]*?)<\/flow-mythos-clarify>/gi

const record = (value: unknown): UnknownRecord | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as UnknownRecord) : null

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

const boolean = (value: unknown, fallback: boolean) =>
  typeof value === 'boolean' ? value : fallback

const normalizeOption = (value: unknown): ClarificationOption | null => {
  if (typeof value === 'string') {
    const label = value.trim()
    return label ? { label } : null
  }
  const item = record(value)
  if (!item) {
    return null
  }
  const label = text(item.label || item.title || item.name)
  if (!label) {
    return null
  }
  const description = text(item.description || item.detail || item.hint)
  return {
    label,
    ...(description ? { description } : {}),
    recommended: boolean(item.recommended || item.recommend, false),
  }
}

const normalizeStep = (value: unknown, index: number): ClarificationStep | null => {
  const item = record(value)
  if (!item) {
    return null
  }
  const question = text(item.question || item.prompt || item.title)
  if (!question) {
    return null
  }
  const rawOptions = Array.isArray(item.options) ? item.options : []
  const options = rawOptions
    .map(normalizeOption)
    .filter((option): option is ClarificationOption => !!option)
  return {
    id: text(item.id) || `step-${index + 1}`,
    ...(text(item.eyebrow || item.kicker || item.category)
      ? { eyebrow: text(item.eyebrow || item.kicker || item.category) }
      : {}),
    question,
    options,
    multiple: boolean(item.multiple || item.multi, false),
    required: boolean(item.required, options.length > 0),
    ...(text(item.placeholder || item.inputPlaceholder)
      ? { placeholder: text(item.placeholder || item.inputPlaceholder) }
      : {}),
  }
}

const normalizeRequest = (value: unknown): ClarificationRequest | null => {
  const item = record(value)
  if (!item) {
    return null
  }
  const rawSteps = Array.isArray(item.steps)
    ? item.steps
    : Array.isArray(item.questions)
      ? item.questions
      : item.question
        ? [item]
        : []
  const steps = rawSteps.map(normalizeStep).filter((step): step is ClarificationStep => !!step)
  if (steps.length === 0) {
    return null
  }
  return {
    title: text(item.title || item.heading) || translate('uiAINeedsYourConfirmation'),
    steps,
  }
}

const parsePayload = (payload: string) => {
  try {
    return normalizeRequest(JSON.parse(payload.trim()))
  } catch {
    return null
  }
}

/**
 * 模型可以用一段隐藏的 JSON 指令请求结构化澄清流程。
 * 示例：<!-- flow-mythos:clarify {"steps":[{"question":"...","options":["..."]}]} -->
 */
export const parseClarification = (value: string) => {
  let request: ClarificationRequest | null = null
  const visibleText = value.replace(DIRECTIVE_PATTERN, (match, commentPayload, tagPayload) => {
    const parsed = parsePayload(String(commentPayload || tagPayload || ''))
    if (!parsed) {
      return match
    }
    request ||= parsed
    return ''
  })
  return { request, visibleText: visibleText.replace(/\n{3,}/g, '\n\n').trim() }
}

export const stripClarificationDirective = (value: string) => parseClarification(value).visibleText
