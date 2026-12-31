"""Real production UI with synthetic streams, fixtures and isolated OPFS."""
import json
import os
from pathlib import Path

from playwright.sync_api import sync_playwright, expect
from plugin_fixtures import BASE, CUSTOM, SCRIPTS, upload

URL = 'http://127.0.0.1:8091/'
REPO = Path(os.environ.get('ENHANCE_MARKET', Path(__file__).resolve().parents[2] / 'haohanyh-community-market')).resolve()
MARKET = 'https://raw.githubusercontent.com/XinYiGou-DevTeam/haohanyh-community-market/main/'


def setup(browser, locale='zh-CN'):
    p = browser.new_context(locale=locale, viewport={'width':1320,'height':980}, service_workers='block').new_page()
    p.set_default_timeout(6000)
    errors, posts, network = [], [], []
    p.on('pageerror', lambda e: errors.append(str(e)))
    def mock(route):
        req = route.request
        url = req.url
        if url == URL or url.startswith(URL+'static/'):
            route.continue_()
        elif url == URL+'_hm/profiles':
            route.fulfill(json=[dict(id='fixture', name='Fixture', protocol='openai', baseUrl='https://api.deepseek.com/v1')], headers={'X-Profile-Revisions':'{"fixture":"test"}'})
        elif url == URL+'_hm/fixture/v1/models':
            route.fulfill(json={'data':[{'id':'deepseek-flash'}]})
        elif url.startswith(MARKET):
            network.append(url)
            path = (REPO / url[len(MARKET):]).resolve()
            assert path.is_relative_to(REPO)
            route.fulfill(body=path.read_bytes(), headers={'Access-Control-Allow-Origin':'*'})
        elif url.startswith(BASE) or url == 'https://example.com/':
            network.append(url)
            if url == BASE + 'index.json':
                route.fulfill(json=CUSTOM, headers={'Access-Control-Allow-Origin':'*'})
            else:
                body = SCRIPTS[url[len(BASE):].removesuffix('.plugin.js')] if url.startswith(BASE) else 'fixture-network'
                route.fulfill(body=body, headers={'Access-Control-Allow-Origin':'*'})
        elif url == URL+'_hm/fixture/v1/chat/completions':
            post = req.post_data_json
            posts.append(post)
            tail = post['messages'][-1]
            content = tail['content']
            commands = {
                'ping': [('fixture_ping', {})],
                'pages': [('fixture_pages', {})],
                'cards': [('fixture_card', {}), ('fixture_card', {'recursive':True})],
                'write': [('fixture_write', {'content':'approved'})],
                'echo': [('fixture_echo', {'value': 'sample'})],
            }
            if tail['role']=='user' and content in commands:
                calls=[dict(index=i,id='call'+str(i),type='function',function=dict(name=name,arguments=json.dumps(args))) for i,(name,args) in enumerate(commands[content])]
                choice = dict(delta={'tool_calls':calls},finish_reason='tool_calls')
            else:
                choice = dict(delta={'content':'fixture-answer'},finish_reason='stop')
            route.fulfill(content_type='text/event-stream',body='data: '+json.dumps({'choices':[choice]})+'\n\ndata: [DONE]\n\n')
        else:
            errors.append(url.split('?')[0]);route.abort()
    p.route('**/*',mock)
    p.goto(URL);p.locator('#chat-input').wait_for()
    return p,posts,network,errors


def button(p,name):
    role = 'switch' if name in ('停用插件', '启用插件') else 'button'
    return p.get_by_role(role, name=name, exact=True)


def manager(p):
    button(p,'插件').click()
    expect(p.get_by_role('heading', name='插件', exact=True)).to_be_visible()


def install(p,source):
    button(p,'添加插件').click()
    if isinstance(source, (Path, dict)):
        p.locator('header input[accept=".js"]').set_input_files(source)
    else:
        p.get_by_label('插件脚本直链').fill(source);button(p.get_by_role('dialog', name='添加插件'),'检查插件').click()
    button(p,'确认安装').click()
    expect(p.get_by_role('dialog')).to_have_count(0)


