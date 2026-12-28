"""Sidebar navigation and local catalog on the production service, with isolated browser data."""
from playwright.sync_api import expect, sync_playwright
from plugins_browser import BASE, MARKET, ROOT, URL, button, manager, setup
import json


def check(browser):
    p, posts, network, errors = setup(browser)
    view = p.locator('main [data-plugin-view]')
    nav = button(p, '插件')
    editor = p.locator('#chat-input')
    try:
        assert nav.evaluate("e => e.previousElementSibling.textContent.trim() === '开启新对话'")
        button(p, '设置').click()
        expect(p.get_by_role('dialog').get_by_role('tablist')).to_be_visible()
        expect(p.get_by_role('dialog').get_by_role('tablist')).not_to_contain_text('插件')
        p.keyboard.press('Escape')
        editor.fill('keep this draft')
        nav.press('Enter')
        expect(p).to_have_url(URL + '#plugins')
        expect(nav).to_have_attribute('aria-current', 'page')
        expect(view.locator('h1')).to_be_focused()
        expect(button(view, '返回对话')).to_have_count(0)
        expect(editor).to_be_hidden()
        expect(p.get_by_role('dialog')).to_have_count(0)
        expect(view.get_by_role('article')).to_have_count(0)
        expect(button(view, '去发现插件')).to_be_visible()
        p.go_back()
        expect(editor).to_be_visible()
        expect(editor).to_have_value('keep this draft')
        p.go_forward()
        expect(view).to_be_visible()
        p.reload()
        expect(view).to_be_visible()
        button(view, '刷新').click()
        expect(button(view, '刷新')).to_be_enabled()
        refreshed = p.get_by_role('status').filter(has_text='已刷新')
        expect(refreshed.locator('[aria-hidden="true"] svg')).to_be_visible()
        menu = button(view, '更多添加方式')
        menu.press('ArrowDown')
        expect(p.get_by_role('menuitem', name='从链接添加')).to_be_focused()
        p.keyboard.press('ArrowDown')
        expect(p.get_by_role('menuitem', name='从文件添加')).to_be_focused()
        p.keyboard.press('Escape')
        expect(menu).to_be_focused()
        menu.click()
        p.get_by_role('menuitem', name='从链接添加').click()
        expect(p.get_by_label('插件脚本直链')).to_be_focused()
        p.keyboard.press('Escape')
        expect(view).to_be_visible()
        menu.click()
        with p.expect_file_chooser() as chooser:
            p.get_by_role('menuitem', name='从文件添加').click()
        chooser.value.set_files(ROOT / 'line-counter.plugin.js')
        expect(p.get_by_role('dialog', name='核对并授权')).to_be_visible()
        button(p, '取消').click()
        expect(view.get_by_role('article')).to_have_count(0)
        catalog = json.loads((ROOT / 'index.json').read_text('utf8'))['plugins']
        button(view, '管理来源').click()
        button(view, '离线示例').click()
        button(view, '管理来源').click()
        for entry in catalog:
            button(view, '发现').click()
            expect(view.get_by_role('article')).to_have_count(len(catalog))
            expect(p.locator('iframe')).to_have_count(0)
            row = view.get_by_role('article').filter(has_text=entry['name'])
            button(row, '检查插件').click()
            review = p.get_by_role('dialog', name='核对并授权')
            expect(review).to_contain_text(entry['sha256'])
            expect(review).to_contain_text('本地文件')
            button(review, '确认安装').click()
            expect(review).to_have_count(0)
            expect(button(row, '停用插件')).to_have_attribute('aria-checked', 'true')
        expect(view.get_by_role('switch')).to_have_count(len(catalog))
        expect(p.locator('iframe')).to_have_count(0)
        assert not errors and not network and not posts, errors
        button(view, '详情').click()
        with p.expect_file_chooser() as chooser:
            button(view, '检查更新').click()
        chooser.value.set_files(ROOT / 'line-counter.plugin.js')
        expect(p.get_by_role('dialog')).to_contain_text('当前安装')
        button(p, '取消').click()
        expect(button(view, '检查更新')).to_be_focused()
        button(view, '详情').click()
        p.emulate_media(color_scheme='dark')
        for w in (2560, 1280, 768, 390, 360, 320):
            p.set_viewport_size({'width': w, 'height': 820})
            if w < 768:
                expect(view.locator('button[aria-controls="chat-sider"]')).to_be_visible()
            assert view.evaluate('el => el.scrollWidth <= el.clientWidth + 1')
            if w == 2560:
                assert view.locator('header').bounding_box()['width'] == 960
            description = view.get_by_role('button', name='haohanyh-community-market').locator('small')
            assert description.evaluate('el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1')
        p.keyboard.press('Escape')
        expect(editor).to_be_visible()
        p.locator('main button[aria-controls="chat-sider"]').click()
        manager(p)
        expect(p.locator('#chat-sider')).to_have_attribute('aria-hidden', 'true')
        expect(button(view, '返回对话')).to_have_count(0)
        view.locator('button[aria-controls="chat-sider"]').click()
        button(p.locator('#chat-sider'), '开启新对话').click()
        expect(editor).to_be_visible()
        p.set_viewport_size({'width': 1200, 'height': 800})
        p.locator('#chat-sider button[aria-controls="chat-sider"]').click()
        expect(p.locator('#chat-sider')).to_be_hidden()
        manager(p)
        expect(view).to_be_visible()
        p.keyboard.press('Escape')
        expect(nav).to_be_focused()
        p.locator('button[aria-controls="chat-sider"]:visible').click()
        expect(p.locator('#chat-sider')).to_be_visible()
        editor.fill('sidebar-test')
        editor.press('Enter')
        expect(p.locator('.ds-assistant-message-main-content')).to_have_count(1)
        editor.fill('same session')
        manager(p)
        button(p.locator('#chat-sider'), 'sidebar-test').click()
        expect(editor).to_be_visible()
        expect(editor).to_have_value('same session')
        expect(p).to_have_url(URL)
        assert len(posts) == 1 and not errors and not network, errors
        print('PASS direct link, Back/Forward, sidebar, menu, all local hashes, file update, mobile, draft')
    finally:
        p.context.close()


