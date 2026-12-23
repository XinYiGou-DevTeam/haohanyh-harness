import { translateCurrentMessage as t } from '../../i18n/messages.js'
import { throwIfAborted } from '../../utils/abort.js'

export type Entry = { name: string; type: 'directory' | 'file'; size: number | null }

export interface WorkspaceFileSystem {
  list(path: string[], signal: AbortSignal): AsyncIterable<Entry>
  read(path: string[], signal: AbortSignal): Promise<Blob>
  write(path: string[], content: string | Blob, signal: AbortSignal): Promise<void>
  isText?(path: string[], signal: AbortSignal): Promise<boolean>
}

export function relativePath(path: unknown, directory = false): string[] {
  if (directory && path === '.') {
    return []
  }
  if (typeof path !== 'string' || !path.trim() || path.includes('\\') || path.includes(':') || path.includes('\0')) {
    throw new Error(t('workspaceInvalidPath'))
  }
  const parts = path.split('/')
  if (parts.some((part) => !part || part === '.' || part === '..')) {
    throw new Error(t('workspaceInvalidPath'))
  }
  return parts
}

export function browserFileSystem(root: FileSystemDirectoryHandle): WorkspaceFileSystem {
  const directory = async (path: string[], signal: AbortSignal, create = false) => {
    let handle = root
    for (const part of path) {
      throwIfAborted(signal)
      handle = await handle.getDirectoryHandle(part, { create })
    }
    return handle
  }
  const file = async (path: string[], signal: AbortSignal, create = false) => {
    const parent = await directory(path.slice(0, -1), signal, create)
    throwIfAborted(signal)
    return parent.getFileHandle(path[path.length - 1], { create })
  }
  return {
    async *list(path, signal) {
      const dir = await directory(path, signal)
      for await (const entry of dir.values()) {
        throwIfAborted(signal)
        yield { name: entry.name, type: entry.kind, size: entry.kind === 'file' ? (await entry.getFile()).size : null }
      }
    },
    async read(path, signal) {
      throwIfAborted(signal)
      return (await file(path, signal)).getFile()
    },
    async write(path, content, signal) {
      const handle = await file(path, signal, true)
      throwIfAborted(signal)
      const stream = await handle.createWritable()
      const cancel = () => void stream.abort().catch(() => {})
      signal.addEventListener('abort', cancel, { once: true })
      try {
        throwIfAborted(signal)
        await stream.write(content)
        throwIfAborted(signal)
        await stream.close()
      } catch (error) {
        await stream.abort().catch(() => {})
        throw error
      } finally {
        signal.removeEventListener('abort', cancel)
      }
    },
  }
}
