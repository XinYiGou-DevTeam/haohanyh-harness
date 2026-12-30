// Shared by the editor, exported userscripts and the extension worker.
export const actions = [
  'highlight',
  'scroll',
  'scrollY',
  'text',
  'table',
  'links',
  'hide',
  'style',
  'click',
  'fill',
  'select',
  'expand',
  'find',
  'waitFor',
  'wait',
  'open',
  'reload',
]
export function validate(input) {
  const fail = () => {
    throw Error('Invalid plan')
  }
  const { site, name, steps } = input
  if (
    typeof site !== 'string' ||
    !/^https?:\/\//.test(site) ||
    new URL(site).origin !== site ||
    typeof name !== 'string' ||
    !name.trim() ||
    /[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(name) ||
    name.length > 100 ||
    !Array.isArray(steps) ||
    !steps.length ||
    steps.length > 40
  )
    fail()
  let count = 0
  const safe = (s, n) =>
    typeof s === 'string' && s.length <= n && !/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(s)
  return {
    site,
    name: name.trim(),
    steps: steps.map(({ action, selector = '', value = '', when = '', repeat = 1 }, index) => {
      if (
        !actions.includes(action) ||
        !Number.isInteger(repeat) ||
        repeat < 1 ||
        repeat > 10 ||
        (count += repeat) > 80 ||
        !safe(selector, 240) ||
        !safe(value, 500) ||
        !safe(when, 240) ||
        /[\\[\]]/.test(selector + when)
      )
        fail()
      if (!['scrollY', 'wait', 'open', 'reload'].includes(action) && !selector.trim()) fail()
      if (
        ['wait', 'waitFor', 'scrollY'].includes(action) &&
        (!/^\d+$/.test(value) || Number(value) > (action === 'scrollY' ? 1000000 : 30000))
      )
        fail()
      if (['open', 'reload'].includes(action) && (index !== steps.length - 1 || repeat !== 1))
        fail()
      if (action === 'open') {
        const url = new URL(value)
        if (url.origin !== site || url.username || url.password || url.search || url.hash) fail()
      }
      return { action, selector, value, when, repeat }
    }),
  }
}
export async function execute(plan, invoke, progress, live) {
  const delay = async (ms) => {
    const end = Date.now() + ms
    while (Date.now() < end) {
      live()
      await new Promise((resolve) => setTimeout(resolve, Math.min(150, end - Date.now())))
    }
  }
  const output = []
  let size = 0
  for (const [index, step] of plan.steps.entries()) {
    for (let n = 0; n < step.repeat; n++) {
      live()
      progress(index, n, 'running')
      if (step.when && !(await invoke({ action: 'exists', selector: step.when })).count) {
        progress(index, n, 'skip')
        continue
      }
      live()
      if (step.action === 'wait') await delay(Number(step.value))
      else if (step.action === 'waitFor') {
        const end = Date.now() + Number(step.value)
        while (!(await invoke({ action: 'exists', selector: step.selector })).count) {
          if (Date.now() >= end) throw Error('Timeout')
          await delay(160)
        }
      } else {
        const data = await invoke(step)
        if (data?.rows) {
          size += JSON.stringify(data.rows).length
          if (size > 1600000) throw Error('Result too large')
          output.push({ index, rows: data.rows })
        }
      }
      progress(index, n, 'ok')
    }
  }
  return output
}
