import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  metadata,
  candidate,
  template,
  checkpoint,
  syntax,
  newScript,
  managers,
} from '../src/services/enhance/scripts/library.ts'
import {
  changes,
  library,
  visible,
  scene,
  type Extension,
} from '../src/services/enhance/browser/library.ts'
test('site metadata, unknown directives, grants and versions are text only', () => {
  const code =
    template.replace(
      '// @grant        none',
      '// @unknown 你好\n// @include https://example.net/*\n// @noframes\n// @grant GM_download'
    ) + 'throw Error("never execute")'
  assert.equal(managers.length, 9)
  assert.equal(metadata(code).sites.length, 2)
  assert.deepEqual(metadata(code).grants, ['GM_download'])
  assert.deepEqual(metadata(code).fields.get('unknown'), ['你好'])
  assert.ok(metadata(code).fields.has('noframes'))
  assert.equal(syntax(code), '')
  assert.ok(syntax('let ='))
  assert.throws(() => candidate(code + '('))
  assert.throws(() => candidate('const a = 1'))
  const v = checkpoint(newScript(code, 'Stay', '中文', 'chat', 'a'))
  assert.equal(checkpoint({ ...v, code: template }).history[1].code, code)
  assert.equal(v.history[0].session, 'a')
})
test('scene validation, protected items, aliases and counts', () => {
  const ids = ['a', 'b', 'c'].map((x) => x.repeat(32)),
    items = ids.map((id, i) => ({
      id,
      name: id,
      enabled: true,
      reason: i === 2 ? 'self' : '',
    })) as Extension[]
  const lib = library()
  lib.marks[ids[0]] = { locked: true, alias: '中文' }
  lib.marks[ids[1]] = { count: 2 }
  lib.sort = 'frequency'
  assert.equal(visible(items, lib, '', '中文')[0].id, ids[0])
  assert.equal(visible(items, lib, '', '')[0].id, ids[1])
  assert.throws(() => scene({ name: 'x', icon: '', states: { invalid: false } }))
  assert.deepEqual(changes(items, lib.marks, Object.fromEntries(ids.map((id) => [id, false]))), [
    { id: ids[1], enabled: false },
  ])
})

import {
  validate,
  step,
  readResults,
  arrange,
  serialize,
} from '../src/services/enhance/automation/library.ts'
test('bounded structured plans, same-origin navigation and private exports', () => {
  const base = { name: 'Example', site: 'https://example.org', steps: [step('table', '#table')] }
  for (const bad of [
    { action: 'eval' },
    { action: 'wait', value: '30001' },
    { ...step('hide', 'p'), repeat: 11 },
    { action: 'open', value: 'https://other.org/' },
    { action: 'open', value: 'https://example.org/?secret' },
  ])
    assert.throws(() => validate({ ...base, steps: [bad] }))
  assert.deepEqual(validate(base), base)
  assert.throws(() => validate({ ...base, steps: [step('reload'), ...base.steps] }))
  const rows = [
    ['=1', 'x'],
    ['a', 'b'],
  ]
  assert.deepEqual(arrange(rows, '2,1')[0], ['x', '=1'])
  assert.match(serialize(rows, 'csv'), /"'=1"/)
  assert.throws(() => readResults('[{"index":1,"rows":[[{}]]}]'))
})


test('companion protocol negotiates command families independently of the host and release number', async () => {
  const {assistantSupports,browserOperation,assistantVersion,browserProtocol}=await import('../src/services/enhance/versions.ts')
  const {readFileSync}=await import('node:fs')
  assert.equal(JSON.parse(readFileSync('browser-extension/manifest.json','utf8')).version,assistantVersion)
  const current={version:assistantVersion,protocol:browserProtocol,capabilities:['extensions','automation']}
  for (const status of [current,{version:'1.0.5.3'},{...current,version:'1.0.7'}]) {
    assert.ok(assistantSupports(status,'extensions'))
    assert.ok(assistantSupports(status,'automation'))
  }
  for(const status of [{version:'1.0.5.2'}, {...current,capabilities:['extensions']}]){
    assert.ok(assistantSupports(status,'extensions'))
    assert.ok(!assistantSupports(status,'automation'))
  }
  for(const status of [undefined,{version:'1.0.7'},{...current,protocol:2},{...current,version:'bad'}]){
    assert.ok(!assistantSupports(status,'extensions'))
  }
  assert.equal(browserOperation('run'),'automation')
  assert.equal(browserOperation('toggle'),'extensions')
  assert.equal(browserOperation('unknown'),undefined)
})
