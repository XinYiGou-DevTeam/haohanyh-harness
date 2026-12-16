# 模型能力、预算与协议

资料核对日期为 2026-12-15。可用模型与限制由当前网关和账号决定。参见[连接管理](MODEL_PROVIDERS.md)、[真实与模拟验收](VERIFICATION.md)。

## 识别与来源

- [registry.ts](src/services/models/registry.ts) 保存通用协议选项、家族匹配规则、精确版本、原生参数和已知协议。ID、显示名、所属方或连接名按顺序参与家族识别，使用 NFKC、大小写归一和边界正则。生图规则优先，避免把 GPT Image 当作 GPT 对话。日期、Preview、Latest、渠道、中文说明等后缀允许识别家族，只有注册过的精确 ID 才有原生容量记录。Gemini 的 `models/` 前缀在拼接路径时只保留一次。
- [detection.ts](src/services/models/detection.ts) 处理 `data`、`models` 数组和模型映射。保留 ID、显示名、所属方、模型类型及白名单字段。例如 `context_length`、`limit.output`、`top_provider.max_completion_tokens`、`inputTokenLimit`、`outputTokenLimit`、输入输出模态、布尔能力、思考协议和档位。数值必须为正安全整数，冲突取较低的上限。
- [capabilities.ts](src/services/models/capabilities.ts) 逐项合并。用户显式值在硬限制内优先。网关声明和当前连接实测为连接级证据。原生版本的容量作为参考上限。启用原生可选字段还需主机名与协议一致。网关声明禁用时不允许手动强开。未知模型有兼容预算，未确认的能力保持未知。网关或官方给定档位时，手动值只能在允许集合中选择。
- **实测** 指当前连接最近一次成功的流式调用或登记的特定能力。能力按连接和模型保存，同名模型不会把实测结果转给其他连接。**官方资料** 说明注册版本的原生规格。**网关声明** 表示目录的具体字段。**自动推荐** 是本应用的目标预算。**用户自定义** 显示用户保存值和当前有效值。**未知** 表示没有足够证据。
- [reasoning.ts](src/services/models/reasoning.ts) 校验输出、思考预算和协议值，交由 [Chat](src/services/api/openai.ts)、[Responses 和 Gemini](src/services/api/alternate.ts)、[Messages](src/services/api/client.ts) 适配器发出。切换连接或模型时重新计算。无法确认的字段不会自动开启。手动声明未知网关能力前应核对实际文档。

## 应用目标值

输入预算指本轮可供输入历史、系统消息、素材和问题使用的估算 Token。最大输出是本次请求发送给服务商的生成上限。以下是未触发容量约束前的应用策略，兼顾常见对话长度、长文和推理成本。厂商资料未注明的窗口或最大输出在界面显示未知。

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

独立的 Mini、Flash、Turbo、Lite 标记将自动目标收紧到最多 32768 / 4096。Pro、Max、Thinking、Reasoning 等字样本身不会开启收费推理。GPT Image、Seedream、Z-Image、NovelAI Diffusion（含 `nai-diffusion` 别名）、FLUX、Stable Diffusion、DALL·E、Qwen Image 和常见文生图别名单独分类。生图不套用对话 Token 参数。对于未识别的自定义别名可以在高级配置中指定类型。

## 精确版本与参考数据

下表给出注册记录中的窗口 / 最大输出，单位为 Token。文档仅以 K 或 M 给出时按十进制保守计，DeepSeek 窗口取 Harness 记录。未单列的日期版和别名以注册表为准。型号进入注册表不代表仍可购买、未下线或在第三方渠道可用。

