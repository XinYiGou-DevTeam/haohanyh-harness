import { getVisibleMessages } from '../chat/branches.js'
import { describeReply } from '../chat/describe.js'
import { stripClarificationDirective } from '../../components/messages/clarification.js'
import {
  replyModelId,
  type Session,
  type SessionSummary,
  type Message,
  type UserMessage,
} from '../chat/types.js'
import { buildReplyView, type Step } from '../chat/view.js'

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
      turns.push({
        id: m.id,
        question: {
          id: m.id,
          role: 'user',
          createdAt: m.createdAt,
          content: m.content,
          files: m.files.map(({ id, name, size, isImage, mimeType }) => ({
            id,
            name,
            size,
            isImage,
            mimeType,
            serverId: null,
          })),
        },
        answers: [],
      })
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
