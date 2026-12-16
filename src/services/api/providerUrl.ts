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
    throw new Error('请使用无账号、查询参数的 HTTPS 地址或本机 HTTP 地址。')
  }
  return url
}
