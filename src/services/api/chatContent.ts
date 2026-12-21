import type { ChatDelta } from './openai.js'
import { MirroredText } from './mirroredText.js'

type Chunk = Pick<ChatDelta, 'text' | 'reasoning' | 'summary' | 'beforeAnswer'>
const string = (value: unknown) => (typeof value === 'string' ? value : '')

// Only consume explicitly textual parts of structured payloads.
function parts(value: unknown, details: boolean): Chunk[] {
  if (!Array.isArray(value)) {
    return []
  }
  const chunks: Chunk[] = []
  for (const part of value) {
    switch (part?.type) {
      case 'reasoning.summary':
      case 'summary_text':
      case 'reasoning_summary': {
        const reasoning = string(part.summary) || string(part.text)
        if (reasoning) {
          chunks.push({ reasoning, summary: true })
        }
        break
      }
      case 'reasoning.text':
      case 'reasoning_text':
      case 'reasoning':
      case 'thinking': {
        const reasoning = string(part.thinking) || string(part.text) || string(part.reasoning)
        if (reasoning) {
          chunks.push({ reasoning })
        }
        break
      }
      case 'output_text':
      case 'text': {
        const text = string(part.text)
        if (text) {
          chunks.push(details ? { reasoning: text } : { text })
        }
        break
      }
    }
  }
  return chunks
}

// Legacy MiniMax and some compatible endpoints wrap the first stream segment
// in a tag. Keep only an undecided delimiter across chunks, never scan the answer.
export class ChatContent {
  private pending = ''
  private reasoning = new MirroredText()
  private answerStarted = false
  private state: 'start' | 'answer' | '</think>' | '</thinking>' = 'start';

  private *thought(source: string, value: string, summary = false): Generator<Chunk> {
    const reasoning = this.reasoning.push(source, value)
    if (reasoning) {
      yield {
        reasoning,
        ...(summary ? { summary: true } : {}),
        ...(this.answerStarted ? { beforeAnswer: true } : {}),
      }
    }
  }

  private *parseText(text: string): Generator<Chunk> {
    if (this.state === 'answer') {
      this.answerStarted = true
      yield { text }
      return
    }
    this.pending += text
    if (this.state === 'start') {
      const prefix = this.pending.trimStart().toLowerCase()
      const tags = ['<think>', '<thinking>']
      if (
        this.pending.length < 80 &&
        tags.some((tag) => tag.startsWith(prefix) && prefix !== tag)
      ) {
        return
      }
      const tag = tags.find((tag) => prefix.startsWith(tag))
      if (!tag) {
        this.state = 'answer'
        this.answerStarted = true
        yield { text: this.pending }
        this.pending = ''
        return
      }
      this.state = tag === tags[0] ? '</think>' : '</thinking>'
      this.pending = this.pending.trimStart().slice(tag.length)
    }
    const end = this.pending.search(this.state === '</think>' ? /<\/think>/i : /<\/thinking>/i)
    if (end >= 0) {
      if (end) {
        yield* this.thought('tag', this.pending.slice(0, end))
      }
      const answer = this.pending.slice(end + this.state.length)
      if (answer) {
        this.answerStarted = true
        yield { text: answer }
      }
      this.pending = ''
      this.state = 'answer'
      return
    }
    const last = this.pending.lastIndexOf('<')
    const split =
      last >= 0 && this.state.startsWith(this.pending.slice(last).toLowerCase())
        ? last
        : this.pending.length
    if (split) {
      yield* this.thought('tag', this.pending.slice(0, split))
    }
    this.pending = this.pending.slice(split)
  }

  *push(delta: Record<string, unknown>): Generator<Chunk> {
    const details = parts(delta.reasoning_details, true)
    const structured = details.length ? details : parts(delta.reasoning, true)
    const fields = new Map<string, { source: string; summary: boolean; aliases: string[] }>()
    const add = (source: string, text: string, summary = false) => {
      if (!text) {
        return
      }
      const existing = fields.get(text)
      if (existing) {
        existing.summary ||= summary
        existing.aliases.push(source)
      } else {
        fields.set(text, { source, summary, aliases: [] })
      }
    }
    for (const field of ['reasoning_content', 'reasoning', 'thinking']) {
      add(field, string(delta[field]))
    }
    // Keep adjacent parts together without rearranging mixed text and summaries.
    const runs: { text: string; summary: boolean }[] = []
    for (const part of structured) {
      const last = runs.at(-1)
      if (last && last.summary === !!part.summary) {
        last.text += part.reasoning
      } else {
        runs.push({ text: part.reasoning ?? '', summary: !!part.summary })
      }
    }
    if (runs.length === 1) {
      const { text, summary } = runs[0]
      add(summary ? 'details.summary' : 'details.text', text, summary)
    }
    add('reasoning_summary', string(delta.reasoning_summary), true)
    for (const [text, { source, summary, aliases }] of fields) {
      yield* this.thought(source, text, summary)
      for (const alias of aliases) {
        this.reasoning.align(alias, source)
      }
    }
    if (runs.length > 1) {
      for (const { text, summary } of runs) {
        yield* this.thought('details.mixed', text, summary)
      }
    }
    if (typeof delta.content === 'string' && delta.content) {
      yield* this.parseText(delta.content)
    } else {
      for (const part of parts(delta.content, false)) {
        if (part.text) {
          yield* this.parseText(part.text)
        } else if (part.reasoning) {
          yield* this.thought(
            part.summary ? 'content.summary' : 'content.text',
            part.reasoning,
            part.summary
          )
        }
      }
    }
  }

  *finish(): Generator<Chunk> {
    if (this.pending) {
      if (this.state === 'start') {
        yield { text: this.pending }
      } else {
        yield* this.thought('tag', this.pending)
      }
      this.pending = ''
    }
  }
}
