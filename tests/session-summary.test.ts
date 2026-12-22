import assert from 'node:assert/strict'
import test from 'node:test'
import { groupSessions } from '../src/services/chat/sessionGroups.js'
import { toSessionSummary, type Session } from '../src/services/chat/types.js'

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
  })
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
