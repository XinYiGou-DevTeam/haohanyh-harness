import type { Task, Log } from '../automation/library.js'
import type { Script } from '../scripts/library.js'
export type Extension = {
  id: string
  name: string
  description: string
  version: string
  enabled: boolean
  icon: string
  reason: string
  options: boolean
  homepageUrl?: string
  permissions: string[]
  hostPermissions: string[]
  installType: string
}
export type Mark = {
  alias?: string
  group?: string
  locked?: boolean
  favorite?: boolean
  count?: number
  time?: number
}
export type States = Record<string, boolean>
export type Scene = { name: string; icon: string; states: States }
export const library = () => ({
  projects: {} as Record<string, { scene: string; scripts: string[] }>,
  tasks: [] as Task[],
  logs: [] as Log[],
  record: true,
  pageAI: false,
  scripts: [] as Script[],
  manager: 'Tampermonkey',
  customGroups: false,
  groups: [] as string[],
  marks: {} as Record<string, Mark>,
  order: [] as string[],
  view: 'grid',
  sort: 'manual',
  scenes: [] as Scene[],
  previous: {} as States,
})
export type Library = ReturnType<typeof library>
export function scene(value: unknown): Scene {
  const item = value as Scene
  if (
    !item ||
    typeof item.name !== 'string' ||
    !item.name.trim() ||
    typeof item.icon !== 'string' ||
    !item.states ||
    typeof item.states !== 'object' ||
    Array.isArray(item.states) ||
    Object.entries(item.states).some(
      ([key, v]) => !/^[a-p]{32}$/.test(key) || typeof v !== 'boolean'
    )
  ) {
    throw Error('Invalid scene')
  }
  return { name: item.name.trim().slice(0, 80), icon: item.icon.slice(0, 6), states: item.states }
}
export function changes(entries: Extension[], marks: Library['marks'], states: States) {
  return entries
    .filter(
      (e) =>
        !e.reason &&
        !marks[e.id]?.locked &&
        typeof states[e.id] === 'boolean' &&
        states[e.id] !== e.enabled
    )
    .map(({ id }) => ({ id, enabled: states[id] }))
}
export function visible(items: Extension[], lib: Library, group: string, q: string) {
  const { marks, sort, order } = lib
  const rank = (id: string) =>
    sort === 'frequency'
      ? -(marks[id]?.count ?? 0)
      : sort === 'recent'
        ? -(marks[id]?.time ?? 0)
        : sort === 'manual'
          ? order.includes(id)
            ? order.indexOf(id)
            : Infinity
          : 0
  return items
    .filter((e) => {
      const m = marks[e.id]
      return (
        (!group || (group === '*' ? m?.favorite : m?.group === group)) &&
        [e.id, e.name, e.description, m?.alias]
          .join(' ')
          .toLowerCase()
          .includes(q.trim().toLowerCase())
      )
    })
    .sort(
      (a, b) =>
        rank(a.id) - rank(b.id) ||
        (marks[a.id]?.alias || a.name).localeCompare(marks[b.id]?.alias || b.name)
    )
}
