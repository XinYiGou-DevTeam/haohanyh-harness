const $ = (id) => document.getElementById(id)
const message = document.querySelector('[role=status]')
$('settings').onclick = () =>
  chrome.tabs.create({ url: chrome.runtime.getURL('settings.html#' + $('origin').value) })
chrome.tabs.query({ currentWindow: true, active: true }).then(([tab]) => {
  const valid =
    tab?.url &&
    /^https?:/.test(tab.url) &&
    ![
      '127.0.0.1:8091',
      'chat.567890123.xyz',
      'chromewebstore.google.com',
      'microsoftedge.microsoft.com',
    ].includes(new URL(tab.url).host)
  $('site').textContent = valid ? new URL(tab.url).origin : '受限页面 / Restricted page'
  $('share').disabled = !valid
  $('share').onclick = async () => {
    try {
      const trial = $('trial').checked
      if (trial && !(await chrome.permissions.request({ permissions: ['userScripts'] })))
        throw Error('Denied')
      if (trial && typeof chrome.userScripts?.execute !== 'function')
        throw Error('请在扩展详情开启允许用户脚本 / Enable Allow User Scripts · Chrome 135+')
      const reply = await chrome.runtime.sendMessage({
        type: 'share',
        origin: $('origin').value,
        tab: tab.id,
        pick: $('pick').checked,
        run: $('run').checked,
        trial,
      })
      message.textContent = reply?.ok ? '已授权 / Shared' : reply?.error || 'Denied'
    } catch (e) {
      message.textContent = e.message
    }
  }
})
