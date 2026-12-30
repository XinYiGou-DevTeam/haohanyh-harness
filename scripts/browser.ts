import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { zipSync, type Zippable } from 'fflate'
export function packBrowser() {
  const files: Zippable = {}
  for (const file of readdirSync('browser-extension', { recursive: true, encoding: 'utf8' })) {
    if (/\.(js|json|html|css|png)$/.test(file)) {
      files[file.replaceAll('\\', '/')] = new Uint8Array(readFileSync('browser-extension/' + file))
    }
  }
  mkdirSync('build', { recursive: true })
  writeFileSync('build/harness-browser.zip', zipSync(files, { mtime: new Date(2020, 0, 1) }))
}
