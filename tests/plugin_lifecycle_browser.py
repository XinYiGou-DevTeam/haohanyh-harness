"""Production browser checks for cache, grants, isolated frames, settings and updates."""
import json
import re
from plugins_browser import setup, install, manager, button, MARKET
from plugin_fixtures import BASE, SCRIPTS, upload
from playwright.sync_api import expect, sync_playwright


def drop(p,source):
    p.locator('[data-plugin-install]').evaluate('''(el,source)=>{
      const transfer=new DataTransfer();transfer.items.add(new File([source], 'plugin.js',{type:'text/javascript'}));
      for (const event of ['dragenter','dragover','drop']) el.dispatchEvent(new DragEvent(event,{bubbles:true,cancelable:true,dataTransfer:transfer}))
    }''',source)


def check(browser):
    p,posts,network,errors=setup(browser)
    click=lambda text:button(p,text).last.click()
    esc=lambda:p.keyboard.press('Escape')
    demo=SCRIPTS['fixture-access']
    frame=p.frame_locator('iframe[title="fixture-access"]')
    try:
        manager(p);click('添加插件')
        for bad in ['definePlugin({})',demo+';definePlugin({})',demo.replace('fixture_ping','read_file'),demo.replace("files: 'read-write'", "get files(){return 'read-write'}"), 'a'*524289]:
            drop(p,bad);expect(p.get_by_role('dialog').get_by_role('status')).not_to_contain_text('正在检查')
            expect(p.get_by_role('dialog')).to_have_count(1)
            expect(p.locator('iframe')).to_have_count(0)
        drop(p,demo);click('确认安装');expect(p.get_by_role('dialog')).to_have_count(0)
        click('添加插件');p.get_by_label('插件脚本直链').fill(BASE+'fixture-access.plugin.js');click('检查插件')
        expect(p.get_by_role('dialog')).to_contain_text('冲突');network.clear()
        drop(p,demo.replace('fixture-access','other'));expect(p.get_by_role('dialog')).to_contain_text('冲突')
        esc();click('已安装');click('配置')
        p.get_by_label('标题').fill('Hi');p.get_by_label('级别').fill('3');p.get_by_label('加粗').check();p.get_by_label('颜色').select_option('blue')
        esc();click('Access fixture');expect(frame.locator('h2')).to_contain_text('Hi · 3 · light · zh')
        expect(frame.locator('h2')).to_have_css('font-weight','700');expect(frame.locator('h2')).to_have_css('color','rgb(0, 0, 255)')
        click('插件设置');p.get_by_label('标题').fill('Live')
        expect(frame.locator('h2')).to_contain_text('Live · 3');p.get_by_label('标题').fill('Hi');expect(frame.locator('h2')).to_contain_text('Hi · 3');esc()
        frame.get_by_text('save').click();expect(frame.locator('pre')).not_to_be_empty()
        p.reload();click('Access fixture');expect(frame.locator('h2')).to_contain_text('Hi · 3')
        frame.get_by_text('load').click();expect(frame.locator('pre')).to_contain_text('Hello')
        frame.get_by_text('resize').click();expect(p.locator('iframe')).to_have_css('width','540px');expect(p.locator('iframe')).to_have_css('height','400px')
        expect(p.locator('iframe')).to_have_attribute('sandbox','allow-scripts')
        p.emulate_media(color_scheme='dark');expect(frame.locator('h2')).to_contain_text('dark · zh')
        manager(p);click('配置');click('卸载');p.get_by_label('同时删除此插件的私有数据').check();click('卸载');expect(p.locator('iframe')).to_have_count(0)
        install(p,upload('fixture-access'));esc();click('Access fixture');expect(frame.locator('h2')).to_contain_text('Hi · 3')
        frame.get_by_text('load').click();expect(frame.locator('pre')).to_have_text('null')
        click('设置');click('语言');p.get_by_role('option',name='English').click();expect(frame.locator('h2')).to_contain_text('dark · en')
        expect(p.get_by_role('tab',name='Tools & plugins')).to_have_count(0);esc();click('Plugins')
        for w in (390,360):
            p.set_viewport_size({'width':w,'height':760})
            for tab in ['Add plugin','Discover','Sync & list backup','Installed']:
                click(tab)
                if tab=='Add plugin':
                    assert p.get_by_role('dialog').evaluate('(el)=>el.scrollWidth<=el.clientWidth+1');esc()
                assert p.locator('[data-plugin-view]').evaluate('(el)=>el.scrollWidth<=el.clientWidth+1 && document.documentElement.scrollWidth<=innerWidth')
        esc();p.locator('main button[aria-controls="chat-sider"]').click();click('Access fixture');expect(frame.locator('h2')).to_be_visible();assert p.locator('iframe').bounding_box()['width']<=360
        click('Back to chat');p.set_viewport_size({'width':1320,'height':900})
        p.evaluate('''async()=>{const db=await new Promise(r=>{const q=indexedDB.open('haohanyh-harness:plugins');q.onsuccess=()=>r(q.result)});
          const tx=db.transaction('code','readwrite');tx.objectStore('code').put(new Uint8Array([1,2,3]),'fixture-access');await new Promise(r=>tx.oncomplete=r);db.close()}''')
        click('Access fixture');expect(button(p,'Access fixture')).to_have_count(0);expect(p.locator('iframe')).to_have_count(0)
        assert network == [MARKET+'index.json']*2 and not posts and not errors,(network, errors)
        print('PASS drop, invalid descriptors, conflicts, config, reinstall, storage deletion, resize, system theme, en/zh, mobile, corrupt bytes')
    finally:p.context.close()


