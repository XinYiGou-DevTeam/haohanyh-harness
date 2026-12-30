import type { Server } from './protocol.js'
export function exportServers(servers: Server[]) {
  return JSON.stringify(
    {
      servers: servers.map(({ name, url, enabled, disabled }) => ({
        name,
        url,
        enabled,
        disabled,
      })),
    },
    null,
    2
  )
}
