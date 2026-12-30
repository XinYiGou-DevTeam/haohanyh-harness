"""Run after pnpm build. All model traffic stays inside the mock provider."""
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import expect, sync_playwright
from model_selection_browser import Static


def check_local_limits(browser, url):
    page = browser.new_page(locale='zh-CN', reduced_motion='reduce')
    page.set_default_timeout(5000)
    errors, requests = [], []
    page.on('pageerror', lambda error: errors.append(str(error)))
    api = url + '/_hm/fixture/v1/'
    model = 'deepseek-flash'
    metadata = {'context_length': 8192, 'inputTokenLimit': 512, 'max_output_tokens': 4096}

    def fixture(route):
        req = route.request
        if req.url == url + '/_hm/profiles':
            route.fulfill(json=[{'id': 'fixture', 'name': 'Fixture', 'baseUrl': 'https://api.deepseek.com/v1'}],
                          headers={'X-Profile-Revisions': '{"fixture":"test"}'})
        elif req.url == api + 'models':
            route.fulfill(json={'data': [{'id': model, **metadata}, {'id': 'Qwen/Qwen3-32B'},
                                         {'id': 'unknown-chat', **metadata}]})
        elif req.url == api + 'chat/completions' and req.method == 'POST':
            requests.append(req.post_data_json)
            route.fulfill(content_type='text/event-stream',
                          body='data: {"choices":[{"delta":{"content":"LOCAL_OK"}}]}\n\ndata: [DONE]\n\n')
        elif req.url == url + '/' or req.url.startswith(url + '/static/'):
            route.continue_()
        else:
            errors.append('Unexpected request: ' + req.url)
            route.abort()

    page.route('**/*', fixture)
    page.goto(url)
    panel = page.get_by_role('tabpanel')
    output = panel.get_by_label('最大输出 Token')
    budget = panel.get_by_label('上下文预算')

    def button(name):
        return page.get_by_role('button', name=name, exact=True)

    def open_model():
        page.locator('button[class*=modelPicker]').first.wait_for()
        button('设置').click()
        page.get_by_role('tab', name='模型与 API').click()
        panel.locator('summary').first.click()
        button(model + ' · 高级设置').click()

    open_model()
    expect(output).to_have_value('393216')
    expect(panel).to_contain_text('1048576')
    expect(panel).to_contain_text('602931')
    expect(panel).to_contain_text('有效输入 · 32768')
    expect(panel).not_to_contain_text('网关上下文')
    metadata.clear()
    with page.expect_response(api + 'models'):
        button('刷新目录').click()
    expect(output).to_have_value('393216')
    selector = panel.get_by_label('模型 ID')
    selector.select_option(label='Qwen/Qwen3-32B')
    expect(output).to_have_value('16384')
    expect(panel).to_contain_text('内置参考输出上限')
    expect(panel).to_contain_text('131072')
    selector.select_option(label='unknown-chat')
    expect(output).to_have_value('4096')
    expect(panel).to_contain_text('默认预算')
    selector.select_option(label=model)
    budget.select_option(label='1M')
    expect(panel).to_contain_text('有效输入 · 602931')
    expect(panel).to_contain_text('内置型号规格')
    out = Path('tmp/model-catalog')
    out.mkdir(exist_ok=True, parents=True)
    panel.screenshot(path=out/'deepseek-flash-local.png', animations='disabled')
    budget.select_option(label='200K')
    output.fill('4096')
    button('保存').click()
    page.reload()
    open_model()
    expect(output).to_have_value('4096')
    expect(panel).to_contain_text('用户自定义')
    button('恢复自动输出').click()
    expect(budget).to_have_value('200000')
    expect(output).to_have_value('393216')
    expect(panel).to_contain_text('内置型号规格')
    button('保存').click()
    page.reload()
    open_model()
    expect(budget).to_have_value('200000')
    expect(output).to_have_value('393216')
    assert not requests
    page.keyboard.press('Escape')
    editor = page.locator('#chat-input')
    editor.fill('Check local limits')
    editor.press('Enter')
    expect(page.get_by_text('LOCAL_OK', exact=True)).to_be_visible()
    assert len(requests) == 1 and requests[0]['model'] == model
    assert requests[0]['max_tokens'] == 393216, requests
    assert not errors, errors
    page.close()


