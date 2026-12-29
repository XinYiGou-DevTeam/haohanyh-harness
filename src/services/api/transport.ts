import { useSettings } from '../settings.js'
import { isKeyVaultUnlocked, keyVaultErrorMessage } from '../keyVault.js'
import { translateCurrentMessage } from '../../i18n/messages.js'
import { isDeploymentProxyBase, providerBaseUrl } from './providerUrl.js'

// Keep the original provider URL for model settings, history and credential scoping.
// Route only at the network boundary. Never replay a failed POST via another transport.
export async function fetchProvider(
  base: string,
  path: string,
  init: RequestInit,
  meter?: import('../enhance/usage.js').Meter
): Promise<Response> {
  if (!base) {
    throw new Error(translateCurrentMessage('uiErrorProviderAddressRequired'))
  }
  const managed = base.startsWith('/_hm/')
  const { customProxy, deploymentProxy, locale, saveKeysInBrowser } = useSettings.getState()
  // Queued requests may outlive the unlock, even before a background timer runs.
  if (!managed && saveKeysInBrowser && !isKeyVaultUnlocked()) {
    throw new Error(keyVaultErrorMessage(new Error('passkey-locked'), locale))
  }
  const deploymentRoute = deploymentProxy && isDeploymentProxyBase(base)
  if (!managed && !customProxy && !deploymentRoute) {
    init.signal?.throwIfAborted()
    meter?.start()
    const response = await fetch(base + path, { ...init, redirect: 'error' })
    meter?.httpStatus(response.status)
    return response
  }
  const headers = new Headers(init.headers)
  headers.set('X-Haohanyh', '1')
  if (!managed) {
    headers.set('X-Haohanyh-Base', providerBaseUrl(base).href)
  }
  try {
    init.signal?.throwIfAborted()
    meter?.start()
    const response = await fetch((managed ? base : '/_hm/custom') + path, {
      ...init,
      headers,
      credentials: 'omit',
      mode: 'same-origin',
      redirect: 'error',
    })
    meter?.httpStatus(response.status)
    return response
  } catch (error) {
    if (init.signal?.aborted) {
      throw error
    }
    throw new Error(
      translateCurrentMessage(
        deploymentRoute ? 'uiErrorDeploymentProxyUnavailable' : 'uiErrorLocalServiceUnavailable'
      ),
      { cause: error }
    )
  }
}
