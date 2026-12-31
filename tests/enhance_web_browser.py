"""Use a throwaway Chromium profile. Never load into a personal profile."""

from pathlib import Path
import json, shutil, tempfile, re
from playwright.sync_api import sync_playwright, expect
from enhance_browser import button, install, manager, URL, SCRIPT, shot, setup, enhance_frame, enhance_view

ROOT = Path(__file__).resolve().parents[1]


def fixture_model(p, posts, out):
    def fixture(r):
        posts.append(r.request.post_data_json)
        choice = {
            "delta": {"content": out[0]},
            "finish_reason": "length" if out[0] == "partial" else "stop",
        }
        usage = {
            "prompt_tokens": 32,
            "completion_tokens": 9,
            "total_tokens": 41,
            "prompt_tokens_details": {"cached_tokens": 7},
        }
        r.fulfill(
            content_type="text/event-stream",
            body="data: "
            + json.dumps({"choices": [choice], "usage": usage})
            + "\n\ndata: [DONE]\n\n",
        )

    p.route(URL + "_hm/fixture/v1/chat/completions", fixture)


def automation(ctx, p, v, popup, click):
    target = ctx.new_page()
    target.set_default_timeout(4500)
    target.route(
        "http://localhost/**",
        lambda r: r.fulfill(
            content_type="text/html",
            body="""<!doctype html><meta charset=utf-8><h1 id="title">Test page</h1><table id="data"><tr><th>汉字</th><th>B</th></tr><tr><td>1<span style="opacity:0">Private</span><span aria-hidden="true">Private</span></td><td>=1</td></tr><tr hidden><td>Private</td></tr></table><input type=password>""",
        ),
    )
    target.goto("http://localhost/index")
    worker = ctx.service_workers[0]
    tool = ctx.new_page()
    tool.goto(worker.url.replace("worker.js", "target.html"))
    expect(tool.locator("#share")).to_be_disabled()

    def grant():
        reply = tool.evaluate(
            """async()=>{const [t]=await chrome.tabs.query({url:'http://localhost/*'});return chrome.runtime.sendMessage({type:'share',origin:'http://127.0.0.1:8091',tab:t.id,pick:true,run:true,trial:false})}"""
        )
        assert reply.get("ok"), reply

    def decision(name, accept=True):
        box = popup(lambda: click(name))
        box.click("#yes" if accept else "#no", timeout=3000)

    click("脚本接入")
    click("自动化任务")
    grant()
    p.bring_to_front()
    tab = v.get_by_label("目标标签页")
    expect(tab.locator("option")).to_have_count(2)
    tab.select_option(index=1)
    click("选取网页元素")
    hint = target.get_by_text("Harness · 点击选取", exact=False)
    expect(hint).to_be_visible()
    target.keyboard.press("Escape")
    expect(hint).to_have_count(0)
    expect(v).to_contain_text("已取消")
    click("选取网页元素")
    expect(hint).to_be_visible()
    target.hover("h1")
    assert target.locator("html>div").first.evaluate("e=>e.style.display") == "block"
    target.click("h1")
    expect(v.get_by_placeholder("CSS Selector")).to_have_value("#title")
    decision("验证匹配")
    expect(v).to_contain_text("1 处匹配")
    v.get_by_placeholder("任务名称").fill("test run")
    click("使用选取")
    click("+ 添加步骤")
    v.get_by_label("步骤 2").select_option("style")
    click("+ 添加步骤")
    v.get_by_label("步骤 3").select_option("table")
    v.get_by_placeholder("元素选择器").nth(2).fill("#data")
    click("保存任务")
    click("预览任务")
    decision("运行任务", False)
    expect(v).to_contain_text("已取消")
    assert not target.locator("h1").evaluate("e=>e.style.outline")
    decision("运行任务")
    expect(v).to_contain_text("执行完成")
    assert target.locator("h1").evaluate("e=>e.style.color") == "rgb(53, 122, 251)"
    shot(p, "automation")
    v.get_by_placeholder("列顺序", exact=False).fill("2,1")
    with p.expect_download() as d:
        click("CSV")
    data = d.value.path().read_text("utf-8-sig")
    assert '"B","汉字"' in data and "'=1" in data and "Private" not in data, data
    click("保存为用户脚本")
    expect(v).to_contain_text("语法通过")
    expect(v.get_by_label("JavaScript", exact=True)).to_have_value(
        __import__("re").compile(r"@name.*test run")
    )
    # Run the generated companion on our isolated fixture without a third-party manager.
    companion = v.get_by_label("JavaScript", exact=True).input_value()
    target.add_script_tag(content=companion)
    run_button = button(target, "Harness · test run")
    expect(run_button).to_be_visible()
    target.once("dialog", lambda dialog: dialog.dismiss())
    run_button.click()
    target.on("dialog", lambda dialog: dialog.accept())
    with target.expect_download(timeout=4500) as returned:
        run_button.click()
    result = returned.value.path().read_bytes()
    assert json.loads(result) == [{"index": 2, "rows": [["汉字", "B"], ["1", "=1"]]}]
    click("自动化任务")
    with p.expect_file_chooser() as chooser:
        click("导入协作脚本结果")
    chooser.value.set_files(
        {
            "name": "harness-results.json",
            "mimeType": "application/json",
            "buffer": result,
        }
    )
    with p.expect_download() as exported:
        click("JSON")
    assert (
        json.loads(exported.value.path().read_text("utf-8-sig"))
        == json.loads(result)[0]["rows"]
    )
    print(
        "Generated companion on a test page, confirmation, JSON download, reimport and export OK"
    )
    tab.select_option(index=1)
    v.get_by_label("已保存任务").select_option(index=1)
    v.get_by_label("步骤 1").select_option("waitFor")
    v.get_by_placeholder("元素选择器").first.fill("#absent")
    v.get_by_placeholder("参数值").first.fill("250")
    click("预览任务")
    decision("运行任务")
    expect(v).to_contain_text("Timeout")
    v.get_by_label("步骤 1").select_option("wait")
    v.get_by_placeholder("参数值").first.fill("1400")
    v.get_by_placeholder("参数值").nth(1).fill("color: red")
    click("预览任务")
    decision("运行任务")
    expect(v).to_contain_text("running")
    click("停止")
    expect(v).to_contain_text("已取消")
    decision("运行任务")
    expect(v).to_contain_text("running")
    tool.evaluate(
        """async()=>{const [t]=await chrome.tabs.query({url:'http://localhost/*'});return chrome.runtime.sendMessage({type:'share',origin:'http://127.0.0.1:8091',tab:t.id,pick:false,run:false,trial:false})}"""
    )
    expect(tab.locator("option")).to_have_count(1)
    p.wait_for_timeout(1700)
    assert target.locator("h1").evaluate("e=>e.style.color") != "red"
    grant()
    expect(tab.locator("option")).to_have_count(2)
    tab.select_option(index=1)
    click("选取网页元素")
    expect(hint).to_be_visible()
    target.goto("http://localhost/next")
    expect(hint).to_have_count(0)
    expect(tab.locator("option")).to_have_count(1)
    click("运行记录")
    expect(v).to_contain_text("test run")
    with p.expect_download() as d:
        click("脱敏导出")
    data = d.value.path().read_text("utf-8")
    assert all(
        x not in data for x in ("#title", "localhost", "test run", "汉字", "red")
    ), data
    print(
        "Tab grant, picker, Esc, check, reject, highlight, style, table export, conversion, timeout, stop, revoke, navigation and redaction OK"
    )
    # Exercise Chromium's real per-extension user scripts switch and one-shot USER_SCRIPT API.
    details = ctx.new_page()
    details.goto("chrome://extensions/?id=" + worker.url.split("/")[2])
    switch = details.get_by_role(
        "switch", name=re.compile("允许运行用户脚本|Allow User Scripts", re.I)
    )
    expect(switch).not_to_be_checked()
    switch.click()
    expect(switch).to_be_checked()
    details.close()
    assert worker.evaluate("typeof chrome.userScripts?.execute") == "function"
    reply = tool.evaluate(
        """async()=>{const [t]=await chrome.tabs.query({url:'http://localhost/*'});return chrome.runtime.sendMessage({type:'share',origin:'http://127.0.0.1:8091',tab:t.id,pick:false,run:false,trial:true})}"""
    )
    assert reply.get("ok"), reply
    click("我的脚本")
    click("+ 新建脚本")
    tab.select_option(index=1)
    code = '// ==UserScript==\n// @name Trial\n// @match http://localhost/*\n// @grant none\n// ==/UserScript==\ndocument.querySelector("h1").textContent="Trial OK"'
    v.get_by_label("JavaScript", exact=True).fill(code)
    with p.expect_download() as download:
        box = popup(lambda: click("导出并试运行"))
    f = box.locator("input[type=file]")
    f.set_input_files(
        {
            "name": "wrong.js",
            "mimeType": "text/javascript",
            "buffer": (code + " ").encode(),
        }
    )
    expect(box.locator("pre")).to_contain_text("同一文件")
    expect(box.locator("#yes")).to_be_disabled()
    expect(target.locator("h1")).to_have_text("Test page")
    f.set_input_files(
        {
            "name": "trial.user.js",
            "mimeType": "text/javascript",
            "buffer": download.value.path().read_bytes(),
        }
    )
    expect(box.locator("pre")).to_contain_text("Trial OK")
    box.click("#yes")
    expect(target.locator("h1")).to_have_text("Trial OK")
    expect(v).to_contain_text("执行完成")
    click("我的脚本")
    expect(v).to_contain_text("上次试用 完成")
    target.reload()
    expect(target.locator("h1")).to_have_text("Test page")
    print(
        "Native Allow User Scripts switch in a temporary profile, wrong file refusal, real USER_SCRIPT trial, no persistence OK"
    )
    target.close()
    tool.close()


