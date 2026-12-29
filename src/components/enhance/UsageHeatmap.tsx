import { useEffect, useMemo, useRef, useState } from 'react'
import { modelActivityColor } from '../base/ModelLabel.js'
import { dayKey, type UsageRow } from '../../services/enhance/usage.js'
import {
  calendarDays,
  dayGradient,
  usageDays,
  type DayUsage,
} from '../../services/enhance/usageStats.js'
import { useText } from './common.js'
import { number, tokens } from './usageFormat.js'
import s from './Usage.module.css'

function modelColors() {
  const colors = new Map<string, string>()
  return (id: string) => {
    let color = colors.get(id)
    if (!color) {
      color = modelActivityColor(id) ?? 'var(--muted)'
      colors.set(id, color)
    }
    return color
  }
}
function shares(day: DayUsage) {
  const field = day.tokens ? 'tokens' : 'requests'
  return [...day.models]
    .map(([id, value]) => ({ id, value: value[field] }))
    .sort((a, b) => b.value - a.value)
}
export function UsageHeatmap({
  rows,
  anchor,
  selected,
  select,
}: {
  rows: UsageRow[]
  anchor: string
  selected: string
  select: (date: string) => void
}) {
  const l = useText()
  const [offset, setOffset] = useState(0)
  const [hover, setHover] = useState('')
  const scroll = useRef<HTMLDivElement>(null)
  const days = useMemo(() => usageDays(rows), [rows])
  const color = useMemo(modelColors, [])
  const dates = useMemo(
    () => calendarDays(new Date(anchor + 'T12:00:00'), offset),
    [anchor, offset]
  )
  const months = new Intl.DateTimeFormat(l('zh-CN', 'en'), { month: 'short' })
  const weekdays = l('周一,周三,周五,周日', 'Mon,Wed,Fri,Sun').split(',')
  useEffect(() => {
    const el = scroll.current
    if (!el) {
      return
    }
    const recent = () => {
      el.scrollLeft = el.scrollWidth
    }
    const observer = new ResizeObserver(recent)
    observer.observe(el)
    recent()
    return () => observer.disconnect()
  }, [dates])
  const oldest = rows.length ? dayKey(new Date(rows[rows.length - 1].time)) : anchor
  const focus = hover || selected
  const detail = days.get(focus)
  const scale = useMemo(() => {
    let requests = 1,
      tokens = 1
    for (const d of days.values()) {
      requests = Math.max(requests, d.requests)
      tokens = Math.max(tokens, d.tokens)
    }
    return { requests, tokens }
  }, [days])
  const move = (n: number) => {
    setOffset(offset + n)
    select('')
    setHover('')
  }
  return (
    <div className={s.heat}>
      <div className={s.heatTitle}>
        <h3>{l('用量热力图', 'Usage heatmap')}</h3>
        <small>
          {dates[0]} – {offset ? dates[dates.length - 1] : anchor}
        </small>
        {(oldest < dates[0] || offset > 0) && (
          <>
            <button
              disabled={oldest >= dates[0]}
              onClick={() => move(1)}
              aria-label={l('前 53 周', 'Previous 53 weeks')}
            >
              ‹
            </button>
            <button
              disabled={!offset}
              onClick={() => move(-1)}
              aria-label={l('后 53 周', 'Next 53 weeks')}
            >
              ›
            </button>
          </>
        )}
      </div>
      <div ref={scroll} className={s.scroll}>
        <div className={s.calendar} onMouseLeave={() => setHover('')}>
          {weekdays.map((label, i) => (
            <span key={label} style={{ gridColumn: 1, gridRow: i * 2 + 2 }}>
              {label}
            </span>
          ))}
          {dates.map((date, i) => {
            if (i % 7 || date > anchor) {
              return null
            }
            const monday = new Date(date + 'T12:00:00')
            if (i && (monday.getDate() > 7 || i / 7 >= 52)) {
              return null
            }
            if (!i && monday.getDate() > 17) {
              return null
            }
            return (
              <span key={'month' + date} style={{ gridColumn: i / 7 + 2, gridRow: 1 }}>
                {months.format(monday)}
              </span>
            )
          })}
          {dates.map((date, i) => {
            if (date > anchor) {
              return null
            }
            const day = days.get(date)
            const style = { gridColumn: Math.floor(i / 7) + 2, gridRow: (i % 7) + 2 }
            if (!day) {
              return <i key={date} style={style} title={date} onMouseEnter={() => setHover('')} />
            }
            const info =
              date +
              ' · ' +
              number(day.requests) +
              l(' 次请求', ' requests') +
              ' · ' +
              (day.tokens ? number(day.tokens) + ' Tokens' : l('按请求数', 'By request count'))
            const description =
              info +
              '\n' +
              shares(day)
                .map((m) => m.id + ' · ' + number(m.value))
                .join('\n')
            return (
              <button
                key={date}
                aria-pressed={date === selected}
                aria-label={description}
                title={description}
                style={{
                  ...style,
                  background: dayGradient(day, day.tokens ? scale.tokens : scale.requests, color),
                }}
                onMouseEnter={() => setHover(date)}
                onFocus={() => setHover(date)}
                onBlur={() => setHover('')}
                onClick={() => select(date === selected ? '' : date)}
              />
            )
          })}
        </div>
      </div>
      <div className={s.legend}>
        {detail ? (
          <>
            <b>{focus}</b> {number(detail.requests)}
            {l(' 次请求', ' requests')} ·{' '}
            {detail.tokens ? tokens(detail.tokens) + ' Tokens' : l('按请求数着色', 'By requests')}
            {shares(detail).map(({ id, value }) => (
              <span key={id}>
                <i style={{ background: color(id) }} />
                {id} {tokens(value)}
              </span>
            ))}
            {!!detail.missing && l(' · 含缺失上报', ' · Missing usage')}
          </>
        ) : (
          <>
            <span>
              {l(
                '按模型 Token 占比混色，无 Token 时按请求数。点击日期筛选。',
                'Colors show token share by model, or request share if no tokens are available. Select a day to filter.'
              )}
            </span>
            <div>
              {l('少', 'Less')}
              {[0.1, 0.3, 0.5, 0.75, 1].map((opacity) => (
                <i key={opacity} style={{ opacity }} />
              ))}
              {l('多', 'More')}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
