"""Run with pnpm start on 8091 and the local market checkout in the sibling folder."""

import base64
import hashlib
import json
import os
import ssl
import tempfile
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright
from plugins_browser import MARKET, URL, button, install, manager

REPO = Path(os.environ.get("ENHANCE_MARKET", Path(__file__).resolve().parents[2] / "haohanyh-community-market"))
OUT = Path(
    os.environ.get(
        "ENHANCE_SHOTS", Path(__file__).resolve().parents[1] / ".git" / "screens"
    )
)
OUT.mkdir(parents=True, exist_ok=True)
NAME = "Haohanyh Harness增强"
SCRIPT = REPO / "plugins/haohanyh-harness-enhance.plugin.js"
RPC = []
PREFLIGHT = []
MCP = ""


@contextmanager
def weather_service(pw):
    """A loopback-only Streamable HTTP server. The temporary CA is never installed."""
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives import serialization as ser
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.x509.oid import NameOID

    global MCP
    host = "mcp.example.test"
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, host)])
    now = datetime.now(UTC)
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(minutes=1))
        .not_valid_after(now + timedelta(hours=1))
        .add_extension(
            x509.SubjectAlternativeName([x509.DNSName(host)]), critical=False
        )
        .sign(key, hashes.SHA256())
    )
    spki = key.public_key().public_bytes(
        ser.Encoding.DER, ser.PublicFormat.SubjectPublicKeyInfo
    )
    pin = base64.b64encode(hashlib.sha256(spki).digest()).decode()
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    with tempfile.TemporaryDirectory() as tmp:
        pem = Path(tmp) / "fixture.pem"
        pem.write_bytes(
            cert.public_bytes(ser.Encoding.PEM)
            + key.private_bytes(
                ser.Encoding.PEM, ser.PrivateFormat.PKCS8, ser.NoEncryption()
            )
        )
        tls.load_cert_chain(pem)

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def respond(self, code=200, body="", mime="application/json", session=False):
            self.send_response(code)
            self.send_header("Access-Control-Allow-Origin", URL.rstrip("/"))
            self.send_header(
                "Access-Control-Allow-Headers",
                "content-type,authorization,mcp-protocol-version,mcp-session-id",
            )
            self.send_header("Access-Control-Allow-Methods", "POST,DELETE")
            self.send_header("Access-Control-Expose-Headers", "Mcp-Session-Id")
            if session:
                self.send_header("Mcp-Session-Id", "session-1")
            self.send_header("Content-Type", mime)
            self.end_headers()
            if body:
                self.wfile.write(body.encode())

        def do_OPTIONS(self):
            PREFLIGHT.append(self.headers.get("Access-Control-Request-Method"))
            self.respond(204)

        def do_DELETE(self):
            assert self.headers.get("Mcp-Session-Id") == "session-1"
            self.respond(204)

        def do_POST(self):
            assert self.path == "/mcp" and self.headers.get("Origin") == URL.rstrip("/")
            assert self.headers.get("Authorization") == "Bearer fixture-token"
            assert "text/event-stream" in self.headers["Accept"]
            data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            RPC.append(data)
            m = data["method"]
            if m == "initialize":
                assert data["params"]["protocolVersion"] == "2025-11-25"
                result = {
                    "protocolVersion": "2025-06-18",
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "Weather", "version": "1"},
                }
            else:
                assert (
                    self.headers.get("mcp-session-id") == "session-1"
                    and self.headers.get("mcp-protocol-version") == "2025-06-18"
                )
                if m == "notifications/initialized":
                    self.respond(202)
                    return
                if m == "tools/list":
                    result = {
                        "tools": [
                            {
                                "name": "weather",
                                "description": "查询指定城市的天气",
                                "inputSchema": {
                                    "type": "object",
                                    "properties": {"city": {"type": "string"}},
                                    "required": ["city"],
                                },
                            }
                        ]
                    }
                elif m == "tools/call":
                    assert data["params"] == {
                        "name": "weather",
                        "arguments": {"city": "苏州"},
                    }
                    result = {"content": [{"type": "text", "text": "苏州，晴，22°C"}]}
                else:
                    raise AssertionError(m)
            packet = json.dumps({"jsonrpc": "2.0", "id": data["id"], "result": result})
            if m == "tools/call":
                self.respond(body="data: " + packet + "\n\n", mime="text/event-stream")
            else:
                self.respond(body=packet, session=m == "initialize")

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        server.socket = tls.wrap_socket(server.socket, server_side=True)
        MCP = "https://" + host + ":" + str(server.server_port) + "/mcp"
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with pw.chromium.launch(
                channel="chrome",
                headless=True,
                args=[
                    "--host-resolver-rules=MAP " + host + " 127.0.0.1",
                    "--ignore-certificate-errors-spki-list=" + pin,
                    "--no-proxy-server",
                ],
            ) as browser:
                yield browser
        finally:
            server.shutdown()
            thread.join()


SKILL = """---
name: travel-guide
description: 规划城市短途旅行，先确认目的地的天气情况。
---

## 行程建议

请结合实时天气给出户外活动建议。使用标识 TRAVEL_SKILL_42。
"""


