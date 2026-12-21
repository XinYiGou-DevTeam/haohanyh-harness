import { translateCurrentMessage as t } from '../../i18n/messages.js'
import { throwIfAborted } from '../../utils/abort.js'
import type { ToolDefinition, ToolUseBlock } from '../api/types.js'
import type { ToolResultPart } from '../chat/types.js'
import { relativePath, type WorkspaceFileSystem } from '../workspace/fileSystem.js'

export type PermissionMode = 'ask' | 'full'
export type ToolContext = {
  fs: WorkspaceFileSystem
  signal: AbortSignal
  permission: PermissionMode
  confirm?: (call: ToolUseBlock) => Promise<boolean>
}
type Input = Record<string, unknown>
type RegisteredTool = ToolDefinition & {
  readOnly: boolean
  execute(input: Input, context: ToolContext): Promise<string>
}

const MAX = 50 * 1024
const encoder = new TextEncoder()
const bytes = (value: string) => encoder.encode(value).length
const capResult = (value: string) => {
  if (bytes(value) <= MAX) {
    return value
  }
  const suffix = '\n' + t('workspaceTruncated')
  const room = Math.max(0, MAX - bytes(suffix))
  const buffer = new Uint8Array(room)
  const { written } = encoder.encodeInto(value, buffer)
  return new TextDecoder().decode(buffer.subarray(0, written)) + suffix
}
const string = { type: 'string' }
const integer = { type: 'integer', minimum: 0 }
const schema = (properties: Input, required: string[] = []) => ({
  type: 'object', properties: { path: string, ...properties }, required: ['path', ...required],
})
function numberOption(value: unknown, fallback: number) {
  if (value === undefined) {
    return fallback
  }
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(t('workspaceBadCall'))
  }
  return value
}

const listDir: RegisteredTool = {
  name: 'list_dir', description: 'List up to 500 entries. Use path "." for the root. offset skips entries.', readOnly: true,
  inputSchema: schema({ recursive: { type: 'boolean' }, offset: integer }),
  async execute({ path, recursive, offset }, { fs, signal }) {
    if (recursive !== undefined && typeof recursive !== 'boolean') {
      throw new Error(t('workspaceBadCall'))
    }
    const skip = numberOption(offset, 0)
    let seen = 0
    let size = 0
    const rows: string[] = []
    const visit = async (dir: string[]): Promise<boolean> => {
      for await (const entry of fs.list(dir, signal)) {
        throwIfAborted(signal)
        const child = [...dir, entry.name]
        if (seen++ >= skip) {
          const row = JSON.stringify({ path: child.join('/'), type: entry.type, size: entry.size })
          size += bytes(row) + 1
          if (rows.length === 500 || size > MAX - 256) {
            return false
          }
          rows.push(row)
        }
        if (recursive && entry.type === 'directory' && !(await visit(child))) {
          return false
        }
      }
      return true
    }
    const done = await visit(relativePath(path, true))
    return '[' + rows.join(',') + ']' + (done ? '' : '\n' + t('workspaceMoreEntries', { offset: seen - 1 }))
  },
}

/** 分块校验 UTF-8，避免只凭扩展名判断，并允许停止正在读取的大文件。 */
async function* textChunks(file: Blob, signal: AbortSignal) {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  const chunk = 64 * 1024
  if (file.size === 0) {
    return
  }
  for (let start = 0; start < file.size; start += chunk) {
    throwIfAborted(signal)
    const data = await file.slice(start, start + chunk).arrayBuffer()
    throwIfAborted(signal)
    let text: string
    try {
      text = decoder.decode(data, { stream: start + chunk < file.size })
    } catch {
      throw new Error(t('workspaceBinary'))
    }
    if (text.includes('\0')) {
      throw new Error(t('workspaceBinary'))
    }
    yield text
  }
}

