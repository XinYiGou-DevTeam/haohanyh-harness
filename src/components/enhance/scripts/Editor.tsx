import { useMemo, useRef } from 'react'
import Prism from 'prismjs'
import { editLines } from '../sessionView.js'
import s from './Editor.module.css'
export function Editor({ code, set }: { code: string; set: (value: string) => void }) {
  const ref = useRef<HTMLPreElement>(null)
  const html = useMemo(() => {
    if (code.length > 64000) {
      return ''
    }
    try {
      return Prism.highlight(code + '\n', Prism.languages.javascript, 'javascript')
    } catch {
      return ''
    }
  }, [code])
  return (
    <div className={s.editor}>
      {html && <pre aria-hidden ref={ref} dangerouslySetInnerHTML={{ __html: html }} />}
      <textarea
        aria-label="JavaScript"
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        wrap="off"
        value={code}
        maxLength={262144}
        onChange={(e) => set(e.target.value)}
        onScroll={(e) => {
          if (ref.current) {
            ref.current.scrollTop = e.currentTarget.scrollTop
            ref.current.scrollLeft = e.currentTarget.scrollLeft
          }
        }}
      />
    </div>
  )
}
export function Diff({ before, after }: { before: string; after: string }) {
  const diff = useMemo(() => editLines({ before, after, path: '' }), [before, after])
  return (
    <pre>
      {diff?.groups.map((g, i) => (
        <span key={i} className={s[g.side]}>
          {g.lines
            .map(
              (line) =>
                (g.side === 'removed' ? '− ' : g.side === 'added' ? '+ ' : '  ') + line + '\n'
            )
            .join('')}
        </span>
      ))}
    </pre>
  )
}
