"""Optional Playwright regression. Use an isolated context and a loopback server."""
import os
import re
from pathlib import Path
from playwright.sync_api import sync_playwright

OUT = Path('tmp/settings-shots')
OUT.mkdir(parents=True, exist_ok=True)
URL = 'http://127.0.0.1:' + str(int(os.environ.get('PORT', '8091')))
SIZES = [(1920,1080),(1440,900),(1280,720),(1024,768),(768,1024),(390,844),(375,812),(360,740)]


def measure(page, w, h):
    page.set_viewport_size({'width': w, 'height': h})
    page.wait_for_function('([w,h]) => innerWidth===w && innerHeight===h', arg=[w,h])
    page.evaluate('() => new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))')
    info = page.get_by_role('tabpanel').evaluate('''p=>({
      overflow:[p,p.parentElement,p.parentElement.parentElement,document.documentElement,document.querySelector('[role=tablist][class*=navigation]')].filter(Boolean).map(x=>x.scrollWidth-x.clientWidth),
    edges:Array.from(p.children,r=>r.querySelectorAll('button')[r.querySelectorAll('button').length-1]?.getBoundingClientRect().right).filter(Number.isFinite),
      controls:[...p.querySelectorAll('button,select,input')].filter(x=>x.offsetWidth&&x.getBoundingClientRect().right>innerWidth+1).map(x=>x.tagName)
    })''')
    assert max(info['overflow']) <= 1 and not info['controls'], (w, info)
    return info['edges']


def check_legal(page, en):
    locale = 'en-US' if en else 'zh-CN'
    tab = page.get_by_role('tab', name='Terms & Privacy' if en else '服务协议', exact=True)
    tab.click()
    panel = page.get_by_role('tabpanel')
    # The legal panel includes four plugin policy links alongside terms, privacy and license.
    assert panel.get_by_role('link').count() == 7
    for w, h in [(1440, 900), (390, 844), (320, 680)]:
        measure(page, w, h)
        page.get_by_role('dialog').screenshot(path=OUT/f'legal-{locale}-{w}.png')
    for name in ['terms', 'privacy', 'license']:
        path = f'/static/legal/{locale}/{name}.html'
        with page.expect_popup() as opened:
            panel.locator(f'a[href=".{path}"]').click()
        doc = opened.value
        doc.wait_for_load_state('load')
        assert doc.url == URL + path and doc.locator('html').get_attribute('lang') == locale
        assert doc.evaluate('window.opener === null')
        assert doc.locator('nav [aria-current]').get_attribute('href') == f'./{name}.html'
        assert doc.locator('main h1').count() == 1
        assert doc.evaluate('document.documentElement.scrollWidth <= innerWidth')
        assert all('/static/legal/' in url for url in doc.evaluate(
            "performance.getEntriesByType('resource').map(r=>r.name)"))
        if name == 'license':
            assert doc.locator('pre').inner_text().strip() == Path('LICENSE').read_text().strip()
        else:
            body = doc.locator('main').inner_text()
            assert '芯异构（福州）信息科技有限公司' in body
            assert ('December 22, 2026' if en else '2026 年 12 月 22 日') in body
            assert doc.locator('a[href="mailto:lmj-mc@outlook.com"]').count() == 1
            doc.locator('summary').click()
            expected_sections = 10 if name == 'terms' else 9
            assert doc.locator('details a').count() == doc.locator('h2').count() == expected_sections
            doc.locator('details a').nth(2).click()
            assert doc.url.endswith('#section-3')
        doc.locator('header a[hreflang]').click()
        other = 'zh-CN' if en else 'en-US'
        doc.wait_for_url(f'**/static/legal/{other}/{name}.html')
        doc.close()
        assert tab.get_attribute('aria-selected') == 'true'
    measure(page, 1440, 900)


