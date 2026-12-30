import { parse } from 'acorn'
export type Version = { code: string; time: number; session?: string; source: string }
export type Script = {
  id: string
  code: string
  name: string
  manager: string
  tags: string
  group: string
  created?: { source: string; session?: string }
  history: Version[]
  session?: string
  source: string
  exported?: string
  target: string
}
export const managers = [
  [
    'Tampermonkey',
    'Chrome · Edge · Firefox · Safari · Opera',
    'https://www.tampermonkey.net/',
    '稳定版，优先用标准元数据。',
    'Stable. Prefer standard metadata.',
  ],
  [
    'Tampermonkey Beta',
    'Chrome 120+',
    'https://chromewebstore.google.com/detail/gcalenpjmijncebpfijmoaglllgpjagf',
    '测试版，功能可能变化。',
    'Beta features may change.',
  ],
  [
    'Tampermonkey Legacy',
    'Chrome 71+ · MV2',
    'https://www.tampermonkey.net/index.php?browser=chrome',
    '旧版兼容渠道。现代 Chromium 可能无法安装。',
    'Legacy compatibility. Modern Chromium may block installation.',
  ],
  [
    'ScriptCat',
    'Chrome · Edge · Firefox',
    'https://docs.scriptcat.org/docs/use/',
    '脚本猫正式版，额外 API 需核对。',
    'Stable. Check nonstandard APIs.',
  ],
  [
    'ScriptCat Beta',
    'Chrome · Edge · Firefox',
    'https://docs.scriptcat.org/docs/use/',
    '脚本猫测试版，Firefox 渠道支持 MV3。',
    'Beta. Firefox channel supports MV3.',
  ],
  [
    'Violentmonkey',
    'Chrome · Edge · Firefox',
    'https://violentmonkey.github.io/get-it/',
    '暴力猴稳定版，按浏览器选择发行文件。',
    'Stable. Choose your browser build.',
  ],
  [
    'Greasemonkey',
    'Firefox',
    'https://addons.mozilla.org/firefox/addon/greasemonkey/',
    '4.x，注意异步 GM.* API。',
    '4.x uses asynchronous GM.* APIs.',
  ],
  [
    'Userscripts',
    'Safari · macOS · iOS · iPadOS',
    'https://github.com/quoid/userscripts',
    'App Store 版，将文件放到所选脚本目录。',
    'App Store. Place files in the selected scripts folder.',
  ],
  [
    'Stay',
    'Safari · iOS · iPadOS · macOS',
    'https://apps.apple.com/us/app/stay-for-safari/id1591620171',
    'App Store 版，核对 Safari 网站访问权限。',
    'App Store. Review Safari site grants.',
  ],
] as const
export const template = [
  '// ==UserScript==',
  '// @name         Harness',
  '// @namespace    local.harness',
  '// @version      1.0',
  '// @match        https://example.org/*',
  '// @grant        none',
  '// @run-at       document-idle',
  '// ==/UserScript==',
  '',
  '(() => {',
  "  'use strict'",
  '})()',
  '',
].join('\n')
export function metadata(code: string) {
  const fields = new Map<string, string[]>()
  const block =
    /^\s*\/\/\s*==UserScript==\s*$([\s\S]*?)^\s*\/\/\s*==\/UserScript==\s*$/m.exec(code)?.[1] ?? ''
  for (const m of block.matchAll(/^[ \t]*\/\/[ \t]*@([^\s]+)[ \t]*(.*)$/gm)) {
    fields.set(m[1], [...(fields.get(m[1]) ?? []), m[2].trim()])
  }
  const first = (key: string) => fields.get(key)?.[0] ?? ''
  const sites = [...(fields.get('match') ?? []), ...(fields.get('include') ?? [])]
  const grants = (fields.get('grant') ?? []).filter((v) => v !== 'none')
  return {
    fields,
    name: first('name'),
    description: first('description'),
    version: first('version'),
    sites,
    grants,
  }
}
export function syntax(code: string) {
  try {
    if (!code.trim()) {
      return 'Empty'
    }
    parse(code, { ecmaVersion: 'latest', sourceType: 'script' })
    return ''
  } catch (e) {
    return String(e)
  }
}
export function candidate(value: string) {
  const code = value
    .trim()
    .replace(/^\x60{3}(?:javascript|js)?\s*\n/i, '')
    .replace(/\n\x60{3}$/, '')
  const { name, sites } = metadata(code)
  if (!name || !sites.length || syntax(code) || code.length > 262144) {
    throw Error('Invalid userscript')
  }
  return code
}
export function newScript(
  code: string,
  manager: string,
  name: string,
  source = 'local',
  session?: string
): Script {
  return {
    id: crypto.randomUUID(),
    name,
    code,
    manager,
    source,
    session,
    tags: '',
    group: '',
    created: { source, session },
    history: [],
    target: metadata(code).sites[0] ?? '',
  }
}
export function checkpoint(script: Script): Script {
  const { code, source, session, history } = script
  if (history[0]?.code === code) {
    return script
  }
  return { ...script, history: [{ code, source, session, time: Date.now() }, ...history] }
}
export function scriptName(script: Script) {
  return metadata(script.code).name || script.name
}
export const filename = (item: Script) =>
  (scriptName(item)
    .replace(/[^\p{L}\d._ -]/gu, '_')
    .slice(0, 85) || 'script') + '.user.js'
