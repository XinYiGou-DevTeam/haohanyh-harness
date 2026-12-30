"""Run after pnpm build. Serve only dist and mock all provider requests."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


class Static(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def check_mobile_api_key(browser, url):
    page = browser.new_page(locale='zh-CN', is_mobile=True, has_touch=True,
                            viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
    page.set_default_timeout(5000)
    models = url + '/_hm/custom/models'
    calls, errors = [], []
    page.on('pageerror', lambda error: errors.append(str(error)))

    def fixture(route):
        target = route.request.url
        if target == url + '/_hm/profiles':
            route.fulfill(json=[], headers={'X-Haohanyh-Proxy': '1'})
        elif target == models:
            calls.append(route)
            if len(calls) > 1:
                route.fulfill(json={'data': ['gpt-5']})
        elif target == url + '/' or target.startswith(url + '/static/'):
            route.continue_()
        else:
            errors.append(target)
            route.abort()

    def tap(name):
        page.get_by_role('button', name=name, exact=True).tap()

    page.route('**/*', fixture)
    page.goto(url)
    tap('打开边栏')
    tap('设置')
    page.get_by_role('tab', name='模型与 API').tap()
    tap('＋ 添加提供商')
    panel = page.get_by_role('tabpanel')
    tap('自定义模型 API')
    panel.get_by_label('Provider ID', exact=True).fill('mobile-fixture')
    panel.get_by_label('显示名称').fill('Mobile fixture')
    panel.locator('input[type=url]').fill('https://fixture.invalid')
    key = panel.get_by_label('API Key', exact=True)
    key.tap()
    # Pausing longer than the debounce must not send a partial key or dismiss the keyboard.
    for part in ('fix', 'ture'):
        page.keyboard.type(part)
        page.wait_for_timeout(750)
        expect(key).to_be_focused()
        expect(key).to_be_editable()
        assert not calls
    expect(key).to_have_value('•' * len('fixture'))

    # Leave the field, then resume typing while the first check is still pending.
    with page.expect_request(models):
        panel.get_by_text('模型目录', exact=True).tap()
    expect(key).to_be_editable()
    key.tap()
    page.keyboard.press('End')
    page.keyboard.type('-only')
    calls[0].fulfill(status=401, json={'error': {'message': 'invalid_api_key'}})
    page.wait_for_timeout(750)
    expect(key).to_be_focused()
    expect(key).to_have_value('•' * len('fixture-only'))
    expect(panel.get_by_role('status')).to_have_count(0)
    assert len(calls) == 1

    # A manual check takes precedence over the timer scheduled by blur.
    tap('测试连接')
    expect(panel.get_by_text('连接正常 · 1 个模型')).to_be_visible()
    page.wait_for_timeout(750)
    tap('创建提供商')
    expect(panel.get_by_text('Mobile fixture', exact=True)).to_be_visible()
    assert [call.request.headers.get('authorization') for call in calls] == [
        'Bearer fixture', 'Bearer fixture-only']
    assert not errors, errors
    page.close()


def check(browser, url):
    page = browser.new_page(locale='zh-CN', color_scheme='dark')
    page.set_default_timeout(4000)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    catalog = [
        {'id': 'glm-5.3-n', 'display_name': '智谱测试'},
        {'id': 'kimi-k3.1-pro-n'},
        {'id': 'deepseek-v4.1-flash-n'},
        {'id': 'seedream-5-5'},
        {'id': 'gpt-5'},
        {'id': 'gpt-5-mini'},
        {'id': 'gpt-' + 'long-model-id' * 15},
        *[{'id': f'qwen-{i}'} for i in range(72)],
    ]
    calls = []
    image_calls = []
    managed_catalog = []
    managed_calls = []

    def fixture(route):
        req = route.request
        if req.url == url + '/_hm/profiles':
            route.fulfill(json=[{'id': 'fixture', 'name': 'Fixture provider'}],
                          headers={'X-Haohanyh-Proxy': '1', 'X-Profile-Revisions': '{"fixture":"test"}'})
        elif req.url == url + '/_hm/fixture/v1/models':
            managed_calls.append(req.url)
            route.fulfill(json={'data': managed_catalog})
        elif req.url == url + '/_hm/custom/models' and req.method == 'GET':
            calls.append(req.headers['x-haohanyh-base'])
            if calls[-1] == 'https://second.invalid/v1':
                route.fulfill(json={'data': ['gpt-5', 'gpt-5-mini', 'gpt-5-nano']})
            else:
                route.fulfill(json={'data': catalog + catalog[:1]})
        elif req.url == url + '/_hm/custom/images/generations' and req.method == 'POST':
            assert req.headers.get('authorization') == 'Bearer fixture-only'
            image_calls.append(req.post_data_json['model'])
            route.fulfill(json={'data': [{'url': 'https://fixture.invalid/image'}]})
        elif req.url == url + '/' or req.url.startswith(url + '/static/'):
            route.continue_()
        else:
            errors.append('Unexpected request: ' + req.url)
            route.abort()

    page.route('**/*', fixture)
    page.goto(url)
    panel = page.get_by_role('tabpanel')
    api_key = panel.get_by_label('API Key', exact=True)
    picker = page.get_by_role('dialog', name='选择模型', exact=True)
    search = picker.get_by_role('searchbox', name='搜索模型')
    checked = picker.locator('input:checked')
    trigger = page.locator('button[class*=modelPicker]')
    out = Path('tmp/model-selection')
    out.mkdir(exist_ok=True, parents=True)

    def click(name, root=page):
        root.get_by_role('button', name=name, exact=True).click()

    def settings():
        trigger.first.wait_for()
        click('设置')
        page.get_by_role('tab', name='模型与 API').click()

    def screenshot(name, root=page):
        root.screenshot(path=out / (name + '.png'), animations='disabled')

    settings()
    expect(panel.locator('summary')).to_have_text('模型目录 (0)')
    managed_catalog.extend(catalog[:3])
    click('获取可用模型')
    click('取消', picker)
    expect(panel.locator('summary')).to_have_text('模型目录 (0)')
    click('获取可用模型')
    expect(checked).to_have_count(0)
    click('全选', picker)
    expect(checked).to_have_count(3)
    expect(picker.locator('li label > span > span:last-child')).to_have_text(
        ['deepseek-v4.1-flash-n', 'glm-5.3-n', 'kimi-k3.1-pro-n'])
    expect(picker.locator('li svg[aria-hidden=true], li img[aria-hidden=true]')).to_have_count(3)
    screenshot('managed', picker)
    click('取消全选', picker)
    expect(picker.get_by_role('button', name='更新列表')).to_be_disabled()
    picker.get_by_role('checkbox', name='kimi-k3.1-pro-n').check()
    click('更新列表', picker)
    expect(panel.locator('summary')).to_have_text('模型目录 (1 / 3)')
    click('＋ 添加提供商')
    click('自定义模型 API')
    page.get_by_label('Provider ID', exact=True).fill('icebreaker')
    page.get_by_label('显示名称').fill('IceBreaker')
    page.locator('input[type=url]').fill('https://fixture.invalid')
    expect(api_key).to_have_attribute('type', 'text')
    expect(api_key).to_have_attribute('autocomplete', 'off')
    api_key.fill('fixture-only')
    expect(api_key).to_have_value('•' * len('fixture-only'))
    expect(panel.get_by_text('连接正常 · 79 个模型')).to_be_visible()
    expect(api_key).to_be_focused()
    click('获取可用模型')
    expect(checked).to_have_count(0)
    click('全选', picker)
    expect(checked).to_have_count(79)
    screenshot('desktop')
    for width, height in [(360, 740), (320, 430), (768, 620), (1280, 800)]:
        page.set_viewport_size({'width': width, 'height': height})
        assert picker.evaluate('''d => d.scrollWidth <= d.clientWidth && d.scrollHeight <= d.clientHeight
            && d.getBoundingClientRect().bottom <= innerHeight && d.getBoundingClientRect().right <= innerWidth
            && d.querySelector('ul').clientHeight > 30''')
        if width == 360:
            screenshot('mobile')
    click('取消全选', picker)
    original_top = search.bounding_box()['y']
    search.fill('智谱')
    assert search.bounding_box()['y'] == original_top
    click('全选', picker)
    search.fill('GPT-5')
    click('全选', picker)
    expect(checked).to_have_count(2)
    click('取消全选', picker)
    search.fill('missing-model')
    expect(picker.get_by_text('没有匹配的模型')).to_be_visible()
    assert search.bounding_box()['y'] == original_top
    search.fill('seedream')
    click('自动检测', picker)
    confirm = page.get_by_role('dialog', name='自动检测协议', exact=True)
    expect(confirm).to_contain_text('可能计费')
    expect(page.locator('input[type=password]')).to_have_count(0)
    click('开始检测', confirm)
    expect(picker).to_contain_text('✓ Images')
    assert image_calls == ['seedream-5-5']
    expect(api_key).to_have_value('•' * len('fixture-only'))
    search.fill('')
    expect(checked).to_have_count(2)
    click('更新列表', picker)
    click('测试连接')
    expect(panel.get_by_text('已选 2 / 79')).to_be_visible()
    screenshot('editor')
    click('创建提供商')
    expect(panel.locator('summary').last).to_have_text('模型目录 (2 / 79)')
    assert calls == ['https://fixture.invalid/v1'] * 3
    panel.get_by_role('button', name='编辑').last.click()
    click('获取可用模型')
    expect(checked).to_have_count(2)
    click('全选', picker)
    click('取消', picker)
    expect(panel.get_by_text('已选 2 / 79')).to_be_visible()
    click('获取可用模型')
    click('全选', picker)
    click('更新列表', picker)
    click('取消', panel)
    expect(panel.locator('summary').last).to_have_text('模型目录 (2 / 79)')
    catalog.append({'id': 'gpt-6.3-astra'})
    panel.get_by_role('button', name='刷新').last.click()
    expect(panel.locator('summary').last).to_have_text('模型目录 (2 / 80)')
    panel.get_by_role('button', name='选择模型').last.click()
    expect(checked).to_have_count(2)
    expect(picker.get_by_role('checkbox', name='gpt-6.3-astra')).not_to_be_checked()
    page.keyboard.press('Escape')
    expect(panel).to_be_visible()
    screenshot('cards')
    page.reload()
    trigger.first.wait_for()
    click('设置')
    page.get_by_role('tab', name='模型与 API').click()
    panel.get_by_role('button', name='编辑').last.click()
    api_key.fill('fixture-only')
    click('保存')
    expect(panel.get_by_role('button', name='编辑').last).to_be_visible()
    page.keyboard.press('Escape')
    trigger.first.click()
    page.get_by_role('menuitem', name='模型').click()
    expect(page.get_by_role('menuitemradio')).to_have_count(2)
    page.get_by_role('menuitemradio', name='glm-5.3-n').click()
    page.get_by_role('tab', name='生图').click()
    trigger.first.click()
    page.get_by_role('menuitem', name='模型').click()
    expect(page.get_by_role('menuitemradio')).to_have_count(1)
    page.get_by_role('menuitemradio', name='seedream-5-5').click()
    page.get_by_role('tab', name='进阶').click()
    expect(trigger.first).to_contain_text('glm-5.3-n')
    expect(trigger.last).to_contain_text('seedream-5-5')
    for width in (320, 360, 375, 390, 412, 520, 540, 600, 768, 1280):
        page.set_viewport_size({'width': width, 'height': 740})
        assert trigger.last.evaluate('''button => {
            const row = button.parentElement.parentElement
            return row.scrollWidth <= row.clientWidth &&
                button.nextElementSibling.getBoundingClientRect().right <= row.getBoundingClientRect().right
        }'''), width
        trigger.first.click()
        menu = page.get_by_role('menu', name='对话模型')
        expect(menu).to_be_visible()
        assert menu.evaluate('''menu => menu.getBoundingClientRect().left >= 0 &&
            menu.getBoundingClientRect().right <= innerWidth'''), width
        page.keyboard.press('Escape')
    page.emulate_media(color_scheme='light')
    settings()
    panel.get_by_role('button', name='选择模型').last.click()
    screenshot('light', picker)
    picker.get_by_role('checkbox', name='seedream-5-5').uncheck()
    click('更新列表', picker)
    page.keyboard.press('Escape')
    trigger.last.click()
    page.get_by_role('menuitem', name='在设置中勾选 生图模型').click()
    expect(panel.get_by_text('模型提供商')).to_be_visible()
    panel.get_by_role('button', name='编辑').last.click()
    click('获取可用模型')
    expect(checked).to_have_count(1)
    picker.get_by_role('checkbox', name='gpt-5', exact=True).check()
    click('更新列表', picker)
    page.get_by_label('连接名称').fill('Renamed provider')
    click('测试连接')
    click('保存')
    expect(panel.get_by_text('Renamed provider', exact=True)).to_be_visible()
    expect(panel.locator('summary').last).to_have_text('模型目录 (2 / 80)')
    panel.get_by_role('button', name='编辑').last.click()
    page.locator('input[type=url]').fill('https://second.invalid')
    previous_calls = len(calls)
    click('获取可用模型')
    expect(panel.get_by_role('alert')).to_be_visible()
    assert len(calls) == previous_calls
    api_key.fill('second-fixture')
    click('获取可用模型')
    expect(checked).to_have_count(0)
    click('全选', picker)
    expect(checked).to_have_count(3)
    click('取消全选', picker)
    picker.get_by_role('checkbox', name='gpt-5-nano').check()
    click('更新列表', picker)
    click('保存')
    expect(panel.locator('summary').last).to_have_text('模型目录 (1 / 3)')
    page.reload()
    trigger.first.wait_for()
    click('设置')
    page.get_by_role('tab', name='模型与 API').click()
    panel.get_by_role('button', name='编辑').last.click()
    api_key.fill('second-fixture')
    click('保存')
    expect(panel.get_by_role('button', name='编辑').last).to_be_visible()
    page.keyboard.press('Escape')
    expect(trigger.first).to_have_text('gpt-5-nano')
    trigger.first.click()
    page.get_by_role('menuitem', name='模型').click()
    expect(page.get_by_role('menuitemradio')).to_have_count(2)
    expect(page.get_by_role('menuitemradio', name='kimi-k3.1-pro-n', exact=True)).not_to_be_checked()
    expect(page.get_by_role('menuitemradio', name='gpt-5-nano', exact=True)).to_be_checked()
    page.keyboard.press('Escape')
    settings()
    managed = panel.get_by_role('group', name='Fixture provider')
    custom = panel.get_by_role('group', name='Renamed provider')
    for group in (managed, custom):
        expect(group.get_by_role('button')).to_have_text(['刷新', '选择模型', '编辑', '删除'])
    expect(panel).not_to_contain_text('OpenAI Chat Completions')
    expect(panel).not_to_contain_text('https://second.invalid')

    def button_style(root, name):
        return root.get_by_role('button', name=name, exact=True).evaluate('''b => {
            const s = getComputedStyle(b)
            return [s.height, s.borderRadius, s.border, s.padding, s.color, s.fontSize, s.fontWeight]
        }''')

    page.get_by_role('tab', name='数据管理').click()
    outlined = button_style(panel, '导出')
    danger = button_style(panel, '删除')
    page.get_by_role('tab', name='模型与 API').click()
    for name in ('刷新', '选择模型', '编辑'):
        assert button_style(managed, name) == outlined
    assert button_style(managed, '删除') == danger
    for width in (1280, 768, 390, 320):
        page.set_viewport_size({'width': width, 'height': 800})
        assert panel.evaluate('p => p.scrollWidth <= p.clientWidth'), width
        assert managed.evaluate('''g => [...g.children].every(b =>
            b.scrollWidth <= b.clientWidth && b.offsetHeight >= 36)'''), width
    confirm = page.get_by_role('dialog', name='删除提供商', exact=True)
    click('删除', custom)
    expect(confirm).to_contain_text('Renamed provider')
    click('取消', confirm)
    expect(custom).to_be_visible()
    click('删除', custom)
    click('确认删除', confirm)
    expect(custom).to_have_count(0)
    assert page.evaluate("!localStorage.getItem('haohanyh-harness:connections').includes('second-fixture')")
    page.set_viewport_size({'width': 1280, 'height': 800})
    page.keyboard.press('Escape')
    expect(trigger.first).to_have_attribute('title', 'kimi-k3.1-pro-n · 默认')
    page.reload()
    settings()
    expect(custom).to_have_count(0)
    click('删除', managed)
    expect(confirm).to_contain_text('Fixture provider')
    click('确认删除', confirm)
    expect(managed).to_have_count(0)
    before = len(managed_calls)
    page.reload()
    settings()
    expect(managed).to_have_count(0)
    assert len(managed_calls) == before
    panel.get_by_text('已移除的提供商 (1)').click()
    click('恢复', panel)
    expect(managed).to_be_visible()
    assert len(managed_calls) == before + 1
    page.reload()
    settings()
    expect(managed).to_be_visible()
    expect(panel.get_by_text('已移除的提供商')).to_have_count(0)
    managed_catalog[:] = [{'id': model} for model in (
        'Qwen-2.1', 'gpt-6.3-astra', 'nai-diffusion-5-full', 'Z-Image-n',
        'gpt-6.2-astra', 'nai-diffusion-4-5-full')]
    click('刷新', managed)
    summary = panel.locator('summary').first
    expect(summary).to_have_text('模型目录 (6)')
    summary.click()
    rows = panel.locator('details[open] button[title]')
    expected = ['gpt-6.2-astra', 'gpt-6.3-astra', 'nai-diffusion-4-5-full',
                'nai-diffusion-5-full', 'Qwen-2.1', 'Z-Image-n']
    expect(rows).to_have_count(len(expected))
    assert rows.evaluate_all('items => items.map(item => item.title)') == expected
    expect(rows.nth(0).locator('svg title')).to_have_text('OpenAI')
    for row in (rows.nth(2), rows.nth(3)):
        expect(row.locator('svg[aria-hidden=true] title')).to_have_text('NovelAI')
    expect(rows.nth(4).locator('img[aria-hidden=true]')).to_have_count(1)
    screenshot('catalog', panel)
    click('选择模型', managed)
    for term in ('NovelAI', 'NAI', 'novel ai'):
        search.fill(term)
        expect(picker.get_by_role('checkbox')).to_have_count(2)
        expect(picker.locator('li svg title')).to_have_text(['NovelAI', 'NovelAI'])
    click('取消', picker)
    rows.nth(4).click()
    model = panel.get_by_label('模型 ID')
    expect(model).to_have_value('Qwen-2.1')
    expect(model.locator('option')).to_have_text(expected)
    model.select_option(label='nai-diffusion-5-full')
    expect(model).to_have_value('nai-diffusion-5-full')
    expect(panel).to_contain_text('NovelAI Diffusion · 生图')
    model.select_option(label='gpt-6.3-astra')
    expect(model).to_have_value('gpt-6.3-astra')
    click('‹ 返回', panel)
    summary.click()
    panel.get_by_placeholder('模型别名 / ID').fill('Alpha-Alias')
    click('添加', panel)
    expect(rows.first).to_have_attribute('title', 'Alpha-Alias')
    expect(rows.first.locator('svg[aria-hidden=true]')).to_have_count(1)
    expect(rows.first.locator('span[aria-hidden=true]')).to_have_count(0)
    panel.get_by_placeholder('模型别名 / ID').fill('OpenAI/gpt-image-2')
    click('添加', panel)
    click('选择模型', managed)
    search.fill('nai')
    expect(picker.get_by_role('checkbox')).to_have_count(2)
    expect(picker.get_by_role('checkbox', name='OpenAI/gpt-image-2')).to_have_count(0)
    click('取消', picker)
    page.keyboard.press('Escape')
    trigger.first.click()
    page.get_by_role('menuitem', name='模型').click()
    expect(page.get_by_role('menuitemradio').locator('span[title]')).to_have_count(4)
    assert page.get_by_role('menuitemradio').locator('span[title]').evaluate_all(
        'items => items.map(item => item.title)') == [
        'Alpha-Alias', 'gpt-6.2-astra', 'gpt-6.3-astra', 'Qwen-2.1']
    page.keyboard.press('Escape')
    page.get_by_role('tab', name='生图').click()
    trigger.first.click()
    page.get_by_role('menuitem', name='模型').click()
    novel = page.get_by_role('menuitemradio', name='nai-diffusion-5-full', exact=True)
    expect(novel.locator('svg title')).to_have_text('NovelAI')
    novel.click()
    expect(trigger.first).to_contain_text('nai-diffusion-5-full')
    assert not errors, errors
    page.close()


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Static, directory='dist')) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                chrome = pw.chromium.launch(channel='chrome', headless=True)
                check_mobile_api_key(chrome, f'http://127.0.0.1:{server.server_port}')
                check(chrome, f'http://127.0.0.1:{server.server_port}')
                chrome.close()
        finally:
            server.shutdown()
    print('Model selection browser checks passed')
