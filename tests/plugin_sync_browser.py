"""Two isolated 8091 contexts, fixture origins and the real Worker module over stdio."""
import json
import subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from plugins_browser import setup, button, manager, install
from plugin_fixtures import BASE, SCRIPTS

# No listener or network service. Playwright forwards only synthetic sync traffic.
WORKER = '''
import worker from './worker.js'
import {createInterface} from 'node:readline'
const data=new Map()
const kv={get:async k=>data.get(k)??null,put:async(k,v)=>data.set(k,v),
 list:async({prefix})=>({list_complete:true,keys:Array.from(data.keys()).filter(k=>k.startsWith(prefix)).map(name=>({name}))})}
for await(const line of createInterface({input:process.stdin})){
 const {url,headers,body}=JSON.parse(line)
 const res=await worker.fetch(new Request(url,{method:'POST',headers,body}),{PLUGIN_SYNC_KV:kv})
 process.stdout.write(JSON.stringify({status:res.status,headers:Object.fromEntries(res.headers),body:await res.text()})+'\\n')
}
'''


def check(browser,worker):
    a,_,_,ea=setup(browser)
    b,_,net,eb=setup(browser)
    calls=[]
    offline=False
    fail_revoke=False
    def fixture(route):
        req=route.request
        assert req.method=='POST' and req.headers.get('origin')=='http://127.0.0.1:8091'
        assert 'cookie' not in req.headers and '?' not in req.url
        calls.append(req.url.split('/')[-1])
        if offline or (fail_revoke and req.url.endswith('/revoke')):route.abort();return
        worker.stdin.write(json.dumps(dict(url=req.url,headers=req.headers,body=req.post_data))+'\n');worker.stdin.flush()
        res=json.loads(worker.stdout.readline());route.fulfill(**res)
    for p in (a,b):
        p.route('https://chat.567890123.xyz/_hm/plugin-sync/**',fixture)
        manager(p)
    def click(p,label):button(p,label).last.click()
    def sync(p):click(p,'同步与列表备份')
    def fresh(p):
        sync(p);click(p,'立即同步');expect(button(p,'立即同步')).to_be_enabled();expect(p.get_by_role('alert')).to_have_count(0)
    def code(p):
        click(p,'查看');button(p,'隐藏').wait_for();value=p.get_by_label('同步码',exact=True).input_value();click(p,'隐藏');assert len(value)==64;return value
    def pending(p):
        click(p,'已安装');expect(button(p,'检查插件')).to_have_count(1);expect(p.locator('iframe')).to_have_count(0)
    try:
        install(a,BASE+'fixture-access.plugin.js');sync(a);assert not calls
        with a.expect_download() as download:click(a,'导出列表')
        backup=download.value.path();data=json.loads(backup.read_text(encoding='utf8'))
        assert set(data['plugins'][0])=={'id','version','source','enabled','sha256'}
        sync(b)
        for _ in range(2):
            b.locator('input[accept=".json"]').set_input_files(backup);click(b,'合并到待确认列表');expect(b.get_by_role('dialog')).to_have_count(0)
            pending(b);sync(b)
        assert not calls and not net
        click(a,'开启同步');expect(button(a,'立即同步')).to_be_enabled();old=code(a)
        assert 'create' in calls and 'push' in calls
        b.get_by_label('同步码',exact=True).fill(old);click(b,'配对');expect(button(b,'立即同步')).to_be_enabled();pending(b)
        expect(b.get_by_role('article')).to_contain_text('来自同步列表')
        sync(b);click(b,'停止同步');expect(button(b,'开启同步')).to_be_enabled();pending(b)
        expect(b.get_by_role('article')).to_contain_text('来自 JSON 导入')
        sync(b);b.get_by_label('同步码',exact=True).fill(old);click(b,'配对');expect(button(b,'立即同步')).to_be_enabled();pending(b)
        click(b,'本机拒绝');expect(b.get_by_text('本机已拒绝',exact=False)).to_be_visible();fresh(b);pending(b);assert not net
        click(b,'检查插件');click(b,'确认安装');expect(button(b,'停用插件')).to_have_count(1)
        offline=True;click(a,'已安装');click(a,'停用插件');sync(a);expect(a.get_by_role('alert')).to_be_visible()
        offline=False;fresh(a);fresh(b);click(b,'已安装');expect(button(b,'启用插件')).to_have_count(1)
        click(b,'启用插件');sync(b);expect(button(b,'立即同步')).to_be_enabled();fresh(a);click(a,'已安装');expect(button(a,'停用插件')).to_have_count(1)
        click(a,'配置');click(a,'卸载');click(a,'卸载');expect(a.get_by_role('dialog')).to_have_count(0);fresh(a);fresh(b);click(b,'已安装');expect(button(b,'卸载')).to_have_count(0);expect(b.get_by_role('article')).to_have_count(0)
        install(a,BASE+'fixture-access.plugin.js');fresh(a);fresh(b);pending(b)
        # Diverge while offline, then converge by operation instead of replacing the whole list.
        offline=True
        install(a,BASE+'fixture-card.plugin.js');sync(a);expect(a.get_by_role('alert')).to_be_visible()
        install(b,BASE+'fixture-paging.plugin.js');sync(b);expect(b.get_by_role('alert')).to_be_visible()
        offline=False;fresh(a);fresh(b);fresh(a)
        for p in (a,b):
            click(p,'已安装');expect(p.get_by_role('article')).to_have_count(3);sync(p)
        fail_revoke=True
        click(a,'重新生成同步码');click(a,'重新生成同步码');expect(a.get_by_role('alert')).to_be_visible()
        expect(button(a,'重新生成同步码')).to_be_disabled();assert code(a)!=old
        fail_revoke=False;fresh(a);new=code(a);assert new!=old
        sync(b);click(b,'立即同步');expect(b.get_by_role('alert')).to_be_visible();click(b,'停止同步');expect(button(b,'开启同步')).to_be_enabled()
        click(b,'已安装');expect(b.get_by_role('article')).to_have_count(1);expect(button(b,'检查插件')).to_have_count(0)
        expect(b.get_by_role('article')).to_contain_text('Paging fixture')
        sync(b);click(b,'开启同步');expect(button(b,'立即同步')).to_be_enabled();click(b,'已安装')
        expect(b.get_by_role('article')).to_have_count(1);expect(button(b,'检查插件')).to_have_count(0)
        sync(b);click(b,'停止同步');expect(button(b,'开启同步')).to_be_enabled()
        b.get_by_label('同步码',exact=True).fill(new);click(b,'配对');expect(button(b,'立即同步')).to_be_enabled()
        click(b,'已安装');expect(b.get_by_role('article')).to_have_count(3);expect(button(b,'检查插件')).to_have_count(2)
        # The switch changes while the receiving browser still shows the previous approval dialog.
        demo=b.get_by_role('article').filter(has_text='fixture-access.plugin.js')
        button(demo,'检查插件').click();review=b.get_by_role('dialog').last
        expect(review).to_contain_text('确认后启用此插件')
        click(a,'已安装');button(a.get_by_role('article').filter(has_text='Access fixture'),'停用插件').click()
        sync(a);expect(button(a,'立即同步')).to_be_enabled();expect(a.get_by_role('alert')).to_have_count(0)
        with b.expect_response('**/_hm/plugin-sync/pull'):
            b.evaluate("window.dispatchEvent(new Event('online'))")
        expect(demo).to_contain_text('确认后此插件处于停用状态')
        click(b,'确认安装');expect(review).to_contain_text('请重新确认');click(b,'取消')
        expect(button(b,'检查插件')).to_have_count(2);expect(button(b,'Access fixture')).to_have_count(0)
        button(demo,'检查插件').click();expect(review).to_contain_text('确认后此插件处于停用状态')
        click(b,'确认安装');expect(b.get_by_role('dialog')).to_have_count(0)
        expect(button(demo,'启用插件')).to_be_enabled();expect(button(b,'Access fixture')).to_have_count(0)
        expect(b.locator('iframe')).to_have_count(0)
        # Reviewing a newer version on A must not turn off the approved version on B.
        click(a,'已安装')
        local = a.get_by_role('article').filter(has_text='Access fixture')
        button(local,'启用插件').click();fresh(a);fresh(b);click(b,'已安装')
        expect(button(b,'Access fixture')).to_be_visible()
        source = BASE+'fixture-access.plugin.js'
        newer = SCRIPTS['fixture-access'].replace('1.0.0','1.0.1')
        a.route(source,lambda r:r.fulfill(body=newer,headers={'Access-Control-Allow-Origin':'*'}))
        click(a,'已安装');button(local,'配置').click();button(local,'检查更新').click()
        click(a,'确认更新');expect(local).to_contain_text('1.0.1')
        before = net.count(source)
        fresh(a);fresh(b);click(b,'已安装')
        expect(demo).to_have_count(2)
        expect(button(demo,'停用插件')).to_have_attribute('aria-checked','true')
        expect(button(demo,'检查插件')).to_be_visible()
        button(b,'Access fixture').click()
        expect(b.frame_locator('iframe[title="fixture-access"]').locator('h2')).to_be_visible()
        assert net.count(source) == before
        assert not ea and not eb
        print('PASS JSON, unpair isolation, no passive fetch, local decline, pairing, divergent offline changes, retry, toggle, uninstall, reinstall, failed rotation recovery, revoke, re-pair and stale approval')
    finally:
        a.context.close();b.context.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',headless=True)
        with subprocess.Popen(['node','--input-type=module','-e',WORKER],cwd=Path(__file__).resolve().parents[1],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,encoding='utf8') as worker:
            check(browser,worker)
        browser.close()
