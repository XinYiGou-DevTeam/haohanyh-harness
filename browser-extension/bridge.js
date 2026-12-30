// Isolated world. No frames, alternate ports or other paths on the same host.
if (
  window === top &&
  ['http://127.0.0.1:8091', 'https://chat.567890123.xyz'].includes(location.origin) &&
  ['/', '/index.html'].includes(location.pathname)
) {
  let port
  const send = (packet) =>
    window.postMessage({ ...packet, channel: 'hh.browser.reply' }, location.origin)
  window.addEventListener('message', (event) => {
    const m = event.data
    if (
      event.source !== window ||
      event.origin !== location.origin ||
      m?.channel !== 'hh.browser' ||
      typeof m.id !== 'string' ||
      m.id.length > 64
    )
      return
    if (m.type === 'close') {
      port?.disconnect()
      port = null
      return
    }
    if (!port) {
      const link = chrome.runtime.connect({ name: 'harness' })
      port = link
      link.onMessage.addListener(send)
      link.onDisconnect.addListener(() => {
        if (port === link) {
          port = null
          send({ event: 'closed' })
        }
      })
    }
    port.postMessage({ id: m.id, type: m.type, data: m.data })
  })
  window.addEventListener('pagehide', () => {
    port?.disconnect()
    port = null
  })
}
