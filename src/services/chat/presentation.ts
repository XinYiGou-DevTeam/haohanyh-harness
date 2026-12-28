import type { AssistantMessage } from './types.js'
import type { FileStep, PluginStep, PreambleStep, ReplyView, Step } from './view.js'

export const TRANSCRIPT_VIEW_MODES = ['compact', 'standard', 'detailed', 'verbose'] as const
export type TranscriptViewMode = (typeof TRANSCRIPT_VIEW_MODES)[number]
export const COLLAPSE_TIMINGS = ['completion', 'next-input'] as const
export type CollapseTiming = (typeof COLLAPSE_TIMINGS)[number]
export const FOLDED_REPLIES = ['all', 'final'] as const
export type FoldedReplies = (typeof FOLDED_REPLIES)[number]

export function readTranscriptView(value: string | null): TranscriptViewMode {
  if (value === 'normal' || value === 'expanded') {
    return 'detailed'
  }
  return TRANSCRIPT_VIEW_MODES.find((mode) => mode === value) ?? 'standard'
}

export function workDetailsPolicy(
  mode: TranscriptViewMode,
  timing: CollapseTiming,
  message: AssistantMessage,
  streaming: boolean,
  isLatestTurn: boolean
) {
  const active = streaming || (timing === 'next-input' && isLatestTurn)
  return {
    mode,
    active,
    // Stopped and failed replies keep their work available for inspection.
    turnOpen: mode === 'verbose' || active || message.status !== 'done',
    groupsOpen: mode === 'verbose' || mode === 'detailed',
    groupHeaders: mode !== 'verbose' && mode !== 'detailed',
    reasoningPreview: mode !== 'compact',
    liveDetail: mode === 'standard' || mode === 'detailed',
  }
}

export type ProcessStep = Exclude<Step, PreambleStep | FileStep | PluginStep>
export type ProcessGroup = { type: 'process'; key: string; steps: ProcessStep[] }
export type WorkDetailsItem = PreambleStep | FileStep | PluginStep | ProcessGroup

/** Group adjacent work while preserving the original positions of assistant replies. */
export function groupWorkDetails(steps: Step[]): WorkDetailsItem[] {
  const items: WorkDetailsItem[] = []
  steps.forEach((step, index) => {
    if (step.type === 'text' || step.type === 'file' || step.type === 'plugin') {
      items.push(step)
    } else {
      const last = items.at(-1)
      if (last?.type === 'process') {
        last.steps.push(step)
      } else {
        items.push({ type: 'process', key: `process-${index}`, steps: [step] })
      }
    }
  })
  return items
}

/** Copy every assistant reply, independently of the current disclosure state. */
export function replyText(view: ReplyView): string {
  return [
    ...view.steps.flatMap((step) => (step.type === 'text' ? [step.text ?? step.markdown] : [])),
    view.answer?.text,
  ]
    .filter(Boolean)
    .join('\n\n')
}
