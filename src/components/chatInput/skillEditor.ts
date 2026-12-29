import type { SkillReference, SkillText, TextRange } from '../../services/chat/skillText.js'
import styles from './ChatInput.module.css'

// Only nodes created by the composer may carry a binding. Pasted markup has no identity.
const tokens = new WeakMap<Node, SkillReference>()

function editorRange(root: HTMLElement) {
  const selection = window.getSelection()
  const range = selection?.rangeCount ? selection.getRangeAt(0) : undefined
  return range && root.contains(range.commonAncestorContainer) ? range : undefined
}

// IMEs and native replacements can create block elements even with pre-wrap.
// Count their line breaks in both the stored text and the restored caret position.
export function readEditor(root: HTMLElement) {
  const range = editorRange(root)
  const selection = range && { start: 0, end: 0 }
  const skillRefs: SkillReference[] = []
  let text = ''
  function mark(node: Node, index: number) {
    if (!range || !selection) {
      return
    }
    const isText = node.nodeType === Node.TEXT_NODE
    if (range.startContainer === node && (isText || index === range.startOffset)) {
      selection.start = text.length + (isText ? range.startOffset : 0)
    }
    if (range.endContainer === node && (isText || index === range.endOffset)) {
      selection.end = text.length + (isText ? range.endOffset : 0)
    }
  }
  function visit(parent: Node) {
    let index = 0
    let previousBlock = false
    for (const node of parent.childNodes) {
      mark(parent, index++)
      const block = node.nodeName === 'DIV' || node.nodeName === 'P'
      if (index > 1 && (block || previousBlock)) {
        text += '\n'
      }
      previousBlock = block
      const start = text.length
      if (node.nodeType === Node.TEXT_NODE) {
        mark(node, 0)
        text += node.textContent
      } else if (node.nodeName === 'BR') {
        // A final BR is an empty line placeholder, including inside an empty block.
        if (node.nextSibling && !['DIV', 'P'].includes(node.nextSibling.nodeName)) {
          text += '\n'
        }
      } else {
        visit(node)
        const token = tokens.get(node)
        if (token) {
          skillRefs.push({ ...token, start, end: text.length })
        }
      }
    }
    mark(parent, index)
  }
  visit(root)
  return { value: { text, skillRefs }, selection }
}

export function writeEditor(root: HTMLElement, value: SkillText) {
  const fragment = document.createDocumentFragment()
  let start = 0
  for (const ref of value.skillRefs) {
    if (start < ref.start) {
      fragment.append(value.text.slice(start, ref.start))
    }
    const token = document.createElement('strong')
    token.contentEditable = 'false'
    token.className = styles.skillReference
    token.dataset.skillId = ref.id
    token.textContent = value.text.slice(ref.start, ref.end)
    tokens.set(token, ref)
    fragment.append(token)
    start = ref.end
  }
  if (start < value.text.length) {
    fragment.append(value.text.slice(start))
  }
  // A terminal line break needs a line box. The placeholder has zero text length.
  if (value.text.endsWith('\n')) {
    fragment.append(document.createElement('br'))
  }
  root.replaceChildren(fragment)
}

export function selectionRange(root: HTMLElement): TextRange | undefined {
  const range = editorRange(root)
  if (!range) {
    return
  }
  const prefix = document.createRange()
  prefix.selectNodeContents(root)
  prefix.setEnd(range.startContainer, range.startOffset)
  const start = prefix.toString().length
  return { start, end: start + range.toString().length }
}

function point(root: HTMLElement, offset: number): [Node, number] {
  let index = 0
  for (const node of root.childNodes) {
    const length = node.textContent?.length ?? 0
    if (node.nodeType === Node.TEXT_NODE && offset <= length) {
      return [node, offset]
    }
    if (!offset) {
      return [root, index]
    }
    offset -= length
    index++
  }
  return [root, index]
}

export function selectRange(root: HTMLElement, { start, end }: TextRange) {
  root.focus({ preventScroll: true })
  const range = document.createRange()
  range.setStart(...point(root, start))
  range.setEnd(...point(root, end))
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
  const caret = range.getBoundingClientRect()
  const box = root.getBoundingClientRect()
  if (end === root.textContent?.length) {
    root.scrollTop = root.scrollHeight
  } else if (caret.height && (caret.bottom > box.bottom || caret.top < box.top)) {
    root.scrollTop += caret.top - box.top - 12
  }
}
