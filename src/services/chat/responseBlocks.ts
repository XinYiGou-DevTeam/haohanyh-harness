import type { ChatDelta } from '../api/openai.js'
import { parseFunctionCall } from './reply.js'
import type { AssistantMessage, ReplyBlock } from './types.js'

type Entry = { item: number; part: number; block: ReplyBlock }

/** One Responses request. Keep earlier tool rounds and continuation prefixes untouched. */
export class ResponseBlocks {
  private entries: Entry[] = []
  private indices = new Map<number, number>()

  constructor(private readonly start: number) {}

  apply(reply: AssistantMessage, event: ChatDelta, now: number): AssistantMessage {
    if (!event.position) {
      return reply
    }
    const { item, index, part = 0 } = event.position
    let reorder = index !== undefined && this.indices.get(item) !== index
    if (index !== undefined) {
      this.indices.set(item, index)
    }
    const entry = this.entries.find((e) => e.item === item && e.part === part)
    const old = entry?.block
    let block: ReplyBlock | undefined
    if (event.text) {
      block = { type: 'text', text: (old?.type === 'text' ? old.text : '') + event.text }
    } else if (event.reasoning || (event.summary && old?.type === 'thinking')) {
      const previous = old?.type === 'thinking' ? old : undefined
      block = {
        type: 'thinking',
        startedAt: event.beforeAnswer ? undefined : now,
        ...previous,
        thinking: (previous?.thinking ?? '') + (event.reasoning ?? ''),
        summary: previous?.summary || event.summary,
      }
    } else if (event.activity) {
      block = event.activity
    } else if (event.toolCalls?.[0]) {
      // Responses emits one function call per output item.
      block = parseFunctionCall(event.toolCalls[0])
    }
    if (block && entry) {
      entry.block = block
    } else if (block) {
      let at = this.entries.length
      // Some gateways never supply indices. Late summaries and search results
      // still precede the answer, even when the answer spans several parts.
      const sibling = this.entries.findLastIndex((e) => e.item === item)
      if (sibling >= 0) {
        // A content_index or summary_index is useful even without output_index.
        at = sibling + 1
        while (at && this.entries[at - 1].item === item && this.entries[at - 1].part > part) {
          at--
        }
      } else if (event.beforeAnswer || (event.activity && event.activity.status !== 'wip')) {
        while (at && this.entries[at - 1].block.type === 'text') {
          at--
        }
      }
      this.entries.splice(at, 0, { item, part, block })
      reorder = true
    }
    if (reorder) {
      // Sort only known positions. Leave provisional items in their slots until
      // an output_item or the final output array supplies their order.
      const known = this.entries.filter((e) => this.indices.has(e.item))
      known.sort(
        (a, b) =>
          (this.indices.get(a.item) ?? 0) - (this.indices.get(b.item) ?? 0) || a.part - b.part
      )
      let slot = 0
      this.entries = this.entries.map((e) => (this.indices.has(e.item) ? known[slot++] : e))
      for (const [i, current] of this.entries.entries()) {
        const value = current.block
        if (
          value.type === 'thinking' &&
          value.startedAt !== undefined &&
          value.endedAt === undefined &&
          i < this.entries.length - 1
        ) {
          current.block = { ...value, endedAt: now }
        }
      }
    }
    return {
      ...reply,
      status: 'streaming',
      blocks: [...reply.blocks.slice(0, this.start), ...this.entries.map((e) => e.block)],
    }
  }
}
