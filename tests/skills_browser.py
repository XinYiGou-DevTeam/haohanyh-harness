"""Production composer, local file import and captured gateway requests. Run with pnpm start."""
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright
from enhance_browser import SCRIPT, enhance_frame, enhance_view
from plugins_browser import button, install, manager, setup, URL


NAME = 'skill-creator'
TOKEN = '/' + NAME
BODY = 'INSTRUCTIONS_42'
PROMPT = '帮我创建一个整理会议纪要的技能'


def library(page):
    return page.evaluate("""async () => {
      const db = await new Promise(resolve => {
        const req = indexedDB.open('haohanyh-harness:plugins')
        req.onsuccess = () => resolve(req.result)
      })
      const get = req => new Promise(resolve => req.onsuccess = () => resolve(req.result))
      const config = await get(db.transaction('skills').objectStore('skills').get('config'))
      const count = await get(db.transaction('installed').objectStore('installed').count())
      db.close()
      return {...config, count}
    }""")


def add(page, name, description, marker):
    text = f'''---
name: {name}
description: {description}
allowed-tools: Read
---
{marker}
'''
    with TemporaryDirectory() as tmp:
        path = Path(tmp) / 'SKILL.md'
        path.write_text(text, encoding='utf8')
        with page.expect_file_chooser() as picker:
            button(enhance_frame(page), '导入 SKILL.md').click()
        picker.value.set_files(path)
        dialog = enhance_frame(page).get_by_role('dialog', name='新建技能')
        expect(dialog.locator('textarea')).to_have_value(text)
        button(dialog, '保存').click()
        expect(dialog).to_have_count(0)
        expect(enhance_frame(page).get_by_role('checkbox', name=name)).to_be_checked()


