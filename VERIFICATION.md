# Haohanyh Harness 验收报告

## 官方市场清理与 Harness增强 1.0.7.1 复验

- [市场提交 ea71321](https://github.com/XinYiGou-DevTeam/haohanyh-community-market/commit/ea713210bfeda44c94b96292933660178ebdfeac) 的公开索引仅列出 Haohanyh Harness增强 1.0.7.1。入口摘要与下表一致。主程序不再内置示例脚本或安装入口，索引加载失败时可刷新重试。已安装插件的本地缓存和授权保持不变。
- 主仓类型检查、静态检查、增强发行校验、生产构建与 276 项测试通过。市场 9 项测试通过，按原发行时的共享样式和翻译复现两次，整包摘要不变。
- 8091 生产构建通过插件管理、生命周期、工具与卡片、列表同步、增强页面、版本升级和 Skills 七组浏览器测试。官方索引测试使用配套市场文件，通用插件测试使用仅在测试进程中创建的输入。

## Harness增强 1.0.7.1 首帧主题与升级验收

在 `http://127.0.0.1:8091/` 的 `pnpm start` 生产环境中，使用隔离 Chromium、临时配置和合成数据。系统设为浅色，应用手动选深色，CPU 降速 5 倍。修复前打开增强页面时，连续两张采样帧的内容区平均灰度达到 255。修复后，宿主先将当前主题写入隔离文档，待首个组件挂载后显示页面。复测 1.0.7.1 和已安装的 1.0.7，内容区平均灰度均在 21 至 24 之间，未采到白帧。

- `tests/enhance_versions_browser.py` 通过。覆盖手动深色、手动浅色、跟随系统、首次挂载、重开、运行中切换、1.0.6 使用旧缓存、1.0.7 更新失败保留原安装及升级后的离线加载。两版页面分别按原摘要校验。API 1.0.0、数据结构 1、IndexedDB 版本 3、助手 1.0.6 和协议 1 不变，无数据迁移。
- `enhance`、`enhance_web`、`plugin_lifecycle`、`plugin_manager`、`page_ownership` 和 `skills` 六组浏览器脚本均通过。MCP 刷新测试曾读到上一次连接状态，现等待本次 `tools/list` 响应并检查成功，保留调用顺序断言。
- 主仓 `pnpm browser:pack`、`pnpm enhance:check`、`pnpm type`、`pnpm lint`、`pnpm build` 通过。市场构建、类型、重复构建比对、发行检查、索引和 8 项测试通过。14 份历史入口及 1.0.7 页面与市场基线 `e03b5da` 原始字节一致。
- 从 Git 暂存区导出主程序到独立目录，不带市场仓库和页面缓存。`pnpm install --frozen-lockfile --offline` 后运行 `wrangler@4.175.0 deploy --dry-run` 成功，读取 230 个静态文件。市场固定提交 `c4d2bd2f38b141d44513a9ea6f0660a557392e80`。独立与双仓环境的 `pnpm test` 各通过 276 项，0 跳过。
- 本机首页、两个页面、当前插件测试映射和两个助手 ZIP 均返回 HTTP 200，下载文件与原件逐字节一致。公开构建包含新旧页面和两个 ZIP，仅本机提供插件测试映射。

| 本机文件 | 字节 | SHA-256 |
| --- | ---: | --- |
| `/static/market/plugins/haohanyh-harness-enhance.plugin.js` | 849 | `4d403a20e0470d5092171494e99edd2239fa21e0156c42790e42a2711d34a765` |
| `/static/enhance/page-1.0.7.1.json` | 6,297,693 | `70bda17f3d1f6a7db845ab1a77b6418eac659e083431eeda92afb5fe5af27c7c` |
| `/static/enhance/page-1.0.7.json` | 6,297,599 | `072a1840ec9ec9973098dff5bcdaf2edfdd62cdd97eb5dc4c449f5a57451dc42` |
| `/static/harness-browser.zip`、`/static/harness-browser-1.0.6.zip` | 各 26,318 | `c21db0e3319cde1f261c57dc0c9da7f8e3316fe0def71e236300067e629f9b53` |

## Workers Builds 单仓构建修复

主仓 `128b24c` 在没有同级市场仓库的全新检出目录中运行 `pnpm build` 时，Rspack 读取 `../haohanyh-community-market/haohanyh-harness-enhance/dist/page-1.0.7.json` 报 `ENOENT`。GitHub 检查只提供了失败状态和 Cloudflare 构建链接。以下结果来自本地复现和修复后的验证。

- 单仓副本安装锁定依赖，未设置 `ENHANCE_MARKET`。移走构建缓存后运行 `npx wrangler@4.175.0 deploy --dry-run`，Wrangler 成功执行 `pnpm build` 并读取 229 个静态文件。市场来源固定为 `e03b5dae947d71352316d88da41d7f3b62507207`。
- 单仓与双仓分别运行 `pnpm test`，均通过 276 项，0 跳过。新增用例覆盖固定下载路径、错误响应、内容变动、缓存复核、显式目录缺失和本地入口隔离。
- 核对静态包和本机版的页面文件及两个助手 ZIP，均与原件逐字节相同。本机版插件测试映射保留原始 815 字节，静态包没有该映射。
- 主仓 `pnpm type`、`pnpm lint`、`pnpm build`、`pnpm enhance:check` 和市场 `npm run page:check`、`node scripts/enhance.mjs` 通过。1.0.7 原始摘要见下方验收表。

## Harness增强 1.0.7 本地联合验收

主程序基线 `034973f`，市场基线 `1df1831`。两仓均为 main。以下结果来自提交前的本地联合验收，未进行线上部署或创建 GitHub Release。主程序 0.1.0，入口及页面 1.0.7，宿主 API 1.0.0，增强结构 1，插件数据库版本 3，助手 1.0.6，协议 1。架构、兼容表和复现步骤见[发行指南](docs/HARNESS_ENHANCE_VERSIONING.md)。

| 复核项 | 最终结果 |
| --- | --- |
| `pnpm browser:pack`、`pnpm enhance:check` | 通过。14 版审核值匹配。两个助手 ZIP 文件集合一致，逐一比对了 21 个来源文件、清单、协议和能力。 |
| `pnpm type`、`pnpm lint`、`pnpm test`、`pnpm build` | 通过。lint 无警告、无错误。275 项测试通过，0 跳过。静态产物位于 `dist/`。 |
| `npm run page:build`、`npm run page:type`、`npm run page:check` | 通过。联合测试另行重建两次，逐字节一致。 |
| `npm run index`、`node scripts/enhance.mjs`、`npm test` | 通过。索引 5 项，增强 ID 只有 1 项。8 项测试通过，0 跳过。 |
| 历史归档 | 原 1.0.6 先核验摘要再以 `wx` 排他写入，原文 964 字节。13 份归档均与基线 Git 原始字节一致，UTF-8、LF。 |
| 工作树 | 两仓 `git diff --check` 通过。 |

### 本机生产 HTTP

核对监听进程属于本仓的生产启动链后重启 `pnpm start`。`http://127.0.0.1:8091/` 返回 200，四个静态地址也返回 200。逐字节比对了下载、市场原件和适用的静态构建文件。生产静态部署包不含本机插件映射。

| 文件 | 字节 | SHA-256 |
| --- | ---: | --- |
| `/static/market/plugins/haohanyh-harness-enhance.plugin.js` | 815 | `8e6701e7baa814d0084f2174614933c31397cb6c6143752def3983d0fa6d820e` |
| `/static/enhance/page-1.0.7.json` | 6,297,599 | `072a1840ec9ec9973098dff5bcdaf2edfdd62cdd97eb5dc4c449f5a57451dc42` |
| `/static/harness-browser.zip`、`/static/harness-browser-1.0.6.zip` | 各 26,318 | `c21db0e3319cde1f261c57dc0c9da7f8e3316fe0def71e236300067e629f9b53` |
| 市场 `releases/1.0.6/haohanyh-harness-enhance.plugin.js` | 964 | `7608ab328ef18eaee2940be096c1b2708e2e00df62935ad8be005aa497b63f66` |

### 隔离 Chromium 回归

以下命令在 8091 最终生产构建上逐项运行，退出码均为 0。使用临时隔离上下文、合成 IndexedDB 和测试工作区，助手使用独立临时配置。模型请求使用模拟响应，MCP 使用本机合成 HTTPS 服务。没有检验真实用户数据、付费模型、外部 MCP 或线上市场的实际可用性。

| 命令 | 覆盖 |
| --- | --- |
| `python -X utf8 tests/enhance_browser.py` | 七页联合流程、MCP 确认、技能拖放、历史计量、会话分支与批量操作、导出、卸载保护、移动布局 |
| `python -X utf8 tests/enhance_web_browser.py` | 1.0.4.1 起六次连续更新含 1.0.6 → 1.0.7、真实临时助手授权与拒绝、脚本历史、一次性试用、项目引用、任务、AI 预览、两种语言和主题、六种宽度 |
| `python -X utf8 tests/plugin_lifecycle_browser.py` | 许可、吊销、工作区、并发、失去所有权、存储不可用及结构变化 |
| `python -X utf8 tests/plugin_manager_browser.py` | 来源、安装、缓存、切换、版本审核和移动端 |
| `python -X utf8 tests/enhance_versions_browser.py` | 静态入口精确字节、伪造页面、CSP、沙箱存储拒绝、1.0.0 直升、缓存离线升级、替换失败、显式降级、schema 冲突和第二标签页 |
| `python -X utf8 tests/page_ownership_browser.py` | 新页取得所有权后旧页必须刷新 |
| `python -X utf8 tests/skills_browser.py` | 七条快捷命令、草稿、禁用和重启、旧版技能迁移、移动操作 |

复测前修复了页面构建偶发 4 字节差异、弹窗 Escape 传播、异步开关回显、沙箱禁用表单后的确认按钮、删除时并发预览失效和本地入口被压缩的问题。下方为历次版本记录。

## Harness增强 1.0.6 发行摘要

本地变更在 D:/flow-mythos 与 D:/haohanyh-community-market 完成，并已发布到本机 8091 测试服务，未推送或线上发布。市场入口当前为 1.0.6，SHA-256 7608ab328ef18eaee2940be096c1b2708e2e00df62935ad8be005aa497b63f66。原 1.0.5.3 文件逐字节归档，SHA-256 d8af5b1be29c067741a5e95c52f86b74df2efcef3d91f27a2f5a60222950a620。助手 1.0.6，通信协议 1，增强 schema 1。

## Harness增强 1.0.6 验收结果

主仓和市场仓未推送或线上发布。市场当前发行 SHA-256 为 7608ab328ef18eaee2940be096c1b2708e2e00df62935ad8be005aa497b63f66。1.0.5.3 原文件按原始字节归档，SHA-256 为 d8af5b1be29c067741a5e95c52f86b74df2efcef3d91f27a2f5a60222950a620。助手 ZIP 分别按版本名和兼容名发布于本地静态目录，来源文件逐项一致。

| 检查 | 结果 |
| --- | --- |
| 主程序 | pnpm enhance:check、pnpm browser:pack、pnpm type、pnpm lint、pnpm test、pnpm build 通过。271 项测试通过，无跳过。 |
| 市场 | npm run index、npm test、node scripts/enhance.mjs 通过。6 项测试通过，索引保持 5 条且增强 ID 唯一。 |
| 生产服务 | pnpm start 服务于 127.0.0.1:8091，返回 HTTP 200。重启新生产构建后，插件管理器设置入口用例、插件生命周期、增强和助手 Chromium 套件均通过。 |
| 版本边界 | 测试覆盖四段版本排序、逐版能力上限、1.0.0 直升、1.0.5.3 升级、来源切换、显式降级、伪造来源、未来版本、离线缓存、共享 schema 拒写及多标签页。 |
| 浏览器助手 | 临时 Chromium 配置通过协议握手、自动化确认、脚本试用、五次升级、主题语言和移动视口检查。 |

测试证据来自隔离 Chromium context 和合成 IndexedDB 数据，没有访问日常浏览器配置。旧宿主没有 1.0.6 防护，无法追溯阻止它读写共享来源。

## Harness增强 1.0.5 至 1.0.5.3 本地验收

主程序工作树以 `c472b37` 为起点，市场以 `b98acb5` 为起点。本次验收在提交前于本地完成，未部署线上或上架浏览器商店。现有 [8091 生产服务](http://127.0.0.1:8091/#plugins) 保持运行。使用配套主仓与市场仓库，未修改旧主仓副本、日常浏览器配置或策略。下方历史验收中的服务发布状态、数量、模型和价格仅对应原记录。

[安装与权限指南](browser-extension/README.md) · [主程序审核清单](src/services/enhance/release.ts) · [升级测试](tests/enhance.test.ts) · [浏览器集成测试](tests/enhance_web_browser.py)

### 本轮结果

| 范围 | 验证结果 |
| --- | --- |
| 主程序 | `pnpm type`、`pnpm lint`、`pnpm test`、`pnpm build`、`pnpm browser:pack` 通过。269 项通过，0 项跳过。Oxlint 0 警告、0 错误。 |
| 社区市场 | `npm run index`、`npm test`、`git diff --check` 通过。5 个索引条目，5 项测试通过。历史发行文件不进入索引。 |
| 1.0.5 | 原始清单无管理授权时不显示列表。临时 Chromium 的只读授权禁用停用与卸载，拒绝确认后状态不变。真实扩展图标、逐项启停、锁、批量、搜索、排序、分组持久化、场景恢复、操作途中的状态变更、单项失败、刷新与撤权通过。模拟模型仅收到选中项，验证分组需另行应用、场景只进入预览。 |
| 1.0.5.1 | 未连接引导、九个渠道入口、离线脚本操作、中文 UTF-8、语法错误、未知元数据、历史恢复、导出字节、AI 请求取消、候选差异与截断保留原稿通过。 |
| 1.0.5.2 | 隔离测试网页完成授权、选取与 Esc、匹配、拒绝、蓝色轮廓、样式、可见表格、列重排、CSV 公式防护、等待超时、手动停止、导航与撤权、日志脱敏。生成的协作脚本在本地测试页直接执行，取消和确认、导出 JSON、回传与再次导出通过。真实 `USER_SCRIPT` 单次试用拒绝错文件、运行相同文件，刷新后未再运行。 |
| 1.0.5.3 | 两个隔离 OPFS 项目的绑定和提示、会话代码草稿与版本来源、Skill、快捷入口、选行、模型请求计量、MCP 拒绝与确认均通过。工具调用指向本机 HTTPS 测试服务，模型使用模拟 SSE 响应。已从实际导出的用量记录核对全部八种新增请求分类。AI 规划需主动采用，未授权站点的运行按钮不可用。 |
| 升级 | 浏览器按 1.0.4.1 → 1.0.5 → 1.0.5.1 → 1.0.5.2 → 1.0.5.3 依次走检查与确认，验证斜杠设置和脚本保留。官方 URL 的响应来自本地五个真实发行文件。IndexedDB 测试覆盖旧设置、技能、选择、MCP、使用记录、分组、场景、脚本和任务，另检查错误摘要与降级。 |
| 界面 | Chromium 在 1920、1366、1024、820、390、320 CSS 像素分别验证简中与英文、浅与深，覆盖扩展、脚本、编辑器、任务、管理器、设置共 144 组。检查长名称、长地址、减少动画、导航和主要控件水平溢出。额外检查 320 × 640 扩展详情弹窗在视口内。 |

### 运行方式与证据

要求两个仓库位于同一父目录，按 [运行说明](RUNTIME_CONTEXT.md#harness增强) 准备依赖。Python 环境需包含 Playwright、cryptography、Chrome 和 Playwright Chromium。使用 `pnpm start` 对应的 8091 生产构建，服务已运行时不重复启动。原有 8091 的网页与本地构建文件一致，助手 ZIP 通过该地址实取核验。测试使用临时浏览器配置、临时工作目录与回环测试页面。

```powershell
$env:ENHANCE_SHOTS = (New-Item -ItemType Directory -Path build/verification -Force).FullName
foreach ($suite in 'enhance_web','enhance','skills','plugins','plugin_lifecycle','plugin_manager','permission_confirmation','page_ownership','plugin_sync','workspace','settings') {
    python -X utf8 -u "tests/${suite}_browser.py"
    if ($LASTEXITCODE -ne 0) { throw "$suite failed" }
}
```

11 套脚本均退出 0。回归覆盖 MCP 服务和调用、技能拖入与引用、快捷命令与草稿、会话和文件改动预览、用量、插件安装与生命周期、同步、页面所有权、工作区及设置。浏览器端改动同步了返回对话按钮的无障碍名称、设置分区数量和已安装条目的详情入口，保留未安装条目的错误摘要拒绝检查。

本地 `build/verification/` 中的 `index.html` 汇总截图，`*.log` 为各套运行记录。代表截图有 `extensions.png`、`extension-detail-320.png`、`workbench.png`、`automation.png`、`ai-preview.png`、`project.png` 和 `en-dark-320-editor.png`。144 组响应式检查中选择保存 84 张截图，另有 32 张功能与回归截图，`build/verification-screenshots.zip` 包含图册和 116 张原图。工具无法直接呈现图像，本轮用像素分析、本机 OCR 及浏览器几何断言核对参考图和输出，未做逐张人工目视验收。

### 发行文件 SHA-256

| 文件 | SHA-256 |
| --- | --- |
| `build/harness-browser.zip` | `bcc7ad2d7d43b0ed4c131ae2ca97b50e84dffbcc280060f8e94e25fe316e0a50` |
| 市场 `plugins/haohanyh-harness-enhance.plugin.js` | `d8af5b1be29c067741a5e95c52f86b74df2efcef3d91f27a2f5a60222950a620` |
| 市场 `index.json` | `d7e7ec8a59599d67d0b563a60598c9afcdbc2ad84ebd40ffe5e45ef7fc7317ba` |

ZIP 通过 CRC 校验。21 个运行文件与 `browser-extension/` 逐字节一致。`build/harness-browser.zip`、`dist/static/harness-browser.zip` 与 [8091 提供的下载](http://127.0.0.1:8091/static/harness-browser.zip) 字节相同。市场 `releases/README.md` 列出旧提交和历史文件，已核对主程序全部 12 份审核摘要。保存的插件单文件用于复现升级，界面仍由当前宿主提供。

### 验证边界

- 原始助手验证了未授权状态。正向扩展测试使用临时副本，将两项可选权限放入测试清单的必需权限，并仅为自建测试站增加 `http://localhost/*`。从助手页面发起真实的标签页共享消息，加载两个测试扩展与助手。生产清单保持可选授权与 `activeTab`。无头测试没有操作系统级可选权限弹窗和真实工具栏授权手势，已覆盖应用层不给予管理权限和拒绝操作。临时浏览器实际操作了扩展详情页的「允许运行用户脚本」开关。
- 未实测 Edge、其他桌面浏览器、移动真机、商店发行、企业管理策略、第三方管理器安装环境与外部付费模型。脚本渠道信息来自公开文档。协作脚本往返测试不代表各管理器均已适配。外部启停状态保持未知。
- 取消可阻止未执行的后续动作。已提交的网页操作无法回滚。单次脚本创建的定时器和监听器可能持续到刷新目标页。独立安装的外部脚本需在相应管理器内停用。

## 2026-12-28 官方市场接入复验

公开市场 [haohanyh-community-market](https://github.com/XinYiGou-DevTeam/haohanyh-community-market) 的[索引](https://raw.githubusercontent.com/XinYiGou-DevTeam/haohanyh-community-market/main/index.json)已发布。插件管理页的「已安装」和「发现」都显示官方市场名称和介绍。下方第二期验收描述的是接入前的版本。

- `pnpm type`、`pnpm lint`、`pnpm build` 和 `pnpm test` 通过，236 项测试无失败。四组插件浏览器脚本在 [8091 本机生产页](http://127.0.0.1:8091/#plugins) 运行，覆盖自定义索引、本地文件安装、官方来源加载失败与重试、授权、设置和模拟工具调用。
- 独立 Chrome 上下文读取真实 GitHub 索引，逐一核对当时上架脚本的来源和 SHA-256。安装后验证页面和配置变化。按制作教程在单独副本生成并安装“非空行统计”，两行示例及纯空格输入分别返回 2 和 0。测试未调用付费模型。
- 公开仓库的 [GitHub Actions 检查](https://github.com/XinYiGou-DevTeam/haohanyh-community-market/actions/runs/52292220867)通过。投稿生成器、静态声明检查和摘要生成在本地副本验证，未提交测试投稿。

## 2026-12-28 第二期插件系统验收

本轮基于 `main` 的 `7de610a` 工作树，任务文档的历史基线为 212 项。下面只记录本轮结果。后文旧记录中的真实供应商验证、历史测试数量和预算数据不作为插件上线依据。

### 构建和测试口径

| 检查 | 本轮结果 |
| --- | --- |
| `pnpm type` | 通过，退出码 0 |
| `pnpm lint` | 通过，221 个文件，0 错误、0 警告 |
| `pnpm test` | 235 项通过，0 失败、0 跳过、0 取消，包含原有用例。使用 Node 测试运行器、模拟流、内存文件系统和 fake-indexeddb |
| `pnpm build` | 托管静态版成功输出到 `dist`，主包 `main.ff84b1f0.js`。此项仅验证本地构建 |
| `pnpm start` | 仅使用 [本机生产页](http://127.0.0.1:8091/)。按授权核实并重启项目进程。页面引用的 `static/js/main.6c333efe.js` 返回 200，实际响应字节与 `build/local-8091` 主包的 SHA-256 一致 |
| `git diff --check` | 退出码 0。Git 提示部分文件在 Windows 下有换行转换。JS 文件以 LF 固定并另行核对原件摘要 |
| 范围 | `git diff --exit-code -- server src/services/chat/db.ts` 通过。聊天库版本仍为 13。插件独立库为 `haohanyh-harness:plugins` v1。交付按后续授权推送 GitHub，由 Workers Builds 自动构建。未手动部署、创建 KV 或发布远程索引 |

浏览器使用 Python Playwright 驱动 Chrome 的独立上下文。实际点击、键盘、焦点、iframe、IndexedDB、OPFS 文件读写、滚动、下载和文件输入均在 8091 页面完成。目录选择器返回临时 OPFS 句柄。模型、HTTPS 来源和同步流量由脚本拦截。Passkey 用模拟认证器。浏览器时钟用于推进 60 秒和 180 秒的期限。10 秒绘制超时使用实际等待。所有测试仅使用合成内容。

- 直接运行 [plugin_manager_browser.py](tests/plugin_manager_browser.py)、[plugins_browser.py](tests/plugins_browser.py)、[plugin_lifecycle_browser.py](tests/plugin_lifecycle_browser.py)、[plugin_sync_browser.py](tests/plugin_sync_browser.py)。例如在仓库根目录已有 8091 服务时执行 `python -B tests/plugins_browser.py`。同步脚本用两个隔离上下文，通过标准输入输出调用 Node 子进程中的真实 [Worker](worker.js) 和内存 KV，不另开服务。浏览器测试覆盖 POST，OPTIONS 预检由 Node 路由测试单独验证。
- 既有回归包括 [harness_browser.py](tests/harness_browser.py)、[workspace_browser.py](tests/workspace_browser.py)、[permission_confirmation_browser.py](tests/permission_confirmation_browser.py)、[chat_memory_browser.py](tests/chat_memory_browser.py)、[work_details_browser.py](tests/work_details_browser.py)、[page_ownership_browser.py](tests/page_ownership_browser.py)、[settings_browser.py](tests/settings_browser.py)。页面所有权脚本在隔离上下文补充空的模拟 profiles 响应。截图输出至临时目录，测试后清理。
- 另调用 [model_selection_browser.py](tests/model_selection_browser.py) 的 `check_mobile_api_key`、`check` 和 [composer_model_browser.py](tests/composer_model_browser.py) 的 `check`，传入同一 8091 地址。未运行它们自带的临时 HTTP 服务器。共 13 个脚本的上述场景通过。覆盖中文、英文、浅色、深色、跟随系统以及桌面和 320、360、375、390 像素等视口。

### 分阶段证据

| 编号 | 结果 | 验证方式和观察 |
| --- | --- | --- |
| A01 | 通过 | 浏览器验证空列表、全停用无闲置实例，未配对不发同步请求。全停用后有目录仅声明原四工具，系统提示无插件段。设置、模型、草稿、分支、搜索、工作过程和权限见上列回归与 [Harness 测试](tests/harness.test.ts)。生图和图片、提示词自动保存由 [workspace.test.ts](tests/workspace.test.ts) 模拟接口及内存文件系统验证 |
| A02 | 通过 | 浏览器无选择器、无目录仍能打开页面并调用无目录依赖的工具，目录工具未声明，文件请求被拒。模拟流验证未知能力、手动关闭、重新启用和进阶文字请求 |
| A03 | 通过 | 浏览器用仓库原件选择、拖放、直链和索引安装。本地文件安装时逐个核对 SHA-256。取消不留已安装项和实例。检查重复注册、非法字段、超限、保留名、同名工具和同 ID 异源 |
| A04 | 通过 | 浏览器 OPFS 验证目录与文本分页。长 Unicode 行、无末尾换行、二进制和受保护路径的样例统计为 3 行、跳过 1 项。另一组 552 个条目、两个各 2,001 行的文件统计为 4,002 行。越界和 50 KiB UTF-8 上限见 [插件宿主](tests/plugin-host.test.ts) 和 [工具测试](tests/plugins.test.ts) |
| A05 | 通过 | [harness.test.ts](tests/harness.test.ts) 走真实聊天 store 和四套适配器，模拟模型流和插件执行器。OpenAI Chat、Responses、Messages、Gemini 均验证声明到最终回答。核对分片、签名、托管搜索、超限重试、续写、重新生成和分支。另见 [协议](tests/protocols.test.ts)、[推理和排序](tests/reasoning.test.ts)。实际沙箱和文件写入由浏览器模拟 Chat 流验证 |
| A06 | 通过 | 浏览器比对调用信息、系统提示和请求。单元和集成测试验证 64 工具、64 KiB 声明预算、窄窗口下 8 对调用、过长结果与提供商超限重试。混合观察逐对筛选，换目录或撤权后旧观察、摘要缓存和卡片数据不进入新请求，见 [plugins.test.ts](tests/plugins.test.ts) 和 [chat-context.test.ts](tests/chat-context.test.ts) |
| A07 | 通过 | 浏览器检查嵌套和页面写入的询问、拒绝、允许、完全权限及最终文件内容。两个并行会话绑定不同 OPFS 目录，停止排队调用后仅原目录写入。等待确认时停用、关目录、切换标签所有权和到期均未改文件。只读权限和操作前授权复核另有单测 |
| A08 | 通过 | 浏览器检查探测无全局 host、不透明来源、CSP、文本展示、卡片禁用六类操作、自身导航后销毁、停用在途请求、迟到响应、渲染与工具计时。错误来源、编号、未知方法、重复结算及过期消息由 [RPC 测试](tests/plugin-host.test.ts) 验证 |
| A09 | 通过 | 浏览器模拟 HTTPS 和会话模型，验证费用确认、草稿拒绝、追加、原附件保留和手动发送。单测核对精确来源、无凭据、拒绝跳转、大小、锁定与连接修订，单次 5、单回复 12 次模型额度和单列 Token，未嵌入历史或递归工具 |
| A10 | 通过 | 两张 SVG 卡分别显示 3、4 个文件，滚出销毁、滚入重建。关闭目录、改绑目录及模拟浏览器撤权后仅显示静态结果，重新绑定原目录并恢复授权后两张图表重新绘制。浏览器检查侧栏「开启新对话」下方独立入口、通用设置移除插件分组、管理页直达、前进后退、同会话返回、后台回复、折叠侧栏、移动抽屉、焦点、语言、主题、卡片与页面调整尺寸及小屏宽度 |
| A11 | 通过 | 浏览器验证四种配置在线生效与重载、禁用中止、卸载删除私有数据、同来源重装保留配置、无插件重载后静态历史可读，模拟插件库打开失败后继续聊天。fake-indexeddb 验证插件和目录隔离、覆盖差额和 1 MiB 事务限额 |
| A12 | 通过 | 浏览器更改隔离测试库的缓存，拒绝运行。模拟源离线使用已核验缓存，检测同版本变更、升级权限、取消保持暂停和重新授权，原地址替换为无效脚本也暂停。已停用的 1.0.0 升级到 1.0.2 后和刷新后均保持停用。切换索引、旧请求迟到、刷新、持久化、清除索引、摘要不符和失败恢复均已验证 |
| A13 | 通过（模拟） | 双上下文、真实 Worker 路由及内存 KV 验证既有项目、配对、待确认不取脚本、本机拒绝、开关、卸载重装、两端离线修改、重试、换码中断恢复和重新配对。停用操作在另一端确认弹窗打开期间到达，旧确认被拒绝，再次检查后按停用状态安装。解绑后开启空名单不会带入旧名单待确认项。[plugin-sync.test.ts](tests/plugin-sync.test.ts) 另验证乱序、重复、分页、延迟、同代卸载优先及撤销传播前后 |
| A14 | 通过（模拟） | Node 调用 Worker 路由核对部署来源、预检、错误码、无绑定 503、鉴权、实际 65,536 和 65,537 字节边界、限流、静态资源和 profiles。原有 [worker_proxy.test.ts](tests/worker_proxy.test.ts) 同步通过 |
| A15 | 通过 | 双上下文 JSON 导出、预览、合并、重复导入和待确认。手动导入和同步的相同文件只显示一条，停止同步恢复独立导入项，已安装插件保留。四协议含插件回复均实际写入并读回 ZIP，保留回答正文，省略本地工具块、授权与卡片数据。旧快照可缺省，导入未触发调用 |
| A16 | 通过 | 两种构建、上述规定命令、状态检查、当时的索引与脚本实际字节校验通过。双语 README、[开发指南](examples/plugins/README.md)、[运行时说明](RUNTIME_CONTEXT.md)、双语隐私和协议已核对，两套构建的法律页面均含插件条款 |

### 插件管理页复验

按后续需求，安装、发现、授权、配置、更新、卸载、同步与列表备份统一从侧栏「插件」进入。配置表单也能在支持配置的插件运行页打开。管理页链接为 [#plugins](http://127.0.0.1:8091/#plugins)，链接不能指定脚本或执行插件。浏览列表不执行脚本。实测 2560 像素桌面下主栏宽 960 像素，320、360、390 像素下无横向溢出。插件页与设置页的双语测试均已更新。

迁移后双端测试中同时出现待确认条目和添加弹窗的「检查插件」按钮，新测试也曾同时匹配工作模式和通用设置两组标签。将定位分别限定到对应弹窗，保留原有功能断言后复验通过。

### 回归期间修正

- 追加复核在旧本机包实际复现三项遗漏。手动更新曾将已停用插件重新启用，关闭工作区后两个文件卡片 iframe 仍在运行，解除配对后远端待确认记录仍出现在新名单中。已修复并通过 [生命周期浏览器测试](tests/plugin_lifecycle_browser.py) 和 [双端模拟同步](tests/plugin_sync_browser.py) 复验。文件访问使用临时 OPFS，额外用模拟的目录权限查询结果检查失去和恢复授权。独立导入与配对记录隔离另有 fake-indexeddb 回归用例。
- 原设置脚本的模拟认证器缺少注册扩展结果和完成设置动作，且尝试在已失效的旧页改设置。改用最新页操作，仍检查旧页不可操作、跨页传播和完整验证次数。模型输入栏脚本的中文场景仍断言英文等级，已按现有本地化逐项更新。768 像素进阶布局曾换行，收紧权限按钮间距后原几何断言通过。
- 进阶模拟连接补充已启用的图片模型，附件样例显式声明视觉能力。处理重复注册、确认焦点、移动端滚动、实例取消及排队停止。快速点击新建 iframe 控件偶发未命中，测试先核对焦点或悬停，再验证实际请求、弹窗关闭和文件内容。最终构建复测通过。
- 补测执行后遇到 `context_length_exceeded`，重试只裁短已配对文本。续写产生新调用 ID 时，同一问题已提交的同名同参数操作仍只执行一次。

### 部署边界和未验证项

[部署配置](README.zh-CN.md#可选的列表同步)需要专用 `PLUGIN_SYNC_KV` 的真实命名空间 ID。仓库未绑定。`PLUGIN_APP_ORIGIN` 默认允许 `https://chat.567890123.xyz`，另允许 `http://127.0.0.1:8091`。构建期 `PLUGIN_SYNC_ORIGIN` 的本机默认值为上述 HTTPS 服务，托管版默认本身的 HTTPS 来源，可自定义或设为 `off`。当时尚未发布远程索引。

KV 名单和操作按创建起 180 天固定到期。可见性和旧码撤销传播可能超过 60 秒。仅验证了模拟延迟与到期设置。尚未验证真实 KV 绑定、跨地区传播、流量下的限流、实际到期、线上 CORS、第三方托管来源、收费模型、实体认证器及真实移动设备。部署后应使用隔离数据复核这些项目。沙箱不能保证拦截所有外联、自身导航或抢占同步死循环。路径过滤不能识别文件内所有秘密。

## 2026-12-16 本地模型规格表复验

- [模型测试](tests/models.test.ts)逐条检查本地表中的 473 条 OpenRouter 记录和 54 条硅基流动对话记录。模拟连接把输入、输出和窗口降至 1、1、3 后，预算仍与只有 ID 时一致。已核对旧缓存、导入元数据、用户手动值、窗口余量和别名隔离。
- [Chrome 模型目录回归](tests/model_catalog_browser.py)在 8091 生产页面拦截所有模型请求。模拟连接将 `deepseek-flash` 的窗口、输入、输出分别报为 8192、512、4096。详情显示本地窗口 1048576、可用输入 602931 和自动输出 393216。刷新为仅含 ID 的目录后值保持一致。保存手填 4096 再重载仍保留，单独恢复输出后输入预算保持 200000。捕获的 Chat 请求中 `max_tokens=393216`。未使用真实密钥生成内容。
- [中英文设置回归](tests/settings_browser.py)覆盖手动设置窗口 32000、输出 6000 后可用输入 24400，再设置独立输入上限 22000 后有效输入缩小为 22000。下方较早的报告记录当时版本的预算行为。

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

教程表单展示三种协议，源码的模型发现还处理 Gemini。本项目按 Web 弹窗适配列表、状态、编辑、折叠和保存，加入每个密钥的实时发现和双模型路由。界面沿用 Haohanyh Harness 的主题变量和公共按钮。源码独立实现，未复制 DeepSeek Harness 的资源。完整源码路径、许可、协议认证和存储结构见[提供商指南](MODEL_PROVIDERS.md)。

### 能力数据和请求

- 用户保存的参数需满足已知硬限制。网关声明和实际调用记录按连接隔离。精确版本规格来自厂商资料与 Harness 明确记录。家族预算是应用目标。未确认上限显示未知，未知兼容模型默认 32768 / 4096。
- GPT、Claude、Gemini 目标为 65536 / 8192，OpenAI o 为 49152 / 16384，DeepSeek 和 Seed 为 49152 / 6144，GLM 为 49152 / 8192，Kimi 为 98304 / 8192，MiniMax 为 65536 / 12288，Qwen 和 Doubao 为 32768 / 4096。Flash、Mini、Turbo、Lite 降至最多 32768 / 4096。对已知窗口预留输出与 5% 余量，再计入系统指令、文件和素材开销，按完整轮次裁剪历史。当前问题本身过长时会阻止请求。
- 采用 `reasoning_effort`、`reasoning.effort`、`thinking.type`、`thinking.budget_tokens`、`output_config.effort`、`enable_thinking` 和 `generationConfig.thinkingConfig.thinkingBudget` 等协议对应字段。自动模式省略可选思考字段。仅在已确认的协议、主机、目录或手动配置范围内启用。Kimi K3 的历史推理仅回传至相同官方连接和模型。[能力文档](MODEL_CAPABILITIES.md)给出每个家族的参数、来源和实际映射。

### 语音清理和数据兼容

- 删除 `src/services/api/speech.ts`、`src/services/speech/readAloud.ts`、`ReadAloudButton.tsx`、`ReadingBars.tsx` 及样式。保留工作区已有的 `recorder.ts`、`VoiceButton.tsx`、`Spectrum.tsx`、`useVoiceInput.ts` 和相关样式删除结果。
- 移除朗读音色选择、朗读和停止操作、播放动画、专用图标、组件引用、国际化文案、语音类型、状态和 API。核对服务端路由、依赖和输入权限，未发现需保留的语音实现。普通附件类型和 Markdown 支持继续保留。启动时通过存储迁移清理旧的 `chat-demo:tts-voice` 偏好，不清空站点数据。
- 配置键统一使用 `haohanyh-harness:` 前缀。旧的 `chat-demo:` 和 `haohanyh:` 键会在启动时迁移，已有新配置优先，写入成功后才清理旧键，重复迁移不改变结果。旧的地址组合键迁移至对应连接，同地址旧配置缺乏 Key 归属时优先原选中连接。旧快照无法区分恰好等于原默认值的手动设置，迁移时会让这部分值回到自动。具体判定及复核方式见[迁移说明](MODEL_PROVIDERS.md)。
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