def extensions(pw, pregrant):
    with tempfile.TemporaryDirectory() as folder:
        base = Path(folder)
        assistant = base / "browser"
        shutil.copytree(ROOT / "browser-extension", assistant)
        manifest = assistant / "manifest.json"
        if pregrant:
            data = json.loads(manifest.read_text("utf8"))
            data["permissions"] += data.pop("optional_permissions")
            data["host_permissions"] = ["http://localhost/*"]
            manifest.write_text(json.dumps(data), "utf8")
        extensions = [assistant]
        for name in ["Sample A", "Sample B"]:
            demo = base / name
            demo.mkdir()
            extensions.append(demo)
            shutil.copyfile(assistant / "icons" / "48.png", demo / "48.png")
            (demo / "manifest.json").write_text(
                json.dumps(
                    dict(
                        manifest_version=3,
                        name=name,
                        version="1.0",
                        icons={"48": "48.png"},
                    )
                )
            )
        paths = ",".join(map(str, extensions))
        ctx = pw.chromium.launch_persistent_context(
            str(base / "test"),
            locale="zh-CN",
            channel="chromium",
            headless=True,
            args=["--disable-extensions-except=" + paths, "--load-extension=" + paths],
        )
        errors = []
        try:
            p = ctx.new_page()
            p.on("pageerror", lambda e: errors.append(str(e)))
            p.set_default_timeout(6500)

            def route(r):
                u = r.request.url
                if u == URL or u.startswith(URL + "static/"):
                    r.continue_()
                elif u == URL + "_hm/profiles":
                    r.fulfill(
                        json=(
                            [
                                {
                                    "id": "fixture",
                                    "name": "Fixture",
                                    "protocol": "openai",
                                    "baseUrl": "https://api.deepseek.com/v1",
                                }
                            ]
                            if pregrant
                            else []
                        ),
                        headers={"X-Profile-Revisions": '{"fixture":"test"}'},
                    )
                elif u == URL + "_hm/fixture/v1/models":
                    r.fulfill(json={"data": [{"id": "deepseek-flash"}]})
                else:
                    r.abort()

            p.route("**/*", route)
            posts, out = [], ["Ready"]
            fixture_model(p, posts, out)
            p.goto(URL)
            if pregrant:
                p.locator("#chat-input").fill("Plan")
                button(p, "发送").click()
                expect(p.get_by_text("Ready", exact=True)).to_be_visible()
            manager(p)
            install(p, SCRIPT)
            button(p, "Harness增强").click()
            v = enhance_view(p)
            click = lambda name: button(v, name).click()
            click("扩展接入")
            expect(v).to_contain_text("未授权读取扩展")

            def popup(do):
                with ctx.expect_page(timeout=6000) as win:
                    do()
                return win.value

            settings = popup(lambda: click("助手设置"))
            settings.locator("#apply").click()
            expect(settings.locator("#message")).to_contain_text("Saved")
            expect(v).to_contain_text("未授权读取扩展")
            if not pregrant:
                assert not button(v, "Sample A").count()
                print("Original package, management not granted OK")
                return
            # Grant listing only, explicitly leaving management off in the assistant.
            settings.check("#read")
            settings.click("#apply")
            expect(v).to_contain_text("只读")
            click("Sample A")
            readonly = enhance_frame(p).get_by_role("dialog")
            expect(button(readonly, "停用")).to_be_disabled()
            expect(button(readonly, "卸载")).to_be_disabled()
            p.keyboard.press("Escape")
            settings.check("#manage")
            settings.click("#apply")
            expect(v).to_contain_text("可管理")
            expect(button(v, "Sample A")).to_be_visible()
            settings.close()
            expect(v.locator("img")).to_have_count(3)

            def approve(name):
                window = popup(lambda: click(name))
                window.locator("#yes").click(timeout=4000)
                expect(v).not_to_contain_text("请在助手窗口确认")

            declined = popup(lambda: click("Sample A"))
            declined.click("#no")
            expect(v).to_contain_text("Cancelled")
            expect(v).to_contain_text("已停用 · 0")
            print(
                "Read-only grant blocks changes, rejected management action leaves state intact OK"
            )
            approve("Sample A")
            expect(v).to_contain_text("已停用 · 1")
            shot(p, "extensions")
            approve("Sample A")
            expect(v).to_contain_text("已停用 · 0")
            p.set_viewport_size({"width": 320, "height": 640})
            click("详情 Sample B")
            box = enhance_frame(p).get_by_role("dialog")
            expect(box).to_be_visible()
            p.locator('iframe[data-enhance-page]').element_handle().content_frame().wait_for_function(
                """() => {
                const dialog = document.querySelector('[role=dialog], dialog[open]');
                if (!dialog) return false;
                const r=dialog.getBoundingClientRect();
                return r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 &&
                       r.bottom <= innerHeight + 1 && dialog.scrollWidth <= dialog.clientWidth + 1;
            }""",
                timeout=2500,
            )
            shot(p, "extension-detail-320")
            button(box, "锁定").click()
            p.set_viewport_size({"width": 1280, "height": 720})
            p.keyboard.press("Escape")
            click("批量管理 · 0")
            click("全选当前")
            approve("批量停用")
            expect(v).to_contain_text("已停用 · 1")
            approve("批量启用")
            expect(v).to_contain_text("已停用 · 0")
            v.get_by_role("searchbox").fill("Sample B")
            expect(button(v, "Sample A")).to_have_count(0)
            v.get_by_role("searchbox").fill("")
            v.get_by_label("排序").select_option("frequency")
            click("+ 新建分组")
            box.get_by_role("textbox").fill("Sample group")
            button(box, "确认").click()
            click("全部")
            click("场景 · 0")
            v.get_by_placeholder("场景名称或模板").fill("Sample")
            v.get_by_role("combobox", name="Sample A").select_option("false")
            click("保存场景")
            approve("应用场景")
            expect(v).to_contain_text("已停用 · 1")
            approve("恢复之前状态 (1)")
            expect(v).to_contain_text("已停用 · 0")
            p.reload()
            click("扩展接入")
            expect(button(v, "Sample group")).to_be_visible()
            expect(button(v, "场景 · 1")).to_be_visible()
            # Reload lands on the welcome screen. Reopen the existing chat for AI requests.
            button(p,"返回对话").click()
            p.get_by_text("Plan", exact=True).first.click()
            expect(p.get_by_text("Ready", exact=True)).to_be_visible()
            button(p, "Harness增强").click()
            click("扩展接入")
            # Only explicitly selected extensions may enter the model preview.
            click("批量管理 · 0")
            click("Sample A")
            ext_id = ctx.service_workers[0].evaluate(
                "async () => (await chrome.management.getAll()).find(x=>x.name==='Sample A').id"
            )
            for mode, answer, expected in [
                ("解释权限", "Only selected permissions", "Only selected permissions"),
                ("智能分组", json.dumps({ext_id: "AI group"}), "确认应用分组"),
                (
                    "创建使用场景",
                    json.dumps(
                        {"name": "Preview only", "icon": "A", "states": {ext_id: False}}
                    ),
                    "请在上方预览场景",
                ),
            ]:
                click(mode)
                out[0] = answer
                click("预览 AI 请求")
                preview = v.locator("pre").filter(has_text=ext_id)
                expect(preview).to_contain_text("Sample A")
                expect(preview).not_to_contain_text("Sample B")
                click("请宿主确认发送")
                button(p.get_by_role("dialog"), "确认发送").click()
                expect(v).to_contain_text(expected)
                assert ext_id in str(posts[-1]) and "Sample B" not in str(posts[-1])
                if mode == "智能分组":
                    expect(button(v, "AI group")).to_have_count(0)
                    click("确认应用分组")
                    expect(button(v, "AI group")).to_be_visible()
            expect(v.get_by_placeholder("场景名称或模板")).to_have_value("Preview only")
            expect(v).to_contain_text("已停用 · 0")
            click("用量统计")
            with p.expect_download() as dl:
                click("导出 JSON")
            records = json.loads(dl.value.path().read_text("utf8"))["requests"]
            assert {"extensions", "grouping", "scene"} <= {r["kind"] for r in records}
            click("扩展接入")
            print(
                "Selected extension AI payload, opt-in grouping, preview-only scenes and usage OK"
            )
            # Change one test extension during a pending batch. Its stale row must fail independently.
            click("详情 Sample B")
            button(box, "解除锁定").click()
            p.keyboard.press("Escape")
            click("批量管理 · 0")
            click("全选当前")
            window = popup(lambda: click("批量停用"))
            ctx.service_workers[0].evaluate(
                "async()=>chrome.management.setEnabled((await chrome.management.getAll()).find(x=>x.name==='Sample B').id,false)"
            )
            window.click("#yes")
            expect(v).to_contain_text("Protected or changed")
            expect(v).to_contain_text("已停用 · 2")
            automation(ctx, p, v, popup, click)
            click("设置")
            click("断开并撤权")
            expect(v).to_contain_text("未连接")
            assert not errors, errors
            print(
                "Real Chromium extension listing, enable, disable, lock, batch, groups, scenes, restore and revoke OK"
            )
        except Exception:
            print(p.locator("body").inner_text()[-1100:], errors)
            shot(p, "web-failure")
            raise
        finally:
            ctx.close()


