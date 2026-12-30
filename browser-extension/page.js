// Injected only into a previously granted top-level document, in the isolated world.
export function perform(step) {
  const { action, selector, value } = step
  if (action === 'cleanup') {
    globalThis.harnessCancelPicker?.()
    return
  }
  if (action === 'ready') return { ok: true }
  const reject = () => {
    throw Error('Restricted element')
  }
  const blocked =
    'input,textarea,select,option,[contenteditable],form,[hidden],[aria-hidden=true],script,style,noscript,iframe,object,embed'
  const privateArea = (el) =>
    el.closest(blocked) || el.querySelector('input,textarea,select,[contenteditable],form')
  function visible(el) {
    if (
      !el.getClientRects().length ||
      el.closest('[hidden],[aria-hidden=true]') ||
      getComputedStyle(el).visibility !== 'visible'
    )
      return false
    for (let node = el; node; node = node.parentElement)
      if (getComputedStyle(node).opacity === '0') return false
    return true
  }
  // innerText alone includes transparent and aria-hidden subtrees.
  function textOf(el, limit) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let text = ''
    while (text.length < limit && walker.nextNode()) {
      const node = walker.currentNode,
        parent = node.parentElement
      if (parent && !parent.closest(blocked) && visible(parent))
        text += ' ' + node.data.trim().slice(0, limit)
    }
    return text.trim().slice(0, limit)
  }
  const check = (el) => {
    if (
      !el ||
      el === document.documentElement ||
      el === document.body ||
      !visible(el) ||
      privateArea(el)
    )
      reject()
  }
  const brief = (el, css) => {
    check(el)
    return {
      tag: el.localName,
      text: textOf(el, 140),
      selector: css,
      role: el.getAttribute('role')?.slice(0, 40),
      count: document.querySelectorAll(css).length,
      stable: !css.includes(':nth-') && !/\d{5}/.test(css),
      site: location.origin,
    }
  }
  if (action === 'pick') {
    globalThis.harnessCancelPicker?.()
    return new Promise((resolve) => {
      const overlay = document.createElement('div'),
        hint = document.createElement('div')
      overlay.style.cssText =
        'position:fixed;z-index:2147483646;pointer-events:none;outline:2px solid #357afb;background:#408bff1a;display:none'
      hint.style.cssText =
        'position:fixed;top:12px;left:12px;color:white;background:#2259bc;border-radius:9px;padding:9px 14px;font:14px system-ui;z-index:2147483647;pointer-events:none'
      hint.textContent = 'Harness · 点击选取 / Click to pick · Esc 取消 / Cancel'
      document.documentElement.append(overlay, hint)
      const controller = new AbortController()
      const end = (result) => {
        controller.abort()
        clearTimeout(timer)
        overlay.remove()
        hint.remove()
        delete globalThis.harnessCancelPicker
        resolve(result)
      }
      const cancel = () => end({ error: 'Cancelled' })
      const timer = setTimeout(cancel, 60000)
      globalThis.harnessCancelPicker = cancel
      const listen = (name, callback) =>
        window.addEventListener(name, callback, { capture: true, signal: controller.signal })
      listen('pagehide', cancel)
      listen('keydown', (e) => {
        if (e.key === 'Escape' && e.isTrusted) {
          e.preventDefault()
          e.stopImmediatePropagation()
          cancel()
        }
      })
      listen('pointermove', (e) => {
        if (!e.isTrusted || !(e.target instanceof Element)) return
        const { x, y, width, height } = e.target.getBoundingClientRect()
        Object.assign(overlay.style, {
          display: 'block',
          left: x + 'px',
          top: y + 'px',
          width: width + 'px',
          height: height + 'px',
        })
      })
      for (const name of ['pointerdown', 'mousedown', 'mouseup', 'pointerup', 'click'])
        listen(name, (e) => {
          if (!e.isTrusted) return
          e.preventDefault()
          e.stopImmediatePropagation()
          if (name !== 'click') return
          try {
            const el = e.target
            check(el)
            let css = ''
            for (let node = el; node && node !== document.body; node = node.parentElement) {
              const key =
                node.id && /^[a-z][a-z0-9_-]{0,48}$/i.test(node.id)
                  ? '#' + CSS.escape(node.id)
                  : node.localName
              const siblings = [...node.parentElement.children].filter(
                (x) => x.localName === node.localName
              )
              const part =
                key.startsWith('#') || siblings.length === 1
                  ? key
                  : key + ':nth-of-type(' + (siblings.indexOf(node) + 1) + ')'
              css = part + (css ? ' > ' + css : '')
              if (document.querySelectorAll(css).length === 1) break
            }
            end(brief(el, css))
          } catch {
            end({ error: 'Restricted element' })
          }
        })
    })
  }
  if (action === 'scrollY') {
    window.scrollTo(0, Number(value))
    return { ok: true }
  }
  if (
    /[\\[\]]/.test(selector) ||
    /(?:value|password|nonce|token|secret|auth|csrf|cookie|session|:visited|:checked|:valid|:invalid|:has\()/i.test(
      selector
    )
  )
    reject()
  const matches = document.querySelectorAll(selector)
  if (action === 'exists')
    return { count: Array.from(matches).some((x) => visible(x) && !privateArea(x)) ? 1 : 0 }
  const el = matches[0]
  if (action === 'check') return matches.length ? brief(el, selector) : { count: 0 }
  if (matches.length !== 1 || !visible(el)) throw Error('Choose one visible element')
  if (action === 'fill' || action === 'select') {
    if (
      el.closest('[contenteditable]') ||
      el.form?.querySelector('input[type=password]') ||
      /password|token|login|credit|card|secret|otp|pin|passcode/i.test(
        [el.id, el.name, el.autocomplete, el.placeholder].join(' ')
      )
    )
      reject()
    if (
      action === 'fill' &&
      (!(el instanceof HTMLInputElement) ||
        !['text', 'search'].includes(el.type) ||
        !['', 'off'].includes(el.autocomplete))
    )
      reject()
    if (action === 'select' && !(el instanceof HTMLSelectElement)) reject()
    el.value = value
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
    return { ok: true }
  }
  check(el)
  switch (action) {
    case 'find':
      return { count: matches.length }
    case 'highlight':
      el.style.outline = '2px solid #357afb'
      break
    case 'scroll':
      el.scrollIntoView({ block: 'center' })
      break
    case 'hide':
      el.hidden = true
      break
    case 'style': {
      const [key, ...rest] = value.split(':')
      const v = rest.join(':').trim()
      if (
        !/^(color|background-color|font-size|font-weight|margin|padding|display|width|height|text-align|line-height|gap|grid-template-columns)$/.test(
          key
        ) ||
        !/^[-\w .%#,]+$/.test(v) ||
        !CSS.supports(key, v)
      )
        throw Error('Unsupported style')
      el.style.setProperty(key, v)
      break
    }
    case 'click':
      if (
        !el.matches('button,a,summary,[role=button]') ||
        (el.matches('a') &&
          (!el.hasAttribute('href') || el.origin !== location.origin || el.username || el.password))
      )
        reject()
      el.click()
      break
    case 'expand':
      if (!el.matches('details')) reject()
      el.open = value !== 'false'
      break
    case 'text':
      return { rows: [[textOf(el, 4096)]] }
    case 'links':
      return {
        rows: [...el.querySelectorAll('a[href]')]
          .filter((a) => visible(a) && /^https?:$/.test(a.protocol))
          .slice(0, 100)
          .map((a) => [textOf(a, 200), a.origin + a.pathname]),
      }
    case 'table': {
      if (!el.matches('table')) reject()
      const rows = [...el.rows]
        .filter(visible)
        .slice(0, 200)
        .map((r) =>
          [...r.cells]
            .filter(visible)
            .slice(0, 30)
            .map((c) => textOf(c, 256))
        )
      return { rows }
    }
    default:
      throw Error('Unsupported action')
  }
  return { ok: true }
}
