import { check, jsonSize, record } from './schema.js'

// Reject an unrelated opaque frame even if it knows the shape of a handshake.
export function acceptsHandshake(event: MessageEvent, target: Window | null, token: string) {
  return (
    !!target &&
    event.source === target &&
    event.origin === 'null' &&
    event.data?.instance === token &&
    event.ports.length === 1
  )
}
const methods = new Set([
  'get',
  'set',
  'fetch',
  'resize',
  'complete',
  'sendMessage',
  'listDir',
  'readFile',
  'writeFile',
  'editFile',
])
export function receiveMessage(
  msg: unknown,
  next: number,
  waiting: Pick<Map<number, unknown>, 'has'>
) {
  record(msg, ['id', 'method', 'params', 'result', 'error'])
  jsonSize(msg, 2 * 1024 * 1024)
  const { id, method, params } = msg
  check(typeof id === 'number' && Number.isSafeInteger(id) && id > 0)
  if ('method' in msg) {
    check(
      Object.keys(msg).length === 3 &&
        typeof method === 'string' &&
        methods.has(method) &&
        Array.isArray(params) &&
        params.length <= 4 &&
        id === next
    )
    return { kind: 'request' as const, id, method, params }
  }
  check(
    waiting.has(id) &&
      Object.keys(msg).length === 2 &&
      ('result' in msg || typeof msg.error === 'string')
  )
  return { kind: 'response' as const, id, failed: 'error' in msg, result: msg.result }
}
