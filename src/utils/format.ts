const pad = (value: number, length = 2): string => String(value).padStart(length, '0')

const toDate = (value: string | number | Date): Date | null => {
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export const formatDate = (
  value: string | number | Date,
  separator: '/' | '-' = '-'
): string | null => {
  const date = toDate(value)
  if (!date) {
    return null
  }
  return [pad(date.getFullYear(), 4), pad(date.getMonth() + 1), pad(date.getDate())].join(separator)
}

/** 文件名采用本地时间，避免 Windows 不支持的冒号。 */
export const fileTimestamp = (date: Date) => {
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map((n) => pad(n)).join('-')
  return `${formatDate(date)}_${time}-${pad(date.getMilliseconds(), 3)}`
}

/** 会话列表的相对时间：刚刚 / N 分钟前 / N 小时前 / N 天前，30 天以上显示日期时间。 */
export const relativeTime = (
  value: string | number | Date,
  now: number,
  locale: string,
  justNow: string
): string | null => {
  const date = toDate(value)
  if (!date) {
    return null
  }
  const minutes = Math.max(0, Math.floor((now - date.getTime()) / 60_000))
  if (minutes < 1) {
    return justNow
  }
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  if (minutes < 60) {
    return relative.format(-minutes, 'minute')
  }
  const hours = Math.floor(minutes / 60)
  if (hours < 24) {
    return relative.format(-hours, 'hour')
  }
  const days = Math.floor(hours / 24)
  if (days < 30) {
    return relative.format(-days, 'day')
  }
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}
