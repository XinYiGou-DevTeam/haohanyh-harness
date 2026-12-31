import { check, record } from '../plugins/schema.js'
import { decode, digest, limitedBytes } from '../plugins/network.js'
import { compareVersions } from '../plugins/version.js'
import { pluginDB, transaction, checkEnhanceWriter, type Installed } from '../plugins/db.js'
import { checkRelease } from './release.js'
import {
  browserProtocol,
  dataVersion,
  enhanceId,
  hostApi,
  pageDigest,
  previousPage,
  pageVersion,
} from './versions.js'

const pagePins = { [pageVersion]: pageDigest, [previousPage.version]: previousPage.digest }
type PageVersion = keyof typeof pagePins
function pageKey(version: PageVersion) {
  return ':enhance-page:' + pagePins[version]
}
export const pageKeys = [pageKey(pageVersion), pageKey(previousPage.version)]
const paths = ['page.js', 'page.css'] as const
export const pageByteLimit = 16 * 1024 * 1024
export type Bundle = Record<(typeof paths)[number], string>
// Keep structural checks independent of the outer pin so audits exercise both layers.
export async function decodePage(
  bytes: Uint8Array<ArrayBuffer>,
  expected: PageVersion = pageVersion
): Promise<Bundle> {
  check(bytes.byteLength > 0 && bytes.byteLength <= pageByteLimit, 'enhanceIntegrity')
  const manifest: unknown = JSON.parse(decode(bytes))
  record(manifest, [
    'id',
    'release',
    'page',
    'apiMin',
    'apiMax',
    'schema',
    'protocol',
    'entry',
    'count',
    'size',
    'files',
  ])
  const { id, release, page, apiMin, apiMax, schema, protocol, entry, count, size, files } =
    manifest
  check(
    id === enhanceId &&
      release === expected &&
      page === expected &&
      protocol === browserProtocol &&
      typeof apiMin === 'string' &&
      typeof apiMax === 'string' &&
      /^\d+\.\d+\.\d+(?:\.\d+)?$/.test(apiMin) &&
      /^\d+\.\d+\.\d+(?:\.\d+)?$/.test(apiMax) &&
      (compareVersions(hostApi, apiMin) ?? -1) >= 0 &&
      compareVersions(hostApi, apiMax) === -1,
    'enhanceApi'
  )
  check(schema === dataVersion, 'enhanceSchema')
  check(
    entry === paths[0] && count === paths.length && Array.isArray(files) && files.length === count,
    'enhanceIntegrity'
  )
  let total = 0
  const bundle: Bundle = { 'page.js': '', 'page.css': '' }
  for (const [i, path] of paths.entries()) {
    const file: unknown = files[i]
    record(file, ['path', 'sha256', 'size', 'content'])
    check(
      file.path === path && typeof file.content === 'string' && file.content.length > 0,
      'enhanceIntegrity'
    )
    const content = new TextEncoder().encode(file.content)
    check(
      content.length === file.size && (await digest(content)) === file.sha256,
      'enhanceIntegrity'
    )
    bundle[path] = file.content
    total += content.length
  }
  check(size === total && total <= pageByteLimit, 'enhanceIntegrity')
  return bundle
}
export async function verifyPage(
  bytes: Uint8Array<ArrayBuffer>,
  expected: PageVersion = pageVersion
) {
  const pin = pagePins[expected]
  check(
    bytes instanceof Uint8Array && bytes.length <= pageByteLimit && (await digest(bytes)) === pin,
    'enhanceIntegrity'
  )
  return decodePage(bytes, expected)
}
export async function preparePage(item: Installed, signal?: AbortSignal) {
  checkRelease(item)
  check(item.id === enhanceId && item.version === item.manifest.version, 'enhanceVersion')
  const db = await pluginDB()
  const version =
    item.manifest.enhancePage === previousPage.version ? previousPage.version : pageVersion
  const key = pageKey(version)
  // Earlier descriptors had no dedicated page. Preserve their verified 1.0.7
  // offline cache when upgrading the host. Versioned pages must match exactly.
  const candidates: PageVersion[] = item.manifest.enhancePage
    ? [version]
    : [version, previousPage.version]
  for (const candidate of candidates) {
    const cacheKey = pageKey(candidate)
    const bytes = await db.get('code', cacheKey)
    if (bytes) {
      try {
        const bundle = await verifyPage(bytes, candidate)
        return { key: cacheKey, version: candidate, bytes, bundle, cached: true }
      } catch {
        /* Only a separately reviewed cache or the fixed local asset may be used. */
      }
    }
  }
  let bytes: Uint8Array<ArrayBuffer>
  try {
    const response = await fetch('/static/enhance/page-' + version + '.json', {
      credentials: 'omit',
      redirect: 'error',
      mode: 'same-origin',
      cache: 'no-cache',
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(12000)])
        : AbortSignal.timeout(12000),
    })
    check(response.ok, 'enhancePageMissing')
    bytes = await limitedBytes(response, pageByteLimit)
  } catch {
    check(false, 'enhancePageMissing')
  }
  return { key, version, bytes, bundle: await verifyPage(bytes, version), cached: false }
}
export async function openPage(item: Installed, signal: AbortSignal) {
  const { key, version, bytes, bundle, cached } = await preparePage(item, signal)
  if (!cached) {
    await transaction(async (tx) => {
      await checkEnhanceWriter(tx, item)
      signal.throwIfAborted()
      await tx.objectStore('code').put(bytes, key)
    })
  }
  return { bundle, version }
}
