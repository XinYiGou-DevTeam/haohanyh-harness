import { translateCurrentMessage } from '../../i18n/messages.js'
import type { ImageTask } from '../images/store.js'
import type { SessionSummary } from './types.js'

type Workspace = { id: string; name: string }

/** 进阶对话的绘图模型在图片任务中，独立重试或导入图片后也能补进列表。 */
export function sessionImageModels(tasks: Record<string, ImageTask>) {
  const bySession = new Map<string, Set<string>>()
  for (const task of Object.values(tasks).reverse()) {
    if (task.status !== 'done' || !task.config.model) {
      continue
    }
    const { sessionId } = task.association
    const models = bySession.get(sessionId) ?? new Set<string>()
    models.add(task.config.model)
    bySession.set(sessionId, models)
  }
  return bySession
}

/** 有 ID 的会话不能借用另一个同名目录。旧记录仅在名称唯一时才可还原。 */
export function sessionWorkspaceLookup(workspaces: readonly Workspace[]) {
  const byId = new Map<string, Workspace>()
  const byName = new Map<string, Workspace | undefined>()
  for (const workspace of workspaces) {
    byId.set(workspace.id, workspace)
    byName.set(workspace.name, byName.has(workspace.name) ? undefined : workspace)
  }
  return (session: SessionSummary) =>
    session.workspaceId !== undefined
      ? byId.get(session.workspaceId)
      : byName.get(session.workspaceName ?? '')
}

export type SessionGroup = {
  key: string
  label: string
  sessions: SessionSummary[]
  /** 工作区分组的 id；"未分组"没有。 */
  workspaceId?: string
}

/** 分组：每个工作区一组（含没有会话的工作区）；未选择过工作区或工作区已移除的会话归入"未分组"。 */
export const groupSessions = (
  sessions: SessionSummary[],
  workspaces: readonly Workspace[],
  t = translateCurrentMessage
): SessionGroup[] => {
  const resolve = sessionWorkspaceLookup(workspaces)
  const groups = new Map<string, SessionGroup>()
  for (const { id, name } of workspaces) {
    groups.set(id, { key: id, label: name, workspaceId: id, sessions: [] })
  }
  const ungrouped: SessionGroup = {
    key: 'ungrouped',
    label: t('sessionGroupUngrouped'),
    sessions: [],
  }
  for (const session of sessions) {
    const group = groups.get(resolve(session)?.id ?? '') ?? ungrouped
    group.sessions.push(session)
  }
  return ungrouped.sessions.length ? [...groups.values(), ungrouped] : [...groups.values()]
}
