import { create } from 'zustand'
import {
  loadActiveWorkspaceId,
  loadWorkspace,
  loadWorkspaces,
  removeWorkspaceHandle,
  saveActiveWorkspaceId,
  saveWorkspaceHandle,
} from '../chat/db.js'
import { createId } from '../../utils/id.js'
import { browserFileSystem, type WorkspaceFileSystem } from './fileSystem.js'

export type WorkspaceRecord = { id: string; name: string; fs?: WorkspaceFileSystem }
type WorkspaceState = { workspaces: WorkspaceRecord[]; activeId?: string; name?: string; fs?: WorkspaceFileSystem; ready: boolean }

export const canPickDirectory = () =>
  typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function'

const access = { mode: 'readwrite' } as const
export const useWorkspace = create<WorkspaceState>(() => ({ workspaces: [], ready: false }))
let roots = new Map<string, FileSystemDirectoryHandle>()
let selectionEpoch = 0

function publish(activeId: string | undefined, grantedId?: string) {
  const workspaces = useWorkspace.getState().workspaces.map((workspace) => {
    const root = roots.get(workspace.id)
    return {
      ...workspace,
      fs: workspace.id === grantedId && root ? workspace.fs ?? browserFileSystem(root) : undefined,
    }
  })
  const active = workspaces.find((workspace) => workspace.id === activeId)
  useWorkspace.setState({ workspaces, activeId: active?.id, name: active?.name, fs: active?.fs })
}

/** Refreshes picker metadata without asking for permission. */
export async function refreshWorkspaces() {
  if (!canPickDirectory()) {
    roots = new Map()
    useWorkspace.setState({ workspaces: [], activeId: undefined, name: undefined, fs: undefined, ready: true })
    return
  }
  const records = await loadWorkspaces()
  roots = new Map(records.map(({ id, handle }) => [id, handle]))
  const storedActive = await loadActiveWorkspaceId()
  let activeId = storedActive && roots.has(storedActive) ? storedActive : undefined
  if (!activeId) {
    const legacy = await loadWorkspace()
    if (legacy) {
      const existing = records.find(({ handle }) => handle === legacy)
      activeId = existing?.id ?? records.find(({ handle }) => handle.name === legacy.name)?.id
      if (!activeId) {
        activeId = createId()
        roots.set(activeId, legacy)
        await saveWorkspaceHandle(activeId, legacy)
        records.push({ id: activeId, handle: legacy })
      }
    }
  }
  const workspaces: WorkspaceRecord[] = records.map(({ id, handle }) => ({ id, name: handle.name }))
  const active = workspaces.find((workspace) => workspace.id === activeId)
  useWorkspace.setState({ workspaces, activeId, name: active?.name, fs: undefined, ready: true })
  await checkWorkspace()
}

/** 只有用户点击文件夹标签或重新授权才请求权限。 */
export async function checkWorkspace(request = false, id = useWorkspace.getState().activeId) {
  const handle = id ? roots.get(id) : undefined
  if (!id || !handle || id !== useWorkspace.getState().activeId) {
    if (!id) {
      publish(undefined)
    }
    return false
  }
  const currentId = id
  const epoch = selectionEpoch
  const state = await (request ? handle.requestPermission(access) : handle.queryPermission(access))
    .catch(() => 'denied' as PermissionState)
  if (epoch !== selectionEpoch || currentId !== useWorkspace.getState().activeId || handle !== roots.get(currentId)) {
    return false
  }
  const granted = state === 'granted'
  publish(currentId, granted ? currentId : undefined)
  return granted
}

export async function restoreWorkspace() {
  if (canPickDirectory()) {
    await refreshWorkspaces()
  } else {
    roots = new Map()
    useWorkspace.setState({ workspaces: [], activeId: undefined, name: undefined, fs: undefined, ready: true })
  }
}

export async function addWorkspace() {
  const handle = await window.showDirectoryPicker?.(access)
  if (!handle) {
    return false
  }
  const id = createId()
  roots.set(id, handle)
  await saveWorkspaceHandle(id, handle)
  const current = useWorkspace.getState().workspaces
  useWorkspace.setState({ workspaces: [...current.filter((workspace) => workspace.id !== id), { id, name: handle.name }] })
  return setActiveWorkspace(id, true)
}

/** 仅当本次选择仍然有效时返回 true，授权结果不影响目录名的显示。 */
export async function setActiveWorkspace(id?: string, requestPermission = false) {
  const handle = id ? roots.get(id) : undefined
  if (id && !handle) {
    return false
  }
  const epoch = ++selectionEpoch
  publish(id)
  await saveActiveWorkspaceId(id)
  if (id) {
    await checkWorkspace(requestPermission, id)
  }
  return epoch === selectionEpoch && useWorkspace.getState().activeId === id
}

/** Compatibility for callers that replace the single initial selection. */
export const pickWorkspace = addWorkspace

export const closeWorkspace = () => setActiveWorkspace(undefined)

export async function forgetWorkspace(id: string) {
  if (!roots.has(id)) {
    return false
  }
  roots.delete(id)
  await removeWorkspaceHandle(id)
  const workspaces = useWorkspace.getState().workspaces.filter((workspace) => workspace.id !== id)
  useWorkspace.setState({ workspaces })
  if (useWorkspace.getState().activeId === id) {
    return setActiveWorkspace(undefined)
  }
  return false
}

export function watchWorkspace(fs: WorkspaceFileSystem, controller: AbortController) {
  return useWorkspace.subscribe((state) => {
    if (state.fs !== fs) {
      controller.abort()
    }
  })
}
