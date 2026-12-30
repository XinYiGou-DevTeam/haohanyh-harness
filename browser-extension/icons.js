chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (
    sender.id !== chrome.runtime.id ||
    sender.url !== chrome.runtime.getURL('worker.js') ||
    m.type !== 'icons'
  )
    return
  Promise.all(
    m.urls.map(async (src) => {
      if (!/^chrome:\/\/extension-icon\/[a-p]{32}\/\d+\/\d+$/.test(src)) return ''
      try {
        const img = new Image()
        await new Promise((ok, fail) => {
          img.onload = ok
          img.onerror = fail
          img.src = src
          setTimeout(fail, 1600)
        })
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 48
        canvas.getContext('2d').drawImage(img, 0, 0, 48, 48)
        return canvas.toDataURL()
      } catch {
        return ''
      }
    })
  ).then(reply)
  return true
})
