# Haohanyh Harness 单文件插件开发指南

## 从本地文件开始

用 `pnpm start` 启动[本机版](http://127.0.0.1:8091/#plugins)，进入 **插件 → 管理来源 → 离线示例**，选择 **检查插件**，也可以在 **添加插件** 中选择或拖入下面任一文件。四个脚本以纯文本随应用打包，按本地文件安装。浏览不会执行代码。请在弹窗中核对来源、版本、SHA-256、工具、页面和权限后确认。

在线使用可选择 **发现 → haohanyh-community-market**。去[独立示例仓库](https://github.com/XinYiGou-DevTeam/haohanyh-community-market)查看[从零制作插件](https://github.com/XinYiGou-DevTeam/haohanyh-community-market/blob/main/docs/create.md)和[提交插件](https://github.com/XinYiGou-DevTeam/haohanyh-community-market/blob/main/CONTRIBUTING.md)的步骤。在线与本地文件属于不同来源，切换同一 ID 的安装来源前要先卸载旧版。

| 文件 | 试用方法 |
| --- | --- |
| [text-stats.plugin.js](text-stats.plugin.js) | 无需额外权限。打开 **文字统计** 页面，默认显示 9 个字符和 2 行。输入 `A B`，在 **插件设置** 勾选 **忽略空白字符** 后，计数会从 3 变成 2。也可调用 `text_stats`。 |
| [line-counter.plugin.js](line-counter.plugin.js) | 选一个只含测试数据的目录，让支持工具的模型调用 `count_lines`。顺着 `nextOffset` 和 `next` 分页，处理长行和未换行的最后一行。扫描上限为 1,200 个条目、400 个文本页。二进制及读取失败项会跳过并显示部分统计。受保护路径在列表阶段过滤。 |
| [file-insights.plugin.js](file-insights.plugin.js) | 调用 `file_insights`，或从侧栏打开页面并点统计。原生 SVG 显示前五种文件类型。默认 200 个文件，最多 500 个，遍历最多 2,500 个条目。星号表示部分统计。 |
| [plugin-demo.plugin.js](plugin-demo.plugin.js) | 无目录调用 `demo_add`。`demo_write` 和页面写入按钮会覆盖授权目录下的 `plugin-demo.txt`。在测试目录中使用。页面的网络和模型按钮可能发送信息并产生费用。`example.com` 仅为示意，真实浏览器可能因 CORS 拒绝请求。 |

## 最小插件

使用单个普通 UTF-8 脚本，注册同步完成。每个隔离实例只调用一次 `definePlugin`。安装探测也会执行脚本顶层，禁止在顶层依赖宿主能力。仅将函数交给沙箱，描述和数据使用普通 JSON。以下接口按本项目契约实现，未声明与其他 Harness 插件格式兼容。

```js
definePlugin({
  id: 'double-number', name: '两倍', version: '1.0.0', description: '计算数字的两倍',
  tools: [{
    name: 'double_number', description: '返回输入数字的两倍',
    inputSchema: {type: 'object', properties: {n: {type: 'number'}}, required: ['n'], additionalProperties: false},
    run({n}, host) { return String(2 * n) }
  }]
})
```

- 必填 `id`、`name`、`version`、`description`，另需至少一个工具或 `renderPage(host)`。ID 为 1–64 个小写 ASCII 字母、数字或连字符，首字符不能为连字符。版本为 1–48 个字母数字或 `.+_-`，以字母数字开头。名称最多 80，描述最多 1,024。工具名与配置键以英文字母或下划线开头，再用字母、数字、下划线、连字符，总长最多 64。避免疑似凭据、内置及托管工具名和原型属性。冲突时先停用冲突方或改名。[校验规则](../../src/services/plugins/schema.ts)列出保留名。
- 每个工具提供 `name`、`description`、`inputSchema` 和 `run(args, host)`。`requiresWorkspace` 缺省继承是否申请文件权限，显式 `false` 只影响工具是否可声明。根 schema 必须是含 `properties` 的 object。支持 object、array、string、boolean、integer、number。对象可设置 `required` 和 `additionalProperties: false`，宿主总是拒绝额外参数。数组需 `items`，可用 `minItems/maxItems`。字符串支持 `minLength/maxLength`，数值支持 `minimum/maximum`，标量可带最多 64 个唯一枚举值。拒绝引用、组合及未支持的字段。
- `run` 可返回字符串或 `{text, data?, card?: {width, height}}`，也可返回 Promise。模型只接收工具文本。`renderCard(result, host)` 使用 `result.data` 在当前 iframe 绘制。无绘制函数、无效尺寸或绘制失败时仍显示文本。只用 DOM 的 `textContent` 展示不可信数据。卡片可读当次结果、配置、主题、语言，可调整尺寸，不能使用文件、网络、存储、模型和草稿接口。离开视口会销毁，重新进入会重建。接触工作区的结果只在原会话仍绑定且获准访问原目录时动态绘制，其他情况下保留静态历史。
- `config` 为字段数组，每项提供唯一 `key`、`label`（最长 100）、`type` 和合法 `default`。`text` 最长 2,048，`number` 可设 `min/max`，范围在 ±10¹² 内，`boolean` 用布尔值，`select` 提供 `options`，最多 64 个互异非空字符串，单项最多 128。更新后已失效的值回退到新默认值。文件安装依 ID 与摘要区分，远程按 ID 与规范化来源区分。

## 发布更新与最低版本

官方市场和第三方链接安装的插件默认只提醒更新。用户选择「稍后再说」后，当天仍可使用已批准的版本。要指定最低版本，在新脚本的顶层 `definePlugin({ ... })` 中与 `version` 并列填写 `minVersion`。例如发布 `1.0.4` 时，可以填写 `version: '1.0.4', minVersion: '1.0.3+'`。

| 新脚本中的 `minVersion` | 允许继续使用的版本 |
| --- | --- |
| 省略或 `''` | 所有已批准的版本 |
| `'1.0.3'` | `1.0.3` 及以上，包含 `1.0.3` |
| `'1.0.3+'` | 严格高于 `1.0.3`，例如 `1.0.3.1` 或 `1.0.4` |

设置最低版本时，版本号需用点号分隔的数字，按段比较，缺少的末段补零。新脚本自身也必须满足要求。旧版使用非数字标签时，宿主无法判断顺序，只提醒用户检查更新。

后台检查从原安装地址读取脚本，不执行新代码。请直接写出一次顶层注册，用字符串字面量填写 `id`、`version` 和可选的 `minVersion`，注册对象中避免展开属性或计算属性名。用户确认更新后才会替换本机版本及授权。本地文件需重新选择。

## 宿主接口

权限由 `permissions` 逐项申请，默认拒绝。渲染和工具实例各自独立。使用 `host.onChange(callback)` 监听配置、语言和主题变化，返回取消监听函数。回调只重绘已有数据，避免重复调用模型或修改文件。

| 接口 | 条件与结果 |
| --- | --- |
| `host.config`、`host.theme`、`host.locale` | 已校验的配置副本，最终主题 `light/dark`，语言 `zh/en`。`host.resize(width, height)` 只调整自己的可见区域，受容器宽度限制，间隔至少 80 ms。 |
| `await host.listDir(path, {recursive, offset})` | `files: 'read'` 或 `'read-write'`。根目录传 `'.'`，用斜杠分隔相对路径。返回 `{entries, nextOffset?}`。条目含相对路径 `path`、`type` 和 `size`，目录大小为 null。每页最多 500 项。 |
| `await host.readFile(path, {offset, limit, column})` | 同上。返回 UTF-8 `{text, next?}`。可将 `next` 直接作为下页选项，offset 从 0 计行，column 按 UTF-16 单元续读长行，每页最多 2,000 行。列表和文本页沿用 50 KiB 预算，预留分页提示空间。 |
| `await host.writeFile(path, content)`、`await host.editFile(path, oldText, newText)` | 仅 `files: 'read-write'`，创建或覆盖整个文件，或唯一精确替换，返回操作文本。每次询问模式显示原会话、目录、路径和变更预览。拒绝、停止和撤权后不得重试。完全权限只免除这个写入确认。 |
| `await host.fetch(url, {method, headers, body})` | `network` 为精确 HTTPS origin 数组，如 `['https://example.com']`。默认 GET，可用 POST，头限 Accept 和 Content-Type，值最长 256。返回 `{status, headers, text}`，仅暴露 Content-Type。禁用凭据和重定向，遵守 CORS，无任意代理。 |
| `await host.complete({messages, model?})` | `model: true`。只用当前会话的聊天连接和已启用的兼容模型。消息仅含 `role`（user 或 assistant）与文本 `content`，返回 `{text}`。不携带聊天历史、系统覆盖、工具或附件。页面须经用户操作和宿主费用确认。锁定、切换连接或额度用尽会失败。 |
| `await host.sendMessage(text)` | `sendMessage: true`。最多 16,000 个字符。原会话仍在前台、用户确认且草稿未变时填入或追加，保留附件与素材，由用户手动发送。 |
| `await host.storage.get(key)`、`await host.storage.set(key, value)` | 每个插件身份私有 JSON 存储，键最长 128，未找到返回 null。申请文件权限时按工作区分区，无目录使用单独分区。总量跨分区合计。配置按插件身份独立保存。 |

### 限额和错误

| 项目 | 默认限制 |
| --- | --- |
| 脚本与描述 | 脚本 512 KiB，描述 64 KiB，配置 32 项，网络 16 个 origin，每插件 16 个工具，每工具 16 KiB，schema 根深度 0、最深 5，每对象 32 个属性 |
| 请求与结果 | 每次最多声明 64 个插件工具，定义合计最多 64 KiB，并受模型预算限制。实际工具参数 64 KiB。工具文本按 UTF-8 缩至 50 KiB，展示数据 128 KiB，宽高均为 1–2,048 的整数 |
| 消息与实例 | RPC 2 MiB，JSON 最多 50,000 个节点、深度 16。每实例每方向最多 8 个在途请求，宿主每实例每秒最多接收 200 次操作。全局最多 24 个实例，其中最多 16 张可见卡片。每插件同时只运行一个工具 |
| 时间 | 握手和初始化各 5 秒，绘制 10 秒，工具活动时间 60 秒。敏感请求排队，等待用户确认单次上限 180 秒，等待不计入工具活动时间。下载 10 秒，启动、恢复联网或首次使用时自动检查 3.5 秒，网络请求 15 秒，模型请求 45 秒 |
| 网络、模型与存储 | URL 最长 2,048，POST 文本 64 KiB，响应 512 KiB。模型输入 JSON 32 KiB，1–16 条消息，每条最长 16,000，输出最多 2,048 Token 并服从模型上限。每工具调用最多 5 次、每回复累计最多 12 次、每插件并发 1 次，页面间隔至少 5 秒。存储按 UTF-8 键和序列化值计算，总计 1 MiB |
| 索引和列表 | 索引 256 KiB，导入导出 512 KiB，均最多 200 条。同步每批或每页最多 20 条、64 KiB。客户端每轮最多拉取 10,000 个操作，超限报错，可在到期前导出备份。Worker 按 IP 和名单分别在单个实例内每分钟限 120 次，跨实例不保证全局限流 |

宿主拒绝时 Promise 会失败，请捕获并在界面给出简短操作建议。格式错误应核对字段和 schema。下载错误检查地址、CORS、响应大小与内容类型。摘要变化需人工复核并重新授权。目录失效请重新选择。模型错误检查连接、锁定和额度。停用、卸载、换版或页面失效会关闭实例，已提交的写入或计费不能撤回。

### 浏览器限制

沙箱是仅带 `allow-scripts` 的 `srcdoc` iframe。使用不透明来源、专属 MessagePort、默认拒绝资源的 CSP 和无来源引用策略。脚本通过端口传入，在 iframe 内作为普通脚本加载。安装探测没有宿主接口。直接 fetch 受 CSP 限制，已观察到的再次加载会销毁实例。浏览器不能保证拦住所有自行导航或外联，也不能可靠抢占同步死循环。域名实际解析到的网络位置无法仅靠浏览器可靠判断。请只安装可信代码。

路径过滤覆盖 `.env`、`.git`、`.ssh`、`.aws`、常见私钥和凭据名，无法识别一般文件中所有敏感内容。宿主不提供模型密钥、同步码或目录句柄。已授权文件中的内容仍可能通过工具文字、网络和模型请求传出。检查组合权限及费用，不要在配置或 URL 中写入秘密。

## 托管脚本和索引

[index.json](index.json) 是[官方市场索引](https://raw.githubusercontent.com/XinYiGou-DevTeam/haohanyh-community-market/main/index.json)的离线快照。官方市场要求每条记录都有 SHA-256，脚本位于市场仓库的 `plugins/` 目录。要自建索引，请在副本中把每条 `source` 换成无凭据、无查询、无片段、无跳转且以 `.js` 结尾的公开链接，允许应用来源跨域读取原始 UTF-8 文件和 JSON。仅手动直链支持 `http://127.0.0.1` 加可选端口的本地开发例外。索引、导入与同步只接受 HTTPS。

1. 修改脚本和索引中的 ID、版本、名称、描述和作者，保留 LF 换行。用下面的 PowerShell 命令计算最终文件的摘要，填入各自的 `sha256`。自定义索引可省略摘要，提供时必须与实际下载的字节相符。摘要无法证明发布者身份。
2. 将脚本和索引放至静态站点并检查响应。托管平台若转换换行或压缩脚本源码，需以实际下载解码传输编码后的字节重算摘要。浏览器不预先执行索引中的代码。
3. 在 **插件 → 管理来源** 填入自己的索引链接，加载后手动检查并确认安装。启动和网络恢复时会自动检查已启用插件的远程来源，离线只能核对本机缓存。托管与同步相互独立，[可选 KV 配置](../../README.zh-CN.md#可选的列表同步)见根目录说明。

```powershell
Get-ChildItem -LiteralPath examples/plugins -Filter '*.plugin.js' | Get-FileHash -Algorithm SHA256
```
