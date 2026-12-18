"""Run after pnpm build. Test the composer against a simulated catalog and chat stream."""
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright
from model_selection_browser import Static


def check(browser, url):
    page = browser.new_page(locale='zh-CN', color_scheme='dark', reduced_motion='reduce',
                            viewport={'width': 1280, 'height': 800})
    page.set_default_timeout(4000)
    errors, requests = [], []
    page.on('pageerror', lambda error: errors.append(str(error)))
    api = url + '/_hm/fixture/v1/'
    model = 'deepseek-v4.1-flash-1017'
    long_id = 'gpt-' + 'long-model-id-' * 10
    catalog = [
        {'id': model},
        {'id': 'gpt-5', 'reasoning_efforts': ['low', 'high']},
        {'id': 'gpt-4o'},
        {'id': 'glm-5.3-n', 'display_name': '智谱测试'},
        {'id': 'qwen-3', 'capabilities': {'thinking_protocol': 'qwen-toggle'}},
        {'id': 'gpt-image-2.6'},
        {'id': long_id},
        *[{'id': f'kimi-{i}'} for i in range(15)],
    ]

    def fixture(route):
        req = route.request
        if req.url == url + '/_hm/profiles':
            route.fulfill(json=[{'id': 'fixture', 'name': 'Fixture provider'}],
                          headers={'X-Profile-Revisions': '{"fixture":"test"}'})
        elif req.url == api + 'models':
            route.fulfill(json={'data': catalog})
        elif req.url == api + 'chat/completions':
            requests.append(req.post_data_json)
            route.fulfill(content_type='text/event-stream',
                          body='data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n')
        elif req.url == url + '/' or req.url.startswith(url + '/static/'):
            route.continue_()
        else:
            errors.append('Unexpected request: ' + req.url)
            route.abort()

    page.route('**/*', fixture)
    page.goto(url)
    triggers = page.locator('button[class*=modelPicker]')
    trigger = triggers.first
    menu = page.get_by_role('menu')
    rows = menu.get_by_role('menuitem')
    options = menu.get_by_role('menuitemradio')
    search = menu.get_by_role('searchbox')
    editor = page.locator('#chat-input')
    out = Path('tmp/composer-model')
    out.mkdir(exist_ok=True, parents=True)

    def shot(name):
        page.mouse.move(5, 5)
        box, btn = menu.bounding_box(), trigger.bounding_box()
        left = min(btn['x'] - 46, box['x'] - 12)
        page.screenshot(path=out / (name + '.png'), animations='disabled', clip={
            'x': left, 'y': box['y'] - 14, 'width': btn['x'] + btn['width'] + 68 - left,
            'height': btn['y'] - box['y'] + btn['height'] + 37,
        })

    def open_list():
        trigger.click()
        rows.first.click()
        expect(search).to_be_visible()

    def select_model(name):
        open_list()
        menu.get_by_role('menuitemradio', name=name, exact=True).click()
        expect(menu).to_have_count(0)
        expect(trigger).to_be_focused()

    def send(text, expected_replies=None):
        editor.fill(text)
        with page.expect_request(api + 'chat/completions'):
            editor.press('Enter')
        expect(page.get_by_text('OK', exact=True)).to_have_count(
            len(requests) if expected_replies is None else expected_replies)
        return requests[-1]

    def check_advanced_layout(page, width):
        toolbar = page.locator('[class*=functionRow]')
        assert toolbar.evaluate('''bar => {
            const tabs = bar.querySelector('[role=tablist]').getBoundingClientRect()
            const send = bar.querySelector('button[class*=sendButton]').getBoundingClientRect()
            const models = [...bar.querySelectorAll('button[class*=modelPicker]')]
            const [chat, image] = models.map(b => b.getBoundingClientRect())
            return bar.scrollWidth <= bar.clientWidth && tabs.left >= bar.getBoundingClientRect().left &&
                Math.abs(tabs.top - send.top) < 1 && send.right <= bar.getBoundingClientRect().right &&
                chat.right <= image.left && chat.top === image.top &&
                (bar.clientWidth <= 470 ? chat.bottom <= tabs.top : chat.left >= tabs.right &&
                    image.right <= send.left && Math.abs(chat.top - send.top) < 4)
        }'''), width

    expect(trigger).to_have_attribute('title', model + ' · Default')
    trigger_icon = trigger.locator('img[aria-hidden="true"]')
    expect(trigger_icon).to_be_visible()
    assert trigger_icon.evaluate('(img) => img.complete && img.naturalWidth > 0')
    assert trigger.evaluate('''b => {
        const s=getComputedStyle(b)
        return s.height==='28px' && s.borderTopWidth==='0px' && s.fontSize==='13px' && s.gap==='4px'
    }''')
    trigger.click()
    expect(menu).to_have_accessible_name('模型与推理等级')
    expect(rows).to_have_count(2)
    expect(rows.first).to_contain_text(model)
    expect(rows.last).to_contain_text('Default')
    page.keyboard.press('ArrowUp')
    expect(rows.last).to_be_focused()
    page.keyboard.press('Enter')
    expect(options).to_have_text(['Default', 'Off', 'Low', 'High', 'Max'])
    expect(options.first).to_be_checked()
    page.keyboard.press('Escape')
    expect(rows.last).to_be_focused()
    page.keyboard.press('Tab')
    page.keyboard.press('End')
    page.keyboard.press('Enter')
    expect(trigger).to_have_attribute('title', model + ' · Max')
    expect(trigger).to_be_focused()
    trigger.click()
    page.mouse.move(5, 5)
    expect(rows.last).to_contain_text('Max')
    box, btn = menu.bounding_box(), trigger.bounding_box()
    assert box['width'] == 240 and box['height'] == 76, box
    assert abs(btn['y'] - box['y'] - box['height'] - 8) < 1, (box, btn)
    assert abs(btn['x'] + btn['width'] - box['x'] - box['width']) < 1, (box, btn)
    shot('dark')
    rows.last.click()
    expect(options.last).to_be_checked()
    shot('effort')
    page.keyboard.press('Shift+Tab')
    expect(rows.last).to_be_focused()
    rows.first.click()
    expect(search).to_be_focused()
    expect(options).to_have_count(len(catalog) - 1)
    expect(options.first).to_be_checked()
    option_icon = options.first.locator('img[aria-hidden="true"]')
    expect(option_icon).to_be_visible()
    assert option_icon.evaluate('(img) => img.complete && img.naturalWidth > 0')
    shot('models')
    search.fill('不存在')
    expect(menu.get_by_role('status')).to_contain_text('没有匹配')
    menu.get_by_role('button', name='清除搜索').click()
    expect(options).to_have_count(len(catalog) - 1)
    search.fill('智谱')
    expect(options).to_have_count(1)
    search.press('Enter')
    expect(trigger).to_have_attribute('title', 'glm-5.3-n · Default')
    open_list()
    search.fill('GPT-')
    search.press('ArrowDown')
    search.press('Enter')
    expect(trigger).to_have_attribute('title', 'gpt-5 · Default')
    trigger.click()
    rows.last.click()
    expect(options).to_have_text(['Default', 'Low', 'High'])
    options.last.click()
    select_model('qwen-3')
    trigger.click()
    rows.last.click()
    expect(options).to_have_text(['Default', 'Off', 'On'])
    options.last.click()
    select_model('gpt-4o')
    trigger.click()
    expect(rows).to_have_count(1)
    editor.click()
    expect(menu).to_have_count(0)
    select_model(long_id)
    page.get_by_role('tab', name='进阶').click()
    expect(triggers).to_have_count(2)
    for width, height in [(320, 480), (390, 720), (768, 740), (1280, 800)]:
        page.set_viewport_size({'width': width, 'height': height})
        check_advanced_layout(page, width)
        assert trigger.evaluate('''b => {
            const row=b.parentElement
            return row.scrollWidth <= row.clientWidth &&
                [...row.querySelectorAll('button[class*=modelPicker]')].every(
                    btn => btn.querySelector('span').clientWidth >= 35) &&
                row.lastElementChild.getBoundingClientRect().right <= innerWidth
        }'''), width
        open_list()
        assert menu.evaluate('''el => {
            const r=el.getBoundingClientRect()
            return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight &&
                el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight
        }'''), (width, menu.bounding_box())
        page.keyboard.press('Escape')
        expect(rows.first).to_be_focused()
        page.keyboard.press('Escape')
        expect(menu).to_have_count(0)
    triggers.last.click()
    expect(rows).to_have_count(1)
    expect(rows.first).to_contain_text('gpt-image-2.6')
    rows.first.click()
    expect(options).to_have_count(1)
    expect(search).to_have_count(0)
    options.first.click()
    page.get_by_role('tab', name='对话').click()
    select_model('gpt-5')
    expect(trigger).to_have_attribute('title', 'gpt-5 · High')
    select_model(model)
    page.reload()
    expect(trigger).to_have_attribute('title', model + ' · Max')
    page.emulate_media(color_scheme='light')
    trigger.click()
    expect(rows.last).to_contain_text('Max')
    shot('light')
    page.keyboard.press('Escape')
    assert not requests
    body = send('test max')
    assert body['model'] == model and body['reasoning_effort'] == 'max' and body['thinking'] == {'type': 'enabled'}
    trigger.click()
    rows.last.click()
    options.first.click()
    body = send('test default')
    assert 'thinking' not in body and 'reasoning_effort' not in body
    select_model('qwen-3')
    body = send('test on')
    assert body['enable_thinking'] is True and 'reasoning_effort' not in body

    # The saved choice, picker and outbound request all follow the open conversation.
    page.get_by_role('button', name='开启新对话', exact=True).click()
    expect(trigger).to_have_attribute('title', model + ' · Default')
    select_model('gpt-5')
    assert send('second chat', 1)['model'] == 'gpt-5'
    page.get_by_text('test max', exact=True).click()
    expect(trigger).to_have_attribute('title', 'qwen-3 · On')
    assert send('back in first', 4)['model'] == 'qwen-3'
    select_model('gpt-4o')
    page.get_by_text('second chat', exact=True).click()
    expect(trigger).to_have_attribute('title', 'gpt-5 · High')
    assert send('back in second', 2)['model'] == 'gpt-5'
    page.reload()
    expect(trigger).to_have_attribute('title', 'gpt-5 · High')
    page.get_by_text('test max', exact=True).click()
    expect(trigger).to_have_attribute('title', 'gpt-4o')
    assert send('unsent selection survived reload', 5)['model'] == 'gpt-4o'
    assert not errors, errors
    page.close()

    # A locked custom connection can coexist with an available managed provider.
    page = browser.new_page(locale='zh-CN', reduced_motion='reduce')
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.route('**/*', fixture)
    page.add_init_script('''
        const chatModel = 'deepseek-ai/DeepSeek-V4.1-Flash', imageModel = 'Qwen/Qwen-Image'
        localStorage.setItem('haohanyh:connections', JSON.stringify({
            custom: [{id: 'demo', name: 'Private provider', models: [chatModel, imageModel],
                      baseUrl: 'https://demo.example/v1', protocol: 'openai'}],
            chatId: 'demo', imageId: 'demo', chatModel, imageModel
        }))
        localStorage.setItem('chat-demo:save-keys-in-browser', 'true')
        localStorage.setItem('haohanyh:key-vault-v2', JSON.stringify({
            version: 2, rpId: location.hostname, salt: 'test', credentials: [], records: {demo: {}}
        }))
    ''')
    page.goto(url)
    page.get_by_role('button', name='稍后解锁').click()
    triggers = page.locator('button[class*=modelPicker]')
    mask = '解锁密钥 · ***/***'
    for mode, labels in [('对话', ['对话模型']), ('生图', ['生图模型']), ('进阶', ['对话模型', '生图模型'])]:
        page.get_by_role('tab', name=mode).click()
        expect(triggers).to_have_text([mask] * len(labels), use_inner_text=True)
        for i, label in enumerate(labels):
            expect(triggers.nth(i)).to_have_attribute('title', label + ' · ' + mask)
            expect(triggers.nth(i)).to_have_accessible_name(label + ' · ' + mask)
    for width in (320, 390, 504, 505, 768, 1280):
        page.set_viewport_size({'width': width, 'height': 740})
        check_advanced_layout(page, width)
        assert triggers.evaluate_all('''buttons => buttons.every(b =>
            b.innerText.includes('***/***') && [...b.querySelectorAll('span')].every(
                s => s.scrollWidth <= s.clientWidth))'''), width
    triggers.first.click()
    menu = page.get_by_role('menu')
    expect(menu.get_by_role('menuitem', name='使用 Passkey 解锁')).to_be_visible()
    expect(menu).to_contain_text('Fixture provider')
    expect(menu).not_to_contain_text('Private provider')
    page.keyboard.press('Escape')
    page.get_by_role('button', name='设置', exact=True).click()
    page.get_by_role('tab', name='模型与 API').click()
    panel = page.get_by_role('tabpanel')
    expect(panel.get_by_text('***', exact=True)).to_be_visible()
    expect(panel.get_by_text('Fixture provider', exact=True)).to_be_visible()
    for name in ('Private provider', 'deepseek-ai/', 'Qwen/Qwen-Image'):
        assert name not in panel.inner_html()
    assert not errors, errors
    page.close()

    # A touch device must not open its keyboard until the user taps search.
    page = browser.new_page(locale='en-US', is_mobile=True, has_touch=True,
                            viewport={'width': 320, 'height': 650})
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.route('**/*', fixture)
    page.goto(url)
    trigger = page.locator('button[class*=modelPicker]').first
    expect(trigger).to_have_attribute('title', model + ' · Default')
    trigger.tap()
    menu = page.get_by_role('menu', name='Model and reasoning effort')
    menu.get_by_role('menuitem', name='Effort').tap()
    page.get_by_role('menuitemradio', name='Max').tap()
    expect(trigger).to_have_attribute('title', model + ' · Max')
    assert trigger.locator('span').last.evaluate('span => span.clientWidth === span.scrollWidth')
    trigger.tap()
    menu.get_by_role('menuitem', name='Model').tap()
    search = page.get_by_role('searchbox')
    expect(search).to_be_visible()
    expect(search).not_to_be_focused()
    search.tap()
    search.fill('kimi-14')
    page.get_by_role('menuitemradio', name='kimi-14').tap()
    trigger.tap()
    page.get_by_role('menuitem', name='Model').tap()
    expect(page.get_by_role('menuitemradio', name='kimi-14')).to_be_in_viewport(ratio=1)
    assert not errors, errors
    page.close()


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Static, directory='dist')) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                chrome = pw.chromium.launch(channel='chrome', headless=True)
                check(chrome, f'http://127.0.0.1:{server.server_port}')
                chrome.close()
        finally:
            server.shutdown()
    print('Composer model browser checks passed')