def updates(browser):
    p,posts,network,errors=setup(browser)
    source=BASE+'fixture-card.plugin.js'
    click=lambda text:button(p,text).last.click()
    manager(p);install(p,source);p.keyboard.press('Escape')
    p.route(source,lambda r:r.abort());p.reload();click('Card fixture')
    expect(p.frame_locator('iframe').get_by_text('Ready')).to_be_visible();click('返回对话')
    manager(p);expect(p.locator('[data-plugin-view]')).to_contain_text('使用已验证的缓存')
    raw=re.sub(r"files:\s*'read'", "files:'read-write'",SCRIPTS['fixture-card'])
    p.route(source,lambda r:r.fulfill(body=raw,headers={'Access-Control-Allow-Origin':'*'}))
    click('配置');click('检查更新');expect(p.get_by_role('dialog').last).to_contain_text('读写工作区');click('取消');expect(p.locator('[data-plugin-view]')).to_contain_text('来源内容已变更')
    expect(button(p,'Card fixture')).to_be_visible();expect(p.locator('[data-plugin-view]')).not_to_contain_text('读写工作区')
    click('配置');click('更新');click('确认更新');expect(button(p,'Card fixture')).to_have_count(1)
    # Installed entries expose details. Verify the index digest on an uninstalled entry.
    p.route(BASE+'fixture-page.plugin.js',lambda r:r.fulfill(body=SCRIPTS['fixture-page'].encode()+b' ',headers={'Access-Control-Allow-Origin':'*'}))
    click('管理来源');p.get_by_label('插件索引地址').fill(BASE+'index.json');click('加载索引');expect(button(p.get_by_role('article').filter(has_text='Card fixture'),'详情')).to_be_visible();button(p.get_by_role('article').filter(has_text='Page fixture'),'检查插件').click();expect(p.locator('[data-plugin-view]')).to_contain_text('内容摘要不匹配')
    p.route(BASE+'offline.json',lambda r:r.abort());p.get_by_label('插件索引地址').fill(BASE+'offline.json');click('加载索引')
    expect(p.locator('[data-plugin-view]')).to_contain_text('索引无法加载');expect(button(p,'检查插件')).to_have_count(0)
    p.get_by_label('插件索引地址').fill(BASE+'index.json');click('加载索引');expect(button(p,'检查插件')).to_have_count(3);expect(button(p,'详情')).to_have_count(1)
    click('已安装');expect(button(p,'停用插件')).to_have_count(1)
    # A broken replacement cannot acquire permissions or disable verified code.
    p.route(source,lambda r:r.fulfill(body='definePlugin({})',headers={'Access-Control-Allow-Origin':'*'}))
    click('添加插件');p.get_by_label('插件脚本直链').fill(source);click('检查插件')
    expect(p.get_by_role('dialog')).to_contain_text('插件格式');p.keyboard.press('Escape');click('已安装');expect(button(p,'Card fixture')).to_be_visible()
    assert not errors and not posts
    p.context.close();print('PASS offline cache, same version with changed permissions, cancel, resume, index digest mismatch')


