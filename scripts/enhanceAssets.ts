import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { pageByteLimit, verifyPage } from '../src/services/enhance/pageArtifact.js'
import { digest, limitedBytes, scriptLimit } from '../src/services/plugins/network.js'
import {
  enhanceId,
  enhanceVersion,
  pageDigest,
  pageFile,
  previousPage,
  reviewed,
} from '../src/services/enhance/versions.js'

// Workers Builds checks out only the host. This immutable revision locates bytes,
// while the independently reviewed hashes in versions.ts authorize them.
const revision = 'c4d2bd2f38b141d44513a9ea6f0660a557392e80'
const base = 'https://raw.githubusercontent.com/XinYiGou-DevTeam/haohanyh-community-market/'

async function readAsset(path: string, limit: number) {
  if ((await stat(path)).size > limit) {
    throw Error('Oversized Harness Enhance asset: ' + path)
  }
  return new Uint8Array(await readFile(path))
}

async function fetchAsset(url: string, limit: number) {
  const response = await fetch(url, {
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  })
  if (!response.ok || response.redirected) {
    throw Error('HTTP ' + response.status + ' for ' + url)
  }
  return limitedBytes(response, limit)
}

export async function enhanceAssets(
  root: string,
  local: boolean,
  override = process.env.ENHANCE_MARKET
) {
  const market = resolve(root, override || '../haohanyh-community-market')
  // Never hide an incomplete or modified local checkout by falling back to GitHub.
  const checkout = !!override || existsSync(market)
  async function asset(file: string, expected: string, limit: number) {
    const cache = join(root, 'build', 'enhance', expected)
    const path = checkout ? join(market, file) : cache
    const remote = !checkout && !existsSync(cache)
    const source = remote ? base + revision + '/' + file : path
    try {
      const bytes = remote ? await fetchAsset(source, limit) : await readAsset(source, limit)
      if (expected === pageDigest) {
        await verifyPage(bytes)
      } else if (expected === previousPage.digest) {
        await verifyPage(bytes, previousPage.version)
      } else if (bytes.length > limit || (await digest(bytes)) !== expected) {
        throw Error('Unreviewed plugin entry')
      }
      if (remote) {
        await mkdir(dirname(cache), { recursive: true })
        const temporary = cache + '.' + randomUUID()
        await writeFile(temporary, bytes, { flag: 'wx' })
        await rename(temporary, cache)
      }
      return bytes
    } catch (cause) {
      throw Error(
        'Cannot load reviewed Harness Enhance asset ' + source + ' (SHA-256 ' + expected + ')',
        { cause }
      )
    }
  }
  const page = await asset(enhanceId + '/dist/' + pageFile, pageDigest, pageByteLimit)
  const files = new Map([['static/enhance/' + pageFile, page]])
  const previous = 'page-' + previousPage.version + '.json'
  files.set(
    'static/enhance/' + previous,
    await asset(enhanceId + '/dist/' + previous, previousPage.digest, pageByteLimit)
  )
  if (local) {
    const file = 'plugins/' + enhanceId + '.plugin.js'
    const release = reviewed(enhanceVersion)
    if (!release) {
      throw Error('Missing Harness Enhance release')
    }
    files.set('static/market/' + file, await asset(file, release.sha256, scriptLimit))
  }
  return files
}
