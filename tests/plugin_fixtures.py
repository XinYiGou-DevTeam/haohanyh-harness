"""In-memory inputs for isolated browser tests. These never ship with the app."""
from hashlib import sha256

BASE = 'https://example.com/plugins/'
SCRIPTS = {}


def register(key, name, body):
    source = f"definePlugin({{id: '{key}', name: '{name}', version: '1.0.0', description: 'Fixture',\n" + body + '})'
    SCRIPTS[key] = source
    return dict(id=key, name=name, version='1.0.0', description='Fixture', author='Test',
                source=BASE + key + '.plugin.js', sha256=sha256(source.encode()).hexdigest())


def upload(key):
    return dict(name=key + '.plugin.js', mimeType='text/javascript', buffer=SCRIPTS[key].encode())


PAGE = register('fixture-page', 'Page fixture', """
  config: [{key:'mark', label:'标记', type:'boolean', default:false}],
  tools: [{name:'fixture_echo', description:'Echo',
    inputSchema:{type:'object',properties:{value:{type:'string'}}},
    run({value},h){return h.config.mark ? '*' + value : value}}],
  renderPage(h){
    document.body.innerHTML = '<label>样本<input></label><output></output>'
    const input = document.querySelector('input')
    const update = () => document.querySelector('output').textContent = (h.config.mark ? '*' : '') + input.value
    input.oninput = update
    h.onChange(update)
  }
""")

CARD = register('fixture-card', 'Card fixture', """
  permissions: {files: 'read'},
  config: [{key:'label', label:'标签', type:'text', default:'Ready'}],
  tools: [{name:'fixture_card', description:'Read workspace',
    inputSchema:{type:'object',properties:{recursive:{type:'boolean'}}},
    async run({recursive=false},h){
      const {entries} = await h.listDir('.', {recursive})
      return {text:'ok', data:{paths:entries.map(e=>e.path)}, card:{width:320,height:160}}
    }}],
  renderCard({data},h){
    const node = document.createElement('output')
    node.textContent = data.paths.join(' ')
    const update = () => node.dataset.theme = h.theme
    h.onChange(update)
    update()
    document.body.append(node)
  },
  renderPage(h){document.body.textContent = h.config.label}
""")

PAGING = register('fixture-paging', 'Paging fixture', """
  permissions: {files:'read'},
  tools: [{name:'fixture_pages', description:'Report page boundaries',
    inputSchema:{type:'object',properties:{}},
    async run(_,h){
      const first = await h.listDir('.', {recursive:true})
      const last = first.nextOffset === undefined ? [] : (await h.listDir('.', {offset:first.nextOffset})).entries
      const results = {}
      for (const row of [...first.entries,...last].filter(e => e.type === 'file')) {
        try {
          const page = await h.readFile(row.path)
          results[row.path] = page.next ? (await h.readFile(row.path,page.next)).text.slice(-4) : 'single'
        } catch {results[row.path] = 'denied'}
      }
      return JSON.stringify([first.entries.length,last.length,results])
    }}]
""")

ACCESS = register('fixture-access', 'Access fixture', """
  permissions: {files: 'read-write', network:['https://example.com'], model:true, sendMessage:true},
  config: [
    {key:'title', label:'标题', type:'text', default:'Hello'},
    {key:'level', label:'级别', type:'number', default:1},
    {key:'bold', label:'加粗', type:'boolean', default:false},
    {key:'color', label:'颜色', type:'select', options:['red','blue'], default:'red'}
  ],
  tools: [
    {name:'fixture_ping', description:'Ping', requiresWorkspace:false,
     inputSchema:{type:'object',properties:{}}, run(){return 'pong'}},
    {name:'fixture_write', description:'Write', inputSchema:{type:'object',properties:{content:{type:'string'}}},
     run({content},host){return host.writeFile('fixture.txt', content)}}
  ],
  renderPage(h){
    document.body.innerHTML = '<h2></h2><pre></pre>'
    const heading = document.querySelector('h2'), output = document.querySelector('pre')
    const update = () => {
      const c = h.config
      heading.textContent = [c.title,c.level,h.theme,h.locale].join(' · ')
      heading.style.fontWeight = c.bold ? '700' : '400'
      heading.style.color = c.color
    }
    h.onChange(update)
    update()
    const actions = {
      readFile: () => h.readFile('fixture.txt'), writeFile: () => h.writeFile('fixture.txt','Hello'),
      fetch: () => h.fetch('https://example.com/'), sendMessage: () => h.sendMessage('Hello'),
      complete: () => h.complete({messages:[{role:'user',content:'Hello'}]}),
      save: () => h.storage.set('sample','Hello'), load: () => h.storage.get('sample'),
      resize: () => h.resize(540,400)
    }
    for (const [key,action] of Object.entries(actions)) {
      const b = document.createElement('button')
      b.textContent = key
      b.onclick = async () => {
        try {output.textContent = String(JSON.stringify(await action()))}
        catch {output.textContent = 'denied'}
      }
      document.body.append(b)
    }
  }
""")

CUSTOM = dict(name='Custom source', plugins=[PAGE, CARD, PAGING, ACCESS])
