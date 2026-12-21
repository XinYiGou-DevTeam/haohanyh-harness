import assert from 'node:assert/strict'
import test from 'node:test'
import { toSessionSummary, type Session } from '../src/services/chat/types.js'

test('session summaries retain the latest workspace name for the sidebar', () => {
  const session: Session = {
    id: 'session-1',
    title: 'Project notes',
    workspaceName: 'flow-mythos',
    createdAt: 100,
    updatedAt: 200,
    messages: [],
  }

  assert.deepEqual(toSessionSummary(session), {
    id: 'session-1',
    title: 'Project notes',
    titlePending: undefined,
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
})
