"""Version review and shared-origin checks. Each case owns a fresh Chromium context."""
from playwright.sync_api import expect
from plugins_browser import BASE, MARKET, URL, button, install, manager, setup
from enhance_browser import REPO, SCRIPT, enhance_view, enhance_frame

SOURCE = MARKET + 'plugins/' + SCRIPT.name
PLUGIN = 'haohanyh-harness-enhance'


def record(page, key, value=None, table='enhance'):
    return page.evaluate("""async ([key, value, table]) => {
      const db = await new Promise((ok,fail)=>{
        const req = indexedDB.open('haohanyh-harness:plugins')
        req.onsuccess = () => ok(req.result)
        req.onerror = () => fail(req.error)
      })
      const tx = db.transaction(table, value === null ? 'readonly' : 'readwrite')
      const store = tx.objectStore(table)
      if (value !== null) store.put(value, key)
      const result = store.get(key)
      await new Promise((ok,fail)=>{tx.oncomplete=ok;tx.onabort=fail})
      db.close()
      return result.result
    }""", [key, value, table])


def review_file(p, file):
    button(p, '添加插件').click()
    p.locator('header input[accept=".js"]').set_input_files(file)


def review_url(p, url):
    button(p, '添加插件').click()
    p.get_by_label('插件脚本直链').fill(url)
    button(p.get_by_role('dialog', name='添加插件'), '检查插件').click()


def confirm(p, checks=0):
    dialog = p.get_by_role('dialog', name='插件更新')
    action = button(dialog, '确认更新')
    expect(action).to_be_visible()
    boxes = dialog.get_by_role('checkbox')
    expect(boxes).to_have_count(checks)
    for box in boxes.all():
        expect(action).to_be_disabled()
        box.check()
    action.click()
    expect(dialog).to_have_count(0)


def version_reviews(browser):
    p, posts, _, errors = setup(browser)
    try:
        old = REPO / 'releases' / '1.0.0' / SCRIPT.name
        data = SCRIPT.read_bytes()
        p.route(SOURCE, lambda r: r.fulfill(body=data, headers={'Access-Control-Allow-Origin':'*'}))
        manager(p)
        install(p, old)
        view = enhance_view(p)
        row = p.locator('[data-plugin-view]').get_by_role('article').filter(has_text='Harness增强')
        expect(row).to_contain_text('宿主已支持更新版本')
        button(p, 'Harness增强').click()
        expect(button(view, 'MCP')).to_be_visible()
        expect(view.locator('nav button')).to_have_count(4)
        button(view, '会话管理').click()
        expect(button(view,'按项目')).to_have_count(0)
        button(view,'用量统计').click()
        expect(view).to_contain_text('每日趋势')
        manager(p)
        review_file(p, SCRIPT)
        confirm(p)
        expect(row).to_contain_text('已安装 1.0.7')
        for _ in range(2):
            button(row,'停用插件').click()
            expect(button(p,'Harness增强')).to_have_count(0)
            button(row,'启用插件').click()
            expect(button(p,'Harness增强')).to_have_count(1)
        review_url(p,SOURCE)
        confirm(p,1)
        expect(row).to_contain_text('市场版本 1.0.7')
        expect(row).to_have_count(1)
        expect(button(p,'Harness增强')).to_have_count(1)
        review_file(p,old)
        confirm(p,2)
        expect(row).to_contain_text('已安装 1.0.0')
        assert record(p, PLUGIN, table='installed')['source']=='file'
        review_url(p,SOURCE)
        confirm(p,1)
        assert record(p, PLUGIN, table='installed')['source']==SOURCE
        data = data.replace(b"version: '1.0.7'", b"version: '1.0.7.1'")
        p.unroute(SOURCE)
        p.route(SOURCE, lambda r: r.fulfill(body=data, headers={'Access-Control-Allow-Origin':'*'}))
        review_url(p,SOURCE)
        expect(p.get_by_role('dialog')).to_contain_text('请先更新主程序')
        p.keyboard.press('Escape')
        p.route(BASE+SCRIPT.name,lambda r:r.fulfill(body=SCRIPT.read_bytes(),headers={'Access-Control-Allow-Origin':'*'}))
        review_url(p,BASE+SCRIPT.name)
        expect(p.get_by_role('dialog')).to_contain_text('增强插件版本、来源或摘要不受支持')
        p.keyboard.press('Escape')
        p.unroute(SOURCE)
        p.route(SOURCE,lambda r:r.abort())
        p.route(URL+'static/enhance/**',lambda r:r.abort())
        p.reload()
        expect(row).to_contain_text('暂时无法连接插件市场')
        expect(row).to_have_count(1)
        button(p,'Harness增强').click()
        expect(view.locator('nav button')).to_have_count(7)
        assert enhance_frame(p).locator('body').evaluate('''() => {
          try { indexedDB.open('no-access'); return false } catch (e) { return e.name==='SecurityError' }
        }''')
        button(view,'设置').click()
        expect(view).to_contain_text('1.0.7')
        view.get_by_role('link',name='检查更新').click()
        expect(button(row,'详情')).to_have_attribute('aria-expanded','true')
        expect(button(row,'检查更新')).to_be_visible()
        button(p,'Harness增强').click()
        expect(p.locator('[data-plugin-view] header')).to_contain_text('1.0.7')
        assert not errors and not posts, errors
        print('PASS direct upgrade, single instance, source consent, downgrade, future and offline releases')
    finally:
        p.context.close()


