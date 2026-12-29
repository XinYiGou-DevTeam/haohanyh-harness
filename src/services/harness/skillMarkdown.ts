import { parseDocument } from 'yaml'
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

function markdown(text: string) {
  const match = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*\n([\s\S]+)$/.exec(
    text.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n')
  )
  if (
    !match ||
    !match[2].trim() ||
    text.includes('\0') ||
    new TextEncoder().encode(text).length > 256 * 1024
  ) {
    throw Error('SKILL.md · --- YAML --- + Markdown · 256 KiB')
  }
  return { header: match[1], body: match[2].trim() }
}
