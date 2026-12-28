"""Production UI and protocol tests with all provider traffic mocked inside the browser."""
import json
from playwright.sync_api import expect, sync_playwright

URL = 'http://127.0.0.1:8091'
API = URL + '/_hm/fixture/v1/'
WORK = '演示步骤ABC'
ANSWER = '重复字词哈哈最终答复XYZ'
MODEL_COLORS = {
    'Qwen3-32B': 'rgb(115, 103, 238)',
    'claude-opus-4-6': 'rgb(217, 119, 87)',
    'deepseek-flash': 'rgb(77, 107, 254)',
    'gemini-2.5-flash': 'rgb(49, 134, 255)',
    'custom-gemini-model': 'rgb(66, 133, 244)',
    'gpt-5': 'rgb(15, 17, 21)',
    'MiniMax-M2.5': 'rgb(242, 63, 93)',
    'kimi-k3': 'rgb(2, 122, 255)',
    'glm-4.7': 'rgb(56, 89, 255)',
}


def events(protocol, model, split_response=False):
    if protocol == 'responses':
        item = {'type': 'reasoning', 'id': 'r', 'summary': [{'type': 'summary_text', 'text': WORK}], 'encrypted_content': 'HIDDEN'}
        if split_response:
            first = {'type': 'message', 'id': 'm1', 'content': [{'type': 'output_text', 'text': ANSWER[:4]},
                                                               {'type': 'output_text', 'text': ANSWER[4:8]}]}
            second = {'type': 'message', 'id': 'm2', 'content': [{'type': 'output_text', 'text': ANSWER[8:]}]}
            search = {'type': 'web_search_call', 'id': 'search', 'status': 'completed'}
            replay = {'type': 'response.reasoning_summary_text.delta', 'item_id': 'r', 'delta': WORK, 'sequence_number': 7}
            return [
                {'type': 'response.output_text.delta', 'item_id': 'm2', 'delta': ANSWER[8:]},
                {'type': 'response.output_text.delta', 'item_id': 'm1', 'content_index': 1, 'delta': ANSWER[4:6]},
                {'type': 'response.output_text.delta', 'item_id': 'm1', 'content_index': 0, 'delta': ANSWER[:4]},
                {'type': 'response.web_search_call.in_progress', 'item_id': 'search', 'output_index': 1},
                replay, replay,
                {'type': 'response.completed', 'response': {'output': [item, search, first, second]}},
            ]
        return [{'type': 'response.output_text.delta', 'delta': ANSWER[:3]},
                {'type': 'response.reasoning_summary_text.delta', 'item_id': 'r', 'delta': WORK},
                {'type': 'response.output_text.delta', 'output_index': 1, 'delta': ANSWER[3:]},
                {'type': 'response.completed', 'response': {'output': [item, {'type': 'message', 'content': [{'type': 'output_text', 'text': ANSWER}]}]}}]
    if protocol == 'anthropic':
        return [{'type': 'message_start', 'message': {}},
                {'type': 'content_block_start', 'index': 3, 'content_block': {'type': 'text', 'text': ANSWER[:3]}},
                {'type': 'content_block_start', 'index': 0, 'content_block': {'type': 'thinking', 'thinking': WORK[:3]}},
                {'type': 'content_block_start', 'index': 0, 'content_block': {'type': 'thinking', 'thinking': ''}},
                {'type': 'content_block_delta', 'index': 0, 'delta': {'type': 'thinking_delta', 'thinking': WORK}},
                {'type': 'content_block_delta', 'index': 0, 'delta': {'type': 'signature_delta', 'signature': 'HIDDEN'}},
                {'type': 'content_block_stop', 'index': 0},
                {'type': 'content_block_start', 'index': 1, 'content_block': {'type': 'server_tool_use', 'id': 's', 'name': 'web_search', 'input': {}}},
                {'type': 'content_block_start', 'index': 2, 'content_block': {'type': 'web_search_tool_result', 'tool_use_id': 's', 'content': []}},
                {'type': 'content_block_delta', 'index': 3, 'delta': {'type': 'text_delta', 'text': ANSWER[3:]}},
                {'type': 'content_block_stop', 'index': 3},
                {'type': 'message_delta', 'delta': {'stop_reason': 'end_turn'}}, {'type': 'message_stop'}]
    if protocol == 'gemini':
        return [{'candidates': [{'content': {'parts': [{'text': ANSWER}, {'thought': True, 'text': WORK, 'thoughtSignature': 'HIDDEN'}]}, 'finishReason': 'STOP'}]}]
    if model == 'gpt-5':
        return [{'choices': [{'delta': {'content': ANSWER}}]}]
    if model.startswith('MiniMax'):
        deltas = [{'content': part} for part in ['<thi', 'nk>' + WORK, '</think>', ANSWER[:3], ANSWER[3:]]]
        deltas.insert(1, {'reasoning_content': WORK[:3]})
    else:
        deltas = [{'reasoning_content': WORK[:5]}, {'reasoning_content': WORK[5:], 'thinking': WORK[5:]},
                  {'content': ANSWER[:3]}, {'reasoning_details': [{'type': 'reasoning.text', 'text': WORK}]},
                  {'content': ANSWER[3:]}]
    return [{'choices': [{'delta': delta}]} for delta in deltas]


