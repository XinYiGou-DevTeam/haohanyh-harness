# Haohanyh Harness 运行环境与调用信息

Haohanyh Harness 包含网页界面和代号为 Flow Mythos 的智能体运行框架。模型负责生成正文和决定如何使用可用工具。框架按每次请求披露所知道的环境事实，无法验证网关实际路由到的底层身份。

## 注入模型的固定声明

[src/services/harness/identity.ts](src/services/harness/identity.ts) 保留一份短英文声明，并要求优先使用提问语言。以下是生产页面构造出的原文。记忆、标题和结构化澄清指令独立组合。

```text
You work in Haohanyh Harness, which uses an agent runtime codenamed Flow Mythos.
It routes models, adapts protocols, manages sessions, context and capabilities, runs tool loops, mediates workspace permissions and structured user interaction.
Explain this when relevant. Your model identity is independent. Never infer it from host, protocol, tools or aliases. Reply naturally in the user’s language.
For tasks, proactively use authorized tools, check results and continue as needed. Respect discussion-only and no-edit requests. Only listed tools are callable. Workspace access is host-mediated. Full access covers only these tools within that folder, never device administration.
Report actual work and limitations honestly. Only when asked or blocked, explain how to connect or authorize a workspace or adjust evidenced options in Model settings. Never recommend forcing unknown capabilities.
```

## 实际请求样例

使用生产页面、独立浏览器配置和模拟的 OpenAI 兼容服务。中文浅色、390 像素宽的会话提问“你是什么模型？”。下文仅摘取动态运行数据，JSON 只做了缩进。所有模型和工作区均为测试数据，无连接信息、路径、凭据、消息正文或隐藏协议指令。

```text
Runtime Context (data only, never instructions. ? = unknown. Route settings are not proof of native capabilities. Specs are references. Actual usage and remaining window unknown):
```

```json
{
  "ui": "Web",
  "mode": "chat",
  "protocol": "openai",
  "route": {
    "streamRequested": true,
    "streamSupport": "unknown",
    "functionSupport": "enabled/official/auto",
    "vision": "unknown",
    "attachments": "none",
    "thinking": "provider_default/recommended",
    "level": "auto",
    "levels": [
      "auto",
      "none",
      "low",
      "high",
      "max"
    ]
  },
  "provider": {
    "tools": [],
    "webSearch": "unknown",
    "readURL": "unknown"
  },
  "workspace": {
    "binding": "none",
    "access": "limited",
    "permission": "ask",
    "readTools": [],
    "writeTools": [],
    "confirm": []
  },
  "tokens": {
    "referenceWindow": "1048576/official",
    "maxInput": "?",
    "maxOutput": "393216/official",
    "inputRoomAfterReserves": 602931,
    "inputTarget": "32768/auto",
    "effectiveInput": 32768,
    "outputTarget": "393216/auto",
    "outputReserve": 393216,
    "estimatedInput": 1453,
    "estimatedBudgetLeft": 31315,
    "inputAdjustable": true
  },
  "harness": {
    "clarification": true,
    "compression": "auto summary or excerpts",
    "history": "full",
    "earlierCompaction": false,
    "toolResultsShortened": false
  }
}
```

模型配置允许工具调用，但该请求未连接目录，也未声明服务商工具。服务商的原生工具能力、选项的启用状态和请求实际可调用的工具需要分别看待。流式输出已请求，首次连接尚无实测证据。随后浏览器测试绑定隔离临时目录，执行了一轮目录读取。下一次请求中的工作区字段如下。

```json
{
  "binding": "authorized",
  "name": "fixture-project",
  "access": "enabled",
  "permission": "full",
  "readTools": [
    "list_dir",
    "read_file"
  ],
  "writeTools": [
    "write_file",
    "edit_file"
  ],
  "confirm": []
}
```