const readFile: RegisteredTool = {
  name: 'read_file', readOnly: true,
  description: 'Read UTF-8 text. offset skips lines, limit is at most 2000 lines. column skips UTF-16 units in the first selected line for long lines.',
  inputSchema: schema({ offset: integer, limit: { type: 'integer', minimum: 1 }, column: integer }),
  async execute(input, {fs,signal}) {
    const offset = numberOption(input.offset, 0)
    const limit = Math.min(2000, numberOption(input.limit, 2000))
    if (!limit) {
      throw new Error(t('workspaceBadCall'))
    }
    let skip = numberOption(input.column, 0)
    let line = 0
    let column = 0
    let remaining = MAX - 256
    let output = ''
    const more = () => output + '\n' + t('workspaceMoreLines', { offset: line, column })
    const path = relativePath(input.path)
    const file = await fs.read(path,signal)
    if (fs.isText && !(await fs.isText(path, signal))) {
      throw new Error(t('workspaceBinary'))
    }
    const appendSegment = (segment: string): string | undefined => {
      if (line >= offset + limit) {
        return more()
      }
      if (line < offset) {
        return undefined
      }
      const skipped = Math.min(skip, segment.length)
      skip -= skipped
      column += skipped
      const slice = segment.slice(skipped)
      const encoded = encoder.encode(slice)
      if (encoded.length > remaining) {
        // encodeInto 不会截断一个 UTF-8 字符。
        const { read, written } = encoder.encodeInto(slice, new Uint8Array(remaining))
        output += slice.slice(0, read)
        remaining -= written
        column += read
        return more()
      }
      remaining -= encoded.length
      column += slice.length
      output += slice
      return undefined
    }
    for await (const text of textChunks(file, signal)) {
      let start = 0
      while (start < text.length) {
        const newline = text.indexOf('\n', start)
        const end = newline < 0 ? text.length : newline + 1
        const stop = appendSegment(text.slice(start, end))
        if (stop !== undefined) {
          return stop
        }
        if (newline >= 0) {
          line++
          column = 0
          if (line > offset) {
            skip = 0
          }
        }
        start = end
      }
    }
    return output
  },
}

const writeFile: RegisteredTool = {
  name: 'write_file', description: 'Create or overwrite a UTF-8 file, creating missing parent directories.', readOnly: false,
  inputSchema: schema({ content: string }, ['content']),
  async execute({path,content}, {fs,signal}) {
    if (typeof content !== 'string') {
      throw new Error(t('workspaceBadCall'))
    }
    await fs.write(relativePath(path), content, signal)
    return t('workspaceWritten', {path: String(path)})
  },
}
const editFile: RegisteredTool = {
  name: 'edit_file', description: 'Replace an exact, nonempty and unique oldText with literal newText in a UTF-8 file.', readOnly: false,
  inputSchema: schema({ oldText: string, newText: string }, ['oldText','newText']),
  async execute({path, oldText,newText}, { fs, signal }) {
    if (typeof oldText !== 'string' || !oldText || typeof newText !== 'string') {
      throw new Error(t('workspaceBadCall'))
    }
    const parts = relativePath(path)
    let source = ''
    for await (const chunk of textChunks(await fs.read(parts, signal),signal)) {
      source += chunk
    }
    const first = source.indexOf(oldText)
    if (first < 0) {
      throw new Error(t('workspaceNoMatch'))
    }
    if (source.indexOf(oldText, first + 1) !== -1) {
      throw new Error(t('workspaceMultipleMatches'))
    }
    await fs.write(parts, source.replace(oldText, () => newText), signal)
    return t('workspaceEdited', { path: String(path) })
  },
}

export const tools = [listDir, readFile, writeFile, editFile]
export const toolDefinitions = (): ToolDefinition[] => tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }))
export const permissionFor = (mode: PermissionMode, tool: Pick<RegisteredTool,'readOnly'>) => mode === 'full' || tool.readOnly ? 'allow' : 'ask'
export const workspacePrompt = (name: string) => t('workspacePrompt', { name: JSON.stringify(name) })

export async function executeTool(call: ToolUseBlock, context: ToolContext): Promise<ToolResultPart> {
  const result = (status: ToolResultPart['status'], content: string): ToolResultPart => ({
    type: 'tool_result', tool_use_id: call.id, status,
    content: capResult(content),
  })
  try {
    throwIfAborted(context.signal)
    const tool = tools.find((item) => item.name === call.name)
    if (!tool || !call.input || typeof call.input !== 'object') {
      return result('failed', t('workspaceBadCall'))
    }
    const input = call.input as Input
    relativePath(input.path, tool === listDir)
    if (permissionFor(context.permission, tool) === 'ask') {
      if (!context.confirm) {
        return result('failed', t('workspaceNoConfirm'))
      }
      const approved = await context.confirm(call)
      throwIfAborted(context.signal)
      if (!approved) {
        return result('rejected', t('workspaceDenied'))
      }
    }
    const content = await tool.execute(input, context)
    return result('done', content)
  } catch (error) {
    if (context.signal.aborted) {
      return result('stopped', t('workspaceStopped'))
    }
    return result('failed', error instanceof Error ? error.message : String(error))
  }
}