def check(browser):
    p, posts, network, errors = setup(browser)
    p.context.grant_permissions(['clipboard-read', 'clipboard-write'], origin=URL)
    e = p.locator('#chat-input')
    tokens = e.locator('[data-skill-id]')
    options = p.locator('#skill-options [role=option]')
    send = button(p, '发送').last
    press = p.keyboard.press
    insert = p.keyboard.insert_text
    def skills():
        button(p, 'Harness增强').click()
        button(enhance_frame(p), 'Skills').click()

    def content(text):
        assert e.text_content() == text, (text, e.inner_html())

    def selected():
        return library(p)['selected'].get('', [])

    try:
        button(p, '设置').click()
        expect(p.get_by_role('tab', name='技能')).to_have_count(0)
        press('Escape')
        e.press('/')
        content('/')
        expect(button(p, '管理技能')).to_have_count(0)
        expect(options).to_have_count(0)
        e.fill('')
        manager(p)
        install(p, SCRIPT)
        press('Escape')
        expect(button(p, '插件')).to_be_focused()
        expect(e).to_have_attribute('aria-autocomplete', 'list')
        e.press('/')
        options.filter(has_text='管理技能').click()
        expect(button(enhance_frame(p), 'Skills')).to_have_attribute('aria-pressed', 'true')
        expect(p.get_by_role('dialog')).to_have_count(0)
        expect(enhance_frame(p).get_by_role('dialog')).to_have_count(0)
        add(p, 'notes', 'skill-creator 会议纪要', 'NOTES_17')
        add(p, NAME, '创建技能' * 40, BODY)
        enabled = enhance_frame(p).get_by_role('checkbox', name=NAME)
        enabled.uncheck()
        enabled.check()
        button(p, '返回对话').click()
        expect(e).to_be_focused()
        assert library(p)['count'] == 1
        e.fill('')
        box = e.bounding_box()
        e.press_sequentially('/skill-cre')
        expect(options).to_have_count(2)
        expect(options.first).to_have_attribute('aria-selected', 'true')
        expect(options.first).to_contain_text(TOKEN)
        assert e.bounding_box() == box
        assert options.first.evaluate('e=>e.querySelector("span").scrollWidth > e.querySelector("span").clientWidth')
        assert options.last.bounding_box()['y'] < box['y']
        press('ArrowDown')
        expect(options.last).to_have_attribute('aria-selected', 'true')
        press('ArrowUp')
        # IME uses Enter before the application does, including the keyCode 229 fallback.
        assert e.evaluate("""e=>[ {isComposing:true}, {keyCode:229} ].every(init=>
            e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true,...init})))""")
        assert not selected() and not posts
        press('Enter')
        expect(options).to_have_count(0)
        content(TOKEN + ' ')
        assert e.evaluate("""e=>{
          const s = getSelection(), token = e.firstChild
          return document.activeElement===e && s.anchorNode===token.nextSibling && s.anchorOffset===1 &&
            token.contentEditable==='false' && Number(getComputedStyle(token).fontWeight)>Number(getComputedStyle(e).fontWeight)
        }""")
        skill_id = tokens.get_attribute('data-skill-id')
        assert selected() == [skill_id] and not posts
        ime = p.context.new_cdp_session(p)
        ime.send('Input.imeSetComposition', {'text': 'bang', 'selectionStart': 4, 'selectionEnd': 4})
        assert e.evaluate("""e=>e.dispatchEvent(new KeyboardEvent('keydown',{
            key:'Enter', bubbles:true, cancelable:true}))""")
        assert not posts
        ime.send('Input.insertText', {'text': PROMPT[0]})
        insert(PROMPT[1:] + ' Test!')
        content(TOKEN + ' ' + PROMPT + ' Test!')
        assert e.evaluate('e=>e.childNodes.length===2 && e.lastChild.nodeType===3')
        for _ in ' Test!':
            press('Backspace')
        press('Enter')
        expect(p.locator('.ds-assistant-message-main-content')).to_have_count(1)
        expect(p.locator('main [class^=bubble-]')).to_have_text(TOKEN + ' ' + PROMPT)
        content(TOKEN + ' ')
        expect(send).to_have_attribute('aria-disabled', 'true')
        insert('a')
        press('Backspace')
        expect(send).to_have_attribute('aria-disabled', 'true')
        press('Enter')
        assert len(posts) == 1 and str(posts[0]).count(BODY) == 1
        last = posts[0]['messages'][-1]
        assert last['role'] == 'user' and last['content'].endswith(TOKEN + ' ' + PROMPT)
        assert BODY in last['content'] and 'user-level' in last['content']
        assert 'allowed-tools' not in str(posts) and not posts[0].get('tools')
        expect(p.locator('body')).not_to_contain_text(BODY)
        insert('草稿 A')
        button(p, '开启新对话').click()
        content('')
        e.fill('第一行\n\n第三行\n')
        content('第一行\n\n第三行\n')
        assert e.bounding_box()['height'] > box['height']
        e.press_sequentially('/notes')
        press('Tab')
        press('Shift+Enter')
        insert('末行')
        content('第一行\n\n第三行\n/notes \n末行')
        assert selected() == [tokens.get_attribute('data-skill-id')]
        press('Control+a')
        press('Delete')
        skills()
        notes = enhance_frame(p).get_by_role('checkbox', name='notes')
        notes.uncheck()
        press('Escape')
        e.focus()
        press('Control+z')
        content('第一行\n\n第三行\n\n末行')
        assert not tokens.count() and not selected()
        skills()
        notes.check()
        press('Escape')
        e.fill('前文  尾部')
        press('Home')
        for _ in '前文 ':
            press('ArrowRight')
        e.press_sequentially('/skill-cre')
        options.first.click()
        expect(e).to_be_focused()
        insert('中间')
        content('前文 ' + TOKEN + ' 中间尾部')
        for _ in ' 中间':
            press('ArrowLeft')
        press('Backspace')
        content('前文  中间尾部')
        assert not selected()
        press('Control+z')
        expect(tokens).to_have_count(1)
        assert selected() == [skill_id]
        press('Control+Shift+z')
        assert not selected()
        press('Control+z')
        press('Control+a')
        press('Control+x')
        content('')
        assert not selected()
        assert p.evaluate('navigator.clipboard.readText()') == '前文 ' + TOKEN + ' 中间尾部'
        press('Control+z')
        assert selected() == [skill_id]
        press('Control+a')
        press('Delete')
        assert not selected()
        press('Control+v')
        expect(e).to_have_text('前文 ' + TOKEN + ' 中间尾部')
        assert not selected() and not tokens.count()
        e.fill('')
        e.press_sequentially('/skill-cre')
        press('Escape')
        expect(options).to_have_count(0)
        content('/skill-cre')
        assert not selected()
        press('Shift+Enter')
        e.press_sequentially('/note')
        press('Tab')
        content('/skill-cre\n/notes ')
        insert('草稿 B')
        sidebar = p.locator('#chat-sider')
        chat = sidebar.get_by_role('button', name=TOKEN + ' ' + PROMPT)
        chat.click()
        content(TOKEN + ' 草稿 A')
        expect(tokens).to_have_text(TOKEN)
        button(p, '开启新对话').click()
        content('/skill-cre\n/notes 草稿 B')
        expect(tokens).to_have_text('/notes')
        e.fill('')
        for pattern in ('https://example.org/skill', 'D:/skill', '普通/skill', '/tmp/skill', '/zzzz'):
            e.fill('')
            e.press_sequentially(pattern)
            expect(options).to_have_count(0)
            content(pattern)
        assert not selected()
        press('Tab')
        expect(e).not_to_be_focused()
        content('/zzzz')
        e.fill('')
        e.press_sequentially('/skill-cre')
        press('Tab')
        press('/')
        expect(options).to_have_count(2)
        expect(options.first).to_contain_text('/notes')
        press('Tab')
        press('/')
        expect(options).to_have_count(1)
        expect(options).to_have_attribute('data-page', 'skills')
        press('Backspace')
        content(TOKEN + ' /notes ')
        expect(tokens).to_have_count(2)
        assert len(selected()) == 2
        insert('合并')
        press('Enter')
        expect(p.locator('.ds-assistant-message-main-content')).to_have_count(1)
        assert len(posts) == 2 and str(posts[1]).count(BODY) == str(posts[1]).count('NOTES_17') == 1
        expect(tokens).to_have_count(2)
        skills()
        enabled.uncheck()
        press('Escape')
        content('/notes ')
        chat.click()
        content('草稿 A')
        skills()
        enabled.check()
        press('Escape')
        expect(tokens).to_have_count(0)
        e.fill('')
        e.press_sequentially('/skill-cre')
        press('Escape')
        e.press_sequentially('ator')
        expect(options).to_have_count(0)
        content(TOKEN)
        press('Shift+Enter')
        insert('第一行\n\n第二行')
        press('Enter')
        expect(p.locator('.ds-assistant-message-main-content')).to_have_count(2)
        assert BODY not in str(posts[-1]) and len(posts) == 3
        assert posts[-1]['messages'][-1]['content'] == TOKEN + '\n第一行\n\n第二行'
        e.press_sequentially('/skill-cre')
        expect(options).to_have_count(2)
        press('Control+Enter')
        expect(p.locator('.ds-assistant-message-main-content')).to_have_count(3)
        assert posts[-1]['messages'][-1]['content'] == '/skill-cre'
        assert BODY not in str(posts[-1]) and len(posts) == 4
        e.press_sequentially('/zzzz')
        press('Enter')
        expect(p.locator('.ds-assistant-message-main-content')).to_have_count(4)
        assert posts[-1]['messages'][-1]['content'] == '/zzzz'
        assert BODY not in str(posts[-1]) and len(posts) == 5
        button(p, '开启新对话').click()
        p.get_by_role('tab', name='生图').click()
        expect(p.locator('textarea#chat-input')).to_be_visible()
        e.press_sequentially('/skill')
        expect(options).to_have_count(0)
        e.fill('')
        p.get_by_role('tab', name='进阶').click()
        p.set_viewport_size({'width': 320, 'height': 620})
        p.emulate_media(color_scheme='dark')
        e.press_sequentially('/skill')
        expect(options).to_have_count(3)
        expect(options.last).to_have_attribute('data-page', 'skills')
        assert p.locator('#skill-options').evaluate('e=>{const r=e.parentNode.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight && e.scrollWidth<=e.clientWidth}')
        options.first.click()
        content(TOKEN + ' ')
        insert('保留这段正文')
        p.set_viewport_size({'width': 1320, 'height': 980})
        skills()
        card = enhance_view(p).locator('article').filter(has=enabled)
        button(card, '编辑').click()
        edit = enhance_frame(p).get_by_role('dialog', name=NAME)
        source = edit.locator('textarea')
        source.fill(source.input_value().replace('name: ' + NAME, 'name: renamed'))
        button(edit, '保存').click()
        expect(edit).to_have_count(0)
        content('/renamed 保留这段正文')
        expect(tokens).to_have_attribute('data-skill-id', skill_id)
        assert selected() == [skill_id]
        button(enhance_view(p).locator('article').filter(has_text='renamed'), '删除').click()
        button(enhance_frame(p).get_by_role('dialog', name='删除技能'), '删除').click()
        expect(enhance_frame(p).get_by_role('dialog', name='删除技能')).to_have_count(0)
        press('Escape')
        content('保留这段正文')
        assert not tokens.count() and not selected()
        assert not errors and not network, (errors, network)
        print('PASS native file import, keyboard, mouse, IME, clipboard, history, sessions, requests and modes')
    finally:
        p.context.close()


