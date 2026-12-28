import { create } from 'zustand'
import {
  loadActiveWorkspaceId,
  loadWorkspaces,
  removeWorkspaceHandle,
  saveActiveWorkspaceId,
  saveWorkspaceHandle,
} from '../chat/db.js'
import { createId } from '../../utils/id.js'
import { browserFileSystem, type WorkspaceFileSystem } from './fileSystem.js'

export type WorkspaceRecord = { id: string; name: string; fs?: WorkspaceFileSystem }
type WorkspaceState = {
  workspaces: WorkspaceRecord[]
  activeId?: string
  name?: string
  fs?: WorkspaceFileSystem
  ready: boolean
}

export const canPickDirectory = () =>
  typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function'

const access = { mode: 'readwrite' } as const
export const useWorkspace = create<WorkspaceState>(() => ({ workspaces: [], ready: false }))
let roots = new Map<string, FileSystemDirectoryHandle>()
let selectionEpoch = 0

function publish(activeId: string | undefined, workspaces = useWorkspace.getState().workspaces) {
  const active = workspaces.find((workspace) => workspace.id === activeId)
  useWorkspace.setState({ workspaces, activeId: active?.id, name: active?.name, fs: active?.fs })
}

/** Refreshes picker metadata without asking for permission. */
export async function refreshWorkspaces() {
  if (!canPickDirectory()) {
    roots = new Map()
    useWorkspace.setState({
      workspaces: [],
      activeId: undefined,
      name: undefined,
      fs: undefined,
      ready: true,
    })
    return
  }
  const records = await loadWorkspaces()
  roots = new Map(records.map(({ id, handle }) => [id, handle]))
  const storedActive = await loadActiveWorkspaceId()
  // 早期的单目录句柄本身就在列表里，键为 root。显式关闭的记录不能再次激活它。
  const id = storedActive ?? 'root'
  const activeId = roots.has(id) ? id : undefined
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
  const state = await (
    request ? handle.requestPermission(access) : handle.queryPermission(access)
  ).catch(() => 'denied' as PermissionState)
  if (
    epoch !== selectionEpoch ||
    currentId !== useWorkspace.getState().activeId ||
    handle !== roots.get(currentId)
  ) {
    return false
  }
  const granted = state === 'granted'
  const workspaces = useWorkspace
    .getState()
    .workspaces.map((workspace) =>
      workspace.id === currentId
        ? { ...workspace, fs: granted ? (workspace.fs ?? browserFileSystem(handle)) : undefined }
        : workspace
    )
  publish(currentId, workspaces)
  return granted
}

export const restoreWorkspace = refreshWorkspaces

export async function registerWorkspace() {
  const handle = await window.showDirectoryPicker?.(access)
  if (!handle) {
    return
  }
  for (const [id, existing] of roots) {
    if (await handle.isSameEntry(existing).catch(() => false)) {
      return id
    }
  }
  const id = createId()
  await saveWorkspaceHandle(id, handle)
  roots.set(id, handle)
  const current = useWorkspace.getState().workspaces
  useWorkspace.setState({ workspaces: [...current, { id, name: handle.name }] })
  return id
}

export async function addWorkspace() {
  const id = await registerWorkspace()
  return id ? setActiveWorkspace(id, true) : false
}

/** 仅当本次选择仍然有效时返回 true，授权结果不影响目录名的显示。 */
export async function setActiveWorkspace(id?: string, requestPermission = false) {
  const handle = id ? roots.get(id) : undefined
  if (id && !handle) {
    return false
  }
  const current = useWorkspace.getState()
  if (id === current.activeId && (!requestPermission || current.fs)) {
    return true
  }
  const epoch = ++selectionEpoch
  publish(id)
  await Promise.all([saveActiveWorkspaceId(id), id && checkWorkspace(requestPermission, id)])
  return epoch === selectionEpoch && useWorkspace.getState().activeId === id
}

/** Compatibility for callers that replace the single initial selection. */
export const pickWorkspace = addWorkspace

export const closeWorkspace = () => setActiveWorkspace(undefined)

export async function forgetWorkspace(id: string) {
  if (!roots.has(id)) {
    return false
  }
  await removeWorkspaceHandle(id)
  roots.delete(id)
  const workspaces = useWorkspace.getState().workspaces.filter((workspace) => workspace.id !== id)
  useWorkspace.setState({ workspaces })
  if (useWorkspace.getState().activeId === id) {
    return setActiveWorkspace(undefined)
  }
  return false
}

export function watchWorkspace(fs: WorkspaceFileSystem, controller: AbortController) {
  return useWorkspace.subscribe((state) => {
    // 浏览另一条聊天不会撤销后台会话的目录，移除或失去权限时仍需中止。
    if (!state.workspaces.some((workspace) => workspace.fs === fs)) {
      controller.abort()
    }
  })
}

/** Also works for background sessions. Never request access or change the active folder here. */
export async function authorized(id: string | undefined, fs: WorkspaceFileSystem | undefined) {
  if (!id || !fs) {
    return false
  }
  const handle = roots.get(id)
  if (handle && (await handle.queryPermission(access).catch(() => 'denied')) !== 'granted') {
    const state = useWorkspace.getState()
    publish(state.activeId, state.workspaces.map((w) => w.fs === fs ? { ...w, fs: undefined } : w))
    return false
  }
  return useWorkspace.getState().workspaces.some((w) => w.id === id && w.fs === fs)
}