def integration(pw):
    import enhance_browser as base

    with base.weather_service(pw) as browser:
        p, posts, rpc, errors = setup(browser)
        out = ["```js\nconst example = 1\n```"]

        fixture_model(p, posts, out)
        v = enhance_view(p)
        click = lambda name: button(v, name).click()
        try:
            p.locator("#chat-input").fill("script")
            button(p, "发送").click()
            expect(p.locator(".md-code-block")).to_be_visible()
            manager(p)
            install(p, SCRIPT)
            button(p, "Harness增强").click()
            click("添加服务器")
            d = enhance_frame(p).get_by_role("dialog")
            d.get_by_label("名称").fill("weather")
            d.get_by_label("地址").fill(base.MCP)
            d.get_by_label("Bearer Token").fill("fixture-token")
            button(d, "保存").click()
            expect(v).to_contain_text("已连接")
            button(p,"返回对话").click()
            button(p, "保存为脚本草稿").click()
            expect(button(p, "已保存到脚本库")).to_be_visible()
            button(p, "Harness增强").click()
            click("脚本接入")
            expect(v).to_contain_text("会话代码")
            click("编辑 / AI 修改")
            expect(v).to_contain_text("当前会话")
            click("← 脚本库")
            click("AI 创建脚本")
            editor = v.get_by_label("JavaScript", exact=True)
            original = editor.input_value()
            code = '// ==UserScript==\n// @name Example\n// @match https://example.org/*\n// @grant none\n// ==/UserScript==\nconst color = "blue"'
            out[0] = code
            click("预览 AI 请求")
            click("取消")
            assert len(posts) == 1
            click("预览 AI 请求")
            click("请宿主确认发送")
            button(p.get_by_role("dialog"), "确认发送").click()
            expect(v).to_contain_text("候选版本")
            assert editor.input_value() == original
            shot(p, "ai-preview")
            click("采纳到草稿")
            assert editor.input_value() == code
            v.get_by_label("操作", exact=True).select_option("modify")
            out[0] = code.replace("blue", "red")
            click("预览 AI 请求")
            click("请宿主确认发送")
            button(p.get_by_role("dialog"), "确认发送").click()
            expect(v).to_contain_text("候选版本")
            click("放弃")
            assert editor.input_value() == code
            out[0] = "partial"
            click("预览 AI 请求")
            click("请宿主确认发送")
            button(p.get_by_role("dialog"), "确认发送").click()
            expect(v).to_contain_text("输出被截断")
            assert editor.input_value() == code
            for mode in ("explain", "review"):
                v.get_by_label("操作", exact=True).select_option(mode)
                out[0] = "Analysis of permissions for " + mode
                click("预览 AI 请求")
                click("请宿主确认发送")
                button(p.get_by_role("dialog"), "确认发送").click()
                expect(v).to_contain_text(out[0])
                expect(button(v, "采纳到草稿")).to_have_count(0)
                assert editor.input_value() == code
            v.locator("summary").filter(has_text="保存为 Skill").click()
            v.get_by_placeholder("技能名", exact=False).fill("script-doctor")
            click("确认保存技能")
            expect(v).to_contain_text("已保存到 Skills")
            click("Skills")
            expect(v).to_contain_text("script-doctor")
            click("设置")
            v.get_by_label("允许 AI 分析", exact=False).check()
            click("脚本接入")
            click("自动化任务")
            v.get_by_placeholder("https://example.org", exact=True).fill(
                "https://example.org"
            )
            v.get_by_placeholder("描述要完成的操作").fill("Highlight the title")
            out[0] = json.dumps(
                {
                    "name": "Highlight",
                    "site": "https://example.org",
                    "steps": [{"action": "highlight", "selector": "h1"}],
                }
            )
            click("预览 AI 请求")
            click("请宿主确认发送")
            button(p.get_by_role("dialog"), "确认发送").click()
            expect(button(v, "作为新任务编辑")).to_be_visible()
            expect(v.get_by_placeholder("任务名称")).to_have_value("")
            click("作为新任务编辑")
            expect(v.get_by_placeholder("任务名称")).to_have_value("Highlight")
            click("预览任务")
            expect(button(v, "运行任务")).to_be_disabled()
            click("取消")
            print(
                "AI task candidate, explicit adoption and no running without a site grant OK"
            )
            v.locator("input[type=file]").last.set_input_files(
                {
                    "name": "result.json",
                    "mimeType": "application/json",
                    "buffer": json.dumps(
                        [{"index": 0, "rows": [["苏州"], ["do-not-send"]]}]
                    ).encode(),
                }
            )
            v.locator("summary").filter(has_text="选择数据").click()
            v.get_by_label("1 · 苏州").check()
            out[0] = "苏州"
            v.locator("details").filter(has_text="选择数据").get_by_role(
                "button", name="预览 AI 请求"
            ).click()
            click("请宿主确认发送")
            button(p.get_by_role("dialog"), "确认发送").click()
            expect(v.get_by_label("整理结果")).to_have_value("苏州")
            assert "do-not-send" not in str(posts) and "fixture-token" not in str(posts)
            v.get_by_label("目标 MCP 工具").select_option(index=1)
            click("city")
            click("预览并请求 MCP 确认")
            d = p.get_by_role("dialog")
            expect(d).to_contain_text("苏州")
            button(d, "拒绝").click()
            expect(v).to_contain_text("rejected")
            assert not [r for r in rpc if r["method"] == "tools/call"]
            click("预览并请求 MCP 确认")
            button(d, "确认允许").click()
            expect(v).to_contain_text("22°C")
            assert len([r for r in rpc if r["method"] == "tools/call"]) == 1
            click("用量统计")
            expect(v).to_contain_text("脚本生成")
            with p.expect_download() as dl:
                click("导出 JSON")
            records = json.loads(dl.value.path().read_text("utf8"))["requests"]
            assert {"generate", "modify", "explain", "review", "automation"} <= {
                x["kind"] for x in records
            } and all(
                x["total"] == 41 and x["cacheRead"] == 7 for x in records
            ), records
            assert not errors, errors
            print(
                "Fixture model preview, cancel, candidate, diff, truncation, source chat, Skill, metering and HTTPS MCP rejection/approval OK"
            )
        except Exception:
            print(p.locator("body").inner_text()[-900:], errors)
            shot(p, "integration-failure")
            raise
        finally:
            p.context.close()


