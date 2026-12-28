"""Exercise the production UI using isolated profiles and mocked provider traffic only."""
import json
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

URL = 'http://127.0.0.1:8091/'
MODEL = 'deepseek-flash'
LONG = 'gateway/' + 'alternate-route-' * 18
ANSWER = '我是 Claude，由 Anthropic 开发。'
OUT = Path('tmp/runtime-context')


def check(browser, width, locale, theme):
    cn = locale == 'zh-CN'
    desktop = width > 1000
    page = browser.new_page(locale=locale, viewport={'width': width, 'height': 990},
                            color_scheme=theme, reduced_motion='reduce', service_workers='block')
    page.set_default_timeout(6000)
    page.add_init_script("localStorage.setItem('haohanyh-harness:theme-preference','" + theme + "');" +
                         "Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>window.copied=text}})")
    errors, requests = [], []
    page.on('pageerror', lambda err: errors.append(str(err)))

    def fixture(route):
        req = route.request
        if req.url == URL or req.url.startswith(URL + 'static/'):
            route.continue_()
        elif req.url == URL + '_hm/profiles':
            route.fulfill(json=[{'id': 'fixture', 'name': 'Private fixture', 'protocol': 'openai',
                                 'baseUrl': 'https://api.deepseek.com/v1'}],
                          headers={'X-Profile-Revisions': '{"fixture":"test"}'})
        elif req.url == URL + '_hm/fixture/v1/models':
            route.fulfill(json={'data': [{'id': MODEL}, {'id': 'deepseek-pro'}]})
        elif req.url == URL + '_hm/fixture/v1/chat/completions' and req.method == 'POST':
            requests.append(req.post_data_json)
            result = {'choices': [{'delta': {'content': ANSWER}, 'finish_reason': 'stop'}],
                      'usage': {'prompt_tokens': 910, 'completion_tokens': 12}}
            if len(requests) > 1:
                result['model'] = LONG
            if len(requests) == 3:
                call = {'index': 0, 'id': 'list', 'type': 'function',
                        'function': {'name': 'list_dir', 'arguments': '{"path":"."}'}}
                result = {'model': 'listing-model', 'choices': [
                    {'delta': {'tool_calls': [call]}, 'finish_reason': 'tool_calls'}]}
            elif len(requests) == 4:
                result = {'choices': [{'delta': {'content': '请确认文档范围。\n' +
                           '<!-- flow-mythos:clarify {"title":"选择范围","steps":[{"question":"要看哪些？","options":["全部","README"]}]} -->'},
                           'finish_reason': 'stop'}]}
            route.fulfill(content_type='text/event-stream', body='data: ' + json.dumps(result) + '\n\ndata: [DONE]\n\n')
        else:
            errors.append(req.url)
            route.abort()

    page.route('**/*', fixture)
    button = lambda name: page.get_by_role('button', name=name, exact=True)
    editor = page.locator('#chat-input')
    label = 'Haohanyh Harness · ' + ('本次调用信息' if cn else 'Request details')
    toggles = page.locator('summary').filter(has_text=label)
    cards = toggles.locator('..')
    mode = f'{locale}-{width}-{theme}'

    def send(question, number):
        editor.fill(question)
        button('发送' if cn else 'Send').last.click()
        expect(toggles).to_have_count(number)
        expect(page.locator('.ds-assistant-message-main-content').last).to_have_text(ANSWER)
        assert len(requests) == number

    try:
        page.goto(URL)
        editor.wait_for()
        picker = page.locator('button[class*=modelPicker]').first
        picker.wait_for()
        if desktop:
            button('权限').click()
            page.get_by_role('option', name='完全权限', exact=True).click()
            dialog = page.get_by_role('dialog', name='确认启用完全权限？')
            dialog.get_by_role('checkbox').check()
            button('启用完全权限').click()
        title = '你是什么模型？' if cn else 'What model are you?'
        send(title, 1)
        expect(cards.first).to_have_js_property('open', False)
        toggles.first.click()
        expect(cards.first).to_have_js_property('open', True)
        expect(cards.first).to_contain_text('未提供' if cn else 'Not provided')
        expect(cards.first).to_contain_text(MODEL)
        expect(cards.first).not_to_contain_text('Private fixture')
        expect(cards.first).not_to_contain_text('flow-mythos:')
        expect(cards.first).not_to_contain_text('Claude')
        if desktop:
            expect(cards.first).to_contain_text('不含设备管理权限')
        prompt = requests[0]['messages'][0]['content']
        assert prompt.count('Haohanyh Harness') == 1 and MODEL not in prompt
        data = json.loads(prompt.split('Runtime Context (')[1].split('\n')[1])
        assert data['workspace']['permission'] == ('full' if desktop else 'ask')
        assert data['workspace']['binding'] == 'none' and 'tools' not in requests[0]
        OUT.mkdir(parents=True, exist_ok=True)
        (OUT / (mode + '.txt')).write_text(prompt, encoding='utf8')
        cards.first.evaluate("el=>el.scrollIntoView({block:'center'})")
        page.wait_for_timeout(250)
        page.screenshot(path=OUT / (mode + '.png'), animations='disabled')
        button('复制' if cn else 'Copy').last.click()
        page.wait_for_function('expected=>window.copied===expected', arg=ANSWER)
        toggles.first.press('Enter')
        expect(cards.first).to_have_js_property('open', False)
        if desktop:
            picker.click()
            menu = page.get_by_role('menu')
            menu.get_by_role('menuitem').first.click()
            menu.get_by_role('menuitemradio', name='deepseek-pro', exact=True).click()
        send('比较 Claude 和 DeepSeek' if cn else 'Compare Claude and DeepSeek', 2)
        expect(cards.last).to_have_js_property('open', False)
        toggles.last.press('Space')
        expect(cards.last).to_contain_text(LONG)
        cards.last.locator('summary').last.click()
        expect(cards.last).to_contain_text('910 / 12')
        assert cards.last.evaluate('el=>el.scrollWidth<=el.clientWidth+1 && document.documentElement.scrollWidth<=innerWidth')
        assert 'runtimeDetails' not in str(requests[1]) and 'Private fixture' not in str(requests[1])
        assert str(requests[1]).count('Haohanyh Harness') == 1
        if desktop:
            assert requests[1]['model'] == 'deepseek-pro'
            page.reload()
            page.locator('#chat-sider').get_by_text(title, exact=True).first.click()
            expect(toggles).to_have_count(2)
            expect(cards.first).to_have_js_property('open', False)
            toggles.first.click()
            expect(cards.first).to_contain_text(MODEL)
            expect(cards.first).not_to_contain_text('deepseek-pro')
            expect(cards.last).to_have_js_property('open', False)
            toggles.last.click()
            expect(cards.last).to_contain_text('deepseek-pro')
            expect(cards.last).to_contain_text(LONG)
            picker.click()
            menu.get_by_role('menuitem').first.click()
            menu.get_by_role('menuitemradio', name=MODEL, exact=True).click()
            # Bind only a disposable OPFS directory, with no native picker or host file access.
            page.evaluate('''() => {
              window.showDirectoryPicker = async () => {
                const root = await navigator.storage.getDirectory()
                const folder = await root.getDirectoryHandle('fixture-project', {create:true})
                await folder.getFileHandle('README.md', {create:true})
                return folder
              }
            }''')
            page.locator('#chat-sider').get_by_role('button', name='打开文件夹', exact=True).click()
            expect(page.locator('main').get_by_role('button', name='fixture-project', exact=True)).to_be_visible()
            page.keyboard.press('Escape')
            editor.fill('你有哪些工具？帮我看看项目。')
            button('发送').last.click()
            expect(toggles).to_have_count(3)
            expect(cards.last).to_have_js_property('open', False)
            expect(page.get_by_text('选择范围', exact=True)).to_be_visible()
            page.keyboard.press('Escape')
            toggles.last.click()
            expect(cards.last).to_have_js_property('open', True)
            expect(cards.last).to_contain_text('fixture-project')
            expect(cards.last).to_contain_text('未提供')
            expect(cards.last).not_to_contain_text('listing-model')
            expect(cards.last).to_contain_text('不含设备管理权限')
            assert 'flow-mythos:clarify' not in page.locator('body').inner_text()
            cards.last.locator('summary').last.click()
            assert 'README.md' in str(requests[3]['messages'])
            for req in requests[2:]:
                section = json.loads(req['messages'][0]['content'].split('Runtime Context (')[1].split('\n')[1])
                w = section['workspace']
                assert w['access'] == 'enabled' and w['permission'] == 'full' and w['confirm'] == []
                names = [tool['function']['name'] for tool in req['tools']]
                assert sorted(names) == sorted(w['readTools'] + w['writeTools'])
                for name in names:
                    expect(cards.last).to_contain_text(name)
            expect(cards.first).not_to_contain_text('fixture-project')
            (OUT / 'workspace.txt').write_text(requests[-1]['messages'][0]['content'], encoding='utf8')
            cards.last.screenshot(path=OUT / 'workspace.png', animations='disabled')
        assert len(requests) == (4 if desktop else 2) and not errors, errors
        print('PASS', mode, 'collapsed by default, manual disclosure, copy, wrapping, request count')
    except Exception:
        print(mode, errors, page.locator('body').inner_text()[-1100:])
        raise
    finally:
        page.close()


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome', headless=True)
        for size, language, scheme in [(1340, 'zh-CN', 'dark'), (768, 'en-US', 'dark'),
                                        (390, 'zh-CN', 'light'), (360, 'en-US', 'light')]:
            check(browser, size, language, scheme)
        browser.close()
