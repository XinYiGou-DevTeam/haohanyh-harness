import { compareVersions } from '../plugins/version.js'

// Independent of the application package and the browser companion manifest.
export const enhanceId = 'haohanyh-harness-enhance'
export const dataVersion = 1
export const assistantVersion = '1.0.6'
export const browserProtocol = 1

// Host-reviewed bytes only. The market never populates this table at runtime.
// Each row inherits the previous capabilities. An empty delta is a presentation fix.
export const releases = [
  {
    version: '1.0.0',
    sha256: 'a399cd4d4ca66970fb6a5934a4fb12225ec553061001ed2f0c15c445e5c103df',
    adds: ['base'],
    schema: 1,
  },
  {
    version: '1.0.1',
    sha256: '7b0f9fc4e748b9e2b8d8f0fbabedc05247ddff4683fe229bedcbeaff5ced5eea',
    adds: ['analytics'],
    schema: 1,
  },
  {
    version: '1.0.2',
    sha256: 'ed162d626015bc6238c7db20f6a7cdb24af95da1d506ed8067fdcbe4bafbb52c',
    adds: ['provider'],
    schema: 1,
  },
  {
    version: '1.0.2.1',
    sha256: 'aa3d4d714f4a9f25dcd4ec36e03e2c9480d565d07779e230052533cda9f72ae3',
    adds: [],
    schema: 1,
  },
  {
    version: '1.0.3',
    sha256: 'b0d9f2e6e9a08c5d320162b8f52f3435451fb136023064e0d4471b5e4f57b12c',
    adds: ['review'],
    schema: 1,
  },
  {
    version: '1.0.3.1',
    sha256: 'cb5379a769b205bf522171a641bc73dd86f63aca9815b9fd8b7921fa60c4892b',
    adds: [],
    schema: 1,
  },
  {
    version: '1.0.4',
    sha256: '3cd9722d47e7408e8eae7d3660f31ff5bc141bdb35556c7c024d5cad46aba35f',
    adds: ['slash'],
    schema: 1,
  },
  {
    version: '1.0.4.1',
    sha256: '441ceb4d6bc48d7208be4f01b9c0f69f6eaaa7d23e616ca0e8454a96aa8e73cc',
    adds: ['settings'],
    schema: 1,
  },
  {
    version: '1.0.5',
    sha256: 'cf5bc646df5a07eee0dc2ec36f7f01e821e9275c1f52bd4d37dee6cfa988858e',
    adds: ['extensions'],
    schema: 1,
  },
  {
    version: '1.0.5.1',
    sha256: '72262cd99b72d321468e40a3aa5d79c588104f5f8e725a2854f097794d85eeeb',
    adds: ['scripts'],
    schema: 1,
  },
  {
    version: '1.0.5.2',
    sha256: 'aa7e319375dd8db553cddc28e27d8a027d41ee4e1db2753ed2f7147ef36f3b16',
    adds: ['automation'],
    schema: 1,
  },
  {
    version: '1.0.5.3',
    sha256: 'd8af5b1be29c067741a5e95c52f86b74df2efcef3d91f27a2f5a60222950a620',
    adds: ['integration'],
    schema: 1,
  },
  {
    version: '1.0.6',
    sha256: '7608ab328ef18eaee2940be096c1b2708e2e00df62935ad8be005aa497b63f66',
    adds: ['versioning'],
    schema: 1,
  },
] as const
export const enhanceVersion = releases[releases.length - 1].version
export type Capability = (typeof releases)[number]['adds'][number]
export const reviewed = (version: string) => releases.find((row) => row.version === version)
export function supports(version: string, capability: Capability) {
  if (!reviewed(version)) {
    return false
  }
  return releases.some(
    (row) =>
      (compareVersions(version, row.version) ?? -1) >= 0 &&
      row.adds.some((key) => key === capability)
  )
}

export type Companion = { version: string; protocol?: number; capabilities?: string[] }
export function assistantSupports(
  status: Companion | undefined,
  capability: 'extensions' | 'automation'
) {
  if (
    !status ||
    typeof status.version !== 'string' ||
    !/^\d{1,5}(?:\.\d{1,5}){2,3}$/.test(status.version)
  ) {
    return false
  }
  // The previous companion sent no protocol number. Only known legacy shapes qualify.
  if (status.protocol === undefined) {
    if (status.capabilities !== undefined) {
      return false
    }
    if (status.version === '1.0.5.3') {
      return true
    }
    return capability === 'extensions' && ['1.0.5', '1.0.5.1', '1.0.5.2'].includes(status.version)
  }
  return (
    status.protocol === browserProtocol &&
    Array.isArray(status.capabilities) &&
    status.capabilities.includes(capability)
  )
}

export function browserOperation(type: string) {
  if (['list', 'settings', 'disconnect', 'options', 'toggle', 'uninstall'].includes(type)) {
    return 'extensions'
  }
  if (['pick', 'check', 'run', 'trial', 'revoke', 'stop'].includes(type)) {
    return 'automation'
  }
  return undefined
}
