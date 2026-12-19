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
    const response = await fetch((managed ? base : '/_hm/custom') + path, {
      ...init,
      headers,
      credentials: 'same-origin',
      mode: 'same-origin',
      redirect: 'manual',
    })
    if (
      !managed &&
      (response.headers.get('X-Haohanyh-Access') === 'required' ||
        response.type === 'opaqueredirect' ||
        (response.status >= 300 && response.status < 400))
    ) {
      location.assign('/_hm/custom/auth')
      throw new Error(
        locale === 'zh-CN'
          ? '请先登录本站访问策略，再重试模型请求。'
          : 'Sign in to the site access policy, then retry the model request.'
      )
    }
    return response
  } catch (error) {
    if (init.signal?.aborted) {
      throw error
    }
    if (
      error instanceof Error &&
      (error.message.includes('Sign in to the site access policy') ||
        error.message.includes('请先登录本站访问策略'))
    ) {
      throw error
    }
    throw new Error(
      locale === 'zh-CN'
        ? '无法连接 API 中转服务，请检查本机服务、Worker 部署和访问验证。'
        : 'Cannot reach the API relay. Check the local service, Worker deployment and access policy.',
      { cause: error }
    )
  }
}
