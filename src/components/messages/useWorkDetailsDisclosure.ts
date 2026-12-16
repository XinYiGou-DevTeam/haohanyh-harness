import { useLayoutEffect, useRef, useState } from 'react'

/** Keep explicit choices across preference changes and protect focus during automatic folding. */
export function useWorkDetailsDisclosure(defaultOpen: boolean, forced = false, reset = false) {
  const contentRef = useRef<HTMLDivElement>(null)
  const [automaticOpen, setAutomaticOpen] = useState(defaultOpen)
  const [manualOpen, setManualOpen] = useState<boolean | null>(null)

  useLayoutEffect(() => {
    if (reset) {
      setManualOpen(null)
      setAutomaticOpen(defaultOpen)
      return
    }
    if (!defaultOpen && contentRef.current?.contains(document.activeElement)) {
      setManualOpen(true)
    }
    setAutomaticOpen(defaultOpen)
  }, [defaultOpen, reset])

  const open = forced || (manualOpen ?? automaticOpen)
  return {
    open,
    contentRef,
    toggle: (trigger: HTMLButtonElement) => {
      trigger.focus({ preventScroll: true })
      setManualOpen(!open)
    },
  }
}