def check_openai_efforts(browser, url):
    page = browser.new_page(locale='zh-CN', reduced_motion='reduce')
    page.set_default_timeout(5000)
    errors, requests = [], []
    page.on('pageerror', lambda error: errors.append(str(error)))
    api = url + '/_hm/fixture/v1/'
    model = 'gpt-custom'

    def fixture(route):
        req = route.request
        if req.url == url + '/_hm/profiles':
            route.fulfill(json=[{'id': 'fixture', 'name': 'Fixture'}],
                          headers={'X-Profile-Revisions': '{"fixture":"test"}'})
        elif req.url == api + 'models':
            route.fulfill(json={'data': [{'id': model}]})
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
    trigger = page.locator('button[class*=modelPicker]').first
    panel = page.get_by_role('tabpanel')

    def open_catalog():
        trigger.wait_for()
        page.get_by_role('button', name='设置', exact=True).click()
        page.get_by_role('tab', name='模型与 API').click()
        panel.locator('summary').first.click()

    open_catalog()
    row = panel.locator('[data-model="gpt-custom"]')
    effort = row.get_by_role('combobox')
    effort.select_option(label='OpenAI 强度档位')
    labels = ['自动', '低', '中', '高', '极高', '最高', 'Ultra']
    expect(effort.locator(':scope > option')).to_have_text(labels)
    # Simulate an older three-level preset saved from this same dropdown.
    page.evaluate("""() => {
        const key = 'haohanyh-harness:model-overrides'
        const profiles = JSON.parse(localStorage.getItem(key))
        Object.values(profiles)[0].reasoningEffortValues = ['low', 'medium', 'high']
        localStorage.setItem(key, JSON.stringify(profiles))
    }""")
    page.reload()
    open_catalog()
    expect(effort.locator(':scope > option')).to_have_text(labels)
    effort.select_option(label='Ultra')
    row.get_by_role('button', name=model + ' · 高级设置').click()
    expect(panel.get_by_role('combobox', name='思考强度')).to_have_value('ultra')
    panel.locator('summary').click()
    advanced = list(zip(labels[-3:], ['xhigh', 'max', 'ultra']))
    for label, value in advanced:
        expect(panel.get_by_role('checkbox', name=label, exact=True)).to_be_checked()
        expect(panel.get_by_role('textbox', name=label + ' · reasoning_effort', exact=True)).to_have_value(value)
    page.reload()
    expect(trigger).to_have_attribute('title', model + ' · Ultra')
    for label, value in advanced:
        trigger.click()
        page.get_by_role('menuitem', name='推理等级').click()
        expect(page.get_by_role('menuitemradio')).to_have_text(labels)
        page.get_by_role('menuitemradio', name=label, exact=True).click()
        expect(trigger).to_have_attribute('title', model + ' · ' + label)
        editor = page.locator('#chat-input')
        editor.fill('test ' + value)
        with page.expect_request(api + 'chat/completions'):
            editor.press('Enter')
        expect(page.get_by_text('OK', exact=True)).to_have_count(len(requests))
        assert requests[-1]['reasoning_effort'] == value
    assert not errors, errors
    page.close()


