// Read-only cross-repository audit. Never derive approvals from the download or index.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { unzipSync, strFromU8 } from 'fflate'
import { compareVersions } from '../src/services/plugins/version.js'
import {
  assistantVersion,
  browserProtocol,
  dataVersion,
  enhanceId,
  enhanceVersion,
  releases,
  supports,
} from '../src/services/enhance/versions.js'

const root = resolve(process.argv[2] ?? '../haohanyh-community-market')
const read = (path: string) => readFileSync(join(root, path))
const json = (path: string) => JSON.parse(read(path).toString('utf8'))
const catalog = json('releases/enhance.json')
const file = enhanceId + '.plugin.js'
assert.equal(catalog.id, enhanceId)
assert.equal(catalog.releases.length, releases.length)
const entries = json('index.json').plugins.filter((entry: { id: string }) => entry.id === enhanceId)
assert.equal(entries.length, 1)
const [entry] = entries
assert.equal(
  entry.source,
  'https://raw.githubusercontent.com/XinYiGou-DevTeam/haohanyh-community-market/main/plugins/' +
    file
)
assert.equal(entry.version, enhanceVersion)
const seen = new Set<string>()
for (const [i, row] of releases.entries()) {
  const audit = catalog.releases[i]
  const current = row.version === enhanceVersion
  assert.match(row.version, /^\d+\.\d+\.\d+(?:\.\d+)?$/)
  if (i) {
    assert.equal(compareVersions(row.version, releases[i - 1].version), 1)
  }
  assert.equal(row.version, audit.version)
  assert.equal(audit.file, (current ? 'plugins/' : 'releases/' + row.version + '/') + file)
  const bytes = read(audit.file)
  assert.equal(bytes.includes(13), false)
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  assert.equal(source.match(/\bid:\s*['"]([^'"]+)/)?.[1], enhanceId)
  assert.equal(source.match(/\bversion:\s*['"]([^'"]+)/)?.[1], row.version)
  assert.equal(createHash('sha256').update(new Uint8Array(bytes)).digest('hex'), row.sha256)
  assert.equal(audit.sha256, row.sha256)
  if (current) {
    assert.equal(entry.sha256, row.sha256)
  }
  assert.equal(audit.schema, row.schema)
  assert.equal(row.schema, dataVersion)
  assert.equal(audit.migration, 'none')
  assert.ok(audit.changes && supports(row.version, 'base'))
  assert.deepEqual(audit.adds, row.adds)
  for (const addition of row.adds) {
    assert(!seen.has(addition))
    seen.add(addition)
  }
  assert.equal(
    audit.companion,
    supports(row.version, 'automation')
      ? 'extensions+automation'
      : supports(row.version, 'extensions')
        ? 'extensions'
        : null
  )
}
const zip = readFileSync('build/harness-browser-' + assistantVersion + '.zip')
assert.deepEqual(zip, readFileSync('build/harness-browser.zip'))
const files = unzipSync(new Uint8Array(zip))
assert.equal(JSON.parse(strFromU8(files['manifest.json'])).version, assistantVersion)
assert.ok(strFromU8(files['worker.js']).includes('protocol: ' + browserProtocol + ','))
const paths = readdirSync('browser-extension', { recursive: true, encoding: 'utf8' })
  .filter((x) => /\.(js|json|html|css|png)$/.test(x))
  .map((x) => x.replaceAll('\\', '/'))
assert.deepEqual(Object.keys(files).sort(), paths.sort())
for (const path of paths) {
  assert.ok(readFileSync(join('browser-extension', path)).equals(files[path]), path)
}
process.stdout.write(
  [
    'Verified',
    releases.length,
    'releases, current',
    enhanceVersion,
    entry.sha256,
    'assistant',
    assistantVersion,
    paths.length,
    'files',
  ].join(' ') + '\n'
)
