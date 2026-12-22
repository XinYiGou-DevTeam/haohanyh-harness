"""Check that full-access confirmation protects chat and default permission changes."""
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


URL = 'http://127.0.0.1:8091/'
SCREENSHOT = Path('tmp/permission-confirmation.png')


def fixture(route):
    url = route.request.url
    if url == URL or url.startswith(URL + 'static/'):
        route.continue_()
    elif url == URL + '_hm/profiles':
        route.fulfill(json=[{'id': 'fixture', 'name': 'Fixture', 'protocol': 'openai'}],
                      headers={'X-Profile-Revisions': '{"fixture":"test"}'})
    elif url == URL + '_hm/fixture/v1/models':
        route.fulfill(json={'data': [{'id': 'qwen4-max'}]})
    elif url == URL + '_hm/fixture/v1/chat/completions':
        route.fulfill(content_type='text/event-stream',
                      body='data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n')
    else:
        route.abort()


def check():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome', headless=True)
        context = browser.new_context(locale='zh-CN', viewport={'width': 900, 'height': 560})
        page = context.new_page()
        page.route('**/*', fixture)
        page.set_default_timeout(7000)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.add_init_script(
            "localStorage.setItem('haohanyh-harness:theme-preference', 'dark')"
        )
        page.goto(URL)
        page.locator('#chat-input').wait_for()

        composer = page.locator('main')
        permission = composer.get_by_role('button', name='权限', exact=True)

        def send_mobile_and_check(text, expected):
            expect(permission).to_have_count(0)
            page.locator('#chat-input').fill(text)
            composer.get_by_role('button', name='发送', exact=True).click()
            expect(composer.get_by_text('OK', exact=True)).to_be_visible()
            expect(permission).to_have_count(0)
            # Inspect the permission of the newly created session on desktop.
            page.set_viewport_size({'width': 900, 'height': 560})
            expect(permission).to_contain_text(expected)

        def open_full_access(control):
            control.click()
            page.get_by_role('option', name='完全权限', exact=True).click()
            dialog = page.get_by_role('dialog', name='确认启用完全权限？', exact=True)
            checkbox = dialog.get_by_role('checkbox')
            enable = dialog.get_by_role('button', name='启用完全权限', exact=True)
            expect(checkbox).not_to_be_checked()
            expect(enable).to_be_disabled()
            expect(dialog).to_contain_text('敏感操作')
            return dialog, checkbox, enable

        dialog, checkbox, enable = open_full_access(permission)
        checkbox.check()
        expect(enable).to_be_enabled()
        SCREENSHOT.parent.mkdir(parents=True, exist_ok=True)
        dialog.screenshot(path=str(SCREENSHOT), animations='disabled')
        page.get_by_role('button', name='取消', exact=True).click()
        expect(permission).to_contain_text('每次询问')

        dialog, checkbox, enable = open_full_access(permission)
        checkbox.check()
        enable.click()
        expect(permission).to_contain_text('完全权限')

        permission.click()
        page.get_by_role('option', name='每次询问', exact=True).click()
        expect(permission).to_contain_text('每次询问')

        dialog, checkbox, _enable = open_full_access(permission)
        checkbox.check()
        page.keyboard.press('Escape')
        expect(dialog).not_to_be_visible()
        expect(permission).to_contain_text('每次询问')

        for width in (767, 440, 390, 360, 320):
            page.set_viewport_size({'width': width, 'height': 844})
            expect(permission).to_have_count(0)
            tabs = composer.get_by_role('tablist').bounding_box()
            send = composer.get_by_role('button', name='发送', exact=True).bounding_box()
            assert abs(tabs['y'] - send['y']) < 1 and send['x'] + send['width'] <= width, width
        composer.get_by_role('tab', name='进阶').click()
        expect(permission).to_have_count(0)
        composer.get_by_role('tab', name='对话').click()
        page.get_by_role('button', name='打开边栏', exact=True).click()
        page.get_by_role('button', name='设置', exact=True).click()
        panel = page.get_by_role('tabpanel')
        setting = panel.get_by_role('button', name='权限', exact=True)
        dialog, checkbox, enable = open_full_access(setting)
        bounds = dialog.bounding_box()
        assert bounds is not None and bounds['x'] >= 0 and bounds['x'] + bounds['width'] <= 320, bounds
        checkbox.check()
        enable.click()
        expect(setting).to_contain_text('完全权限')
        expect(panel).to_contain_text('直接修改工作区里的文件')
        page.keyboard.press('Escape')
        page.get_by_role('button', name='收起边栏', exact=True).click()
        send_mobile_and_check('移动端使用设置里的完全权限', '完全权限')

        # Changing the default leaves the existing session alone.
        page.get_by_role('button', name='设置', exact=True).click()
        setting.click()
        page.get_by_role('option', name='每次询问', exact=True).click()
        expect(setting).to_contain_text('每次询问')
        page.keyboard.press('Escape')
        expect(permission).to_contain_text('完全权限')
        page.get_by_role('button', name='开启新对话', exact=True).click()
        expect(permission).to_contain_text('每次询问')
        dialog, checkbox, enable = open_full_access(permission)
        checkbox.check()
        enable.click()
        expect(permission).to_contain_text('完全权限')
        page.set_viewport_size({'width': 767, 'height': 844})
        send_mobile_and_check('移动端忽略桌面草稿的完全权限', '每次询问')
        assert not errors, errors
        page.close()

        english = browser.new_context(locale='en-US', viewport={'width': 768, 'height': 480})
        english_page = english.new_page()
        english_page.route('**/*', fixture)
        english_page.set_default_timeout(7000)
        english_page.goto(URL)
        english_page.locator('#chat-input').wait_for()
        english_permission = english_page.get_by_role('button', name='Permissions', exact=True)
        english_permission.click()
        english_page.get_by_role('option', name='Full access', exact=True).click()
        english_dialog = english_page.get_by_role('dialog')
        english_checkbox = english_dialog.get_by_role('checkbox', name='I understand the risks and want to continue')
        english_enable = english_dialog.get_by_role('button', name='Enable full access', exact=True)
        expect(english_dialog).to_contain_text('external commands')
        expect(english_checkbox).not_to_be_checked()
        expect(english_enable).to_be_disabled()
        english_checkbox.check()
        english_enable.click()
        expect(english_permission).to_contain_text('Full access')
        assert not errors, errors
        print('PASS mobile layout and defaults, desktop overrides, confirmation, cancel and Escape reset')
        english.close()
        browser.close()


if __name__ == '__main__':
    check()