def check_accordion(browser, url):
    page = browser.new_page(locale='zh-CN', color_scheme='dark', reduced_motion='reduce')
    page.set_default_timeout(5000)
    errors, calls = [], []
    page.on('pageerror', lambda error: errors.append(str(error)))
    providers = [{'id': f'fixture-{i}', 'name': f'Provider {i}'} for i in range(3)]

    def fixture(route):
        req = route.request
        if req.url == url + '/_hm/profiles':
            route.fulfill(json=providers, headers={'X-Profile-Revisions':
                          '{"fixture-0":"test","fixture-1":"test","fixture-2":"test"}'})
        elif req.url in [url + f'/_hm/{p["id"]}/v1/models' for p in providers]:
            calls.append(req.url)
            route.fulfill(json={'data': [{'id': 'gpt-5'}, {'id': 'deepseek-v4.1-flash-n'}]})
        elif req.url == url + '/' or req.url.startswith(url + '/static/'):
            route.continue_()
        else:
            errors.append('Unexpected request: ' + req.url)
            route.abort()

    page.route('**/*', fixture)
    page.goto(url)
    page.locator('button[class*=modelPicker]').first.wait_for()
    page.get_by_role('button', name='设置', exact=True).click()
    page.get_by_role('tab', name='模型与 API').click()
    panel = page.get_by_role('tabpanel')
    catalogs = panel.locator('details')
    opened = panel.locator('details[open]')
    expect(catalogs).to_have_count(3)
    expect(opened).to_have_count(0)

    def assert_open(index):
        expect(opened).to_have_count(1)
        expect(catalogs.nth(index)).to_have_attribute('open', '')
        expect(panel.get_by_role('searchbox', name='搜索模型')).to_have_count(1)
        expect(panel.locator('[data-model]')).to_have_count(2)

    # Switch before the browser dispatches the queued toggle events.
    states = catalogs.evaluate_all('''items => {
        items[0].querySelector('summary').click()
        items[1].querySelector('summary').click()
        return items.map(item => item.open)
    }''')
    assert states == [False, True, False], states
    assert_open(1)

    for width in (1280, 390):
        page.set_viewport_size({'width': width, 'height': 820})
        for index in (0, 1, 2, 0, 2, 1):
            catalogs.nth(index).locator('summary').click()
            assert_open(index)
        catalogs.nth(1).locator('summary').click()
        expect(opened).to_have_count(0)
        expect(panel.locator('[data-model]')).to_have_count(0)

    catalogs.nth(0).locator('summary').press('Enter')
    assert_open(0)
    catalogs.nth(1).locator('summary').press('Space')
    assert_open(1)
    show = opened.get_by_role('switch', name='显示 gpt-5', exact=True)
    show.uncheck()
    expect(show).not_to_be_checked()
    catalogs.nth(2).locator('summary').click()
    assert_open(2)
    catalogs.nth(1).locator('summary').click()
    assert_open(1)
    expect(show).not_to_be_checked()
    expect(catalogs.nth(1).locator('summary')).to_have_text('模型目录 (1 / 2)')
    with page.expect_response(url + '/_hm/fixture-1/v1/models'):
        panel.get_by_role('button', name='刷新', exact=True).nth(1).click()
    expect(catalogs.nth(1).locator('summary')).to_have_text('模型目录 (1 / 2)')
    assert_open(1)

    expect(panel).to_have_css('scroll-snap-type', 'y mandatory')
    opened.get_by_role('button', name='gpt-5 · 高级设置').click()
    expect(panel).to_have_css('scroll-snap-type', 'none')
    back = panel.get_by_role('button', name='‹ 返回')
    expect(back).to_be_in_viewport(ratio=1)
    for width, height in [(1440, 900), (1280, 720)]:
        page.set_viewport_size({'width': width, 'height': height})
        assert panel.evaluate('p => p.scrollHeight === p.clientHeight'), (width, height)
    panel.locator('summary').click()
    expect(back).to_be_in_viewport(ratio=1)
    panel.evaluate('p => p.scrollTop = 120')
    expect(panel).to_have_js_property('scrollTop', 120)
    back.click()
    expect(panel).to_have_css('scroll-snap-type', 'y mandatory')
    assert len(calls) == 4, calls
    assert not errors, errors
    page.close()


