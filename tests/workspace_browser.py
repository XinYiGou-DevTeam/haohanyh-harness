"""Check workspace membership, hover cards and selection on the local production service."""
from playwright.sync_api import expect, sync_playwright


URL = 'http://127.0.0.1:8091/'


def check():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome', headless=True)
        page = browser.new_page(locale='zh-CN', viewport={'width': 1280, 'height': 820},
                                color_scheme='dark', service_workers='block')
        page.set_default_timeout(6000)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))

        def fixture(route):
            url = route.request.url
            if url == URL or url.startswith(URL + 'static/'):
                route.continue_()
            elif url == URL + '_hm/profiles':
                route.fulfill(
                    json=[
                        {
                            'id': 'fixture',
                            'name': 'Fixture provider',
                            'baseUrl': 'https://api.openai.com/v1',
                            'protocol': 'openai',
                        },
                        {'id': 'relay', 'name': 'Second relay', 'protocol': 'openai'},
                    ],
                    headers={'X-Profile-Revisions': '{"fixture":"test","relay":"other"}'},
                )
            elif url == URL + '_hm/relay/v1/models':
                route.fulfill(json={'data': [{'id': 'fixture-unknown'}]})
            elif url == URL + '_hm/fixture/v1/models':
                route.fulfill(json={'data': [
                    {'id': 'gpt-5'}, {'id': 'fixture-unknown'}, {'id': 'fixture-skip'},
                    {'id': 'fixture-session'},
                    {'id': 'GLM-5.3-n'}, {'id': 'gpt-5.4', 'capabilities': {'tools': False}},
                ]})
            else:
                route.abort()

        page.route('**/*', fixture)
        page.goto(URL)
        editor = page.locator('#chat-input')
        editor.wait_for()
        # Use the isolated browser context's own directories, never the user's filesystem.
        page.evaluate('''async () => {
          const db = await new Promise((resolve, reject) => {
            const request = indexedDB.open('chat-demo')
            request.onsuccess = () => resolve(request.result)
            request.onerror = () => reject(request.error)
          })
          const root = await navigator.storage.getDirectory()
          const a = await root.getDirectoryHandle('flow-mythos', {create:true})
          await a.getDirectoryHandle('src', {create:true})
          const b = await root.getDirectoryHandle('other-workspace', {create:true})
          const tx = db.transaction(['workspace','workspaceMeta','sessions','sessionSummaries'], 'readwrite')
          tx.objectStore('workspace').put(a, 'folder-a')
          tx.objectStore('workspace').put(b, 'folder-b')
          tx.objectStore('workspaceMeta').put('folder-a', 'active')
          const now = Date.now()
          for (const [id, title, minutes] of [
            ['assigned','确认用户具体需求',4], ['legacy','项目开发进度评估',28],
            ['other','其他聊天',40], ['detail','旧摘要',50]
          ]) {
            const chat = {id, title, createdAt:now-3600000, updatedAt:now-minutes*60000}
            if (id === 'assigned') chat.workspaceName = a.name
            const session = {...chat, messages:[], rootMessageId:null}
            if (id === 'other') {
              session.models = {chat:{model:'gpt-5', connectionId:'fixture'}}
              session.messages = ['gpt-5','kimi-k3','claude-sonnet-4.6','deepseek-v4','kimi-k3']
                .map((model, i) => ({id:String(i), role:'assistant', model, status:'done',
                  blocks:[], prefix:false, createdAt:now-60000+i}))
            }
            if (id === 'detail') session.workspaceName = b.name
            tx.objectStore('sessions').put(session)
            tx.objectStore('sessionSummaries').put({...chat, fileIds:[]})
          }
          await new Promise((resolve, reject) => {
            tx.oncomplete = resolve
            tx.onerror = () => reject(tx.error)
          })
          db.close()
        }''')
        page.reload()
        editor.wait_for()
        sidebar = page.locator('#chat-sider')
        composer = page.locator('main')
        # Registered official upstreams enable tools automatically. Unknown
        # models instead show a dismissible notice away from the chat input.
        notice = page.get_by_role('dialog')
        expect(notice).to_have_count(0)

        def select_chat_model(model_id, index=0):
            picker = composer.locator('button[class*=modelPicker]').first
            picker.click()
            menu = page.get_by_role('menu')
            menu.get_by_role('menuitem').first.click()
            menu.get_by_role('menuitemradio', name=model_id, exact=True).nth(index).click()

        configure = composer.get_by_role('button', name='配置工具调用', exact=True)
        select_chat_model('GLM-5.3-n')
        expect(notice).to_have_count(0)
        expect(configure).to_have_count(0)
        select_chat_model('fixture-skip')
        expect(notice).to_contain_text('fixture-skip')
        page.keyboard.press('Escape')
        expect(notice).to_have_count(0)
        expect(configure).to_be_visible()
        select_chat_model('fixture-unknown')
        expect(notice).to_be_visible()
        expect(notice).to_contain_text('fixture-unknown')
        expect(composer.locator('small')).to_have_count(0)
        notice.get_by_role('button', name='确定', exact=True).click()
        expect(notice.get_by_role('combobox', name='模型 ID')).to_have_value('fixture-unknown')
        tools = notice.get_by_role('checkbox', name='工具调用', exact=True)
        save = notice.get_by_role('button', name='保存', exact=True)
        expect(tools).to_be_checked()
        expect(tools).to_be_focused()
        expect(tools).to_be_in_viewport()
        expect(save).to_be_in_viewport()
        assert notice.get_by_role('tabpanel').evaluate('el => el.scrollTop > 0')
        # Closing a preselected draft must not opt the model in.
        page.keyboard.press('Escape')
        expect(notice).to_have_count(0)
        expect(configure).to_be_visible()
        select_chat_model('fixture-skip')
        expect(notice).to_have_count(0)
        select_chat_model('fixture-unknown')
        expect(notice).to_have_count(0)
        configure.click()
        expect(tools).to_be_checked()
        save.click()
        expect(notice.get_by_role('status')).to_contain_text('已保存')
        page.keyboard.press('Escape')
        expect(configure).to_have_count(0)
        page.reload()
        editor.wait_for()
        expect(composer.locator('button[class*=modelPicker]').first).to_contain_text('fixture-unknown')
        expect(notice).to_have_count(0)
        expect(configure).to_have_count(0)
        # A different connection exposing the same ID has its own notice and setting.
        select_chat_model('fixture-unknown', 1)
        notice.get_by_role('button', name='确定', exact=True).click()
        expect(notice).to_contain_text('Second relay')
        expect(tools).to_be_checked()
        page.keyboard.press('Escape')
        expect(configure).to_be_visible()
        select_chat_model('fixture-unknown')
        expect(configure).to_have_count(0)
        expect(notice).to_have_count(0)
        select_chat_model('fixture-skip')
        expect(notice).to_have_count(0)
        expect(configure).to_be_visible()
        select_chat_model('gpt-5.4')
        expect(notice).to_have_count(0)
        composer.get_by_role('button', name='工具调用不可用', exact=True).click()
        expect(tools).to_be_in_viewport()
        expect(tools).to_be_disabled()
        expect(tools).not_to_be_checked()
        page.keyboard.press('Escape')
        select_chat_model('gpt-5')
        expect(notice).to_have_count(0)
        entry = sidebar.get_by_role('button', name='项目开发进度评估', exact=True)
        assigned = sidebar.get_by_role('button', name='确认用户具体需求', exact=True)
        card = page.locator('#session-info-legacy')

        def select(where, current, name):
            where.get_by_role('button', name=current, exact=True).click()
            page.get_by_role('menuitemradio', name=name, exact=True).click()
            expect(composer.get_by_role('button', name=name, exact=True)).to_be_visible()

        # 侧栏按工作区分组：点击分组行切换工作区，"未分组"收纳没有工作区的会话。
        groups = sidebar.locator('[class*="groupHeader"]')
        group_a = groups.nth(0).locator('..')
        group_b = groups.nth(1).locator('..')
        ungrouped = groups.nth(2).locator('..')
        expect(groups).to_have_count(3)
        expect(groups.nth(0)).to_contain_text('flow-mythos')
        expect(groups.nth(0)).to_contain_text('(1)')
        expect(group_a).to_contain_text('确认用户具体需求')
        expect(groups.nth(2)).to_contain_text('未分组')
        expect(ungrouped).to_contain_text('项目开发进度评估')
        other_chat = sidebar.get_by_role('button', name='其他聊天', exact=True)
        expect(other_chat).to_be_visible()
        logos = other_chat.locator('[data-model]')
        expect(logos).to_have_count(3)
        expect(other_chat).to_contain_text('+1')
        assert logos.evaluate_all('els => els.map(e => e.dataset.model)') == [
            'gpt-5', 'kimi-k3', 'deepseek-v4']
        assert logos.evaluate_all('''els => els.every((el, i) => {
          const css = getComputedStyle(el)
          return css.backgroundImage === 'none' && css.backgroundColor === 'rgba(0, 0, 0, 0)' &&
            css.borderRadius === '0px' && css.boxShadow === 'none' &&
            (!i || el.getBoundingClientRect().left < els[i-1].getBoundingClientRect().right)
        })''')
        other_chat.hover()
        expect(page.locator('#session-info-other li bdi')).to_have_text([
            'gpt-5', 'kimi-k3', 'deepseek-v4', 'claude-sonnet-4.6'])
        expect(sidebar.locator('[class*="workspaceHeader"]')).to_contain_text('工作区')

        entry.hover()
        expect(card).to_be_visible()
        expect(card.locator('bdi')).to_have_count(0)
        page.mouse.move(800, 250)
        expect(card).to_be_hidden()
        entry.click()
        expect(editor).to_be_focused()
        # Opening a legacy chat must not borrow the welcome page's workspace.
        expect(composer.get_by_role('button', name='选择工作区', exact=True)).to_be_visible()
        entry.hover()
        expect(card).to_be_visible()
        expect(card.locator('bdi')).to_have_count(0)
        sidebar.get_by_role('button', name='flow-mythos', exact=True).click()
        expect(group_a).to_contain_text('项目开发进度评估')
        expect(groups.nth(0)).to_contain_text('(2)')
        expect(ungrouped).not_to_contain_text('项目开发进度评估')
        assigned.click()
        entry.hover()
        expect(card).to_be_visible()
        assert card.inner_text().splitlines() == [
            '项目开发进度评估', 'flow-mythos', '上一次聊天 · 28分钟前', '空闲',
        ]
        page.reload()
        editor.wait_for()
        expect(groups.nth(0)).to_contain_text('(2)')
        entry.click()
        expect(editor).to_be_focused()
        sidebar.get_by_role('button', name='收起 other-workspace', exact=True).click()
        select(composer, 'flow-mythos', 'other-workspace')
        expect(group_b).to_contain_text('项目开发进度评估')
        expect(groups.nth(0)).to_contain_text('(1)')
        entry.hover()
        expect(card.locator('bdi')).to_have_text('other-workspace')
        sidebar.get_by_role('button', name='flow-mythos', exact=True).click()
        expect(composer.get_by_role('button', name='flow-mythos', exact=True)).to_be_visible()
        entry.hover()
        expect(card.locator('bdi')).to_have_text('flow-mythos')
        expect(card).to_contain_text('28分钟前')
        sidebar.get_by_role('button', name='旧摘要', exact=True).click()
        expect(group_b).to_contain_text('旧摘要')
        expect(composer.get_by_role('button', name='other-workspace', exact=True)).to_be_visible()

        page.reload()
        editor.wait_for()
        expect(group_b).to_contain_text('旧摘要')
        sidebar.get_by_role('button', name='other-workspace', exact=True).click()
        expect(composer.get_by_role('button', name='other-workspace', exact=True)).to_be_visible()
        entry.hover()
        expect(card.locator('bdi')).to_have_text('flow-mythos')
        sidebar.get_by_role('button', name='其他聊天', exact=True).hover()
        other = page.locator('#session-info-other')
        expect(other).to_be_visible()
        expect(other.locator(':scope > bdi')).to_have_count(0)
        expect(other.locator('li bdi')).to_have_text([
            'gpt-5', 'kimi-k3', 'deepseek-v4', 'claude-sonnet-4.6'])

        entry.click()
        expect(editor).to_be_focused()
        composer.get_by_role('button', name='flow-mythos', exact=True).click()
        page.get_by_role('menuitem', name='关闭工作区').click()
        expect(ungrouped).to_contain_text('项目开发进度评估')
        entry.hover()
        expect(card).to_be_visible()
        expect(card.locator('bdi')).to_have_count(0)

        # Exercise the add/cancel and forget actions without opening a native dialog.
        page.evaluate('''() => {
          window.showDirectoryPicker = async () => {
            const root = await navigator.storage.getDirectory()
            return root.getDirectoryHandle('notes', {create:true})
          }
        }''')
        sidebar.get_by_role('button', name='打开文件夹', exact=True).click()
        expect(sidebar.get_by_role('button', name='notes', exact=True)).to_be_visible()
        sidebar.get_by_role('button', name='打开文件夹', exact=True).click()
        expect(sidebar.get_by_role('button', name='notes', exact=True)).to_have_count(1)
        entry.hover()
        expect(card.locator('bdi')).to_have_text('notes')
        page.evaluate('''() => {
          window.showDirectoryPicker = async () => { throw new DOMException('Cancelled','AbortError') }
        }''')
        sidebar.get_by_role('button', name='打开文件夹', exact=True).click()
        entry.hover()
        expect(card.locator('bdi')).to_have_text('notes')
        composer.get_by_role('button', name='notes', exact=True).click()
        page.get_by_role('button', name='从列表移除 notes', exact=True).click()
        expect(composer.get_by_role('button', name='选择工作区', exact=True)).to_be_visible()
        page.keyboard.press('Escape')
        entry.hover()
        expect(card).to_be_visible()
        expect(card.locator('bdi')).to_have_count(0)
        page.reload()
        editor.wait_for()
        entry.hover()
        expect(card).to_be_visible()
        expect(card.locator('bdi')).to_have_count(0)

        # A second directory with the same basename must not take the first one's sessions.
        entry.click()
        expect(editor).to_be_focused()
        page.evaluate('''() => {
          window.showDirectoryPicker = async () => {
            const root = await navigator.storage.getDirectory()
            const parent = await root.getDirectoryHandle('nested', {create:true})
            const dir = await parent.getDirectoryHandle('flow-mythos', {create:true})
            await dir.getDirectoryHandle('only-in-second', {create:true})
            return dir
          }
        }''')
        sidebar.get_by_role('button', name='打开文件夹', exact=True).click()
        same_name = groups.filter(has_text='flow-mythos')
        expect(same_name).to_have_count(2)
        expect(same_name.nth(0).locator('..')).to_contain_text('确认用户具体需求')
        expect(same_name.nth(1).locator('..')).to_contain_text('项目开发进度评估')
        expect(sidebar.get_by_text('only-in-second', exact=True)).to_be_visible()
        page.reload()
        editor.wait_for()
        # The order of directories may change on reload. Verify both the owner and its file tree.
        assigned.click()
        expect(sidebar.get_by_text('src', exact=True)).to_be_visible()
        expect(sidebar.get_by_text('only-in-second', exact=True)).to_have_count(0)
        entry.click()
        expect(sidebar.get_by_text('only-in-second', exact=True)).to_be_visible()
        expect(sidebar.get_by_text('src', exact=True)).to_have_count(0)
        expect(same_name.nth(0)).to_contain_text('(1)')
        expect(same_name.nth(1)).to_contain_text('(1)')
        # The session selection differs from the welcome page's default.
        select_chat_model('fixture-session')
        notice.get_by_role('button', name='确定', exact=True).click()
        expect(notice.get_by_role('combobox', name='模型 ID')).to_have_value('fixture-session')
        expect(tools).to_be_checked()
        tools.uncheck()
        save.click()
        page.keyboard.press('Escape')
        expect(configure).to_be_visible()
        configure.click()
        expect(tools).not_to_be_checked()
        expect(tools).to_be_enabled()
        # A normal model switch should not carry the shortcut or its draft forward.
        notice.get_by_role('combobox', name='模型 ID').select_option('fixture-skip')
        expect(notice.locator('details[open]')).to_have_count(0)
        notice.get_by_text('高级设置', exact=True).click()
        expect(tools).not_to_be_checked()
        page.keyboard.press('Escape')
        assigned.click()
        entry.click()
        expect(configure).to_be_visible()
        expect(notice).to_have_count(0)
        assert not errors, errors
        browser.close()
        print('PASS workspace tools, model settings, grouping, legacy recovery, both pickers, reload, isolation, close, add, cancel, forget and same-name directories')


if __name__ == '__main__':
    check()
