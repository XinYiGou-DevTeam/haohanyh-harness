"""Run after pnpm build. The test browser only talks to a static fixture on loopback."""
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright
from model_selection_browser import Static


def check(browser, url):
    page = browser.new_page(locale='zh-CN', viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    page.set_default_timeout(4500)
    errors, requests, pending = [], [], []
    page.on('pageerror', lambda error: errors.append(str(error)))

    def fixture(route):
        req = route.request
        if req.url == url + '/_hm/profiles':
            route.fulfill(json=[], headers={'X-Haohanyh-Proxy': '1'})
        elif req.url == url + '/_hm/custom/models' and req.method == 'GET':
            base = req.headers.get('x-haohanyh-base')
            requests.append((base, req.headers))
            if base == 'https://api.anthropic.com/v1':
                pending.append(route)
            elif base == 'https://offline.invalid/v1':
                route.fulfill(status=404, json={'error': {'message': 'No catalog'}})
            elif base == 'https://generativelanguage.googleapis.com/v1beta':
                route.fulfill(json={'models': [{'name': 'models/gemini-demo'},
                                              {'name': 'models/embedding', 'supportedGenerationMethods': ['embedContent']}]})
            else:
                route.fulfill(json=['demo-a', {'id': 'demo-b'}, {'id': 'demo-b'}, 'demo-c'])
        elif req.url == url + '/' or req.url.startswith(url + '/static/'):
            route.continue_()
        else:
            errors.append(req.url)
            route.abort()

    def button(name):
        return page.get_by_role('button', name=name, exact=True)

    def stored():
        return page.evaluate("JSON.parse(localStorage.getItem('haohanyh-harness:connections')).custom")

    page.route('**/*', fixture)
    page.goto(url)
    button('设置').click()
    page.get_by_role('tab', name='模型与 API').click()
    button('＋ 添加提供商').click()
    panel = page.get_by_role('tabpanel')
    form = panel.locator('form').filter(has=page.get_by_role('heading', name='添加模型提供商'))
    provider = form.get_by_role('combobox', name='提供商', exact=True)
    key = form.get_by_label('API Key', exact=True)
    pid = form.get_by_label('Provider ID', exact=True)
    url_box = form.locator('input[type=url]')
    manual = form.get_by_label('模型别名 / ID', exact=True)
    out = Path('tmp/provider-editor')
    out.mkdir(exist_ok=True, parents=True)

    def layout(name):
        for width, height in [(1440, 900), (768, 760), (390, 844), (320, 568)]:
            page.set_viewport_size({'width': width, 'height': height})
            page.evaluate('() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))')
            assert panel.evaluate('p => p.scrollWidth <= p.clientWidth'), (name, width)
            assert form.evaluate('''p => [...p.querySelectorAll('button,input,select,textarea')].every(b =>
                 !b.offsetWidth || (b.getBoundingClientRect().left >= p.getBoundingClientRect().left &&
                 b.getBoundingClientRect().right <= p.getBoundingClientRect().right))'''), (name, width)
            if width in [1440, 390]:
                page.get_by_role('dialog').screenshot(path=out/f'{name}-{width}.png', animations='disabled')
        page.set_viewport_size({'width': 1440, 'height': 900})

    expect(provider).to_have_value('deepseek')
    expect(provider.locator('optgroup')).to_have_count(2)
    assert provider.locator('option').count() >= 20
    expect(form).to_contain_text('https://api.deepseek.com/v1')
    expect(button('获取可用模型')).to_be_disabled()
    layout('catalog')
    provider.select_option('openai')
    expect(form).to_contain_text('OpenAI Responses')
    form.locator('summary').click()
    expect(url_box).to_have_value('https://api.openai.com/v1')
    form.get_by_label('连接名称').fill('OpenAI studio')
    button('添加模型').click()
    manual.fill('gpt-5')
    key.fill('preset-fixture')
    button('自定义模型 API').click()
    expect(key).to_have_value('')
    expect(url_box).to_have_value('')
    expect(form.get_by_role('combobox').locator('option')).to_have_count(4)
    page.emulate_media(color_scheme='dark')
    layout('custom')
    pid.fill('Bad ID')
    expect(pid).to_have_attribute('aria-invalid', 'true')
    expect(button('创建提供商')).to_be_disabled()
    pid.fill('deepseek')
    expect(form.get_by_role('alert')).to_contain_text('已被')
    pid.fill('manual-api')
    url_box.fill('https://manual.invalid/v1')
    page.set_viewport_size({'width': 320, 'height': 568})
    button('创建提供商').click()
    alert = form.get_by_role('alert')
    expect(alert).to_contain_text('请填写有效的 API Key')
    expect(alert).to_be_in_viewport(ratio=1)
    assert alert.bounding_box()['y'] + alert.bounding_box()['height'] <= button('创建提供商').bounding_box()['y']
    page.set_viewport_size({'width': 1440, 'height': 900})
    button('添加模型').click()
    manual.fill('vendor/one, vendor/two\nvendor/one，vendor/three:free')
    key.fill('manual-fixture')
    button('第三方模型提供商').click()
    expect(provider).to_have_value('openai')
    expect(key).to_have_value('•' * len('preset-fixture'))
    expect(manual).to_have_value('gpt-5')
    expect(form.get_by_label('连接名称')).to_have_value('OpenAI studio')
    provider.select_option('anthropic')
    expect(key).to_have_value('')
    expect(manual).to_have_count(0)
    with page.expect_request(url + '/_hm/custom/models') as anthropic:
        key.fill('anthropic-fixture')
    assert anthropic.value.headers['x-api-key'] == 'anthropic-fixture'
    assert 'authorization' not in anthropic.value.headers
    provider.select_option('gemini')
    pending.pop().fulfill(json={'data': ['stale-model']})
    expect(key).to_have_value('')
    key.fill('google-fixture')
    expect(form.get_by_role('status')).to_contain_text('连接正常 · 1 个模型')
    assert requests[-1][1]['x-goog-api-key'] == 'google-fixture'
    expect(form).not_to_contain_text('stale-model')
    form.locator('summary').click()
    url_box.fill('https://changed.invalid/v1')
    expect(key).to_have_value('')
    expect(form.get_by_role('status')).to_have_count(0)
    button('自定义模型 API').click()
    expect(pid).to_have_value('manual-api')
    expect(key).to_have_value('•' * len('manual-fixture'))
    page.wait_for_timeout(650)
    button('创建提供商').click()
    expect(panel.get_by_role('group', name='manual-api')).to_be_visible()
    assert len(requests) == 2
    first = stored()[0]
    assert first['models'] == first['aliases'] == first['enabledModels'] == ['vendor/one', 'vendor/two', 'vendor/three:free']
    assert first['providerId'] == first['name'] == 'manual-api' and first['key'] == ''
    button('＋ 添加提供商').click()
    button('自定义模型 API').click()
    pid.fill('manual-api')
    expect(form.get_by_role('alert')).to_contain_text('已被')
    pid.fill('offline-api')
    url_box.fill('https://offline.invalid')
    key.fill('offline-fixture')
    expect(form).to_contain_text('No catalog')
    button('创建提供商').click()
    expect(form.get_by_role('alert')).to_contain_text('手动填写模型 ID')
    assert len(stored()) == 1
    button('添加模型').click()
    manual.fill('my-id')
    button('创建提供商').click()
    offline = panel.get_by_role('group', name='offline-api')
    expect(offline).to_be_visible()
    expect(offline.locator('..').get_by_role('status')).to_contain_text('已手动添加模型')
    assert stored()[1].get('status') is None
    assert stored()[1]['models'] == ['my-id'] and len(requests) == 3
    button('＋ 添加提供商').click()
    provider.select_option('openrouter')
    key.fill('router-fixture')
    expect(form.get_by_role('status')).to_contain_text('连接正常 · 3 个模型')
    assert requests[-1][0] == 'https://openrouter.ai/api/v1'
    assert requests[-1][1]['authorization'] == 'Bearer router-fixture'
    form.get_by_role('button', name='获取可用模型').click()
    picker = page.get_by_role('dialog', name='选择模型')
    picker.get_by_role('checkbox', name='demo-b').check()
    button('更新列表').click()
    button('添加模型').click()
    manual.fill('extra, extra')
    button('保存').click()
    router = panel.get_by_role('group', name='OpenRouter')
    router.get_by_role('button', name='刷新').click()
    expect(panel.locator('summary').last).to_have_text('模型目录 (2 / 4)')
    assert stored()[2]['enabledModels'] == ['demo-b', 'extra']
    assert stored()[2]['providerId'] == 'openrouter'
    assert 'fixture' not in page.evaluate('JSON.stringify([localStorage,sessionStorage])')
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
    print('Provider editor browser checks passed')