def sources(browser):
    p, posts, network, errors = setup(browser)
    try:
        manager(p)
        view = p.locator('[data-plugin-view]')
        view.get_by_role('button', name='自定义索引').click()
        address = p.get_by_label('插件索引地址')
        expect(address).to_have_value('')
        held = []
        p.route(BASE + 'held.json', lambda route: held.append(route))
        address.fill(BASE + 'held.json')
        with p.expect_request(BASE + 'held.json'):
            button(view, '加载索引').click()
        address.fill(BASE + 'index.json')
        button(view, '加载索引').click()
        expect(view.get_by_role('article')).to_have_count(4)
        held[0].fulfill(json={'name': 'late', 'plugins': []}, headers={'Access-Control-Allow-Origin': '*'})
        expect(view.get_by_role('article')).to_have_count(4)
        with p.expect_response(BASE + 'index.json'):
            button(view, '刷新').click()
        expect(view.get_by_role('article')).to_have_count(4)
        p.reload()
        expect(view).to_be_visible()
        button(view, '发现').click()
        expect(view.get_by_role('article')).to_have_count(4)
        assert network == [BASE + 'index.json'] * 3, network
        button(view, '管理来源').click()
        button(view, '清除索引').click()
        expect(address).to_have_value('')
        expect(view.get_by_role('article').first).to_contain_text('haohanyh-community-market')
        assert network[-1] == MARKET + 'index.json'
        assert not p.evaluate("localStorage.getItem('haohanyh-harness:plugin-index')")
        expect(p.locator('iframe')).to_have_count(0)
        assert not errors and not posts, errors
        print('PASS custom source, late response, refresh, persistence, clear and no passive script loads')
    finally:
        p.context.close()


def market(browser):
    p, posts, network, errors = setup(browser)
    try:
        manager(p)
        view = p.locator('[data-plugin-view]')
        repo = 'https://github.com/XinYiGou-DevTeam/haohanyh-community-market'
        card = view.get_by_role('button', name='haohanyh-community-market')
        expect(card.locator('strong')).to_have_text('haohanyh-community-market')
        expect(card.locator('small')).to_have_text('Haohanyh Harness 官方制作的开放插件市场，为每位使用用户提供非凡能力')
        expect(view.get_by_text('内置示例', exact=True)).to_have_count(0)
        expect(view.get_by_text('随应用提供 · 仅本机', exact=True)).to_have_count(0)
        expect(view.get_by_role('link', name='插件示例与教程')).to_have_attribute('href', repo)
        expect(view.get_by_role('link', name='提交插件')).to_have_attribute('href', repo + '/blob/main/CONTRIBUTING.md')
        assert not network
        index = MARKET + 'index.json'
        p.route(index, lambda route: route.abort(), times=1)
        button(view, '发现').click()
        expect(view.get_by_role('status')).to_contain_text('已显示离线示例')
        row = view.get_by_role('article').filter(has_text='文字统计')
        expect(row).to_contain_text('仅本机')
        button(view, '刷新').click()
        expect(row).to_contain_text('haohanyh-community-market')
        expect(card).to_have_attribute('aria-pressed', 'true')
        expect(p.locator('iframe')).to_have_count(0)
        assert network == [index]
        source = MARKET + 'plugins/text-stats.plugin.js'
        button(row, '检查插件').click()
        dialog = p.get_by_role('dialog', name='核对并授权')
        expect(dialog).to_contain_text(source)
        expect(dialog).to_contain_text('无额外权限')
        expect(dialog).to_contain_text('text_stats')
        button(dialog, '确认安装').click()
        button(p, '文字统计').click()
        frame = p.frame_locator('iframe[title="text-stats"]')
        expect(frame.locator('output')).to_have_text('9 个字符 · 2 行')
        frame.get_by_label('输入或粘贴文字').fill('A B')
        expect(frame.locator('output')).to_have_text('3 个字符 · 1 行')
        button(p, '插件设置').click()
        p.get_by_label('忽略空白字符').check()
        expect(frame.locator('output')).to_have_text('2 个字符 · 1 行')
        assert network == [index, source] and not posts and not errors, (network, errors)
        p.keyboard.press('Escape')
        button(p, '← 返回对话').click()
        editor = p.locator('#chat-input')
        editor.fill('stats')
        editor.press('Enter')
        expect(p.locator('.ds-assistant-message-main-content')).to_have_count(1)
        assert [tool['function']['name'] for tool in posts[0]['tools']] == ['text_stats']
        assert posts[-1]['messages'][-1]['content'] == '4 个字符 · 2 行'
        assert network == [index, source] and not errors, (network, errors)
        print('PASS official index, offline fallback, retry, links, on-demand install, page and tool config')
    finally:
        p.context.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome', headless=True)
        check(browser)
        sources(browser)
        market(browser)
        browser.close()
