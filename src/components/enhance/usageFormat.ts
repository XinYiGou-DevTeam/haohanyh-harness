export const number = (n?: number) => n?.toLocaleString() ?? '—'
export function tokens(n?: number) {
  if (n === undefined || n < 10000) {
    return number(n)
  }
  const [scale, suffix] =
    n >= 1e9 ? ([1e9, 'B'] as const) : n >= 1e6 ? ([1e6, 'M'] as const) : ([1000, 'K'] as const)
  return Number((n / scale).toFixed(2)) + suffix
}
export const percent = (n?: number) => (n === undefined ? '—' : (n * 100).toFixed(1) + '%')
export const speed = (n?: number) => (n === undefined ? '—' : '≈' + Number(n.toFixed(1)) + ' tok/s')
export const time = (ms?: number) =>
  ms === undefined ? '—' : ms < 1000 ? Math.round(ms) + ' ms' : (ms / 1000).toFixed(1) + ' s'
export const money = (n?: number) =>
  n === undefined
    ? '—'
    : n > 0 && n < 0.0001
      ? '<¥0.0001'
      : '¥' +
        n.toLocaleString(undefined, {
          minimumFractionDigits: 2,
          maximumFractionDigits: n < 1 ? 4 : 2,
        })
