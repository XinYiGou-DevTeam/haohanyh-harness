const $ = (id) => document.getElementById(id)
$('origin').textContent = location.hash.slice(1)
chrome.runtime.sendMessage({ type: 'get' }).then((g) => {
  for (const key of ['read', 'manage']) $(key).checked = !!g?.[key]
})
$('apply').onclick = async () => {
  try {
    const manage = $('manage').checked,
      read = manage || $('read').checked
    if (read && !(await chrome.permissions.request({ permissions: ['management'] })))
      throw Error('拒绝 / Denied')
    if (!(await chrome.runtime.sendMessage({ type: 'grant', read, manage })))
      throw Error('Invalid origin')
    $('read').checked = read
    $('message').textContent = '已更新 / Saved'
  } catch (e) {
    $('message').textContent = e.message
  }
}