def setup(browser, empty=False, timezone=None):
    ctx = browser.new_context(
        locale="zh-CN",
        timezone_id=timezone,
        viewport={"width": 1360, "height": 1020},
        service_workers="block",
    )
    p = ctx.new_page()
    if os.environ.get("ENHANCE_BUILD"):
        # Fulfilled HTML has no network address space. Allow the isolated fixture's loopback MCP.
        ctx.grant_permissions(["local-network-access"], origin=URL)
    p.set_default_timeout(5000)
    RPC.clear()
    errors, posts, rpc = [], [], RPC
    p.on("pageerror", lambda e: errors.append(str(e)))

    def mock(route):
        req = route.request
        url = req.url
        if (url == URL or url.startswith(URL + "static/")) and os.environ.get("ENHANCE_BUILD"):
            root = Path(os.environ["ENHANCE_BUILD"]).resolve()
            path = (root / (url[len(URL):] or "index.html")).resolve()
            assert path.is_relative_to(root)
            route.fulfill(path=path)
        elif url == URL or url.startswith(URL + "static/"):
            route.continue_()
        elif url == URL + "_hm/profiles":
            route.fulfill(
                json=[]
                if empty
                else [
                    {
                        "id": "fixture",
                        "name": "Fixture",
                        "protocol": "openai",
                        "baseUrl": "https://api.deepseek.com/v1",
                    }
                ],
                headers={"X-Profile-Revisions": '{"fixture":"test"}'},
            )
        elif url == URL + "_hm/fixture/v1/models":
            route.fulfill(json={"data": [{"id": "deepseek-flash"}]})
        elif url.startswith(MARKET):
            path = (REPO / url[len(MARKET) :]).resolve()
            assert path.is_relative_to(REPO)
            route.fulfill(
                body=path.read_bytes(), headers={"Access-Control-Allow-Origin": "*"}
            )
        elif url == MCP:
            route.continue_()
        elif url == URL + "_hm/fixture/v1/chat/completions":
            post = req.post_data_json
            posts.append(post)
            tail = post["messages"][-1]
            tools = [
                t["function"]["name"]
                for t in post.get("tools", [])
                if t["function"]["name"].startswith("mcp_")
            ]
            first = (
                tail["role"] == "user"
                and tools
                and str(tail["content"]).endswith(("苏州一日游", "拒绝测试"))
            )
            if first:
                call = {
                    "index": 0,
                    "id": "call" + str(len(posts)),
                    "type": "function",
                    "function": {
                        "name": tools[0],
                        "arguments": json.dumps({"city": "苏州"}),
                    },
                }
                choice = {
                    "delta": {"tool_calls": [call]},
                    "finish_reason": "tool_calls",
                }
            else:
                choice = {
                    "delta": {
                        "content": "苏州今天晴，22°C，适合沿平江路步行。"
                        if tail["role"] == "tool" and "22°C" in str(tail)
                        else "测试回复"
                    },
                    "finish_reason": "stop",
                }
            usage = {
                "prompt_tokens": 100 if first else 150,
                "prompt_tokens_details": {"cached_tokens": 0 if first else 90},
                "completion_tokens": 20 if first else 30,
                "total_tokens": 120 if first else 180,
            }
            events = [{"choices": [choice], "usage": usage}] + (
                [] if first else [{"choices": [], "usage": usage}]
            )
            route.fulfill(
                content_type="text/event-stream",
                body="".join("data: " + json.dumps(e) + "\n\n" for e in events)
                + "data: [DONE]\n\n",
            )
        else:
            errors.append(url.split("?")[0])
            route.abort()

    p.route("**/*", mock)
    p.goto(URL)
    expect(p.locator("#chat-input")).to_be_visible()
    return p, posts, rpc, errors


def shot(p, name):
    p.mouse.move(2, 2)
    p.screenshot(path=OUT / (name + ".png"), animations="disabled")


def enhance_frame(p):
    return p.frame_locator('iframe[data-enhance-page]')


def enhance_view(p):
    return enhance_frame(p).locator('[data-plugin-view]')


def skill_drop(p):
    # Use Chrome's native file drag so names are hidden until drop, as in Explorer.
    client = p.context.new_cdp_session(p)
    view = enhance_view(p)
    dialog = enhance_frame(p).get_by_role("dialog")
    hint = enhance_frame(p).get_by_text("松开以导入技能", exact=True)
    with tempfile.TemporaryDirectory() as tmp:
        skill = Path(tmp) / "Skills.md"
        skill.write_bytes(SKILL.encode())

        def drag(event, file=skill, x=950, y=610):
            client.send(
                "Input.dispatchDragEvent",
                {
                    "type": event,
                    "x": x,
                    "y": y,
                    "data": {"items": [], "files": [str(file)], "dragOperationsMask": 1},
                },
            )

        drag("dragEnter")
        drag("dragOver")
        expect(hint).to_be_visible()
        icon = enhance_frame(p).get_by_role("status").filter(has=hint).locator("svg")
        expect(icon).not_to_have_css("animation-name", "none")
        p.emulate_media(reduced_motion="reduce")
        expect(icon).to_have_css("animation-name", "none")
        p.emulate_media(reduced_motion="no-preference")
        drag("dragOver", x=50)
        expect(hint).to_have_count(0)
        drag("dragOver")
        expect(hint).to_be_visible()
        drag("dragCancel")
        expect(hint).to_have_count(0)

        for tab in ("MCP", "会话管理", "用量统计", "设置"):
            button(enhance_view(p), tab).click()
            drag("dragEnter")
            drag("dragOver")
            expect(hint).to_have_count(0)
            drag("drop")
            expect(dialog).to_have_count(0)
        button(enhance_frame(p), "Skills").click()

        for name, data, message in (
            ("SKILL.md", bytes([255]), "UTF-8"),
            ("README.md", SKILL.encode(), "请一次拖入"),
            ("SKILL.md", b"a" * (256 * 1024 + 1), "256 KiB"),
        ):
            path = Path(tmp) / name
            path.write_bytes(data)
            drag("dragEnter", path)
            drag("dragOver", path)
            drag("drop", path)
            expect(view.get_by_role("alert")).to_contain_text(message)
            expect(dialog).to_have_count(0)

        single = Path(tmp) / "SKILL.md"
        single.write_bytes(SKILL.encode())
        drag("dragEnter", single)
        drag("dragOver", single)
        drag("drop", single)
        expect(dialog.locator("textarea")).to_have_value(SKILL)
        p.keyboard.press("Escape")
        expect(dialog).to_have_count(0)
        expect(view.get_by_role("alert")).to_have_count(0)
        drag("dragEnter")
        drag("dragOver")
        expect(hint).to_be_visible()
        shot(p, "skill-drop")
        drag("drop")
        expect(hint).to_have_count(0)
        expect(dialog.locator("textarea")).to_have_value(SKILL)
        expect(view.get_by_role("article")).to_have_count(0)
        dialog.locator("textarea").fill(SKILL + "draft")
        drag("dragEnter")
        drag("dragOver")
        expect(hint).to_have_count(0)
        drag("drop")
        expect(dialog.locator("textarea")).to_have_value(SKILL + "draft")
        button(dialog, "保存").click()
        expect(dialog).to_have_count(0)
        expect(view.get_by_role("article")).to_contain_text("来源 · Skills.md")
    client.detach()


