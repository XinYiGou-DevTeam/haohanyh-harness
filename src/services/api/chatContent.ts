import type { ChatDelta } from './openai.js'

type Chunk = Pick<ChatDelta, 'text' | 'reasoning' | 'summary' | 'beforeAnswer'>
const string = (value: unknown) => (typeof value === 'string' ? value : '')

// Some gateways mirror one field into several aliases. Choose one representation
// per delta and only consume explicitly textual parts of structured payloads.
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
  private hasSeparateReasoning = false
  private answerStarted = false
  private state: 'start' | 'answer' | '</think>' | '</thinking>' = 'start';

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
      if (end && !this.hasSeparateReasoning) {
        yield { reasoning: this.pending.slice(0, end) }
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
    const split = last >= 0 && this.state.startsWith(this.pending.slice(last).toLowerCase()) ? last : this.pending.length
    if (split && !this.hasSeparateReasoning) {
      yield { reasoning: this.pending.slice(0, split) }
    }
    this.pending = this.pending.slice(split)
  }

  *push(delta: Record<string, unknown>): Generator<Chunk> {
    const direct =
      string(delta.reasoning_content) || string(delta.reasoning) || string(delta.thinking)
    const details = parts(delta.reasoning_details, true)
    const structured = details.length ? details : parts(delta.reasoning, true)
    const summary = string(delta.reasoning_summary)
    this.hasSeparateReasoning ||= !!(direct || structured.length || summary)
    if (direct) {
      yield {
        reasoning: direct,
        ...(this.answerStarted ? { beforeAnswer: true } : {}),
        ...(structured.some((p) => p.summary && p.reasoning === direct) ? { summary: true } : {}),
      }
    } else if (structured.length) {
      for (const chunk of structured) {
        yield { ...chunk, ...(this.answerStarted ? { beforeAnswer: true } : {}) }
      }
    } else if (summary) {
      yield { reasoning: summary, summary: true, ...(this.answerStarted ? { beforeAnswer: true } : {}) }
    }
    if (typeof delta.content === 'string' && delta.content) {
      yield* this.parseText(delta.content)
    } else {
      for (const part of parts(delta.content, false)) {
        if (part.text) {
          yield* this.parseText(part.text)
        } else if (!direct && !structured.length && !summary) {
          this.hasSeparateReasoning = true
          yield part
        }
      }
    }
  }

  *finish(): Generator<Chunk> {
    if (this.pending && (this.state === 'start' || !this.hasSeparateReasoning)) {
      yield this.state === 'start' ? { text: this.pending } : { reasoning: this.pending }
      this.pending = ''
    }
  }
}
