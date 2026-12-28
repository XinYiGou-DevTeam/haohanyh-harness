"""Exercise the production UI using isolated profiles and mocked provider traffic only."""
import json
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

URL = 'http://127.0.0.1:8091/'
MODEL = 'deepseek-flash'
LONG = 'gateway/' + 'alternate-route-' * 18 + '5-5-discount'
ANSWER = '我是 Claude，由 Anthropic 开发。'
OUT = Path('tmp/runtime-context')


def check(browser, width, locale, theme):
    cn = locale == 'zh-CN'
    desktop = width > 1000
    page = browser.new_page(locale=locale, viewport={'width': width, 'height': 990}, has_touch=width < 768,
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
            elif not cn:
                result['model'] = 'anthropic/claude-sonnet-4.6'
            elif not desktop:
                result['model'] = MODEL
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
    label = '本次调用信息' if cn else 'Request details'
    toggles = button(label)
    panel = page.get_by_role('dialog', name=label, exact=True)

    def check_position(trigger):
        expect(panel).to_be_visible()
        expect(panel).to_have_count(1)
        expect(trigger).to_have_attribute('aria-expanded', 'true')
        assert panel.get_attribute('id') == trigger.get_attribute('aria-controls')
        assert panel.evaluate('''el=>el.scrollWidth<=el.clientWidth+1 &&
            document.documentElement.scrollWidth<=innerWidth''')
        box, icon = panel.bounding_box(), trigger.bounding_box()
        size = page.viewport_size
        assert 7 <= box['x'] <= size['width'] - box['width'] - 7, box
        assert 7 <= box['y'] <= size['height'] - box['height'] - 7, box
        assert box['y'] + box['height'] < icon['y'] or icon['y'] + icon['height'] < box['y']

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
        if cn:
            picker.click()
            page.locator('button[data-pane="effort"]').click()
            page.get_by_role('menuitemradio', name='高', exact=True).click()
        title = '你是什么模型？' if cn else 'What model are you?'
        send(title, 1)
        expect(toggles.first).to_have_attribute('aria-expanded', 'false')
        expect(panel).to_have_count(0)
        OUT.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=OUT / (mode + '-closed.png'), animations='disabled')
        if desktop:
            toggles.first.hover()
            expect(page.get_by_role('tooltip')).to_have_text(label)
            expect(panel).to_have_count(0)
        before = toggles.first.bounding_box()
        if width < 768:
            toggles.first.tap()
        else:
            toggles.first.click()
        check_position(toggles.first)
        expect(panel).to_be_focused()
        expect(panel).to_contain_text('Haohanyh Harness')
        expect(panel.locator('header + div')).to_have_text('OpenAI Chat Completions')
        assert 'Flow Mythos' not in panel.inner_text()
        assert toggles.first.bounding_box() == before
        model_rows = panel.locator('dl').first.locator('dd')
        expect(model_rows.nth(3)).to_have_text('已启用 · 高' if cn else 'Provider default')
        assert model_rows.nth(3).evaluate('el=>el.offsetHeight<=parseFloat(getComputedStyle(el).lineHeight)')
        for index in (0, 1):
            expect(model_rows.nth(index).locator('svg title')).to_have_text('DeepSeek')
            expect(model_rows.nth(index).get_by_role('button')).to_have_count(0)
        if desktop:
            expect(model_rows.nth(2)).to_have_text('未提供')
            expect(model_rows.nth(2).locator('svg, img')).to_have_count(0)
        elif cn:
            expect(model_rows.nth(2).locator('svg title')).to_have_text('DeepSeek')
        else:
            expect(model_rows.nth(2)).to_contain_text('anthropic/claude-sonnet-4.6')
            logo = model_rows.nth(2).locator('img')
            expect(logo).to_be_visible()
            assert logo.evaluate('img=>img.complete && img.naturalWidth>0')
        budget = panel.locator('dl').nth(1).locator('data')
        expect(budget).to_have_text(['32K', '1M', '384K'])
        for index, exact in enumerate([32768, 1048576, 393216]):
            expect(budget.nth(index)).to_have_attribute('title', f'{exact} Token')
            expect(budget.nth(index)).to_have_attribute('value', str(exact))
        expect(panel).to_contain_text(MODEL)
        expect(panel).not_to_contain_text('Private fixture')
        expect(panel).not_to_contain_text('flow-mythos:')
        expect(panel).not_to_contain_text(ANSWER)
        if desktop:
            expect(panel).to_contain_text('不含设备管理权限')
        prompt = requests[0]['messages'][0]['content']
        assert prompt.count('Haohanyh Harness') == 1 and MODEL not in prompt
        data = json.loads(prompt.split('Runtime Context (')[1].split('\n')[1])
        tokens = data['tokens']
        percent = 100 * tokens['estimatedInput'] / tokens['effectiveInput']
        expect(panel.locator('footer')).to_contain_text(f'{round(percent, 1):g}%')
        assert data['workspace']['permission'] == ('full' if desktop else 'ask')
        assert data['workspace']['binding'] == 'none' and 'tools' not in requests[0]
        (OUT / (mode + '.txt')).write_text(prompt, encoding='utf8')
        expect(page.get_by_role('tooltip')).to_have_count(0)
        panel.screenshot(path=OUT / (mode + '-panel.png'), animations='disabled')
        page.screenshot(path=OUT / (mode + '.png'), animations='disabled')
        if width == 360:
            page.set_viewport_size({'width': 320, 'height': 568})
            expect(panel).to_have_css('width', '304px')
            check_position(toggles.first)
            page.set_viewport_size({'width': width, 'height': 990})
            expect(panel).to_have_css('width', '344px')
        button('复制' if cn else 'Copy').last.click()
        page.wait_for_function('expected=>window.copied===expected', arg=ANSWER)
        expect(panel).to_have_count(0)
        toggles.first.press('Enter')
        expect(panel).to_be_focused()
        for toggle in panel.get_by_role('button').all():
            page.keyboard.press('Tab')
            expect(toggle).to_be_focused()
        page.keyboard.press('Tab')
        expect(panel.locator('summary')).to_be_focused()
        page.keyboard.press('Enter')
        expect(panel.locator('details')).to_have_js_property('open', True)
        details = panel.locator('details')
        expect(details).to_contain_text('Haohanyh Harness · Flow Mythos')
        source = details.locator('dt').filter(has_text='思考设置来源' if cn else 'Thinking setting source')
        expect(source.locator('..').locator('dd')).to_contain_text('用户自定义' if cn else 'Recommended')
        expect(panel).to_have_css('scrollbar-width', 'none')
        expect(panel).to_have_css('overflow-y', 'auto')
        if desktop:
            panel.hover()
            page.mouse.wheel(0, 220)
            page.wait_for_function('el=>el.scrollTop>0', arg=panel.element_handle())
            expect(details.locator('dt').first).to_be_in_viewport()
            panel.screenshot(path=OUT / (mode + '-expanded.png'), animations='disabled')
        page.keyboard.press('End')
        expect(panel.locator('footer')).to_be_in_viewport()
        assert panel.evaluate('el=>el.scrollTop>0')
        expect(details).to_contain_text('32K')
        expect(details).to_contain_text('384K')
        expect(details).to_contain_text('588.8K')
        expect(details).to_contain_text('910 / 12')
        assert details.locator('data').evaluate_all('''items=>items.every(el=>
            Number(el.value)<1000 || /[KM]$/.test(el.textContent))''')
        page.keyboard.press('Escape')
        expect(toggles.first).to_be_focused()
        expect(panel).to_have_count(0)
        toggles.first.click()
        expect(panel).to_be_visible()
        toggles.first.click()
        expect(panel).to_have_count(0)
        if desktop:
            picker.click()
            menu = page.get_by_role('menu')
            menu.get_by_role('menuitem').first.click()
            menu.get_by_role('menuitemradio', name='deepseek-pro', exact=True).click()
        send('比较 Claude 和 DeepSeek' if cn else 'Compare Claude and DeepSeek', 2)
        expect(toggles.last).to_have_attribute('aria-expanded', 'false')
        toggles.last.press('Space')
        expect(panel).to_contain_text(LONG)
        expect(model_rows.nth(2).locator('svg')).to_be_visible()
        expect(model_rows.nth(2).locator('svg title')).to_have_count(0)
        long_id = model_rows.nth(2).get_by_role('button', name=LONG, exact=True)
        expect(long_id).to_have_attribute('title', LONG)
        expect(long_id).to_have_attribute('aria-expanded', 'false')
        assert model_rows.nth(2).evaluate('el=>el.scrollWidth<=el.clientWidth+1 && el.offsetHeight===20')
        suffix = long_id.locator('[data-suffix]').get_attribute('data-suffix')
        assert suffix.endswith('discount') and LONG.endswith(suffix)
        assert long_id.evaluate('''button => {
            const name = button.querySelector('[data-suffix] > span')
            return name.scrollWidth > name.clientWidth && name.clientWidth >= button.clientWidth/2 - 1 &&
                getComputedStyle(name).textOverflow === 'ellipsis'
        }''')
        check_position(toggles.last)
        if width < 768:
            long_id.tap()
        else:
            page.keyboard.press('Tab')
            expect(long_id).to_be_focused()
            page.keyboard.press('Enter')
        expect(long_id).to_have_attribute('aria-expanded', 'true')
        expect(long_id).to_have_text(LONG, use_inner_text=True)
        assert long_id.evaluate('el=>el.scrollWidth<=el.clientWidth+1 && el.offsetHeight>30')
        check_position(toggles.last)
        if width < 768:
            long_id.tap()
        else:
            page.keyboard.press('Space')
        expect(long_id).to_have_attribute('aria-expanded', 'false')
        assert long_id.evaluate('el=>el.offsetHeight===20')
        panel.locator('summary').last.click()
        expect(panel).to_contain_text('910 / 12')
        check_position(toggles.last)
        panel.evaluate('el=>el.scrollTop=el.scrollHeight')
        assert panel.evaluate('el=>el.scrollTop>0')
        check_position(toggles.last)
        page.keyboard.press('Escape')
        expect(panel).to_have_count(0)
        assert 'runtimeDetails' not in str(requests[1]) and 'Private fixture' not in str(requests[1])
        assert str(requests[1]).count('Haohanyh Harness') == 1
        if desktop:
            assert requests[1]['model'] == 'deepseek-pro'
            page.reload()
            page.locator('#chat-sider').get_by_text(title, exact=True).first.click()
            expect(toggles).to_have_count(2)
            expect(toggles.first).to_have_attribute('aria-expanded', 'false')
            toggles.first.click()
            expect(panel).to_contain_text(MODEL)
            expect(panel).not_to_contain_text('deepseek-pro')
            page.keyboard.press('Escape')
            expect(toggles.last).to_have_attribute('aria-expanded', 'false')
            toggles.last.click()
            expect(panel).to_contain_text('deepseek-pro')
            expect(panel).to_contain_text(LONG)
            page.keyboard.press('Escape')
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
            expect(toggles.last).to_have_attribute('aria-expanded', 'false')
            expect(page.get_by_text('选择范围', exact=True)).to_be_visible()
            page.keyboard.press('Escape')
            toggles.last.click()
            check_position(toggles.last)
            assert panel.bounding_box()['y'] < toggles.last.bounding_box()['y']
            expect(panel).to_contain_text('fixture-project')
            expect(panel).to_contain_text('未提供')
            expect(panel).not_to_contain_text('listing-model')
            expect(panel).to_contain_text('不含设备管理权限')
            assert 'flow-mythos:clarify' not in page.locator('body').inner_text()
            panel.locator('summary').last.click()
            assert 'README.md' in str(requests[3]['messages'])
            for req in requests[2:]:
                section = json.loads(req['messages'][0]['content'].split('Runtime Context (')[1].split('\n')[1])
                w = section['workspace']
                assert w['access'] == 'enabled' and w['permission'] == 'full' and w['confirm'] == []
                names = [tool['function']['name'] for tool in req['tools']]
                assert sorted(names) == sorted(w['readTools'] + w['writeTools'])
                for name in names:
                    expect(panel).to_contain_text(name)
            (OUT / 'workspace.txt').write_text(requests[-1]['messages'][0]['content'], encoding='utf8')
            panel.screenshot(path=OUT / 'workspace.png', animations='disabled')
            page.keyboard.press('Escape')
            toggles.first.click()
            expect(panel).not_to_contain_text('fixture-project')
            expect(panel).to_contain_text(MODEL)
        assert len(requests) == (4 if desktop else 2) and not errors, errors
        print('PASS', mode, 'model logos, token labels, popover, keyboard, copy, wrapping, request count')
    except Exception:
        print(mode, errors, page.locator('body').inner_text()[-1100:])
        raise
    finally:
        page.close()