def local(browser):
    p, posts, rpc, errors = setup(browser, True)
    try:
        manager(p)
        install(p, SCRIPT)
        button(p, "Harness增强").click()
        v = enhance_view(p)
        for tab in ("MCP", "Skills", "会话管理", "用量统计", "设置"):
            button(v, tab).click()
            if tab == "设置":
                for name in ["斜杠命令", "浏览器与自动化", "项目浏览器配置"]:
                    expect(v.get_by_role("heading", name=name, exact=True)).to_be_visible()
            else:
                expect(enhance_frame(p).locator("main h2")).to_be_visible()
            expect(v).to_have_css("scrollbar-width", "none")
        assert not errors and not posts and not rpc, errors
        dialog = enhance_frame(p).get_by_role("dialog")

        def click(title):
            button(enhance_frame(p) if title not in ("详情", "卸载", "添加插件") else p, title).last.click()

        click("MCP")
        config = {
            "mcpServers": {
                "导入天气": {
                    "url": MCP,
                    "headers": {"Authorization": "Bearer fixture-token"},
                }
            }
        }
        v.locator('input[accept=".json"]').set_input_files(
            {
                "name": "mcp.json",
                "mimeType": "application/json",
                "buffer": json.dumps(config).encode(),
            }
        )
        expect(v.get_by_label("导入天气")).not_to_be_checked()
        assert not rpc
        # Chromium can skip preflights while network interception is active.
        # This isolated context has no model profiles and a local-file install.
        p.unroute_all()
        click("测试连接")
        expect(v).to_contain_text("测试成功")
        click("编辑")
        dialog.get_by_label("名称").fill("新天气")
        click("保存")
        v.get_by_label("新天气").check()
        expect(v).to_contain_text("已连接")
        click("重新连接")
        expect(v).to_contain_text("已连接")
        click("删除")
        button(dialog, "删除").click()
        expect(v).to_contain_text("尚未连接服务器")
        click("Skills")
        skill_drop(p)
        expect(v).to_contain_text("travel-guide")
        v.locator('input[accept=".md"]').set_input_files(
            {
                "name": "SKILL.md",
                "mimeType": "text/markdown",
                "buffer": SKILL.encode(),
            }
        )
        button(dialog, "保存").click()
        expect(dialog).to_contain_text("已有同名技能")
        p.keyboard.press("Escape")
        click("编辑")
        dialog.locator("textarea").fill(SKILL.replace("travel-guide", "local-guide"))
        click("保存")
        expect(v).to_contain_text("local-guide")
        search = v.get_by_role("searchbox")
        search.fill("missing")
        expect(v).not_to_contain_text("local-guide")
        search.fill("")
        click("删除")
        button(dialog, "删除").click()
        expect(v).not_to_contain_text("local-guide")
        manager(p)
        dialog = p.get_by_role("dialog")
        click("详情")
        click("卸载")
        dialog.get_by_role("checkbox").check()
        button(dialog, "卸载").click()
        expect(button(p, "Harness增强")).to_have_count(0)
        click("添加插件")
        p.locator('header input[accept=".js"]').set_input_files(
            {
                "name": SCRIPT.name,
                "mimeType": "text/javascript",
                "buffer": SCRIPT.read_bytes() + b" ",
            }
        )
        expect(p.locator("body")).to_contain_text("增强插件版本、来源或摘要不受支持")
        assert not errors and not posts, errors
        print(
            "File install, no profile/session/workspace, imports, edits, deletes, uninstall and modified file refusal OK"
        )
    except Exception:
        print(p.locator("body").inner_text()[-800:], errors)
        shot(p, "failure")
        raise
    finally:
        p.context.close()


def history(browser):
    p, posts, rpc, errors = setup(browser)
    try:
        p.locator("#chat-input").fill("历史记录")
        button(p, "发送").click()
        expect(p.get_by_text("测试回复", exact=True).last).to_be_visible()
        manager(p)
        install(p, SCRIPT)
        button(p, "Harness增强").click()
        button(enhance_frame(p), "用量统计").click()
        v = enhance_view(p)
        metrics = v.locator("section small + strong")
        expect(metrics.nth(1)).to_have_text("0")
        v.get_by_text("补录历史用量", exact=True).click()
        for added in [1, 0]:
            button(enhance_frame(p), "扫描本机会话").click()
            expect(v).to_contain_text("已补录请求 · " + str(added))
            expect(metrics.nth(1)).to_have_text("1")
            expect(metrics.nth(2)).to_have_text("180")
            expect(metrics.nth(3)).to_have_text("—")
        assert len(posts) == 1 and not rpc and not errors, errors
        print("Pre-install single request backfill and deduplication OK")
    except Exception:
        print(p.locator("body").inner_text()[-900:], errors)
        shot(p, "failure")
        raise
    finally:
        p.context.close()