def automatic_updates(browser):
    p, posts, network, errors = setup(browser)
    source = BASE + 'fixture-card.plugin.js'
    second = BASE + 'fixture-page.plugin.js'
    dialog = p.get_by_role('dialog', name='插件更新')
    headers = {'Access-Control-Allow-Origin': '*'}
    files = SCRIPTS['fixture-card']
    changed = re.sub(r"files:\s*'read'", "files:'read-write'", files)
    page_script = SCRIPTS['fixture-page'].replace('1.0.0', '1.0.1')
    try:
        manager(p)
        install(p, source)
        install(p, second)
        install(p, upload('fixture-access'))
        p.keyboard.press('Escape')
        p.route(source, lambda r: r.fulfill(body=changed, headers=headers))
        p.route(second, lambda r: r.fulfill(body=page_script, headers=headers))
        p.reload()
        expect(dialog).to_contain_text('Card fixture')
        expect(dialog).to_contain_text('来源内容已变更')
        expect(dialog).to_contain_text('可以继续使用当前版本')
        expect(button(p, 'Card fixture')).to_be_visible()
        expect(button(p, 'Page fixture')).to_be_visible()
        expect(button(p, 'Access fixture')).to_be_visible()
        expect(p.get_by_role('dialog')).to_have_count(1)
        expect(p.locator('iframe')).to_have_count(0)
        expect(button(dialog, '稍后再说')).to_be_focused()
        button(dialog, '稍后再说').click()
        expect(dialog).to_contain_text('Page fixture')
        expect(dialog).to_contain_text('发现新版本 1.0.1')
        p.route(second, lambda r: r.abort(), times=1)
        button(dialog, '查看更新').click()
        expect(dialog.get_by_role('alert')).to_contain_text('下载失败')
        expect(button(dialog, '确认更新')).to_have_count(0)
        button(dialog, '重试').click()
        expect(dialog).to_contain_text('1.0.0 → 1.0.1')
        button(dialog, '确认更新').click()
        expect(dialog).to_have_count(0)
        expect(button(p, 'Page fixture')).to_be_visible()
        expect(p.locator('[data-plugin-view]')).to_have_count(0)
        # Same-day reload keeps the page usable. A new local day allows a reminder.
        with p.expect_response(second):
            p.reload()
        button(p, 'Card fixture').click()
        expect(p.frame_locator('iframe').get_by_text('Ready')).to_be_visible()
        expect(dialog).to_have_count(0)
        tomorrow = p.evaluate('Date.now() + 86400000')
        p.clock.set_fixed_time(tomorrow)
        p.evaluate("window.dispatchEvent(new Event('focus'))")
        expect(dialog).to_contain_text('Card fixture')
        button(dialog, '查看更新').click()
        expect(dialog).to_contain_text('版本号未变')
        expect(dialog).to_contain_text('读写工作区')
        button(dialog, '取消').click()
        expect(dialog).to_have_count(0)
        expect(p.frame_locator('iframe').get_by_text('Ready')).to_be_visible()
        manager(p)
        row = p.get_by_role('article').filter(has_text='Card fixture')
        expect(button(row, '更新')).to_be_visible()
        expect(button(row, '配置')).to_have_attribute('aria-expanded', 'false')
        p.set_viewport_size({'width': 320, 'height': 540})
        assert p.locator('[data-plugin-view]').evaluate('el => el.scrollWidth <= el.clientWidth + 1')
        button(row, '更新').scroll_into_view_if_needed()
        expect(button(row, '更新')).to_be_in_viewport()
        button(row, '更新').click()
        expect(button(dialog, '确认更新')).to_be_in_viewport()
        button(dialog, '确认更新').click()
        expect(dialog).to_have_count(0)
        expect(button(row, '更新')).to_have_count(0)
        expect(row.get_by_role('alert')).to_have_count(0)
        # A reconnect while another dialog is open queues the notice without taking focus.
        p.set_viewport_size({'width': 1320, 'height': 980})
        button(p, '添加插件').click()
        p.route(second, lambda r: r.fulfill(body=page_script + ' ', headers=headers))
        p.evaluate("window.dispatchEvent(new Event('online'))")
        expect(button(p.get_by_role('article').filter(has_text='Page fixture'), '更新')).to_be_visible()
        expect(button(p, 'Page fixture')).to_be_visible()
        expect(p.get_by_label('插件脚本直链')).to_be_focused()
        expect(dialog).to_have_count(0)
        p.keyboard.press('Escape')
        expect(dialog).to_contain_text('Page fixture')
        expect(button(dialog, '稍后再说')).to_be_focused()
        p.keyboard.press('Escape')
        expect(dialog).to_have_count(0)
        button(p, '刷新').click()
        expect(p.get_by_role('status').filter(has_text='已刷新')).to_be_visible()
        expect(dialog).to_have_count(0)
        assert network == [source, second] and not posts and not errors, (network, errors)
        print('PASS update queue, retry, cached runtime, daily reminders, same-version grants and mobile update')
    finally:
        p.context.close()