def check_session_colors(browser):
    page = browser.new_page(locale='zh-CN', color_scheme='light', service_workers='block')
    api = URL + '_hm/fixture/v1/'
    pending = {}
    models = ['deepseek-v4.1-flash', 'claude-sonnet-4.6', 'gpt-5']

    def fixture(route):
        url = route.request.url
        if url == URL or url.startswith(URL + 'static/'):
            route.continue_()
        elif url == URL + '_hm/profiles':
            route.fulfill(json=[{'id': 'fixture', 'name': 'Mock', 'protocol': 'openai',
                                 'baseUrl': 'https://api.openai.com/v1'}],
                          headers={'X-Profile-Revisions': '{"fixture":"test"}'})
        elif url == api + 'models':
            route.fulfill(json={'data': [{'id': model} for model in models]})
        elif url == api + 'chat/completions':
            pending[route.request.post_data_json['model']] = route
        else:
            route.abort()

    def send(model):
        picker = page.locator('button[class*=modelPicker]').first
        if model not in picker.inner_text():
            picker.click()
            page.locator('button[data-pane=model]').click()
            page.get_by_role('menuitemradio', name=model, exact=True).click()
        editor = page.locator('#chat-input')
        editor.fill(model)
        with page.expect_request(api + 'chat/completions'):
            editor.press('Enter')

    def finish(model):
        pending.pop(model).fulfill(content_type='text/event-stream',
                                   body='data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n')

    page.route('**/*', fixture)
    page.set_default_timeout(5000)
    page.goto(URL)
    sidebar = page.locator('#chat-sider')
    blue, orange = 'rgb(77, 107, 254)', 'rgb(217, 119, 87)'
    first, second = [sidebar.get_by_role('button', name=m, exact=True) for m in models[:2]]
    spinner, check = '[data-state=generating] path', '[data-state=done] path'
    try:
        send(models[0])
        expect(first.locator(spinner)).to_have_css('stroke', blue)
        sidebar.get_by_role('button', name='开启新对话', exact=True).click()
        send(models[1])
        expect(second.locator(spinner)).to_have_css('stroke', orange)
        expect(first.locator(spinner)).to_have_css('stroke', blue)
        badge = page.locator('[data-activity=generating]').first
        assert badge.evaluate("e => getComputedStyle(e, '::after').borderTopColor") == blue
        finish(models[0])
        expect(first.locator(check)).to_have_css('stroke', blue)
        expect(first.locator('[data-state=unread]')).to_have_css('color', 'rgb(57, 100, 254)')
        expect(second.locator(spinner)).to_have_css('stroke', orange)
        finish(models[1])
        expect(second.locator(check)).to_have_css('stroke', orange)
        expect(second.locator('[data-model] svg path').first).to_have_css('fill', orange)
        send(models[2])
        expect(second.locator(spinner)).to_have_css('stroke', 'rgb(15, 17, 21)')
        page.emulate_media(color_scheme='dark')
        expect(second.locator(spinner)).to_have_css('stroke', 'rgb(249, 250, 251)')
        finish(models[2])
        expect(second.locator(check)).to_have_css('stroke', 'rgb(249, 250, 251)')
        expect(second.locator('[data-model]').first).to_be_visible()
        expect(second.locator('[data-model]').first).to_have_attribute('data-model', models[2])
        print('PASS per-session spinner and check colors, unread, model switch and theme changes')
    finally:
        page.close()