def check(browser, en):
    context = browser.new_context(locale='en-US' if en else 'zh-CN', viewport={'width':1440,'height':900})
    page = context.new_page()
    page.set_default_timeout(5000)
    errors = []
    page.on('pageerror',lambda e:errors.append(e.name))
    page.on('console',lambda msg:errors.append('console') if msg.type=='error' else None)
    page.on('request',lambda r:errors.append('unexpected audio') if re.search(r'/tts|/speech|/audio',r.url) else None)
    context.route(URL+'/_hm/profiles',lambda route:route.fulfill(
        json=[{'id':'fixture','name':'Fixture provider','baseUrl':'https://fixture.invalid/v1','protocol':'openai'}],
        headers={'X-Haohanyh-Proxy':'1','X-Profile-Revisions':'{"fixture":"fixture-r1"}'}))
    context.route(URL+'/_hm/fixture/v1/models',lambda route:route.fulfill(json={'data':[
        {'id':'gpt-5','context_length':65536,'reasoning_efforts':['low','high'],'max_output_tokens':8192},
        {'id':'gpt-image-2.6'},
        {'id':'kimi-fixture'}
    ]}))
    context.route('**/chat/completions',lambda route:route.fulfill(content_type='text/event-stream',body='data: {"choices":[{"delta":{"content":"Spring morning under blue skies. The river meanders past a quiet village."}}]}\n\ndata: [DONE]\n\n'))
    page.goto(URL)
    def t(c,e):return e if en else c
    def btn(name):return page.get_by_role('button',name=name,exact=True)
    def switch(c,e):page.get_by_role('tab',name=t(c,e),exact=True).click()
    def capture(name):
        if not en:page.screenshot(animations='disabled',path=OUT/(name+'.png'))
    page.locator('#chat-input').wait_for()
    btn(t('设置','Settings')).click()
    assert not re.search('朗读|音色|voice|aloud',page.get_by_role('tabpanel').inner_text(),re.I)
    capture('general')
    for w,h in SIZES:measure(page,w,h)
    check_legal(page, en)
    measure(page,1440,900)
    switch('模型与 API','Models & API')
    page.locator('b').filter(has_text='Fixture provider').first.wait_for()
    capture('models')
    assert page.get_by_text(t('在此浏览器明文保存密钥','Save key as plain text in this browser'),exact=True).count() == 0
    for w,h in SIZES:
        measure(page,w,h)
        if w==390:capture('mobile')
    page.get_by_role('tabpanel').locator('summary').first.click()
    page.get_by_role('tabpanel').locator('details[open] button[title]').first.click()
    for w,h in SIZES:measure(page,w,h)
    measure(page,1440,900)
    capture('details')
    page.locator('summary').first.click()
    for w,h in SIZES:measure(page,w,h)
    measure(page,1440,900)
    switch('通用设置','General')
    page.get_by_role('radio',name=t('深色','Dark')).click()
    switch('模型与 API','Models & API')
    capture('dark')
    panel=page.get_by_role('tabpanel')
    add=btn(t('＋ 添加提供商','＋ Add provider'))
    catalog=panel.locator('summary').first
    catalog.click()
    add.scroll_into_view_if_needed()
    add.click()
    editor=panel.get_by_role('heading',name=t('添加模型提供商','Add model provider'))
    editor.wait_for()
    # Opening the inline form brings its first fields into view without collapsing the catalog.
    assert panel.evaluate('''p => {
        const rect = p.querySelector('[data-provider-editor]').getBoundingClientRect()
        const viewport = p.getBoundingClientRect()
        return rect.top >= viewport.top && rect.top + 180 <= viewport.bottom
    }''')
    assert panel.locator('details[open]').count() == 1
    assert editor.bounding_box()['y'] > btn(t('编辑','Edit')).last.bounding_box()['y']
    btn(t('自定义模型 API','Custom model API')).click()
    page.locator('input[type=url]').fill('https://example.test/'+'long-url-'*30)
    for w,h in SIZES:measure(page,w,h)
    measure(page,360,430)
    btn(t('取消','Cancel')).click()
    assert add.is_visible() and not editor.is_visible()
    assert panel.locator('details[open]').count() == 1
    alias='Preview-'+'long-model-name-'*18
    page.get_by_placeholder(t('模型别名 / ID','Model alias / ID')).first.fill(alias)
    btn(t('添加','Add')).first.click()
    page.get_by_title(alias,exact=True).first.click()
    for w,h in SIZES:measure(page,w,h)
    measure(page,1440,900)
    switch('通用设置','General')
    page.get_by_role('radio',name=t('浅色','Light')).click()
    switch('数据管理','Data')
    assert page.get_by_role('switch',name=t('是否密钥保存在浏览器内','Save keys in this browser')).count() == 1
    capture('data')
    for confirm in [False,True]:
        if confirm:
            btn(t('清空图片','Clear images')).click()
            btn(t('清空全部','Clear all')).click()
        for w,h in SIZES:
            edges=measure(page,w,h)
            assert len(edges)==6 and max(edges)-min(edges)<=1,(w,edges)
            print(t('CN','EN'),confirm,w,edges)
            if not confirm and w==390:capture('mobile-data')
    measure(page,1440,900)
    page.keyboard.press('Escape')
    box=page.locator('#chat-input')
    page.evaluate('''()=>{
        window.partialFrames=new Set()
        const observer = new MutationObserver(()=>{
            const start=document.body.innerText.indexOf('Spring morning')
            if(start>=0){
                const line=document.body.innerText.slice(start).split(String.fromCharCode(10))[0]
                if('Spring morning under blue skies. The river meanders past a quiet village.'.startsWith(line)) window.partialFrames.add(line.length)
            }
        })
        observer.observe(document.body,{characterData:true,childList:true,subtree:true})
    }''')
    box.fill('Hello')
    box.press('Enter')
    page.get_by_text('Spring morning',exact=False).first.wait_for()
    page.get_by_text('Spring morning under blue skies. The river meanders past a quiet village.',exact=True).first.wait_for()
    assert not re.search('朗读|麦克风|read aloud|voice input',page.locator('body').aria_snapshot(),re.I)
    frames=page.evaluate('()=>window.partialFrames.size')
    print('Distinct typewriter frames:',frames)
    assert frames>1
    capture('actions')
    page.reload()
    page.get_by_text('Hello',exact=True).first.wait_for()
    if not en:
        requests = []
        def demo(route):
            req=route.request
            assert req.headers.get('x-haohanyh-base')=='https://fixture.invalid/v1'
            assert req.headers.get('x-haohanyh')=='1'
            assert req.headers.get('authorization')=='Bearer dummy-local-fixture'
            if req.url.endswith('/models'):
                route.fulfill(json={'data':[
                    {'id':'local-o3','context_length':32000,'reasoning_efforts':['low','high'],'max_output_tokens':6000},
                    {'id':'local-plain','context_length':12000,'max_output_tokens':2000},
                    {'id':'local-qwen','capabilities':{'thinking_protocol':'qwen-toggle'}}
                ]})
            else:
                requests.append(req.post_data_json)
                route.fulfill(content_type='text/event-stream',body='data: {"choices":[{"delta":{"content":"Verified local response."}}]}\n\ndata: [DONE]\n\n')
        context.route(URL+'/_hm/custom/**',demo)
        btn('设置').click()
        switch('模型与 API','Models & API')
        btn('＋ 添加提供商').click()
        btn('自定义模型 API').click()
        page.get_by_label('Provider ID',exact=True).fill('demo')
        page.get_by_label('显示名称').fill('Demo')
        page.locator('input[type=url]').fill('https://fixture.invalid')
        page.get_by_label('API Key', exact=True).fill('dummy-local-fixture')
        btn('测试连接').click()
        page.get_by_text('连接正常 · 3 个模型').wait_for()
        btn('创建提供商').click()
        add.wait_for()
        assert panel.locator('b').last.inner_text() == 'Demo'
        saved = page.evaluate("JSON.parse(localStorage.getItem('haohanyh-harness:connections'))")
        demo_connection = next(c for c in saved['custom'] if c['name'] == 'Demo')
        assert demo_connection['key'] == ''
        assert {'local-o3','local-plain','local-qwen'} <= set(demo_connection['models'])
        assert not page.evaluate("sessionStorage.getItem('haohanyh-harness:connection-keys')")
        assert 'dummy-local-fixture' not in page.evaluate("localStorage.getItem('haohanyh-harness:connections')")
        page.reload()
        btn('设置').click()
        switch('模型与 API','Models & API')
        panel = page.get_by_role('tabpanel')
        panel.locator('b').filter(has_text='Demo').first.wait_for()
        assert page.evaluate("(id)=>JSON.parse(localStorage.getItem('haohanyh-harness:connections'))['custom'].some(c=>c.id===id)", demo_connection['id'])
        assert not page.evaluate("sessionStorage.getItem('haohanyh-harness:connection-keys')")
        panel.get_by_text(t('需补填密钥','Key required'),exact=True).wait_for()
        demo_card = panel.locator('div[class*=card]').filter(has_text='Demo')
        demo_card.get_by_role('button',name=t('编辑','Edit'),exact=True).click()
        api_key = page.get_by_label('API Key', exact=True)
        assert api_key.get_attribute('type') == 'text'
        assert api_key.get_attribute('autocomplete') == 'off'
        api_key.fill('dummy-local-fixture')
        assert api_key.input_value() == '•' * len('dummy-local-fixture')
        btn(t('保存','Save')).click()
        demo_card.get_by_role('button',name=t('刷新','Refresh'),exact=True).wait_for()
        panel.locator('summary').last.click()
        panel.get_by_title('local-o3',exact=True).click()
        effort=page.get_by_label('思考强度')
        assert effort.locator('option').all_text_contents()==['自动','低','高']
        assert page.get_by_label('上下文预算').input_value()==''
        page.get_by_text('有效输入 · 49152',exact=True).wait_for()
        model=page.get_by_label('模型 ID')
        model.select_option(label='local-plain')
        assert effort.count()==0 and page.get_by_label('最大输出 Token').input_value()=='4096'
        model.select_option(label='local-qwen')
        assert page.get_by_label('思考模式').locator('option').all_text_contents()==['自动','关闭','开启']
        model.select_option(label='local-o3')
        page.get_by_text('高级设置',exact=True).click()
        page.get_by_label('自定义上下文上限').fill('32000')
        page.get_by_label('自定义输出上限').fill('6000')
        page.get_by_text('有效输入 · 24400',exact=True).wait_for()
        page.get_by_label('自定义输入上限').fill('22000')
        page.get_by_text('有效输入 · 22000',exact=True).wait_for()
        effort.select_option(label='高')
        page.get_by_label('最大输出 Token').fill('8000')
        btn('保存').click()
        page.get_by_text('参数超过允许范围',exact=False).wait_for()
        page.get_by_label('最大输出 Token').fill('2600')
        btn('保存').click()
        page.get_by_text('已保存',exact=True).wait_for()
        capture('effort')
        page.keyboard.press('Escape')
        page.locator('button[class*=modelPicker]:visible').first.click()
        page.get_by_role('menuitem',name='模型').click()
        page.get_by_role('menuitemradio',name='local-o3',exact=True).click()
        box.fill('Check reasoning')
        box.press('Enter')
        page.get_by_text('Verified local response.',exact=True).wait_for()
        assert len(requests)==1 and requests[0]['model']=='local-o3'
        assert requests[0]['max_tokens']==2600 and requests[0]['reasoning_effort']=='high'
        print('Mock connection, re-entered temporary key, effort switch and request passed')
    assert not errors,errors
    page.close()
    if not en:
        reopened = context.new_page()
        reopened.set_default_timeout(5000)
        reopened.goto(URL)
        reopened.locator('#chat-input').wait_for()
        btn = lambda name: reopened.get_by_role('button',name=name,exact=True)
        btn(t('设置','Settings')).click()
        reopened.get_by_role('tab',name=t('模型与 API','Models & API'),exact=True).click()
        panel = reopened.get_by_role('tabpanel')
        panel.locator('b').filter(has_text='Demo').first.wait_for()
        assert panel.get_by_text(t('需补填密钥','Key required'),exact=True).count() == 1
        assert reopened.evaluate("JSON.parse(localStorage.getItem('haohanyh-harness:connections'))['custom'].some(c=>c.name==='Demo')")
        assert reopened.evaluate("JSON.parse(localStorage.getItem('haohanyh-harness:connections'))['custom'].some(c=>c.name==='Demo'&&c.key==='')")
        assert reopened.evaluate("!sessionStorage.getItem('haohanyh-harness:connection-keys') || !JSON.parse(sessionStorage.getItem('haohanyh-harness:connection-keys'))[JSON.parse(localStorage.getItem('haohanyh-harness:connections'))['custom'].find(c=>c.name==='Demo').id]")
        assert 'dummy-local-fixture' not in reopened.evaluate("localStorage.getItem('haohanyh-harness:connections')")
        print('New provider remains after reload and appears as key-required in a new tab')
        reopened.close()
    context.close()


