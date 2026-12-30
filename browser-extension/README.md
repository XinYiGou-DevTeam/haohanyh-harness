# Haohanyh Harness 浏览器助手 1.0.6

[English](#english) · [脚本管理器](#脚本管理器) · [宿主安装与数据](../RUNTIME_CONTEXT.md#harness增强) · [实际验收](../VERIFICATION.md)

这是独立的 Manifest V3 扩展。当前目录含 `manifest.json`，可以直接加载。配套的市场单文件负责登记官方增强插件，1.0.7 七个页面在社区市场仓库维护，宿主审核产物、代理专用 API、管理存储与模型调用。此版本用于本地验证，尚未上架商店。

## 安装与连接

1. 在新版主程序打开[插件管理](http://127.0.0.1:8091/#plugins)，从「发现」选择「Haohanyh Harness增强」，或通过「添加插件」导入同版本市场仓库的 `plugins/haohanyh-harness-enhance.plugin.js` 原文件，核对版本、来源、摘要和权限后确认。官方市场和已审核本地来源在插件管理页通过确认切换单个实例。保留私有数据。刷新使用旧客户端的标签页。
2. 直接加载本目录，或将[本机 ZIP](http://127.0.0.1:8091/static/harness-browser-1.0.6.zip)解压到固定文件夹。Chrome 打开 `chrome://extensions`，开启「开发者模式」，点「加载已解压的扩展程序」。Edge 打开 `edge://extensions`，开启「开发人员模式」，选择「加载解压缩的扩展」。选中直接包含 `manifest.json` 的那一层。保留这个目录，更新后点击扩展的重新加载按钮。
3. 将助手固定到浏览器工具栏，刷新同一浏览器配置中的 Harness，进入 **Harness增强 → 扩展接入**，检查版本。未连接时先检查页面地址、扩展启用状态及站点访问权限。只支持顶层 `http://127.0.0.1:8091/`、`https://chat.567890123.xyz/` 及对应的 `/index.html`，含哈希路由。`localhost`、其他端口、嵌入框架和子路径无法连接。
4. 点「助手设置」，只读时勾选读取，需启停时再勾选管理，保存并批准浏览器提示。浏览器把读取与管理合并为一个可选权限，助手按 Harness 来源进一步区分。可随时在 **设置 → 浏览器与自动化** 撤销单页授权或「断开并撤权」。浏览器重启后可能需要重新授权。

使用支持相应 API 的桌面 Chromium。清单的 Chrome 下限为 116，单次脚本试用另有要求。Edge 功能受版本和策略影响。Firefox、Safari、移动端或浏览器禁止加载扩展时，可继续使用本地脚本库与导入导出。

## 管理扩展与场景

单击图标发起切换，右键或点详情按钮查看版本、权限、链接、收藏、锁和别名。分组可用于筛选和整理。频率与最近时间只统计在此处成功的操作。系统项、策略限制项和助手自身会受到保护。锁定项从变更预览中排除。

在「场景」中逐个选保持、启用或停用，保存后核对变更预览。在助手窗口核实实际操作，再决定是否批准。批量操作逐项返回结果，失败时请刷新。恢复之前状态只涉及上次场景中成功变更的项，无法还原已卸载的扩展。卸载还需通过浏览器确认。

## 脚本管理器

九个渠道均提供**基础接入**，可以设置默认管理器、打开官方页面、创建标准用户脚本、复制或导出。平台一栏按各自公开渠道列出，安装可用性随商店、浏览器和地区变化。下表也适用于英文界面。

| 渠道 / Channel | 官方平台或渠道 / Platform | 使用提示 / Notes |
| --- | --- | --- |
| [Tampermonkey](https://www.tampermonkey.net/) | Chrome, Edge, Firefox, Safari, Opera | 稳定版，优先用标准元数据 / Stable |
| [Tampermonkey Beta](https://chromewebstore.google.com/detail/gcalenpjmijncebpfijmoaglllgpjagf) | Chrome 120+ | 测试渠道 / Beta |
| [Tampermonkey Legacy](https://www.tampermonkey.net/index.php?browser=chrome) | Chrome 71+, MV2 | 旧版，现代 Chromium 可能禁用 / Legacy, may be blocked |
| [ScriptCat](https://docs.scriptcat.org/docs/use/) | Chrome, Edge, Firefox | 检查非标准 API / Stable |
| [ScriptCat Beta](https://docs.scriptcat.org/docs/use/) | Chrome, Edge, Firefox | 按官方发布渠道选择 / Beta |
| [Violentmonkey](https://violentmonkey.github.io/get-it/) | Chrome, Edge, Firefox | 核对当前可安装的构建 / Check available build |
| [Greasemonkey](https://addons.mozilla.org/firefox/addon/greasemonkey/) | Firefox | 4.x 使用异步 GM.* / Async API |
| [Userscripts](https://github.com/quoid/userscripts) | Safari on macOS, iOS, iPadOS | 放入所选脚本目录 / Use selected directory |
| [Stay](https://apps.apple.com/us/app/stay-for-safari/id1591620171) | Safari on iOS, iPadOS, macOS | 检查网站访问权限 / Review site access |

**协作接入**需要管理器支持标准脚本、网页按钮和文件下载。将任务「保存为用户脚本」，导出后在管理器中审核并安装。刷新匹配网页，点页面上的 Harness 按钮，确认步骤，选择导出 `harness-results.json`。回到「自动化任务 → 导入协作脚本结果」。此路径按文件手动回传，外部管理器的启停、更新和删除仍由该管理器控制。

**深度接入**暂未启用。没有读写其他扩展的内部库或推断其状态。[ScriptCat sctl](https://docs.scriptcat.org/docs/use/sctl/) 需独立进程和配对。实际跑通了本地脚本与协作结果往返，未逐一安装上述第三方产品。界面显示「外部状态未知」时须到对应管理器查询。

## 试用网页任务

1. 打开普通 HTTP(S) 测试页面。点击浏览器工具栏的助手，核对目标站点和 Harness 来源，按需勾选「元素选择」和「自动化」，点「授权此页」。不需要扩展管理权限。浏览器内部页、扩展商店、Harness 自身、受限框架和敏感区域不适用。
2. 回到 **脚本接入 → 自动化任务**，选择目标标签页，点「选取网页元素」。悬停查看蓝色轮廓，点击选中或按 Esc 取消。核对摘要和匹配数。可修改 CSS 选择器再「验证匹配」，优先使用稳定的 ID 或类名。属性选择器和转义字符受限。
3. 给任务命名，先用「使用选取」填入高亮步骤，点「单步试运行」。核对预览和助手确认窗口，再运行。读取表格时选中可见表格，添加表格步骤，运行后可填 `2,1` 交换列，导出 CSV、JSON 或 Markdown。每个表格动作最多提取 200 行、30 列，每格最多 256 个字符。链接上限为 100 条，移除查询串与片段。可见文本动作最多返回 4096 个字符。读取内容可能涉及隐私，请检查导出文件和发送范围。
4. 保存任务即可复用，也可导入导出或保存为 Skill 模板。模板不会获得页面权限。17 种动作支持条件和有限重复，每项至多 10 次、至多 40 步且合计不超过 80 次。每次等待最多 30 秒，助手任务最多 240 秒。点击、填写、选择、导航和刷新需在执行前再次确认。打开链接限同源且无查询串和片段，导航或刷新只能作为最后一步。
5. 点「停止」取消后续操作。撤权、关闭连接、目标导航也会使相应操作中止。刷新、换页或助手服务工作线程重启后请重新授权。已经提交的操作无法撤回。运行记录最多保留最近 200 条，可关闭、清空或脱敏导出。清除本地自动化数据删除任务和记录，保留脚本与场景。

### 单次脚本试用

在「我的脚本」导入不超过 256 KiB 的 UTF-8 `.js` 或 `.user.js` 并审查源码、元数据和版本差异。导入、编辑、恢复和导出均不执行代码。超过 64000 个字符时编辑器使用纯文本，AI 请求内容超过 120000 个字符时会提示缩小范围。需要试用时，在支持 `userScripts.execute` 的 Chrome 135+ 中按浏览器提示允许用户脚本，新版可在扩展详情中开启。再从目标页工具栏单独授予「单次脚本试用」。

选择目标标签页，点「导出并试运行」。在助手确认窗口重新选择刚导出的同一文件，核对全文后批准。仅限 256 KiB 以内、与目标来源精确匹配的单条 `@match https://example.org/*`、`@grant none`，禁止额外包含、排除、依赖、资源和连接声明。助手核验文件摘要后由浏览器在 `USER_SCRIPT` 环境执行一次。代码仍能修改网页和发起操作，请只运行已理解的可信文件。刷新目标页可结束仍在运行的监听器和定时器，无法回滚外部变更。

## AI、会话与项目

- 先在 Harness 配置并解锁模型，选好会话。在扩展页选择待分析的项目，或在「AI 创建脚本」「编辑 / AI 修改」中填写要求。可分析重叠、权限与冲突，生成分组或场景，也可解释、改写、修复及审阅脚本。预览实际发送内容、模型、估算输入量和可用的参考费用，再决定是否发送。生成的候选需核对差异并手动采用。输出截断时请缩小请求范围后重试。
- 页面信息的 AI 分析默认关闭。开启后仍需手动选取并确认。在「本次结果」展开「选择数据 · AI 整理与 MCP」，选择需要的行，可直接使用原文或请 AI 整理。检查目标工具、参数 JSON 和目的地址，最终确认后才会调用已连接的 MCP。页面文本、生成内容及工具返回均需当作外部数据核对。
- 会话中的 JavaScript 代码块可保存为草稿。工作台保留版本来源和对应会话，可从历史版本继续修改。用量页可按扩展、分组、场景、脚本生成、修改、解释、审阅与自动化规划筛选。参考价和实际账单可能不同。
- 在设置中单独开启 `/extensions`、`/scripts` 即可保留草稿并跳转。为项目绑定场景与常用脚本后，进入项目时可自行选择是否打开配置。保存后再次运行结构化任务无需调用模型。

## 权限与开发

- [management](https://developer.chrome.com/docs/extensions/reference/api/management) 和 [userScripts](https://developer.chrome.com/docs/extensions/reference/api/userScripts) 按需请求。读取扩展与共享网页独立。浏览器的可选权限、当前来源的助手授权和单个文档的授权分开管理。
- [activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) 和 [scripting](https://developer.chrome.com/docs/extensions/reference/api/scripting) 用于用户共享的当前文档。[storage.session](https://developer.chrome.com/docs/extensions/reference/api/storage) 保存来源授权，[offscreen](https://developer.chrome.com/docs/extensions/reference/api/offscreen) 转换图标。生产清单未申请全站访问、历史或 Cookie 权限。浏览器助手不持有模型密钥。
- 本地增强数据保存在宿主 IndexedDB。停用或默认卸载保留数据，卸载时主动删除私有数据会清除这些记录。已导出的文件、网页上已完成的操作和通过第三方管理器安装的脚本独立于宿主。
- 从主仓根目录运行 `pnpm browser:pack`。构建脚本只包含扩展运行文件，`pnpm build` 同时将 ZIP 放入 `dist/static`。代码入口为 [bridge.js](bridge.js)、[worker.js](worker.js)、[session.js](session.js)、[plan.js](plan.js) 和 [page.js](page.js)。[浏览器测试](../tests/enhance_web_browser.py)使用临时配置和回环测试页。

### 与插件 1.0.7 配合

宿主 API 1.0.0 增加隔离页面到宿主的接口，助手的消息格式、权限和操作能力均无变更，保留 Manifest 1.0.6、协议 1。握手后按 `extensions` 与 `automation` 分别检查，设置页显示已装版本和不兼容提示。无协议字段的 1.0.5 至 1.0.5.2 仅支持扩展管理，1.0.5.3 支持两类。更新页面不迁移来源授权或临时许可。页面只能申请操作，宿主与助手继续校验目标、时限和确认结果。

本次两个 ZIP 均含 21 个文件，SHA-256 为 `c21db0e3319cde1f261c57dc0c9da7f8e3316fe0def71e236300067e629f9b53`。运行 `pnpm browser:pack` 后用 `pnpm enhance:check` 检查清单、握手、文件集合、逐文件字节和两个下载名。

## English

Update the host, then install Harness Enhance 1.0.7 through **Plugins → Discover** or import the original market file through **Plugins → Add plugin**. Keep private data if switching installation sources. Unzip the assistant or load this directory directly. In `chrome://extensions` or `edge://extensions` enable Developer mode, choose **Load unpacked**, select the directory containing `manifest.json` and reload Harness. Use **Extensions → Assistant settings** to grant reading and optionally management. Confirm changes in the extension window. Assistant 1.0.6 uses protocol 1 and declares operation capabilities. The host checks each operation and preserves verified legacy assistant scope. Unknown protocols and undeclared operations are unavailable.  The assistant only accepts top-level Harness pages at `http://127.0.0.1:8091` and `https://chat.567890123.xyz` on `/` or `/index.html`.

On the target page, click the toolbar icon, select the Harness origin and share picker and automation separately. In **Userscripts → Automation** choose the target, pick an element or press Esc, verify the match, try one highlight step, then review the entire plan. Confirm interactions individually. Stop cancels pending actions. Reauthorize after navigation. Earlier external changes cannot be undone. Logs retain up to 200 runs. Disconnect and revoke in Settings.

The [channel table](#脚本管理器) lists all nine basic import/export options. Companion scripts require manual installation, a click on the generated page button and manual JSON transfer. Manager internals and external enablement are unknown. Chrome 135+ one-off trials require browser permission, a tab grant and the exact local file in the extension review window. Use a trusted single-origin script up to 256 KiB with `@grant none` and no dependencies. Reload the target to stop any remaining listeners.

AI uses the active Harness model. Review the payload and estimated input cost before sending, then inspect the diff or plan. Selected page data requires opt-in. To send results to MCP, select rows, review JSON and confirm the destination and tool. Save a task, userscript or Skill to reuse the workflow. Project shortcuts and slash commands never apply a scene automatically. See [verification](../VERIFICATION.md) for the tested scope, including the isolated Chromium configuration and model fixture.