def slash_settings(browser):
    p, posts, network, errors = setup(browser)
    view = enhance_view(p)
    editor = p.locator('#chat-input')
    token = editor.locator('[data-skill-id]')
    options = p.locator('#skill-options [role=option]')
    master = view.get_by_role('switch', name='启用斜杠命令')
    invoke = view.get_by_role('switch', name='调用技能')
    reset = button(view, '恢复默认')
    shortcuts = {'skills': 'Skills', 'mcp': 'MCP', 'extensions':'扩展接入', 'scripts':'脚本接入', 'sessions': '会话管理', 'usage': '用量统计', 'settings': '设置'}

    def settings():
        button(p, 'Harness增强').click()
        button(view, '设置').click()
        expect(master).to_be_visible()

    def back(from_editor=False):
        button(p, '返回对话').click()
        expect(editor if from_editor else button(p, 'Harness增强')).to_be_focused()

    def switch(name):
        return view.get_by_role('switch', name='/' + name)

    def defaults():
        expect(master).to_be_checked()
        expect(invoke).to_be_checked()
        for name in shortcuts:
            expect(switch(name)).to_have_attribute('aria-checked', 'true' if name == 'skills' else 'false')
        expect(reset).to_be_disabled()

    try:
        manager(p)
        install(p, SCRIPT)
        settings()
        expect(view.locator('nav button')).to_have_text(['MCP', 'Skills', '扩展接入', '脚本接入', '会话管理', '用量统计', '设置'])
        defaults()
        for name in shortcuts:
            if name != 'skills':
                switch(name).click()
        button(view, 'Skills').click()
        add(p, NAME, '创建技能', BODY)
        # Focus the composer before the next frame restores the previous sidebar button.
        button(p, '返回对话').evaluate('''button => {
            button.click()
            queueMicrotask(() => document.querySelector('#chat-input').focus())
        }''')
        p.evaluate('() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))')
        expect(editor).to_be_focused()
        editor.press_sequentially('/skill-cre')
        editor.press('Enter')
        expect(token).to_have_text(TOKEN)
        p.keyboard.insert_text('保留草稿 ')
        before = library(p)
        for name, tab in shortcuts.items():
            editor.press('End')
            editor.press_sequentially('/' + name)
            expect(options.first).to_have_attribute('data-page', name)
            if name == 'mcp':
                options.first.click()
            else:
                editor.press('Tab' if name == 'sessions' else 'Enter')
            expect(button(view, tab)).to_have_attribute('aria-pressed', 'true')
            back(True)
            assert editor.text_content() == TOKEN + ' 保留草稿 '
            assert library(p) == before and not posts

        settings()
        invoke.click()
        switch('mcp').click()
        button(view, 'Skills').click()
        expect(view.get_by_role('checkbox', name=NAME)).to_be_checked()
        button(view, '打开斜杠命令设置').click()
        expect(invoke).not_to_be_checked()
        back()
        expect(token).to_have_count(0)
        expect(editor).to_have_text('保留草稿')
        editor.press('End')
        editor.press('/')
        expect(options).to_have_count(6)
        expect(p.locator('#skill-options [data-page=mcp]')).to_have_count(0)
        editor.press('Escape')
        expect(options).to_have_count(0)
        expect(editor).to_have_text('保留草稿 /')
        assert library(p) == before and not posts
        editor.press('Backspace')
        editor.press_sequentially('/settings')
        editor.press('Enter')
        master.click()
        expect(invoke).to_be_disabled()
        expect(switch('usage')).to_be_disabled()
        back(True)
        expect(editor).to_have_text('保留草稿')
        p.reload()
        settings()
        expect(master).not_to_be_checked()
        expect(invoke).not_to_be_checked()
        expect(switch('usage')).to_be_checked()
        expect(switch('mcp')).not_to_be_checked()
        back()
        editor.press_sequentially('/settings')
        expect(options).to_have_count(0)
        expect(token).to_have_count(0)
        editor.press('Enter')
        expect(p.locator('.ds-assistant-message-main-content')).to_have_count(1)
        assert len(posts) == 1 and posts[0]['messages'][-1]['content'] == '/settings'
        assert BODY not in str(posts) and library(p) == before
        button(p, '开启新对话').click()
        settings()
        master.click()
        expect(switch('usage')).to_be_enabled()
        expect(invoke).not_to_be_checked()
        reset.click()
        defaults()
        back()
        expect(token).to_have_text(TOKEN)
        assert not network and not errors, (network, errors)
        print('PASS slash settings, all seven shortcuts, draft, pause, reload, literal request and reset')
    finally:
        p.context.close()


