import type { ChatDelta } from './openai.js'
import type { ProviderActivity, StopReason } from './types.js'

const hostedTools = new Map<string, ProviderActivity['name']>([
  ['web_search_call', 'web_search'],
  ['file_search_call', 'file_search'],
  ['code_interpreter_call', 'code_execution'],
  ['image_generation_call', 'image_generation'],
])

type Part = { type?: string; text?: string }
type Item = {
  type?: string
  id?: string
  call_id?: string
  name?: string
  arguments?: string
  summary?: Part[]
  content?: Part[]
  status?: string
}
type Event = {
  type: string
  item_id?: string
  output_index?: number
  summary_index?: number
  content_index?: number
  arguments?: string
  text?: string
  delta?: string
  part?: Part
  item?: Item
  response?: {
    output?: Item[]
    incomplete_details?: { reason?: string }
    usage?: { output_tokens_details?: { reasoning_tokens?: number } }
  }
}

// Responses may send the same part as deltas, a part snapshot, a complete item
// and a final output array. Only publish the missing suffix of each snapshot.
export class ResponseContent {
  private seen = new Map<string, string>()
  private indices = new Map<string, number>()
  private anonymous = new Map<string, number>()
  private activities = new Map<number, ProviderActivity>()
  private nextIndex = -1
  private stopReason: StopReason = 'end_turn'
  private hasAnswer = false
  private tools = new Map<number, Item>()
  private sent = new Set<number>()

  private indexFor(type: string, id?: string, index?: number) {
    // A few gateways omit both output_index and item_id on text deltas.
    const known = id ? this.indices.get(id) : undefined
    const fallback = this.anonymous.get(type)
    const key = known ?? index ?? fallback ?? this.nextIndex--
    if (id) {
      this.indices.set(id, key)
    }
    if (!id && index === undefined) {
      this.anonymous.set(type, key)
    }
    return key
  }

  private *activity(
    index: number,
    type: string,
    id?: string,
    status?: string
  ): Generator<ChatDelta> {
    const name = hostedTools.get(type)
    if (!name) {
      return
    }
    const previous = this.activities.get(index)
    const state =
      status === 'completed'
        ? 'done'
        : ['failed', 'incomplete', 'cancelled'].includes(status ?? '')
          ? 'failed'
          : 'wip'
    if (previous && (previous.status === state || state === 'wip')) {
      return
    }
    const activity: ProviderActivity = {
      type: 'provider_activity',
      name,
      id: previous?.id ?? id ?? type + '-' + index,
      status: state,
    }
    this.activities.set(index, activity)
    yield { activity }
  }

  private *write(
    index: number,
    part: number,
    kind: 'text' | 'summary' | 'reasoning',
    value: unknown,
    snapshot = false
  ): Generator<ChatDelta> {
    if (typeof value !== 'string' || !value) {
      return
    }
    const key = [index, kind, part].join(':')
    const previous = this.seen.get(key) ?? ''
    if (snapshot && !value.startsWith(previous)) {
      return
    }
    const suffix = snapshot ? value.slice(previous.length) : value
    if (!suffix) {
      return
    }
    this.seen.set(key, previous + suffix)
    if (kind === 'text') {
      this.hasAnswer = true
      yield { text: suffix }
    } else {
      yield {
        reasoning: (!previous && part > 0 ? '\n\n' : '') + suffix,
        summary: kind === 'summary',
        beforeAnswer: this.hasAnswer,
      }
    }
  }

