import { choose, useEnhance } from '../../services/enhance/state.js'
import { useText } from './common.js'
import css from './Enhance.module.css'

export function SkillPicker({ sessionId }: { sessionId: string | null }) {
  const l = useText()
  const skills = useEnhance((s) => s.skills).filter((s) => s.enabled)
  const selected = useEnhance((s) => s.selected[sessionId ?? '']) ?? []
  const access = useEnhance((s) => s.access)
  if (!access || !skills.length) {
    return null
  }
  return (
    <div className={css.picker}>
      <select
        value=""
        aria-label={l('选择技能', 'Choose a skill')}
        onChange={(e) => {
          if (e.target.value) {
            void choose(sessionId, [...selected, e.target.value])
          }
        }}
      >
        <option value="">＋ Skills</option>
        {skills.map((s) => (
          <option key={s.id} title={s.description} disabled={selected.includes(s.id)} value={s.id}>
            {s.name} · {s.description}
          </option>
        ))}
      </select>
      {skills
        .filter((s) => selected.includes(s.id))
        .map((s) => (
          <button
            key={s.id}
            title={s.description}
            aria-label={l('移除技能 ', 'Remove skill ') + s.name}
            onClick={() =>
              void choose(
                sessionId,
                selected.filter((id) => id !== s.id)
              )
            }
          >
            {s.name} ×
          </button>
        ))}
    </div>
  )
}
