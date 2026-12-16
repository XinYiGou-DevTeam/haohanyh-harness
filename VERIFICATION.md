# Haohanyh AI 第二阶段验收报告

## 2026-12-16 提供商配置与刷新复验

- 服务端不再合成透明人连接，也不含该服务的默认上游或 `TMR_*` 读取路径，只加载用户明确配置的 `PROVIDER_<ID>_*`。测试覆盖 4 个不同 ID，并验证没有用户配置时返回空列表、`/_hm/profiles` 不暴露密钥。
- Playwright 使用隔离浏览器和模拟上游验证新增自定义连接。连接与模型目录在刷新后仍存在，未选择长期保存的密钥保留在同一标签页并能继续调用。新开标签页会保留连接并显示“需补填密钥”。模拟凭据未写进 localStorage。
- 8 个浏览器回归覆盖提供商选择、模型资产、模型目录、图片参数、会话模式、输入框模型选择、本机转发和设置。设置界面以中英文分别跑完，原有 8 种视口的边缘对齐仍一致。`pnpm type`、`pnpm lint`、`pnpm test`（108 项）、生产构建和 `git diff --check` 通过。8091 / 8092 已重启并返回 HTTP 200。浏览器回归使用模拟提供商，没有向真实上游发送请求。

下方 2026-12-15 内容保留为上一轮历史记录。

2026-12-15 · Windows · Node.js 24.11.1 · pnpm 10.30.1

**结论**　本阶段工程检查通过，68 项自动化测试全部通过。三份透明人连接均重新取得目录，分别完成一次短对话。中英文、8 个视口、两种按钮状态下，数据管理五行的最右边缘最大差值为 0 CSS px。本次真实验证限于读取目录和流式对话。生图、图片编辑、进阶图文及未接入的厂商协议使用模拟响应回归。

[模型提供商指南](MODEL_PROVIDERS.md) · [能力、厂商资料和预算表](MODEL_CAPABILITIES.md) · [中文版使用说明](README.zh-CN.md)

## 实施内容

1. 在原工作区继续开发，保留原有未提交成果、React、TypeScript、Rspack、Zustand 和 IndexedDB。没有重置仓库、修改本机 `.env` 或提交代码。
2. 设置分为通用、模型与 API、数据管理。模型页将当前对话和生图选择放在顶部，提供商行显示连接状态、刷新、编辑和可展开目录。模型详情单独呈现原生上限、网关上限、有效预算、能力来源、调用状态和按需展开的高级配置。
3. 同地址多 Key 分开管理，连接可用默认模型和自定义别名。测试连接只访问目录。模型短测单独标明可能计费。切换连接不会继承其他连接的测试结果和手动预算。更换托管 Key 后，旧页的修订标识不能继续使用。
4. 对话支持 OpenAI Chat、Responses、Anthropic Messages、Gemini GenerateContent。图片继续使用独立连接的生成和编辑接口。保留聊天分支、停止、重试、素材追问、逐字展示和备份工具。
5. 自动识别覆盖 Claude、GPT、OpenAI o、DeepSeek、Kimi、GLM、MiniMax、Qwen、Gemini、Doubao、Seed 以及其他兼容模型。图片包括 GPT Image、Seedream、Z-Image、NovelAI Diffusion（NAI）、FLUX、Stable Diffusion、DALL·E 和其他兼容别名。中文前缀、渠道后缀、日期和版本参与识别，调用使用原别名。

### 参考实现与区别

