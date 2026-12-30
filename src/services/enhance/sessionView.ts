import type { Preferences } from './state.js'
import type {
  FileChange,
  Localize,
  Preview,
  SessionRow,
  Turn,
  TimelineStep,
  ReaderMode,
} from './sessionProjection.js'
export type { SessionRow, Turn, TimelineStep, ReaderMode, Preview }
import { dayKey } from './usageView.js'
export function filterSessions(
  rows: SessionRow[],
  filter: Preferences,
  index: Map<string, Preview>,
  advanced = true
) {
  const query = filter.search.trim().toLowerCase()
  return rows
    .filter((s) => {
      const day = dayKey(new Date(s[filter.sort]))
      if (
        (filter.from && day < filter.from) ||
        (filter.to && day > filter.to) ||
        (filter.model && !s.modelIds.includes(filter.model)) ||
        (filter.mode && s.sessionMode !== filter.mode)
      ) {
        return false
      }
      if (!query) {
        return true
      }
      if (!advanced) {
        return s.title.toLowerCase().includes(query)
      }
      const snippet = index.get(s.id)
      return [
        s.title,
        s.project,
        s.workspaceName,
        s.id,
        ...s.modelIds,
        snippet?.first,
        snippet?.last,
      ].some((value) => value?.toLowerCase().includes(query))
    })
    .sort((a, b) => (a[filter.sort] - b[filter.sort]) * (filter.ascending ? 1 : -1))
}

export function sessionSections(rows: SessionRow[], filter: Preferences) {
  const sections = new Map<string, SessionRow[]>()
  for (const row of rows) {
    const key = filter.groupBy === 'project' ? row.projectKey : dayKey(new Date(row[filter.sort]))
    const group = sections.get(key)
    if (group) {
      group.push(row)
    } else {
      sections.set(key, [row])
    }
  }
  return Array.from(sections, ([key, items]) => ({ key, items }))
}

// Match unchanged lines inside an edit as well as at its edges. For very large
// replacements show the two exact blocks without a quadratic allocation.
export function editLines({ before, after }: FileChange) {
  if (before === undefined) {
    return
  }
  const lines = (value: string) => (value ? value.replaceAll('\r\n', '\n').split('\n') : [])
  const a = lines(before),
    b = lines(after)
  let start = 0,
    end = 0
  while (start < a.length && start < b.length && a[start] === b[start]) {
    start++
  }
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  ) {
    end++
  }
  const rows = a.length - start - end,
    cols = b.length - start - end
  const groups: { side: 'same' | 'removed' | 'added'; lines: string[] }[] = []
  let added = 0,
    removed = 0
  const push = (side: 'same' | 'removed' | 'added', line: string) => {
    if (side === 'added') {
      added++
    }
    if (side === 'removed') {
      removed++
    }
    const prev = groups.at(-1)
    if (prev?.side === side) {
      prev.lines.push(line)
    } else {
      groups.push({ side, lines: [line] })
    }
  }
  for (let i = 0; i < start; i++) {
    push('same', a[i])
  }
  const width = cols + 1
  const lengths = (rows + 1) * width <= 250000 ? new Uint32Array((rows + 1) * width) : undefined
  if (lengths) {
    for (let i = rows - 1; i >= 0; i--) {
      for (let j = cols - 1; j >= 0; j--) {
        const k = i * width + j
        lengths[k] =
          a[start + i] === b[start + j]
            ? 1 + lengths[k + width + 1]
            : Math.max(lengths[k + width], lengths[k + 1])
      }
    }
  }
  let i = 0,
    j = 0
  while (i < rows || j < cols) {
    const k = i * width + j
    if (i < rows && j < cols && a[start + i] === b[start + j]) {
      push('same', a[start + i++])
      j++
    } else if (i < rows && (j === cols || !lengths || lengths[k + width] >= lengths[k + 1])) {
      push('removed', a[start + i++])
    } else {
      push('added', b[start + j++])
    }
  }
  for (let k = a.length - end; k < a.length; k++) {
    push('same', a[k])
  }
  return { groups, added, removed, exact: !!lengths }
}

export function containsText(text: string | undefined, query: string) {
  return !!query && !!text?.toLowerCase().includes(query)
}
export function matchesStep(step: TimelineStep, query: string) {
  return [step.label, step.args, step.body, step.change?.before, step.change?.after].some((text) =>
    containsText(text, query)
  )
}
export function matchesTurn(turn: Turn, mode: ReaderMode, query: string) {
  return (
    containsText(turn.question?.content, query) ||
    turn.question?.files.some((f) => containsText(f.name, query)) ||
    turn.answers.some(
      (a) =>
        (mode !== 'changes' && containsText(a.text, query)) ||
        (mode !== 'chat' &&
          a.steps.some((step) => (mode === 'all' || step.change) && matchesStep(step, query)))
    )
  )
}

export function conversationMarkdown(title: string, turns: Turn[], l: Localize) {
  const parts = ['# ' + title]
  for (const { question, answers } of turns) {
    if (question) {
      parts.push('## ' + l('你', 'You'), question.content, ...question.files.map((f) => f.name))
    }
    for (const a of answers) {
      if (a.text) {
        parts.push('## ' + a.model, a.text)
      }
    }
  }
  return parts.join('\n\n') + '\n'
}
