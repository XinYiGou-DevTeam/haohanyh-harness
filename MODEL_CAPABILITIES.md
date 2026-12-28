# 模型能力、预算与协议

资料核对日期为 2026-12-16。应用按模型 ID 查询随版本发布的本地规格表。实际账号或线路可能另有限制。参见[连接管理](MODEL_PROVIDERS.md)、[真实与模拟验收](VERIFICATION.md)。

## 识别与来源

- [registry.ts](src/services/models/registry.ts) 保存通用协议选项、家族匹配规则、精确版本、原生参数和已知协议。ID、显示名、所属方或连接名按顺序参与家族识别，使用 NFKC、大小写归一和边界正则。生图规则优先，避免把 GPT Image 当作 GPT 对话。日期、Preview、Latest、渠道、中文说明等后缀允许识别家族，只有注册过的精确 ID 才有原生容量记录。Gemini 的 `models/` 前缀在拼接路径时只保留一次。
- [detection.ts](src/services/models/detection.ts) 读取连接的模型 ID、显示名、所属方、类型、模态、协议和思考档位。在线目录中的窗口、输入上限和输出上限不会写入新缓存。为兼容文件导入导出保留的长度字段和老缓存中的长度字段都不参与预算计算。
- [modelLimits.ts](src/services/models/modelLimits.ts) 按字段优先使用已核对的型号规格，再查[随包参考表](src/services/models/modelLimits.generated.ts)。匹配完整 ID、公开权重 ID 和无歧义短名。仅本机托管路径识别约定的 `-n` 后缀。路由变体如 `:batch`、`:free` 只匹配完整 ID。匹配不会改写请求中的模型名或授予可选协议能力。
- [capabilities.ts](src/services/models/capabilities.ts) 逐项合并。用户显式值在硬限制内优先。网关声明和当前连接实测为连接级证据。原生版本的容量作为参考上限。启用原生可选字段还需主机名与协议一致。网关声明禁用时不允许手动强开。未知模型有兼容预算，未确认的能力保持未知。网关或官方给定档位时，手动值只能在允许集合中选择。
- **实测** 指当前连接最近一次成功的流式调用或登记的特定能力。能力按连接和模型保存，同名模型不会把实测结果转给其他连接。**官方资料** 说明注册版本的原生规格。**网关声明** 表示目录的具体字段。**自动推荐** 是本应用的目标预算。**用户自定义** 显示用户保存值和当前有效值。**未知** 表示没有足够证据。
- [reasoning.ts](src/services/models/reasoning.ts) 校验输出、思考预算和协议值，交由 [Chat](src/services/api/openai.ts)、[Responses 和 Gemini](src/services/api/alternate.ts)、[Messages](src/services/api/client.ts) 适配器发出。切换连接或模型时重新计算。无法确认的字段不会自动开启。手动声明未知网关能力前应核对实际文档。

## 本地规格表的维护

启动应用、刷新连接、切换模型和普通构建都使用本地文件。维护者可运行 `pnpm sync:model-limits` 更新快照，检查变更并运行测试后重新构建。[同步脚本](scripts/sync-model-limits.ts) 只访问公开资料，不读取用户的连接、密钥或聊天记录。已核对的规格和默认预算单独存放，同步时保留。

