import type { AssistantMessage, Session } from './types.js'

const titlePrefix = '<!-- flow-mythos:title'

export const titleInstruction = [
  '回答完成后，结合用户的目标和本轮结论，用用户的语言概括一个具体、简短的会话标题（中文约 6 至 16 字，英文约 3 至 8 个词）。',
  '标题元数据独占最后一行，放在正文和所有其他指令（包括绘图或澄清指令）之后。格式为 ' +
    titlePrefix +
    ' 标题内容 -->，将“标题内容”替换为实际标题。',
  '不要解释这行元数据，不要包含隐私信息。若用户要求严格的输出格式，请省略这行。',
].join('')

export const needsTitle = (session: Session) => session.titlePending ?? !session.title.trim()

export function cleanTitle(value?: string) {
  const title = value?.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim()
  return title && title !== '标题内容' && !/[<>]/.test(title) && [...title].length <= 64
    ? title
    : undefined
}

/** 只取最后独立一行。流式输出可能在注释的任意位置分片，不能把半截指令显示或保存为正文。 */
export function splitTitle(text: string, streaming: boolean) {
  const end = text.trimEnd()
  const start = end.lastIndexOf('\n') + 1
  const line = end.slice(start).trimStart()
  const marker = /^<!--\s*flow-mythos:title(?=\s|$)/i.exec(line)
  const partial =
    (streaming || line.startsWith('<!-- flow-mythos:t')) &&
    line.length > 0 &&
    line.length < titlePrefix.length &&
    titlePrefix.startsWith(line.toLowerCase())
  if (!marker && !partial) {
    return { text }
  }
  const close = line.indexOf('-->', marker?.[0].length)
  if (close >= 0 && close + 3 !== line.length) {
    return { text }
  }
  const title = marker && close >= 0 ? cleanTitle(line.slice(marker[0].length, close)) : undefined
  return { text: end.slice(0, start).trimEnd(), title }
}

/** 标题可能跨越多个文本块。保留原有的引用、思考和工具块。 */
export function trimReplyEnd(reply: AssistantMessage, remaining: number) {
  if (remaining <= 0) {
    return reply
  }
  const blocks = [...reply.blocks]
  for (let i = blocks.length - 1; i >= 0 && remaining > 0; i--) {
    const block = blocks[i]
    if (block.type === 'text') {
      blocks[i] = { ...block, text: block.text.slice(0, -remaining) }
      remaining -= block.text.length
    }
  }
  return { ...reply, blocks }
}
