definePlugin({
  id: 'plugin-demo',
  name: '插件实验室',
  version: '1.0.0',
  description: '用按钮逐项测试授权能力，或直接计算两数之和。',
  permissions: {
    files: 'read-write',
    network: ['https://example.com'],
    model: true,
    sendMessage: true,
  },
  config: [
    { key: 'label', type: 'text', default: 'Hello', label: '问候语' },
    { key: 'scale', type: 'number', min: 1, max: 10, default: 1, label: '倍数' },
    { key: 'bold', type: 'boolean', default: false, label: '加粗' },
    {
      key: 'color',
      type: 'select',
      default: 'teal',
      options: ['teal', 'orange', 'blue'],
      label: '颜色',
    },
  ],
  tools: [
    {
      name: 'demo_add',
      description: 'Add two numbers.',
      requiresWorkspace: false,
      inputSchema: {
        type: 'object',
        properties: { a: { type: 'number' }, b: { type: 'number' } },
        required: ['a', 'b'],
        additionalProperties: false,
      },
      run: ({ a, b }) => String(a + b),
    },
    {
      name: 'demo_write',
      description: 'Write user-requested text to plugin-demo.txt.',
      inputSchema: {
        type: 'object',
        properties: { content: { type: 'string' } },
        required: ['content'],
      },
      run: ({ content }, host) => host.writeFile('plugin-demo.txt', content),
    },
  ],
  renderPage(host) {
    const heading = document.createElement('h2'),
      input = document.createElement('textarea'),
      result = document.createElement('pre')
    input.value = 'Hello'
    input.style.width = '100%'
    result.style.whiteSpace = 'pre-wrap'
    function update() {
      const c = host.config
      heading.textContent = [c.label, c.scale, host.theme, host.locale].join(' · ')
      heading.style.color = c.color
      heading.style.fontWeight = c.bold ? 'bold' : 'normal'
    }
    update()
    host.onChange(update)
    document.body.append(heading, input)
    for (const [label, action] of Object.entries({
      listDir: () => host.listDir('.'),
      readFile: () => host.readFile('plugin-demo.txt'),
      writeFile: () => host.writeFile('plugin-demo.txt', input.value),
      editFile: () => host.editFile('plugin-demo.txt', 'Hello', input.value),
      fetch: () => host.fetch('https://example.com/'),
      complete: () => host.complete({ messages: [{ role: 'user', content: input.value }] }),
      save: () => host.storage.set('note', input.value),
      load: () => host.storage.get('note'),
      resize: () => host.resize(540, 400),
      sendMessage: () => host.sendMessage(input.value),
    })) {
      const button = document.createElement('button')
      button.style.cssText = 'padding:8px;margin:4px;border-radius:8px;cursor:pointer'
      button.textContent = label
      button.onclick = async () => {
        try {
          result.textContent = JSON.stringify(await action())
        } catch (e) {
          result.textContent = e.message
        }
      }
      document.body.append(button)
    }
    document.body.append(result)
  },
})