- [OpenRouter](https://openrouter.ai/models) 的[公开目录](https://openrouter.ai/api/v1/models) 提供模型窗口和部分输出上限。采用模型级窗口，保留独立的路由条目。[硅基流动](https://www.siliconflow.cn/models) 的对话目录提供窗口和部分目标 ID，缺少输出时优先用同型号匹配的 OpenRouter 记录，再补充其他参考值。
- [Models.dev](https://models.dev/) 用来补全相同 ID 的独立输入或输出限制。输入需与同一窗口对应。输出缺失或恰等于窗口的 90% 时，才用其更具体的较小值。不会把重复的窗口长度当成独立输出上限。
- 运行 `pnpm sync:model-tools` 可单独更新[工具调用推荐表](src/services/models/recentToolModels.generated.ts)。[同步脚本](scripts/sync-model-tools.ts) 从 [Models.dev 公开目录](https://models.dev/api.json) 的 23 个提供商目录中，选取 2025 年起发布、仅输出文本且明确标记 `tool_call=true` 的模型。2026-12-28 的快照按 ID 去重后共 371 条。普通构建、启动和切换模型都不需要访问这个目录。
- 本次 OpenRouter 473 条中 470 条有输出规格或参考值，硅基流动 54 个对话模型中 35 个有输出规格或参考值。另 22 条使用逐项准备的可编辑默认预算，详情页会显示“默认预算”。例如 [Qwen3-8B](https://huggingface.co/Qwen/Qwen3-8B)、[DeepSeek-R1](https://huggingface.co/deepseek-ai/DeepSeek-R1)、[GLM-Z1](https://huggingface.co/THUDM/GLM-Z1-9B-0414) 的使用建议、评测或示例作为起点。它们无法证明线路的最大输出。没有单独输入限制时按窗口计算可用空间。

## 应用目标值

输入预算指本轮允许历史、系统消息、素材和问题使用的估算 Token。自动输入保留以下家族预算，并受可用输入空间限制。最大输出是本次请求发送的生成上限。自动输出依次采用本地型号上限、型号默认预算、家族预算。只有最后一种受窗口三分之一限制。所有输出最多占已知窗口的 90%。

| 识别家族 | 输入预算 | 最大输出 | 原生推理适配示例 |
| --- | ---: | ---: | --- |
| Claude | 65536 | 8192 | 4.5 预算，4.6 等使用 Adaptive |
| OpenAI GPT | 65536 | 8192 | 按精确版本选择 effort 或省略 |
| OpenAI o1 / o3 / o4 | 49152 | 16384 | 为推理保留较多输出 |
| DeepSeek | 49152 | 6144 | 已登记版本支持开关和档位 |
| Moonshot Kimi | 98304 | 8192 | K3 / K3.1 Pro 始终思考 |
| 智谱 GLM | 49152 | 8192 | 版本决定开关、档位或自动 |
| MiniMax | 65536 | 12288 | 已登记 M4 等支持五档 |
| Qwen / QwQ | 32768 | 4096 | 已登记混合模型支持开关 |
| Google Gemini | 65536 | 8192 | 2.5 Flash 使用预算 |
| Doubao | 32768 | 4096 | 待网关声明 |
| Seed | 49152 | 6144 | 待网关声明 |
| 未知兼容模型 | 32768 | 4096 | 默认省略可选字段 |

独立的 Mini、Flash、Turbo、Lite 标记只会将家族预算收紧到最多 32768 / 4096。以 `deepseek-flash` 为例，自动输出为 393216，窗口预留输出和 5% 余量后还可用 602931，默认历史输入预算为 32768。选择 1M 输入预算后有效输入为 602931。Pro、Max、Thinking、Reasoning 等字样本身不会开启收费推理。GPT Image、Seedream、Z-Image、NovelAI Diffusion（含 `nai-diffusion` 别名）、FLUX、Stable Diffusion、DALL·E、Qwen Image 和常见文生图别名单独分类。生图不套用对话 Token 参数。对于未识别的自定义别名可以在高级配置中指定类型。

## 精确版本与参考数据

下表给出本地规格中的窗口 / 最大输出，单位为 Token。DeepSeek 的 384K 按 API 文档明确给出的 393216 计，窗口取 Harness 记录。GLM 的 128K 保守按 128000 计，MiniMax 的输出按模型对照表和 Models.dev 数值记录。未单列的日期版和别名以注册表为准。型号进入注册表不代表仍可购买、未下线或在第三方渠道可用。

| 发布版本 | 窗口 / 输出 | 资料 |
| --- | --- | --- |
| gpt-4o | 128000 / 16384 | [OpenAI](https://developers.openai.com/api/docs/models/gpt-4o) |
| gpt-4.1、4.1-mini | 1047576 / 32768 | [4.1](https://developers.openai.com/api/docs/models/gpt-4.1)、[Mini](https://developers.openai.com/api/docs/models/gpt-4.1-mini) |
| gpt-5、5-mini、5.2 | 400000 / 128000 | [5](https://developers.openai.com/api/docs/models/gpt-5)、[Mini](https://developers.openai.com/api/docs/models/gpt-5-mini)、[5.2](https://developers.openai.com/api/docs/models/gpt-5.2) |
| gpt-6.2-sol、gpt-6.3-astra | 1050000 / 128000，输入另限 922000 | [Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol)、[Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) |
| o1、o3、o4-mini | 200000 / 100000 | [o1](https://developers.openai.com/api/docs/models/o1)、[o3](https://developers.openai.com/api/docs/models/o3)、[o4-mini](https://developers.openai.com/api/docs/models/o4-mini) |
| Claude Sonnet / Haiku / Opus 4.5 | 200000 / 64000 | [Anthropic 版本表](https://platform.claude.com/docs/en/about-claude/models/overview.md) |
| Claude Sonnet / Opus 4.6 / Opus 4.7 / Opus 4.8、登记的 5.5 与 Fable 5.2 | 1000000 / 128000 | [Anthropic 版本表](https://platform.claude.com/docs/en/about-claude/models/overview.md) |
| deepseek-flash、deepseek-v4-pro | 1048576 / 393216 | [DeepSeek Chat API](https://api-docs.deepseek.com/api/create-chat-completion)、[当前型号和旧别名](https://api-docs.deepseek.com/quick_start/pricing)、[Harness 参考路径](MODEL_PROVIDERS.md) |
| glm-5.2、5.3、5.3-flash、5.4 | 1000000 / 128000 | [GLM-5.2](https://docs.z.ai/guides/llm/glm-5.2.md)、[5.3](https://docs.z.ai/guides/llm/glm-5.3.md)、[5.3 Flash](https://docs.z.ai/guides/llm/glm-5.3-flash.md)、[5.4](https://docs.z.ai/guides/llm/glm-5.4.md) |
| kimi-k3、kimi-k3.1-pro | 1000000 / 采用本地参考表 | [Kimi Thinking](https://platform.moonshot.ai/docs/guide/use-thinking-models.md) |
| MiniMax M4、M4-highspeed、M3.1-flash | 1000000 / M4 系列 262144，M3.1-flash 524288 | [MiniMax 模型对照](https://platform.minimax.io/docs/guides/text-models-matrix.md) |
| qwen4-max | 1000000 / 思考 262144，关闭 131072。独立输入上限分别为 983616、991808 | [Qwen4 Max](https://help.aliyun.com/zh/model-studio/qwen4-max) |
| 硅基流动 Qwen2.5 Instruct 7B、14B、32B、72B | 窗口按 ID 区分，输出 8192 | [Qwen2.5 模型卡](https://huggingface.co/Qwen/Qwen2.5-72B-Instruct) |
| PaddleOCR-VL-1.5 | 131072 / 默认预算 4096 | [模型配置](https://huggingface.co/PaddlePaddle/PaddleOCR-VL-1.5/blob/main/config.json) |
| gemini-2.5-flash | 输入 1048576 / 输出 65536，未推断总窗口 | [Gemini 版本页](https://ai.google.dev/gemini-api/docs/models/gemini-2.5-flash) |

## 生成和思考字段

输入框里的 **Default** 对应模型详情中的“自动”。所有协议的“自动”都省略主动推理设置，由服务商选择默认行为。自动模式也可能产生推理费用。明确关闭仅在支持的模型上显示。没有可用协议或没有可选档位时隐藏推理等级。下列档位是实现接受的子集。

| 场景 | 请求映射 |
| --- | --- |
| [OpenAI Chat / Responses](https://developers.openai.com/api/docs/guides/reasoning) | Chat 默认 `max_tokens`，明确要求的型号用 `max_completion_tokens`，推理字段为 `reasoning_effort`。Responses 使用 `input`、`max_output_tokens` 和 `reasoning.effort`。已登记 GPT-5、GPT-6、o3 和 o4-mini 的 Responses 自动请求 `reasoning.summary=auto`，已有 effort 会并存。Chat Completions 不提供这项官方摘要参数。手动选择“OpenAI 强度档位”时，低、中、高、极高、最高、Ultra 分别发送 low、medium、high、xhigh、max、ultra。已声明档位的模型仍按各自范围显示，例如 GPT-5 / mini 支持 minimal，5.2 支持 none 和 xhigh，Astra 支持 xhigh 和 max。 |
| [DeepSeek](https://api-docs.deepseek.com/guides/thinking_mode) | Chat 用 `thinking.type` enabled / disabled，启用后可附 low、high、max 的 `reasoning_effort`。Responses 用 `reasoning.effort`，关闭为 none。 |
| [Anthropic Extended](https://platform.claude.com/docs/en/build-with-claude/extended-thinking.md) | Messages 输出为 `max_tokens`。预算模式用 `thinking.type=enabled` 和 `thinking.budget_tokens`，关闭用 disabled。 |
| [Anthropic Adaptive](https://platform.claude.com/docs/en/build-with-claude/adaptive-thinking.md) | `thinking.type=adaptive` 与 `output_config.effort`，标准三档，Opus 4.6 另有 max。自适应型号在自动模式请求公开的 summarized thinking，不更改强度。Claude 4.5 和 4.6 在用户启用推理时追加 `display=summarized`。 |
| Kimi | K2.5 登记为 `thinking.type` 开关；K3 和 K3.1 Pro 仅发送 `reasoning_effort` low、high、max。同一官方连接、同一模型的多轮对话保留 `reasoning_content`。 |
| [GLM Thinking](https://docs.z.ai/guides/capabilities/thinking-mode.md) | GLM 4.6、4.7、5、5.1、5.2 使用 `thinking.type` 开关。5.3 只提供 low、high、max 的 `reasoning_effort`。5.3 Flash 和 5.4 保持自动。 |
| [Qwen](https://www.alibabacloud.com/help/en/model-studio/deep-thinking) | 预设兼容端点已登记的 Qwen3 8B、14B、30B-A3B、32B、235B-A22B 和 Qwen4-Max 使用布尔 `enable_thinking`。 |
| MiniMax | 已登记模型发送 `max_completion_tokens`，可选择 low、medium、high、xhigh、max 的 `reasoning_effort`。 |
| [Gemini Thinking](https://ai.google.dev/gemini-api/docs/thinking)、[生成接口](https://ai.google.dev/api/generate-content) | `contents` 和 `generationConfig.maxOutputTokens`。2.5、3 Flash 和 Pro 型号请求 `thinkingConfig.includeThoughts=true`。预算字段继续依当前设置发送，0 表示关闭。 |

当本机托管目录只返回 ID、对象类型与所属方时，应用仍会为已登记的强度型模型推荐可选档位。OpenAI Chat 连接中的 `deepseek-v4.1-flash`、`-1017` 和 `-1214` 别名也支持对应档位。推荐不会覆盖网关声明或手动指定的协议和档位。只有明确选档后才发送对应字段。网关可能不接受推荐值，遇到参数错误时可切回 **Default**，或在模型详情里手动配置。

模型详情中的“工作步骤展示”只显示接口返回的摘要、明文思考段和工具状态。中转站可省略、过滤、重写或只在部分模型上返回这些内容。OpenAI 的 `encrypted_content`、Anthropic 签名与 Gemini `thoughtSignature` 不会当作思考文字展示。本机工具调用会单独呈现状态和安全执行过程。

其他网关可以通过目录声明或手动设置启用推理。当前应用依赖流式接口，已知不支持流式的模型会在发送前被阻止。

## 工作区与工具调用

Harness 优先读取当前连接的工具声明和已登记的官方型号与协议。本机托管连接会检查配置的公开上游。兼容网关只列出型号时，Harness 会按实际使用的协议对照注册表、工具调用推荐表和 [OpenRouter 工具记录](src/services/models/modelToolSupport.generated.ts)。匹配的对话模型默认启用工具调用，详情页标为「推荐」。实际线路可能不支持，可以在模型详情里取消勾选并保存。手动关闭和网关明确禁用都会保留。自动推荐不会更改请求中的模型 ID、搜索、视觉或工作区读写权限。

推荐只适用于当前连接目录列出的 ID，支持完整型号、公开权重 ID、无歧义短名和本机托管的 `-n` 后缀。仅有相似名称、手填别名或一次成功的文本请求时，工具能力仍为未知。使用工作区时，同一标签页对每个连接和型号只提醒一次。点击「确定」会打开当前会话的模型详情，展开「高级设置」并定位到已预选的「工具调用」。确认线路支持后点「保存」才会生效。关闭提醒后仍可从工作区名称旁的「配置工具调用」进入。线路明确不支持时会显示「工具调用不可用」，可切换模型或连接。

## 预算如何进入请求

1. 用户填写的窗口、输入、输出上限分别与本地规格取小。手动输出在有效限制内优先。点 **恢复自动输出** 后保存可单独清除手填输出和自定义输出上限。模型默认预算允许手动调高，仍受窗口保护。
2. 窗口已知时，输入空间扣除本次输出和向上取整的 5% 安全余量，再与独立输入上限、选定预算取最小值。例如窗口 32000、输出 6000，最多可用输入为 24400。
3. 预算型思考默认取输出的三分之一且最多 8192。Anthropic 最小 1024，Gemini 2.5 Flash 上限 24576。启用时必须小于最大输出。非法保存会提示调整，发送时再次校验。强度档位按已确认集合过滤，模型切换后无效值回到自动。
4. [聊天请求流程](src/services/chat/store.ts) 对序列化消息按 ASCII 每三字符约一个 Token、其他 UTF-16 单元每个约 1.5 Token 估算，每个文件引用另预留 1536。系统提示、绘图指令和参考素材另计。保留当前问题、续写前缀和提醒，从近到远保留完整轮次。当前输入本身超出预算时停止发送并提示，不修改存储中的原始消息。
5. 估算无法完全模拟服务商 tokenizer、视觉切片和文档展开。未知窗口无法保证绝不超限。系统不发送超长数据探测，不批量计费试错。遇到真实上游限制时可缩小预算，或在高级配置中补充已经确认的上限。

扩展时在注册表添加有来源的 ID、主机和协议，新增字段经发现层校验，再增加协议适配、请求体测试及跨连接反例。
