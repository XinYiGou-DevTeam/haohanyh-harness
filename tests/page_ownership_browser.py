"""Verify that the newest local app tab stays usable and older tabs are locked."""
from playwright.sync_api import expect, sync_playwright

URL = 'http://127.0.0.1:8091/'


def check(browser):
    context = browser.new_context(locale='zh-CN', service_workers='block')
    first = context.new_page()
    second = context.new_page()
    third = context.new_page()
    try:
        first.goto(URL)
        first.get_by_role('heading', name='今天想聊些什么？').wait_for()

        second.goto(URL)
        expect(second.get_by_role('heading', name='今天想聊些什么？')).to_be_visible()
        expect(first.get_by_role('dialog')).to_contain_text(
            '您当前浏览器已打开了同样页面，该页面已旧，请刷新。'
        )
        expect(first.get_by_role('button', name='刷新页面')).to_be_visible()
        assert first.locator('#root').get_attribute('inert') is not None
        assert second.locator('#root').get_attribute('inert') is None

        third.goto(URL)
        expect(second.get_by_role('dialog')).to_contain_text('该页面已旧，请刷新。')
        assert third.locator('#root').get_attribute('inert') is None

        first.get_by_role('button', name='刷新页面').click()
        expect(first.get_by_role('dialog')).to_have_count(0)
        assert first.locator('#root').get_attribute('inert') is None
        expect(third.get_by_role('dialog')).to_be_visible()
        print('PASS newest page owns the app; previous pages show the refresh prompt')
    finally:
        context.close()


if __name__ == '__main__':
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome', headless=True)
        check(browser)
        browser.close()
