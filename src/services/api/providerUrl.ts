import { translateCurrentMessage } from '../../i18n/messages.js'

export const isLoopback = (hostname: string) =>
  ['127.0.0.1', 'localhost', '[::1]'].includes(hostname)

// Shared by the settings form and the local gateway. Only the adapter adds the API path/query.
export function providerBaseUrl(input: string): URL {
  const url = new URL(input.trim())
  if (
    url.href.includes('?') ||
    url.href.includes('#') ||
    url.username ||
    url.password ||
    !(url.protocol === 'https:' || (url.protocol === 'http:' && isLoopback(url.hostname)))
  ) {
    throw new Error(translateCurrentMessage('uiErrorProviderUrl'))
  }
  return url
}

/** The deployment Worker currently forwards only the Toumingren OpenAI-compatible endpoint. */
export function isToumingrenBase(input: string): boolean {
  try {
    const url = providerBaseUrl(input)
    return url.origin === 'https://api.toumingren.xyz' && url.pathname.replace(/\/+$/, '') === '/v1'
  } catch {
    return false
  }
}
