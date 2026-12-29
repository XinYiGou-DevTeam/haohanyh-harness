import assert from 'node:assert/strict'
import test from 'node:test'
import { groupSessions, sessionImageModels } from '../src/services/chat/sessionGroups.js'
import {
  toSessionSummary,
  type AssistantMessage,
  type Session,
} from '../src/services/chat/types.js'
import type { ImageTask } from '../src/services/images/store.js'

test('session summaries retain the latest workspace name for the sidebar', () => {
  const session: Session = {
    id: 'session-1',
    title: 'Project notes',
    workspaceId: 'folder-a',
    workspaceName: 'flow-mythos',
    createdAt: 100,
    updatedAt: 200,
    messages: [],
  }

  assert.deepEqual(toSessionSummary(session), {
    id: 'session-1',
    title: 'Project notes',
    titlePending: undefined,
    workspaceId: 'folder-a',
    workspaceName: 'flow-mythos',
    createdAt: 100,
    updatedAt: 200,
    usedModels: [],
  })
})

const reply = (
  model: string | null,
  status: AssistantMessage['status'] = 'done'
): AssistantMessage => ({
  id: crypto.randomUUID(),
  createdAt: 1,
  role: 'assistant',
  model,
  prefix: false,
  blocks: [],
  status,
})

const history: Session = {
  id: 'history',
  title: 'Models',
  createdAt: 1,
  updatedAt: 2,
  messages: [
    reply('gpt-5'),
    reply('gpt-5-mini'),
    reply('deepseek-v4'),
    reply('gpt-5'),
    reply('claude-sonnet'),
    reply(null),
    reply('unavailable', 'error'),
    reply('pending', 'pending'),
    reply('stopped', 'stopped'),
  ],
}

test('sidebar ranks used IDs by recency, promoting only previously used selections', () => {
  const ids = ['claude-sonnet', 'gpt-5', 'deepseek-v4', 'gpt-5-mini']
  const summary = toSessionSummary(history)
  assert.deepEqual(summary.usedModels, ids)
  assert.deepEqual(toSessionSummary(summary), summary)
  assert.ok(!('messages' in summary))
  const select = (model: string) =>
    toSessionSummary({ ...history, models: { chat: { model, connectionId: 'test' } } }).usedModels
  assert.deepEqual(select('new-selection'), ids)
  assert.deepEqual(select('gpt-5-mini'), ['gpt-5-mini', ...ids.slice(0, 3)])
  assert.deepEqual(
    toSessionSummary({ ...history, messages: [...history.messages, reply('deepseek-v4')] })
      .usedModels,
    ['deepseek-v4', 'claude-sonnet', 'gpt-5', 'gpt-5-mini']
  )
})

test('model history backfills old sidebar entries once and keeps old attachment references', async () => {
  await import('fake-indexeddb/auto')
  const { openDB } = await import('idb')
  const db = await import('../src/services/chat/db.js')
  await db.saveSession(history)
  const raw = await openDB('chat-demo')
  const legacy = { id: history.id, title: 'Renamed', createdAt: 1, updatedAt: 2, fileIds: ['file'] }
  await raw.put('sessionSummaries', legacy)
  const ids = toSessionSummary(history).usedModels
  await db.backfillSessionModels([history.id, 'removed'])
  assert.deepEqual(await raw.get('sessionSummaries', history.id), { ...legacy, usedModels: ids, sessionMode: 'chat' })
  assert.deepEqual(await db.loadSession(history.id), history)
  assert.deepEqual((await db.loadSessionSummaries())[0].usedModels, ids)
  raw.close()
})

test('only completed drawing tasks are grouped with the corresponding session', () => {
  const image = (model: string, sessionId = 'chat', status = 'done') =>
    ({ config: { model }, association: { sessionId }, status }) as ImageTask
  const models = sessionImageModels({
    a: image('gpt-image-2'),
    b: image('gpt-image-2'),
    c: image('flux', 'other'),
    d: image('failed', 'chat', 'error'),
  })
  assert.deepEqual([...models.get('chat')!], ['gpt-image-2'])
  assert.deepEqual([...models.get('other')!], ['flux'])
})

test('legacy session summaries keep a missing workspace optional', () => {
  const summary = toSessionSummary({
    id: 'legacy-session',
    title: 'Old chat',
    createdAt: 100,
    updatedAt: 200,
  })

  assert.equal(summary.workspaceName, undefined)
  assert.equal(summary.workspaceId, undefined)
})

test('sidebar uses stable IDs, unique legacy names and no fallback for unassigned chats', () => {
  const workspaces = [
    { id: 'folder-a', name: 'flow-mythos' },
    { id: 'folder-b', name: 'flow-mythos' },
    { id: 'folder-c', name: 'notes' },
    { id: 'folder-d', name: 'empty' },
  ]
  const chat = { title: 'Project notes', createdAt: 100, updatedAt: 200 }
  const groups = groupSessions(
    [
      { ...chat, id: 'first', workspaceId: 'folder-b', workspaceName: 'flow-mythos' },
      { ...chat, id: 'unassigned' },
      { ...chat, id: 'renamed', workspaceId: 'folder-a', workspaceName: 'notes' },
      { ...chat, id: 'ambiguous', workspaceName: 'flow-mythos' },
      { ...chat, id: 'legacy', workspaceName: 'notes' },
      { ...chat, id: 'forgotten', workspaceId: 'deleted', workspaceName: 'notes' },
      { ...chat, id: 'last', workspaceId: 'folder-b' },
    ],
    workspaces
  )
  assert.deepEqual(
    groups.map((group) => [group.key, group.sessions.map((session) => session.id)]),
    [
      ['folder-a', ['renamed']],
      ['folder-b', ['first', 'last']],
      ['folder-c', ['legacy']],
      ['folder-d', []],
      ['ungrouped', ['unassigned', 'ambiguous', 'forgotten']],
    ]
  )
})
