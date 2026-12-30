import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { getDraft, restoreDraftSkills, setDraftContent } from '../../services/chat/drafts.js'
import {
  reconcile,
  replaceRange,
  slashQuery,
  type Query,
  type SkillText,
  type TextRange,
} from '../../services/chat/skillText.js'
import {
  allowed,
  can,
  canNavigate,
  state as enhanceState,
  useEnhance,
} from '../../services/enhance/state.js'
import { enhanceId } from '../../services/enhance/release.js'
import { skillsEnabled, slashOptions, type SlashOption } from '../../services/enhance/slash.js'
import type { Skill } from '../../services/harness/skills.js'
import { openPlugin } from '../plugins/PluginView.js'
import { SkillPicker } from '../enhance/Picker.js'
import { readEditor, selectRange, selectionRange, writeEditor } from './skillEditor.js'
import css from './ChatInput.module.css'

type Snapshot = { value: SkillText; selection: TextRange }
const caret = (start: number) => ({ start, end: start })

type Props = {
  sessionId: string | null
  anchor: RefObject<HTMLDivElement>
  editor: RefObject<HTMLDivElement>
  value: SkillText
  disabled: boolean
  mobile: boolean
  placeholder: string
  send: () => void
  onFiles: (files: File[]) => void
}

export function SkillComposer({
  sessionId,
  anchor,
  editor,
  value,
  disabled,
  mobile,
  placeholder,
  send,
  onFiles,
}: Props) {
  const access = useEnhance((s) => s.access)
  const skills = useEnhance((s) => s.skills)
  const slash = useEnhance((s) => s.slash)
  const enabled = can('slash', access) && slash.enabled
  const invokeSkills = skillsEnabled(slash)
  const [query, setQuery] = useState<Query>()
  const [index, setIndex] = useState(0)
  const results = useMemo(
    () =>
      query
        ? slashOptions(slash, skills, query.query, value.skillRefs, (tab) =>
            canNavigate(tab, access)
          )
        : [],
    [query, slash, skills, value.skillRefs, access]
  )
  const highlight = index < results.length ? index : 0
  const open = query && enabled && !disabled && results.length > 0
  const composing = useRef(false)
  const dismissed = useRef<number>()
  const last = useRef<SkillText>()
  const before = useRef<TextRange>()
  const history = useRef({ undo: [] as Snapshot[], redo: [] as Snapshot[] })

  useLayoutEffect(() => {
    setQuery(undefined)
    dismissed.current = undefined
    if (access && invokeSkills) {
      restoreDraftSkills(sessionId)
    }
  }, [sessionId, access, invokeSkills])
  useLayoutEffect(() => {
    const root = editor.current
    const previous = last.current
    if (!root || (previous?.text === value.text && previous.skillRefs === value.skillRefs)) {
      return
    }
    // Changes outside the editor (send, template, disable, rename) start a new undo history.
    last.current = value
    history.current = { undo: [], redo: [] }
    dismissed.current = undefined
    setQuery(undefined)
    writeEditor(root, value)
    if (document.activeElement === root || (!previous && !mobile && !disabled)) {
      selectRange(root, caret(value.text.length))
    }
  }, [editor, value, mobile, disabled])

  function search(next: SkillText, range: TextRange) {
    if (!enabled || !allowed(access)) {
      return
    }
    const match = range.start === range.end ? slashQuery(next, range.start) : undefined
    // Esc keeps this slash literal even if the user types the rest of the name.
    if (match && match.start === dismissed.current) {
      return
    }
    dismissed.current = undefined
    setQuery(match)
    setIndex(0)
  }

  function publish(next: SkillText, selection: TextRange, render: boolean) {
    before.current = undefined
    const root = editor.current
    if (root && render) {
      dismissed.current = undefined
      writeEditor(root, next)
      selectRange(root, selection)
    }
    setDraftContent(sessionId, next)
    last.current = getDraft(sessionId)
  }

  function change(next: SkillText, selection: TextRange, original: TextRange, render: boolean) {
    const { undo, redo } = history.current
    undo.push({ value: { text: value.text, skillRefs: value.skillRefs }, selection: original })
    if (undo.length > 100) {
      undo.shift()
    }
    redo.length = 0
    publish(next, selection, render)
  }

  function travel(action: 'undo' | 'redo') {
    const root = editor.current
    const snapshot = history.current[action].pop()
    if (!root || !snapshot) {
      return
    }
    const opposite = action === 'undo' ? 'redo' : 'undo'
    history.current[opposite].push({
      value: { text: value.text, skillRefs: value.skillRefs },
      selection: selectionRange(root) ?? caret(value.text.length),
    })
    setQuery(undefined)
    // A skill may have been removed or renamed while its reference was only in history.
    const next = reconcile(snapshot.value, invokeSkills ? skills : [])
    publish(next, next === snapshot.value ? snapshot.selection : caret(next.text.length), true)
  }

  function replace(range: TextRange, insert: string, skill?: Skill) {
    const next = replaceRange(value, range, insert, skill)
    change(next.value, caret(next.caret), skill ? caret(range.end) : range, true)
    setQuery(undefined)
  }

  function confirm(option: SlashOption) {
    if (!query || !enabled || !allowed(access) || !results.includes(option)) {
      return
    }
    const current = enhanceState()
    if (current.slash !== slash || current.skills !== skills) {
      return
    }
    if ('id' in option) {
      replace(query, '', option)
    } else if (editor.current && canNavigate(option.name, access)) {
      replace(query, '')
      openPlugin(enhanceId, editor.current, option.name)
    }
  }

  function remove(range: TextRange, backward: boolean) {
    const ref = value.skillRefs.find((item) =>
      range.start === range.end
        ? backward
          ? item.end === range.start
          : item.start === range.start
        : item.start < range.end && item.end > range.start
    )
    if (!ref) {
      return false
    }
    const next = replaceRange(value, range.start === range.end ? ref : range, '')
    change(next.value, caret(next.caret), range, true)
    setQuery(undefined)
    return true
  }

  function sync(root: HTMLDivElement) {
    if (composing.current) {
      return
    }
    const { value: next, selection } = readEditor(root)
    const range = selection ?? caret(next.text.length)
    const changedRefs =
      next.skillRefs.length !== value.skillRefs.length ||
      next.skillRefs.some((ref, i) => {
        const old = value.skillRefs[i]
        return (
          ref.id !== old.id ||
          ref.start !== old.start ||
          ref.end !== old.end ||
          ref.automatic !== old.automatic
        )
      })
    if (next.text !== value.text || changedRefs) {
      const normalize = root.querySelector('br, div, p, span') !== null || next.text.endsWith('\n')
      change(next, range, before.current ?? range, normalize)
    }
    before.current = undefined
    search(next, range)
  }

  // React's synthetic beforeinput omits history and some mobile editing operations.
  useLayoutEffect(() => {
    const root = editor.current
    if (!root || disabled) {
      return
    }
    const handle = (event: InputEvent) => {
      if (event.isComposing || composing.current || !event.cancelable) {
        return
      }
      const range = selectionRange(root)
      if (!range) {
        return
      }
      before.current = range
      const type = event.inputType
      if (type === 'historyUndo' || type === 'historyRedo') {
        event.preventDefault()
        travel(type === 'historyUndo' ? 'undo' : 'redo')
      } else if (type === 'insertLineBreak' || type === 'insertParagraph') {
        event.preventDefault()
        replace(range, '\n')
      } else if (type === 'insertText' && event.data && /[\r\n]/.test(event.data)) {
        event.preventDefault()
        replace(range, event.data.replace(/\r\n?/g, '\n'))
      } else if (type.startsWith('format') || type === 'insertFromDrop') {
        event.preventDefault()
      } else if (type.startsWith('delete') && remove(range, type.endsWith('Backward'))) {
        event.preventDefault()
      }
    }
    root.addEventListener('beforeinput', handle)
    return () => root.removeEventListener('beforeinput', handle)
  })

  useEffect(() => {
    if (!query) {
      return
    }
    const moved = () => {
      const range = editor.current && selectionRange(editor.current)
      if (!range || range.start !== query.end || range.end !== query.end) {
        setQuery(undefined)
      }
    }
    document.addEventListener('selectionchange', moved)
    return () => document.removeEventListener('selectionchange', moved)
  }, [query, editor])

  return (
    <>
      {access &&
        can('base', access) &&
        !can('slash', access) &&
        invokeSkills &&
        skills.some((x) => x.enabled) && (
          <select
            aria-label="Skills"
            disabled={disabled}
            value=""
            onChange={(e) => {
              const skill = skills.find((x) => x.id === e.target.value && x.enabled)
              if (skill && allowed(access) && skillsEnabled(enhanceState().slash)) {
                replace(caret(value.text.length), '', skill)
              }
            }}
          >
            <option value="">Skills</option>
            {skills
              .filter((x) => x.enabled && !value.skillRefs.some((r) => r.id === x.id))
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
          </select>
        )}
      <div
        id="chat-input"
        ref={editor}
        className={css.richEditor}
        contentEditable={!disabled}
        role="textbox"
        aria-multiline="true"
        aria-label={placeholder}
        aria-disabled={disabled}
        aria-autocomplete={enabled ? 'list' : undefined}
        aria-controls={open ? 'skill-options' : undefined}
        aria-activedescendant={open ? 'skill-option-' + highlight : undefined}
        data-placeholder={placeholder}
        onBlur={() => setQuery(undefined)}
        onInput={(event) => sync(event.currentTarget)}
        onCompositionStart={(event) => {
          composing.current = true
          before.current = selectionRange(event.currentTarget)
          setQuery(undefined)
        }}
        onCompositionEnd={(event) => {
          composing.current = false
          sync(event.currentTarget)
        }}
        onKeyDown={(event) => {
          if (
            disabled ||
            composing.current ||
            event.nativeEvent.isComposing ||
            event.keyCode === 229
          ) {
            return
          }
          const { key, shiftKey, ctrlKey, metaKey, altKey } = event
          const range = selectionRange(event.currentTarget)
          if (!range) {
            return
          }
          const lower = key.toLowerCase()
          if ((metaKey || ctrlKey) && !altKey && (lower === 'z' || lower === 'y')) {
            event.preventDefault()
            travel(shiftKey || lower === 'y' ? 'redo' : 'undo')
            return
          }
          if (query && key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            dismissed.current = query.start
            setQuery(undefined)
            return
          }
          if (
            open &&
            !shiftKey &&
            !ctrlKey &&
            !metaKey &&
            !altKey &&
            range.start === query.end &&
            range.end === query.end
          ) {
            if (key === 'ArrowUp' || key === 'ArrowDown') {
              event.preventDefault()
              setIndex((highlight + (key === 'ArrowUp' ? -1 : 1) + results.length) % results.length)
              return
            }
            if (key === 'Enter' || key === 'Tab') {
              event.preventDefault()
              confirm(results[highlight])
              return
            }
          }
          if (key === 'Enter') {
            event.preventDefault()
            if (shiftKey) {
              replace(range, '\n')
            } else {
              setQuery(undefined)
              send()
            }
          } else if (
            (key === 'Backspace' || key === 'Delete') &&
            remove(range, key === 'Backspace')
          ) {
            event.preventDefault()
          }
        }}
        onCopy={(event) => {
          const range = selectionRange(event.currentTarget)
          if (range && range.start !== range.end) {
            event.preventDefault()
            event.clipboardData.setData('text/plain', value.text.slice(range.start, range.end))
          }
        }}
        onCut={(event) => {
          const range = selectionRange(event.currentTarget)
          if (range && range.start !== range.end) {
            event.preventDefault()
            event.clipboardData.setData('text/plain', value.text.slice(range.start, range.end))
            replace(range, '')
          }
        }}
        onPaste={(event) => {
          event.preventDefault()
          const files = Array.from(event.clipboardData.files)
          const range = selectionRange(event.currentTarget)
          const plain = event.clipboardData.getData('text/plain')
          if (files.length) {
            onFiles(files)
          } else if (plain && range) {
            replace(range, plain.replace(/\r\n?/g, '\n'))
          }
        }}
      />
      {open ? (
        <SkillPicker anchor={anchor} results={results} highlight={highlight} confirm={confirm} />
      ) : null}
    </>
  )
}
