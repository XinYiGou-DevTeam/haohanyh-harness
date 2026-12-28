async function inspectFiles(host, recursive) {
  const totals = new Map()
  let count = 0,
    offset = 0,
    partial = false,
    seen = 0
  outer: do {
    const page = await host.listDir('.', { recursive, offset })
    for (const entry of page.entries) {
      if (++seen > 2500) {
        partial = true
        break outer
      }
      if (entry.type !== 'file') {
        continue
      }
      if (count >= Math.floor(host.config.maxFiles)) {
        partial = true
        break outer
      }
      const name = entry.path.split('/').pop()
      const ext = name.includes('.') ? name.split('.').pop().slice(0, 14).toLowerCase() : '—'
      totals.set(ext, (totals.get(ext) || 0) + 1)
      count++
    }
    offset = page.nextOffset
  } while (offset != null)
  return {
    text: (partial ? '部分统计' : '统计完成') + ' · ' + count + ' 个文件',
    data: { count, partial, rows: [...totals].sort((a, b) => b[1] - a[1]).slice(0, 5) },
    card: { width: 450, height: 240 },
  }
}
function chart(target, result, host) {
  const draw = () => {
    const { count, rows, partial } = result.data
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 420 200')
    svg.style.width = '100%'
    svg.style.maxHeight = '200px'
    function element(tag, attrs, label) {
      const el = document.createElementNS(svg.namespaceURI, tag)
      for (const [key, value] of Object.entries(attrs)) {
        el.setAttribute(key, value)
      }
      el.textContent = label ?? ''
      svg.append(el)
    }
    element(
      'text',
      { x: 8, y: 22, fill: 'currentColor', 'font-size': 18 },
      (host.locale === 'zh' ? '文件类型 · ' : 'Files by type · ') + count + (partial ? ' *' : '')
    )
    rows.forEach(([ext, n], i) => {
      const y = 48 + 31 * i
      element('text', { x: 8, y: y + 7, fill: 'currentColor' }, ext.slice(0, 10))
      element('rect', {
        x: 112,
        y: y - 6,
        width: (n / rows[0][1]) * 240,
        height: 15,
        rx: 5,
        fill: host.theme === 'dark' ? '#7edbc6' : '#137c71',
      })
      element('text', { x: 365, y: y + 7, fill: 'currentColor' }, n)
    })
    target.replaceChildren(svg)
  }
  draw()
  return host.onChange(draw)
}
definePlugin({
  id: 'file-insights',
  name: '文件分析图表',
  version: '1.0.0',
  description: '统计工作区文件类型，显示前五项。星号表示部分统计。',
  permissions: { files: 'read' },
  config: [
    { type: 'number', key: 'maxFiles', label: '最多统计文件数', min: 1, max: 500, default: 200 },
  ],
  tools: [
    {
      name: 'file_insights',
      description: 'Chart workspace file types. Set recursive to include subdirectories.',
      inputSchema: {
        type: 'object',
        properties: { recursive: { type: 'boolean' } },
        additionalProperties: false,
      },
      run: ({ recursive = false }, host) => inspectFiles(host, recursive),
    },
  ],
  renderCard(result, host) {
    chart(document.body, result, host)
  },
  renderPage(host) {
    const button = document.createElement('button'),
      target = document.createElement('div')
    const label = () => {
      button.textContent = host.locale === 'zh' ? '统计工作区' : 'Analyze workspace'
    }
    label()
    host.onChange(label)
    let stop
    button.onclick = async () => {
      try {
        const result = await inspectFiles(host, true)
        stop?.()
        stop = chart(target, result, host)
      } catch (e) {
        target.textContent = e.message
      }
    }
    document.body.append(button, target)
  },
})
