import type { ChatDelta } from './openai.js'
import type { ProviderActivity, StopReason } from './types.js'
import { MirroredText } from './mirroredText.js'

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
  sequence_number?: number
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
  private finished = new Set<string>()
  private identities: { type: string; id?: string; index?: number }[] = []
  private published = new Map<number, number | undefined>()
  private sequences = new Set<number>()
  private mirrors = new Map<string, MirroredText>()
  private activities = new Map<number, ProviderActivity>()
  private stopReason: StopReason = 'end_turn'
  private hasAnswer = false
  private tools = new Map<number, Item>()
  private sent = new Set<number>()

  private indexFor(type: string, id?: string, index?: number, available?: Set<number>) {
    // Stable internal keys survive a missing ID, an index supplied later or a
    // reordered final array. Never reuse an index across conflicting IDs or types.
    const items = this.identities
    let key = id ? items.findIndex((item) => item.type === type && item.id === id) : -1
    if (key < 0 && index !== undefined) {
      key = items.findIndex(
        (item, i) =>
          (!available || available.has(i)) &&
          item.type === type &&
          item.index === index &&
          (!id || !item.id)
      )
    }
    if (key < 0) {
      const candidates = items.filter(
        (item, i) =>
          (!available || available.has(i)) &&
          item.type === type &&
          (!id || !item.id) &&
          (index === undefined || item.index === undefined)
      )
      // Without either identifier, follow the most recently opened item. Only
      // bind a new identifier if there is one compatible provisional item.
      if (candidates.length === 1 || (!id && index === undefined && candidates.length)) {
        key = items.lastIndexOf(candidates[candidates.length - 1])
      } else {
        key = items.push({ type }) - 1
      }
    }
    const item = items[key]
    item.id ??= id
    item.index = index ?? item.index
    return key
  }

  private position(item: number, part = 0): NonNullable<ChatDelta['position']> {
    const index = this.identities[item].index
    this.published.set(item, index)
    return { item, index, part }
  }

  // Gateways can prepend a previously omitted summary to the final array,
  // shifting every anonymous message. Match the streamed prefix before trusting
  // a shifted index. Each item may be matched once, even for equal answers.
  private reconcileOutput(output: Item[]) {
    const available = new Set(this.identities.keys())
    const keys = output.map((item) => {
      if (!item?.id) {
        return undefined
      }
      const key = this.identities.findIndex((old) => old.type === item.type && old.id === item.id)
      if (key < 0) {
        return undefined
      }
      available.delete(key)
      return key
    })
    for (const [i, item] of output.entries()) {
      if (!item || keys[i] !== undefined) {
        continue
      }
      const parts =
        item.type === 'reasoning'
          ? item.summary
          : item.type === 'message'
            ? item.content
            : undefined
      if (!Array.isArray(parts)) {
        continue
      }
      const kind = item.type === 'message' ? 'text' : 'summary'
      let best: number | undefined
      let longest = 0
      for (const key of available) {
        const old = this.identities[key]
        if (old.type !== item.type || (old.id && item.id)) {
          continue
        }
        let matched = 0
        const compatible = parts.every((part, j) => {
          const prefix = this.seen.get([key, kind, j].join(':'))
          if (!prefix) {
            return true
          }
          matched += prefix.length
          return typeof part?.text === 'string' && part.text.startsWith(prefix)
        })
        if (
          compatible &&
          matched &&
          (matched > longest || (matched === longest && old.index === i))
        ) {
          best = key
          longest = matched
        }
      }
      if (best !== undefined) {
        keys[i] = best
        available.delete(best)
      }
    }
    for (const [i, item] of output.entries()) {
      if (item) {
        const key = keys[i] ?? this.indexFor(item.type ?? '', item.id, i, available)
        keys[i] = key
        available.delete(key)
        this.identities[key].index = i
        this.identities[key].id ??= item.id
      }
    }
    return keys
  }

  private *reorder(item: number): Generator<ChatDelta> {
    if (this.published.has(item) && this.published.get(item) !== this.identities[item].index) {
      yield { position: this.position(item) }
    }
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
    yield { activity, position: this.position(index) }
  }

  private *write(
    index: number,
    part: number,
    kind: 'text' | 'summary' | 'reasoning',
    value: unknown,
    snapshot = false
  ): Generator<ChatDelta> {
    const key = [index, kind, part].join(':')
    if (snapshot) {
      this.finished.add(key)
    } else if (this.finished.has(key)) {
      return
    }
    if (typeof value !== 'string' || !value) {
      return
    }
    const previous = this.seen.get(key) ?? ''
    if (snapshot && !value.startsWith(previous)) {
      return
    }
    const delta = snapshot ? value.slice(previous.length) : value
    if (!delta) {
      return
    }
    this.seen.set(key, previous + delta)
    if (kind === 'text') {
      this.hasAnswer = true
      yield { text: delta, position: this.position(index, part) }
      return
    }
    // Summary and reasoning have independent snapshot offsets. Align only
    // corresponding parts so equal text in two different steps survives.
    const partKey = index + ':' + part
    const mirror = this.mirrors.get(partKey) ?? new MirroredText()
    this.mirrors.set(partKey, mirror)
    const first = !mirror.length
    const suffix = mirror.push(kind, delta)
    const summary = kind === 'summary'
    if (suffix) {
      yield {
        reasoning: (first && part > 0 ? '\n\n' : '') + suffix,
        summary,
        beforeAnswer: this.hasAnswer,
        position: this.position(index, part),
      }
    } else if (summary && !previous) {
      yield { summary: true, position: this.position(index, part) }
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
      if (Array.isArray(item.content)) {
        for (const [i, part] of item.content.entries()) {
          if (part?.type === 'reasoning_text') {
            yield* this.write(index, i, 'reasoning', part.text, true)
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
            index: this.identities[index].index ?? index,
            id: item.call_id ?? pending?.call_id ?? item.id,
            name: item.name ?? pending?.name,
            arguments: item.arguments ?? pending?.arguments ?? '',
          },
        ],
        position: this.position(index),
      }
      this.stopReason = 'tool_use'
    } else if (item.type) {
      yield* this.activity(index, item.type, item.id, item.status)
    }
  }

  *push(e: Event): Generator<ChatDelta> {
    if (typeof e.type !== 'string') {
      return
    }
    if (typeof e.sequence_number === 'number') {
      if (this.sequences.has(e.sequence_number)) {
        return
      }
      this.sequences.add(e.sequence_number)
    }
    const id = e.item_id ?? e.item?.id
    const [, eventName, phase] = e.type.split('.')
    const kind =
      e.item?.type ??
      (eventName?.startsWith('reasoning')
        ? 'reasoning'
        : eventName === 'output_text' || eventName === 'content_part' || eventName === 'refusal'
          ? 'message'
          : eventName === 'function_call_arguments'
            ? 'function_call'
            : eventName)
    if (
      !['message', 'reasoning', 'function_call', 'completed', 'incomplete'].includes(kind) &&
      !hostedTools.has(kind)
    ) {
      return
    }
    const index = this.indexFor(kind, id, e.output_index)
    yield* this.reorder(index)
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
      case 'response.content_part.done':
        if (e.part?.type === 'output_text') {
          yield* this.write(index, content, 'text', e.part.text, true)
        }
        break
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
          const keys = this.reconcileOutput(e.response.output)
          for (const [i, item] of e.response.output.entries()) {
            const key = keys[i]
            if (item && key !== undefined) {
              yield* this.reorder(key)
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