  private *item(item: Item, index: number): Generator<ChatDelta> {
    if (item.type === 'reasoning') {
      yield { reasoningUsed: true }
      if (Array.isArray(item.summary)) {
        for (const [i, part] of item.summary.entries()) {
          if (part?.type === 'summary_text') {
            yield* this.write(index, i, 'summary', part.text, true)
          }
        }
      }
    } else if (item.type === 'message' && Array.isArray(item.content)) {
      for (const [i, part] of item.content.entries()) {
        if (part?.type === 'output_text') {
          yield* this.write(index, i, 'text', part.text, true)
        }
        if (part?.type === 'refusal') {
          this.stopReason = 'refusal'
        }
      }
    } else if (item.type === 'function_call' && !this.sent.has(index)) {
      const pending = this.tools.get(index)
      this.sent.add(index)
      yield {
        toolCalls: [
          {
            index,
            id: item.call_id ?? pending?.call_id ?? item.id,
            name: item.name ?? pending?.name,
            arguments: item.arguments ?? pending?.arguments ?? '',
          },
        ],
      }
      this.stopReason = 'tool_use'
    } else if (item.type) {
      yield* this.activity(index, item.type, item.id, item.status)
    }
  }

  *push(e: Event): Generator<ChatDelta> {
    const id = e.item_id ?? e.item?.id
    const [, eventName, phase] = e.type.split('.')
    const kind =
      e.item?.type ??
      (eventName?.startsWith('reasoning')
        ? 'reasoning'
        : eventName === 'output_text'
          ? 'message'
          : eventName === 'function_call_arguments'
            ? 'function_call'
            : eventName)
    const index = this.indexFor(kind, id, e.output_index)
    if (hostedTools.has(kind) && eventName === kind) {
      yield* this.activity(index, kind, id, phase)
      return
    }
    const content = e.content_index ?? 0
    const summary = e.summary_index ?? 0
    switch (e.type) {
      case 'response.output_text.delta':
        yield* this.write(index, content, 'text', e.delta)
        break
      case 'response.output_item.added':
        if (e.item?.type === 'function_call') {
          this.tools.set(index, e.item)
        } else if (e.item?.type) {
          yield* this.activity(index, e.item.type, id, e.item.status)
        }
        break
      case 'response.function_call_arguments.delta':
      case 'response.function_call_arguments.done': {
        const call = this.tools.get(index)
        if (call) {
          call.arguments = e.arguments ?? (call.arguments ?? '') + (e.delta ?? '')
        }
        break
      }
      case 'response.output_text.done':
        yield* this.write(index, content, 'text', e.text, true)
        break
      case 'response.reasoning_summary_text.delta':
        yield* this.write(index, summary, 'summary', e.delta)
        break
      case 'response.reasoning_summary_text.done':
        yield* this.write(index, summary, 'summary', e.text, true)
        break
      case 'response.reasoning_summary_part.done':
        if (e.part?.type === 'summary_text') {
          yield* this.write(index, summary, 'summary', e.part.text, true)
        }
        break
      case 'response.reasoning_text.delta':
        yield* this.write(index, content, 'reasoning', e.delta)
        break
      case 'response.reasoning_text.done':
        yield* this.write(index, content, 'reasoning', e.text, true)
        break
      case 'response.refusal.delta':
      case 'response.refusal.done':
        this.stopReason = 'refusal'
        break
      case 'response.output_item.done':
        if (e.item) {
          yield* this.item(e.item, index)
        }
        break
      case 'response.completed':
      case 'response.incomplete': {
        if (Array.isArray(e.response?.output)) {
          for (const [i, item] of e.response.output.entries()) {
            if (item) {
              const key =
                (item.id ? this.indices.get(item.id) : undefined) ??
                this.anonymous.get(item.type ?? '') ??
                i
              this.anonymous.delete(item.type ?? '')
              yield* this.item(item, key)
            }
          }
        }
        if (e.type === 'response.completed') {
          for (const [key, call] of this.tools) {
            if (call.arguments) {
              yield* this.item(call, key)
            }
          }
        }
        if ((e.response?.usage?.output_tokens_details?.reasoning_tokens ?? 0) > 0) {
          yield { reasoningUsed: true }
        }
        if (e.type === 'response.incomplete' && this.stopReason !== 'refusal') {
          this.stopReason =
            e.response?.incomplete_details?.reason === 'content_filter' ? 'refusal' : 'max_tokens'
        }
        yield { done: true, stopReason: this.stopReason }
        break
      }
    }
  }
}