def check(browser, url):
    page = browser.new_page(locale='zh-CN', color_scheme='dark', reduced_motion='reduce')
    page.set_default_timeout(5000)
    out = Path('tmp/model-catalog')
    out.mkdir(exist_ok=True, parents=True)
    errors, calls = [], []
    page.on('pageerror', lambda error: errors.append(str(error)))
    api = url + '/_hm/fixture/v1/'
    catalog = [
        {'id': 'gpt-5', 'reasoning_efforts': ['none', 'low', 'medium', 'high'],
         'context_window': 100000, 'max_output_tokens': 5000},
        {'id': 'claude-test', 'supported_endpoints': ['/v1/messages'],
         'capabilities': {'thinking_protocol': 'anthropic-budget'}},
        {'id': 'deepseek-v4.1-flash-n'}, {'id': 'glm-denied'},
        {'id': 'custom-paint', 'supported_endpoint_types': ['openai-images']},
        {'id': 'Z-Image'}, {'id': 'qwen-' + 'long-model-id-' * 12},
    ]
    deny = False
    billing = False

    def fixture(route):
        req = route.request
        if req.url == url + '/_hm/profiles':
            route.fulfill(json=[{'id': 'fixture', 'name': 'Fixture provider'}],
                          headers={'X-Profile-Revisions': '{"fixture":"test"}'})
        elif req.url == api + 'models':
            route.fulfill(json={'data': catalog})
        elif req.url.startswith(api) and req.method == 'POST':
            path, body = req.url[len(api):], req.post_data_json
            calls.append((path, body))
            model = body['model']
            if billing:
                route.fulfill(status=402, json={'error':{'message':'Payment required'}})
            elif model == 'gpt-5' and path == 'responses' and deny:
                route.fulfill(status=401, json={'error':{'message':'private fixture'}})
            elif model == 'gpt-5' and path == 'responses' and not deny:
                route.fulfill(content_type='text/event-stream',body=(
                    'data: {"type":"response.output_text.delta","delta":"OK"}\n\n'
                    'data: {"type":"response.completed"}\n\n'))
            elif model == 'claude-test' and path == 'messages':
                route.fulfill(content_type='text/event-stream', body=(
                    'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"OK"}}\n\n'
                    'data: {"type":"message_stop"}\n\n'))
            elif model.startswith(('deepseek', 'qwen')) and path == 'chat/completions':
                route.fulfill(content_type='text/event-stream',
                              body='data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n')
            elif model == 'custom-paint' and path == 'images/generations':
                route.fulfill(json={'data':[{'url':'https://example.invalid/pic'}]})
            elif model == 'Z-Image' and path == 'images/generations':
                route.fulfill(json={'data':[]})
            else:
                route.fulfill(status=404,json={'error':{'message':'Not available'}})
        elif req.url == url + '/' or req.url.startswith(url + '/static/'):
            route.continue_()
        else:
            errors.append('Unexpected request: ' + req.url)
            route.abort()

    page.route('**/*', fixture)
    page.goto(url)
    panel = page.get_by_role('tabpanel')
    picker = page.get_by_role('dialog', name='选择模型', exact=True)
    confirm = page.get_by_role('dialog', name='自动检测协议', exact=True)
    trigger = page.locator('button[class*=modelPicker]').first

    def click(root, name):
        root.get_by_role('button', name=name, exact=True).click()

    def open_catalog():
        trigger.wait_for()
        click(page, '设置')
        page.get_by_role('tab', name='模型与 API').click()
        panel.locator('summary').first.click()
        expect(panel.locator('[data-model]')).to_have_count(len(catalog))

    def row(model):
        return panel.locator('[data-model="'+model+'"]')

    def saved_budget(model):
        return page.evaluate("""model => {
            const params = JSON.parse(localStorage.getItem('haohanyh-harness:model-parameters-v1'))
            const key = Object.keys(params).find(k => k.startsWith('[') && JSON.parse(k).at(-1) === model)
            return params[key].contextBudget
        }""", model)

    open_catalog()
    gpt = row('gpt-5')
    show = gpt.get_by_role('switch', name='显示 gpt-5')
    think = gpt.get_by_role('switch', name='思考 gpt-5')
    effort = gpt.get_by_role('combobox')
    slider = gpt.get_by_role('slider', name='上下文窗口 gpt-5')
    claude = row('claude-test')
    expect(claude).to_contain_text('待验证')
    expect(row('custom-paint').get_by_role('slider')).to_have_count(0)
    expect(gpt.get_by_role('spinbutton')).to_have_count(0)
    expect(gpt.locator('button[aria-pressed]')).to_have_text(['65535', '277K', '400K', '1M'])
    expect(claude.locator('button[aria-pressed]')).to_have_text(['65535', '200K', '400K', '1M'])
    expect(slider).to_have_attribute('min', '0')
    expect(slider).to_have_attribute('max', '3')
    expect(slider).to_have_attribute('step', '1')
    expect(slider).to_have_attribute('aria-valuetext', '65535')
    box = slider.bounding_box()
    page.mouse.move(box['x'] + 4, box['y'] + box['height'] / 2)
    page.mouse.down()
    page.mouse.move(box['x'] + box['width'] * .61, box['y'] + box['height'] / 2, steps=10)
    page.mouse.up()
    expect(slider).to_have_attribute('aria-valuetext', '400K')
    assert saved_budget('gpt-5') == 400000
    slider.press('ArrowRight')
    expect(slider).to_have_attribute('aria-valuetext', '1M')
    assert saved_budget('gpt-5') == 1000000
    slider.press('Home')
    expect(slider).to_have_attribute('aria-valuetext', '65535')
    assert saved_budget('gpt-5') == 65535
    click(gpt, '277K')
    expect(slider).to_have_value('1')
    assert saved_budget('gpt-5') == 277000
    click(claude, '200K')
    expect(claude.get_by_role('slider')).to_have_attribute('aria-valuetext', '200K')
    assert saved_budget('claude-test') == 200000
    think.click()
    expect(effort).to_have_value('medium')
    effort.select_option('high')
    think.click()
    expect(effort).to_have_value('none')
    think.click()
    expect(effort).to_have_value('high')
    show.click()
    expect(show).not_to_be_checked()
    show.click()
    expect(show).to_be_checked()
    page.get_by_role('switch',name='思考 claude-test').click()
    amount = page.get_by_role('spinbutton', name='思考预算 claude-test')
    amount.fill('2010')
    amount.press('Enter')
    expect(amount).to_have_value('2010')
    alias = row('glm-denied')
    expect(alias.get_by_role('combobox').locator('option[value="qwen-toggle"]')).to_have_text('Qwen 思考开关')
    alias.get_by_role('combobox').select_option('qwen-toggle')
    alias.get_by_role('switch', name='思考 glm-denied').click()
    expect(alias.get_by_role('combobox')).to_have_value('on')
    alias.get_by_role('combobox').select_option('reset')
    expect(alias.get_by_role('switch', name='思考 glm-denied')).to_have_count(0)
    click(panel,'自动检测')
    expect(confirm).to_contain_text('可能计费')
    expect(confirm.get_by_label('文本模型并发数')).to_have_value('4')
    expect(confirm.get_by_role('checkbox')).not_to_be_checked()
    click(confirm,'取消')
    assert not calls
    click(panel,'选择模型')
    click(picker,'自动检测')
    confirm.get_by_role('checkbox').check()
    click(confirm,'开始检测')
    expect(picker.get_by_role('button',name='更新列表')).to_be_enabled()
    expect(picker.get_by_role('checkbox',name='glm-denied')).not_to_be_checked()
    expect(picker.get_by_role('checkbox',name='Z-Image')).not_to_be_checked()
    expect(picker.get_by_role('checkbox',name='custom-paint')).to_be_checked()
    expect(picker.get_by_role('checkbox',name='claude-test')).to_be_checked()
    expect(picker.get_by_role('checkbox',name='gpt-5')).to_be_checked()
    expect(picker).to_contain_text('✓ Responses')
    expect(picker).to_contain_text('✓ Anthropic')
    expect(picker).to_contain_text('✓ Chat Completions')
    expect(picker).to_contain_text('✓ Images')
    expect(picker).to_contain_text('404 · 模型不可用')
    # A successful fallback counts as one pass, even when the first protocol failed.
    expect(page.get_by_role('status').filter(has_text='打开设置查看')).to_contain_text(
        'Fixture provider 模型检测完成，5 个通过，2 个未通过。')
    picker.screenshot(path=out/'selection.png')
    click(picker,'更新列表')
    expect(panel.locator('summary').first).to_have_text('模型目录 (5 / 7)')
    expect(gpt).to_contain_text('✓ Responses')
    expect(row('glm-denied').get_by_role('switch',name='显示 glm-denied')).not_to_be_checked()
    expect(row('Z-Image')).to_contain_text('未返回图片')
    assert [p for p,b in calls if b['model']=='gpt-5']==['chat/completions','responses']
    assert [p for p,b in calls if b['model']=='claude-test']==['messages']
    assert [p for p,b in calls if b['model']=='custom-paint']==['images/generations']
    assert [p for p,b in calls if b['model']=='Z-Image']==['images/generations']
    page.reload()
    open_catalog()
    expect(slider).to_have_attribute('aria-valuetext', '277K')
    expect(gpt.get_by_role('button',name='277K')).to_have_attribute('aria-pressed', 'true')
    expect(claude.get_by_role('slider')).to_have_attribute('aria-valuetext', '200K')
    expect(effort).to_have_value('high')
    expect(amount).to_have_value('2010')
    expect(gpt).to_contain_text('✓ Responses')
    for width in [320,360,390,450,520,620,768,860,1280]:
        page.set_viewport_size({'width':width,'height':820})
        assert panel.evaluate('''p=> [p,...p.querySelectorAll('[data-model]')].every(
           e=>e.scrollWidth<=e.clientWidth+1)'''),width
        if width in (360,520,1280):
            panel.screenshot(path=out/(str(width)+'.png'),animations='disabled')
    click(gpt,'gpt-5 · 高级设置')
    expect(panel).to_contain_text('OpenAI Responses')
    expect(panel).to_contain_text('OpenAI Chat Completions · 404')
    budget = panel.get_by_label('上下文预算')
    expect(budget).to_have_value('277000')
    expect(budget.locator('option')).to_have_text(['推荐', '65535', '277K', '400K', '1M'])
    expect(panel).to_contain_text('有效输入 · 252000')
    budget.select_option(label='400K')
    click(panel, '保存')
    expect(panel.get_by_role('status')).to_have_text('已保存')
    expect(panel).to_contain_text('有效输入 · 252000')
    page.keyboard.press('Escape')
    trigger.click()
    page.get_by_role('menuitem',name='模型').first.click()
    page.get_by_role('menuitemradio',name='gpt-5',exact=True).click()
    editor = page.locator('#chat-input')
    editor.fill('A real chat turn')
    with page.expect_request(api+'responses'):
        editor.press('Enter')
    expect(page.get_by_text('OK',exact=True)).to_be_visible()
    assert calls[-1][1]['reasoning']=={'effort':'high','summary':'auto'}
    assert calls[-1][1]['max_output_tokens']==128000
    deny=True
    open_catalog()
    click(gpt,'检测协议 gpt-5')
    click(confirm,'开始检测')
    # The last fallback returns 404. Keep the actionable provider error from Responses.
    expect(gpt).to_contain_text('401 · 密钥无效或无权限')
    expect(page.get_by_role('status').filter(has_text='打开设置查看')).to_contain_text(
        'gpt-5 · 密钥无效或无权限 · HTTP 401')
    expect(show).not_to_be_checked()
    expect(gpt).not_to_contain_text('✓')
    billing = True
    before = len(calls)
    click(panel, '自动检测')
    confirm.get_by_label('文本模型并发数').select_option('1')
    click(confirm, '开始检测')
    expect(panel.get_by_role('alert')).to_contain_text('提供商返回 402，请检查账户余额、密钥额度和套餐')
    expect(page.get_by_role('status').filter(has_text='打开设置查看')).to_contain_text(
        'glm-denied · 请检查计费与额度 · HTTP 402')
    # Batch detection skips verified models and stops at the first billing error.
    expect(claude).to_contain_text('✓ Anthropic')
    expect(row('glm-denied')).to_contain_text('402 · 请检查计费与额度')
    expect(row('glm-denied').get_by_role('switch', name='显示 glm-denied')).not_to_be_checked()
    expect(row('deepseek-v4.1-flash-n')).to_contain_text('✓ Chat Completions')
    assert len(calls) == before + 1
    # Older builds persisted HTTP 402 as "unavailable". Reloading must also fix these labels.
    page.evaluate("""() => {
        const key = 'haohanyh-harness:connections'
        const saved = JSON.parse(localStorage.getItem(key))
        const check = saved.managed[0].checks.find(c => c.httpStatus === 402)
        if (check.status !== 'billing') throw Error('missing billing classification')
        check.status = 'unavailable'
        localStorage.setItem(key, JSON.stringify(saved))
    }""")
    page.reload()
    open_catalog()
    expect(row('glm-denied')).to_contain_text('402 · 请检查计费与额度')
    assert len(calls) == before + 1
    click(panel, '自动检测')
    expect(confirm.get_by_label('文本模型并发数')).to_have_value('1')
    click(confirm, '取消')
    # Legacy values snap visually, but should only change when the user chooses a preset.
    page.evaluate("""() => {
        const key = 'haohanyh-harness:model-parameters-v1'
        const params = JSON.parse(localStorage.getItem(key))
        Object.values(params).find(p => p.contextBudget === 400000).contextBudget = 380427
        localStorage.setItem(key, JSON.stringify(params))
    }""")
    page.reload()
    open_catalog()
    expect(slider).to_have_attribute('aria-valuetext', '400K')
    assert saved_budget('gpt-5') == 380427
    click(gpt, '400K')
    assert saved_budget('gpt-5') == 400000
    assert not errors,errors
    page.close()


