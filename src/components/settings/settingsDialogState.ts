import { create } from 'zustand'
import type { AppMode } from '../../services/settings.js'
import { getSessionSettings } from '../../services/chat/store.js'
import { hasRequiredModels } from '../../services/chat/sessionModels.js'
import { getStorageArea, readStorage, storageKey, writeStorage } from '../../services/storage.js'

export type SettingsSection = 'general' | 'data' | 'models' | 'skills' | 'legal'

const toolNoticeKey = storageKey('dismissed-tool-notices')

function dismissedToolNotices(): Set<string> {
  try {
    const ids = JSON.parse(readStorage(toolNoticeKey, getStorageArea('session')) ?? '[]')
    return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [])
  } catch {
    return new Set()
  }
}

/** 设置弹窗：侧边栏底部、没有 API Key 时的操作与 401 提示都可以打开；section 为打开时选中的分组 */
export const useSettingsDialog = create(() => ({
  open: false,
  unlockOpen: false,
  section: 'general' as SettingsSection,
  modelDetail: undefined as { id: string; model: string; focus?: 'tools' } | undefined,
  dismissedToolNotices: dismissedToolNotices(),
}))

// Remember dismissals for this tab, separately from saved model capabilities.
export function dismissToolNotice(key: string) {
  const previous = useSettingsDialog.getState().dismissedToolNotices
  if (!previous.has(key)) {
    const next = new Set(previous).add(key)
    writeStorage(toolNoticeKey, JSON.stringify([...next]), getStorageArea('session'))
    useSettingsDialog.setState({ dismissedToolNotices: next })
  }
}

export const openKeyDialog = () => useSettingsDialog.setState({ unlockOpen: true })
export const closeKeyDialog = () => useSettingsDialog.setState({ unlockOpen: false })

export const openSettings = (section: SettingsSection) =>
  useSettingsDialog.setState({ open: true, section, modelDetail: undefined })

export const openModelDetail = (id: string, model: string, focus?: 'tools') =>
  useSettingsDialog.setState({ open: true, section: 'models', modelDetail: { id, model, focus } })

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