def layout(pw):
    with pw.chromium.launch(channel="chromium") as browser:
        p, posts, _, errors = setup(browser, True)
        manager(p)
        install(p, SCRIPT)
        button(p, "Harness增强").click()
        v = enhance_view(p)
        click = lambda name: button(v, name).click()
        click("脚本接入")
        click("+ 新建脚本")
        v.get_by_label("JavaScript", exact=True).fill(
            "// ==UserScript==\n// @name "
            + "LongName" * 32
            + "\n// @match https://example.org/"
            + "a" * 250
            + "\n// ==/UserScript==\nconst a=0;"
        )
        for en in [False, True]:

            def tr(zh, english):
                return english if en else zh

            p.evaluate(
                '(v)=>localStorage.setItem("haohanyh-harness:locale",v)',
                tr("zh-CN", "en-US"),
            )
            p.reload()
            expect(v.locator("nav button")).to_have_count(7)
            for theme in ["light", "dark"]:
                p.emulate_media(color_scheme=theme, reduced_motion="reduce")
                for width in (1920, 1366, 1024, 820, 390, 320):
                    key = tr("zh", "en") + "-" + theme + "-" + str(width)
                    p.set_viewport_size({"width": width, "height": 930})

                    def check(tab):
                        p.evaluate(
                            "()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))"
                        )
                        bad = v.evaluate(
                            """e=>[e,e.querySelector('nav'),...e.querySelectorAll('nav button,section,fieldset,button,h2,h3')].filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2).map(n=>[n.tagName,n.className,n.scrollWidth,n.clientWidth,n.innerText.slice(0,30)])"""
                        )
                        assert not bad, (key, tab, bad[:6])
                        if width in (320, 390, 1366) or tab == "scripts":
                            shot(p, key + "-" + tab)

                    click(tr("扩展接入", "Extensions"))
                    check("extensions")
                    click(tr("脚本接入", "Userscripts"))
                    check("scripts")
                    click(tr("编辑 / AI 修改", "Edit / AI modify"))
                    check("editor")
                    click(tr("自动化任务", "Automation"))
                    check("tasks")
                    click(tr("脚本管理器", "Managers"))
                    check("managers")
                    click(tr("设置", "Settings"))
                    check("settings")
        assert not errors and not posts, errors
        print(
            "Six widths × two languages × two themes × six views, long text and reduced motion OK"
        )