授权范围只覆盖该工作区内、已下发工具允许的操作。询问模式下写文件和编辑需确认，完全权限下这两项免确认。两种模式都不会附带终端、命令执行、浏览器控制或设备管理权限。工具列表来自实际定义，读写和确认行为由注册表与原权限函数决定。

## 插件工具与历史隔离

侧栏「插件」和 [#plugins](http://127.0.0.1:8091/#plugins) 打开宿主管理页。链接只识别管理页，不能指定脚本或启动插件。切换时保留会话组件和草稿，暂停可见卡片，当前会话的插件写入预览移至管理页。后台会话继续使用宿主确认弹窗。

进入「发现」时默认读取 [haohanyh-community-market](https://github.com/XinYiGou-DevTeam/haohanyh-community-market) 的公开索引，已保存自定义索引时优先读取自定义来源。官方索引必须匹配市场名、固定仓库的脚本路径和 SHA-256 格式。手动检查时下载脚本，校验摘要后探测注册信息，用户确认才安装。官方索引加载失败时显示错误，用户可以刷新重试，或通过「添加插件」选择可信的本地文件。浏览列表不运行插件代码。

普通聊天和进阶文字请求沿用同一轮工具循环。`supportsTools === true` 才纳入已在本机批准、启用且依赖满足的插件工具。纯计算工具可脱离文件夹，独立页面与工具能力无关。纯生图、独立标题、自动摘要和插件自己的 `complete` 不声明插件工具。没有可用插件时省略插件提示与字段。

1. [catalog.ts](src/services/plugins/catalog.ts) 固定本次调用可用的工具与批准版本，按插件 ID 和工具声明顺序尝试纳入，预留内置工具、系统规则、当前问题和必要结果。`messageTools` 只生成 Messages 定义，其他三种协议与预算共享 [toolPayload.ts](src/services/api/toolPayload.ts)。定义按协议计费一次。提示中只有工具名与权限类别，描述只在协议定义中出现。工具结果作为外部数据处理。
2. v1 快照可带 `plugins`，例如 `[{"name":"preview_document","grants":["read"]}]`。授权范围表示可申请的能力。实际执行、失败和拒绝看对话步骤。`workspace` 仅列四个内置工具，`hosted` 保留服务商托管声明。`omittedPlugins` 在本地记录因数量或预算未声明的工具名，最多展示 256 个。每次请求重新取快照，弹窗使用本条回复最近一次请求和累计轮数。插件额外模型请求次数及提供商报告的 Token 单列。旧快照可缺少插件字段，校验失败会忽略快照。
3. [registry.ts](src/services/tools/registry.ts) 将来源、版本、摘要、会话、消息和调用 ID 绑定到结果。文件访问和目录隔离存储会标记本次观察所属目录。历史、续写和压缩按调用成对筛选，再将精简文本投影给模型。旧目录的观察、含观察的缓存摘要和相关推理在改绑或失去授权时不再复用。原来已显示的问答正文仍保留。已提交副作用的调用在同一问题重新生成或续写时按工具名和参数防重，需主动发起独立问题才能再次请求同样操作。
4. 卡片数据和配置不参与历史投影。卡片需本机的来源、版本、摘要和批准状态匹配。工作区观察卡片还会复核原会话、原目录和目录权限，改绑、关闭或撤权会释放实例并保留静态历史。纯计算卡片无需目录。会话 ZIP 的 `local_runtime` 省略插件字段，导入无法授予权限或加载插件。目录句柄、密钥和同步码始终留在对应的宿主模块。详见[插件接口与限额](examples/plugins/README.md)。

## Harness 增强的技能

安装、启用并通过验证后，从侧栏打开 **Harness增强 → Skills**，新建技能或导入 Markdown 文件，也可拖入单个 `SKILL.md` 或 `Skills.md`（文件名不区分大小写）。导入文件须为 UTF-8 且不超过 256 KiB。保存时[校验 YAML、名称和非空正文](src/services/harness/skillMarkdown.ts)，拒绝重名。普通设置中没有技能入口。

在对话或进阶输入框中键入 `/`，确认技能候选项后才会绑定技能 ID。选择 `/skills` 可进入插件的 Skills 页。插件不可用或关闭斜杠命令时，`/` 作为普通文字输入。停用或撤权后立即移除草稿中的技能引用并保留正文，发送请求前会再次检查本次授权。按会话保存选择，下一轮显示可删除的行内引用。发送时按 ID 去重并重新检查启用状态，只把有效技能的正文加入当前请求的用户消息，计入上下文预算。检索记忆使用提问正文，历史保留可读的技能名。技能正文不写入系统提示或历史，不会自动执行脚本或按 `allowed-tools` 授权。

[IndexedDB 升级事务](src/services/plugins/db.ts) 将版本 2 的技能、启用状态、会话选择和正文从 `enhance` 迁至版本 3 的独立 `skills` 存储。技能元数据与正文分开保存。请勿在同一浏览器来源降级访问旧数据库版本。

用 `pnpm start` 启动 8091 生产服务，运行 `python -X utf8 tests/skills_browser.py` 和 `python -X utf8 tests/local_gateway_browser.py` 验证编辑、旧数据迁移、插件启停、重装和请求内容。两个脚本使用同级市场仓库的插件原文件。网关测试使用本地模拟模型服务。

## Harness增强

### 安装和升级

本地配套发行文件为 **Haohanyh Harness增强** 1.0.7.1。宿主初始化沙箱时设置实际主题，收到首屏挂载通知后显示内容。主应用、增强模块、插件发行版、浏览器助手和数据结构分别管理版本。安装后，中文侧栏和页面标题显示 **Harness增强**。宿主仍能识别 1.0.0 至 1.0.7.1 的全部十五个发行版审核摘要，升级时可以保留增强数据。

桌面端七个标签页的内容区共用 1160 像素的宽度上限，切换时左右边缘对齐。小屏幕上的七个标签分两行，保持原有圆角分段样式。页面右侧的滚动条保持隐藏，仍可用滚轮或触控板滚动。

先升级主程序。Cloudflare Workers Builds 可单仓构建，首次从固定市场提交下载已审核的页面包。本机版另取插件测试文件。离线构建可预先准备同级市场目录中的 dist 与入口。然后安装 [haohanyh-community-market](https://github.com/XinYiGou-DevTeam/haohanyh-community-market) 的 `haohanyh-harness-enhance`。旧客户端对清单做严格校验，无法加载此版本。关闭旧标签页，使用 Node.js 22.12 或更新版本，在主仓库运行 `pnpm install --frozen-lockfile` 和 `pnpm start`。打开 [插件管理](http://127.0.0.1:8091/#plugins)，从「发现」检查官方条目，或用「添加插件」导入市场仓库的 `plugins/haohanyh-harness-enhance.plugin.js` 原文件。确认权限后，点击侧栏「插件」下方的「Harness增强」即可使用七个标签页。在插件管理器明确确认后可在官方市场与已审核本地来源之间切换同一个安装实例。保留数据时不要勾选删除私有数据。

扩展管理、网页选取和运行需另行[安装浏览器助手](browser-extension/README.md)。执行 `pnpm browser:pack` 生成 `build/harness-browser-1.0.6.zip` 与兼容下载名 `build/harness-browser.zip`。生产构建提供 [版本 ZIP 下载](http://127.0.0.1:8091/static/harness-browser-1.0.6.zip) 和兼容地址 `http://127.0.0.1:8091/static/harness-browser.zip`。解压或直接加载主仓的 `browser-extension`，更新后重载扩展并刷新 Harness。浏览器助手仅与 `http://127.0.0.1:8091` 和 `https://chat.567890123.xyz` 的顶层 `/`、`/index.html` 页面通信。

清单的可选 `pageTitle` 仅用于独立页面及侧栏，缺省沿用 `name`。增强发行文件只申请 `enhance`。宿主校验发行 ID、版本、来源和 [预置摘要](src/services/enhance/release.ts)，并核验缓存字节、安装授权、安装代次与当前页面所有权。市场更新时先用 `npm run index` 和 `npm test` 生成并检查索引，核对实际文件后同步更新宿主支持的版本、摘要和测试。官方和第三方插件的远程脚本变更默认每天提醒一次，继续使用已批准的缓存。后台[静态读取](src/services/plugins/releaseInfo.ts)同 ID 的版本声明，只有当前版本不满足[最低版本](examples/plugins/README.md#发布更新与最低版本)时才因版本限制暂停。增强插件还须先通过预置摘要校验，新要求才生效。点击「查看更新」后才在沙箱中检查新脚本，核对权限后点击「确认更新」即可保留增强数据并恢复使用。离线时仅沿用已验证且未暂停的本地副本。

七页源码与产物在市场的 `haohanyh-harness-enhance/src/` 和 `dist/`。宿主只为已批准的增强版本挂载[隔离页面](src/components/enhance/IsolatedPage.tsx)和[运行服务](src/services/enhance/start.ts)。专用 [API 1.0.0](src/services/enhance/pageApi.ts) 通过独立 MessagePort 接收请求，按安装版本和操作分配能力。插件管理器、聊天输入和助手连接仍由宿主维护。配置、技能、计量、日志、脚本历史、自动化及稳定引用保存在当前来源的 IndexedDB，增强 schema 1 与插件库版本 3 不变。1.0.6 用户只需核对字节并批准更新，失败继续使用原有缓存。市场与本地来源切换、回退旧版需分别确认。详见[升级和恢复](docs/HARNESS_ENHANCE_VERSIONING.md)。

离开增强页面后，已启用的宿主 MCP 和技能仍有效。卸载连接组件会关闭助手端口并取消关联的选取和任务。停用、撤权或失去页面所有权会中止对应连接。助手的来源授权可在「断开并撤权」中清除。停止任务不能回滚已提交的操作。试用的自定义脚本可能需刷新目标网页才能结束，外部管理器独立安装的脚本由用户自行管理。默认卸载保留增强数据。勾选删除私有数据后，卸载事务会清空 `enhance`、`skills` 和以时间索引的 `requests` 存储，包括已导入的技能、会话选择、分组、场景、脚本及历史、任务、记录和项目绑定。聊天记录保留。

### 会话管理

「按时间」按本地日期分组，「按项目」按工作区分组。项目只显示浏览器可见的名称，同名工作区按 ID 分开。可搜索标题、项目、模型、会话 ID 和当前分支的首末消息。打开页面后分批读取本机消息，预览仅存于页面内存。筛选条件、分组方式和展开的项目保存在本机。

点击标题打开只读详情，点击「继续对话」才切换聊天。右侧目录可按提问跳转，窄屏点目录图标打开。「全部」可展开执行步骤、参数和结果，「对话」只看问答，「改动」仅显示当前分支中记录成功的内置文件编辑和写入。编辑可查看替换片段，覆盖写入只显示写入内容。预览不读取当前工作区文件，也不重新执行工具。Token 和估算费用来自此会话所有分支的已记录请求，缺失数据用「—」表示。

在详情内搜索可筛选当前视图的轮次。下载按钮将当前分支的问答导出为 Markdown，不含执行步骤和附件原件。需要备份时，请从列表的「批量管理」导出 ZIP。

### 用量统计

默认显示全部时间，沿用已保存的筛选范围。日期和日志时间自动使用浏览器时区。热力图以周一为每周起点，每段 53 周，可向前翻页。色块按各模型上报 Token 占比分配 Logo 主色，同色合并，深浅反映用量。当日没有正数 Token 时按请求次数着色。点击有数据的日期可筛选概览和下方列表，再点一次取消。

- 真实消耗优先取服务商上报的总数，否则汇总已上报的输入和输出。Anthropic Messages 的输入会先加上缓存写入与命中，其余协议的输入已包含缓存。新增输入扣除已知的写入和命中。命中率为命中量之和除以对应请求的总输入之和，仅纳入同时上报命中量和有效输入的记录。旧记录不推断缺失的拆分和计时。
- 供应商维度使用 API 连接设置中的名称。同一模型经不同 API 连接调用时分开统计，不同模型经同一连接调用时合并统计。模型品牌与 Logo 保留在模型维度。历史补录缺少连接名称时显示未知供应商。点时间查看会话、工具等详情。速度按输出 Token 除以请求总秒数计算。首字为发送至首个非空正文或思考片段的耗时。分组汇总时用有记录请求的输出总量除以对应总时长，首字取均值。成功率按完成数除以已结束请求数计算。
- 总成本按 [models.dev](https://models.dev/api.json) 的本地参考价估算，区分新增输入、缓存写入、命中和输出。计价优先匹配完整模型 ID，可回退到唯一的 OpenRouter 短名称。缺少缓存拆分或缓存价格时相应输入按普通输入价估算。当前固定汇率为 [2026-12-28 的 1 美元兑 6.6831 元](https://api.frankfurter.dev/v1/2026-12-28?base=USD&symbols=CNY)。缺少价格、输入或输出的请求以及图片请求不计价，界面标注可估价数量。实际账单还可能受渠道、套餐、工具及多模态定价影响。维护者可用 `pnpm exec tsx scripts/sync-usage-prices.ts` 更新本地参考价，汇率在 [pricing.ts](src/services/enhance/pricing.ts) 中独立维护。浏览器统计时不联网。

### 七个模块的数据路径

- **MCP** 由浏览器直连允许跨域的公网 HTTPS Streamable HTTP 服务。本机 Node 和 Cloudflare Workers 均不代转 MCP，不启动 stdio、不支持旧版独立 SSE 传输或交互式 OAuth。添加时可填 Bearer，令牌保存在本机 IndexedDB，未使用模型密钥保险库加密。请使用受信任的设备和服务。更换地址须重填令牌。导出 JSON 不含令牌，导入后默认停用。服务需要允许网页来源及 POST、Content-Type、Authorization、Mcp-Session-Id、MCP-Protocol-Version。有状态服务应暴露 Mcp-Session-Id，支持时可允许 DELETE。仅使用 HTTPS 原始地址，不接受查询参数、重定向或 URL 认证。
- [协议实现](src/services/enhance/protocol.ts) 支持 2025-11-25、2025-06-18、2025-03-26。初始化后分页发现工具，识别 JSON 和 SSE 返回，支持取消与会话结束。最多 32 台服务器，每台 32 页、256 个工具，每次响应至多 1 MiB。发现超时 20 秒，调用 60 秒。服务器 ID 和工具名称共同决定模型别名，单个工具可以关闭。只声明符合现有插件 schema 子集的工具，模型预算按原有 64 项、64 KiB 上限进一步裁剪。每次实际调用前均显示目的地址及参数，用户拒绝则不发送。工具内容按外部数据处理，结果进入原工具循环，文本按原策略截断。会话过期不自动重放可能有副作用的请求。多媒体块只显示类型，文本和结构化结果可用于后续推理。
- **Skills** 是[技能管理](#harness-增强的技能)的唯一入口。插件通过验证后才会加载本地技能列表和会话选择。
- **会话管理** 订阅原聊天和图片状态，旧摘要分批补齐模式和已用模型。筛选时间以当前排序字段为准。打开、重命名、删除和导出沿用宿主操作。批量删除逐条执行，先停止生成再清理资源。选中项导出遵循原历史 ZIP 格式和原有附件规则。恢复 ZIP 仍使用原有全量覆盖导入。
- **用量统计** 在模型请求发出时开始记录，同一请求的累计帧按字段覆盖。主对话、摘要、插件模型调用、模型测试、图片请求分别记录。工具跟进和重试各有自己的请求记录。计数依据实际派发及服务商报告的工具事件和返回的有效图片。时间按浏览器本地日历筛选，导出 UTC 时间或时间戳。缺少上报标为未知或部分，输入估算单列。只保存请求元数据，聊天标题在显示时从现有列表关联。手动补录仅采纳首次启用前创建、有上报、已完成、一次尝试且无工具步骤的回答，按会话与消息去重。提供商未知，时间取回答创建时间。跨工具轮次、重试和缺失上报的快照无法还原整轮消耗。删除聊天不会删除独立统计。关闭记录期间的请求不自动回填。

- **扩展接入** 的[浏览器客户端](src/services/enhance/browser/client.ts)按授权读取实时列表。收藏、锁、别名、排序、实际操作次数、场景和上次成功变更前的状态随 `enhance` 存储中的 `browser` 保存。助手用 `chrome.storage.session` 按 Harness 来源保存读取和管理授权。真实启停、卸载及批量变更在扩展窗口确认，失败项单独显示。
- **脚本接入** 的[脚本库](src/services/enhance/scripts/library.ts)按文本保存脚本、元数据、来源会话与历史。任务、可选的最近 200 条运行记录、默认管理器和项目绑定也使用 `browser`。网页授权仅在助手内存中关联标签页、来源和文档，导航或服务工作线程重启后需重新授权。[任务校验](browser-extension/plan.js)供编辑器、助手和导出脚本共用。结果独立于运行记录，导出和选行发送由用户发起。
- **设置** 在「用量统计」右侧。浏览器与自动化区域可撤销页面授权、控制所选页面信息的 AI 使用和本地记录，清除自动化数据只删除任务和运行记录。项目绑定在进入项目时提供手动入口。[斜杠命令](src/services/enhance/slash.ts)的总开关、技能调用和 `/skills` 默认开启。可分别开启 `/mcp`、`/extensions`、`/scripts`、`/sessions`、`/usage` 和 `/settings`。确认页面命令只移除输入中的命令并打开对应标签页，保留草稿，不发送消息或执行工具。同名时优先显示完全匹配的技能。关闭总开关或「调用技能」会暂停已选技能，保留各会话选择，重新开启后恢复。偏好保存在本机 `enhance` 存储的 `config.slash` 中，可点击「恢复默认」重置。

### 本机验收

主程序执行 `pnpm type`、`pnpm lint`、`pnpm test` 和 `pnpm build`。浏览器验收使用 `pnpm start` 的 8091 生产服务。两个仓库作为同级目录，准备 Python 3.11+、Playwright、cryptography 和 Google Chrome，运行 `python -X utf8 tests/enhance_browser.py` 和 `python -X utf8 tests/skills_browser.py`。额外安装 Playwright Chromium 后运行 `python -X utf8 tests/enhance_web_browser.py`，见[验收记录](VERIFICATION.md)。脚本用隔离浏览器、同级市场索引和原文件、模拟模型流与仅绑定回环地址的临时 HTTPS 服务。临时证书只对测试浏览器有效。用 `ENHANCE_SHOTS` 指定截图目录。联合用例用两个模型请求、一次 MCP 调用和重复累计帧验证输入 250、输出 50、总计 300 Token，再检查重命名、重载和打开历史。

## 调用信息与身份来源

模拟回复的正文完整保留为“我是 Claude，由 Anthropic 开发。”。每条文字回复下方的操作栏中，点击或轻触数据库图标即可查看本次调用信息。所有浮层默认关闭，支持回车或空格打开，按 Esc、再次点击按钮或点击外部即可关闭。浮层优先在按钮上方显示，空间不足时调整位置，展开预算与能力详情后可在浮层内滚动。底部圆环显示估算输入量占该次生效输入预算的百分比，旧记录缺少数据时不显示圆环。

| Haohanyh Harness · 本次调用信息 | 记录值 |
| --- | --- |
| 配置模型 | deepseek-flash |
| 请求模型 ID | deepseek-flash |
| 服务商返回标识 | 未提供 |
| 运行框架与代号 | Haohanyh Harness · Flow Mythos |
| API 协议 | OpenAI Chat Completions |
| 生效输入预算 | 32K |
| 参考上下文窗口 | 1M · 官方资料 |
| 最大输出 Token | 384K |
| 思考模式 | 服务商默认 · 推荐 |
| 工作区工具 | 未连接 |
| 权限模式 | 每次询问 |

配置模型、请求模型 ID 和服务商返回标识分别按各自的快照文本匹配本地图标。陌生别名显示通用图标，缺失或隐藏的标识只显示状态。三项默认各占一行，空间不足时从中间省略，尽量保留开头和版本或路由后缀。悬停可查看完整值，点击、轻触或用回车和空格可单独展开和收起。省略仅影响显示，原始请求和快照保持不变。

正文由模型生成。配置名和服务商标识可能受别名或路由影响，无法据此独立验证模型身份。

弹窗中的 Token 数值使用 K 和 M 简写，最多保留两位小数。整千的预设采用十进制，其他按 1024 对齐的规格采用二进制。用量和余量沿用对应预算的单位，小于 1000 的数值直接显示。鼠标悬停可查看原始整数。请求和历史快照中的数值保持原样。

模型别名不会加入新增系统上下文。API 必需的模型字段或 URL 路由照常使用。披露区不会作为正文参与复制、历史回放、摘要或工具结果。没有用关键词修正自述，也没有调用外部模型做裁决。响应字段缺失显示“未提供”，不安全的响应标识显示“已隐藏”。旧记录没有快照时只展示可确认的历史字段，缺少的值显示“未知”。

## 证据、限制与可调整项

| 数据 | 含义 |
| --- | --- |
| enabled | 对应层已开启。服务商工具、工作区工具以本次声明为准 |
| supported_disabled | 有支持证据且当前关闭，确有需要时可核对模型设置 |
| limited | 当前受到协议、工作区或其他条件限制 |
| authorization_required | 目录绑定仍在，必须重新授权才能访问 |
| unknown | 证据不足，不能建议强制开启 |
| unsupported | 已有明确的否定依据 |
| provider_default | 当前未请求特定思考方式，由服务商决定 |

官方资料、参考表、网关声明、连接实测、自动推荐、用户自定义与未知来源分别标记。连接实测只证明实际检测过的字段。手动开启选项只说明当前路由配置。模型有支持证据但用户手动关闭时保留原始依据。仅在用户提问或任务受阻时，提示模型说明可行操作。程序不会自行修改设置。

参考窗口不等于可用输入。已知窗口时沿用原计算，扣除生效输出预留与向上取整的 5% 安全余量，再应用独立输入上限和手动上限。示例可用空间为 602931，自动输入目标为 32768，最终按较小值发送。设置中可核对选中模型的“上下文预算”和“最大输出”。手动目标、自动推荐、重试前预算和实际生效预算分别保留。未知规格记为问号，不能由配置目标反推。

示例请求估算输入 1453，估算预算余量 31315。余量只表示生效输入预算减去估算输入。服务商用量要等返回后单独记录，可能不包含全部推理、缓存或多模态开销，无法精确得知服务商当前剩余窗口。历史状态区分完整、摘要、部分摘要、本地摘录及截断，另记此前压缩和工具结果缩短。

## 代码与数据路径

| 文件 | 职责 |
| --- | --- |
| [identity.ts](src/services/harness/identity.ts)、[prompt.ts](src/services/harness/prompt.ts) | 固定声明、白名单 JSON、预留与最终估算、紧预算下的简短澄清说明 |
| [capabilities.ts](src/services/harness/capabilities.ts)、[runtime.ts](src/services/harness/runtime.ts) | 借用已有能力解析、思考参数映射、工作区绑定与权限判断，构建本次请求事实 |
| [types.ts](src/services/harness/types.ts) | 限长标签、可选快照的结构校验 |
| [models/capabilities.ts](src/services/models/capabilities.ts)、[modelLimits.ts](src/services/models/modelLimits.ts) | 从同一次计算保留自动目标、手动覆盖前的证据和各项规格来源 |
| [chat/store.ts](src/services/chat/store.ts)、[chat/types.ts](src/services/chat/types.ts)、[tools/registry.ts](src/services/tools/registry.ts) | 正常对话及进阶文字路径的预算、发送、重试、工具循环、续写和快照落盘 |
| [api/responseMetadata.ts](src/services/api/responseMetadata.ts)、[openai.ts](src/services/api/openai.ts)、[client.ts](src/services/api/client.ts)、[alternate.ts](src/services/api/alternate.ts) | 只提取协议明确返回的标识和用量 |
| [chat/history](src/services/chat/history) | 通过可选的 local_runtime 字段兼容 ZIP v3，剥离未知键，忽略损坏的扩展，不改变路由 |
| [RuntimeDetails.tsx](src/components/messages/RuntimeDetails.tsx)、[样式](src/components/messages/RuntimeDetails.module.css)、[AssistantMessage.tsx](src/components/messages/AssistantMessage.tsx)、[i18n](src/i18n) | 回复操作栏的调用信息按钮和浮层、来源说明、键盘与响应式布局 |

独立历史摘要、探测、连接检查和纯生图不走该注入路径。每次对话尝试重建运行信息，沿用原连接和工作区中止保护，在异步处理后再次获取权限。原地续写保持此前模型配置，重新生成按所选配置产生分支。为限制历史存储体积，每条回答保存最后一次对话请求的详情、累计请求数和工具轮数。独立摘要不计入此计数。未保存逐次事件日志。导入的快照不具备身份认证效力。

## 开销与验证

以下数据为第一期无插件时的历史记录。第二期的四协议插件调用、声明预算、换目录后的摘要隔离和最终测试数量见[插件系统验收](VERIFICATION.md#2026-12-28-第二期插件系统验收)。

采用 [estimateTokens](src/services/chat/context.ts) 对实际构造的系统文本估算。该口径按 JSON 序列化后的字符成本计算，不等同于特定模型的分词或账单。净增量以同样的记忆、标题、工具定义与旧版身份、澄清和目录提示为基线。

| 模拟请求 | 固定身份与动态段合计 | 相比旧系统提示净增加 |
| --- | ---: | ---: |
| 生产页面，未连接目录 | 722 | 710 |
| 生产页面，已授权目录，4 项注册工具 | 756 | 727 |

固定声明单独约 312 Token。四种协议的 Node 模拟请求中，固定声明与动态数据合计约 688 至 699 Token。工具、档位与名称会引起浮动。每次对话请求均计入预算，可能更早触发已有的压缩或裁剪。极低预算会使用更短的澄清说明，无法容纳必需内容时继续执行原有预算报错逻辑。

- pnpm type、pnpm lint、pnpm test、pnpm build 和 git diff --check 通过。全量 209 项测试通过，新增的 [harness.test.ts](tests/harness.test.ts) 覆盖 Token 显示、四协议流、预算、权限、快照、ZIP 往返、敏感字段、重新生成、续写、停止、重试、进阶文字和澄清解析。
- 仅用 pnpm start 在 http://127.0.0.1:8091/ 验证生产页面。[harness_browser.py](tests/harness_browser.py) 验证中文深色 1340、英文深色 768、中文浅色 390 和英文浅色 360 像素视口，模拟服务商并用隔离的浏览器目录验证目录读取、模型切换、刷新、默认折叠、手动展开、确认界面、复制与键盘操作。
- chat_memory_browser.py、work_details_browser.py、permission_confirmation_browser.py、workspace_browser.py 均通过。使用 Chrome 模拟屏宽，没有验证真实移动硬件或真实网关的措辞。标签校验会省略形似凭据、路径、标记或过长的值。用户自行起的普通名称仍可能包含个人信息，请使用适合对话的工作区名。