def check(browser, model, protocol, mode='detailed', switch=False, summary_override=None, split_response=False):
    page = browser.new_page(locale='zh-CN', reduced_motion='reduce', color_scheme='light')
    page.set_default_timeout(5000)
    errors, sent = [], []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.add_init_script("localStorage.setItem('haohanyh-harness:transcript-view','" + mode + "')")
    if mode == 'standard':
        # Pause the mocked stream until the group and its reasoning row are both open.
        page.add_init_script(r"""
            const originalFetch = window.fetch
            window.fetch = async (...args) => {
                const response = await originalFetch(...args)
                if (!response.url.endsWith('/chat/completions') || window.fixtureUsed) return response
                window.fixtureUsed = true
                const body = await response.text()
                const split = body.indexOf('data: ', body.indexOf('data: ', 1) + 1)
                const encoder = new TextEncoder()
                return new Response(new ReadableStream({
                    start(controller) {
                        controller.enqueue(encoder.encode(body.slice(0, split)))
                        window.finishFixture = () => {
                            controller.enqueue(encoder.encode(body.slice(split)))
                            controller.close()
                        }
                    }
                }), { headers: response.headers })
            }
        """)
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
            stream_events = events(protocol, model, split_response)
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
        area = page.locator('[data-work-details]')
        group = area.locator('[data-work-group]')
        group_icon = group.locator(':scope > button > span:first-child svg path').first
        dot = group.locator('.ds-think-content > span > span').first
        primary = MODEL_COLORS.get(model, 'rgb(57, 100, 254)')
        if mode == 'standard':
            expect(group.locator('button:visible')).to_have_count(1)
            expect(group.locator('button:visible')).to_contain_text(WORK)
            group.locator('button:visible').click()
            spinner = page.locator('#chat-sider [data-state=generating] path')
            expect(spinner).to_have_css('stroke', primary)
            expect(group_icon).to_have_css('fill', primary)
            expect(dot).to_have_css('background-color', primary)
            expect(dot).to_have_css('opacity', '1')
            expect(group.locator('button:visible')).to_have_count(2)
            assert group.inner_text().count(WORK) == 1, group.inner_text()
            group.locator('button:visible').last.click()
            expect(group.locator('button:visible').last).to_have_attribute('aria-expanded', 'true')
            assert group.inner_text().count(WORK) == 1, group.inner_text()
            page.evaluate('window.finishFixture()')
        title = button('工作步骤')
        expect(title).to_be_visible()
        expect(page.get_by_text(ANSWER, exact=True)).to_be_visible()
        expect(page.locator('body')).to_contain_text('哈哈')
        assert page.get_by_text(ANSWER, exact=True).count() == 1
        expect(area).to_have_attribute('data-work-details', mode)
        if mode == 'standard' and title.get_attribute('aria-expanded') == 'false':
            title.click()
            for button_index in range(2):
                row = group.locator('button:visible').nth(button_index)
                if row.get_attribute('aria-expanded') == 'false':
                    row.click()
        if mode == 'detailed':
            expect(title).to_have_attribute('aria-expanded', 'false')
            expect(area.get_by_text(WORK, exact=True)).not_to_be_visible()
            title.click()
        expect(title).to_have_attribute('aria-expanded', 'true')
        expect(title.locator('span:first-child svg path').first).to_have_css('fill', primary)
        if mode == 'standard':
            expect(group_icon).to_have_css('fill', primary)
        if model == 'gpt-5' and protocol == 'openai':
            expect(area).to_contain_text('未返回思考内容')
            expect(area).to_contain_text('OpenAI Responses')
        elif protocol == 'responses' and summary_override is False:
            expect(title).to_contain_text('未返回思考内容')
            expect(area).to_contain_text('本次接口没有返回可展示的思考内容。')
            expect(area).not_to_contain_text(WORK)
        else:
            expect(area.get_by_text(WORK, exact=True)).to_be_visible()
            if model in MODEL_COLORS:
                expect(dot).to_have_css('background-color', primary)
                expect(dot).to_have_css('opacity', '0.75')
            assert area.get_by_text(WORK, exact=True).count() == 1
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
        if protocol == 'anthropic' or split_response:
            expect(area).to_contain_text('搜索网页 · 已完成')
            details = area.inner_text()
            assert details.count('搜索网页 · 已完成') == 1, details
            assert details.index(WORK) < details.index('搜索网页 · 已完成'), details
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
        check(browser, 'gpt-5', 'responses', switch=True, split_response=True)
        check(browser, 'custom-gemini-model', 'gemini', summary_override=True)
        check(browser, 'gpt-5', 'openai')
        check(browser, 'claude-opus-4-6', 'anthropic')
        check(browser, 'gemini-2.5-flash', 'gemini')
        check(browser, 'Qwen3-32B', 'openai', 'standard')
        for name in ['Qwen3-32B', 'kimi-k3', 'glm-4.7', 'MiniMax-M2.5', 'deepseek-flash']:
            check(browser, name, 'openai', 'verbose' if name == 'kimi-k3' else 'detailed')
        browser.close()