def minimum_versions(browser):
    p, posts, network, errors = setup(browser)
    source = MARKET + 'plugins/fixture-page.plugin.js'
    page = button(p, 'Page fixture')
    dialog = p.get_by_role('dialog', name='插件更新')
    row = p.get_by_role('article').filter(has_text='Page fixture')
    original = SCRIPTS['fixture-page'].replace('1.0.0', '1.0.3')
    def release(minimum):
        return original.replace("version: '1.0.3'", f"version: '1.0.4', minVersion: '{minimum}'")
    remote = original
    def respond(route):
        if remote is None:
            route.abort()
        else:
            route.fulfill(body=remote, headers={'Access-Control-Allow-Origin': '*'})
    p.route(source, respond)
    try:
        manager(p)
        install(p, source)
        # Simulate a persisted pause from the former digest-only policy.
        p.evaluate('''async () => {
          const db = await new Promise(resolve => {const r=indexedDB.open('haohanyh-harness:plugins');r.onsuccess=()=>resolve(r.result)})
          const tx = db.transaction('installed','readwrite'), store = tx.objectStore('installed')
          const r = store.get('fixture-page')
          r.onsuccess = () => store.put({...r.result,blocked:'pluginChanged'},'fixture-page')
          await new Promise(resolve => tx.oncomplete=resolve);db.close()
        }''')
        remote = release('1.0.3')
        p.reload()
        expect(dialog).to_contain_text('可以继续使用当前版本')
        button(dialog, '稍后再说').click()
        page.click()
        frame = p.frame_locator('iframe[title="fixture-page"]')
        frame.get_by_label('样本').fill('keep me')
        # An optional update must leave even an open, stateful plugin instance intact.
        remote = release('').replace('1.0.4', '1.0.5')
        p.clock.set_fixed_time(p.evaluate('Date.now() + 86400000'))
        p.evaluate("window.dispatchEvent(new Event('focus'))")
        expect(dialog).to_contain_text('发现新版本 1.0.5')
        button(dialog, '稍后再说').click()
        expect(frame.get_by_label('样本')).to_have_value('keep me')
        remote = release('1.0.3+')
        p.evaluate("window.dispatchEvent(new Event('online'))")
        expect(dialog).to_contain_text('高于 1.0.3（不含该版本）')
        expect(page).to_have_count(0)
        expect(p.locator('iframe')).to_have_count(0)
        button(dialog, '稍后再说').click()
        manager(p)
        expect(row).to_contain_text('高于 1.0.3')
        expect(button(row, '停用插件')).to_have_attribute('aria-checked', 'true')
        # A known minimum survives a network error but can be withdrawn by the author.
        remote = None
        p.reload()
        expect(row).to_contain_text('下载失败')
        expect(page).to_have_count(0)
        expect(dialog).to_have_count(0)
        remote = original.replace("id: 'fixture-page'", "id: 'different'")
        button(p, '刷新').click()
        expect(row).not_to_contain_text('下载失败')
        expect(row).to_contain_text('高于 1.0.3')
        expect(page).to_have_count(0)
        # The author can drop the minimum and still offer an optional update.
        remote = release('')
        button(p, '刷新').click()
        expect(page).to_be_visible()
        expect(row).to_contain_text('发现新版本 1.0.4')
        expect(dialog).to_have_count(0)
        remote = original
        button(p, '刷新').click()
        expect(page).to_be_visible()
        expect(button(row, '更新')).to_have_count(0)
        remote = release('1.0.4')
        button(p, '刷新').click()
        expect(dialog).to_contain_text('至少为 1.0.4')
        button(dialog, '查看更新').click()
        expect(dialog).to_contain_text('1.0.3 → 1.0.4')
        expect(dialog).to_contain_text('至少为 1.0.4')
        button(dialog, '取消').click()
        expect(page).to_have_count(0)
        button(row, '更新').click()
        button(dialog, '确认更新').click()
        expect(page).to_be_visible()
        expect(row).to_contain_text('1.0.4')
        expect(button(row, '更新')).to_have_count(0)
        assert not network and not posts and not errors, (network, errors)
        print('PASS legacy pause, inclusive/exclusive minimum, offline, withdrawal, approval and reactivation')
    finally:
        p.context.close()


def isolation(browser):
    p,posts,network,errors=setup(browser)
    manager(p);button(p,'添加插件').click()
    drop(p,'''definePlugin({id:'screen',version:'1',name:'Screen',description:'</script><b>fixture</b>',async renderPage(host){
      let tests=[];try{parent.document.body}catch{tests.push('opaque')}
      try{await host.fetch('https://example.com/')}catch{tests.push('denied')}
      try{await fetch('https://example.com/')}catch{tests.push('blocked')}
      const b=document.createElement('button');b.textContent=tests.join(' ');b.onclick=()=>location.replace('about:blank');document.body.append(b)
    }})''')
    expect(p.get_by_role('dialog').last.locator('b')).to_have_count(0);button(p,'确认安装').click();expect(p.get_by_role('dialog')).to_have_count(0)
    p.keyboard.press('Escape');button(p,'Screen').click()
    p.frame_locator('iframe').get_by_text('opaque denied blocked').click();expect(p.locator('iframe')).to_have_count(0)
    assert not network and not errors and not posts
    p.context.close();print('PASS opaque origin, undeclared permission, direct fetch CSP, text rendering and navigation teardown')


