import { translate } from '../../i18n/index.js'
import type { SessionSummary } from './types.js'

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
  workspaces: readonly { id: string; name: string }[],
  t = translate
): SessionGroup[] => {
  const groups: SessionGroup[] = []
  // 同名文件夹的会话归入先添加的那个。
  const byName = new Map<string, SessionGroup>()
  for (const workspace of workspaces) {
    const group: SessionGroup = { key: workspace.id, label: workspace.name, workspaceId: workspace.id, sessions: [] }
    groups.push(group)
    if (!byName.has(workspace.name)) {
      byName.set(workspace.name, group)
    }
  }
  const ungrouped: SessionGroup = { key: 'ungrouped', label: t('sessionGroupUngrouped'), sessions: [] }
  for (const session of sessions) {
    (byName.get(session.workspaceName ?? '') ?? ungrouped).sessions.push(session)
  }
  return ungrouped.sessions.length ? [...groups, ungrouped] : groups
}
