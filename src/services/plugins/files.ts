import { relativePath } from '../workspace/fileSystem.js'
import {
  executeTool,
  listPage,
  readPage,
  PluginDenied,
  type ToolContext,
} from '../tools/registry.js'
import { check, record } from './schema.js'

export function allowedPath(parts: string[]) {
  return parts.every(
    (part) =>
      !/[. ]$/.test(part) &&
      !/^(?:\.env(?:\..*)?|\.git|\.aws|\.ssh|\.gnupg|\.azure|\.config|\.kube|\.docker|\.npmrc|\.netrc|\.pypirc|\.git-credentials|id_(?:rsa|ed25519|ecdsa|dsa).*|.*(?:credentials?|secret|private[_-]?key|password|access[_-]?token).*|.*\.(?:pem|p12|pfx|key|jks|keystore|kdbx))$/i.test(
        part
      )
  )
}
export async function fileOperation(
  method: string,
  args: unknown[],
  access: 'read' | 'read-write' | undefined,
  context: ToolContext,
  touch: () => void
) {
  const { fs, signal } = context
  check(access && fs && (await context.verify?.()), 'pluginSensitive')
  const [path, value, last] = args
  const parts = relativePath(path, method === 'listDir')
  check(allowedPath(parts), 'pluginSensitive')
  touch()
  if (method === 'listDir' || method === 'readFile') {
    const opts = value === undefined ? {} : value
    check(args.length <= 2)
    record(opts, method === 'listDir' ? ['recursive', 'offset'] : ['offset', 'column', 'limit'])
    return method === 'listDir'
      ? listPage({ ...opts, path }, fs, signal, allowedPath)
      : readPage({ ...opts, path }, fs, signal)
  }
  check(access === 'read-write', 'pluginDenied')
  const edit = method === 'editFile'
  check(
    typeof value === 'string' &&
      (edit
        ? args.length === 3 && !!value && typeof last === 'string'
        : method === 'writeFile' && args.length === 2)
  )
  const input = edit ? { path, oldText: value, newText: last } : { path, content: value }
  const result = await executeTool(
    { type: 'tool_use', name: edit ? 'edit_file' : 'write_file', id: crypto.randomUUID(), input },
    context
  )
  if (result.status === 'rejected') {
    throw new PluginDenied()
  }
  check(result.status === 'done', 'pluginFailed')
  return result.content
}
