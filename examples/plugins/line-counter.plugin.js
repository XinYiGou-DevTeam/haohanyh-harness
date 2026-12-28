definePlugin({
  id: 'line-counter',
  name: '代码行数统计',
  version: '1.0.0',
  description: '统计目录内可读 UTF-8 文本行数。受保护文件不参与统计。',
  permissions: { files: 'read' },
  tools: [
    {
      name: 'count_lines',
      description: 'Count lines in readable UTF-8 files recursively. Use . for the workspace root.',
      inputSchema: {
        type: 'object',
        properties: { path: { type: 'string' } },
        additionalProperties: false,
      },
      async run({ path = '.' }, host) {
        let files = 0,
          lines = 0,
          skipped = 0,
          seen = 0,
          pages = 0,
          offset = 0
        const summary = (partial) =>
          (partial || skipped ? '部分统计' : '统计完成') +
          ' · ' +
          files +
          ' 个文件，' +
          lines +
          ' 行，跳过 ' +
          skipped +
          ' 项。受保护文件不计入。'
        do {
          const page = await host.listDir(path, { recursive: true, offset })
          for (const file of page.entries) {
            if (++seen > 1200) {
              return summary(true)
            }
            if (file.type !== 'file') {
              continue
            }
            let next = {},
              count = 0,
              last = ''
            try {
              do {
                if (++pages > 400) {
                  return summary(true)
                }
                const chunk = await host.readFile(file.path, next)
                count += chunk.text.split('\n').length - 1
                if (chunk.text) {
                  last = chunk.text.at(-1)
                }
                next = chunk.next
              } while (next)
              lines += count + Number(!!last && last !== '\n')
              files++
            } catch {
              skipped++
            }
          }
          offset = page.nextOffset
        } while (offset != null)
        return summary(false)
      },
    },
  ],
})
