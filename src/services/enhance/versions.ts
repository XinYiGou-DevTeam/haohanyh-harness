import { compareVersions } from '../plugins/version.js'

// Independent of the application package and the browser companion manifest.
export const enhanceId = 'haohanyh-harness-enhance'
export const dataVersion = 1
export const hostApi = '1.0.0'
export const pageVersion = '1.0.7.1'
export const pageDigest = '70bda17f3d1f6a7db845ab1a77b6418eac659e083431eeda92afb5fe5af27c7c'
export const pageFile = 'page-' + pageVersion + '.json'
export const previousPage = {
  version: '1.0.7',
  digest: '072a1840ec9ec9973098dff5bcdaf2edfdd62cdd97eb5dc4c449f5a57451dc42',
} as const
export const assistantVersion = '1.0.6'
export * from './companion.js'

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
  {
    version: '1.0.7',
    sha256: '8e6701e7baa814d0084f2174614933c31397cb6c6143752def3983d0fa6d820e',
    adds: ['isolatedPage'],
    schema: 1,
  },
  {
    version: '1.0.7.1',
    sha256: '4d403a20e0470d5092171494e99edd2239fa21e0156c42790e42a2711d34a765',
    adds: [],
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