def shared_storage(browser):
    p, posts, _, errors = setup(browser)
    try:
        manager(p)
        install(p, SCRIPT)
        button(p,'Harness增强').click()
        view = enhance_view(p)
        button(view,'设置').click()
        shortcut = view.get_by_role('switch', name='/usage')
        shortcut.click()
        expect(shortcut).to_be_checked()
        before = record(p,'config')
        assert before['slash']['usage'] and record(p,'schemaVersion') == 1
        stamp = record(p,'historyBefore')
        manager(p)
        review_file(p, REPO/'releases'/'1.0.5.3'/SCRIPT.name)
        box = p.get_by_role('dialog',name='插件更新')
        expect(button(box,'确认更新')).to_be_disabled()
        box.get_by_role('checkbox').check()
        record(p,'schemaVersion',2)
        button(box,'确认更新').click()
        expect(box).to_contain_text('数据结构不兼容')
        button(box,'取消').click()
        assert record(p, PLUGIN, table='installed')['version']=='1.0.7'
        assert record(p,'config') == before
        button(p,'Harness增强').click()
        expect(p.locator('[data-plugin-view]')).to_contain_text('数据结构不兼容')
        expect(p.locator('iframe[data-enhance-page]')).to_have_count(0)
        manager(p)
        # Simulate the schema changing while a previously valid page is editing.
        record(p,'schemaVersion',1)
        button(p,'Harness增强').click()
        button(view,'设置').click()
        expect(shortcut).to_be_checked()
        record(p,'schemaVersion',2)
        shortcut.click()
        expect(p.locator('[data-plugin-view]')).to_contain_text('数据结构不兼容')
        assert record(p,'config') == before
        other = p.context.new_page()
        other.route(URL+'_hm/**',lambda r:r.fulfill(json=[]))
        other.goto(URL+'#plugins/'+PLUGIN)
        expect(other.locator('[data-plugin-view]')).to_contain_text('数据结构不兼容')
        assert record(other,'config')==before and record(other,'schemaVersion')==2
        assert record(other,'historyBefore')==stamp
        assert not errors and not posts,errors
        print('PASS shared storage, schema changed before approval, blocked writes and second tab')
    finally:
        p.context.close()


def page_integrity(browser):
    p, posts, _, errors = setup(browser)
    try:
        mapped = p.request.get(URL+'static/market/plugins/'+SCRIPT.name)
        assert mapped.ok and mapped.body()==SCRIPT.read_bytes()
        path = URL + 'static/enhance/**'
        p.route(path, lambda r: r.fulfill(body=b'{"entry":"foreign.js"}'))
        manager(p)
        review_file(p, SCRIPT)
        expect(p.locator('body')).to_contain_text('增强页面文件清单、大小或摘要校验失败')
        expect(button(p, '确认安装')).to_have_count(0)
        expect(p.locator('iframe[data-enhance-page]')).to_have_count(0)
        assert not record(p, PLUGIN, table='installed')
        p.keyboard.press('Escape')
        p.unroute(path)
        manager(p)
        old = REPO/'releases'/'1.0.6'/SCRIPT.name
        install(p, old)
        before = record(p, PLUGIN, table='installed')
        assert before['version']=='1.0.6'
        p.route(path,lambda r:r.abort())
        p.reload()
        button(p,'Harness增强').click()
        view=enhance_view(p)
        expect(view.locator('nav button')).to_have_count(7)
        assert view.evaluate("""async () => {
          try { await fetch('/static/harness-browser.zip'); return false } catch { return true }
        }""")
        manager(p)
        # An existing usable cache must survive an unreviewed same-version replacement.
        review_file(p, {'name':SCRIPT.name,'mimeType':'text/javascript','buffer':old.read_bytes()+b' '})
        expect(p.locator('body')).to_contain_text('增强插件版本、来源或摘要不受支持')
        assert record(p,PLUGIN,table='installed')['generation']==before['generation']
        p.keyboard.press('Escape')
        button(p,'Harness增强').click()
        expect(view.locator('nav button')).to_have_count(7)
        manager(p)
        review_file(p,SCRIPT)
        confirm(p)
        assert record(p,PLUGIN,table='installed')['version']=='1.0.7'
        assert not posts and not errors,errors
        print('PASS altered page rejected, CSP network blocked, cached 1.0.6 survives bad update and upgrades offline')
    finally:
        p.context.close()


if __name__ == '__main__':
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome',headless=True)
        page_integrity(browser)
        version_reviews(browser)
        shared_storage(browser)
        browser.close()
