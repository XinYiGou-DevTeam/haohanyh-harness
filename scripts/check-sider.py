"""Run with python scripts/check-sider.py against the local production service."""
from playwright.sync_api import expect, sync_playwright


URL = 'http://127.0.0.1:8091'
API = URL + '/_hm/fixture/v1/'


def check(browser):
    page = browser.new_page(locale='zh-CN', service_workers='block',
                            viewport={'width': 1100, 'height': 720})
    page.set_default_timeout(5000)
    errors, pending = [], []
    page.on('pageerror', lambda error: errors.append(str(error)))

    def fixture(route):
        url = route.request.url
        if url == URL + '/' or url.startswith(URL + '/static/'):
            route.continue_()
        elif url == URL + '/_hm/profiles':
            route.fulfill(json=[{'id': 'fixture', 'name': 'Fixture'}],
                          headers={'X-Profile-Revisions': '{"fixture":"test"}'})
        elif url == API + 'models':
            route.fulfill(json={'data': [{'id': 'deepseek-v4.1-flash-1017'}]})
        elif url == API + 'chat/completions':
            pending.append(route)
        else:
            errors.append('Unexpected request ' + url)
            route.abort()

    page.route('**/*', fixture)
    page.goto(URL)
    sider = page.locator('#chat-sider')
    editor = page.locator('#chat-input')
    menu = page.get_by_role('button', name='打开边栏', exact=True)
    close = page.get_by_role('button', name='收起边栏', exact=True)
    summary = menu.locator('[data-activity]')

    def send(text):
        editor.fill(text)
        with page.expect_request(API + 'chat/completions'):
            editor.press('Enter')
        expect(sider.locator('[aria-current=true] [data-state=generating]')).to_have_count(1)

    def finish():
        pending.pop(0).fulfill(
            content_type='text/event-stream',
            body='data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n',
        )

    # Keep both conversations pending to check priority when one finishes offscreen.
    title = '为天文摄影设计一份从器材选型到后期处理的完整操作指南'
    first = sider.get_by_role('button', name=title, exact=True)
    send(title)
    expect(first).to_have_attribute('aria-current', 'true')
    sider.get_by_role('button', name='开启新对话').click()
    send('整理拍摄计划')
    expect(sider.locator('[data-state=generating]')).to_have_count(2)
    text = first.get_by_text(title)
    width = text.bounding_box()['width']
    first.hover()
    expect(first.locator('..').get_by_role('button', name='更多')).to_have_css('opacity', '1')
    assert text.bounding_box()['width'] == width
    expect(sider).to_have_css('transition-duration', '0.3s')
    close.click()
    expect(sider).to_be_hidden()
    expect(summary).to_have_attribute('data-activity', 'generating')
    assert sider.evaluate('''el => {
        const rings = el.getAnimations({subtree:true})
            .filter(a => a.effect.getTiming().iterations === Infinity)
        return el.inert && rings.length === 2 && rings.every(a => a.playState === 'paused')
    }''')
    finish()
    expect(summary).to_have_attribute('data-activity', 'unread')
    menu.click()
    expect(first.locator('[role=status]')).to_have_attribute('data-state', 'unread')
    first.press('Enter')
    expect(first.locator('[role=status]')).to_have_count(0)

    # Breakpoint changes preserve activity. The current chat never marks itself unread.
    page.set_viewport_size({'width': 390, 'height': 844})
    expect(sider).to_be_hidden()
    expect(summary).to_have_attribute('data-activity', 'generating')
    finish()
    expect(summary).to_have_attribute('data-activity', 'unread')
    menu.click()
    second = sider.get_by_role('button', name='整理拍摄计划', exact=True)
    second.click()
    expect(sider).to_be_hidden()
    expect(summary).to_have_count(0)
    page.emulate_media(reduced_motion='reduce', color_scheme='dark')
    menu.click()
    expect(sider).to_have_css('transition-duration', '0s')
    assert sider.bounding_box()['x'] == 0
    page.mouse.click(365, 350)
    expect(sider).to_be_hidden()
    page.set_viewport_size({'width': 1100, 'height': 720})
    expect(second).to_be_visible()
    send('停止测试')
    expect(second.locator('[role=status]')).to_have_attribute('data-state', 'generating')
    assert not second.evaluate('el => el.getAnimations({subtree:true}).length')
    page.get_by_role('button', name='停止生成').click()
    pending.pop().abort()
    expect(second.locator('[role=status]')).to_have_count(0)
    send('失败测试')
    pending.pop().fulfill(status=400, json={'error': {'message': 'fixture'}})
    expect(second.locator('[role=status]')).to_have_attribute('data-state', 'error')
    send('重新发送')
    finish()
    expect(second.locator('[role=status]')).to_have_attribute('data-state', 'done')
    sider.get_by_role('button', name='开启新对话').click()
    close.click()
    expect(sider).to_be_hidden()
    expect(summary).to_have_count(0)
    assert not errors, errors
    page.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        chrome = pw.chromium.launch(channel='chrome', headless=True)
        try:
            check(chrome)
        finally:
            chrome.close()
    print('Sidebar browser checks passed')
