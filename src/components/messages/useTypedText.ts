import { useEffect, useRef, useState } from 'react'

/** Increment the Markdown source, leaving rendering, links and escaping to React. */
export const useTypedText = (text: string, streaming: boolean) => {
  const latest = useRef(text)
  const [shown, setShown] = useState(streaming ? '' : text)
  const animated = useRef(streaming)
  useEffect(() => {
    latest.current = text
    if (streaming) {
      animated.current = true
    }
    if (!animated.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(text)
      return
    }
    if (!text.startsWith(shown)) {
      setShown(text)
      return
    }
    if (shown === text) {
      if (!streaming) {
        animated.current = false
      }
      return
    }
    let frame = 0
    const tick = () => {
      setShown((previous) => {
        const target = latest.current
        const length =
          previous.length + Math.max(1, Math.ceil((target.length - previous.length) / 12))
        return target.slice(
          0,
          length +
            (target.charCodeAt(length - 1) >= 0xd800 && target.charCodeAt(length - 1) <= 0xdbff
              ? 1
              : 0)
        )
      })
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [text, streaming, shown])
  return text.startsWith(shown) ? shown : text
}