def usage_dashboard(browser):
    p, posts, rpc, errors = setup(browser, True, "America/Los_Angeles")
    try:
        manager(p)
        install(p, SCRIPT)
        p.evaluate("""async () => {
          const db = await new Promise((resolve,reject) => {
            const req = indexedDB.open('haohanyh-harness:plugins')
            req.onsuccess = () => resolve(req.result)
            req.onerror = () => reject(req.error)
          })
          const tx = db.transaction('requests','readwrite')
          const add = (id, model, time, input, output, cacheRead, cacheWrite=0, provider='硅基流动') => {
            tx.objectStore('requests').put({id,model,kind:'chat',provider,status:'done',
              protocol:'openai',input,output,cacheRead,cacheWrite,images:0,mcp:0,tools:[],time,
              durationMs:4000,firstTokenMs:700,httpStatus:200,sessionId:'chat-'+id.slice(0,2)}, id)
          }
          const yesterday = new Date()
          yesterday.setDate(yesterday.getDate()-1)
          yesterday.setHours(23,59,45,0)
          add('one','gpt-6.3-astra',+yesterday,7400,600,5000)
          add('two','claude-sonnet-4-6',+yesterday-2000,1700,300,1000,300,'透明人中转站')
          const models = ['deepseek-flash','gpt-5.6-sol','claude-sonnet-4-6','gemini-2.5-flash','qwen4-max']
          for(let i=2; i<220; i++) {
            if (i%5===0 || i%11===0) continue
            const day = new Date(yesterday)
            day.setDate(day.getDate()-i)
            for(let j=0;j<1+i%3;j++) {
              add(i+'-'+j,models[(Math.floor(i/13)+j)%5],+day-1000*j,
                1000+(i*3911+j*1141)%13000,80+(i*137+j*91)%500,700)
            }
          }
          await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject})
          db.close()
        }""")
        button(p, "Harness增强").click()
        button(enhance_frame(p), "用量统计").click()
        v = enhance_view(p)
        expect(v).to_contain_text("America/Los_Angeles")
        expect(v.locator("tbody tr").first).to_contain_text("23:59:45")
        expect(v.locator("tbody tr").first).to_contain_text("硅基流动")
        expect(v.locator("tbody tr").first).to_contain_text("150 tok/s")
        expect(v.locator("tbody tr").first).to_contain_text("700 ms")
        expect(v.locator("tbody tr").first.locator("img,svg")).to_have_count(1)
        cell = v.locator('button[aria-label*="10,000 Tokens"][aria-label*="gpt-6.3-astra"]')
        bg = cell.evaluate("e=>getComputedStyle(e).backgroundImage")
        assert "linear-gradient" in bg and "74%" in bg and "86%" in bg, bg
        shot(p, "usage-models")
        p.set_viewport_size({"width":390, "height":900})
        expect(cell).to_be_in_viewport()
        assert v.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        p.set_viewport_size({"width":1360, "height":1020})
        cell.click()
        metrics = v.locator("section small + strong")
        expect(metrics.nth(1)).to_have_text("2")
        expect(metrics.nth(2)).to_have_text("10K")
        expect(metrics.nth(3)).to_have_text("65.9%")
        button(v, "展开 Token 明细").click()
        expect(metrics.nth(4)).to_have_text("2,800")
        expect(metrics.nth(6)).to_have_text("300")
        expect(metrics.nth(7)).to_have_text("6,000")
        v.get_by_role("button", name="API 提供商 2").click()
        expect(v.locator("tbody")).to_contain_text("硅基流动")
        expect(v.locator("tbody")).to_contain_text("透明人中转站")
        expect(v.locator("tbody")).not_to_contain_text("OpenAI")
        expect(v.locator("tbody")).not_to_contain_text("Anthropic")
        v.get_by_role("button", name="请求日志 2").click()
        v.get_by_label("全部 API 提供商").select_option(label="硅基流动")
        expect(v.locator("tbody tr")).to_have_count(1)
        expect(v.locator("tbody")).to_contain_text("硅基流动")
        expect(v.locator("tbody")).not_to_contain_text("透明人中转站")
        v.get_by_label("全部 API 提供商").select_option("")
        v.get_by_role("button", name="模型 2").click()
        v.get_by_role("button", name="Tokens", exact=True).click()
        expect(v.locator("tbody tr").first).to_contain_text("gpt-6.3-astra")
        v.get_by_role("button", name="请求日志 2").click()
        v.get_by_label("显示列").click()
        v.get_by_role("checkbox", name="缓存写入").check()
        expect(v.locator("thead")).to_contain_text("缓存写入")
        button(v, "恢复默认").click()
        expect(v.locator("thead")).not_to_contain_text("缓存写入")
        v.get_by_role("button", name="清除日期筛选").click()
        expect(v.locator("tbody tr")).to_have_count(25)
        v.get_by_role("button",name="模型 ").last.click()
        expect(v.locator("tbody tr")).to_have_count(6)
        enhance_view(p).evaluate("e=>e.scrollTop=0")
        shot(p,"usage-ranking")
        v.get_by_role("button",name="请求日志 ").click()
        v.get_by_label("全部状态").select_option("failed")
        expect(v.locator("tbody tr")).to_have_count(0)
        v.get_by_label("全部状态").select_option("200")
        expect(v.locator("tbody tr")).to_have_count(25)
        assert not posts and not rpc and not errors, errors
        print("Mixed-model calendar, local time, token details, tabs, sort, status and columns OK")
    finally:
        p.context.close()


def check_tab_widths(p):
    view = enhance_view(p)
    original = p.viewport_size
    for width, expected in [(2560, 1160), (390, 370)]:
        p.set_viewport_size({"width": width, "height": 900})
        edges = set()
        for tab in ("会话管理", "用量统计", "设置", "Skills", "扩展接入", "脚本接入", "MCP"):
            button(view, tab).click()
            left, right = view.locator("h2").first.evaluate(
                """h => {
                    const {left, right} = h.parentElement.getBoundingClientRect()
                    return [left, right]
                }"""
            )
            assert right - left == expected, (width, tab, left, right)
            edges.add((left, right))
        assert len(edges) == 1, (width, edges)
    p.set_viewport_size(original)