def disabled_update(browser):
    p,posts,network,errors=setup(browser)
    try:
        source=BASE+'fixture-card.plugin.js'
        manager(p);install(p,source);button(p,'停用插件').click();expect(button(p,'启用插件')).to_be_visible()
        raw=SCRIPTS['fixture-card'].replace('1.0.0','1.0.1')
        p.route(source,lambda r:r.fulfill(body=raw,headers={'Access-Control-Allow-Origin':'*'}))
        button(p,'配置').click();button(p,'检查更新').click();expect(p.get_by_role('dialog').last).to_contain_text('确认后此插件处于停用状态')
        button(p,'确认更新').click();expect(p.get_by_role('dialog')).to_have_count(0)
        expect(p.get_by_role('article')).to_contain_text('1.0.1');expect(button(p,'启用插件')).to_be_enabled()
        p.reload();manager(p);expect(button(p,'启用插件')).to_be_enabled();expect(button(p,'Card fixture')).to_have_count(0)
        button(p,'启用插件').click();expect(button(p,'Card fixture')).to_have_count(1)
        assert not posts and not errors and network==[source],errors
        print('PASS approval of a new version preserves a disabled switch across reload')
    finally:p.context.close()


def card_workspace(browser):
    p,posts,network,errors=setup(browser)
    try:
        manager(p);install(p,upload('fixture-card'));p.keyboard.press('Escape')
        p.evaluate('''() => {window.folderName='chart-a';window.showDirectoryPicker=async()=>{
          const root=await navigator.storage.getDirectory(), dir=await root.getDirectoryHandle(folderName,{create:true})
          await dir.getFileHandle('example.txt',{create:true});return dir}}''')
        def choose(name):
            p.evaluate('name=>window.folderName=name',name)
            button(p.locator('#chat-sider'),'打开文件夹').click()
            expect(button(p.locator('main'),name)).to_be_visible();p.keyboard.press('Escape')
        choose('chart-a');p.locator('#chat-input').fill('cards');button(p,'发送').last.click()
        frames=p.locator('iframe[title="fixture-card"]');expect(frames).to_have_count(2)
        expect(frames.last.content_frame.locator('output')).to_be_visible()
        folder=button(p.locator('main'),'chart-a');folder.click();p.get_by_role('menuitem',name='关闭工作区').click()
        static=p.get_by_text('仅显示历史结果',exact=False)
        expect(folder).to_have_count(0);expect(frames).to_have_count(0);expect(static).to_have_count(2)
        choose('chart-b');expect(static).to_have_count(2);expect(frames).to_have_count(0)
        choose('chart-a');expect(frames).to_have_count(2);expect(static).to_have_count(0)
        expect(frames.first.content_frame.locator('output')).to_be_visible()
        # Simulate the browser changing its folder grant while the tab is out of focus.
        p.evaluate('''() => {
          const proto=FileSystemHandle.prototype, query=proto.queryPermission
          window.restoreGrant=()=>{proto.queryPermission=query;window.dispatchEvent(new Event('focus'))}
          proto.queryPermission=async()=> 'denied';window.dispatchEvent(new Event('focus'))
        }''')
        expect(frames).to_have_count(0);expect(static).to_have_count(2)
        p.evaluate('restoreGrant()');expect(frames).to_have_count(2)
        expect(frames.last.content_frame.locator('output')).to_be_visible()
        assert len(posts)==2 and not network and not errors,errors
        print('PASS workspace card teardown, switching folders, simulated grant loss and restoration')
    finally:p.context.close()


def revoke(browser):
    p,posts,network,errors=setup(browser)
    p.evaluate('delete window.showDirectoryPicker')
    manager(p);button(p,'添加插件').click()
    drop(p,'''definePlugin({id:'pending',version:'1',name:'Pending',description:'Synthetic fixture',permissions:{network:['https://example.com']},renderPage(host){
      const b=document.createElement('button');b.textContent='Start';b.onclick=async()=>{b.textContent='waiting';await host.fetch('https://example.com/');await host.storage.set('late',true)};document.body.append(b)
    }})''')
    button(p,'确认安装').click();expect(p.get_by_role('dialog')).to_have_count(0);p.keyboard.press('Escape')
    button(p,'Pending').press('Enter');expect(button(p,'返回对话')).to_be_focused()
    p.keyboard.press('Escape');expect(button(p,'Pending')).to_be_focused();expect(p.locator('iframe')).to_have_count(0)
    held=[];p.route('https://example.com/',lambda r:held.append(r))
    button(p,'Pending').click()
    with p.expect_request('https://example.com/'):
        p.frame_locator('iframe').get_by_text('Start').press('Enter')
    manager(p);button(p,'停用插件').click();expect(p.locator('iframe')).to_have_count(0)
    assert len(held)==1;held[0].fulfill(body='late',headers={'Access-Control-Allow-Origin':'*'})
    button(p,'启用插件').click();p.keyboard.press('Escape');button(p,'Pending').click()
    expect(p.frame_locator('iframe').get_by_text('Start')).to_be_visible()
    assert p.evaluate('''async()=>{const db=await new Promise(r=>{const q=indexedDB.open('haohanyh-harness:plugins');q.onsuccess=()=>r(q.result)});return new Promise(r=>{const q=db.transaction('data').objectStore('data').count();q.onsuccess=()=>{r(q.result);db.close()}})}''')==0
    other=p.context.new_page();other.route('**/_hm/profiles',lambda r:r.fulfill(json=[]));other.goto(p.url)
    expect(button(p,'刷新页面')).to_be_visible();expect(p.locator('iframe')).to_have_count(0)
    assert not network and not errors and not posts,errors
    p.context.close();print('PASS no picker, focus restoration, disable during fetch, late result ignored, old tab teardown')


