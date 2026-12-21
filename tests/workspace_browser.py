"""Check workspace labels in chat hover cards against the local production service."""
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
                route.fulfill(json=[])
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
          for (const [id, title, minutes] of [['legacy','确认用户具体需求',28], ['other','其他聊天',40]]) {
            const chat = {id, title, createdAt:now-3600000, updatedAt:now-minutes*60000}
            tx.objectStore('sessions').put({...chat, messages:[], rootMessageId:null})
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
        entry = sidebar.get_by_role('button', name='确认用户具体需求', exact=True)
        card = page.locator('#session-info-legacy')

        def select(where, current, name):
            where.get_by_role('button', name=current, exact=True).click()
            page.get_by_role('menuitemradio', name=name, exact=True).click()
            expect(composer.get_by_role('button', name=name, exact=True)).to_be_visible()

        # 侧栏按工作区分组：点击分组行切换工作区，"未分组"收纳没有工作区的会话。
        groups = sidebar.locator('[class*="groupHeader"]')
        expect(groups).to_have_count(3)
        expect(groups.nth(0)).to_contain_text('flow-mythos')
        expect(groups.nth(2)).to_contain_text('未分组')
        expect(sidebar.get_by_role('button', name='其他聊天', exact=True)).to_be_visible()
        expect(sidebar.locator('[class*="workspaceHeader"]')).to_contain_text('工作区')

        entry.hover()
        expect(card).to_be_visible()
        expect(card.locator('bdi')).to_have_count(0)
        page.mouse.move(800, 250)
        expect(card).to_be_hidden()
        entry.click()
        expect(editor).to_be_focused()
        # The pointer is still over the row when the composer receives focus.
        expect(card.locator('bdi')).to_have_text('flow-mythos')
        expect(card).to_contain_text('28分钟前')
        expect(card).to_contain_text('空闲')
        select(composer, 'flow-mythos', 'other-workspace')
        entry.hover()
        expect(card.locator('bdi')).to_have_text('other-workspace')
        sidebar.get_by_role('button', name='flow-mythos', exact=True).click()
        expect(composer.get_by_role('button', name='flow-mythos', exact=True)).to_be_visible()
        entry.hover()
        expect(card.locator('bdi')).to_have_text('flow-mythos')
        expect(card).to_contain_text('28分钟前')

        page.reload()
        editor.wait_for()
        sidebar.get_by_role('button', name='other-workspace', exact=True).click()
        expect(composer.get_by_role('button', name='other-workspace', exact=True)).to_be_visible()
        entry.hover()
        expect(card.locator('bdi')).to_have_text('flow-mythos')
        sidebar.get_by_role('button', name='其他聊天', exact=True).hover()
        other = page.locator('#session-info-other')
        expect(other).to_be_visible()
        expect(other.locator('bdi')).to_have_count(0)

        entry.click()
        expect(editor).to_be_focused()
        composer.get_by_role('button', name='other-workspace', exact=True).click()
        page.get_by_role('menuitem', name='关闭工作区').click()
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
        assert not errors, errors
        browser.close()
        print('PASS legacy hover, both pickers, persistence, isolation, close, add, cancel and forget')


if __name__ == '__main__':
    check()