def check_background_detection(browser, url):
    page = browser.new_page(locale='zh-CN', reduced_motion='reduce')
    page.set_default_timeout(5000)
    pending, calls, errors = [], [], []
    page.on('pageerror', lambda error: errors.append(str(error)))
    api = url + '/_hm/fixture/v1/'
    custom = url + '/_hm/custom/'
    images = ['gpt-image-2', 'Z-Image']

    def fixture(route):
        req = route.request
        if req.url == url + '/_hm/profiles':
            route.fulfill(json=[{'id': 'fixture', 'name': 'Images'}],
                          headers={'X-Haohanyh-Proxy': '1', 'X-Profile-Revisions': '{"fixture":"test"}'})
        elif req.url in (api + 'models', custom + 'models'):
            route.fulfill(json={'data': images})
        elif req.url in (api + 'images/generations', custom + 'images/generations'):
            calls.append(req.post_data_json['model'])
            pending.append(route)
        elif req.url == url + '/' or req.url.startswith(url + '/static/'):
            route.continue_()
        else:
            errors.append(req.url)
            route.abort()

    page.route('**/*', fixture)
    page.goto(url)
    panel = page.get_by_role('tabpanel')
    picker = page.get_by_role('dialog', name='选择模型', exact=True)
    confirm = page.get_by_role('dialog', name='自动检测协议', exact=True)
    notice = page.get_by_role('status').filter(
        has=page.get_by_role('button', name='打开设置查看', exact=True))

    def click(name, root=page):
        root.get_by_role('button', name=name, exact=True).click()

    def settings():
        click('设置')
        page.get_by_role('tab', name='模型与 API').click()

    def outside(dialog):
        page.mouse.click(4, 4)
        expect(dialog).to_be_hidden()

    def start(base):
        click('自动检测', picker)
        with page.expect_request(base + 'images/generations'):
            click('开始检测', confirm)
        expect(picker).to_contain_text('停止 0 / 2')

    settings()
    click('选择模型')
    click('自动检测', picker)
    outside(confirm)
    assert not calls
    # A provider limit stops the batch, even if the picker and settings are both closed.
    start(api)
    outside(picker)
    outside(panel)
    pending.pop(0).fulfill(status=429, json={'error': {'message': 'private fixture'}})
    expect(notice).to_contain_text('Images 模型检测已停止，0 个通过，1 个未通过，1 个未完成。')
    expect(notice).to_contain_text('gpt-image-2 · 服务限流 · HTTP 429')
    expect(notice).not_to_contain_text('private fixture')
    click('打开设置查看', notice)
    expect(notice).to_be_hidden()
    click('查看检测结果')
    expect(picker).to_contain_text('提供商限流')
    click('取消', picker)
    assert calls == [images[0]]
    calls.clear()
    click('选择模型')
    start(api)
    outside(picker)
    expect(panel).to_contain_text('后台检测中 0 / 2')
    outside(panel)
    # Only the first request was in flight when both dialogs closed.
    with page.expect_request(api + 'images/generations'):
        pending.pop(0).fulfill(json={'data': [{'url': 'https://example.invalid/image'}]})
    settings()
    click('选择模型')
    expect(picker).to_contain_text('停止 1 / 2')
    expect(picker.get_by_role('checkbox', name=images[0])).to_be_checked()
    expect(picker.get_by_role('button', name='更新列表')).to_be_disabled()
    page.keyboard.press('Escape')
    expect(picker).to_be_hidden()
    page.get_by_role('tab', name='数据管理').click()
    pending.pop(0).fulfill(json={'data': []})
    expect(notice).to_contain_text('Images 模型检测完成，1 个通过，1 个未通过。')
    expect(notice).to_contain_text('Z-Image · 未返回图片')
    click('打开设置查看', notice)
    expect(notice).to_be_hidden()
    expect(panel.locator('summary')).to_have_text('模型目录 (2)')
    click('查看检测结果')
    expect(picker).to_contain_text('检测完成 2 / 2 · 通过 1 · 未通过 1')
    expect(picker).to_contain_text('未返回图片')
    outside(picker)
    click('选择模型')
    expect(picker).to_contain_text('检测完成 2 / 2 · 通过 1 · 未通过 1')
    expect(picker.get_by_role('checkbox', name=images[0])).to_be_checked()
    click('更新列表', picker)
    expect(panel.locator('summary')).to_have_text('模型目录 (1 / 2)')
    assert calls == images

    # Catalog checks commit directly even after the catalog unmounts.
    panel.locator('summary').click()
    click('检测协议 Z-Image')
    with page.expect_request(api + 'images/generations'):
        click('开始检测', confirm)
    panel.locator('summary').click()
    expect(panel).to_contain_text('后台检测中 0 / 1')
    outside(panel)
    pending.pop(0).fulfill(json={'data': [{'url': 'https://example.invalid/image'}]})
    expect(notice).to_contain_text('Images 模型检测完成。')
    expect(notice).not_to_contain_text('未通过')
    click('打开设置查看', notice)
    expect(panel.locator('summary')).to_have_text('模型目录 (2)')

    # New providers have no saved connection ID. Resume the original editor and
    # keep its key and selections in memory until the user explicitly saves.
    click('＋ 添加提供商')
    click('自定义模型 API')
    page.get_by_label('Provider ID', exact=True).fill('unsaved-images')
    page.get_by_label('显示名称').fill('Unsaved images')
    page.locator('input[type=url]').fill('https://fixture.invalid')
    page.get_by_label('API Key', exact=True).fill('test-token')
    click('获取可用模型')
    start(custom)
    outside(picker)
    click('获取可用模型')
    expect(picker).to_contain_text('停止 0 / 2')
    click('后台检测', picker)
    outside(panel)
    settings()
    expect(panel).to_contain_text('Unsaved images')
    click('后台检测中 0 / 2')
    click('停止 0 / 2', picker)
    expect(picker).to_contain_text('已停止 0 / 2')
    expect(notice).to_be_hidden()
    expect(picker.locator('input:checked')).to_have_count(0)
    click('取消', picker)
    expect(page.get_by_label('显示名称')).to_have_value('Unsaved images')
    assert calls == [*images, images[1], images[0]]
    # Release the intercepted route after the page has stopped the batch.
    pending.pop(0).abort('aborted')
    click('获取可用模型')
    start(custom)
    outside(picker)
    outside(panel)
    with page.expect_request(custom + 'images/generations'):
        pending.pop(0).fulfill(json={'data': []})
    settings()
    expect(panel).to_contain_text('后台检测中 1 / 2')
    pending.pop(0).fulfill(json={'data': [{'url': 'https://example.invalid/image'}]})
    expect(notice).to_contain_text('Unsaved images 模型检测完成，1 个通过，1 个未通过。')
    click('查看检测结果')
    expect(picker.get_by_role('checkbox', name=images[1])).to_be_checked()
    click('更新列表', picker)
    expect(page.get_by_label('显示名称')).to_have_value('Unsaved images')
    click('创建提供商', panel)
    expect(panel.locator('summary').last).to_have_text('模型目录 (1 / 2)')
    expect(panel.get_by_role('group', name='Unsaved images')).to_be_visible()
    assert calls == [*images, images[1], images[0], *images]
    assert not errors, errors
    page.close()