def upgrades(pw):
    from plugins_browser import MARKET

    with pw.chromium.launch(channel="chromium") as browser:
        p, posts, _, errors = setup(browser, True)
        source = MARKET + "plugins/" + SCRIPT.name
        releases = SCRIPT.parents[1] / "releases"
        versions = ["1.0.4.1", "1.0.5", "1.0.5.1", "1.0.5.2", "1.0.5.3", "1.0.6", "1.0.7", "1.0.7.1"]
        current = (releases / versions[0] / SCRIPT.name).read_bytes()
        p.route(
            source,
            lambda r: r.fulfill(
                body=current, headers={"Access-Control-Allow-Origin": "*"}
            ),
        )
        manager(p)
        install(p, source)
        p.keyboard.press("Escape")
        v = enhance_view(p)
        d = p.get_by_role("dialog", name="插件更新")
        for i, version in enumerate(versions):
            if i:
                current = (
                    SCRIPT if i == len(versions) - 1 else releases / version / SCRIPT.name
                ).read_bytes()
                p.reload()
                expect(d).to_contain_text("发现新版本 " + version)
                button(d, "查看更新").click()
                expect(d).to_contain_text(versions[i - 1] + " → " + version)
                button(d, "确认更新").click()
                expect(d).to_have_count(0)
            button(p, "Harness增强").click()
            expect(p.locator("[data-plugin-view] header")).to_contain_text(version)
            expect(button(v, "扩展接入")).to_have_count(int(i >= 1))
            expect(button(v, "脚本接入")).to_have_count(int(i >= 2))
            button(v, "设置").click()
            shortcut = v.get_by_role("switch", name="/usage", exact=False)
            if not i:
                shortcut.click()
            expect(shortcut).to_be_checked()
            expect(v.get_by_role("switch", name="/scripts", exact=False)).to_have_count(int(i >= 4))
            if i >= 2:
                button(v, "脚本接入").click()
                expect(button(v, "自动化任务")).to_have_count(int(i >= 3))
                if i == 2:
                    v.locator("input[type=file]").set_input_files(
                        {
                            "name": "Upgrade.js",
                            "mimeType": "text/javascript",
                            "buffer": b"const oldVersion=1;",
                        }
                    )
                    button(v, "保存版本").click()
                    button(v, "← 脚本库").click()
                expect(v).to_contain_text("Upgrade")
            button(p, "返回对话").click()
        assert not errors and not posts, errors
        print(
            "Seven reviewed updates from local market files, retained slash settings and JS library OK"
        )


