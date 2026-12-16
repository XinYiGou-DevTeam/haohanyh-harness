import { rspack } from '@rspack/core'
import { createConfig } from '../rspack.config.ts'

// Build in a short-lived process so the gateway doesn't retain the compiler in memory.
const config = createConfig({ local: true })
rspack(config, (error, stats) => {
  if (error || !stats || stats.hasErrors()) {
    process.stderr.write((error?.message ?? stats?.toString('errors-only') ?? '构建失败') + '\n')
    process.exitCode = 1
    return
  }
  process.send?.(config.output?.path)
})
