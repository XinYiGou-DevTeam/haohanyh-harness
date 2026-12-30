import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { assistantVersion } from '../src/services/enhance/versions.js'
import { zipSync, type Zippable } from 'fflate'
export function packBrowser() {
  const files: Zippable = {}
  for (const file of readdirSync('browser-extension', {
    recursive: true,
    encoding: 'utf8',
  }).sort()) {
    if (/\.(js|json|html|css|png)$/.test(file)) {
      files[file.replaceAll('\\', '/')] = new Uint8Array(readFileSync('browser-extension/' + file))
    }
  }
  mkdirSync('build', { recursive: true })
  const manifest = JSON.parse(readFileSync('browser-extension/manifest.json', 'utf8'))
  if (manifest.version !== assistantVersion) {
    throw Error('Unexpected browser assistant version')
  }
  const zip = zipSync(files, { mtime: new Date(2020, 0, 1) })
  writeFileSync('build/harness-browser.zip', zip)
  writeFileSync('build/harness-browser-' + assistantVersion + '.zip', zip)
}
