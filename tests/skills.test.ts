import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeSlash,
  pageCommands,
  slashDefaults,
  slashOptions,
} from '../src/services/enhance/slash.ts'
import {
  candidates,
  reconcile,
  replaceRange,
  retained,
  slashQuery,
  withoutSkills,
} from '../src/services/chat/skillText.ts'

const skill = {
  id: 'a',
  name: 'skill-creator',
  enabled: true,
  description: '整理会议纪要',
  source: 'SKILL.md',
}
const second = { ...skill, id: 'b', name: 'code-review', description: 'Check skill-creator' }
const plain = (text: string) => ({ text, skillRefs: [] })

test('slash preferences accept only known booleans and separate page shortcuts from skills', () => {
  assert.deepEqual(normalizeSlash(), slashDefaults)
  assert.deepEqual(normalizeSlash(JSON.parse('{"usage":true,"mcp":"true","other":true}')), {
    ...slashDefaults,
    usage: true,
  })
  const [skills, mcp] = pageCommands
  const prefs = { ...slashDefaults, mcp: true }
  assert.deepEqual(slashOptions(slashDefaults, [skill], '', []), [skill, skills])
  assert.deepEqual(slashOptions({ ...prefs, enabled: false }, [skill], '', []), [])
  assert.deepEqual(slashOptions({ ...prefs, invokeSkills: false }, [skill], '', []), [skills, mcp])
  assert.deepEqual(slashOptions({ ...prefs, skills: false }, [skill], 'sk', []), [skill])
  const partial = { ...skill, name: 'mcp-tools' }
  const exact = { ...second, name: 'mcp' }
  assert.deepEqual(slashOptions(prefs, [partial], 'MCP', []), [mcp, partial])
  assert.deepEqual(slashOptions(prefs, [partial, exact], 'mcp', []), [exact, partial, mcp])
})

test('slash boundaries, literal text, enabled prefix priority and description search', () => {
  for (const prefix of ['', ' ', 'a\n', '行\t', '💬　']) {
    const text = prefix + '/skill-cre'
    assert.deepEqual(slashQuery(plain(text), text.length), {
      start: prefix.length,
      end: text.length,
      query: 'skill-cre',
    })
  }
  for (const input of [
    'https://example.org/skill',
    'x/skill',
    'C:/skill',
    '/tmp/docs',
    '//host',
    '中文／skill',
    './skill',
    '/skill.txt',
  ]) {
    assert.equal(slashQuery(plain(input), input.length), undefined)
  }
  const list = [second, { ...skill, enabled: false }, skill]
  assert.deepEqual(candidates(list, 'SKILL'), [skill, second])
  assert.deepEqual(candidates(list, '', retained(list, ['a']).skillRefs), [second])
  assert.deepEqual(candidates(list, '会议'), [skill])
  assert.deepEqual(candidates(list, 'xyz'), [])
})

test('replace at the caret, preserve suffix and reuse one plain space even before a second reference', () => {
  for (const suffix of [' 末尾', '末尾', '，', '', '\n余下内容']) {
    const prefix = '💬 前文\n'
    const value = plain(prefix + '/sk' + suffix)
    const end = prefix.length + 3
    const replaced = replaceRange(value, slashQuery(value, end)!, '', skill)
    assert.equal(replaced.value.text, prefix + '/skill-creator ' + suffix.replace(/^ /, ''))
    assert.equal(replaced.caret, prefix.length + 15)
    assert.equal(slashQuery(replaced.value, replaced.caret - 1), undefined)
  }
  const draft = retained([skill, second], ['b'])
  const start = replaceRange(draft, { start: 0, end: 0 }, '/s ').value
  const { value } = replaceRange(start, { start: 0, end: 2 }, '', skill)
  assert.equal(value.text, '/skill-creator /code-review ')
  assert.deepEqual(
    value.skillRefs.map((ref) => value.text.slice(ref.start, ref.end)),
    ['/skill-creator', '/code-review']
  )
  assert.equal(withoutSkills(value, true), '/skill-creator ')
  assert.equal(withoutSkills(value), '')
  assert.equal(replaceRange(value, { start: 1, end: 11 }, '').value.skillRefs[0].start, 1)
  assert.deepEqual(replaceRange(value, { start: 2, end: 24 }, '').value, plain(' '))
})

test('rename and disable by ID preserve unrelated text, offsets and automatic flags', () => {
  const original = retained([skill, second], ['a', 'b', 'a', 'missing'])
  const value = { ...original, text: original.text + '正文 /skill-creator' }
  const renamed = reconcile(value, [{ ...skill, name: 'new' }, second])
  assert.equal(renamed.text, '/new /code-review 正文 /skill-creator')
  assert.equal(renamed.skillRefs[1].start, 5)
  assert.equal(withoutSkills(renamed, true), '正文 /skill-creator')
  assert.deepEqual(reconcile(renamed, [{ ...skill, enabled: false }]), plain('正文 /skill-creator'))
})
