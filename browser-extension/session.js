import { perform } from './page.js'
import { execute, validate } from './plan.js'
const targets = new Map(),
  jobs = new Map()
const deny = (ok, reason = 'Denied') => {
  if (!ok) throw Error(reason)
}
const send = async (t, step) => {
  const [out] = await chrome.scripting.executeScript({
    target: { tabId: t.tab, documentIds: [t.documentId] },
    func: perform,
    args: [step],
  })
  const result = out?.result
  deny(result && !result.error, result?.error || 'Restricted element or invalid selector')
  return result
}
export const sites = (origin) =>
  [...targets.values()]
    .filter((t) => t.origin === origin)
    .map(({ id, tab, site, pick, run, trial }) => ({ id, tab, site, pick, run, trial }))
export function stop(port) {
  const job = jobs.get(port)
  if (!job) return
  jobs.delete(port)
  job.cancel()
  if (job.picking) void send(job.target, { action: 'cleanup' }).catch(() => {})
}
export function revoke(match) {
  const before = targets.size
  for (const t of targets.values())
    if (match(t)) {
      targets.delete(t.id)
      for (const [p, job] of jobs) if (job.target === t) stop(p)
    }
  return before !== targets.size
}
export async function share(m, origins) {
  deny(
    origins.includes(m.origin) &&
      Number.isInteger(m.tab) &&
      ['pick', 'run', 'trial'].every((k) => typeof m[k] === 'boolean')
  )
  const [out] = await chrome.scripting.executeScript({
    target: { tabId: m.tab },
    func: () => location.origin,
  })
  const site = out?.result
  deny(
    out?.documentId &&
      /^https?:\/\//.test(site) &&
      !origins.includes(site) &&
      !['chromewebstore.google.com', 'chrome.google.com', 'microsoftedge.microsoft.com'].includes(
        new URL(site).hostname
      ),
    'Restricted page'
  )
  revoke((t) => t.tab === m.tab)
  if (m.pick || m.run || m.trial) {
    const id = crypto.randomUUID()
    targets.set(id, {
      id,
      tab: m.tab,
      site,
      documentId: out.documentId,
      origin: m.origin,
      pick: m.pick,
      run: m.run,
      trial: m.trial,
    })
  }
}
export async function web({ port, origin, type, data, review, cancel, live, broadcast }) {
  const target = targets.get(data?.id)
  deny(target && target.origin === origin && live())
  if (type === 'revoke') {
    revoke((t) => t === target)
    broadcast()
    return
  }
  deny(!jobs.has(port) && ![...jobs.values()].some((j) => j.target === target), 'Busy')
  const job = { target, cancel, picking: type === 'pick' }
  jobs.set(port, job)
  const timer = setTimeout(() => {
    if (jobs.get(port) === job) stop(port)
  }, 240000)
  const check = () =>
    deny(live() && jobs.get(port) === job && targets.get(target.id) === target, 'Cancelled')
  const confirm = async (lines, trial) => {
    check()
    deny(
      await review(port, [origin, target.site + ' · Tab ' + target.tab, ...lines], trial),
      'Cancelled'
    )
    check()
  }
  const progress = (index, n, status) => {
    if (jobs.has(port)) port.postMessage({ event: 'progress', index, n, status })
  }
  try {
    if (type === 'pick' || type === 'check') {
      deny(target.pick)
      if (type === 'pick') await chrome.tabs.update(target.tab, { active: true })
      else {
        deny(typeof data.selector === 'string' && data.selector.length <= 240)
        await confirm(['验证 / Check', data.selector])
      }
      check()
      const result = await send(target, { action: type, selector: data.selector || '' })
      check()
      return result
    }
    if (type === 'trial') {
      deny(
        target.trial &&
          /^[a-f0-9]{64}$/.test(data.hash) &&
          typeof chrome.userScripts?.execute === 'function',
        'Enable Allow User Scripts · Chrome 135+'
      )
      const code = await review(
        port,
        [origin, target.site + ' · Tab ' + target.tab, '单次试用 / Run once · USER_SCRIPT'],
        { site: target.site, hash: data.hash }
      )
      deny(typeof code === 'string', 'Cancelled')
      check()
      const [result] = await chrome.userScripts.execute({
        target: { tabId: target.tab, documentIds: [target.documentId] },
        js: [{ code }],
        world: 'USER_SCRIPT',
      })
      deny(result && !result.error, 'Trial failed')
      return []
    }
    deny(target.run && type === 'run' && target.site === data.plan?.site)
    const plan = validate(data.plan)
    await confirm([plan.name, ...plan.steps.map((s, i) => i + 1 + '. ' + JSON.stringify(s))])
    return await execute(
      plan,
      async (step) => {
        check()
        if (['click', 'fill', 'select', 'open', 'reload'].includes(step.action)) {
          await confirm([
            '此操作可能提交或改变网页数据 / This may submit or change data',
            JSON.stringify(step),
          ])
        }
        if (step.action === 'reload' || step.action === 'open') {
          await send(target, { action: 'ready' })
          check()
          if (step.action === 'reload') await chrome.tabs.reload(target.tab)
          else await chrome.tabs.update(target.tab, { url: step.value })
          return { ok: true }
        }
        const result = await send(target, step)
        check()
        return result
      },
      progress,
      check
    )
  } finally {
    clearTimeout(timer)
    if (job.picking && live())
      void chrome.tabs.update(port.sender.tab.id, { active: true }).catch(() => {})
    if (jobs.get(port) === job) jobs.delete(port)
  }
}