阅读了 [DeepSeek Harness 官方仓库](https://github.com/deepseek-ai/deepseek-harness/tree/5cbf6b8d614020bb10f4c1343b0f26c61a40767f)、[模型提供商教程](https://www.runoob.com/deepseek-harness/deepseek-harness-model-providers.html) 和[透明人接入说明](https://image.toumingren.xyz/oho-images/assets/guide.md)。重点包括 `packages/client/ui-settings-models/src/client/` 下的 ModelsSection、ProviderEditor、ModelReasoningEfforts 和 CSS，`packages/llm/llm-pi-ai/src/` 下的 discovery、catalog，`packages/llm/llm-deepseek/src/` 下的 model-info、models、listing、listed-catalog，以及 `packages/api/settings-controller/src/models.ts`。

教程表单展示三种协议，源码的模型发现还处理 Gemini。本项目按 Web 弹窗适配列表、状态、编辑、折叠和保存，加入每个密钥的实时发现和双模型路由。界面沿用 Haohanyh AI 的主题变量和公共按钮。源码独立实现，未复制 Harness 的资源。完整源码路径、许可、协议认证和存储结构见[提供商指南](MODEL_PROVIDERS.md)。

### 能力数据和请求

- 用户保存的参数需满足已知硬限制。网关声明和实际调用记录按连接隔离。精确版本规格来自厂商资料与 Harness 明确记录。家族预算是应用目标。未确认上限显示未知，未知兼容模型默认 32768 / 4096。
- GPT、Claude、Gemini 目标为 65536 / 8192，OpenAI o 为 49152 / 16384，DeepSeek 和 Seed 为 49152 / 6144，GLM 为 49152 / 8192，Kimi 为 98304 / 8192，MiniMax 为 65536 / 12288，Qwen 和 Doubao 为 32768 / 4096。Flash、Mini、Turbo、Lite 降至最多 32768 / 4096。对已知窗口预留输出与 5% 余量，再计入系统指令、文件和素材开销，按完整轮次裁剪历史。当前问题本身过长时会阻止请求。
- 采用 `reasoning_effort`、`reasoning.effort`、`thinking.type`、`thinking.budget_tokens`、`output_config.effort`、`enable_thinking` 和 `generationConfig.thinkingConfig.thinkingBudget` 等协议对应字段。自动模式省略可选思考字段。仅在已确认的协议、主机、目录或手动配置范围内启用。Kimi K3 的历史推理仅回传至相同官方连接和模型。[能力文档](MODEL_CAPABILITIES.md)给出每个家族的参数、来源和实际映射。

### 语音清理和数据兼容

- 删除 `src/services/api/speech.ts`、`src/services/speech/readAloud.ts`、`ReadAloudButton.tsx`、`ReadingBars.tsx` 及样式。保留工作区已有的 `recorder.ts`、`VoiceButton.tsx`、`Spectrum.tsx`、`useVoiceInput.ts` 和相关样式删除结果。
- 移除朗读音色选择、朗读和停止操作、播放动画、专用图标、组件引用、国际化文案、语音类型、状态和 API。核对服务端路由、依赖和输入权限，未发现需保留的语音实现。普通附件类型和 Markdown 支持继续保留。启动时只移除旧的 `chat-demo:tts-voice` 偏好，不清空站点数据。
- 配置键包含提供商、连接、修订、Base URL、协议和模型 ID。旧的地址组合键迁移至对应连接，已有新配置优先，重复迁移不改变结果。同地址旧配置缺乏 Key 归属时优先原选中连接。旧快照无法区分恰好等于原默认值的手动设置，迁移时会让这部分值回到自动。具体判定及复核方式见[迁移说明](MODEL_PROVIDERS.md)。
- 未改动真实用户会话与图片。ZIP、图片 JSON、消息 ID 和图片引用的往返测试使用隔离数据库。请分别备份会话和图片。删除所有对话的确认提示包含图片资产，清空全部还会删除本机应用设置。验收没有执行真实数据删除。

## 真实透明人接口

由本机 Node 代理读取三份已有凭据，分别请求 `GET /v1/models`。三份目录的数据项只有 `id`、`object`、`owned_by`。下表计数是验收时的目录快照，各连接可能有重复 ID，计数不代表逐个调用成功。

| 本机分组 | 目录返回 | 实际对话 ID | 输入预算 / 最大输出 | 实际流式结果 |
| --- | ---: | --- | ---: | --- |
| 破甲专业 | 200，14 项 | deepseek-v4.1-flash-n | 32768 / 4096 | 200，正文非空，收到 [DONE] |
| 正常 GPT | 200，16 项 | gpt-6.2-sol | 65536 / 8192 | 200，正文非空，收到 [DONE] |
| 正常国模 | 200，5 项 | deepseek-v4.1-flash | 32768 / 4096 | 200，正文非空，收到 [DONE] |

通过应用的模型选择、解析、组包和流式读取函数依次切换连接，每次只请求一句简短回复。`POST /v1/chat/completions` 发送 `model`、`messages`、`stream` 和 `max_tokens`，三次均返回 3 个非空白字符，无 HTTP 400。目录未声明推理档位，本次没有为这些别名推测和发送推理字段。未进行计费生图、穷举测试或上下文压力探测。

真实短对话完成后加入了代理修订校验和分块响应过滤。最终版用真实目录复验三份连接，用模拟上游覆盖修订不一致、跨块回显、聊天、Responses、Messages、生成与编辑请求头。没有重复发送付费短对话。

## 工程与回归

| 检查 | 实际结果 |
| --- | --- |
| 重构前基线 | 23 项通过 |
| `pnpm type` | 通过 |
| `pnpm lint` | 132 个文件，0 错误，0 警告 |
| `pnpm test` | 68 项通过，0 失败，0 跳过，0 取消 |
| `pnpm build` | Rspack 生产构建成功 |
| `git diff --check` | 通过 |
| 密钥检查 | `.env` 已忽略且未被 Git 跟踪。三份凭据在内存逐字节比对 350 个文件，其中构建文件 153 个，原值匹配 0 个。范围含 dist、src、server、tests、docs 和项目根目录非密钥文件 |

[协议及模型测试](tests/models.test.ts)涵盖精确与家族识别、中文别名、误匹配、目录限制、错误分类、旧数据重复迁移、手动恢复、无效档位、切换连接、模型短测和语音残留检查。[集成测试](tests/studio.test.ts)、[API 测试](tests/api.test.ts)和[存储测试](tests/storage.test.ts)覆盖分支、停止和重新生成、编辑、流式中断、图片生成与编辑、进阶绘图指令、图片追问、幂等重试、ZIP 和图片 JSON 往返、跨源拒绝以及连接隔离。厂商直连与未接入模型使用模拟响应。

## Computer Use 与浏览器验收

实际打开回环地址的生产页面，检查设置导航、主题、语言、位置、三个透明人目录及模型详情。将 GPT 的上下文预算保存为 50000，刷新后仍为 50000，恢复自动后回到 65536。切换 DeepSeek Flash、Kimi、GLM、GLM Flash，输入和输出预算随模型改变。目录未声明推理字段时不显示强度选择。复查数据页时五个按钮右边缘均为 1071，浏览器错误日志为 0。

[隔离 Chrome 脚本](tests/settings_browser.py)使用中英文两套界面和真实页面。目录通过本机代理读取，对话请求由测试拦截。模拟新建自定义连接可见 3 个模型。具备档位的模型显示自动、低、高，普通模型隐藏该项，开关模型显示自动、关闭、开启。窗口 32000、输出上限 6000 时推荐输入 24400。尝试保存输出 8000 被拦截，改为 2600 并选择高后，捕获的请求含 `max_tokens=2600` 和 `reasoning_effort=high`。两种语言均观测到 26 个不同的回复显示长度，刷新后测试对话恢复。通用页和回复操作区无语音控件，未捕获语音请求、页面异常或控制台错误。

原布局在图片操作、清空和删除行使用不一致的操作容器与边距，状态和隐藏输入可能挤占宽度。改为统一 SettingCell 配合右对齐操作组，说明与状态留在左侧，危险按钮统一样式。去掉导致外层溢出的负边距。桌面按钮最小高度 36，手机 40，组间距 8 CSS px。窄屏换行后仍右对齐。

用 `getBoundingClientRect().right` 测量导入历史、导出历史、图片资产、清空全部和删除所有对话这五行的最后一个按钮。中英文分别测试普通状态及清空图片、清空全部进入二次确认的状态，共 32 组。表中位置以视口左侧为原点，单位为 CSS px。

| 视口 | 五行共同右边缘 | 最大差值 |
| --- | ---: | ---: |
| 1920 × 1080 | 1391 | 0 |
| 1440 × 900 | 1151 | 0 |
| 1280 × 720 | 1071 | 0 |
| 1024 × 768 | 943 | 0 |
| 768 × 1024 | 728 | 0 |
| 390 × 844 | 374 | 0 |
| 375 × 812 | 359 | 0 |
| 360 × 740 | 344 | 0 |

检查了通用、模型列表、详情、高级配置、长别名、长 URL、浅色与深色。未发现超出 1 px 容差的面板横向溢出。另将添加表单压缩到 360 × 430 检查可用空间。移动端使用浏览器模拟，未覆盖实体手机输入法。

### 实际截图

[通用设置](docs/screenshots/general.png) · [模型与 API](docs/screenshots/models.png) · [模型详情](docs/screenshots/details.png) · [深色模式](docs/screenshots/dark.png) · [数据管理](docs/screenshots/data.png) · [手机模型列表](docs/screenshots/mobile.png) · [手机数据管理](docs/screenshots/mobile-data.png) · [模拟强度设置](docs/screenshots/effort.png) · [模拟回复操作区](docs/screenshots/actions.png)

## 已知限制与重新启动

- 第三方别名无法单凭名称证明模型身份或容量。应用没有逐个验证所有模型。估算可能偏离厂商 tokenizer、文件展开及图像计费。协议能力白名单只覆盖已登记的版本与字段，未知网关默认省略可选字段。
- 纯静态部署需要自定义服务支持浏览器 CORS。本机版由 Node.js 转发。选择本地保存时自定义密钥以明文存储。本机服务仅供单用户使用。语音历史设置的清理只涉及一个偏好键。已存的通用附件不受影响。
- 在项目根目录使用 Node.js 22.12 以上与 pnpm。首次安装执行 `pnpm install --frozen-lockfile`。更新后双击 [start.cmd](start.cmd) 或执行 `pnpm start`，等待自动构建完成后打开 [本机应用](http://127.0.0.1:8091/)。开发时使用 `pnpm dev` 和 [开发地址](http://127.0.0.1:8092/)。访问原有数据请使用原来的浏览器、主机与端口，换钥后重启服务并刷新页面。
- 复验 UI 时启动服务，保留三份本机连接，在安装 Chrome 和 Python Playwright 的环境运行 `python -X utf8 tests/settings_browser.py`。如使用其他端口，将 `PORT` 设为相应值。测试截图输出至 `tmp/settings-shots/`。

---

# 第一阶段历史验收记录

以下保留上一阶段的真实生图及对话验证，测试数量和检查范围仅对应当时版本。

2026-12-15 · Windows · Node.js 24.11.1 · pnpm 10.30.1

## 透明人真实请求

本机服务用 .env 的三份凭据分别请求 /v1/models 和 /v1/chat/completions。每次以一条简短的灯塔描写验证流式响应，三条都返回 HTTP 200、可读中文和 [DONE]。下表中的数量表示测试当时该 Key 可见的别名数。

| 分组 | 别名数 | 实测对话模型 | 其他真实调用 |
| --- | ---: | --- | --- |
| 破甲专业 | 14 | deepseek-v4.1-flash-n | 未逐个测试其生图模型 |
| GPT | 16 | gpt-6.2-sol | gpt-image-2.6 文生图、角色生图，gpt-6.2-sol 图片追问 |
| 国模 | 5 | deepseek-v4.1-flash | 角色聊天，生成供 GPT 生图使用的提示词。该组没有发现生图别名 |

## 浏览器复查步骤

1. 在本机应用选择 GPT 对话，告诉模型海边书店叫“潮汐邮局”，要求一句开业标语。下一轮仅要求复述店名，返回“潮汐邮局”。
2. 在同一会话切到生图，要求画日落时的海边书店、白色灯塔与橘猫。返回一张 1024 × 1024 PNG，标准质量。可展开生成信息。
3. 对话连接选择国模，生图连接保留 GPT。进入进阶模式，请原创成年星图师艾琳娜用第一人称打招呼并画出她的二次元立绘。模型返回角色台词及一条绘图指令，界面在同一轮显示第二张 1024 × 1024 PNG。
4. 切到 GPT 视觉对话，追问鞋子与腰间细节并指定不画图。模型回答了深色长靴和星盘装饰，页面仍为两张图。此项验证图片输入与文字返回，未独立评估描述的准确度。
5. 重新打开本机应用，从侧栏进入同一会话。两张图仍能解码，角色图可以打开原图预览，详情显示已保存在本机。选择旧图的“继续聊图”可看到所选缩略图，恢复自动选择后可开启新对话。
6. Computer Use 在 1280 × 720、821 × 901、375 × 740 和 360 × 740 视口检查聊天和设置区域。抽查模型选择、添加连接表单及数据管理，所测控件无横向溢出。手机测试使用浏览器视口模拟，未测试真机软键盘。

## 工程检查

- pnpm type、pnpm lint、pnpm build 均通过。Lint 为 0 错误、0 警告。
- pnpm test 共 23 项通过，使用模拟响应与 fake-indexeddb。包含会话与生图组合流程、绘图指令解析、旧图选择、上下文裁剪、ZIP 消息 ID 往返、图片 JSON 导入导出、401、429、503、流中断、取消、同网关不同 Key 隔离、幂等重试和本机网关跨源拒绝。另验证了在生图模式下重新生成或编辑旧对话时只调用对话接口。
- .env 在 Git 忽略范围内。对 dist、src、server、tests 共 320 个文件逐一比对三份密钥，未检出原值。本机连接列表只返回名称和标识。

## 范围

实际调用会消耗平台额度。没有对所有别名逐个发送计费请求。multipart 编辑用模拟接口验证，未进行真实计费编辑。自定义服务的跨域支持、非默认模型的视觉能力和画幅参数由各服务商决定。进阶模式依赖模型遵循指令，单轮最多触发一次生图请求，一次可按图片参数生成多张。当前界面支持一张参考图，同时只运行一个生图任务。新增控件以中文为主。
