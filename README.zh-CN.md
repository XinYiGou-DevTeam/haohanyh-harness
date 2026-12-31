<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/haohanyh-harness-dark.png">
    <img src="docs/assets/haohanyh-harness.png" alt="Haohanyh Harness" width="336">
  </picture>
</h1>

[English](README.md) | 简体中文 · [插件开发](examples/plugins/README.md) · [提供商指南](MODEL_PROVIDERS.md) · [模型能力](MODEL_CAPABILITIES.md) · [验收记录](VERIFICATION.md)

Haohanyh Harness 基于 [DeepSeek Chat Demo](https://github.com/deepseek-ai/chat-demo) 和 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）开发，支持流式对话、图片生成和对话中按需配图。

插件系统借鉴了 [DSH 的插件开发模式](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/index.zh.md)。开发者用一个 JavaScript 文件就能为智能体注册工具、添加独立页面。模型管理参考了 [Qoder 的自定义模型选择器](https://docs.qoder.com/zh/qoder/model-selector)，提供商切换和配置迁移则受到 [CC Switch](https://github.com/farion1231/cc-switch) 等 Agent 工具的启发。

界面使用 React、TypeScript、Rspack 和 Zustand 构建。会话历史和图片保存在当前浏览器的 IndexedDB。

## 本机启动

安装 Node.js 22.12 或以上版本和 pnpm。Windows 用户可双击 [start.cmd](start.cmd)，首次缺少依赖时脚本会自动安装。看到启动完成提示后保持窗口开启。

本机启动和 Cloudflare Workers Builds 均可只检出主程序。没有本地市场仓库时，首次构建从[固定市场提交](https://github.com/XinYiGou-DevTeam/haohanyh-community-market/commit/c4d2bd2f38b141d44513a9ea6f0660a557392e80)获取两个版本的增强页面包，仅本机版额外包含插件测试文件。下载经过审核后缓存在 `build/enhance/`，每次构建都会复核宿主内置的 SHA-256。离线构建可将配套的 `haohanyh-community-market` 放在同级目录，或通过 `ENHANCE_MARKET` 指定市场根目录。选中的本地目录缺少文件或摘要不符时，构建会停止。

也可以在仓库根目录运行以下命令。首次安装后，每次只需 `pnpm start`。该命令自动构建本机页面并启动同源 API 转发，`pnpm build` 用于单独发布静态版。

    pnpm install --frozen-lockfile
    pnpm start

打开 [本机应用](http://127.0.0.1:8091/)。生产服务固定监听 `127.0.0.1:8091`。仅在需要开发时运行 `pnpm dev`，开发页面使用 `127.0.0.1:8092`。站点数据按来源隔离，包括端口不同的地址。

## 部署到 Cloudflare Workers

[线上应用](https://chat.567890123.xyz/) 由 `flow-mythos` 提供服务。登录有该域名管理权限的 Cloudflare 账号后，在项目根目录执行 `npx wrangler@4.175.0 deploy`。只检查构建和打包时，在命令末尾加 `--dry-run`。更换站点时，先调整 [wrangler.jsonc](wrangler.jsonc) 中的 Worker 名称和域名。

Wrangler 自动运行 `pnpm build`，发布 [worker.js](worker.js) 和 `dist/`。部署版 Cloudflare Worker 会通过同源接口转发所有可信 HTTPS 提供商，无需提供商允许本站 CORS。浏览器随每次请求发送提供商 Key，由 Worker 临时转发，不会写入 Worker 配置或服务器数据库。Worker 只允许应用实际使用的 API 方法和路径。请在新站点添加提供商。本机的 `.env`、会话和密钥不会随部署迁移。

## 配置模型

- 应用默认没有启用的连接或密钥。在 **设置 → 模型与 API → 添加提供商** 选择 **第三方模型提供商**，从预设中选择官方服务或中转站。也可选择 **自定义模型 API**，自行填写 Provider ID、协议和可信的 API 地址。
- 核对地址并输入 API Key 后，应用会自动读取模型目录。点 **获取可用模型** 搜索和勾选，或点 **添加模型** 手填一个或多个完整模型 ID，用换行或逗号分隔。要跳过自动读取，请在输入密钥前点 **添加模型**。两种方式可混用，保存时自动去重。详见[提供商指南](MODEL_PROVIDERS.md)。
- 连接和模型选择会保存在当前浏览器。同一地址可添加多把 Key。密钥默认只保存在内存中，刷新或关闭页面后需重新填写。更换预设或目标地址需要重新输入密钥。
- 也可以在根目录 `.env` 中配置任意数量的本机托管连接。参照 [.env.example](.env.example)，每条使用 `PROVIDER_<ID>_NAME`、`PROVIDER_<ID>_BASE_URL` 和 `PROVIDER_<ID>_API_KEY`，可选填写协议与视觉模型。`<ID>` 使用字母、数字和下划线，例如 `WORK`、`HOME_2`。修改 `.env` 后重启本机服务。不要提交 `.env` 或将其发布到公网。
- 若设备支持 WebAuthn PRF，可在 **设置 → 数据管理 → 浏览器密钥保存** 开启加密保存。默认不限时，同一浏览器、同一地址的标签页共享解锁，关闭最后一个本站标签页、退出浏览器或关机后需重新验证。选 **关闭当前页面** 时，每个标签页独立解锁，刷新也需重新验证。解锁时长从 Passkey 验证成功时算起。调整两项设置立即生效，无需验证。关闭密钥保存需等待 5 秒并确认，随后删除加密副本，已解锁的密钥仅在当前页面内存中临时可用。
- `pnpm start` 和 `pnpm dev` 自动为自定义连接启用 **本机转发**。本机 Node.js 服务随请求转发该连接的密钥，无需提供商支持浏览器跨域访问。Cloudflare 部署版会同源转发所有 HTTPS 提供商的模型目录及 API 调用。其他静态托管 `dist` 的场景使用 **浏览器直连**，提供商需允许 CORS。请勿将本机服务暴露到公网。
- 添加连接时可直接选择 **透明人中转站** 预设，填入 API Key 后使用 **OpenAI Chat Completions** 获取模型目录。本机版通过同源转发，不要求中转站开放浏览器 CORS。操作步骤见[提供商指南](MODEL_PROVIDERS.md)。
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

「对话」和「进阶」先用首条消息的开头或附件名作为临时标题。第一轮成功完成后，如果模型随回复返回了简短标题，应用会自动更新并保存。自动命名不会额外发起请求。后续追问会保留已有标题，生成期间手动重命名也会生效。

每个对话单独记住模型和提供商连接，进阶模式分别记住对话模型和生图模型。在已有对话里切换模型会立即保存，下一轮生效，不影响其他对话或新对话的默认选择。旧对话会从最近的回复恢复模型。原连接或模型不可用时，请在输入框里重新选择。

1. **对话** 支持多轮、流式打字、停止、分支、Markdown、代码、公式和 Mermaid。Enter 发送，Shift + Enter 换行。在系统中启用减少动态效果时跳过打字和模式渐变。
2. **生图** 可设置张数、画幅、质量和格式。输入描述生成图片，附加一张 PNG、JPEG 或 WebP 则通过 multipart 编辑。点击结果查看大图，展开生成信息检查时间、提示词、本地状态及可用请求 ID。可以下载、设为参考图或复用提示词。
3. **进阶** 默认由对话模型按需触发生图，参考当前分支最近一次生成的第一张图片。点击某张图片下的 **继续聊图** 后，每轮正常回复都会调用图片编辑接口。生图模型会收到所选原图，即使对话模型只返回文字也会继续画。每轮成功后自动选中第一张新图，失败时保留原图。输入「本轮只聊」可以暂停一轮，点击 **退出连续生图** 可恢复按需生图。

连续生图按实际出图张数计费，需要生图模型支持图片编辑。支持视觉的 OpenAI 对话模型可接收图片，纯文本模型只参考提示词。跨服务组合会将相关文字和图片发送给所选服务商。

模型发现、流式聊天和图片接口按所选连接的地址与协议发起请求。生图优先请求 b64_json 以保存本地副本，也处理临时 URL。停止等待后上游仍有可能执行并收费。失败任务手动重试会复用幂等键，需要切回原连接并保留原 Key。请确认对应服务对幂等键的有效期，过期后先检查用量，避免重复计费。

## 使用 Harness 增强的技能

安装并启用 **Haohanyh Harness增强** 后，从侧栏打开 **Harness增强 → Skills**，新建技能或导入本地 `SKILL.md`，保存并启用。也可以输入 `/skills` 并选择「管理技能」打开此页。插件未安装、已停用或尚未通过验证时，`/` 只会作为普通文字输入。在对话或进阶模式中输入 `/skill-cre`，按 Enter、Tab 或点击候选项确认，再继续输入，例如 **/skill-creator** 帮我创建一个整理会议纪要的技能。按 Esc 可保留原文并关闭候选列表。

打开 **Harness增强 → 设置**（在「用量统计」右侧）可单独管理斜杠命令。默认开启斜杠命令、调用技能和 `/skills`。可按需开启 `/mcp`、`/extensions`、`/scripts`、`/sessions`、`/usage` 和 `/settings`。选择页面快捷入口会保留草稿并打开对应标签页，不会发送消息。关闭「调用技能」或总开关后，已选技能暂停使用，重新开启即可恢复。

每个会话单独记住选择。发送后，保留的技能会显示在下一轮输入框中。将光标放在加粗引用的右侧，按 Backspace 即可移除。发送时会将所选技能的正文作为用户指令发给模型，请先检查文件内容。

## 工具与插件

从侧栏打开 **插件 → 发现**，或进入[本机插件页](http://127.0.0.1:8091/#plugins)。默认市场 [haohanyh-community-market](https://github.com/XinYiGou-DevTeam/haohanyh-community-market) 提供[插件示例与制作教程](https://github.com/XinYiGou-DevTeam/haohanyh-community-market/blob/main/docs/create.md)和[投稿指南](https://github.com/XinYiGou-DevTeam/haohanyh-community-market/blob/main/CONTRIBUTING.md)。首次试用可选择 **文字统计 → 检查插件**，核对来源、版本、SHA-256、工具和权限，再确认安装。从侧栏打开文字统计，无需模型或目录。模型不能代你安装。

浏览市场只读取[公开索引](https://raw.githubusercontent.com/XinYiGou-DevTeam/haohanyh-community-market/main/index.json)，点击检查才下载脚本。官方索引不可用时会显示[四个离线示例](examples/plugins/README.md)，也可在 **管理来源 → 离线示例** 主动切换。离线示例按本地文件安装，仅保存在本机。**管理来源** 支持加载或清除可信 HTTPS 索引。**添加插件** 支持选择或拖入单个 UTF-8 `.js` 文件，或填写允许跨域读取的 HTTPS 直链。

- **已安装** 中用开关启停插件，展开 **配置** 或 **详情** 可检查更新或卸载。已启用且提供独立页面的插件会列在侧栏「插件」按钮下方。有配置项的插件也可在其运行页打开 **插件设置**。从侧栏进入插件管理页后，可通过浏览器后退、按 Esc 或选择会话回到聊天。只有支持工具调用的对话和进阶文字模型能调用插件工具。纯计算可不选目录。文件操作需要会话绑定且浏览器已授权的目录，完全权限只免除已授权的文件写入确认。插件只可提议填写草稿。
- 检查插件时会在无宿主权限的沙箱内运行注册脚本。插件仍是第三方代码。工具文字、授权的网络请求和模型调用可能传出文件内容，模型请求可能收费。敏感路径过滤无法发现所有秘密。请勿把凭据放进配置、链接或授权目录，授权前先备份。浏览器隔离限制见[开发说明](examples/plugins/README.md)。
- 本机版与托管版各自使用独立的浏览器存储。每次运行前核对缓存。应用启动、恢复联网或跨日返回时，会检查已启用的官方和第三方插件。发现更新时，每个插件每天提醒一次。选择 **稍后再说** 可继续使用当前版本，随时可到 **插件 → 已安装** 点击 **更新**。仅当当前版本不满足[作者声明的最低版本](examples/plugins/README.md#发布更新与最低版本)时，才会因版本限制暂停该插件并另行提醒。离线时仍可使用已核验且符合要求的缓存。点击 **查看更新**，核对来源、版本、摘要和权限后点击 **确认更新**。本地文件需重新选择。更新保留原有启停状态。停用后保留静态历史。文件观察卡片只在原会话绑定且获准使用原目录时动态绘制。卸载删除代码和授权，保留配置，私有数据可选择删除。会话 ZIP 不迁移插件包、私有数据或授权。

### Harness增强

当前 Haohanyh Harness增强为 1.0.7.1。首屏沿用当前界面主题，修复夜间模式下的白闪。宿主按精确 ID、来源、权限集和 SHA-256 核验发行文件，获批旧版只获得对应能力。请先升级主程序，并参阅[版本管理与恢复指南](docs/HARNESS_ENHANCE_VERSIONING.md)。在 **插件 → 发现** 中搜索 **Haohanyh Harness增强**，核对权限后确认安装。离线安装时，可从「添加插件」导入配套市场仓库的 `plugins/haohanyh-harness-enhance.plugin.js` 原文件。安装并启用后，点击侧栏 **Harness增强**，即可打开 MCP、Skills、扩展接入、脚本接入、会话管理、用量统计和设置。

市场在 `haohanyh-harness-enhance/src/` 维护七个标签页。宿主校验整包与内部文件，使用独立来源沙箱和专用消息端口提供 API 1.0.0。从 1.0.7 升级时先更新宿主，再确认插件更新。继续使用原来源的 IndexedDB 版本 3、增强结构 1，保留会话和工作区引用，首次校验通过的页面可离线使用。无需重装或清理缓存。切换来源、兼容降级均需明确确认。

[浏览器助手指南](browser-extension/README.md)介绍 Chrome 和 Edge 安装、按页授权、九个脚本渠道与 AI 审阅。未安装助手或未配置模型也可编辑、导出本地脚本。升级至 1.0.7.1 会保留已有 Skills、会话选择和增强数据。获批的旧插件仅能使用对应版本已审核的宿主能力。浏览器助手单独按 1.0.6 管理。停用或默认卸载会保留这些数据，卸载时勾选删除插件私有数据会一并清除它们。详见[安装与升级说明](RUNTIME_CONTEXT.md#harness增强)及[增强版本管理指南](docs/HARNESS_ENHANCE_VERSIONING.md)。

### 可选的列表同步

在 **同步与列表备份** 可独立导出或预览导入 JSON。仅分享公开可复取的 HTTPS 脚本的 ID、地址、版本、摘要与期望开关。本地文件、回环地址和含查询参数的链接会跳过。新项目和变更版本需在接收端手动检查并授权。同步默认关闭。已有服务时可在一端开启，另一端输入同步码配对。持码即可读写名单，请保密。失败后可点 **立即同步**。停止同步会解除本浏览器配对，清除待发队列及本名单的待确认项，保留已安装插件和独立 JSON 导入项。相同文件同时来自同步和导入时，列表只显示一条，停止同步后仍能从导入项手动检查。换码迁移后其他设备需重新配对，迁移失败可重试。

此仓库尚未绑定线上 KV。部署方可在 Cloudflare 创建专用 Workers KV 命名空间，在 [wrangler.jsonc](wrangler.jsonc) 顶层加入下列字段，将注释位置替换为控制台提供的真实 ID 字符串，并将应用来源改为实际 HTTPS 来源。保留原有 ASSETS、构建与路由配置。无绑定时同步请求返回 503，本地插件与列表文件仍可使用。

```jsonc
"kv_namespaces": [{ "binding": "PLUGIN_SYNC_KV", "id": /* 在此填入带引号的真实命名空间 ID */ }],
"vars": { "PLUGIN_APP_ORIGIN": "https://chat.567890123.xyz" }
```

同步路由 `/_hm/plugin-sync/` 只允许指定应用来源和 `http://127.0.0.1:8091`。构建环境变量 `PLUGIN_SYNC_ORIGIN` 独立于模型连接。本机版默认 `https://chat.567890123.xyz`，托管版默认使用自身 HTTPS 来源。自建可在构建前设置完整 HTTPS 来源（无尾斜杠）或设为 `off` 关闭，变更后重新构建。切换来源不会把原同步码发给新服务。

名单和操作自名单创建起固定保留 180 天。KV 跨地区可见性和旧码撤销可能延迟 60 秒以上。停止同步或换码不会立即删除远端记录。部署后需验证真实绑定、预检、两端操作、限流、到期及撤销传播。详见[验收记录](VERIFICATION.md)。

## 长对话记忆

「对话」模式只使用当前会话所选分支的记录。短对话直接发送有效问答原文。长对话使用记忆时，可展开回复上方的 **对话记忆**，查看本轮实际采用的摘要、部分摘要或原文摘录。原始消息保留在浏览器中，编辑提问或切换回答版本不会混入另一条分支的后续内容。

在 **设置 → 通用设置 → 长对话记忆** 中选择整理方式。

- **自动**（默认）在需要压缩时，使用当前连接和模型整理早期内容，重点保留用户偏好、最新更正、精确数值、路径、已确认的决定和未完成事项。每次生成最多额外发起一次摘要请求，可能产生费用。摘要请求只含文字，可包含附件名称和少量已配对的工具结果，不包含附件原件、思考块或工具定义。摘要失败时尽量保留原文，超出预算则改用本地摘录。
- **仅本地摘录** 在浏览器中按本轮问题和历史更正等信息筛选原文，不调用摘要模型，也不使用已保存的模型摘要。两种设置都会把选中的上下文随正式问题发送到当前提供商。切换连接前，请确认愿意将这些历史内容发送给新提供商。

实现参考 [DeepSeek Harness 的上下文压缩机制](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/packages/compaction/compaction-basic/README.zh.md)。应用结合模型窗口、输入预算、输出预留和系统提示等估算可用空间。估算用量超过有效输入预算的 80% 时，先尝试缩短过长的工具结果，再按完整问答轮次整理早期内容。近期原文的目标预算为 32%，当前提问和续写前缀单独保留。提供商明确报告上下文超限且尚未开始输出时，如有可缩减的历史，应用会缩减后重试一次。

摘要随回复保存在本机，刷新后可复用，后续压缩会合并新增内容。每次追问还会按关键词从摘要覆盖的原文中查找相关片段，在空间允许时附上。例如，追问「账本位置在哪里」时，即使摘要漏掉路径，也有机会从早期提问中找回。切换到更大窗口后，原文能在阈值内放下时会恢复使用原文。会话 ZIP 不包含派生记忆，导入后按需重建。摘要和关键词检索都可能遗漏细节。若当前提问和附件本身已超限，请缩短输入、降低最大输出或改用更大窗口的模型。

## 数据和检查

设置的数据管理页支持会话 ZIP、图片 JSON、模型与 API 资产的独立导入导出。会话和图片需要分别备份，才能同时保留对话、图片及其关联。导入 ZIP 会替换当前会话和附件，请先备份。会话 ZIP 与图片 JSON 不保存连接密钥，完整模型配置请使用模型资产备份。临时图片链接可能过期，本地保存失败时请及时下载。清理站点数据或使用无痕模式可能导致数据丢失。

    pnpm type
    pnpm lint
    pnpm test
    pnpm build

在 8091 服务运行时，用 Chrome 和 Python Playwright 执行 `python -X utf8 tests/chat_memory_browser.py`，可使用模拟接口检查摘要复用、原文回查、停止生成、附件补传和超限重试。

安装了 Chrome 和 Python Playwright 后，在本机服务运行期间执行 `python -X utf8 tests/local_gateway_browser.py`，可用本地模拟提供商验证模型目录和流式对话，无需真实密钥。

执行 `pnpm build` 后，可用 Chrome 和 Python Playwright 运行 `python -X utf8 tests/model_assets_browser.py`，验证资产迁移、分页和窄屏布局。测试自行启动静态服务器、隔离浏览器存储，并阻止非预期网络请求。

启动本机服务后，在安装了 Chrome 和 Python Playwright 的环境运行 `python -X utf8 tests/settings_browser.py`。脚本使用隔离的浏览器数据和模拟提供商，检查中英文界面、连接刷新后的保留情况、临时密钥存储及页面布局。详见[验收记录](VERIFICATION.md)。

## 开源许可与官方服务

项目采用 [MIT 许可证](LICENSE)，允许修改、商用和自行部署。分发时请在所有副本或实质性部分中保留版权及许可声明。详见[开源许可说明](legal/zh-CN/license.md)。

芯异构（福州）信息科技有限公司运营的官方在线服务适用[《用户协议》](legal/zh-CN/terms.md)和[《隐私政策》](legal/zh-CN/privacy.md)。官方服务的使用条件不缩减 MIT 授予的软件权利。独立部署者请根据实际运营主体、转发、日志与存储配置提供自己的说明。

在 **设置 → 服务协议** 可查看中英文文档。构建时会将 `legal/` 下的 Markdown 和根目录 `LICENSE` 生成为 `static/legal/` 下的独立页面。阅读这些页面无需配置模型。

## 致谢

特别感谢 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 和 [DeepSeek Chat Demo](https://github.com/deepseek-ai/chat-demo) 的贡献者，以及 DeepSeek AI 团队（杭州深度求索人工智能基础技术研究有限公司）。也感谢 [Qoder](https://qoder.com/) 和 [CC Switch](https://github.com/farion1231/cc-switch) 团队为模型和提供商管理提供的设计灵感。