def timeouts(browser):
    p,posts,network,errors=setup(browser)
    manager(p);button(p,'添加插件').click()
    drop(p,"definePlugin({id:'delay',version:'1',name:'Delay',description:'Timer fixture',renderPage(){return new Promise(()=>{})}})")
    button(p,'确认安装').click();expect(p.get_by_role('dialog')).to_have_count(0);p.keyboard.press('Escape')
    button(p,'Delay').click();expect(p.locator('iframe')).to_have_count(1)
    expect(p.locator('iframe')).to_have_count(0,timeout=14000);expect(p.locator('main')).to_contain_text('插件执行失败')
    assert not network and not errors and not posts
    p.context.close();print('PASS hung renderer reaches timeout and releases iframe')


def attachment_state(browser):
    import base64
    p,posts,network,errors=setup(browser)
    try:
        p.route('**/_hm/fixture/v1/models',lambda r:r.fulfill(json={'data':[{'id':'gpt-4o'}]}))
        p.route('**/_hm/profiles',lambda r:r.fulfill(json=[dict(id='fixture',name='Fixture',protocol='openai',visionModels=['gpt-4o'],baseUrl='https://api.openai.com/v1')],headers={'X-Profile-Revisions':'{"fixture":"test"}'}))
        p.reload();manager(p);install(p,upload('fixture-access'));p.keyboard.press('Escape')
        editor=p.locator('#chat-input');editor.fill('initial');editor.press('Enter');expect(p.locator('.ds-assistant-message-main-content')).to_have_count(1)
        editor.fill('draft')
        data=p.evaluate("()=>document.createElement('canvas').toDataURL().split(',')[1]")
        p.locator('main input[type=file]').set_input_files(dict(name='sample.png',mimeType='image/png',buffer=base64.b64decode(data)))
        preview=p.locator('img[alt="sample.png"]');expect(preview).to_be_visible()
        for choice,expected in [('拒绝','draft'),('确认允许','draft\nHello')]:
            button(p,'Access fixture').click();p.frame_locator('iframe').get_by_text('sendMessage').press('Enter')
            expect(p.get_by_role('dialog')).to_contain_text('Hello');expect(button(p,'拒绝')).to_be_focused()
            button(p,choice).hover();button(p,choice).click();expect(p.get_by_role('dialog')).to_have_count(0)
            button(p,'返回对话').click()
            expect(editor).to_have_text(expected);expect(preview).to_be_visible();assert len(posts)==1
        assert not errors and not network,errors
        print('PASS draft rejection and append preserve the original attachment without sending')
    finally:p.context.close()


def card_grants(browser):
    p,posts,network,errors=setup(browser)
    try:
        manager(p);button(p,'添加插件').click()
        drop(p,"""if(typeof host !== 'undefined')throw Error('No global host expected');
          definePlugin({id:'limited',name:'Limited',version:'1',description:'Demo',permissions:{model:true,sendMessage:true,network:['https://example.com']},
            tools:[{name:'fixture_ping',description:'Demo',inputSchema:{type:'object',properties:{a:{type:'number'},b:{type:'number'}}},
              run(){return {text:'visible-text',data:{label:'only-card'},card:{width:350,height:180}}}}],
            async renderCard(result,h){
              const actions=[h.storage.get('a'),h.storage.set('a',1),h.listDir('.'),h.fetch('https://example.com/'),h.complete({messages:[{role:'user',content:'test'}]}),h.sendMessage('test')]
              const denied=(await Promise.allSettled(actions)).filter(x=>x.status==='rejected').length
              document.body.textContent=result.data.label+' '+denied;await h.resize(308,110)
            }})""")
        button(p,'确认安装').click();expect(p.get_by_role('dialog')).to_have_count(0);p.keyboard.press('Escape')
        editor=p.locator('#chat-input');editor.fill('ping');editor.press('Enter')
        frame=p.locator('iframe[title="limited"]');expect(frame.content_frame.locator('body')).to_have_text('only-card 6')
        expect(frame).to_have_css('width','308px');expect(frame).to_have_css('height','110px')
        assert len(posts)==2 and 'visible-text' in str(posts[-1]) and 'only-card' not in str(posts[-1])
        assert not network and not errors,errors
        print('PASS registration without global host and read-only card capabilities, live resize')
    finally:p.context.close()


