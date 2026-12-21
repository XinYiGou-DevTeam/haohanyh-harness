import { create } from 'zustand'
import { loadWorkspace, saveWorkspace } from '../chat/db.js'
import { browserFileSystem, type WorkspaceFileSystem } from './fileSystem.js'

export const canPickDirectory = () =>
  typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function'

const access = { mode: 'readwrite' } as const
export const useWorkspace = create<{ name?: string; fs?: WorkspaceFileSystem }>(() => ({}))
let root: FileSystemDirectoryHandle | undefined

/** 只有点击重新授权才请求权限。失效的目录仍显示在输入框中。 */
export async function checkWorkspace(request = false) {
  const handle = root
  if (!handle) {
    return false
  }
  const state = await (request ? handle.requestPermission(access) : handle.queryPermission(access))
    .catch(() => 'denied' as PermissionState)
  if (handle !== root) {
    return false
  }
  const granted = state === 'granted'
  useWorkspace.setState({
    name: handle.name,
    fs: granted ? useWorkspace.getState().fs ?? browserFileSystem(handle) : undefined,
  })
  return granted
}

export async function restoreWorkspace() {
  if (canPickDirectory()) {
    root = await loadWorkspace()
    await checkWorkspace()
  } else {
    root = undefined
    useWorkspace.setState({ name: undefined, fs: undefined })
  }
}

async function replaceWorkspace(handle?: FileSystemDirectoryHandle) {
  const old = root
  root = handle
  if (old && old !== handle) {
    useWorkspace.setState({ name: undefined, fs: undefined })
  }
  // 先使旧任务失效，避免更换目录期间在另一个工作区执行同名操作。
  useWorkspace.setState({ name: handle?.name, fs: undefined })
  await saveWorkspace(handle)
  await checkWorkspace()
}

export async function pickWorkspace() {
  const handle = await window.showDirectoryPicker?.(access)
  if (handle) {
    await replaceWorkspace(handle)
  }
}

export const closeWorkspace = () => replaceWorkspace()

export function watchWorkspace(fs: WorkspaceFileSystem, controller: AbortController) {
  return useWorkspace.subscribe((state) => {
    if (state.fs !== fs) {
      controller.abort()
    }
  })
}
