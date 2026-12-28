// 页面和工具复用同一个纯函数。按 Unicode 码点计数，忽略换行符。
function summarize(text, skipSpaces) {
  const lines = text ? text.split(/\r\n?|\n/) : []
  const content = lines.join('')
  const count = Array.from(skipSpaces ? content.replace(/\s/g, '') : content).length
  return count + ' 个字符 · ' + lines.length + ' 行'
}

definePlugin({
  id: 'text-stats',
  name: '文字统计',
  version: '1.0.0',
  description: '粘贴文字，即时查看字符数和行数。可在设置中忽略空白字符。',
  config: [{ key: 'skipSpaces', label: '忽略空白字符', type: 'boolean', default: false }],
  tools: [
    {
      name: 'text_stats',
      description: '统计给定文本的字符数和行数，字符数不含换行符。',
      inputSchema: {
        type: 'object',
        properties: { text: { type: 'string', maxLength: 12000 } },
        required: ['text'],
        additionalProperties: false,
      },
      run({ text }, host) {
        return summarize(text, host.config.skipSpaces)
      },
    },
  ],
  // 页面可以直接使用，无需设置模型。输入的内容只保留在当前页面。
  renderPage(host) {
    const label = document.createElement('label')
    const input = document.createElement('textarea')
    const result = document.createElement('output')
    label.textContent = '输入或粘贴文字'
    label.htmlFor = input.id = 'text'
    input.value = '你好\nHarness'
    input.rows = 6
    input.style.cssText = 'display:block;width:100%;margin:10px 0;padding:12px;font:inherit;border-radius:8px'
    result.style.cssText = 'font-size:18px;font-weight:600;font-variant-numeric:tabular-nums'
    document.body.append(label, input, result)
    const update = () => {
      result.textContent = summarize(input.value, host.config.skipSpaces)
    }
    input.addEventListener('input', update)
    host.onChange(update)
    update()
  },
})