def check_passkey_unlock(browser, url):
    page = browser.new_page(locale='zh-CN', reduced_motion='reduce')
    page.set_default_timeout(5000)
    page.add_init_script('''
        Object.defineProperty(navigator, 'credentials', {value: {
            create: async () => ({rawId: new Uint8Array([1, 2, 3]).buffer,
                getClientExtensionResults: () => ({prf: {enabled: true}})}),
            get: async () => ({getClientExtensionResults: () => ({
                prf: {results: {first: new Uint8Array(32).fill(19).buffer}}
            })})
        }})
    ''')
    calls, errors, pending = [], [], []
    page.on('pageerror', lambda error: errors.append(str(error)))
    models = {'data': ['deepseek-flash', 'deepseek-v4-pro']}

    def fixture(route):
        req = route.request
        if req.url == url + '/_hm/profiles':
            route.fulfill(json=[], headers={'X-Haohanyh-Proxy': '1'})
        elif req.url == url + '/' or req.url.startswith(url + '/static/'):
            route.continue_()
        elif req.url.startswith(url + '/_hm/custom/'):
            calls.append((req.method, req.url.split('/')[-1]))
            if req.url.endswith('/models'):
                if len(calls) == 1:
                    route.fulfill(json=models)
                else:
                    pending.append(route)
            elif req.url.endswith('/chat/completions'):
                route.fulfill(content_type='text/event-stream',
                              body='data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n')
            else:
                route.abort()
        else:
            errors.append(req.url)
            route.abort()

    page.route('**/*', fixture)
    page.goto(url)
    panel = page.get_by_role('tabpanel')
    row = panel.locator('[data-model="deepseek-flash"]')

    def click(name):
        page.get_by_role('button', name=name, exact=True).click()

    def settings():
        click('设置')
        page.get_by_role('tab', name='模型与 API').click()

    settings()
    click('＋ 添加提供商')
    page.get_by_text('高级设置', exact=True).click()
    expect(page.get_by_label('连接名称')).to_have_value('DeepSeek')
    page.locator('input[type=url]').fill('https://fixture.invalid')
    page.get_by_label('API Key', exact=True).fill('fixture-only')
    click('保存')
    expect(panel).to_contain_text('密钥仅此标签页')
    panel.locator('summary').click()
    click('检测协议 deepseek-flash')
    click('开始检测')
    expect(row).to_contain_text('✓ Chat Completions')
    page.get_by_role('tab', name='数据管理').click()
    toggle = page.get_by_role('switch', name='是否密钥保存在浏览器内')
    toggle.locator('..').click()
    click('完成密钥设置')
    expect(toggle).to_be_checked()
    click('重新解锁 Passkey 的条件')
    page.get_by_role('option', name='关闭当前页面').click()
    page.reload()
    unlock = page.get_by_role('button', name='使用 Passkey 解锁', exact=True)
    expect(unlock).to_be_visible()
    assert calls == [('GET', 'models'), ('POST', 'completions')]
    unlock.click()
    settings()
    expect(panel).to_contain_text('检测中…')
    expect(panel).not_to_contain_text('密钥保存在此浏览器')
    expect(panel).not_to_contain_text('密钥仅此标签页')
    panel.locator('summary').click()
    expect(row).to_contain_text('✓ Chat Completions')
    pending.pop().fulfill(json=models)
    expect(panel).to_contain_text('连接正常')
    expect(row).to_contain_text('✓ Chat Completions')
    expect(panel.locator('[data-model="deepseek-v4-pro"]')).to_contain_text('待验证')
    assert calls == [('GET', 'models'), ('POST', 'completions'), ('GET', 'models')]
    assert not errors, errors
    page.close()


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Static, directory='dist')) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                chrome = pw.chromium.launch(channel='chrome', headless=True)
                check_openai_efforts(chrome, f'http://127.0.0.1:{server.server_port}')
                check_local_limits(chrome, f'http://127.0.0.1:{server.server_port}')
                check_accordion(chrome, f'http://127.0.0.1:{server.server_port}')
                check_background_detection(chrome, f'http://127.0.0.1:{server.server_port}')
                check_passkey_unlock(chrome, f'http://127.0.0.1:{server.server_port}')
                check(chrome, f'http://127.0.0.1:{server.server_port}')
                chrome.close()
        finally:
            server.shutdown()
    print('Model catalog browser checks passed')
