import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  TRANSCRIPT_VIEW_MODES,
  groupWorkDetails,
  readTranscriptView,
  replyText,
  workDetailsPolicy,
} from '../src/services/chat/presentation.ts'
import type { AssistantMessage } from '../src/services/chat/types.ts'
import { cleanTitle, splitTitle, trimReplyEnd } from '../src/services/chat/title.ts'
import { buildReplyView } from '../src/services/chat/view.ts'

const reply = (status: AssistantMessage['status'] = 'done'): AssistantMessage => ({
  id: 'reply',
  role: 'assistant',
  createdAt: 1,
  model: null,
  prefix: false,
  status,
  blocks: [
    { type: 'text', text: 'First update.' },
    { type: 'thinking', thinking: 'A first line.\nSecond line.', elapsedSeconds: 3 },
    { type: 'text', text: 'Second update.' },
    { type: 'thinking', thinking: 'More reasoning.', elapsedSeconds: 2 },
    { type: 'text', text: 'Final answer.' },
  ],
})

test('title metadata stays separate from streaming text, citations and other commands', () => {
  const directive = '<!-- flow-mythos:title 比较两个方案 -->'
  const clarify = '<!-- flow-mythos:clarify {"steps":[{"question":"哪一个？"}]} -->'
  const text = '需要确认。\n' + clarify
  for (let i = 1; i < directive.length; i++) {
    const result = splitTitle(text + '\n' + directive.slice(0, i), true)
    assert.equal(result.text, text)
    assert.equal(result.title, undefined)
  }
  assert.deepEqual(splitTitle(text + '\r\n' + directive + '\n', false), {
    text,
    title: '比较两个方案',
  })
  for (const normal of [text, '正文中的 ' + directive, directive + '\n示例结束', 'a\n<']) {
    assert.equal(splitTitle(normal, false).text, normal)
  }
  assert.equal(cleanTitle('  Fix\n  sidebar\t layout '), 'Fix sidebar layout')
  for (const invalid of [' ', '标题内容', 'a'.repeat(65), '<b>title</b>']) {
    assert.equal(cleanTitle(invalid), undefined)
  }
  const message = reply()
  message.blocks.push({ type: 'text', text: '\n<!-- flow-' }, { type: 'text', text: 'mythos:title 示例 -->' })
  const visible = trimReplyEnd(message, '\n<!-- flow-mythos:title 示例 -->'.length)
  assert.equal(replyText(buildReplyView(visible, false)), replyText(buildReplyView(reply(), false)))
  assert.equal(visible.blocks[1], message.blocks[1])
  assert.equal(visible.blocks[4], message.blocks[4])
})

test('work detail modes accept saved and legacy values with a standard default', () => {
  for (const mode of TRANSCRIPT_VIEW_MODES) {
    assert.equal(readTranscriptView(mode), mode)
  }
  assert.equal(readTranscriptView('normal'), 'detailed')
  assert.equal(readTranscriptView('expanded'), 'detailed')
  for (const value of [null, '', 'unknown']) {
    assert.equal(readTranscriptView(value), 'standard')
  }
})

test('streaming groups follow all four display policies', () => {
  for (const mode of TRANSCRIPT_VIEW_MODES) {
    const p = workDetailsPolicy(mode, 'completion', reply('streaming'), true, true)
    assert.equal(p.turnOpen, true)
    assert.equal(p.groupsOpen, mode === 'detailed' || mode === 'verbose')
    assert.equal(p.groupHeaders, mode === 'compact' || mode === 'standard')
    assert.equal(p.reasoningPreview, mode !== 'compact')
    assert.equal(p.liveDetail, mode === 'standard' || mode === 'detailed')
  }
})

test('completed turns collapse at completion except in verbose mode', () => {
  for (const mode of TRANSCRIPT_VIEW_MODES) {
    const p = workDetailsPolicy(mode, 'completion', reply(), false, true)
    assert.equal(p.turnOpen, mode === 'verbose')
    assert.equal(p.groupsOpen, mode === 'verbose' || mode === 'detailed')
  }
})

test('next-input retains the latest turn presentation on completion and history reload', () => {
  for (const mode of TRANSCRIPT_VIEW_MODES) {
    const latest = workDetailsPolicy(mode, 'next-input', reply(), false, true)
    assert.equal(latest.turnOpen, true)
    assert.equal(latest.groupsOpen, mode === 'detailed' || mode === 'verbose')
    const older = workDetailsPolicy(mode, 'next-input', reply(), false, false)
    assert.equal(older.turnOpen, mode === 'verbose')
    assert.equal(older.groupsOpen, mode === 'verbose' || mode === 'detailed')
  }
})

test('failed and stopped replies keep the outer work details open', () => {
  for (const status of ['stopped', 'error'] as const) {
    for (const mode of TRANSCRIPT_VIEW_MODES) {
      assert.equal(
        workDetailsPolicy(mode, 'completion', reply(status), false, false).turnOpen,
        true
      )
    }
  }
})

test('grouping preserves reply chronology, stable keys and original block data', () => {
  const message = reply()
  const before = structuredClone(message)
  const view = buildReplyView(message, false)
  const items = groupWorkDetails(view.steps)
  assert.deepEqual(
    items.map((item) => item.type),
    ['text', 'process', 'text', 'process']
  )
  assert.deepEqual(
    items.map((item) => item.key),
    ['text-0', 'process-1', 'text-2', 'process-3']
  )
  assert.equal(view.answer?.text, 'Final answer.')
  assert.deepEqual(message, before)
  assert.equal(replyText(view), 'First update.\n\nSecond update.\n\nFinal answer.')
  assert.ok(!replyText(view).includes('reasoning'))
})

test('copy uses plain reply text and excludes citation placeholders and templates', () => {
  const message = reply()
  message.blocks[0] = {
    type: 'text',
    text: 'Cited update.',
    citations: [
      {
        type: 'web_search_result_location',
        url: 'https://example.test',
        title: 'Source',
        encrypted_index: 'citation',
        cited_text: 'Source text',
      },
    ],
  }
  message.blocks.push({ type: 'text', text: 'Template notice', isTemplate: true })
  const view = buildReplyView(message, false)
  assert.ok(view.steps[0].type === 'text' && view.steps[0].markdown.includes('[citation:1]'))
  assert.equal(replyText(view), 'Cited update.\n\nSecond update.\n\nFinal answer.')
})

test('settings persist independently and remain usable when local storage is unavailable', async () => {
  const storage = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  })
  const { setTranscriptView, setCollapseTiming, setFoldedReplies, useSettings } =
    await import('../src/services/settings.ts')
  setTranscriptView('detailed')
  setCollapseTiming('next-input')
  setFoldedReplies('final')
  assert.equal(storage.get('haohanyh-harness:transcript-view'), 'detailed')
  assert.equal(storage.get('haohanyh-harness:collapse-timing'), 'next-input')
  assert.equal(storage.get('haohanyh-harness:folded-replies'), 'final')
  setTranscriptView('verbose')
  assert.equal(useSettings.getState().foldedReplies, 'final')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('blocked')
    },
  })
  setTranscriptView('compact')
  assert.equal(useSettings.getState().transcriptView, 'compact')
  Reflect.deleteProperty(globalThis, 'localStorage')
})
