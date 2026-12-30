import { candidates, type SkillReference } from '../chat/skillText.js'
import type { Skill } from '../harness/skills.js'

// Commands may navigate only to these host-owned tabs. No plugin IDs or URLs come from input.
export const pageCommands = [
  { name: 'skills', label: 'manageSkills' },
  { name: 'mcp', label: 'slashMcp' },
  { name: 'extensions', label: 'slashExtensions' },
  { name: 'scripts', label: 'slashScripts' },
  { name: 'sessions', label: 'slashSessions' },
  { name: 'usage', label: 'slashUsage' },
  { name: 'settings', label: 'slashSettings' },
] as const
export type PageCommand = (typeof pageCommands)[number]
export type EnhanceTab = PageCommand['name']
export type SlashPreferences = Record<'enabled' | 'invokeSkills' | PageCommand['name'], boolean>
export const slashDefaults: SlashPreferences = {
  enabled: true,
  invokeSkills: true,
  skills: true,
  mcp: false,
  extensions: false,
  scripts: false,
  sessions: false,
  usage: false,
  settings: false,
}

export function normalizeSlash(saved?: Partial<SlashPreferences>): SlashPreferences {
  const preferences = { ...slashDefaults }
  for (const key of Object.keys(preferences) as (keyof SlashPreferences)[]) {
    if (typeof saved?.[key] === 'boolean') {
      preferences[key] = saved[key]
    }
  }
  return preferences
}

export const skillsEnabled = (slash: SlashPreferences) => slash.enabled && slash.invokeSkills
export type SlashOption = Skill | PageCommand

export function slashOptions(
  slash: SlashPreferences,
  skills: Skill[],
  input: string,
  refs: SkillReference[],
  available: (tab: EnhanceTab) => boolean = () => true
): SlashOption[] {
  if (!slash.enabled) {
    return []
  }
  const query = input.toLowerCase()
  const matches = slash.invokeSkills ? candidates(skills, query, refs) : []
  const pages = pageCommands.filter(
    (page) => available(page.name) && slash[page.name] && page.name.startsWith(query)
  )
  // An exact command outranks a partial match. An existing skill wins ties with a page.
  const exact = matches.find((skill) => skill.name === query)
  const page = pages.find((item) => item.name === query)
  const first = exact ?? page
  const all = [...matches, ...pages]
  return first ? [first, ...all.filter((item) => item !== first)] : all
}
