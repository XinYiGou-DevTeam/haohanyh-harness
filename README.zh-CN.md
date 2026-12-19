# Haohanyh AI

[English](README.md) | 简体中文 · [Goal 提示词](GOAL.md) · [提供商指南](MODEL_PROVIDERS.md) · [模型能力](MODEL_CAPABILITIES.md) · [验收记录](VERIFICATION.md)

基于 [DeepSeek Chat Demo](https://github.com/deepseek-ai/chat-demo) 开发。界面用 React、TypeScript、Rspack 和 Zustand 构建。会话历史和图片保存在当前浏览器的 IndexedDB。

## 本机启动

安装 Node.js 22.12 或以上版本和 pnpm。Windows 用户可双击 [start.cmd](start.cmd)，首次缺少依赖时脚本会自动安装。看到启动完成提示后保持窗口开启。

也可以在仓库根目录运行以下命令。首次安装后，每次只需 `pnpm start`。该命令自动构建本机页面并启动同源 API 转发，`pnpm build` 用于单独发布静态版。

    pnpm install --frozen-lockfile
    pnpm start

打开 [本机应用](http://127.0.0.1:8091/)。生产服务固定监听 `127.0.0.1:8091`。仅在需要开发时运行 `pnpm dev`，开发页面使用 `127.0.0.1:8092`。站点数据按来源隔离，包括端口不同的地址。

## 部署到 Cloudflare Workers

[线上应用](https://chat.567890123.xyz/) 由 `flow-mythos` 提供服务。登录有该域名管理权限的 Cloudflare 账号后，在项目根目录执行 `npx wrangler@4.175.0 deploy`。只检查构建和打包时，在命令末尾加 `--dry-run`。更换站点时，先调整 [wrangler.jsonc](wrangler.jsonc) 中的 Worker 名称和域名。

Wrangler 自动运行 `pnpm build`，发布 [worker.js](worker.js) 和 `dist/`。线上版的自定义连接经 Cloudflare Worker 中转，支持应用提供的 OpenAI Chat、Responses、Anthropic Messages 和 Gemini 接口，不要求提供商开启 CORS。在 Cloudflare Zero Trust → Access → Applications 中为主机 `chat.567890123.xyz` 的路径 `/_hm/custom/*` 创建 Self-hosted 应用，并按你的邮箱等身份设置允许策略。这样只保护中转接口，不影响网站页面访问。再在 Workers & Pages → `flow-mythos` → Settings → Variables and Secrets 中添加 `ACCESS_TEAM_DOMAIN`（例如 `example.cloudflareaccess.com`）和 `ACCESS_AUD`（Access 应用的 Audience Tag）变量，然后通过 GitHub CI 重新部署。首次使用前，先打开 `https://chat.567890123.xyz/_hm/custom/auth` 完成 Access 登录，再在网站中添加提供商。只有通过 Access 身份验证的请求能使用中转。Worker 可中转任意可信 HTTPS API 地址，请勿填写不可信目标。本机的 `.env`、会话和密钥不会随部署迁移。

## 配置模型

- 应用不预置模型提供商。用户可以在 **设置 → 模型与 API** 添加连接，也可以在根目录 `.env` 中自行配置任意数量的本机托管连接。参照 [.env.example](.env.example)，每条使用 `PROVIDER_<ID>_NAME`、`PROVIDER_<ID>_BASE_URL` 和 `PROVIDER_<ID>_API_KEY`，可选填写协议与视觉模型。`<ID>` 使用字母、数字和下划线，例如 `WORK`、`HOME_2`。修改 `.env` 后重启本机服务。不要提交 `.env` 或将其发布到公网。
- 在 **设置 → 模型与 API** 点击 **添加提供商**，填写可信的 API 地址和密钥后，应用会自动读取模型目录并更新连接状态。连接和模型选择会保存在当前浏览器，刷新后仍在。同一地址可添加多把 Key。默认密钥只保存在内存中，刷新或关闭页面后需重新填写。更换地址需要重新输入密钥。
- 若设备支持 WebAuthn PRF，可在 **设置 → 数据管理 → 浏览器密钥保存** 开启加密保存。默认不限时，同一浏览器、同一地址的标签页共享解锁，关闭最后一个本站标签页、退出浏览器或关机后需重新验证。选 **关闭当前页面** 时，每个标签页独立解锁，刷新也需重新验证。解锁时长从 Passkey 验证成功时算起。调整两项设置立即生效，无需验证。关闭密钥保存需等待 5 秒并确认，随后删除加密副本，已解锁的密钥仅在当前页面内存中临时可用。
- `pnpm start` 和 `pnpm dev` 自动为自定义连接启用 **本机转发**。本机 Node.js 服务随请求转发该连接的密钥。线上版使用 Cloudflare Worker 中转自定义连接。两种方式都无需提供商支持浏览器跨域访问。Worker 中转路由必须由 Cloudflare Access 保护，Access 团队域名和 Audience Tag 需配置为 Worker 变量。请勿将本机服务暴露到公网。
- 自定义网关支持 HTTPS 或本机 HTTP。只填域名时自动补齐 `/v1`。如提供商指定了路径，请填写完整 Base URL，例如 `https://example.com/api/v1` 或 `https://example.com/openai`。不要附加 `/chat/completions` 等接口名。预设和自定义连接可用 OpenAI Chat、OpenAI Responses、Anthropic Messages 或 Gemini GenerateContent。图片走兼容 OpenAI 的生成和编辑接口。
- 展开 **模型目录** 可以调整显示状态、输入预算和思考选项。点击刻度或拖动滑条可切换四档输入预算，行内修改自动保存。应用按模型 ID 从[内置规格表](MODEL_CAPABILITIES.md)自动填写长度，忽略连接上报的长度。点击模型名可查看可用输入、调整上限或单独 **恢复自动输出**，修改后点 **保存**。目录不全时可手填别名。上下文按字符和附件估算。
- **刷新** 和 **测试连接** 只读取目录。点行右侧的协议可单独检测，点 **自动检测** 可批量检测搜索结果。文本模型默认同时检测 4 个，可按连接调整为 1 至 8 个。每个模型按顺序尝试 Chat Completions、Responses 或 Anthropic Messages，原生 Gemini 沿用 Gemini。OpenAI Images 逐个检测，每个模型实际生成 1 张图。请求可能计费。通过的模型自动勾选，失败的取消勾选并在右侧显示原因。在 **选择模型** 中检测后需点 **更新列表**。
- 在原站点升级会自动迁移旧连接和参数。旧快照没有标注手填状态，若手动值恰好与旧默认值相同，请在升级后复核。详见[迁移与存储说明](MODEL_PROVIDERS.md)。

## 迁移模型与 API 资产

在 **设置 → 数据管理 → 模型与 API 资产** 导入或导出选中的提供商和模型。连接列表和模型目录均使用分页，不显示滚动条。

- **本站 JSON** 保留完整目录、模型勾选、别名、默认模型、手工能力覆盖和模型参数。
- **CC Switch SQL** 双向迁移提供商配置。请先备份 CC Switch，目标工具的 SQL 导入会替换整个数据库，包括提示词与 MCP 设置。导出仅包含启用的模型，OpenAI Chat 提供商在 Codex 中使用时需要开启 CC Switch 本地代理。
- **Magpie** 可导入加密 `.magpie-backup` 和 `providers.json`，导出为口令加密的提供商备份。Magpie 会更新相同 ID 的提供商。

默认不导出密钥，需主动勾选才会包含自定义 Key。本站 JSON 与 SQL 包含明文密钥，Magpie 使用口令加密。本机托管密钥始终不导出，请在目标工具补填。没有公开上游地址的托管连接会跳过。

导入前可核对并选择连接，导入过程不会请求提供商。相同地址、协议和密钥会合并，并保留已有设置，不同密钥单独保存。新导入的密钥遵循浏览器密钥保存设置，连接资料与模型设置保存在本机。桌面工具格式只能保存各自支持的字段，完整恢复请保留本站 JSON。详见[提供商指南](MODEL_PROVIDERS.md)。

## 使用

发送第一条消息前，可以自由选择「对话」「生图」或「进阶」。发送后，模式固定并显示在会话标题右侧，仍可调整模型和图片参数。如需切换模式，请点击 **开启新对话**。旧会话沿用第一轮的模式，首轮没有模式记录时按「对话」处理。

每个对话单独记住模型和提供商连接，进阶模式分别记住对话模型和生图模型。在已有对话里切换模型会立即保存，下一轮生效，不影响其他对话或新对话的默认选择。旧对话会从最近的回复恢复模型。原连接或模型不可用时，请在输入框里重新选择。

1. **对话** 支持多轮、流式打字、停止、分支、Markdown、代码、公式和 Mermaid。Enter 发送，Shift + Enter 换行。在系统中启用减少动态效果时跳过打字和模式渐变。
2. **生图** 可设置张数、画幅、质量和格式。输入描述生成图片，附加一张 PNG、JPEG 或 WebP 则通过 multipart 编辑。点击结果查看大图，展开生成信息检查时间、提示词、本地状态及可用请求 ID。可以下载、设为参考图或复用提示词。
3. **进阶** 默认由对话模型按需触发生图，参考当前分支最近一次生成的第一张图片。点击某张图片下的 **继续聊图** 后，每轮正常回复都会调用图片编辑接口。生图模型会收到所选原图，即使对话模型只返回文字也会继续画。每轮成功后自动选中第一张新图，失败时保留原图。输入「本轮只聊」可以暂停一轮，点击 **退出连续生图** 可恢复按需生图。

连续生图按实际出图张数计费，需要生图模型支持图片编辑。支持视觉的 OpenAI 对话模型可接收图片，纯文本模型只参考提示词。跨服务组合会将相关文字和图片发送给所选服务商。

模型发现、流式聊天和图片接口按所选连接的地址与协议发起请求。生图优先请求 b64_json 以保存本地副本，也处理临时 URL。停止等待后上游仍有可能执行并收费。失败任务手动重试会复用幂等键，需要切回原连接并保留原 Key。请确认对应服务对幂等键的有效期，过期后先检查用量，避免重复计费。

## 数据和检查

设置的数据管理页支持会话 ZIP、图片 JSON、模型与 API 资产的独立导入导出。会话和图片需要分别备份，才能同时保留对话、图片及其关联。导入 ZIP 会替换当前会话和附件，请先备份。会话 ZIP 与图片 JSON 不保存连接密钥，完整模型配置请使用模型资产备份。临时图片链接可能过期，本地保存失败时请及时下载。清理站点数据或使用无痕模式可能导致数据丢失。

    pnpm type
    pnpm lint
    pnpm test
    pnpm build

安装了 Chrome 和 Python Playwright 后，在本机服务运行期间执行 `python -X utf8 tests/local_gateway_browser.py`，可用本地模拟提供商验证模型目录和流式对话，无需真实密钥。

执行 `pnpm build` 后，可用 Chrome 和 Python Playwright 运行 `python -X utf8 tests/model_assets_browser.py`，验证资产迁移、分页和窄屏布局。测试自行启动静态服务器、隔离浏览器存储，并阻止非预期网络请求。

启动本机服务后，在安装了 Chrome 和 Python Playwright 的环境运行 `python -X utf8 tests/settings_browser.py`。脚本使用隔离的浏览器数据和模拟提供商，检查中英文界面、连接刷新后的保留情况、临时密钥存储及页面布局。详见[验收记录](VERIFICATION.md)。

项目保留 [MIT 许可证](LICENSE)。