def combined(browser):
    p, posts, rpc, errors = setup(browser)
    v = p.locator("[data-plugin-view]")
    sidebar = p.locator("#chat-sider")
    dialog = p.get_by_role("dialog")

    def click(title):
        host = title in ("插件", "发送", "开启新对话", "Harness增强", "Harness Enhancements", "返回对话", "确认允许", "拒绝", "已安装", "发现", "确认安装", "文字统计")
        button(p if host or p.get_by_role("dialog").count() else enhance_frame(p), title).last.click()

    def send(prompt):
        p.locator("#chat-input").fill(prompt)
        click("发送")

    def download(title):
        with p.expect_download() as event:
            click(title)
            if title == "导出选中":
                button(p.get_by_role("dialog"), "导出").click()
        return event.value.path()

    def switch(on):
        manager(p)
        row = p.locator("[data-plugin-view]").get_by_role("article").filter(has_text=NAME)
        button(row, "启用插件" if on else "停用插件").click()
        expect(button(row, "停用插件" if on else "启用插件")).to_be_visible()
        p.keyboard.press("Escape")

    try:
        manager(p)
        click("发现")
        expect(v.get_by_role("article")).to_have_count(5)
        shot(p, "market")
        for name in ("文字统计", NAME):
            click("发现")
            button(v.get_by_role("article").filter(has_text=name), "检查插件").click()
            expect(dialog).to_contain_text(name)
            if name == NAME:
                expect(dialog).to_contain_text("宿主增强权限")
                expect(dialog).to_contain_text("Harness增强")
                shot(p, "install")
            click("确认安装")
            expect(dialog).to_have_count(0)
        click("已安装")
        expect(v).to_contain_text(NAME)
        click("文字统计")
        frame = p.frame_locator('iframe[title="text-stats"]')
        expect(frame.locator("output")).to_have_text("9 个字符 · 2 行")
        frame.get_by_label("输入或粘贴文字").fill("A B")
        expect(frame.locator("output")).to_have_text("3 个字符 · 1 行")
        click("Harness增强")
        expect(v.locator("header")).to_contain_text("Harness增强")
        expect(v.locator("header")).to_contain_text("1.0.7.1")
        assert p.title().startswith("Harness增强")
        v = enhance_view(p)
        dialog = enhance_frame(p).get_by_role("dialog")
        check_tab_widths(p)
        click("添加服务器")
        dialog.get_by_label("名称").fill("城市天气")
        dialog.get_by_label("地址").fill(MCP)
        dialog.get_by_label("Bearer Token").fill("fixture-token")
        click("保存")
        expect(v).to_contain_text("已连接")
        # The previous connected label may still be visible while the iframe posts the refresh.
        with p.expect_response(lambda res: res.url == MCP and res.request.method == "POST"
                               and res.request.post_data_json.get("method") == "tools/list") as refresh:
            click("刷新工具")
        assert refresh.value.ok
        expect(v).to_contain_text("已连接")
        assert [d["method"] for d in rpc][:4] == [
            "initialize",
            "notifications/initialized",
            "tools/list",
            "tools/list",
        ]
        assert "fixture-token" not in download("导出配置").read_text("utf8")
        v.locator("summary").first.click()
        expect(v).to_contain_text("weather")
        v.locator("summary").last.click()
        shot(p, "mcp")
        v.get_by_label("weather").uncheck()
        expect(v).to_contain_text("0 / 1")
        v.locator("summary").first.click()
        v.get_by_label("weather").check()
        expect(v).to_contain_text("1 / 1")
        click("Skills")
        click("新建技能")
        dialog.locator("textarea").fill("bad yaml")
        click("保存")
        expect(dialog.get_by_role("alert")).to_be_visible()
        dialog.locator("textarea").fill(SKILL)
        click("预览")
        expect(dialog).to_contain_text("行程建议")
        click("保存")
        expect(v).to_contain_text("travel-guide")
        assert download("导出").read_text("utf8") == SKILL
        shot(p, "skills")
        p.reload()
        click("Harness增强")
        expect(v).to_contain_text("已连接")
        click("Skills")
        expect(v).to_contain_text("travel-guide")
        dialog = p.get_by_role("dialog")
        click("返回对话")
        expect(button(p, "Harness增强")).to_be_focused()
        editor = p.locator("#chat-input")
        editor.press_sequentially("/travel")
        expect(p.locator("#skill-options [role=option]")).to_contain_text("/travel-guide")
        editor.press("Enter")
        token = editor.locator("[data-skill-id]")
        expect(token).to_have_text("/travel-guide")
        p.keyboard.insert_text("苏州一日游")
        click("发送")
        expect(dialog).to_contain_text("苏州")
        shot(p, "confirm")
        click("确认允许")
        expect(p.locator(".ds-assistant-message-main-content")).to_contain_text(
            "平江路"
        )
        assert len(posts) == 2
        for post in posts:
            assert str(post).count("TRAVEL_SKILL_42") == 1
            assert [
                m["role"] for m in post["messages"] if "TRAVEL_SKILL_42" in str(m)
            ] == ["user"]
            assert post["stream_options"]["include_usage"] is True
        assert (
            "22°C" in str(posts[-1]["messages"][-1])
            and posts[-1]["messages"][-1]["role"] == "tool"
        )
        assert sum(
            d["method"] == "tools/call" for d in rpc
        ) == 1 and "fixture-token" not in str(posts)
        result = (
            p.locator("details")
            .filter(has=p.locator("summary").filter(has_text="weather"))
            .last
        )
        result.locator("summary").click()
        expect(result.locator("pre")).to_contain_text("22°C")
        shot(p, "chat")
        click("Harness增强")
        click("用量统计")
        metrics = v.locator("section small + strong")
        expect(metrics).to_have_text(["¥0.0004", "2", "300", "36.0%", "1", "1", "0", "1"])
        click("展开 Token 明细")
        expect(metrics).to_have_text(["¥0.0004", "2", "300", "36.0%", "160", "50", "—", "90", "1", "1", "0", "1"])
        expect(v.locator("thead th")).to_have_text(["时间", "API 提供商", "模型", "新增输入", "输出", "缓存命中", "命中率", "速度", "首字"])
        expect(v.locator("tbody tr").first).to_contain_text("Fixture")
        shot(p, "usage")
        report = json.loads(download("导出 JSON").read_text("utf8"))
        assert (
            len(report["requests"]) == 2
            and "苏州" not in str(report)
            and "fixture-token" not in str(report)
        )
        assert len(download("导出 CSV").read_text("utf8").splitlines()) == 3
        print("Joint test:", report["summary"])
        v.locator("tbody button").first.click()
        expect(v.locator("tbody")).to_contain_text("Fixture")
        shot(p, "report")
        for field in ("全部模型", "全部 API 提供商", "全部会话"):
            v.get_by_label(field, exact=True).select_option(index=1)
        kind = v.get_by_label("全部类型", exact=True)
        kind.select_option("summary")
        expect(metrics.nth(1)).to_have_text("0")
        kind.select_option("chat")
        expect(metrics.nth(1)).to_have_text("2")
        for period in ("yesterday", "current", "month", "today", "custom", "24h", "fortnight", "week", "all"):
            v.get_by_label("默认时间范围").select_option(period)
            if period == "custom":
                today = p.evaluate("new Date().toLocaleDateString('sv-SE')")
                v.get_by_label("起始时间").fill(today + "T00:00")
                v.get_by_label("截止时间").fill(today + "T23:59")
            expect(metrics.nth(1)).to_have_text("0" if period == "yesterday" else "2")
        click("会话管理")
        v.get_by_role("article").first.hover()
        click("重命名")
        dialog.locator("input").fill("苏州旅行计划")
        click("保存")
        expect(button(sidebar, "苏州旅行计划")).to_be_visible()
        shot(p, "sessions")
        click("批量管理")
        v.get_by_role("checkbox", name="苏州旅行计划").check()
        with ZipFile(download("导出选中")) as z:
            assert len(z.namelist()) > 0
        click("批量删除")
        expect(dialog).to_contain_text("苏州旅行计划")
        click("取消")
        click("完成")
        button(v, "苏州旅行计划").click()
        expect(v).to_contain_text("300 Tokens")
        expect(v).to_contain_text("平江路")
        click("展开执行过程")
        expect(v.locator("details").first).to_have_attribute("open", "")
        click("对话")
        expect(v.locator("details:visible")).to_have_count(0)
        click("改动")
        expect(v).to_contain_text("当前分支没有成功的文件改动")
        click("继续对话")
        expect(p.locator(".ds-assistant-message-main-content")).to_contain_text(
            "平江路"
        )
        p.reload()
        button(sidebar, "苏州旅行计划").click()
        expect(token).to_have_text("/travel-guide")
        expect(p.locator(".ds-assistant-message-main-content")).to_contain_text(
            "平江路"
        )
        click("Harness增强")
        click("用量统计")
        expect(metrics).to_have_text(["¥0.0004", "2", "300", "36.0%", "1", "1", "0", "1"])
        p.emulate_media(color_scheme="dark")
        shot(p, "dark")
        for w in [820, 390, 320]:
            p.set_viewport_size({"width": w, "height": 850})
            for tab in ["MCP", "Skills", "会话管理", "设置", "用量统计"]:
                button(v, tab).click()
                assert v.evaluate("e=>e.scrollWidth<=e.clientWidth+1"), (tab, w)
                if tab == "设置":
                    assert v.locator("nav").evaluate("n=>n.scrollWidth<=n.clientWidth+1"), w
            if w == 390:
                shot(p, "mobile")
        p.set_viewport_size({"width": 1360, "height": 1020})
        p.emulate_media(color_scheme="light")
        click("Skills")
        v.get_by_label("travel-guide").uncheck()
        click("返回对话")
        expect(token).to_have_count(0)
        send("拒绝测试")
        click("拒绝")
        expect(p.get_by_text("测试回复", exact=True).last).to_be_visible()
        assert sum(
            d["method"] == "tools/call" for d in rpc
        ) == 1 and "TRAVEL_SKILL_42" not in str(posts[2])
        switch(False)
        expect(button(sidebar, "Harness增强")).to_have_count(0)
        count = len(posts)
        send("停用测试")
        expect(p.locator(".ds-assistant-message-main-content")).to_have_count(3)
        assert len(posts) == count + 1 and "mcp_" not in str(posts[-1].get("tools", []))
        switch(True)
        click("Harness增强")
        expect(v).to_contain_text("已连接")
        click("用量统计")
        expect(metrics.nth(1)).to_have_text(str(count))
        v.get_by_label("记录用量").uncheck()
        click("返回对话")
        for title in ["反向删除", "批量一", "批量二"]:
            click("开启新对话")
            send(title)
            expect(p.get_by_text("测试回复", exact=True).last).to_be_visible()
        click("Harness增强")
        click("用量统计")
        expect(metrics.nth(1)).to_have_text(str(count))
        click("会话管理")
        search = v.get_by_role("searchbox")
        click("筛选")
        v.get_by_label("全部模型", exact=True).select_option(index=1)
        v.get_by_label("全部模式").select_option("image")
        expect(button(v, "苏州旅行计划")).to_have_count(0)
        v.get_by_label("全部模式").select_option("chat")
        expect(button(v, "苏州旅行计划")).to_be_visible()
        v.get_by_label("时间依据").select_option("createdAt")
        click("↓ 降序")
        search.fill("批量")
        expect(button(v, "苏州旅行计划")).to_have_count(0)
        p.reload()
        click("Harness增强")
        click("会话管理")
        click("筛选")
        expect(v.get_by_label("时间依据")).to_have_value("createdAt")
        expect(button(v, "↑ 升序")).to_be_visible()
        expect(search).to_have_value("批量")
        search.fill("")
        row = button(sidebar, "反向删除")
        row.hover()
        button(row.locator(".."), "更多").click()
        p.get_by_role("menuitem", name="删除").click()
        button(dialog, "删除").click()
        expect(button(v, "反向删除")).to_have_count(0)
        click("批量管理")
        for title in ("批量一", "批量二"):
            v.get_by_role("checkbox", name=title).check()
        click("批量删除")
        expect(dialog).to_contain_text("批量二")
        button(dialog, "删除").click()
        for title in ("批量一", "批量二"):
            expect(button(sidebar, title)).to_have_count(0)
        expect(button(v, "苏州旅行计划")).to_be_visible()
        p.evaluate("localStorage.setItem('haohanyh-harness:locale','en-US')")
        p.reload()
        click("Harness Enhancements")
        expect(v).to_contain_text("Connected")
        click("Usage")
        expect(v).to_contain_text("Actual tokens")
        shot(p, "english")
        button(v, "Settings").click()
        expect(v.get_by_role("switch", name="Enable slash commands")).to_be_checked()
        p.set_viewport_size({"width": 320, "height": 850})
        assert v.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        assert v.locator("nav").evaluate("n=>n.scrollWidth<=n.clientWidth+1")
        p.set_viewport_size({"width": 1360, "height": 1020})
        p.route(
            MARKET + "plugins/" + SCRIPT.name,
            lambda r: r.fulfill(
                body=SCRIPT.read_bytes() + b" ",
                headers={"Access-Control-Allow-Origin": "*"},
            ),
        )
        p.evaluate("localStorage.setItem('haohanyh-harness:locale','zh-CN')")
        p.reload()
        expect(dialog).to_contain_text("来源内容已变更")
        button(dialog, "查看更新").click()
        expect(dialog).to_contain_text("增强插件版本、来源或摘要不受支持")
        expect(button(dialog, "确认更新")).to_have_count(0)
        button(dialog, "稍后再说").click()
        manager(p)
        row = p.locator("[data-plugin-view]").get_by_role("article").filter(has_text=NAME)
        expect(row).to_contain_text("来源内容已变更")
        expect(button(sidebar, "Harness增强")).to_be_visible()
        button(row, "详情").click()
        button(row, "卸载").click()
        dialog.get_by_role("checkbox").check()
        button(dialog, "卸载").click()
        expect(row).to_have_count(0)
        p.reload()
        button(sidebar, "苏州旅行计划").click()
        expect(p.locator(".ds-assistant-message-main-content").first).to_contain_text(
            "平江路"
        )
        # Explicit private-data removal clears the library, but preserves chat history.
        assert p.evaluate("""async () => {
          const request = indexedDB.open('haohanyh-harness:plugins')
          const db = await new Promise(resolve => request.onsuccess = () => resolve(request.result))
          const count = db.transaction('skills').objectStore('skills').count()
          const result = await new Promise(resolve => count.onsuccess = () => resolve(count.result))
          db.close()
          return result
        }""") == 0
        button(p, "设置").click()
        expect(p.get_by_role("tab", name="技能")).to_have_count(0)
        p.keyboard.press("Escape")
        editor.press_sequentially("/travel-guide")
        expect(p.locator("#skill-options")).to_have_count(0)
        expect(button(p, "管理技能")).to_have_count(0)
        expect(token).to_have_count(0)
        count = len(posts)
        click("发送")
        expect(p.locator(".ds-assistant-message-main-content").last).to_contain_text("测试回复")
        assert len(posts) == count + 1 and "TRAVEL_SKILL_42" not in str(posts[-1])
        assert posts[-1]["messages"][-1]["content"] == "/travel-guide"
        assert "mcp_" not in str(posts[-1].get("tools", []))
        assert not errors, errors
        print(
            "Market, text-stats, persistence, permissions, lifecycle, desktop, tablet, mobile, themes and locale OK"
        )
    except Exception:
        print(
            p.locator("body").inner_text()[-1200:],
            errors,
            len(posts),
            [x["method"] for x in rpc],
        )
        shot(p, "failure")
        raise
    finally:
        p.context.close()