def page_state(browser):
    p,posts,network,errors=setup(browser)
    try:
        p.evaluate('delete window.showDirectoryPicker')
        manager(p);install(p,upload('fixture-access'));p.keyboard.press('Escape')
        editor=p.locator('#chat-input');answers=p.locator('.ds-assistant-message-main-content')
        editor.fill('ping');editor.press('Enter');expect(answers).to_have_count(1)
        assert posts[-1]['messages'][-1]['content']=='pong'
        wait=[];p.route('**/_hm/fixture/v1/chat/completions',lambda r:wait.append(r))
        with p.expect_request('**/_hm/fixture/v1/chat/completions'):
            editor.fill('background');editor.press('Enter')
        editor.fill('unchanged')
        button(p,'Access fixture').click();expect(p.frame_locator('iframe').locator('h2')).to_be_visible()
        p.locator('#chat-sider button[aria-controls="chat-sider"]').click()
        expect(button(p,'返回对话')).to_be_visible()
        wait.pop().fulfill(content_type='text/event-stream',body='data: {"choices":[{"delta":{"content":"completed-in-background"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
        expect(answers).to_have_count(2);button(p,'返回对话').click();expect(editor).to_have_text('unchanged')
        expect(answers.last).to_contain_text('completed-in-background')
        p.set_viewport_size({'width':360,'height':760})
        p.locator('main button[aria-controls="chat-sider"]').click();button(p,'Access fixture').click()
        expect(p.frame_locator('iframe').locator('h2')).to_be_visible();button(p,'返回对话').click()
        expect(editor).to_have_text('unchanged')
        assert not errors and not network,errors
        print('PASS no picker pure tool, mobile drawer, collapsed sidebar, background completion, draft preserved')
    finally:p.context.close()


def paged_directory(browser):
    p,posts,network,errors=setup(browser)
    try:
        manager(p);install(p,upload('fixture-paging'));p.keyboard.press('Escape')
        p.evaluate('''() => {window.showDirectoryPicker=async()=>{
          const root=await navigator.storage.getDirectory(), dir=await root.getDirectoryHandle('pagination',{create:true})
          for(let group=0;group<11;group++)await Promise.all(Array.from({length:50},(_,i)=>dir.getDirectoryHandle('d'+(group*50+i),{create:true})))
          for(const name of ['z.txt','a.txt']){
            const stream=await (await dir.getFileHandle(name,{create:true})).createWritable()
            await stream.write('line\\n'.repeat(2000)+'tail');await stream.close()
          }
          return dir}}''')
        button(p.locator('#chat-sider'),'打开文件夹').click();expect(button(p.locator('main'),'pagination')).to_be_visible();p.keyboard.press('Escape')
        p.locator('#chat-input').fill('pages');button(p,'发送').last.click()
        expect(p.locator('.ds-assistant-message-main-content')).to_have_count(1,timeout=15000)
        first, last, files = json.loads(posts[-1]['messages'][-1]['content'])
        assert (first, last) == (500, 52) and files == {'z.txt':'tail', 'a.txt':'tail'}, files
        assert not errors and not network,errors
        print('PASS directory and file continuation across 552 entries and two long files')
    finally:p.context.close()


def unavailable_store(browser):
    p,posts,network,errors=setup(browser)
    try:
        p.add_init_script('''const openDB=indexedDB.open.bind(indexedDB);
          indexedDB.open=(name,...rest)=>{if(name==='haohanyh-harness:plugins')throw new DOMException('Test','QuotaExceededError');return openDB(name,...rest)}''')
        p.reload();manager(p);expect(p.locator('[data-plugin-view]')).to_contain_text('插件存储不可用');p.keyboard.press('Escape')
        p.locator('#chat-input').fill('ordinary');button(p,'发送').last.click()
        expect(p.locator('.ds-assistant-message-main-content')).to_have_count(1)
        assert 'tools' not in posts[-1] and 'plugins' not in str(posts[-1]) and not errors and not network,errors
        print('PASS failed plugin database stays local to the manager, ordinary chat still works')
    finally:p.context.close()


def concurrent_sessions(browser):
    p,posts,network,errors=setup(browser)
    try:
        manager(p);button(p,'添加插件').click()
        source=SCRIPTS['fixture-access']
        drop(p,source.replace("host.writeFile('fixture.txt', content)","host.fetch('https://example.com/').then(()=>host.writeFile('fixture.txt', content))"))
        button(p,'确认安装').click();expect(p.get_by_role('dialog')).to_have_count(0);p.keyboard.press('Escape')
        p.evaluate('''() => {window.folders=[];window.showDirectoryPicker=async()=>{
            const root=await navigator.storage.getDirectory(), dir=await root.getDirectoryHandle('test-'+folders.length,{create:true});folders.push(dir);return dir
        }}''')
        held=[];p.route('https://example.com/',lambda route:held.append(route))
        def start(i):
            button(p.locator('#chat-sider'),'打开文件夹').click();expect(button(p.locator('main'),'test-'+str(i))).to_be_visible();p.keyboard.press('Escape')
            p.locator('#chat-input').fill('write');button(p,'发送').last.click()
        with p.expect_request('https://example.com/'):start(0)
        button(p,'开启新对话').first.click();start(1)
        expect(p.locator('main').get_by_text('Access fixture fixture_write',exact=True)).to_be_visible()
        expect(p.locator('iframe')).to_have_count(1);assert len(held)==1
        button(p,'停止生成').click();expect(button(p,'停止生成')).to_have_count(0)
        assert len(held)==1
        held[0].fulfill(body='ok',headers={'Access-Control-Allow-Origin':'*'})
        prompt=p.get_by_role('dialog',name='Access fixture');expect(prompt).to_contain_text('test-0');button(prompt,'允许修改').press('Enter')
        expect(p.locator('iframe')).to_have_count(0)
        assert p.evaluate('''async()=>Promise.all(folders.map(async dir=>{const f=await dir.getFileHandle('fixture.txt').catch(()=>null);return f?(await f.getFile()).text():null}))''')==['approved',None]
        assert not errors and not network and len(held)==1,errors
        print('PASS two active sessions, serialized tool, immediate stop of queued call, original workspace confirmed')
    finally:p.context.close()


def tool_limits(browser):
    p,posts,network,errors=setup(browser)
    try:
        p.clock.install();p.reload();p.locator('#chat-input').wait_for()
        manager(p);button(p,'添加插件').click()
        drop(p,SCRIPTS['fixture-access'].replace("return 'pong'", 'return new Promise(()=>{})'))
        button(p,'确认安装').click();expect(p.get_by_role('dialog')).to_have_count(0);p.keyboard.press('Escape')
        def send(content):
            p.locator('#chat-input').fill(content);button(p,'发送').last.click()
        send('ping');frame=p.locator('iframe[title="fixture-access"]')
        expect(frame).to_have_count(1)
        # Ensure initialization has settled before advancing the production runtime clock.
        expect(frame.content_frame.locator('html')).to_have_attribute('lang','zh')
        p.clock.fast_forward(61000);expect(frame).to_have_count(0)
        answers=p.locator('.ds-assistant-message-main-content');expect(answers).to_have_count(1)
        assert '超时' in posts[-1]['messages'][-1]['content']
        p.evaluate('''() => {window.showDirectoryPicker=async()=>window.folder=await (await navigator.storage.getDirectory()).getDirectoryHandle('timer-folder',{create:true})}''')
        button(p.locator('#chat-sider'),'打开文件夹').click();directory=button(p.locator('main'),'timer-folder');expect(directory).to_be_visible();p.keyboard.press('Escape')
        allowed=button(p,'允许修改')
        read="async()=>await (await (await folder.getFileHandle('fixture.txt')).getFile()).text()"
        send('write');expect(allowed).to_be_visible();p.clock.fast_forward(62000);expect(allowed).to_be_visible()
        allowed.click();expect(answers).to_have_count(2);assert p.evaluate(read)=='approved'
        p.evaluate("async()=>{const stream=await (await folder.getFileHandle('fixture.txt')).createWritable();await stream.write('untouched');await stream.close()}")
        send('write');expect(allowed).to_be_visible();p.clock.fast_forward(181000);expect(allowed).to_have_count(0)
        expect(answers).to_have_count(3);assert '超时' in posts[-1]['messages'][-1]['content'] and p.evaluate(read)=='untouched'
        send('write');expect(allowed).to_be_visible();manager(p);button(p,'停用插件').click();expect(frame).to_have_count(0)
        button(p,'启用插件').click();p.keyboard.press('Escape');expect(allowed).to_have_count(0);expect(answers).to_have_count(4)
        assert p.evaluate(read)=='untouched'
        send('write');expect(allowed).to_be_visible();directory.click();p.get_by_role('menuitem',name='关闭工作区').click()
        expect(allowed).to_have_count(0);expect(frame).to_have_count(0);assert p.evaluate(read)=='untouched'
        button(p.locator('#chat-sider'),'打开文件夹').click();expect(directory).to_be_visible();p.keyboard.press('Escape')
        send('write');expect(allowed).to_be_visible()
        other=p.context.new_page();other.route('**/_hm/profiles',lambda r:r.fulfill(json=[]));other.goto(p.url)
        expect(button(p,'刷新页面')).to_be_visible();expect(allowed).to_have_count(0);expect(frame).to_have_count(0)
        assert p.evaluate(read)=='untouched'
        assert not network and not errors,errors
        print('PASS simulated clock for active tool and confirmations, disable, detach and page ownership loss while awaiting approval')
    finally:p.context.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',headless=True)
        check(browser);updates(browser);automatic_updates(browser);minimum_versions(browser);isolation(browser);revoke(browser);timeouts(browser);tool_limits(browser)
        concurrent_sessions(browser);page_state(browser);unavailable_store(browser);paged_directory(browser)
        attachment_state(browser);card_grants(browser);disabled_update(browser);card_workspace(browser)
        from enhance_versions_browser import shared_storage
        shared_storage(browser)
        browser.close()
