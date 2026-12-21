"""Production UI and protocol tests with all provider traffic mocked inside the browser."""
import json
from playwright.sync_api import expect, sync_playwright

URL = 'http://127.0.0.1:8091'
API = URL + '/_hm/fixture/v1/'
WORK = '演示步骤ABC'
ANSWER = '最终答复XYZ'


def events(protocol, model):
    if protocol == 'responses':
        item = {'type': 'reasoning', 'id': 'r', 'summary': [{'type': 'summary_text', 'text': WORK}], 'encrypted_content': 'HIDDEN'}
        return [{'type': 'response.output_text.delta', 'output_index': 1, 'delta': ANSWER},
                {'type': 'response.completed', 'response': {'output': [item, {'type': 'message', 'content': [{'type': 'output_text', 'text': ANSWER}]}]}}]
    if protocol == 'anthropic':
        return [{'type': 'message_start', 'message': {}},
                {'type': 'content_block_start', 'index': 0, 'content_block': {'type': 'thinking', 'thinking': ''}},
                {'type': 'content_block_delta', 'index': 0, 'delta': {'type': 'thinking_delta', 'thinking': WORK}},
                {'type': 'content_block_delta', 'index': 0, 'delta': {'type': 'signature_delta', 'signature': 'HIDDEN'}},
                {'type': 'content_block_stop', 'index': 0},
                {'type': 'content_block_start', 'index': 1, 'content_block': {'type': 'server_tool_use', 'id': 's', 'name': 'web_search', 'input': {}}},
                {'type': 'content_block_start', 'index': 2, 'content_block': {'type': 'web_search_tool_result', 'tool_use_id': 's', 'content': []}},
                {'type': 'content_block_start', 'index': 3, 'content_block': {'type': 'text', 'text': ANSWER}},
                {'type': 'content_block_stop', 'index': 3},
                {'type': 'message_delta', 'delta': {'stop_reason': 'end_turn'}}, {'type': 'message_stop'}]
    if protocol == 'gemini':
        return [{'candidates': [{'content': {'parts': [{'thought': True, 'text': WORK, 'thoughtSignature': 'HIDDEN'}, {'text': ANSWER}]}, 'finishReason': 'STOP'}]}]
    if model == 'gpt-5':
        return [{'choices': [{'delta': {'content': ANSWER}}]}]
    if model.startswith('MiniMax'):
        deltas = [{'content': part} for part in ['<thi', 'nk>' + WORK, '</think>', ANSWER]]
    else:
        deltas = [{'reasoning_content': WORK}, {'content': ANSWER}]
    return [{'choices': [{'delta': delta}]} for delta in deltas]


