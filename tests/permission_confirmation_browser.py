"""Check that full-access confirmation protects chat and default permission changes."""
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


URL = 'http://127.0.0.1:8091/'
SCREENSHOT = Path('tmp/permission-confirmation.png')


def check():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome', headless=True)
        context = browser.new_context(locale='zh-CN', viewport={'width': 900, 'height': 560})
        page = context.new_page()
        page.set_default_timeout(7000)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.add_init_script(
            "localStorage.setItem('haohanyh-harness:theme-preference', 'dark')"
        )
        page.goto(URL)
        page.locator('#chat-input').wait_for()

        permission = page.get_by_role('button', name='权限', exact=True)

        def open_full_access():
            permission.click()
            page.get_by_role('option', name='完全权限', exact=True).click()
            dialog = page.get_by_role('dialog')
            checkbox = dialog.get_by_role('checkbox')
            enable = dialog.get_by_role('button', name='启用完全权限', exact=True)
            expect(checkbox).not_to_be_checked()
            expect(enable).to_be_disabled()
            expect(dialog).to_contain_text('敏感操作')
            return dialog, checkbox, enable

        dialog, checkbox, enable = open_full_access()
        checkbox.check()
        expect(enable).to_be_enabled()
        SCREENSHOT.parent.mkdir(parents=True, exist_ok=True)
        dialog.screenshot(path=str(SCREENSHOT), animations='disabled')
        page.get_by_role('button', name='取消', exact=True).click()
        expect(permission).to_contain_text('每次询问')

        dialog, checkbox, enable = open_full_access()
        checkbox.check()
        enable.click()
        expect(permission).to_contain_text('完全权限')

        permission.click()
        page.get_by_role('option', name='每次询问', exact=True).click()
        expect(permission).to_contain_text('每次询问')

        dialog, checkbox, _enable = open_full_access()
        checkbox.check()
        page.keyboard.press('Escape')
        expect(dialog).not_to_be_visible()
        expect(permission).to_contain_text('每次询问')

        page.set_viewport_size({'width': 390, 'height': 844})
        dialog, checkbox, enable = open_full_access()
        bounds = dialog.bounding_box()
        assert bounds is not None and bounds['x'] >= 0 and bounds['x'] + bounds['width'] <= 390, bounds
        checkbox.check()
        enable.click()
        expect(permission).to_contain_text('完全权限')
        permission.click()
        page.get_by_role('option', name='每次询问', exact=True).click()

        page.set_viewport_size({'width': 900, 'height': 560})
        page.get_by_role('button', name='设置', exact=True).click()
        panel = page.get_by_role('tabpanel')
        setting = panel.get_by_role('button', name='权限', exact=True)
        setting.click()
        page.get_by_role('option', name='完全权限', exact=True).click()
        dialog = page.get_by_role('dialog')
        checkbox = dialog.get_by_role('checkbox')
        enable = dialog.get_by_role('button', name='启用完全权限', exact=True)
        expect(checkbox).not_to_be_checked()
        expect(enable).to_be_disabled()
        checkbox.check()
        enable.click()
        expect(setting).to_contain_text('完全权限')
        expect(panel).to_contain_text('直接修改工作区里的文件')
        assert not errors, errors
        page.close()

        english = browser.new_context(locale='en-US', viewport={'width': 640, 'height': 480})
        english_page = english.new_page()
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
        print('PASS Chinese and English, mobile and desktop, required acknowledgement, cancel and Escape reset')
        english.close()
        browser.close()


if __name__ == '__main__':
    check()
