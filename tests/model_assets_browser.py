"""Run against a static build with isolated storage and no upstream APIs."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from threading import Thread
from playwright.sync_api import expect, sync_playwright


class Static(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def check(browser, url):
    page = browser.new_page(locale='zh-CN', viewport={'width': 1280, 'height': 800})
    page.set_default_timeout(5000)
    errors = []
    profiles = []
    page.on('pageerror', lambda e: errors.append(str(e)))

    def fixture(route):
        address = route.request.url
        if address == url + '/_hm/profiles':
            route.fulfill(json=profiles, headers={'X-Profile-Revisions': json.dumps({p['id']: '1234567890abcdef12345678' for p in profiles})})
        elif address in (url + '/_hm/custom/models', 'https://example.test/v1/models'):
            assert route.request.headers.get('authorization') == 'Bearer replacement-fixture'
            route.fulfill(json={'data': source['providers'][0]['models']})
        elif address.startswith(url + '/_hm/') and address.endswith('/v1/models'):
            size = {'work': 17, 'home_2': 8, 'backup': 5}[address.split('/')[-3]]
            route.fulfill(json={'data': [{'id': 'gpt-test-' + str(i)} for i in range(size)]})
        elif address == url + '/' or address.startswith(url + '/static/'):
            route.continue_()
        else:
            errors.append('Unexpected request ' + address)
            route.abort()

    page.route('**/*', fixture)
    page.goto(url)
    out = Path('tmp/model-assets-browser')
    out.mkdir(exist_ok=True, parents=True)

    def button(name):
        return page.get_by_role('button', name=name, exact=True)

    def open_data():
        page.locator('textarea:visible').first.wait_for()
        button('设置').click()
        page.get_by_role('tab', name='数据管理').click()

    def upload(data):
        page.locator('input[accept*=".magpie-backup"]').set_input_files(data)

    def check_layout(dialog):
        dialog.evaluate('el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
        issues = dialog.evaluate('''el => [el, ...el.querySelectorAll('div,section')].filter(x => {
          const rect = x.getBoundingClientRect()
          return rect.top < -1 || rect.bottom > innerHeight+1 || (x !== el.firstElementChild && x.scrollWidth > x.clientWidth+1) ||
            x.scrollHeight > x.clientHeight+1 || ['auto','scroll'].includes(getComputedStyle(x).overflowY)
        }).map(x=>[x.className, x.clientWidth,x.scrollWidth,x.clientHeight,x.scrollHeight])''')
        assert not issues, issues

    def saved():
        return page.evaluate('JSON.parse(localStorage.getItem("haohanyh-harness:connections")).custom')

    def check_temporary_key():
        assert len(saved()) == 1 and saved()[0]['key'] == ''
        assert not page.evaluate('sessionStorage.getItem("haohanyh-harness:connection-keys")')

    source = {'providers': [
        {'id': 'demo', 'name': 'Demo', 'chat': 'https://example.test/v1',
         'models': ['gpt-5', 'custom-' + 'x' * 90], 'key': 'browser-fixture'},
        {'id': 'second', 'name': 'Second', 'anthropic': 'https://second.test',
         'models': ['claude-demo'], 'key': 'not-selected'},
        {'id': 'broken', 'chat': 'not a URL', 'key': 'invalid-fixture'},
    ]}
    data = {'name': 'providers.json', 'mimeType': 'application/json', 'buffer': json.dumps(source).encode()}
    open_data()
    expect(button('导出模型')).to_be_disabled()
    dialog = page.get_by_role('dialog', name='导入模型与 API', exact=True)
    upload(data)
    expect(dialog).to_contain_text('已跳过 1 条')
    assert 'browser-fixture' not in dialog.inner_text() and not saved()
    page.keyboard.press('Escape')
    expect(dialog).to_be_hidden()
    assert not saved()
    upload(data)
    dialog.get_by_role('checkbox', name='Second').uncheck()
    button('2 个模型').click()
    catalog = page.get_by_role('dialog', name='模型目录', exact=True)
    expect(catalog).to_contain_text('gpt-5')
    check_layout(catalog)
    page.keyboard.press('Escape')
    check_layout(dialog)
    page.screenshot(path=out/'preview.png')
    button('确认导入').click()
    expect(dialog).to_be_hidden()
    # Temporary keys are only available in memory for this export.
    check_temporary_key()
    page.screenshot(path=out/'data.png')
    export = page.get_by_role('dialog', name='导出模型与 API', exact=True)
    download_button = export.get_by_role('button', name='下载', exact=True)
    page.set_viewport_size({'width': 360, 'height': 740})
    page.screenshot(path=out/'data-mobile.png')
    for fmt in ['native', 'cc-switch', 'magpie']:
        button('导出模型').click()
        export.locator('select').select_option(fmt)
        if fmt == 'cc-switch':
            expect(export).to_contain_text('替换整个数据库')
            export.get_by_role('checkbox', name='以明文导出').check()
        if fmt == 'magpie':
            export.get_by_label('Magpie 备份口令').fill('test-password')
            expect(download_button).to_be_disabled()
            export.get_by_label('再次输入口令').fill('test-password')
            export.get_by_role('checkbox', name='加密导出').check()
        check_layout(export)
        page.screenshot(path=out/(fmt+'.png'))
        with page.expect_download() as download:
            download_button.click()
        path = out/download.value.suggested_filename
        download.value.save_as(path)
        assert ('browser-fixture' in path.read_text('utf-8')) == (fmt == 'cc-switch')
        upload(path)
        if fmt == 'magpie':
            password = dialog.get_by_label('Magpie 备份口令')
            password.fill('bad')
            button('解密并预览').click()
            expect(dialog).to_contain_text('口令不正确')
            password.fill('test-password')
            button('解密并预览').click()
        expect(dialog).to_contain_text('Demo')
        check_layout(dialog)
        if fmt == 'native':
            expect(dialog).to_contain_text('需补填密钥')
            button('取消').click()
        else:
            button('确认导入').click()
        expect(dialog).to_be_hidden()
        assert len(saved()) == 1
    page.evaluate('localStorage.clear(), sessionStorage.clear()')
    page.set_viewport_size({'width': 1280, 'height': 800})
    page.reload()
    open_data()
    native = json.loads((out/'haohanyh-models.json').read_text('utf-8'))
    native['connections'][0]['catalog'] = [{'id': 'gpt-5', 'capabilities': {
        'contextWindow': 4096, 'maxInputTokens': 128, 'maxOutputTokens': 256,
    }}]
    native['connections'][0]['profiles'] = [{
        'id': 'gpt-5', 'manual': {'supportsVision': False}, 'params': {'maxOutputTokens': 1536},
    }]
    upload({'name': 'restore.json', 'mimeType': 'application/json', 'buffer': json.dumps(native).encode()})
    button('确认导入').click()
    expect(dialog).to_be_hidden()
    assert saved()[0]['key'] == ''
    original_id = saved()[0]['id']
    page.get_by_role('tab', name='模型与 API').click()
    expect(button('刷新')).to_be_disabled()
    page.locator('summary').filter(has_text='模型目录').click()
    button('gpt-5 · 高级设置').click()
    expect(page.get_by_role('tabpanel')).to_contain_text('400000')
    expect(page.get_by_role('tabpanel')).to_contain_text('有效 1536')
    button('‹ 返回').click()
    button('编辑').click()
    page.get_by_label('API Key', exact=True).fill('replacement-fixture')
    button('保存').click()
    expect(button('编辑')).to_be_visible()
    check_temporary_key()
    expect(button('刷新')).to_be_enabled()
    page.reload()
    open_data()
    restored = saved()[0]
    assert restored['models'] == source['providers'][0]['models'] and restored['id'] == original_id
    scope = json.dumps([restored.get('providerId', original_id), original_id, '', restored['baseUrl'],
                        restored['protocol'], 'gpt-5'], separators=(',', ':'))
    assert page.evaluate('s => JSON.parse(localStorage["haohanyh-harness:model-overrides"])[s].supportsVision', scope) is False
    page.get_by_role('tab', name='模型与 API').click()
    page.locator('summary').filter(has_text='模型目录').click()
    page.get_by_role('tabpanel').get_by_title('gpt-5', exact=True).first.click()
    expect(page.get_by_role('spinbutton', name='最大输出 Token')).to_have_value('1536')

    profiles.extend({'name': name, 'id': ident, 'baseUrl': 'https://upstream.test/' + ident + '/v1', 'protocol': 'openai'}
                    for ident, name in [('work', 'Work provider'), ('home_2', 'Home provider'), ('backup', 'Backup provider')])
    page.evaluate('localStorage.clear(), sessionStorage.clear()')
    page.emulate_media(color_scheme='dark')
    page.reload()
    open_data()
    expect(button('导出模型')).to_be_enabled()
    button('导出模型').click()
    export.locator('select').select_option('magpie')
    page.set_viewport_size({'width': 551, 'height': 753})
    check_layout(export)
    expect(export.get_by_role('checkbox')).to_have_count(3)
    expect(export).to_contain_text('https://upstream.test/backup/v1')
    page.screenshot(path=out/'managed-providers.png')
    button('17 个模型').click()
    check_layout(catalog)
    catalog.get_by_role('button', name='下一页').click()
    expect(catalog).to_contain_text('gpt-test-16')
    page.keyboard.press('Escape')
    button('取消').click()
    batch = {'providers': [
        {'name': 'Demo ' + str(i), 'chat': 'https://example.test/' + str(i) + '/v1',
         'key': 'placeholder', 'models': ['gpt-5']} for i in range(19)
    ]}
    page.set_viewport_size({'width': 360, 'height': 640})
    upload({'name': 'providers.json', 'mimeType': 'application/json', 'buffer': json.dumps(batch).encode()})
    expect(dialog).to_contain_text('19 / 19')
    check_layout(dialog)
    button('取消全选').click()
    dialog.get_by_role('checkbox').first.check()
    button('下一页').click()
    dialog.get_by_role('checkbox').first.check()
    button('上一页').click()
    expect(dialog.get_by_role('checkbox').first).to_be_checked()
    expect(dialog).to_contain_text('2 / 19')
    button('确认导入').click()
    expect(dialog).to_be_hidden()
    assert len(saved()) == 2
    page.set_viewport_size({'width': 1280, 'height': 800})
    page.evaluate("localStorage.setItem('haohanyh-harness:locale','en-US')")
    page.reload()
    button('Settings').click()
    page.get_by_role('tab', name='Data').click()
    button('Export models').click()
    export_en = page.get_by_role('dialog', name='Export models & APIs', exact=True)
    expect(export_en).to_contain_text('5 / 5')
    for w, h in [(1280, 800), (551, 753), (390, 720), (320, 568), (844, 390)]:
        page.set_viewport_size({'width': w, 'height': h})
        for fmt in ['native', 'cc-switch', 'magpie']:
            export_en.locator('select').select_option(fmt)
            page.screenshot(path=out/('en-' + str(w) + '-' + fmt + '.png'))
            check_layout(export_en)
    assert not errors, errors
    page.close()


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Static, directory='dist')) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                chrome = pw.chromium.launch(channel='chrome', headless=True)
                check(chrome, 'http://127.0.0.1:' + str(server.server_port))
                chrome.close()
        finally:
            server.shutdown()
    print('Model asset transfers passed')
