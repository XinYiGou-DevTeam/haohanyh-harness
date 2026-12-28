// Maintainer-only update, independent of the token-limit and OpenRouter snapshots.
import { writeFile } from 'node:fs/promises'

type Supplement = Record<
  string,
  {
    models: Record<
      string,
      {
        tool_call?: boolean
        release_date?: string
        modalities?: { output?: string[] }
      }
    >
  }
>

// Only use reviewed provider catalogs. A missing flag is not a negative declaration.
function recentToolModels(data: Supplement) {
  const providers = [
    'openai',
    'anthropic',
    'google',
    'deepseek',
    'moonshotai',
    'moonshotai-cn',
    'zai',
    'zhipuai',
    'minimax',
    'minimax-cn',
    'alibaba',
    'alibaba-cn',
    'siliconflow-cn',
    'volcengine',
    'volcengine-coding-plan',
    'tencent-tokenhub',
    'xiaomi',
    'stepfun',
    'bailing',
    'xai',
    'mistral',
    'qiniu-ai',
    'helicone',
  ]
  const ids = new Set<string>()
  for (const provider of providers) {
    for (const [id, model] of Object.entries(data[provider].models)) {
      const output = model.modalities?.output
      if (
        model.tool_call === true &&
        model.release_date &&
        model.release_date >= '2025-01-01' &&
        output?.length === 1 &&
        output[0] === 'text'
      ) {
        ids.add(id.toLowerCase())
      }
    }
  }
  if (!ids.size) {
    throw new Error('Missing tool-capable text models in Models.dev')
  }
  return [
    '// Generated from Models.dev by pnpm sync:model-tools. See MODEL_CAPABILITIES.md.',
    'export const recentToolModels = new Set([',
    ...[...ids].sort().map((id) => '  ' + JSON.stringify(id) + ','),
    '])',
    '',
  ].join('\n')
}

const response = await fetch('https://models.dev/api.json', { signal: AbortSignal.timeout(30000) })
if (!response.ok) {
  throw new Error('Models.dev HTTP ' + response.status)
}
const code = recentToolModels((await response.json()) as Supplement)
await writeFile(
  new URL('../src/services/models/recentToolModels.generated.ts', import.meta.url),
  code
)
