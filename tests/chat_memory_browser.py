"""Exercise the local production UI in an isolated profile with a mock DeepSeek endpoint."""
import json
from playwright.sync_api import expect, sync_playwright

URL = 'http://127.0.0.1:8091/'
TITLE = '预算计划测试'
MODEL = 'deepseek-flash'
SUMMARY = '用户叫阿澜，预算已从 3.5 万更正为 5.3 万。'
LEDGER = '账本位置在 D:/plan-2026/notes.md。'


def check(browser, scenario):
    page = browser.new_page(locale='zh-CN', reduced_motion='reduce', service_workers='block')
    page.set_default_timeout(6000)
    errors, requests, summaries, held = [], [], [], []
    uploads = []
    files = scenario == 'files'
    model = 'claude-opus-4-6' if files else MODEL
    protocol = 'anthropic' if files else 'openai'
    path = 'messages' if files else 'chat/completions'
    page.on('pageerror', lambda err: errors.append(str(err)))

    def fixture(route):
        req = route.request
        if req.url == URL or req.url.startswith(URL + 'static/'):
            route.continue_()
        elif req.url == URL + '_hm/profiles':
            route.fulfill(json=[{'id': 'fixture', 'name': 'Fixture', 'protocol': protocol,
                                 'baseUrl': 'https://api.anthropic.com/v1' if files else 'https://api.deepseek.com/v1'}],
                          headers={'X-Profile-Revisions': '{"fixture":"test"}'})
        elif req.url == URL + '_hm/fixture/v1/models':
            route.fulfill(json={'data': [{'id': model}]})
        elif files and req.url == URL + '_hm/fixture/v1/files' and req.method == 'POST':
            uploads.append(req.post_data_buffer)
            route.fulfill(json={'id': 'file-api-recent'})
        elif req.url == URL + '_hm/fixture/v1/' + path and req.method == 'POST':
            payload = req.post_data_json
            if 'Summarize the supplied earlier conversation' in payload.get('system', payload['messages'][0]['content']):
                summaries.append(payload)
                if scenario == 'stop':
                    held.append(route)
                    return
                answer = SUMMARY
            else:
                requests.append(payload)
                if (scenario == 'overflow' and len(requests) == 1) or scenario == 'repeat':
                    route.fulfill(status=400, json={'error': {'code': 'context_length_exceeded', 'message': 'too many tokens'}})
                    return
                answer = '测试回答第' + str(len(requests)) + '次'
            if scenario == 'started' or files:
                events = ([{'choices': [{'delta': {'content': '已输出的内容'}}]},
                           {'error': {'code': 'context_length_exceeded'}}] if not files else [
                    {'type': 'message_start', 'message': {}},
                    {'type': 'content_block_start', 'index': 0, 'content_block': {'type': 'text', 'text': answer}},
                    {'type': 'content_block_stop', 'index': 0},
                    {'type': 'message_delta', 'delta': {'stop_reason': 'end_turn'}},
                    {'type': 'message_stop'}])
                route.fulfill(content_type='text/event-stream', body=''.join('data: ' + json.dumps(e) + '\n\n' for e in events))
                return
            event = {'choices': [{'delta': {'content': answer}, 'finish_reason': 'stop'}]}
            route.fulfill(content_type='text/event-stream', body='data: ' + json.dumps(event) + '\n\ndata: [DONE]\n\n')
        else:
            errors.append(req.url)
            route.abort()

    page.route('**/*', fixture)
    editor = page.locator('#chat-input')
    memory = page.locator('summary').filter(has_text='对话记忆')
    button = lambda name: page.get_by_role('button', name=name, exact=True)

    def reopen():
        page.reload()
        page.locator('#chat-sider').get_by_text(TITLE, exact=True).first.click()
        expect(page.get_by_text('最新进度已确认', exact=True)).to_be_visible()

    def send(value):
        editor.fill(value)
        editor.press('Enter')

    try:
        page.goto(URL)
        editor.wait_for()
        page.locator('button[class*=modelPicker]').first.wait_for()
        page.evaluate('''async ([title, model, count, ledger, files]) => {
          const db = await new Promise((resolve, reject) => {
            const request = indexedDB.open('chat-demo')
            request.onsuccess = () => resolve(request.result)
            request.onerror = () => reject(request.error)
          })
          const now = Date.now()
          const chat = {id:'budget',title,createdAt:now-10000,updatedAt:now,
                        models:{chat:{model,connectionId:'fixture'}}}
          const messages = []
          for(let i=0;i<=count;i++) {
            const content = i===0 ? '叫我阿澜，记住预算是 3.5 万。' : i===1 ? '更正，预算改为 5.3 万。' : i===2 ? ledger : '项目进度'+i
            messages.push({role:'user',content,files:[],id:'u'+i,createdAt:now})
            const text = i===count ? '最新进度已确认' : '历史回复'+i+'。'+'计划'.repeat(915)
            messages.push({role:'assistant',id:'a'+i,mode:'chat',model,status:'done',prefix:false,
              createdAt:now,blocks:[{type:'thinking',thinking:'SECRET'},{type:'text',text}]})
          }
          const tx = db.transaction(['sessions','sessionSummaries','files'],'readwrite')
          if (files) {
            for (const [index,id] of [[0,'old'],[count,'recent']]) {
              const blob = new Blob([id+' document'], {type:'text/plain'})
              tx.objectStore('files').put({id,blob})
              messages[index*2].files.push({id,name:id+'.txt',size:blob.size,isImage:false,mimeType:blob.type,serverId:null})
            }
          }
          tx.objectStore('sessions').put({...chat,messages})
          tx.objectStore('sessionSummaries').put({...chat,fileIds:[]})
          await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject})
          db.close()
        }''', [TITLE, model, 24 if files else 5 if scenario in ('overflow', 'repeat', 'started') else 12, LEDGER, files])
        reopen()
        if scenario == 'overflow':
            legacy = button('本次调用信息').first
            panel = page.get_by_role('dialog', name='本次调用信息')
            legacy.click()
            expect(panel).to_contain_text('此回复没有完整的调用快照')
            expect(panel).to_contain_text('未知')
            expect(panel.locator('footer')).to_have_count(0)
            legacy.click()
        send('继续，预算是多少？')
        if scenario == 'stop':
            expect(page.get_by_text('正在整理早期对话…', exact=True)).to_be_visible()
            button('停止生成').click()
            expect(page.get_by_text('正在整理早期对话…', exact=True)).to_have_count(0)
            expect(button('停止生成')).to_have_count(0)
            if held:
                held.pop().abort()
            assert not requests and len(summaries) == 1
        elif files:
            expect(page.get_by_text('测试回答第1次', exact=True)).to_be_visible()
            assert len(summaries) == len(requests) == len(uploads) == 1
            assert b'recent.txt' in uploads[0] and b'old.txt' not in uploads[0]
            assert 'old.txt' in str(summaries[0]) and 'file_id' not in str(summaries[0])
            assert 'file-api-recent' in str(requests[0]) and 'old.txt' not in str(requests[0])
        elif scenario == 'started':
            expect(page.get_by_text('模型仍无法容纳这次请求', exact=False)).to_be_visible()
            assert len(requests) == 1 and not summaries
        elif scenario in ('overflow', 'repeat'):
            if scenario == 'overflow':
                expect(page.get_by_text('测试回答第2次', exact=True)).to_be_visible()
            else:
                expect(page.get_by_text('模型仍无法容纳这次请求', exact=False)).to_be_visible()
            assert len(requests) == 2 and len(summaries) <= 1
            assert len(str(requests[1])) < len(str(requests[0]))
            assert requests[1]['messages'][-1]['content'] == '继续，预算是多少？'
        else:
            expect(page.get_by_text('测试回答第1次', exact=True)).to_be_visible()
            assert len(summaries) == len(requests) == 1
            assert summaries[0]['model'] == requests[0]['model'] == MODEL
            assert 'tools' not in summaries[0] and 'SECRET' not in str(summaries[0])
            assert '更正，预算改为 5.3 万' in str(summaries[0])
            assert '最新进度已确认' not in str(summaries[0])
            assert SUMMARY in str(requests[0]) and '最新进度已确认' in str(requests[0])
            assert '历史回复0。' not in str(requests[0]) and 'SECRET' not in str(requests[0])
            memory.first.click()
            expect(page.get_by_text(SUMMARY, exact=True)).to_be_visible()
            expect(page.get_by_text('与本轮问题相关的原文（按时间顺序）', exact=True)).to_be_visible()
            assert LEDGER not in str(requests[0])
            reopen()
            send('账本位置在哪里？')
            expect(page.get_by_text('测试回答第2次', exact=True)).to_be_visible()
            assert len(summaries) == 1 and SUMMARY in str(requests[1])
            assert LEDGER in str(requests[1]) and '叫我阿澜' not in str(requests[1])
            memory.last.click()
            expect(memory.last.locator('..')).to_contain_text(LEDGER)
            assert '测试回答第1次' in str(requests[1])
            button('设置').click()
            page.get_by_role('tab', name='通用设置').click()
            button('长对话记忆').click()
            page.get_by_role('option', name='仅本地摘录').click()
            expect(button('长对话记忆')).to_contain_text('仅本地摘录')
            reopen()
            page.set_viewport_size({'width':390,'height':844})
            send('还记得预算吗？')
            expect(page.get_by_text('测试回答第3次', exact=True)).to_be_visible()
            expect(memory.last).to_contain_text('部分摘录')
            memory.last.click()
            assert len(summaries) == 1 and len(requests) == 3
            assert SUMMARY not in str(requests[-1]) and '预算改为 5.3 万' in str(requests[-1])
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            assert page.get_by_text('叫我阿澜，记住预算是 3.5 万。', exact=True).count() >= 1
        assert all('Haohanyh Harness' not in str(job) for job in summaries)
        for request in requests:
            prompt = request.get('system', request['messages'][0]['content'])
            assert prompt.count('Haohanyh Harness') == 1
            info = json.loads(prompt.split('Runtime Context (')[1].split('\n')[1])
            assert info['tokens']['estimatedInput'] <= info['tokens']['effectiveInput']
        if scenario == 'auto':
            assert info['harness']['history'] == 'excerpt'
            assert info['harness']['earlierCompaction']
        assert not errors, errors
        print('PASS', scenario, len(summaries), 'summaries,', len(requests), 'answer requests', flush=True)
    except Exception:
        print(scenario, errors, len(summaries), len(requests), page.locator('body').inner_text()[-360:])
        raise
    finally:
        page.close()


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome', headless=True)
        for case in ['auto', 'stop', 'overflow', 'repeat', 'started', 'files']:
            check(browser, case)
        browser.close()
