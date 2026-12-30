"""Run against pnpm start. No real provider credentials or calls needed."""
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Event, Thread

from playwright.sync_api import expect, sync_playwright
from skills_browser import add, library, BODY, NAME, TOKEN, PROMPT, SCRIPT
from plugins_browser import install, manager


APP = 'http://127.0.0.1:' + str(int(os.environ.get('PORT', '8091')))


def check(browser):
    calls = []
    requests = []
    finish_reply = Event()

    # A separate origin deliberately serving neither CORS headers nor OPTIONS.
    class Provider(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def respond(self, media_type, body):
            calls.append((self.command, self.path))
            assert self.headers.get('Authorization') == 'Bearer fixture-only'
            assert not any(h in self.headers for h in ('Origin', 'Cookie', 'X-Haohanyh-Base'))
            self.send_response(200)
            self.send_header('Content-Type', media_type)
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            self.respond('application/json', b'{"data":[{"id":"gpt-5-mini","supportsVision":true}]}')

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            requests.append(body)
            assert body['stream'] is True and body['model'] == 'gpt-5-mini'
            if len(requests) == 1:
                assert 'hello' in str(body['messages'][-1]['content'])
            assert 'flow-mythos:title' in body['messages'][0]['content']
            self.respond('text/event-stream',
                         b'data: {"choices":[{"delta":{"content":"gateway-ok\\n<!-- flow-mythos:ti"}}]}\n\n')
            self.wfile.flush()
            finish_reply.wait(10)
            self.wfile.write(b'data: {"choices":[{"delta":{"content":"tle Gateway test -->"}}]}\n\n'
                             b'data: [DONE]\n\n')

    page = browser.new_page(locale='zh-CN', reduced_motion='reduce')
    page.set_default_timeout(7000)
    errors, routes = [], []
    page.on('pageerror', lambda error: errors.append(str(error)))

    def intercept(route):
        url = route.request.url
        if url == APP + '/_hm/profiles':
            # Failed profile discovery must never downgrade a local build to direct mode.
            route.fulfill(status=503, body='unavailable')
        elif url.startswith(APP + '/_hm/custom/'):
            routes.append(url[len(APP):])
            route.continue_()
        elif url == APP + '/' or url.startswith(APP + '/static/'):
            route.continue_()
        else:
            errors.append('Unexpected request: ' + url)
            route.abort()

    def click(name):
        page.get_by_role('button', name=name, exact=True).click()

    page.route('**/*', intercept)
    with ThreadingHTTPServer(('127.0.0.1', 0), Provider) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        base = f'http://127.0.0.1:{server.server_port}/custom/api'
        try:
            page.goto(APP)
            page.locator('#chat-input').wait_for()
            click('设置')
            page.get_by_role('tab', name='模型与 API').click()
            click('＋ 添加提供商')
            click('自定义模型 API')
            page.get_by_label('Provider ID', exact=True).fill('local-fixture')
            page.get_by_label('显示名称').fill('Local fixture')
            key = page.get_by_label('API Key', exact=True)
            key.fill('fixure-ONLY')
            key.evaluate('el => el.setSelectionRange(3, 3)')
            key.press('t')
            key.evaluate('el => el.setSelectionRange(8, 12)')
            page.keyboard.insert_text('only')
            key.press('x')
            key.press('Backspace')
            expect(key).to_have_value('•' * len('fixture-only'))
            page.locator('input[type=url]').fill(base)
            click('测试连接')
            expect(page.get_by_text('连接正常 · 1 个模型')).to_be_visible()
            click('创建提供商')
            expect(page.get_by_text('Local fixture', exact=True)).to_be_visible()
            page.keyboard.press('Escape')
            # The temporary key remains usable in this tab with no managed profiles available.
            editor = page.locator('#chat-input')
            editor.fill('hello')
            editor.press('Enter')
            expect(page.get_by_text('gateway-ok', exact=True)).to_be_visible()
            expect(page.locator('h1')).to_have_text('hello')
            expect(page.locator('body')).not_to_contain_text('flow-mythos')
            # Opening the rename field and leaving it untouched must not undo a title update.
            page.get_by_role('button', name='hello', exact=True).hover()
            click('更多')
            page.get_by_role('menuitem', name='重命名').click()
            rename = page.locator('input[class*=renameInput]')
            expect(rename).to_have_value('hello')
            finish_reply.set()
            expect(page.locator('h1')).to_have_text('Gateway test')
            rename.press('Tab')
            expect(page).to_have_title('Gateway test - Haohanyh')
            expect(page.get_by_role('button', name='Gateway test', exact=True)).to_be_visible()
            assert not errors, errors
            assert routes == ['/_hm/custom/models', '/_hm/custom/chat/completions'], routes
            assert calls == [('GET', '/custom/api/models'), ('POST', '/custom/api/chat/completions')], calls
            click('开启新对话')
            click('设置')
            expect(page.get_by_role('tab', name='技能')).to_have_count(0)
            page.keyboard.press('Escape')
            manager(page)
            install(page, SCRIPT)
            click('Harness增强')
            click('Skills')
            add(page, NAME, '创建技能', BODY)
            click('← 返回对话')
            expect(page.get_by_role('button', name='Harness增强', exact=True)).to_be_focused()
            assert library(page)['count'] == 1
            editor.press_sequentially('/skill-cre')
            editor.press('Enter')
            expect(editor.locator('strong')).to_have_text(TOKEN)
            assert len(requests) == 1
            # The rich editor delegates pasted files to the existing attachment workflow.
            editor.evaluate("""e => {
              const data = new DataTransfer()
              const bytes = atob(document.createElement('canvas').toDataURL().split(',')[1])
              data.items.add(new File([Uint8Array.from(bytes, c => c.charCodeAt(0))],
                'clipboard.png', {type:'image/png'}))
              e.dispatchEvent(new ClipboardEvent('paste', {clipboardData:data, bubbles:true, cancelable:true}))
            }""")
            expect(page.get_by_alt_text('clipboard.png')).to_be_visible()
            page.locator('[title="clipboard.png"]').get_by_role('button', name='删除').click()
            expect(page.get_by_alt_text('clipboard.png')).to_have_count(0)
            editor.focus()
            page.keyboard.insert_text(PROMPT)
            editor.press('Enter')
            expect(page.get_by_text('gateway-ok', exact=True)).to_be_visible()
            assert len(requests) == 2 and str(requests[-1]).count(BODY) == 1
            message = requests[-1]['messages'][-1]
            assert message['role'] == 'user' and BODY in message['content']
            assert message['content'].endswith(TOKEN + ' ' + PROMPT)
            assert 'allowed-tools' not in str(requests[-1]) and not requests[-1].get('tools')
            assert not errors, errors
            page.reload()
            page.get_by_role('button', name='Gateway test', exact=True).last.click()
            expect(page.locator('h1')).to_have_text('Gateway test')
            expect(page.get_by_text('gateway-ok', exact=True)).to_be_visible()
        finally:
            finish_reply.set()
            page.close()
            server.shutdown()


if __name__ == '__main__':
    with sync_playwright() as pw:
        chrome = pw.chromium.launch(channel='chrome', headless=True)
        check(chrome)
        chrome.close()
    print('Local model discovery and streaming chat passed on ' + APP)
