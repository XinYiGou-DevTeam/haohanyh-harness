# Haohanyh AI

English | [简体中文](README.zh-CN.md) · [Goal](GOAL.md) · [Providers](MODEL_PROVIDERS.md) · [Model capabilities](MODEL_CAPABILITIES.md) · [Verification](VERIFICATION.md)

This fork of [DeepSeek Chat Demo](https://github.com/deepseek-ai/chat-demo) supports streaming chat, image generation and model-directed illustration. It uses React, TypeScript, Rspack, Zustand and IndexedDB.

## Run locally

Install Node.js 22.12 or newer and pnpm. On Windows, double-click [start.cmd](start.cmd). It installs missing dependencies on first use. Keep the window open while using the app.

You can also run the following commands in the repository root. After installation, `pnpm start` builds the local app and starts the Node.js server with API forwarding in one step. Use `pnpm build` for a separate static deployment.

    pnpm install --frozen-lockfile
    pnpm start

Open [the local app](http://127.0.0.1:8091/). The production service always listens on `127.0.0.1:8091`. For development, run `pnpm dev` only when needed. Development uses `127.0.0.1:8092`. Browser data is isolated by origin, including the port.

## Deploy to Cloudflare Workers

The `flow-mythos` Worker serves [the live app](https://chat.567890123.xyz/). Sign in to the Cloudflare account that manages the domain and run `npx wrangler@4.175.0 deploy` from the project root. Add `--dry-run` to check the build without publishing. For a different site, change the Worker name and domain in [wrangler.jsonc](wrangler.jsonc) first.

Wrangler runs `pnpm build` and publishes [worker.js](worker.js) and `dist/`. The deployed Worker forwards any trusted HTTPS provider through same-origin API routes, so custom providers do not need browser CORS support. The browser supplies the provider key with each request. The Worker does not persist it and only allows the API methods used by the app. Local `.env` settings and chat history are not migrated to the deployment.

## Connections and privacy

No model providers are preconfigured by the application. Add connections under Settings → Models & API, or define any number of local providers in the root `.env` using the `PROVIDER_<ID>_NAME`, `PROVIDER_<ID>_BASE_URL` and `PROVIDER_<ID>_API_KEY` fields shown in [.env.example](.env.example). Optional fields select the protocol and declared vision models. Restart the local server after editing `.env`. Keep `.env` private and do not expose the single-user service publicly.

Add a trusted provider under Settings → Models & API, then choose a chat or image model next to the message input. Multiple connections can share a URL. Both `pnpm start` and `pnpm dev` automatically forward custom API requests and the corresponding key through the local Node.js server. The Cloudflare deployment also forwards all HTTPS provider endpoints through its same-origin Worker. Other static deployments use direct browser requests and require CORS. Custom keys stay in memory by default and need to be reentered after a reload.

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

## Checks

    pnpm type
    pnpm lint
    pnpm test
    pnpm build

With the local server running, Chrome and Python Playwright can run `python -X utf8 tests/local_gateway_browser.py` to test model discovery and streaming against a local fixture without real credentials.

After `pnpm build`, run `python -X utf8 tests/model_assets_browser.py` with Chrome and Python Playwright to check asset transfers, pagination and small-screen layouts. It starts its own static server, uses isolated browser storage and blocks unexpected network requests.

With a running local service, Google Chrome and Python Playwright, run `python -X utf8 tests/settings_browser.py` for an isolated bilingual UI check. The script mocks provider profiles and catalogs, then verifies provider persistence and uses simulated conversation responses.

See [verification notes](VERIFICATION.md) for live coverage and limitations.

## Open source and the official service

The [MIT License](LICENSE) permits modification, commercial use and self-hosting. Retain the copyright and permission notices in all copies or substantial portions. See the [license overview](legal/en-US/license.md).

The [User Agreement](legal/en-US/terms.md) and [Privacy Policy](legal/en-US/privacy.md) cover the official online service operated by 芯异构（福州）信息科技有限公司. Its terms do not limit MIT rights. Independent operators should provide their own disclosures reflecting their identity, relay, logging and storage practices.

Open **Settings → Terms & Privacy** for the English and Chinese documents. The build turns the Markdown files in `legal/` and the root `LICENSE` into standalone pages under `static/legal/`. No model setup is needed to read them.
