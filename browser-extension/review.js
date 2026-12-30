let code,
  revision = 0
const yes = document.querySelector('#yes')
chrome.runtime.sendMessage({ type: 'details' }).then((request) => {
  if (!request) return window.close()
  for (const line of request.lines) {
    const li = document.createElement('li')
    li.textContent = line
    document.querySelector('ul').append(li)
  }
  const trial = request.trial
  if (!trial) {
    yes.disabled = false
    return
  }
  document.querySelector('section').hidden = false
  document.querySelector('input').onchange = async (e) => {
    const selection = ++revision
    code = undefined
    yes.disabled = true
    const file = e.target.files[0],
      preview = document.querySelector('pre')
    preview.textContent =
      '请选择导出的同一文件，限本站 @match /* 和 @grant none / Select the matching export with a single site, @grant none'
    if (!file || file.size > 262144) return
    const bytes = await file.arrayBuffer()
    let text
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      return
    }
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (x) =>
      x.toString(16).padStart(2, '0')
    ).join('')
    const fields = Array.from(text.matchAll(/^\s*\/\/\s*@([\w-]+)[ \t]*(.*)$/gm), (m) => [
      m[1],
      m[2].trim(),
    ])
    const values = (key) =>
      fields
        .filter(([k]) => k === key)
        .map(([, v]) => v)
        .join(',')
    if (
      selection !== revision ||
      hash !== trial.hash ||
      values('match') !== trial.site + '/*' ||
      values('grant') !== 'none' ||
      fields.some(([k]) =>
        ['include', 'require', 'resource', 'connect', 'exclude', 'exclude-match'].includes(k)
      )
    )
      return
    preview.textContent = text
    code = text
    yes.disabled = false
  }
})
for (const button of document.querySelectorAll('button'))
  button.onclick = async () => {
    await chrome.runtime.sendMessage({
      type: 'decision',
      ok: button === yes,
      code: button === yes ? code : undefined,
    })
    window.close()
  }