def check_gateway_models(browser, configured):
    requested = 'anthropic/claude-sonnet-5-5-discount'
    returned = 'claude-sonnet-5-5-discount'
    page = browser.new_page(locale='zh-CN', color_scheme='dark', service_workers='block',
                            viewport={'width': 1340, 'height': 960}, reduced_motion='reduce')
    page.set_default_timeout(6000)
    sent = []

    def fixture(route):
        req = route.request
        if req.url == URL or req.url.startswith(URL + 'static/'):
            route.continue_()
        elif req.url == URL + '_hm/profiles':
            route.fulfill(json=[{'id': 'fixture', 'name': 'Fixture', 'protocol': 'responses'}],
                          headers={'X-Profile-Revisions': '{"fixture":"test"}'})
        elif req.url == URL + '_hm/fixture/v1/models':
            route.fulfill(json={'data': [{'id': requested, 'display_name': configured}]})
        elif req.url == URL + '_hm/fixture/v1/responses':
            sent.append(req.post_data_json['model'])
            output = [{'type': 'message', 'content': [{'type': 'output_text', 'text': ANSWER}]}]
            event = {'type': 'response.completed', 'response': {'model': returned, 'output': output}}
            route.fulfill(content_type='text/event-stream', body='data: ' + json.dumps(event) + '\n\ndata: [DONE]\n\n')
        else:
            route.abort()

    page.route('**/*', fixture)
    try:
        page.goto(URL)
        page.locator('button[class*=modelPicker]').first.wait_for()
        page.locator('#chat-input').fill('你好')
        page.locator('#chat-input').press('Enter')
        page.get_by_role('button', name='本次调用信息', exact=True).click()
        panel = page.get_by_role('dialog', name='本次调用信息')
        rows = panel.locator('dl').first.locator('dd')
        long_alias = len(configured) > 40
        case = 'long-alias' if long_alias else 'claude'
        for width in (1340, 320):
            page.set_viewport_size({'width': width, 'height': 960})
            expect(panel).to_have_css('width', '350px' if width == 1340 else '304px')
            panel.screenshot(path=OUT / f'{case}-compact-{width}.png', animations='disabled')
            for index, value in enumerate((configured, requested, returned)):
                row = rows.nth(index)
                expect(row).to_contain_text(value)
                expect(row.locator('svg, img')).to_be_visible()
                assert row.evaluate('el=>el.scrollWidth<=el.clientWidth+1 && el.offsetHeight===20')
            expect(rows.first.get_by_role('button')).to_have_count(1 if long_alias else 0)
            request = rows.nth(1).get_by_role('button', name=requested, exact=True)
            request.click()
            expect(request).to_have_text(requested, use_inner_text=True)
            assert request.evaluate('el=>el.offsetHeight>20 && el.scrollWidth<=el.clientWidth+1')
            assert rows.first.evaluate('el=>el.offsetHeight===20')
            request.click()
            expect(request).to_have_attribute('aria-expanded', 'false')
            assert panel.evaluate('el=>el.scrollWidth===el.clientWidth')
        assert sent == [requested]
        print('PASS', case, 'gateway display name, request and response IDs at desktop and 320px')
    finally:
        page.close()


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome', headless=True)
        check_session_colors(browser)
        for size, language, scheme in [(1340, 'zh-CN', 'dark'), (768, 'en-US', 'dark'),
                                        (390, 'zh-CN', 'light'), (360, 'en-US', 'light')]:
            check(browser, size, language, scheme)
        check_gateway_models(browser, 'Claude Sonnet 5.5 Discount')
        check_gateway_models(browser, 'Claude Sonnet 5.5 Discount ' + '聚合平台自定义路由' * 8 + ' 2026.12')
        browser.close()
