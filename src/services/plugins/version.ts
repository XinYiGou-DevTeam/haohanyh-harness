// Marketplace releases also use four components (for example 1.0.3.1).
// Leave non-numeric legacy labels unordered instead of guessing which is newer.
const numeric = /^\d+(?:\.\d+)*$/

export function compareVersions(a: string, b: string) {
  if (!numeric.test(a) || !numeric.test(b)) {
    return undefined
  }
  const left = a.split('.').map(BigInt)
  const right = b.split('.').map(BigInt)
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const delta = (left[i] ?? 0n) - (right[i] ?? 0n)
    if (delta !== 0n) {
      return delta > 0n ? 1 : -1
    }
  }
  return 0
}

export function meetsMinimum(version: string, minimum: string) {
  const exclusive = minimum.endsWith('+')
  const base = exclusive ? minimum.slice(0, -1) : minimum
  if (base.length > 48) {
    return undefined
  }
  const order = compareVersions(version, base)
  return order === undefined ? undefined : exclusive ? order > 0 : order >= 0
}

export type PluginUpdate = { sha256: string; version?: string; required?: string }

export function availableUpdate(
  installed: string,
  sha256: string,
  release?: { version: string; minVersion?: string }
): PluginUpdate | undefined {
  if (!release) {
    return { sha256 }
  }
  const { version, minVersion } = release
  if (compareVersions(version, installed) === -1) {
    return undefined
  }
  // Never require an upgrade to a release that cannot satisfy its own minimum.
  if (
    minVersion &&
    meetsMinimum(version, minVersion) &&
    meetsMinimum(installed, minVersion) === false
  ) {
    return { sha256, version, required: minVersion }
  }
  return { sha256, version }
}