def check_vault(browser):
    context = browser.new_context(locale='zh-CN', viewport={'width':1280,'height':880})
    context.set_default_timeout(6000)
    context.route(URL+'/_hm/profiles', lambda route: route.fulfill(json=[]))
    context.route(URL+'/_hm/custom/models', lambda route: route.fulfill(json={'data': [{'id':'gpt-5'}]}))
    # An isolated test authenticator keeps the user's real browser vault untouched.
    context.add_init_script('''
        if (!localStorage.getItem('haohanyh:connections')) {
            localStorage.setItem('haohanyh:connections', JSON.stringify({custom: [{
                id:'demo', name:'Demo', protocol:'openai', models:['gpt-5'],
                key:'test-vault-fixture', baseUrl:'https://fixture.invalid/v1'
            }]}))
        }
        window.verifications = 0
        Object.defineProperty(navigator, 'credentials', {value: {
            create: async () => ({ rawId: new Uint8Array([1, 2, 3]).buffer,
                getClientExtensionResults: () => ({prf:{enabled:true}}) }),
            get: async () => {
                window.verifications++
                return { getClientExtensionResults: () => ({
                    prf: { results: { first: new Uint8Array(32).fill(19).buffer } }
                }) }
            }
        }})
    ''')
    def data(p):
        p.get_by_role('button', name='设置', exact=True).click()
        p.get_by_role('tab', name='数据管理').click()
    def choose(p, label, value):
        p.get_by_role('button', name=label).click()
        p.get_by_role('option', name=value, exact=True).click()
    page = context.new_page()
    page.clock.install()
    page.goto(URL)
    page.locator('#chat-input').wait_for()
    data(page)
    toggle = page.get_by_role('switch')
    duration = page.get_by_role('button', name='Passkey 解锁时长')
    assert duration.count() == 0
    page.get_by_text('已关闭', exact=True).click()
    # This authenticator supplies the PRF output only on verification.
    page.get_by_role('button', name='完成密钥设置').click()
    duration.wait_for()
    assert toggle.is_checked()
    choose(page, 'Passkey 解锁时长', '15 分钟')
    assert page.evaluate('window.verifications') == 1
    page.get_by_role('dialog').screenshot(path=OUT/'vault-settings.png')
    measure(page,360,740)
    page.screenshot(path=OUT/'vault-mobile.png')
    measure(page,1280,880)
    page.get_by_text('已开启', exact=True).click()
    warning = page.get_by_role('dialog', name='关闭浏览器密钥保存？')
    confirm = warning.get_by_role('button', name=re.compile('确认关闭'))
    assert confirm.is_disabled() and '5' in confirm.inner_text() and toggle.is_checked()
    assert warning.locator('svg').evaluate('s => getComputedStyle(s).color') == confirm.evaluate('b => getComputedStyle(b).backgroundColor')
    assert '明文' in warning.inner_text() and 'Passkey' in warning.inner_text()
    page.screenshot(path=OUT/'vault-warning.png')
    page.keyboard.press('Escape')
    warning.wait_for(state='hidden')
    assert toggle.is_checked()
    # A second tab shares the unlock until the scope changes, then reload locks it.
    peer = context.new_page()
    peer.goto(URL)
    peer.locator('#chat-input').wait_for()
    data(peer)
    peer.wait_for_timeout(400)
    assert not peer.get_by_text('使用 Passkey 解锁').count()
    # Only the newest tab can change policy. The old tab still observes storage changes.
    page.get_by_role('button', name='刷新页面').wait_for()
    assert page.locator('#root').get_attribute('inert') is not None
    choose(peer, '重新解锁 Passkey', '关闭当前页面')
    peer.get_by_text('关闭当前页面', exact=True).wait_for()
    page.get_by_text('关闭当前页面', exact=True).wait_for()
    peer.reload()
    peer.get_by_role('button', name='稍后解锁').click()
    data(peer)
    choose(peer, 'Passkey 解锁时长', '5 分钟')
    assert peer.evaluate('window.verifications') == 0
    page.get_by_text('5 分钟', exact=True).wait_for()
    choose(peer, '重新解锁 Passkey', '关闭浏览器或关机')
    peer.get_by_text('使用 Passkey 解锁').wait_for(state='hidden')
    assert peer.evaluate('window.verifications') == 0
    verified = page.evaluate('window.verifications')
    assert verified == 1
    page.get_by_role('button', name='刷新页面').click()
    peer.get_by_role('button', name='刷新页面').wait_for()
    data(page)
    assert not page.get_by_role('button', name='稍后解锁').count()
    peer.close()
    page.get_by_role('button', name='导出模型', exact=True).click()
    export = page.get_by_role('dialog', name='导出模型与 API')
    export.get_by_text('以明文导出 API Key', exact=False).wait_for()
    assert verified + page.evaluate('window.verifications') == 2
    page.clock.fast_forward(5 * 60_000 + 100)
    export.wait_for(state='hidden')
    page.get_by_role('button', name='稍后解锁').click()
    page.get_by_role('button', name='使用 Passkey 解锁').click()
    assert verified + page.evaluate('window.verifications') == 3
    # Browser-scoped unlock survives reload within the configured duration.
    page.get_by_role('button', name='使用 Passkey 解锁').wait_for(state='hidden')
    page.reload()
    data(page)
    page.get_by_role('button', name='使用 Passkey 解锁').wait_for(state='hidden')
    assert not page.get_by_role('button', name='稍后解锁').count()
    assert '5 分钟' in duration.inner_text()
    page.get_by_text('已开启', exact=True).click()
    assert confirm.is_disabled() and '5' in confirm.inner_text()
    warning.get_by_role('button', name='保持开启').click()
    assert toggle.is_checked()
    page.get_by_text('已开启', exact=True).click()
    page.wait_for_timeout(4200)
    assert confirm.is_disabled() and toggle.is_checked()
    warning.get_by_role('button', name='确认关闭', exact=True).wait_for()
    assert toggle.is_checked() and page.evaluate("!!localStorage.getItem('haohanyh-harness:key-vault-v2')")
    warning.screenshot(path=OUT/'vault-confirm.png')
    confirm.click()
    duration.wait_for(state='hidden')
    assert not toggle.is_checked() and page.evaluate('window.verifications') == 0
    assert not page.evaluate("localStorage.getItem('haohanyh-harness:key-vault-v2')")
    assert 'test-vault-fixture' not in page.evaluate('JSON.stringify([localStorage,sessionStorage])')
    context.close()
    print('Vault policy, tab sharing, cancellation and delayed disable passed')


with sync_playwright() as pw:
    chromium = pw.chromium.launch(channel='chrome',headless=True)
    check_vault(chromium)
    for english in [False,True]:check(chromium,english)
    chromium.close()
