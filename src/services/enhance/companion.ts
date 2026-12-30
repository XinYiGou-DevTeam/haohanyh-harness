export const browserProtocol = 1
export type Companion = { version: string; protocol?: number; capabilities?: string[] }
export function assistantSupports(
  status: Companion | undefined,
  capability: 'extensions' | 'automation'
) {
  if (
    !status ||
    typeof status.version !== 'string' ||
    !/^\d{1,5}(?:\.\d{1,5}){2,3}$/.test(status.version)
  ) {
    return false
  }
  // The previous companion sent no protocol number. Only known legacy shapes qualify.
  if (status.protocol === undefined) {
    if (status.capabilities !== undefined) {
      return false
    }
    if (status.version === '1.0.5.3') {
      return true
    }
    return capability === 'extensions' && ['1.0.5', '1.0.5.1', '1.0.5.2'].includes(status.version)
  }
  return (
    status.protocol === browserProtocol &&
    Array.isArray(status.capabilities) &&
    status.capabilities.includes(capability)
  )
}

export function browserOperation(type: string) {
  if (['list', 'settings', 'disconnect', 'options', 'toggle', 'uninstall'].includes(type)) {
    return 'extensions'
  }
  if (['pick', 'check', 'run', 'trial', 'revoke', 'stop'].includes(type)) {
    return 'automation'
  }
  return undefined
}
