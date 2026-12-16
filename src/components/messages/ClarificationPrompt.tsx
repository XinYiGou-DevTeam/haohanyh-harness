import clsx from 'clsx'
import { useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { ensureApiKey } from '../settings/settingsDialogState.js'
import { sendMessage } from '../../services/chat/store.js'
import { setDraftText } from '../../services/chat/drafts.js'
import type { AppMode } from '../../services/settings.js'
import type { ClarificationRequest, ClarificationStep } from './clarification.js'
import styles from './ClarificationPrompt.module.css'

type ClarificationPromptProps = {
  request: ClarificationRequest
  sessionId: string
  mode: AppMode
}

const emptyAnswers = (request: ClarificationRequest) =>
  request.steps.map(() => ({ selected: [] as string[], custom: '' }))

const formatAnswer = (request: ClarificationRequest, answers: ReturnType<typeof emptyAnswers>) =>
  request.steps
    .map((step, index) => {
      const answer = answers[index]
      if (!answer) {
        return ''
      }
      const selected = answer.selected.length > 0 ? answer.selected.join('、') : ''
      const custom = answer.custom.trim()
      const value = [selected, custom].filter(Boolean).join('，')
      return value ? `${step.question}\n${value}` : ''
    })
    .filter(Boolean)
    .join('\n\n')

const hasAnswer = (step: ClarificationStep, answer: { selected: string[]; custom: string }) =>
  answer.selected.length > 0 ||
  answer.custom.trim().length > 0 ||
  !step.required

export const ClarificationPrompt = ({ request, sessionId, mode }: ClarificationPromptProps) => {
  const [open, setOpen] = useState(true)
  const [stepIndex, setStepIndex] = useState(0)
  const [answers, setAnswers] = useState(() => emptyAnswers(request))
  const titleId = useId()
  const step = request.steps[stepIndex]
  const answer = answers[stepIndex]
  const canAdvance = !!step && !!answer && hasAnswer(step, answer)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  const setAnswer = (next: Partial<{ selected: string[]; custom: string }>) => {
    setAnswers((current) =>
      current.map((item, index) => (index === stepIndex ? { ...item, ...next } : item))
    )
  }

  const toggleOption = (label: string) => {
    if (!step || !answer) {
      return
    }
    const selected = step.multiple
      ? answer.selected.includes(label)
        ? answer.selected.filter((item) => item !== label)
        : [...answer.selected, label]
      : answer.selected[0] === label
        ? []
        : [label]
    setAnswer({ selected })
  }

  const dismiss = () => setOpen(false)
  const submit = () => {
    const value = formatAnswer(request, answers)
    if (!value || !ensureApiKey(mode, sessionId)) {
      return
    }
    setDraftText(sessionId, value)
    if (sendMessage(sessionId)) {
      setOpen(false)
    }
  }

  const next = () => {
    if (stepIndex < request.steps.length - 1) {
      setStepIndex((current) => current + 1)
    } else {
      submit()
    }
  }

  const panel =
    open && step && answer
      ? createPortal(
          <div
            className={styles.overlay}
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                dismiss()
              }
            }}
          >
            <section
              className={styles.dialog}
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
            >
              <header className={styles.header}>
                <div className={styles.heading}>
                  <p className={styles.eyebrow}>AI 需要你的确认</p>
                  <h2 id={titleId} className={styles.title}>
                    {request.title}
                  </h2>
                </div>
                <button type="button" className={styles.close} aria-label="关闭" onClick={dismiss}>
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
                    <path
                      d="m4 4 8 8M12 4l-8 8"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              </header>
              <div className={styles.body}>
                <div className={styles.stepMeta}>
                  <span>{step.eyebrow || '澄清问题'}</span>
                  <span className={styles.progress}>
                    {stepIndex + 1} / {request.steps.length}
                  </span>
                </div>
                <h3 className={styles.stepQuestion}>{step.question}</h3>
                {step.options.length > 0 ? (
                  <div className={styles.options} role={step.multiple ? 'group' : 'radiogroup'}>
                    {step.options.map((option, index) => {
                      const selected = answer.selected.includes(option.label)
                      return (
                        <button
                          key={`${option.label}-${index}`}
                          type="button"
                          className={clsx(styles.option, selected && styles.optionSelected)}
                          aria-pressed={selected}
                          onClick={() => toggleOption(option.label)}
                        >
                          <span className={styles.index}>{index + 1}</span>
                          <span className={styles.optionBody}>
                            <span className={styles.optionLabel}>
                              {option.label}
                              {option.recommended ? (
                                <span className={styles.recommended}>推荐</span>
                              ) : null}
                            </span>
                            {option.description ? (
                              <span className={styles.optionDescription}>{option.description}</span>
                            ) : null}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                ) : null}
                <label className={styles.inputRow}>
                  <span className={styles.inputIcon}>↳</span>
                  <input
                    className={styles.input}
                    value={answer.custom}
                    placeholder={step.placeholder || '输入你的答案'}
                    onChange={(event) => setAnswer({ custom: event.target.value })}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                        event.preventDefault()
                        next()
                      }
                    }}
                  />
                </label>
              </div>
              <footer className={styles.footer}>
                <div className={styles.footerLeft}>
                  <button type="button" className={styles.footerButton} onClick={dismiss}>
                    跳过
                  </button>
                </div>
                <div className={styles.footerRight}>
                  {stepIndex > 0 ? (
                    <button
                      type="button"
                      className={styles.footerButton}
                      onClick={() => setStepIndex((current) => current - 1)}
                    >
                      上一步
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={clsx(styles.footerButton, styles.primaryButton)}
                    disabled={!canAdvance}
                    onClick={next}
                  >
                    {stepIndex === request.steps.length - 1 ? '提交' : '下一题'}
                  </button>
                </div>
              </footer>
            </section>
          </div>,
          document.body
        )
      : null

  return (
    <>
      {panel}
      {!open ? (
        <button type="button" className={styles.reopen} onClick={() => setOpen(true)}>
          继续回答 AI 的问题
        </button>
      ) : null}
    </>
  )
}