def lifecycle(browser):
    p, posts, network, errors = setup(browser)
    e = p.locator('#chat-input')
    token = e.locator('[data-skill-id]')
    row = p.get_by_role('article').filter(has_text='Haohanyh Harness增强')

    def unavailable():
        expect(token).to_have_count(0)
        e.press_sequentially(TOKEN)
        expect(p.locator('#skill-options')).to_have_count(0)
        expect(button(p, '管理技能')).to_have_count(0)
        expect(token).to_have_count(0)

    try:
        manager(p)
        install(p, SCRIPT)
        button(p, 'Harness增强').click()
        button(enhance_frame(p), 'Skills').click()
        add(p, NAME, '创建技能', BODY)
        button(p, '返回对话').click()
        expect(button(p, 'Harness增强')).to_be_focused()
        e.press_sequentially('/skill')
        e.press('Tab')
        p.keyboard.insert_text('保留正文 ')
        expect(token).to_have_text(TOKEN)
        manager(p)
        button(row, '停用插件').click()
        expect(button(row, '启用插件')).to_be_visible()
        p.keyboard.press('Escape')
        expect(button(p, '插件')).to_be_focused()
        expect(e).to_have_text('保留正文')
        e.press('End')
        unavailable()
        e.press('Enter')
        expect(p.locator('.ds-assistant-message-main-content')).to_have_count(1)
        assert posts[-1]['messages'][-1]['content'] == '保留正文 ' + TOKEN
        assert BODY not in str(posts)
        button(p, '开启新对话').click()
        manager(p)
        button(row, '启用插件').click()
        expect(button(row, '停用插件')).to_be_visible()
        p.keyboard.press('Escape')
        expect(token).to_have_text(TOKEN)
        manager(p)
        button(row, '详情').click()
        button(row, '卸载').click()
        dialog = p.get_by_role('dialog')
        expect(dialog.get_by_role('checkbox')).not_to_be_checked()
        button(dialog, '卸载').click()
        expect(row).to_have_count(0)
        p.keyboard.press('Escape')
        expect(button(p, '插件')).to_be_focused()
        assert library(p)['count'] == 0 and library(p)['skills'][0]['name'] == NAME
        unavailable()
        e.fill('')
        p.reload()
        e.wait_for()
        unavailable()
        e.fill('')
        manager(p)
        install(p, SCRIPT)
        p.keyboard.press('Escape')
        expect(token).to_have_text(TOKEN)
        assert not network and not errors, (network, errors)
        print('PASS disable, literal slash, plain request, re-enable, uninstall and reinstall')
    finally:
        p.context.close()


