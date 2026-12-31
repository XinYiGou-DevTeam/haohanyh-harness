<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/haohanyh-harness-dark.png">
    <img src="docs/assets/haohanyh-harness.png" alt="Haohanyh Harness" width="336">
  </picture>
</h1>

English | [简体中文](README.zh-CN.md) · [Plugin development](examples/plugins/README.md) · [Providers](MODEL_PROVIDERS.md) · [Model capabilities](MODEL_CAPABILITIES.md) · [Verification](VERIFICATION.md)

Haohanyh Harness builds on [DeepSeek Chat Demo](https://github.com/deepseek-ai/chat-demo) and [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH). It supports streaming chat, image generation and model-directed illustration during conversations.

Inspired by [DSH’s approach to plugin development](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/index.md), our plugin system lets developers register tools for the agent and add standalone pages in a single JavaScript file. [Qoder’s custom model selector](https://docs.qoder.com/qoder/model-selector) informed our model management interface. [CC Switch](https://github.com/farion1231/cc-switch) and other agent tools inspired how we handle provider switching and configuration transfers.

The interface uses React, TypeScript, Rspack and Zustand. Chat history and images are stored in the current browser’s IndexedDB.

## Run locally

A single checkout is enough for local startup and Cloudflare Workers Builds. Without a local market checkout, the first build fetches both reviewed Enhance pages from a [fixed market commit](https://github.com/XinYiGou-DevTeam/haohanyh-community-market/commit/c4d2bd2f38b141d44513a9ea6f0660a557392e80). Only local builds also include the plugin fixture. Verified downloads are cached in `build/enhance/` and checked against the host's SHA-256 pins on every build. For offline builds, place the matching `haohanyh-community-market` checkout beside this repository or set `ENHANCE_MARKET` to its root. A missing or changed file in the selected checkout stops the build.

Install Node.js 22.12 or newer and pnpm. On Windows, double-click [start.cmd](start.cmd). It installs missing dependencies on first use. Keep the window open while using the app.

You can also run the following commands in the repository root. After installation, `pnpm start` builds the local app and starts the Node.js server with API forwarding in one step. Use `pnpm build` for a separate static deployment.

    pnpm install --frozen-lockfile
    pnpm start

Open [the local app](http://127.0.0.1:8091/). The production service always listens on `127.0.0.1:8091`. For development, run `pnpm dev` only when needed. Development uses `127.0.0.1:8092`. Browser data is isolated by origin, including the port.

## Deploy to Cloudflare Workers

The `flow-mythos` Worker serves [the live app](https://chat.567890123.xyz/). Sign in to the Cloudflare account that manages the domain and run `npx wrangler@4.175.0 deploy` from the project root. Add `--dry-run` to check the build without publishing. For a different site, change the Worker name and domain in [wrangler.jsonc](wrangler.jsonc) first.

Wrangler runs `pnpm build` and publishes [worker.js](worker.js) and `dist/`. The deployed Worker forwards any trusted HTTPS provider through same-origin API routes, so custom providers do not need browser CORS support. The browser supplies the provider key with each request. The Worker does not persist it and only allows the API methods used by the app. Local `.env` settings and chat history are not migrated to the deployment.

## Connections and privacy

The app starts without active connections or credentials. Under **Settings → Models & API → Add provider**, choose **Third-party provider** for a preset service or gateway. Choose **Custom model API** to enter a unique provider ID, protocol and trusted base URL. The display name defaults to the ID.

Check the URL and enter your API key to load the catalog automatically. Use **Fetch available models** to search and select models. To skip automatic discovery, click **Add model** before entering the key and paste full model IDs separated by commas or line breaks. Manual entries merge with your selection and duplicates are removed. Choose a chat or image model next to the message input after saving.

You can also define any number of local providers in the root `.env` using the `PROVIDER_<ID>_NAME`, `PROVIDER_<ID>_BASE_URL` and `PROVIDER_<ID>_API_KEY` fields shown in [.env.example](.env.example). Optional fields select the protocol and declared vision models. Restart the local server after editing `.env`. Keep `.env` private and do not expose the single-user service publicly.

Multiple connections can share a URL. Both `pnpm start` and `pnpm dev` automatically forward custom API requests and the corresponding key through the local Node.js server. The Cloudflare deployment also forwards all HTTPS provider endpoints through its same-origin Worker. Other static deployments use direct browser requests and require CORS. Custom keys stay in memory by default. Reenter the key after reloading, switching presets or changing the destination URL.

On devices that support WebAuthn PRF, enable **Settings → Data → Save keys in this browser** for encrypted storage. By default, tabs on the same origin share access without a time limit until the last site tab closes, the browser exits or the computer shuts down. Choose **Closing this page** to unlock each tab separately, including after reloads. The optional time limit starts at passkey verification. Changes to either setting apply immediately without verification. Turning off storage requires confirmation after five seconds and deletes the encrypted copies. Unlocked keys stay in the current page's memory until it reloads or closes.

Choose a preset or a custom endpoint for OpenAI Chat, OpenAI Responses, Anthropic Messages or Gemini GenerateContent. Enter a trusted HTTPS or loopback HTTP base URL. A bare host defaults to `/v1`. Include any explicit provider prefix, such as `/api/v1` or `/openai`, and omit endpoints such as `/chat/completions`. Images use the OpenAI-compatible generation and edit endpoints. Enter the original model alias manually if discovery fails.

Expand **Model catalog** to change visibility, input budgets and supported reasoning options. Click a label or drag the slider to choose one of four input budgets. Inline changes save automatically. The app looks up context, input and output limits by model ID in a bundled table and ignores lengths reported by the live connection. Click a model name to inspect the effective input budget, set lower limits or **Restore automatic output**, then click **Save**.

**Refresh** and **Test connection** only retrieve the catalog. Click a protocol on the right to check one model or use **Auto-detect** for the current search results. By default, four text models run concurrently. Choose 1 to 8 per connection. Each model tries Chat Completions, Responses or Anthropic Messages in sequence until one works. Native Gemini connections use Gemini. OpenAI Images checks run one at a time and generate one image each. Requests may incur charges. Passing models are checked automatically. Failed models are unchecked with a reason on the right. In **Select models**, click **Update list** to apply the results.

The upgrade migrates stored settings on the same origin. Old snapshots did not record whether a default value had been entered manually, so check any overrides that exactly matched the former defaults.

## Transfer model and API assets

Open **Settings → Data → Model & API assets** to import or export selected providers and models. The connection list and model catalog use pagination without scrollbars.

- **Native JSON** preserves the full model catalog, enabled models, aliases, defaults, manual capabilities and model parameters.
- **CC Switch SQL** reads and writes provider configurations. Back up CC Switch first because its SQL import replaces the entire database, including prompts and MCP settings. Export includes enabled models. OpenAI Chat providers require CC Switch's local proxy for Codex.
- **Magpie** imports encrypted `.magpie-backup` files and `providers.json`, and exports passphrase-encrypted provider backups. Magpie updates providers with matching IDs.

Keys are excluded from exports by default. Including custom keys requires an explicit choice. JSON and SQL contain those keys in plaintext, while Magpie encrypts them. Managed server keys are always excluded and need to be entered in the destination tool. Managed connections without a public upstream URL are skipped.

Import previews connections before saving and makes no provider requests. Matching URLs, protocols and credentials merge while retaining existing settings. Different credentials stay separate. Imported keys follow the browser key storage setting. Connection metadata and model settings are saved locally. Desktop formats preserve the fields supported by each tool, so keep a native JSON backup for complete restoration. See the [provider guide](MODEL_PROVIDERS.md) for details.

## Using the modes

Choose Chat, Image or Advanced before sending your first message. Sending it locks the mode and displays it beside the conversation title. You can still change models and image settings. Select **New chat** to switch modes. Older conversations use the mode of the first turn, defaulting to Chat if that turn has no recorded mode.

Chat and Advanced use the start of your first message or the attachment name as a temporary title. When the first turn completes successfully, the app saves the short title if the model returned one with its reply. This takes no extra request. Follow-up messages keep the existing title, and you can rename the chat even while the reply is streaming.

Each conversation remembers its model and provider connection. Advanced mode remembers the chat and image models separately. Changing a model in an existing conversation saves the choice immediately for the next turn and leaves other conversations and new chat defaults unchanged. Older conversations use the last recorded model. If that model or connection is unavailable, choose another in the message box.

- Chat streams replies with progressive Markdown rendering, branches, syntax highlighting, math and Mermaid. Press Enter to send or Shift + Enter for a new line.
- Image creates a new turn for each request and supports one PNG, JPEG or WebP reference for multipart editing. Expand an image's details for the prompt, model, dimensions and local storage status. Download images that cannot be saved locally.
- Advanced normally lets the chat model decide when to draw, using the first image from the latest batch on the current branch. Click **继续聊图** under an image to edit it on every completed turn, even when the chat model replies in plain text. The first new image becomes the next reference. Failed edits keep the previous reference. Say “text only” to skip a turn or click **退出连续生图** to return to drawing on demand.

Continuous drawing requires an image model that supports editing. It receives the reference image, even when a text-only chat model receives just the prompt. Vision-enabled OpenAI chat models can receive the image too. When combining providers, the selected services can receive related text or images.

Generation is billed by actual output count. Stopping the client may leave a billable request running. Retrying a failed task reuses its idempotency key with the original connection. Check provider usage after the 24-hour replay window. Export both the chat ZIP and image JSON before moving origins or clearing storage. Importing a chat ZIP replaces the existing conversations and attachments. Model settings are only partially preserved in chat archives.

## Skills in Harness Enhance

Install and enable **Haohanyh Harness Enhance**. In the sidebar, open **Harness Enhancements → Skills** to create a skill or import a local `SKILL.md` file. Save and enable it. You can also type `/skills` and select **Manage skills** to open this tab. Until the plugin is installed, enabled and verified, `/` is plain text. In Chat or Advanced, type `/skill-cre`, press Enter or Tab or click a match, then continue typing. For example, **/skill-creator** Help me create a skill for organizing meeting notes. Press Esc to dismiss suggestions and keep the text.

Open **Harness Enhancements → Settings** next to **Usage** to customize `/`. Slash commands, skill invocation and `/skills` are on by default. You can enable `/mcp`, `/extensions`, `/scripts`, `/sessions`, `/usage` and `/settings` individually. A page shortcut opens the corresponding tab, keeps your draft and sends no message. Turning off skill invocation or all slash commands pauses selected skills until you turn them back on.

Each chat remembers its own selection. Active skills reappear in the composer after sending. Place the caret immediately after a bold reference and press Backspace to remove it. Review each file before use. Its instructions are sent to the model at user priority.

## Tools and plugins

Select **Plugins → Discover** in the sidebar or open the [local plugin manager](http://127.0.0.1:8091/#plugins). The default marketplace, [haohanyh-community-market](https://github.com/XinYiGou-DevTeam/haohanyh-community-market), includes [a plugin tutorial](https://github.com/XinYiGou-DevTeam/haohanyh-community-market/blob/main/docs/create.md) and [submission instructions](https://github.com/XinYiGou-DevTeam/haohanyh-community-market/blob/main/CONTRIBUTING.md). Try **文字统计** (text statistics) first. Click **Inspect plugin**, check the source, version, SHA-256, tools and permissions, then approve installation. Open it from the sidebar without a model or folder. A model cannot install a plugin.

Browsing fetches the [public index](https://raw.githubusercontent.com/XinYiGou-DevTeam/haohanyh-community-market/main/index.json). Inspection downloads the selected script. If the official index is unavailable, the app shows [four offline examples](examples/plugins/README.md). You can also choose **Manage sources → Offline examples**. These install as local files and stay on this device. Use **Manage sources** to load or clear a trusted HTTPS index. Use **Add plugin** to select or drop a single UTF-8 `.js` file, or enter an HTTPS link that allows cross-origin reads.

- In **Installed**, use the switch to enable or disable a plugin. Expand **Configure** or **Details** to check for updates or uninstall. Enabled plugins with a page appear directly below **Plugins** in the sidebar. Plugins with preferences also expose **Configuration** on their own page. After opening the plugin manager from the sidebar, use the browser’s Back button, press Esc or select a session to return to chat. Chat and Advanced text turns offer tools only on routes with confirmed tool support. Pure calculations can work without a folder. File access needs the initiating session's authorized workspace. Full access waives only the confirmation for permitted writes. Draft suggestions require approval and manual sending.
- Inspection runs registration code in a sandbox without host privileges. Treat third-party code as untrusted. Tool text, network access and model calls can send file contents off the device. Model requests can incur charges. Path filters miss secrets inside ordinary files. Keep secrets out of plugin URLs, configurations and authorized folders. Back up important files first. See the guide for browser isolation limits.
- Local and hosted sites have separate browser storage. Cached bytes are checked on every launch of a plugin. The app checks enabled plugins from the official market and third-party sources at startup, on reconnect and when you return on a new day. Each plugin can show one update reminder per day. Choose **Later** to keep using the installed version or **Update** under **Plugins → Installed** to review it anytime. If the installed version falls below the [author’s minimum](examples/plugins/README.md#发布更新与最低版本), the app pauses that plugin and shows a separate notice. Verified copies that meet the requirement remain usable offline. Select **Review update**, check the source, version, digest and permissions, then select **Confirm update**. Reselect the file for a local update. Updates preserve the enabled or disabled state. Disabling leaves readable history. Cards with file observations render dynamically only while the original session has access to its original folder. Uninstall removes code and approval, retains configuration and offers to delete private data. Chat ZIPs omit plugin packages, private storage and grants.

### Harness Enhance

**Haohanyh Harness Enhance** is at 1.0.7.1. The first frame uses the active theme, even when the system and app use different modes. The host verifies each supported release by exact ID, source, permission set and SHA-256, then caps features to the installed plugin version. Reviewed older releases keep only their versioned capabilities. See the [versioning and recovery guide](docs/HARNESS_ENHANCE_VERSIONING.md). Update the host before installing. Open **Plugins → Discover**, search for `Haohanyh Harness` and review the permissions before installing. For offline installation, import the original `plugins/haohanyh-harness-enhance.plugin.js` from the matching market checkout through **Add plugin**. Select **Harness Enhancements** in the sidebar to manage MCP servers, skills, extensions, userscripts, chats, usage and settings.

The market maintains the seven tabs under `haohanyh-harness-enhance/src/`. Harness verifies the full archive and each internal file, runs it in an opaque iframe, and exposes host API 1.0.0 through a dedicated port. Install the updated host first, then approve the 1.0.7 → 1.0.7.1 update. The host keeps IndexedDB version 3 and Enhance schema 1. No reinstall or cache reset is needed. Chat, project and workspace identities remain authoritative in Harness. After initial verification, cached pages work without the market. Source changes and compatible downgrades require explicit consent.

See the [browser assistant guide](browser-extension/README.md#english) for Chrome and Edge setup, page permissions, the nine userscript channels and AI review. Local scripts can be edited and exported without the assistant or a model. Upgrades through 1.0.7.1 preserve existing skills, chat selections and browser data. Older plugin versions receive only their reviewed host capabilities. The assistant is versioned separately at 1.0.6. Disabling or uninstalling preserves them unless you explicitly delete private plugin data during uninstall. See the [installation guide in Chinese](RUNTIME_CONTEXT.md#harness%E5%A2%9E%E5%BC%BA).

### Optional list sync

**Sync & list backup** supports JSON export and previewed import without a service. Only public HTTPS plugin IDs, sources, versions, digests and desired switches are shared. File installs, loopback URLs and links with a query are skipped. New or changed entries need local inspection and approval. Sync is off by default. With a service configured, enable it on one device and enter its code on another to pair. Anyone holding the code can read and change the list. Use **Sync now** to retry. Stopping clears this browser's pairing, queued changes and pending entries from that list. Installed plugins and independent JSON imports stay. A matching import and synced entry share one review row. The import remains available after unpairing. Rotating migrates the list and requires other devices to pair again. Retry a failed migration.

No online KV namespace is bound in this repository. To enable sync, create a dedicated Workers KV namespace in Cloudflare. Add these top-level entries to [wrangler.jsonc](wrangler.jsonc), replacing the comment with the quoted real ID from the dashboard. Set the hosted HTTPS app origin and keep the existing assets, routes and build settings. An unbound Worker returns 503 for sync requests. Local installation and list files remain available.

```jsonc
"kv_namespaces": [{ "binding": "PLUGIN_SYNC_KV", "id": /* insert the quoted namespace ID here */ }],
"vars": { "PLUGIN_APP_ORIGIN": "https://chat.567890123.xyz" }
```

Only the configured app and `http://127.0.0.1:8091` may call `/_hm/plugin-sync/`. The build variable `PLUGIN_SYNC_ORIGIN` is independent of model connections. Local builds default to `https://chat.567890123.xyz`. Hosted builds use their own HTTPS origin. To override it, set a trusted HTTPS origin without a trailing slash or use `off` to disable, then rebuild. Credentials are scoped to the service origin.

Lists and operations expire 180 days after list creation. Cross-region visibility and old-code revocation may take 60 seconds or longer. Stopping or rotating does not immediately erase remote records. Verify the actual binding, CORS preflight, pairing, rate limits, expiration and revocation across regions after deployment. See [verification notes](VERIFICATION.md).

## Long chat memory

Chat uses the selected branch of the current conversation. Short chats send the original usable turns. When memory is used, expand **Chat memory** above a reply to inspect the summary, partial summary or excerpts included in that request. The browser keeps the original messages. Edits and alternate replies retain their own branches.

Choose a mode under **Settings → General → Long chat memory**.

- **Auto** (default) asks the selected model on the current connection to summarize older turns when needed. It prioritizes preferences, corrections, exact values, paths, decisions and unfinished work. Each generation can make one extra, potentially billable summary request. It includes text, possibly filenames and brief paired tool observations. It excludes file contents as attachments, reasoning blocks and tool definitions. If summarization fails, Chat keeps the original turns when they fit and falls back to local excerpts otherwise.
- **Local excerpts** selects passages in the browser using the current question and cues such as user corrections. It skips the summary request and ignores saved model summaries. In both modes, the answer request sends the selected context to the current provider. Keep this in mind when changing connections.

This adapts [DeepSeek Harness compaction](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/packages/compaction/compaction-basic/README.md). Chat estimates available space from the model window, input budget, output reserve and request overhead. Above 80% of the effective input budget, it first shortens large tool results, then compacts earlier turns as needed. It targets 32% for recent complete turns and keeps the current question and continuation prefix separately. If the provider reports context overflow before output starts and history can be reduced, Chat retries once with less history.

Summaries persist locally with replies, survive reloads and merge with newer turns on subsequent compaction. If space allows, each follow-up also retrieves matching passages from the original covered turns. For example, asking about the ledger location may recover a file path omitted from a summary. A larger window restores original turns when they fit below the threshold. Chat ZIP archives omit derived memory, which is rebuilt on demand after import. Summaries and keyword searches can miss details. If the current input alone is too large, shorten it, reduce the output limit or select a larger window.

## Checks

    pnpm type
    pnpm lint
    pnpm test
    pnpm build

With the service on port 8091, run `python -X utf8 tests/chat_memory_browser.py` using Chrome and Python Playwright. Mock endpoints exercise summary reuse, retrieval, cancellation, historical file uploads and overflow recovery.

With the local server running, Chrome and Python Playwright can run `python -X utf8 tests/local_gateway_browser.py` to test model discovery and streaming against a local fixture without real credentials.

After `pnpm build`, run `python -X utf8 tests/model_assets_browser.py` with Chrome and Python Playwright to check asset transfers, pagination and small-screen layouts. It starts its own static server, uses isolated browser storage and blocks unexpected network requests.

With a running local service, Google Chrome and Python Playwright, run `python -X utf8 tests/settings_browser.py` for an isolated bilingual UI check. The script mocks provider profiles and catalogs, then verifies provider persistence and uses simulated conversation responses.

See [verification notes](VERIFICATION.md) for live coverage and limitations.

## Open source and the official service

The [MIT License](LICENSE) permits modification, commercial use and self-hosting. Retain the copyright and permission notices in all copies or substantial portions. See the [license overview](legal/en-US/license.md).

The [User Agreement](legal/en-US/terms.md) and [Privacy Policy](legal/en-US/privacy.md) cover the official online service operated by 芯异构（福州）信息科技有限公司. Its terms do not limit MIT rights. Independent operators should provide their own disclosures reflecting their identity, relay, logging and storage practices.

Open **Settings → Terms & Privacy** for the English and Chinese documents. The build turns the Markdown files in `legal/` and the root `LICENSE` into standalone pages under `static/legal/`. No model setup is needed to read them.

## Acknowledgments

Special thanks to the contributors to [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) and [DeepSeek Chat Demo](https://github.com/deepseek-ai/chat-demo), and to the DeepSeek AI team (Hangzhou DeepSeek Artificial Intelligence Basic Technology Research Co., Ltd.). We also thank the [Qoder](https://qoder.com/) and [CC Switch](https://github.com/farion1231/cc-switch) teams for inspiring the design of our model and provider settings.