def check(browser, model, protocol, mode='detailed', switch=False, summary_override=None):
    page = browser.new_page(locale='zh-CN', reduced_motion='reduce')
    page.set_default_timeout(5000)
    errors, sent = [], []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.add_init_script("localStorage.setItem('haohanyh-harness:transcript-view','" + mode + "')")
    path = {'responses': 'responses', 'openai': 'chat/completions', 'anthropic': 'messages',
            'gemini': 'models/' + model + ':streamGenerateContent?alt=sse'}[protocol]

    def fixture(route):
        req = route.request
        if req.url == URL + '/_hm/profiles':
            route.fulfill(json=[{'id': 'fixture', 'name': 'Fixture', 'protocol': 'openai' if switch else protocol}],
                          headers={'X-Profile-Revisions': '{"fixture":"test"}'})
        elif req.url == API + 'models':
            route.fulfill(json={'data': [{'id': model}], 'models': [{'name': 'models/' + model}]})
        elif req.url == API + path and req.method == 'POST':
            sent.append(req.post_data_json)
            stream_events = events(protocol, model)
            if protocol == 'responses' and summary_override is False:
                stream_events = [
                    {'type': 'response.output_text.delta', 'output_index': 1, 'delta': ANSWER},
                    {'type': 'response.completed', 'response': {
                        'usage': {'output_tokens_details': {'reasoning_tokens': 12}},
                    }},
                ]
            body = ''.join('data: ' + json.dumps(e) + '\n\n' for e in stream_events)
            route.fulfill(content_type='text/event-stream', body=body + 'data: [DONE]\n\n')
        elif req.url == URL + '/' or req.url.startswith(URL + '/static/'):
            route.continue_()
        else:
            errors.append('Unexpected request: ' + req.url)
            route.abort()

    page.route('**/*', fixture)
    page.goto(URL)
    button = lambda name: page.get_by_role('button', name=name, exact=True)
    try:
        trigger = page.locator('button[class*=modelPicker]').first
        trigger.wait_for()
        if switch or summary_override is not None:
            button('设置').click()
            page.get_by_role('tab', name='模型与 API').click()
            panel = page.get_by_role('tabpanel')
            panel.locator('summary').first.click()
            button(model + ' · 高级设置').click()
            if switch:
                panel.get_by_label('此模型的对话协议').select_option(protocol)
            if summary_override is not None:
                panel.locator('details').last.locator('summary').click()
                panel.get_by_label('请求思考摘要').select_option(str(summary_override).lower())
            button('保存').click()
            page.reload()
            trigger.wait_for()
        editor = page.locator('#chat-input')
        editor.fill('演示')
        editor.press('Enter')
        title = button('工作步骤')
        expect(title).to_be_visible()
        expect(page.get_by_text(ANSWER, exact=True)).to_be_visible()
        area = page.locator('[data-work-details]')
        expect(area).to_have_attribute('data-work-details', mode)
        if mode == 'detailed':
            expect(title).to_have_attribute('aria-expanded', 'false')
            expect(area.get_by_text(WORK, exact=True)).not_to_be_visible()
            title.click()
        expect(title).to_have_attribute('aria-expanded', 'true')
        if model == 'gpt-5' and protocol == 'openai':
            expect(area).to_contain_text('未返回思考内容')
            expect(area).to_contain_text('OpenAI Responses')
        elif protocol == 'responses' and summary_override is False:
            expect(title).to_contain_text('未返回思考内容')
            expect(area).to_contain_text('本次接口没有返回可展示的思考内容。')
            expect(area).not_to_contain_text(WORK)
        else:
            expect(area.get_by_text(WORK, exact=True)).to_be_visible()
            expect(area).not_to_contain_text(ANSWER)
            expect(area).not_to_contain_text('HIDDEN')
        assert len(sent) == 1, len(sent)
        if protocol == 'responses':
            if summary_override is False:
                assert 'reasoning' not in sent[0]
                expect(title).to_contain_text('未返回思考内容')
            else:
                assert sent[0]['reasoning']['summary'] == 'auto'
                expect(title).to_contain_text('思考摘要')
        if protocol == 'gemini':
            assert sent[0]['generationConfig']['thinkingConfig']['includeThoughts']
        if protocol == 'anthropic':
            expect(area).to_contain_text('搜索网页 · 已完成')
        if protocol != 'openai' or model != 'gpt-5':
            button('开启新对话').click()
            editor = page.locator('#chat-input')
            editor.fill('再次测试')
            editor.press('Enter')
            expect(page.get_by_text(ANSWER, exact=True)).to_be_visible()
            if protocol == 'responses' and summary_override is False:
                expect(page.locator('[data-work-details]')).to_contain_text('未返回思考内容')
            elif model != 'gpt-5':
                expect(page.locator('[data-work-details]')).to_contain_text(WORK)
            assert len(sent) == 2, len(sent)
        if protocol == 'openai':
            button('设置').click()
            page.get_by_role('tab', name='模型与 API').click()
            panel = page.get_by_role('tabpanel')
            panel.locator('summary').first.click()
            button(model + ' · 高级设置').click()
            panel.locator('details').last.locator('summary').click()
            expect(panel.get_by_label('请求思考摘要')).to_have_count(0)
        elif protocol in ('responses', 'anthropic', 'gemini'):
            button('设置').click()
            page.get_by_role('tab', name='模型与 API').click()
            panel = page.get_by_role('tabpanel')
            panel.locator('summary').first.click()
            button(model + ' · 高级设置').click()
            panel.locator('details').last.locator('summary').click()
            expect(panel.get_by_label('请求思考摘要')).to_have_count(1)
            expect(panel.get_by_label('请求思考摘要')).to_have_value(
                str(summary_override).lower() if summary_override is not None else 'auto'
            )
        assert not errors, errors
        print('PASS', model, protocol, mode, flush=True)
    except Exception:
        print(model, errors, len(sent), page.locator('body').inner_text()[-700:])
        raise
    finally:
        page.close()


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome', headless=True)
        check(browser, 'gpt-5', 'responses', switch=True)
        check(browser, 'gpt-5', 'responses', switch=True, summary_override=False)
        check(browser, 'custom-responses-model', 'responses', switch=True, summary_override=True)
        check(browser, 'custom-gemini-model', 'gemini', summary_override=True)
        check(browser, 'gpt-5', 'openai')
        check(browser, 'claude-opus-4-6', 'anthropic')
        check(browser, 'gemini-2.5-flash', 'gemini')
        for name in ['Qwen3-32B', 'kimi-k3', 'glm-4.7', 'MiniMax-M2.5', 'deepseek-flash']:
            check(browser, name, 'openai', 'verbose' if name == 'kimi-k3' else 'detailed')
        browser.close()