def legacy_mobile(browser):
    # Seed the actual previous database shape before loading the upgraded production app.
    p = browser.new_page(locale='zh-CN', viewport={'width': 375, 'height': 740},
                         is_mobile=True, has_touch=True)
    p.set_default_timeout(5000)
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    posts = []
    def reply(route):
        posts.append(route.request.post_data_json)
        route.fulfill(content_type='text/event-stream',
                     body='data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')

    p.route(URL + '_hm/profiles', lambda route: route.fulfill(
        json=[dict(id='fixture', name='Fixture', protocol='openai', baseUrl='https://api.deepseek.com/v1')],
        headers={'X-Profile-Revisions':'{"fixture":"test"}'}))
    p.route(URL + '_hm/fixture/v1/models', lambda route: route.fulfill(json={'data':[{'id':'deepseek-flash'}]}))
    p.route(URL + '_hm/fixture/v1/chat/completions', reply)
    p.route(URL, lambda route: route.fulfill(body='<html></html>', content_type='text/html'), times=1)
    p.goto(URL)
    p.evaluate(r"""() => new Promise((resolve, reject) => {
      const req = indexedDB.open('haohanyh-harness:plugins', 2)
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore('enhance')
        const skills = ['old', 'off'].map(id => ({id, name: id, description: '旧技能', source: 'SKILL.md', enabled: id === 'old'}))
        store.put({skills, selected: {'': ['old', 'old', 'off'], 'existing-chat': ['old']}, logging:false, servers:[]}, 'config')
        for (const {id} of skills) {
          store.put('---\nname: '+id+'\ndescription: 旧技能\n---\nlegacy_'+id, id)
        }
        store.put(1234, 'historyBefore')
      }
      req.onsuccess = () => { req.result.close(); resolve() }
      req.onerror = () => reject(req.error)
    })""")
    p.reload()
    e = p.locator('#chat-input')
    token = e.locator('[data-skill-id]')
    expect(e).to_be_visible()
    expect(token).to_have_count(0)
    expect(e).not_to_be_focused()
    expect(button(p, '发送')).to_have_attribute('aria-disabled', 'true')
    assert library(p)['count'] == 0
    assert p.evaluate("""async () => {
      const req = indexedDB.open('haohanyh-harness:plugins')
      const db = await new Promise(resolve => req.onsuccess=()=>resolve(req.result))
      const get = (name, key) => new Promise(resolve => {
        const q = db.transaction(name).objectStore(name).get(key)
        q.onsuccess = () => resolve(q.result)
      })
      const config = await get('enhance', 'config')
      const ok = db.version===3 && !('skills' in config) && !('selected' in config) && !config.logging &&
        (await get('enhance','historyBefore'))===1234 && !(await get('enhance','old')) &&
        (await get('skills','old')).includes('legacy_old') && (await get('skills','off')).includes('legacy_off')
      db.close()
      return ok
    }""")
    p.goto(URL + '#plugins')
    install(p, SCRIPT)
    p.keyboard.press('Escape')
    expect(token).to_have_text('/old')
    expect(token).to_have_attribute('data-skill-id', 'old')
    e.tap()
    p.keyboard.press('Control+a')
    p.keyboard.press('Backspace')
    e.press_sequentially('/o')
    options = p.locator('#skill-options [role=option]')
    expect(options).to_have_count(1)
    options.first.tap()
    expect(e).to_be_focused()
    expect(token).to_have_text('/old')
    p.keyboard.insert_text('中文！')
    assert e.text_content() == '/old 中文！'
    assert library(p)['selected'] == {'existing-chat':['old'], '':['old']}
    p.reload()
    expect(token).to_have_text('/old')
    assert e.text_content() == '/old '
    e.tap()
    p.keyboard.press('End')
    p.keyboard.insert_text('旧版迁移')
    button(p, '发送').tap()
    expect(p.locator('.ds-assistant-message-main-content')).to_have_text('ok')
    assert len(posts) == 1 and str(posts[0]).count('legacy_old') == 1
    assert 'legacy_off' not in str(posts[0]) and posts[0]['messages'][-1]['content'].endswith('/old 旧版迁移')
    expect(token).to_have_text('/old')
    assert not errors, errors
    p.close()
    print('PASS v2 migration, disabled and duplicate IDs, preserved plugin state, mobile tap, reload and send')


if __name__ == '__main__':
    with sync_playwright() as pw, pw.chromium.launch(channel='chrome', headless=True) as browser:
        check(browser)
        slash_settings(browser)
        lifecycle(browser)
        legacy_mobile(browser)
