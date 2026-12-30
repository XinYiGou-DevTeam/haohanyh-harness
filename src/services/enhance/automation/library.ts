import { actions, validate, type Plan, type Step } from '../../../../browser-extension/plan.js'
export { actions, validate, type Plan, type Step }
export type Task = Plan & { id: string }
export type Result = { index: number; rows: string[][] }
export type ElementInfo = {
  site: string
  tag: string
  role?: string
  count: number
  selector: string
  text: string
  stable: boolean
}
export type Log = {
  name: string
  site: string
  start: number
  end: number
  steps: string[]
  progress: string[]
  status: 'ok' | 'cancel' | 'failed'
  error: string
  rows: number
  trial?: boolean
  scriptId?: string
}
export function step(action = 'highlight', selector = ''): Step {
  return {
    action,
    selector,
    when: '',
    repeat: 1,
    value:
      action === 'style'
        ? 'color: #357afb'
        : action === 'waitFor'
          ? '5000'
          : action === 'wait'
            ? '1000'
            : action === 'scrollY'
              ? '0'
              : '',
  }
}
export function parsePlan(text: string) {
  return validate(
    JSON.parse(
      text
        .trim()
        .replace(/^\x60{3}(?:json)?\s*/, '')
        .replace(/\x60{3}$/, '')
    )
  )
}
export function arrange(rows: string[][], order: string) {
  if (!order.trim()) {
    return rows
  }
  const indices = order.split(/[,，]/).map((x) => Number(x.trim()) - 1)
  const width = Math.max(...rows.map((r) => r.length))
  if (indices.length > 30 || indices.some((x) => !Number.isInteger(x) || x < 0 || x >= width)) {
    return []
  }
  return rows.map((row) => indices.map((x) => row[x] ?? ''))
}
export function serialize(rows: string[][], format: string) {
  if (format === 'json') {
    return JSON.stringify(rows, null, 2)
  }
  if (format === 'csv') {
    return (
      '\ufeff' +
      rows
        .map((row) =>
          row
            .map(
              (cell) =>
                '"' +
                (/^\s*[=+@\-＝＋＠－]|^[\r\n\t]/.test(cell) ? "'" : '') +
                cell.replaceAll('"', '""') +
                '"'
            )
            .join(',')
        )
        .join('\r\n')
    )
  }
  const lines = rows.map(
    (row) =>
      '| ' +
      row
        .map((cell) => cell.replace(/[\\|`*_[\]<>]/g, '\\$&').replace(/[\r\n]+/g, ' '))
        .join(' | ') +
      ' |'
  )
  if (rows.length) {
    lines.splice(1, 0, '| ' + rows[0].map(() => '---').join(' | ') + ' |')
  }
  return lines.join('\n')
}
export function readResults(text: string): Result[] {
  if (text.length > 1600000) {
    throw Error('Too large')
  }
  const data = JSON.parse(text) as Result[]
  if (
    !Array.isArray(data) ||
    data.length > 80 ||
    !data.every(
      (x) =>
        Number.isInteger(x.index) &&
        Array.isArray(x.rows) &&
        x.rows.length <= 200 &&
        x.rows.every(
          (row) =>
            Array.isArray(row) &&
            row.length <= 30 &&
            row.every((cell) => typeof cell === 'string' && cell.length <= 4096)
        )
    )
  ) {
    throw Error('Invalid data')
  }
  return data.map(({ index, rows }) => ({ index, rows }))
}
declare const __TASK_RUNTIME__: string
export function asScript(input: Plan) {
  const plan = validate(input),
    site = new URL(plan.site)
  return [
    '// ==UserScript==',
    '// @name        ' + plan.name.replace(/[\r\n\u2028\u2029]/g, ' '),
    '// @namespace   local.harness',
    '// @version     1.0',
    '// @match       ' + site.protocol + '//' + site.hostname + '/*',
    '// @noframes',
    '// @grant       none',
    '// @run-at      document-idle',
    '// ==/UserScript==',
    '',
    '(async () => {',
    "'use strict'",
    'const task = ' + JSON.stringify(plan, null, 2),
    __TASK_RUNTIME__,
    'if (window !== top || location.origin !== task.site) return',
    'const button = document.createElement("button")',
    'button.textContent = "Harness · " + task.name',
    'button.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483647;padding:10px;border-radius:8px"',
    'document.body.append(button)',
    'let running = false, cancelled = false',
    'button.onclick = async event => {',
    '  if (!event.isTrusted) return',
    '  if (running) { cancelled = true; return }',
    '  if (!confirm(task.name + "\\n" + JSON.stringify(task.steps, null, 2))) return',
    '  running = true; cancelled = false; button.textContent = "Harness · Stop"',
    '  const check = () => { if (cancelled || location.origin !== task.site) throw Error("Stopped") }',
    '  try {',
    '    const results = await execute(validate(task), async step => {',
    '      check()',
    '      if (["open","reload","click","fill","select"].includes(step.action) && !confirm(JSON.stringify(step))) throw Error("Cancelled")',
    '      if (step.action === "open") return location.assign(step.value)',
    '      if (step.action === "reload") return location.reload()',
    '      return perform(step)',
    '    }, () => {}, check)',
    '    if (results.length && confirm("导出结果 / Export results to Harness JSON?")) {',
    '      const a = document.createElement("a")',
    '      a.href = URL.createObjectURL(new Blob([JSON.stringify(results)], {type:"application/json"}))',
    '      a.download = "harness-results.json"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000)',
    '    }',
    '  } catch (error) { alert(error.message) } finally { running = false; button.textContent = "Harness · " + task.name }',
    '}',
    '})()',
    '',
  ].join('\n')
}
