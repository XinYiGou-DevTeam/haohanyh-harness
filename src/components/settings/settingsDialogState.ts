import { create } from 'zustand'
import type { AppMode } from '../../services/settings.js'
import { getSessionSettings } from '../../services/chat/store.js'
import { hasRequiredModels } from '../../services/chat/sessionModels.js'

/** 设置弹窗的分组：通用设置 / 模型与 API / 数据管理 */
export type SettingsSection = 'general' | 'data' | 'models'

/** 设置弹窗：侧边栏底部、没有 API Key 时的操作与 401 提示都可以打开；section 为打开时选中的分组 */
export const useSettingsDialog = create(() => ({
  open: false,
  unlockOpen: false,
  section: 'general' as SettingsSection,
  modelDetail: undefined as { id: string; model: string } | undefined,
}))

export const openKeyDialog = () => useSettingsDialog.setState({ unlockOpen: true })
export const closeKeyDialog = () => useSettingsDialog.setState({ unlockOpen: false })

export const openSettings = (section: SettingsSection) =>
  useSettingsDialog.setState({ open: true, section, modelDetail: undefined })

export const openModelDetail = (id: string, model: string) =>
  useSettingsDialog.setState({ open: true, section: 'models', modelDetail: { id, model } })

export const closeSettings = () => useSettingsDialog.setState({ open: false })

export const ensureApiKey = (mode: AppMode, sessionId: string | null) => {
  const settings = getSessionSettings(sessionId)
  if (hasRequiredModels(mode, settings)) {
    return true
  }
  if (settings.lockedKeyIds?.size) {
    openKeyDialog()
  } else {
    openSettings('models')
  }
  return false
}