| 发布版本 | 窗口 / 输出 | 资料 |
| --- | --- | --- |
| gpt-4o | 128000 / 16384 | [OpenAI](https://developers.openai.com/api/docs/models/gpt-4o) |
| gpt-4.1、4.1-mini | 1047576 / 32768 | [4.1](https://developers.openai.com/api/docs/models/gpt-4.1)、[Mini](https://developers.openai.com/api/docs/models/gpt-4.1-mini) |
| gpt-5、5-mini、5.2 | 400000 / 128000 | [5](https://developers.openai.com/api/docs/models/gpt-5)、[Mini](https://developers.openai.com/api/docs/models/gpt-5-mini)、[5.2](https://developers.openai.com/api/docs/models/gpt-5.2) |
| gpt-6.2-sol、gpt-6.3-astra | 1050000 / 128000，输入另限 922000 | [Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol)、[Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) |
| o1、o3、o4-mini | 200000 / 100000 | [o1](https://developers.openai.com/api/docs/models/o1)、[o3](https://developers.openai.com/api/docs/models/o3)、[o4-mini](https://developers.openai.com/api/docs/models/o4-mini) |
| Claude Sonnet / Haiku / Opus 4.5 | 200000 / 64000 | [Anthropic 版本表](https://platform.claude.com/docs/en/about-claude/models/overview.md) |
| Claude Sonnet / Opus 4.6、登记的 5.5 与 Fable 5.2 | 1000000 / 128000 | [Anthropic 版本表](https://platform.claude.com/docs/en/about-claude/models/overview.md) |
| deepseek-flash、deepseek-v4-pro | 1048576 / 384000 | [DeepSeek 定价与特性](https://api-docs.deepseek.com/quick_start/pricing)、[Harness 参考路径](MODEL_PROVIDERS.md) |
| glm-5.3 | 1000000 / 128000，纯文本 | [GLM-5.3](https://docs.z.ai/guides/llm/glm-5.3.md) |
| kimi-k3、kimi-k3.1-pro | 1000000 / 未登记 | [Kimi Thinking](https://platform.moonshot.ai/docs/guide/use-thinking-models.md) |
| MiniMax M4、M4-highspeed、M3.1-flash | 1000000 / 未登记 | [MiniMax 兼容 API](https://platform.minimax.io/docs/api-reference/text-openai-api.md) |
| gemini-2.5-flash | 输入 1048576 / 输出 65536，未推断总窗口 | [Gemini 版本页](https://ai.google.dev/gemini-api/docs/models/gemini-2.5-flash) |

## 生成和思考字段

输入框里的 **Default** 对应模型详情中的“自动”。所有协议的“自动”都省略主动推理设置，由服务商选择默认行为。自动模式也可能产生推理费用。明确关闭仅在支持的模型上显示。没有可用协议或没有可选档位时隐藏推理等级。下列档位是实现接受的子集。

| 场景 | 请求映射 |
| --- | --- |
| [OpenAI Chat / Responses](https://developers.openai.com/api/docs/guides/reasoning) | Chat 默认 `max_tokens`，明确要求的型号用 `max_completion_tokens`，推理字段为 `reasoning_effort`。Responses 使用 `input`、`max_output_tokens` 和 `reasoning.effort`。标准档为 low、medium、high。GPT-5 / mini 增加 minimal，5.2 增加 none 和 xhigh，Astra 增加 xhigh 和 max。内部 ultra 对应 xhigh。 |
| [DeepSeek](https://api-docs.deepseek.com/guides/thinking_mode) | Chat 用 `thinking.type` enabled / disabled，启用后可附 low、high、max 的 `reasoning_effort`。Responses 用 `reasoning.effort`，关闭为 none。 |
| [Anthropic Extended](https://platform.claude.com/docs/en/build-with-claude/extended-thinking.md) | Messages 输出为 `max_tokens`。预算模式用 `thinking.type=enabled` 和 `thinking.budget_tokens`，关闭用 disabled。 |
| [Anthropic Adaptive](https://platform.claude.com/docs/en/build-with-claude/adaptive-thinking.md) | `thinking.type=adaptive` 与 `output_config.effort`，标准三档，Opus 4.6 另有 max。 |
| Kimi K3 和 K3.1 Pro | 仅发送 `reasoning_effort` low、high、max。同一官方连接、同一模型的多轮对话保留 `reasoning_content`。 |
| [GLM Thinking](https://docs.z.ai/guides/capabilities/thinking-mode.md) | GLM 4.7、5、5.1、5.2 使用 `thinking.type` 开关。5.3 只提供 low、high、max 的 `reasoning_effort`。5.3 Flash 和 5.4 保持自动。 |
| [Qwen](https://www.alibabacloud.com/help/en/model-studio/deep-thinking) | 预设兼容端点已登记的 qwen3-32b、qwen3-235b-a22b、qwen4-max 使用布尔 `enable_thinking`。 |
| MiniMax | 已登记模型发送 `max_completion_tokens`，可选择 low、medium、high、xhigh、max 的 `reasoning_effort`。 |
| [Gemini Thinking](https://ai.google.dev/gemini-api/docs/thinking)、[生成接口](https://ai.google.dev/api/generate-content) | `contents` 和 `generationConfig.maxOutputTokens`。2.5 Flash 使用 `generationConfig.thinkingConfig.thinkingBudget`，0 表示关闭。 |

当本机托管目录只返回 ID、对象类型与所属方时，应用仍会为已登记的强度型模型推荐可选档位。OpenAI Chat 连接中的 `deepseek-v4.1-flash`、`-1017` 和 `-1214` 别名也支持对应档位。推荐不会覆盖网关声明或手动指定的协议和档位。只有明确选档后才发送对应字段。网关可能不接受推荐值，遇到参数错误时可切回 **Default**，或在模型详情里手动配置。

其他网关可以通过目录声明或手动设置启用推理。工具、搜索和视觉分开管理，支持工具调用并不会自动授予服务端搜索能力。当前应用依赖流式接口，已知不支持流式的模型会在发送前被阻止。

## 预算如何进入请求

1. 原生、网关和用户填写的上限取有效值中最小者。自动输出不超过已知窗口的三分之一，手动输出最多为窗口的 90%，同时遵守独立输出上限。
2. 窗口已知时，输入空间扣除本次输出和向上取整的 5% 安全余量，再与独立输入上限、选定预算取最小值。例如窗口 32000、输出 6000，最多可用输入为 24400。
3. 预算型思考默认取输出的三分之一且最多 8192。Anthropic 最小 1024，Gemini 2.5 Flash 上限 24576。启用时必须小于最大输出。非法保存会提示调整，发送时再次校验。强度档位按已确认集合过滤，模型切换后无效值回到自动。
4. [聊天请求流程](src/services/chat/store.ts) 对序列化消息按 ASCII 每三字符约一个 Token、其他 UTF-16 单元每个约 1.5 Token 估算，每个文件引用另预留 1536。系统提示、绘图指令和参考素材另计。保留当前问题、续写前缀和提醒，从近到远保留完整轮次。当前输入本身超出预算时停止发送并提示，不修改存储中的原始消息。
5. 估算无法完全模拟服务商 tokenizer、视觉切片和文档展开。未知窗口无法保证绝不超限。系统不发送超长数据探测，不批量计费试错。遇到真实上游限制时可缩小预算，或在高级配置中补充已经确认的上限。

扩展时在注册表添加有来源的 ID、主机和协议，新增字段经发现层校验，再增加协议适配、请求体测试及跨连接反例。