def scripts(pw):
    with pw.chromium.launch(channel="chromium") as browser:
        p, posts, rpc, errors = setup(browser, True)
        manager(p)
        install(p, SCRIPT)
        button(p, "Harness增强").click()
        v = enhance_view(p)
        click = lambda name: button(v, name).click()
        click("扩展接入")
        expect(v).to_contain_text("助手未连接")
        expect(v).to_contain_text("Firefox")
        shot(p, "offline")
        click("脚本接入")
        click("脚本管理器")
        expect(v.get_by_role("link", name="官方入口")).to_have_count(9)
        click("我的脚本")
        code = "// ==UserScript==\r\n// @name 测试中文\r\n// @match https://example.org/*\r\n// @other 原样\r\n// ==/UserScript==\r\nwindow.unsafeRan=true"
        v.locator("input[type=file]").set_input_files(
            {
                "name": "test.user.js",
                "mimeType": "text/javascript",
                "buffer": code.encode(),
            }
        )
        expect(v).to_contain_text("尚未配置模型")
        expect(v).to_contain_text("测试中文")
        assert not p.evaluate("window.unsafeRan")
        click("保存版本")
        shot(p, "workbench")
        with p.expect_download() as d:
            click("导出脚本")
        assert d.value.path().read_bytes() == code.encode()
        editor = v.get_by_label("JavaScript", exact=True)
        editor.fill("let =")
        expect(button(v, "保存版本")).to_be_disabled()
        editor.fill(code + "; // second")
        click("保存版本")
        v.locator("summary").filter(has_text="版本历史").click()
        v.get_by_label("历史版本").select_option("1")
        click("恢复历史版本")
        button(enhance_frame(p).get_by_role("dialog"), "确认").click()
        expect(editor).to_have_value(code.replace("\r", ""))
        p.reload()
        click("脚本接入")
        expect(v).to_contain_text("测试中文")
        assert not posts and not errors, errors
        p.evaluate("""async()=>{
            const db=await new Promise(resolve=>{const req=indexedDB.open('chat-demo');req.onsuccess=()=>resolve(req.result)})
            const root=await navigator.storage.getDirectory();const a=await root.getDirectoryHandle('Alpha',{create:true}),b=await root.getDirectoryHandle('Beta',{create:true})
            const tx=db.transaction(['workspace','workspaceMeta'],'readwrite')
            tx.objectStore('workspace').put(a,'folder-a');tx.objectStore('workspace').put(b,'folder-b');tx.objectStore('workspaceMeta').put('folder-a','active')
            await new Promise(resolve=>tx.oncomplete=resolve);db.close()
        }""")
        p.reload()
        click("设置")
        project = v.get_by_label("绑定项目")
        expect(project).to_have_value("folder-a")
        box = v.get_by_role("checkbox", name="测试中文")
        box.check()
        project.select_option("folder-b")
        expect(box).not_to_be_checked()
        project.select_option("folder-a")
        expect(box).to_be_checked()
        button(p,"返回对话").click()
        p.reload()
        p.get_by_role("button", name="项目浏览器配置", exact=False).click()
        expect(v).to_contain_text("项目常用")
        shot(p, "project")
        assert not errors and not posts, errors
        print("Isolated OPFS project binding, persistence and opt-in shortcut OK")
        print(
            "Offline managers, UTF-8 import, syntax, edit, history, exact export and reload OK"
        )


if __name__ == "__main__":
    with sync_playwright() as pw:
        extensions(pw, False)
        extensions(pw, True)
        upgrades(pw)
        scripts(pw)
        integration(pw)
        layout(pw)
