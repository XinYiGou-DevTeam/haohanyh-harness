import { getVisibleMessages } from '../../services/chat/branches.js'
import { describeReply } from '../../services/chat/describe.js'
import { stripClarificationDirective } from '../messages/clarification.js'
import {
  replyModelId,
  type Session,
  type SessionSummary,
  type Message,
  type UserMessage,
} from '../../services/chat/types.js'
import { buildReplyView, type Step } from '../../services/chat/view.js'
import type { Preferences } from '../../services/enhance/state.js'
import { dayKey } from '../../services/enhance/usage.js'

export type SessionRow = SessionSummary & {
  modelIds: string[]
  project: string
  projectKey: string
}
export type Preview = { first: string; last: string }
export type Localize = (zh: string, en: string) => string

function visibleText(message: Message) {
  if (message.role === 'user') {
    return [message.content, ...message.files.map((f) => f.name)].filter(Boolean).join(' ')
  }
  if (message.stopReason === 'refusal') {
    return describeReply(message)?.text ?? ''
  }
  return (
    stripClarificationDirective(
      message.blocks.map((b) => (b.type === 'text' && !b.isTemplate ? b.text : '')).join('')
    ) ||
    describeReply(message)?.text ||
    ''
  )
}

// Keep only the ends of the selected branch in the temporary search index.
export function preview(session: Session): Preview {
  const messages = getVisibleMessages(session)
  let first = '',
    last = ''
  for (let i = 0; i < messages.length && !first; i++) {
    first = visibleText(messages[i]).trim()
  }
  for (let i = messages.length - 1; i >= 0 && !last; i--) {
    last = visibleText(messages[i]).trim()
  }
  return { first, last }
}

export function filterSessions(
  rows: SessionRow[],
  filter: Preferences,
  index: Map<string, Preview>,
  advanced = true
) {
  const query = filter.search.trim().toLowerCase()
  return rows
    .filter((s) => {
      const day = dayKey(new Date(s[filter.sort]))
      if (
        (filter.from && day < filter.from) ||
        (filter.to && day > filter.to) ||
        (filter.model && !s.modelIds.includes(filter.model)) ||
        (filter.mode && s.sessionMode !== filter.mode)
      ) {
        return false
      }
      if (!query) {
        return true
      }
      if (!advanced) {
        return s.title.toLowerCase().includes(query)
      }
      const snippet = index.get(s.id)
      return [
        s.title,
        s.project,
        s.workspaceName,
        s.id,
        ...s.modelIds,
        snippet?.first,
        snippet?.last,
      ].some((value) => value?.toLowerCase().includes(query))
    })
    .sort((a, b) => (a[filter.sort] - b[filter.sort]) * (filter.ascending ? 1 : -1))
}

export function sessionSections(rows: SessionRow[], filter: Preferences) {
  const sections = new Map<string, SessionRow[]>()
  for (const row of rows) {
    const key = filter.groupBy === 'project' ? row.projectKey : dayKey(new Date(row[filter.sort]))
    const group = sections.get(key)
    if (group) {
      group.push(row)
    } else {
      sections.set(key, [row])
    }
  }
  return Array.from(sections, ([key, items]) => ({ key, items }))
}

export type FileChange = { path: string; before?: string; after: string }
export type TimelineStep = {
  label: string
  status?: string
  body?: string
  args?: string
  change?: FileChange
}

function stepInfo(step: Step, l: Localize): TimelineStep {
  switch (step.type) {
    case 'file':
    case 'plugin': {
      const { call, result } = step
      const input = call.input as Record<string, unknown> | null
      const path = step.type === 'file' && typeof input?.path === 'string' ? input.path : ''
      let change: FileChange | undefined
      if (
        path &&
        result?.status === 'done' &&
        (!result.origin || result.origin === 'builtin') &&
        !result.plugin
      ) {
        if (
          call.name === 'edit_file' &&
          typeof input?.oldText === 'string' &&
          typeof input.newText === 'string' &&
          input.oldText !== input.newText
        ) {
          change = { path, before: input.oldText, after: input.newText }
        } else if (call.name === 'write_file' && typeof input?.content === 'string') {
          change = { path, after: input.content }
        }
      }
      return {
        label: [call.pluginName, call.name, path].filter(Boolean).join(' · '),
        status: result?.status ?? 'unknown',
        change,
        args: change ? undefined : call.partialJson || JSON.stringify(input, null, 2),
        body: result?.content,
      }
    }
    case 'text':
      return {
        label: l('过程说明', 'Progress'),
        body: stripClarificationDirective(step.text ?? step.markdown),
      }
    case 'thinking':
      return { label: l('思考', 'Reasoning'), body: step.blocks.map((b) => b.thinking).join('') }
    case 'activity':
      return { label: step.name, status: step.status }
    case 'search':
      return {
        label: [l('搜索', 'Search'), ...step.queries].join(' · '),
        status: step.status,
        body: step.results
          .map((r) => [r.title, r.url, r.snippet].filter(Boolean).join('\n'))
          .join('\n\n'),
      }
    case 'find':
      return {
        label: l('页内查找', 'Find in page'),
        body: step.patterns.map((p) => p.pattern).join('\n'),
        status: step.patterns.some((p) => p.status === 'failed') ? 'failed' : undefined,
      }
    case 'open':
    case 'read_link': {
      const pages = step.type === 'open' ? step.pages : step.links
      return {
        label: l('阅读网页', 'Read page'),
        body: pages.map((p) => [p.title, p.url].filter(Boolean).join('\n')).join('\n\n'),
        status: pages.some((p) => p.status === 'failed') ? 'failed' : undefined,
      }
    }
  }
}

