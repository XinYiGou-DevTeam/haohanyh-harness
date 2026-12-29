import type { Skill } from '../harness/skills.js'

// UTF-16 offsets match DOM ranges. Only explicit completion or restored IDs create references.
export type SkillReference = { id: string; start: number; end: number; automatic?: boolean }
export type SkillText = { text: string; skillRefs: SkillReference[] }
export type TextRange = { start: number; end: number }
export type Query = TextRange & { query: string }

export function slashQuery({ text, skillRefs }: SkillText, caret: number): Query | undefined {
  const match = /(?:^|\s)\/([\p{L}\p{M}\p{N}_-]*)$/u.exec(text.slice(0, caret))
  if (!match || /^[./\\:]/.test(text.slice(caret))) {
    return
  }
  const start = caret - match[1].length - 1
  if (!skillRefs.some((ref) => start < ref.end && caret > ref.start)) {
    return { start, end: caret, query: match[1] }
  }
  return undefined
}

export function candidates(skills: Skill[], input: string, refs: SkillReference[] = []) {
  const query = input.toLowerCase()
  const selected = new Set(refs.map((ref) => ref.id))
  const prefix: Skill[] = []
  const other: Skill[] = []
  for (const skill of skills) {
    if (!skill.enabled || selected.has(skill.id)) {
      continue
    }
    const name = skill.name.toLowerCase()
    if (name.startsWith(query)) {
      prefix.push(skill)
    } else if (name.includes(query) || skill.description.toLowerCase().includes(query)) {
      other.push(skill)
    }
  }
  return prefix.concat(other)
}

// Expand partial selections to cover whole tokens. Never infer IDs from inserted text.
export function replaceRange(value: SkillText, range: TextRange, insert: string, skill?: Skill) {
  let { start, end } = range
  const skillRefs: SkillReference[] = []
  for (const ref of value.skillRefs) {
    if (ref.end <= start) {
      skillRefs.push(ref)
    } else if (ref.start < end || ref.start < start) {
      start = Math.min(start, ref.start)
      end = Math.max(end, ref.end)
    }
  }
  if (skill) {
    insert = '/' + skill.name
    skillRefs.push({ id: skill.id, start, end: start + insert.length })
    if (value.text[end] === ' ') {
      end++
    }
    insert += ' '
  }
  const caret = start + insert.length
  const delta = caret - end
  for (const ref of value.skillRefs) {
    if (ref.start >= end) {
      skillRefs.push({ ...ref, start: ref.start + delta, end: ref.end + delta })
    }
  }
  const text = value.text.slice(0, start) + insert + value.text.slice(end)
  return { value: { text, skillRefs }, caret }
}

export function retained(skills: Skill[], ids: readonly string[]): SkillText {
  const skillRefs: SkillReference[] = []
  let text = ''
  for (const id of new Set(ids)) {
    const skill = skills.find((s) => s.id === id && s.enabled)
    if (skill) {
      const start = text.length
      text += '/' + skill.name + ' '
      skillRefs.push({ id, start, end: text.length - 1, automatic: true })
    }
  }
  return { text, skillRefs }
}

export function withoutSkills({ text, skillRefs }: SkillText, automaticOnly = false) {
  for (let i = skillRefs.length - 1; i >= 0; i--) {
    const { start, end, automatic } = skillRefs[i]
    if (automatic || !automaticOnly) {
      text = text.slice(0, start) + text.slice(end + Number(text[end] === ' '))
    }
  }
  return text
}

export function reconcile(value: SkillText, skills: Skill[]): SkillText {
  let next = value
  for (let i = value.skillRefs.length - 1; i >= 0; i--) {
    const ref = value.skillRefs[i]
    const skill = skills.find((s) => s.id === ref.id && s.enabled)
    if (!skill) {
      const end = ref.end + Number(next.text[ref.end] === ' ')
      next = replaceRange(next, { start: ref.start, end }, '').value
    } else if (next.text.slice(ref.start, ref.end) !== '/' + skill.name) {
      const token = '/' + skill.name
      const delta = token.length - (ref.end - ref.start)
      next = {
        text: next.text.slice(0, ref.start) + token + next.text.slice(ref.end),
        skillRefs: next.skillRefs.map((item, index) =>
          index < i
            ? item
            : index === i
              ? { ...item, end: item.end + delta }
              : { ...item, start: item.start + delta, end: item.end + delta }
        ),
      }
    }
  }
  return next
}