def check(browser):
    p,posts,network,errors=setup(browser)
    editor=p.locator('#chat-input')
    def click(name):button(p,name).last.click()
    def send(text):
        answers=p.locator('.ds-assistant-message-main-content')
        count=answers.count();editor.fill(text);click('发送')
        if text!='write':expect(answers).to_have_count(count+1,timeout=12000)
    def esc():p.keyboard.press('Escape')
    try:
        expect(p.locator('iframe')).to_have_count(0)
        manager(p);click('添加插件')
        p.locator('header input[accept=".js"]').set_input_files(upload('fixture-access'))
        click('取消');click('已安装');expect(p.locator('[data-plugin-view]').locator('article')).to_have_count(0)
        install(p,upload('fixture-access'))
        install(p,BASE+'fixture-paging.plugin.js')
        click('管理来源');p.get_by_label('插件索引地址').fill(BASE+'index.json');click('加载索引')
        expect(p.get_by_role('article')).to_have_count(4)
        expect(button(p,'检查插件')).to_have_count(2)
        expect(button(p,'详情')).to_have_count(2)
        assert network==[BASE+'fixture-paging.plugin.js',BASE+'index.json']
        button(p.get_by_role('article').filter(has_text='Card fixture'),'检查插件').click();click('确认安装');expect(p.get_by_role('dialog')).to_have_count(0)
        esc();expect(p.locator('iframe')).to_have_count(0)
        print('link, file, cancel, index OK')
        click('Access fixture');frame=p.frame_locator('iframe[title="fixture-access"]')
        expect(frame.locator('h2')).to_contain_text('Hello');frame.get_by_text('readFile').click();expect(frame.locator('pre')).not_to_be_empty()
        click('返回对话');send('ping')
        assert [t['function']['name'] for t in posts[0]['tools']]==['fixture_ping']
        assert posts[1]['messages'][-1]['content']=='pong'
        assert 'fixture-access' not in str(posts) and 'fixture_ping' in posts[0]['messages'][0]['content']
        click('本次调用信息');panel=p.get_by_role('dialog',name='本次调用信息')
        expect(panel).to_contain_text('fixture_ping');expect(panel).not_to_contain_text('fixture_pages');esc()
        print('pure tool and Request details OK')
        editor.fill('draft');click('Access fixture')
        fetch=frame.get_by_role('button',name='fetch',exact=True)
        fetch.hover()
        with p.expect_request('https://example.com/'):fetch.click()
        expect(frame.locator('pre')).to_contain_text('fixture-network')
        frame.get_by_text('save').click();frame.get_by_text('load').click();expect(frame.locator('pre')).to_contain_text('Hello')
        frame.get_by_text('complete').click();expect(button(p,'拒绝')).to_be_focused();p.keyboard.press('Tab');expect(button(p,'确认允许')).to_be_focused();p.keyboard.press('Enter')
        expect(frame.locator('pre')).to_contain_text('fixture-answer');assert 'tools' not in posts[-1] and len(posts[-1]['messages'])==1
        frame.get_by_text('sendMessage').click();expect(button(p,'拒绝')).to_be_focused();click('确认允许');expect(p.get_by_role('dialog')).to_have_count(0)
        click('返回对话');expect(editor).to_have_text('draft\nHello');assert len(posts)==3
        click('发送');expect(p.locator('.ds-assistant-message-main-content')).to_have_count(2)
        assert posts[-1]['messages'][-1]['content']=='draft\nHello'
        p.evaluate('''() => {window.showDirectoryPicker=async()=>{
          const fs=await navigator.storage.getDirectory(); const dir=window.dir=await fs.getDirectoryHandle('demo-folder',{create:true});
          const folder=await dir.getDirectoryHandle('src',{create:true});
          for(const [parent,key,v] of [[dir,'test.txt','😀'.repeat(15000)+'\\nlast'],[dir,'binary',new Uint8Array([0,1])],[dir,'.ENV','protected'],[folder,'note.md','hi\\n']]){
            const writer=await (await parent.getFileHandle(key,{create:true})).createWritable();await writer.write(v);await writer.close()
          }return dir}}''')
        button(p.locator('#chat-sider'),'打开文件夹').click();expect(button(p.locator('main'),'demo-folder')).to_be_visible();esc()
        send('pages')
        first, last, files = json.loads(posts[-1]['messages'][-1]['content'])
        assert (first, last) == (4, 0)
        assert files == {'test.txt':'last','binary':'denied','src/note.md':'single'}, files
        send('write');click('拒绝');expect(p.locator('.ds-assistant-message-main-content')).to_have_count(4)
        assert not p.evaluate("async()=>!!await dir.getFileHandle('fixture.txt').catch(()=>null)")
        click('Access fixture');frame.get_by_text('writeFile').press('Enter')
        prompt=p.get_by_role('dialog',name='Access fixture')
        expect(prompt).to_contain_text('fixture.txt');button(prompt,'拒绝').press('Enter')
        expect(p.get_by_role('dialog')).to_have_count(0);expect(frame.locator('pre')).not_to_be_empty()
        assert not p.evaluate("async()=>!!await dir.getFileHandle('fixture.txt').catch(()=>null)")
        frame.get_by_text('writeFile').press('Enter');button(prompt,'允许修改').press('Enter');expect(frame.locator('pre')).to_contain_text('fixture.txt');click('返回对话')
        assert p.evaluate("async()=>await (await (await dir.getFileHandle('fixture.txt')).getFile()).text()")=='Hello'
        send('write');click('允许修改');expect(p.locator('.ds-assistant-message-main-content')).to_have_count(5)
        read="async()=>await (await (await dir.getFileHandle('fixture.txt')).getFile()).text()"
        assert p.evaluate(read)=='approved'
        button(p.locator('main'),'权限').click();p.get_by_role('option',name='完全权限',exact=True).click()
        p.get_by_role('dialog',name='确认启用完全权限？').get_by_role('checkbox').check();click('启用完全权限')
        click('Access fixture');frame.get_by_text('writeFile').press('Enter');expect(frame.locator('pre')).to_contain_text('fixture.txt');click('返回对话');assert p.evaluate(read)=='Hello'
        send('write');expect(p.locator('.ds-assistant-message-main-content')).to_have_count(6);assert p.evaluate(read)=='approved'
        send('cards');cards=p.locator('iframe[title="fixture-card"]');expect(cards).to_have_count(2)
        for i in range(2):expect(cards.nth(i).content_frame.locator('output')).to_be_visible()
        paths=[cards.nth(i).content_frame.locator('output').text_content().split() for i in range(2)]
        assert sorted(map(len, paths)) == [4, 5] and sum('src/note.md' in group for group in paths) == 1, paths
        assert 'paths' not in posts[-1]['messages'][-1]['content']
        p.set_viewport_size({'width':1250,'height':430})
        cards.last.evaluate('''e=>{for(let n=e.parentElement;n;n=n.parentElement){if(n.scrollHeight>n.clientHeight && /auto|scroll/.test(getComputedStyle(n).overflowY)){window.scroller=n;n.scrollTop=0;return}}}''')
        expect(cards).to_have_count(0)
        p.set_viewport_size({'width':1320,'height':980});p.evaluate('scroller.scrollTop=scroller.scrollHeight');expect(cards).to_have_count(2)
        click('Card fixture');expect(cards).to_have_count(1)
        expect(cards.first.content_frame.get_by_text('Ready')).to_be_visible();click('返回对话');expect(cards).to_have_count(2)
        p.emulate_media(color_scheme='dark');expect(cards.first.content_frame.locator('output')).to_have_attribute('data-theme','dark')
        manager(p);button(p.get_by_role('article').filter(has_text='Card fixture'),'停用插件').click()
        expect(button(p,'停用插件')).to_have_count(2)
        for remaining in [1,0]:
            button(p,'停用插件').first.click();expect(button(p,'停用插件')).to_have_count(remaining)
        esc()
        expect(cards).to_have_count(0);expect(p.get_by_text('仅显示历史结果',exact=False)).to_have_count(2)
        send('disabled')
        assert {tool['function']['name'] for tool in posts[-1]['tools']}=={'list_dir','read_file','write_file','edit_file'}
        assert 'plugins' not in posts[-1]['messages'][0]['content'] and 'Plugin grants' not in posts[-1]['messages'][0]['content']
        expect(p.locator('iframe')).to_have_count(0)
        manager(p);chart=p.get_by_role('article').filter(has_text='Card fixture');button(chart,'配置').click();button(chart,'卸载').click();click('卸载');expect(p.get_by_role('dialog')).to_have_count(0);esc()
        p.reload();button(p.locator('#chat-sider'),'ping').click();expect(p.get_by_text('仅显示历史结果',exact=False)).to_have_count(2)
        expect(p.locator('iframe')).to_have_count(0)
        assert not errors,errors
        print('OPFS, nested confirmation, model, draft, cards, theme OK')
    except Exception:
        print(p.locator('body').inner_text()[-750:],errors, 'posts',len(posts));raise
    finally:p.context.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',headless=True)
        check(browser);browser.close()
