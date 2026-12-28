# Haohanyh Harness 运行环境与调用信息

Haohanyh AI 是用户界面。Haohanyh Harness 是代号为 Flow Mythos 的智能体运行框架。模型负责生成正文和决定如何使用可用工具。框架按每次请求披露所知道的环境事实，无法验证网关实际路由到的底层身份。

## 注入模型的固定声明

[src/services/harness/identity.ts](src/services/harness/identity.ts) 保留一份短英文声明，并要求优先使用提问语言。以下是生产页面构造出的原文。记忆、标题和结构化澄清指令独立组合。

```text
You work in Haohanyh Harness (codename Flow Mythos), the agent runtime behind the user-facing Haohanyh AI app.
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

进入「发现」时默认读取 [haohanyh-community-market](https://github.com/XinYiGou-DevTeam/haohanyh-community-market) 的公开索引，已保存自定义索引时优先读取自定义来源。官方索引必须匹配市场名、固定仓库的脚本路径和 SHA-256 格式。手动检查时下载脚本，校验摘要后探测注册信息，用户确认才安装。官方索引加载失败或用户主动选择「离线示例」时，以本地文件方式检查随应用提供的只读源码。浏览列表不运行插件代码。

普通聊天和进阶文字请求沿用同一轮工具循环。`supportsTools === true` 才纳入已在本机批准、启用且依赖满足的插件工具。纯计算工具可脱离文件夹，独立页面与工具能力无关。纯生图、独立标题、自动摘要和插件自己的 `complete` 不声明插件工具。没有可用插件时省略插件提示与字段。

1. [catalog.ts](src/services/plugins/catalog.ts) 固定本次调用可用的工具与批准版本，按插件 ID 和工具声明顺序尝试纳入，预留内置工具、系统规则、当前问题和必要结果。`messageTools` 只生成 Messages 定义，其他三种协议与预算共享 [toolPayload.ts](src/services/api/toolPayload.ts)。定义按协议计费一次。提示中只有工具名与权限类别，描述只在协议定义中出现。工具结果作为外部数据处理。
2. v1 快照可带 `plugins`，例如 `[{"name":"count_lines","grants":["read"]}]`。授权范围表示可申请的能力。实际执行、失败和拒绝看对话步骤。`workspace` 仅列四个内置工具，`hosted` 保留服务商托管声明。`omittedPlugins` 在本地记录因数量或预算未声明的工具名，最多展示 256 个。每次请求重新取快照，弹窗使用本条回复最近一次请求和累计轮数。插件额外模型请求次数及提供商报告的 Token 单列。旧快照可缺少插件字段，校验失败会忽略快照。
3. [registry.ts](src/services/tools/registry.ts) 将来源、版本、摘要、会话、消息和调用 ID 绑定到结果。文件访问和目录隔离存储会标记本次观察所属目录。历史、续写和压缩按调用成对筛选，再将精简文本投影给模型。旧目录的观察、含观察的缓存摘要和相关推理在改绑或失去授权时不再复用。原来已显示的问答正文仍保留。已提交副作用的调用在同一问题重新生成或续写时按工具名和参数防重，需主动发起独立问题才能再次请求同样操作。
4. 卡片数据和配置不参与历史投影。卡片需本机的来源、版本、摘要和批准状态匹配。工作区观察卡片还会复核原会话、原目录和目录权限，改绑、关闭或撤权会释放实例并保留静态历史。纯计算卡片无需目录。会话 ZIP 的 `local_runtime` 省略插件字段，导入无法授予权限或加载插件。目录句柄、密钥和同步码始终留在对应的宿主模块。详见[插件接口与限额](examples/plugins/README.md)。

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