export type Turn = {
  id: string
  question?: UserMessage
  answers: {
    id: string
    time: number
    model: string
    status: string
    text: string
    steps: TimelineStep[]
    tools: number
  }[]
}
export type ReaderMode = 'all' | 'chat' | 'changes'

export function sessionTurns(session: Session, l: Localize) {
  const turns: Turn[] = []
  for (const m of getVisibleMessages(session)) {
    if (m.role === 'user') {
      turns.push({ id: m.id, question: m, answers: [] })
      continue
    }
    if (!turns.length) {
      turns.push({ id: m.id, answers: [] })
    }
    const view =
      m.stopReason === 'refusal'
        ? null
        : buildReplyView(m, m.status === 'streaming' || m.status === 'pending')
    const steps = view?.steps.map((step) => stepInfo(step, l)) ?? []
    const tools = !view
      ? 0
      : m.blocks.filter(
          (b) =>
            b.type === 'tool_use' || b.type === 'server_tool_use' || b.type === 'provider_activity'
        ).length
    const text =
      stripClarificationDirective(view?.answer?.text ?? '') || describeReply(m)?.text || ''
    turns[turns.length - 1].answers.push({
      id: m.id,
      time: m.createdAt,
      model: replyModelId(m) || 'Harness',
      status: m.status,
      text,
      steps,
      tools,
    })
  }
  return turns
}

// Match unchanged lines inside an edit as well as at its edges. For very large
// replacements show the two exact blocks without a quadratic allocation.
export function editLines({ before, after }: FileChange) {
  if (before === undefined) {
    return
  }
  const lines = (value: string) => (value ? value.replaceAll('\r\n', '\n').split('\n') : [])
  const a = lines(before),
    b = lines(after)
  let start = 0,
    end = 0
  while (start < a.length && start < b.length && a[start] === b[start]) {
    start++
  }
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  ) {
    end++
  }
  const rows = a.length - start - end,
    cols = b.length - start - end
  const groups: { side: 'same' | 'removed' | 'added'; lines: string[] }[] = []
  let added = 0,
    removed = 0
  const push = (side: 'same' | 'removed' | 'added', line: string) => {
    if (side === 'added') {
      added++
    }
    if (side === 'removed') {
      removed++
    }
    const prev = groups.at(-1)
    if (prev?.side === side) {
      prev.lines.push(line)
    } else {
      groups.push({ side, lines: [line] })
    }
  }
  for (let i = 0; i < start; i++) {
    push('same', a[i])
  }
  const width = cols + 1
  const lengths = (rows + 1) * width <= 250000 ? new Uint32Array((rows + 1) * width) : undefined
  if (lengths) {
    for (let i = rows - 1; i >= 0; i--) {
      for (let j = cols - 1; j >= 0; j--) {
        const k = i * width + j
        lengths[k] =
          a[start + i] === b[start + j]
            ? 1 + lengths[k + width + 1]
            : Math.max(lengths[k + width], lengths[k + 1])
      }
    }
  }
  let i = 0,
    j = 0
  while (i < rows || j < cols) {
    const k = i * width + j
    if (i < rows && j < cols && a[start + i] === b[start + j]) {
      push('same', a[start + i++])
      j++
    } else if (i < rows && (j === cols || !lengths || lengths[k + width] >= lengths[k + 1])) {
      push('removed', a[start + i++])
    } else {
      push('added', b[start + j++])
    }
  }
  for (let k = a.length - end; k < a.length; k++) {
    push('same', a[k])
  }
  return { groups, added, removed, exact: !!lengths }
}

export function containsText(text: string | undefined, query: string) {
  return !!query && !!text?.toLowerCase().includes(query)
}
export function matchesStep(step: TimelineStep, query: string) {
  return [step.label, step.args, step.body, step.change?.before, step.change?.after].some((text) =>
    containsText(text, query)
  )
}
export function matchesTurn(turn: Turn, mode: ReaderMode, query: string) {
  return (
    containsText(turn.question?.content, query) ||
    turn.question?.files.some((f) => containsText(f.name, query)) ||
    turn.answers.some(
      (a) =>
        (mode !== 'changes' && containsText(a.text, query)) ||
        (mode !== 'chat' &&
          a.steps.some((step) => (mode === 'all' || step.change) && matchesStep(step, query)))
    )
  )
}

export function conversationMarkdown(title: string, turns: Turn[], l: Localize) {
  const parts = ['# ' + title]
  for (const { question, answers } of turns) {
    if (question) {
      parts.push('## ' + l('你', 'You'), question.content, ...question.files.map((f) => f.name))
    }
    for (const a of answers) {
      if (a.text) {
        parts.push('## ' + a.model, a.text)
      }
    }
  }
  return parts.join('\n\n') + '\n'
}
