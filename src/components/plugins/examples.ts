import catalog from '../../../examples/plugins/index.json' with { type: 'json' }
// Bundled as inert UTF-8 source by Rspack. Inspection uses the same file and hash checks as a user-selected script.
import stats from '../../../examples/plugins/text-stats.plugin.js'
import insights from '../../../examples/plugins/file-insights.plugin.js'
import counter from '../../../examples/plugins/line-counter.plugin.js'
import demo from '../../../examples/plugins/plugin-demo.plugin.js'

const scripts = new Map([
  ['text-stats', stats],
  ['file-insights', insights],
  ['line-counter', counter],
  ['plugin-demo', demo],
])
export const examples = catalog.plugins.map((entry) => ({ ...entry, source: 'file' }))
export function exampleFile(id: string) {
  const text = scripts.get(id)
  if (!text) {
    throw new Error('Missing example')
  }
  return new File([text], id + '.plugin.js', { type: 'text/javascript' })
}