def session_browser(browser):
    p, posts, rpc, errors = setup(browser, True)
    try:
        manager(p)
        install(p, SCRIPT)
        p.evaluate(r"""async () => {
          const db = await new Promise((resolve,reject)=>{
            const req=indexedDB.open('chat-demo'); req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(req.error)
          })
          const tx=db.transaction(['sessions','sessionSummaries'],'readwrite')
          const projects=['harness','community-market','design-docs','bridge','workspace','web-demo','mobile','notes']
          const titles=['为会话列表增加项目分组与搜索','检查市场发布前的版本和摘要','整理项目文档与组件使用示例','排查请求超时并补充重试逻辑','调整窄屏侧栏的布局和间距','写一个可复用的日期选择器','优化移动端输入框交互','整理本周开发计划']
          const models=['gpt-5','deepseek-flash','claude-sonnet-4','glm-4.5','gemini-2.5-pro']
          const now=Date.now()
          for(let i=0;i<26;i++){
            const model=models[i%models.length], workspaceName=projects[i%projects.length]
            const updatedAt=now-60000*(i+1)*(i<8?12:150), createdAt=updatedAt-480000
            const id='fixture-session-'+i
            const meta={id,title:titles[i%8]+(i>=8?' · '+i:''),workspaceName,workspaceId:'folder-'+(i%8),createdAt,updatedAt}
            const messages=[]
            for(let j=0;j<(i===0?6:1);j++){
              const content=j===0?'能否帮我看一下这个项目的结构，并梳理一下接下来的工作？':j===1?'请修改导航栏的间距，把相关的样式放在一起。':'继续检查第 '+(j+1)+' 轮的结果。'
              const blocks=[{type:'thinking',thinking:'先确认文件结构，再检查布局。'},
                {type:'tool_use',id:'r',name:'read_file',input:{path:'src/index.ts'}},
                {type:'tool_result',tool_use_id:'r',content:'export const title = "Overview"',status:'done'}]
              if(j===1)blocks.push({type:'tool_use',id:'e',name:'edit_file',input:{path:'src/navigation.css',oldText:'padding: 8px;',newText:'padding: 12px;'}},
                {type:'tool_result',tool_use_id:'e',content:'编辑成功',status:'done'},
                {type:'tool_use',id:'w',name:'write_file',input:{path:'notes.md',content:'项目记录'}},
                {type:'tool_result',tool_use_id:'w',content:'已拒绝',status:'rejected'})
              blocks.push({type:'text',text:j===0?'已经检查了 **'+workspaceName+'** 工作区，主要内容整理如下。\n\n| 模块 | 说明 |\n| --- | --- |\n| src | 页面与组件 |\n| tests | 自动化测试 |':j===1?'已调整导航栏间距，保留原有配色。':'检查通过，已完成第 '+(j+1)+' 轮验证。'})
              messages.push({role:'user',id:id+'u'+j,files:[],content,createdAt:createdAt+j*60000},
                 {role:'assistant',id:id+'a'+j,blocks,status:'done',mode:i%3?'chat':'advanced',model,prefix:false,createdAt:createdAt+j*60000+30000})
            }
            tx.objectStore('sessions').put({...meta,messages})
            tx.objectStore('sessionSummaries').put({...meta,fileIds:[],sessionMode:i%3?'chat':'advanced',usedModels:[model]})
          }
          await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=reject});db.close()
        }""")
        p.reload()
        button(p, "Harness增强").click()
        v = enhance_view(p)

        def click(name):
            button(v, name).click()

        click("会话管理")
        rows = v.get_by_role("article")
        expect(rows).to_have_count(26)
        expect(rows.first).to_contain_text("第 6 轮验证")
        shot(p, "session-list")
        search = v.get_by_role("searchbox")
        search.fill("项目的结构")
        expect(rows).to_have_count(26)
        search.fill("第 6 轮验证")
        expect(rows).to_have_count(1)
        search.fill("fixture-session-14")
        expect(rows).to_have_count(1)
        search.fill("community-market")
        expect(rows).to_have_count(4)
        search.fill("")
        click("按项目")
        project = v.locator("button[aria-expanded]").filter(has_text="harness").first
        expect(project).to_have_attribute("aria-expanded", "false")
        project.click()
        expect(rows).to_have_count(4)
        shot(p, "session-project")
        p.reload()
        button(p, "Harness增强").click()
        click("会话管理")
        expect(project).to_have_attribute("aria-expanded", "true")
        expect(rows).to_have_count(4)
        click("按时间")
        click("为会话列表增加项目分组与搜索")
        transcript = v.get_by_role("region", name="会话内容")
        toc = v.get_by_role("complementary", name="对话目录")
        expect(transcript.get_by_role("article")).to_have_count(6)
        expect(toc.get_by_role("button")).to_have_count(6)
        shot(p, "session-reader")
        click("最新")
        expect(button(v, "最新")).to_have_count(0)
        toc.get_by_role("button").first.click()
        expect(button(v, "最新")).to_be_visible()
        click("展开执行过程")
        shot(p, "session-expanded")
        click("对话")
        expect(transcript.locator("details")).to_have_count(0)
        toc.get_by_role("button").last.click()
        expect(toc.get_by_role("button").last).to_have_attribute("aria-current", "true")
        assert transcript.evaluate("e=>e.scrollTop>0")
        click("改动")
        expect(transcript.get_by_role("article")).to_have_count(1)
        expect(transcript).not_to_contain_text("notes.md")
        transcript.locator("summary").first.click()
        expect(transcript).to_contain_text("padding: 12px;")
        shot(p, "session-change")
        click("全部")
        click("搜索会话内容")
        v.get_by_role("searchbox").fill("navigation.css")
        expect(transcript.get_by_role("article")).to_have_count(1)
        expect(transcript.locator("mark").first).to_have_text("navigation.css")
        click("关闭搜索")
        with p.expect_download() as download:
            click("导出对话 Markdown")
        md = download.value.path().read_text("utf8")
        assert "导航栏间距" in md and "padding: 12px" not in md
        click("下一个会话")
        expect(v.get_by_role("heading").first).to_have_text(
            "检查市场发布前的版本和摘要"
        )
        click("上一个会话")
        p.emulate_media(color_scheme="dark")
        expect(transcript.get_by_role("article")).to_have_count(6)
        shot(p, "session-dark")
        for w in [820, 390, 320]:
            p.set_viewport_size({"width": w, "height": 820})
            expect(transcript).to_have_css("scrollbar-width", "none")
            assert v.evaluate("e=>e.scrollWidth<=e.clientWidth+1"), w
            assert transcript.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
            shot(p, "session-" + str(w))
            click("对话目录")
            expect(toc).to_be_visible()
            toc.get_by_role("button").first.click()
            expect(toc).not_to_be_visible()
        click("返回会话列表")
        shot(p, "session-small-list")
        assert v.get_by_role("region", name="会话列表").evaluate(
            "e=>e.scrollWidth<=e.clientWidth+1"
        )
        click("筛选")
        assert v.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        p.set_viewport_size({"width": 1360, "height": 1020})
        p.evaluate("localStorage.setItem('haohanyh-harness:locale','en-US')")
        p.reload()
        button(p, "Harness Enhancements").click()
        click("Sessions")
        p.set_viewport_size({"width": 320, "height": 820})
        expect(button(v, "By time")).to_have_attribute("aria-pressed", "true")
        click("为会话列表增加项目分组与搜索")
        expect(v.get_by_role("region", name="Transcript")).to_be_visible()
        assert v.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        p.keyboard.press("Escape")
        expect(button(v, "By time")).to_be_visible()
        print(
            "Session list, projects, previews, transcript, outline, diff, search, export and mobile OK"
        )
        assert not posts and not errors and not rpc, errors
    except Exception:
        shot(p, "session-failure")
        print(p.locator("body").inner_text()[-500:], errors)
        raise
    finally:
        p.context.close()


if __name__ == "__main__":
    with sync_playwright() as pw, weather_service(pw) as browser:
        local(browser)
        history(browser)
        usage_dashboard(browser)
        session_browser(browser)
        combined(browser)
        assert "POST" in PREFLIGHT
        print("HTTPS loopback CORS preflight, Streamable HTTP, session headers, SSE OK")
