import { useSettings } from '../settings.js'
import { isKeyVaultUnlocked, keyVaultErrorMessage } from '../keyVault.js'
import { providerBaseUrl } from './providerUrl.js'

// Keep the original provider URL for model settings, history and credential scoping.
// Route only at the network boundary. Never replay a failed POST via another transport.
export async function fetchProvider(
  base: string,
  path: string,
  init: RequestInit
): Promise<Response> {
  if (!base) {throw new Error('请先在设置中配置提供商地址。')}
  const managed = base.startsWith('/_hm/')
  const { customProxy, locale, saveKeysInBrowser } = useSettings.getState()
  // Queued requests may outlive the unlock, even before a background timer runs.
  if (!managed && saveKeysInBrowser && !isKeyVaultUnlocked()) {
    throw new Error(keyVaultErrorMessage(new Error('passkey-locked'), locale))
  }
  if (!managed && !customProxy) {
    return fetch(base + path, { ...init, redirect: 'error' })
  }
  const headers = new Headers(init.headers)
  headers.set('X-Haohanyh', '1')
  if (!managed) {
    headers.set('X-Haohanyh-Base', providerBaseUrl(base).href)
  }
  try {
    return await fetch((managed ? base : '/_hm/custom') + path, {
      ...init,
      headers,
      credentials: 'omit',
      mode: 'same-origin',
      redirect: 'error',
    })
  } catch (error) {
    if (init.signal?.aborted) {
      throw error
    }
    throw new Error(
      locale === 'zh-CN'
        ? '无法连接本机 Node.js 服务，请检查 pnpm start 是否正在运行。'
        : 'Cannot reach the local Node.js server. Check that pnpm start is running.',
      { cause: error }
    )
  }
}
