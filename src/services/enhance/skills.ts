import { parseDocument } from 'yaml'
import { change, markdown, state, type Skill } from './state.js'
import { record } from '../plugins/schema.js'

export function parseSkill(text: string) {
  const { header, body } = markdown(text)
  const doc = parseDocument(header, { schema: 'core', uniqueKeys: true })
  if (doc.errors.length || doc.warnings.length) {
    throw Error('YAML · ' + (doc.errors[0] ?? doc.warnings[0]).message.slice(0, 150))
  }
  const data: unknown = doc.toJS({ maxAliasCount: 0 })
  record(data)
  const { name, description, compatibility, metadata, license } = data
  if (
    typeof name !== 'string' ||
    name.length > 64 ||
    !/^[\p{Ll}\p{Lo}\p{Nd}]+(?:-[\p{Ll}\p{Lo}\p{Nd}]+)*$/u.test(name)
  ) {
    throw Error('name · a-z, 0-9, - · 1–64')
  }
  if (typeof description !== 'string' || !description.trim() || description.length > 1024) {
    throw Error('description · 1–1024')
  }
  if (
    compatibility !== undefined &&
    (typeof compatibility !== 'string' || !compatibility.trim() || compatibility.length > 500)
  ) {
    throw Error('compatibility · 1–500')
  }
  if (license !== undefined && typeof license !== 'string') {
    throw Error('license')
  }
  if (metadata !== undefined) {
    record(metadata)
    if (Object.values(metadata).some((v) => typeof v !== 'string')) {
      throw Error('metadata')
    }
  }
  if (data['allowed-tools'] !== undefined && typeof data['allowed-tools'] !== 'string') {
    throw Error('allowed-tools')
  }
  return { name, description: description.trim(), body }
}
export function saveSkill(text: string, source: string, previous?: Skill) {
  const { name, description } = parseSkill(text)
  const { skills } = state()
  if (skills.some((s) => s.name === name && s.id !== previous?.id)) {
    throw Error('duplicate')
  }
  const skill = {
    id: previous?.id ?? crypto.randomUUID(),
    name,
    description,
    source,
    enabled: previous?.enabled ?? true,
  }
  return change(
    { skills: previous ? skills.map((s) => (s.id === skill.id ? skill : s)) : [...skills, skill] },
    { id: skill.id, text }
  )
}
export function removeSkill(id: string) {
  const { skills, selected } = state()
  return change(
    {
      skills: skills.filter((s) => s.id !== id),
      selected: Object.fromEntries(
        Object.entries(selected).map(([key, ids]) => [key, ids.filter((v) => v !== id)])
      ),
    },
    { id }
  )
}
