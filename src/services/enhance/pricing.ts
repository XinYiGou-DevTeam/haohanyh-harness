import { prices } from './prices.generated.js'
import type { UsageRow } from './usage.js'

// USD → CNY, 2026-12-28, Frankfurter / ECB. No network calls at runtime.
export const usdCny = 6.6831
const aliases = new Map<string, string | null>()
for (const key of prices.keys()) {
  if (!key.includes('/') || key.startsWith('~')) {
    continue
  }
  const name = key.slice(key.lastIndexOf('/') + 1)
  aliases.set(name, aliases.has(name) ? null : key)
}

export function estimateCny(
  row: Pick<UsageRow, 'kind' | 'images' | 'input' | 'output' | 'cacheRead' | 'cacheWrite' | 'model'>
) {
  const { input, output, cacheRead = 0, cacheWrite = 0 } = row
  if (
    row.kind === 'image' ||
    row.images ||
    input === undefined ||
    output === undefined ||
    input < cacheRead + cacheWrite
  ) {
    return
  }
  const id = row.model.toLowerCase().replace(/^models[/]/, '')
  const rates = prices.get(id) ?? prices.get(aliases.get(id) ?? '')
  if (!rates) {
    return
  }
  let rate = rates[0]
  for (const tier of rates) {
    if (input > tier[0]) {
      rate = tier
    }
  }
  const [, fresh, out, read, write] = rate
  return (
    (((input - cacheRead - cacheWrite) * fresh +
      cacheRead * read +
      cacheWrite * write +
      output * out) *
      usdCny) /
    1_000_000
  )
}
