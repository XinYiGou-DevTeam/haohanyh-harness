# Haohanyh Harness Privacy Policy

Original version effective December 22, 2026. The December 28, 2026 update covers plugins, the plugin marketplace and optional sync. Availability depends on the deployment. The [Plugin Marketplace Privacy Notice](./plugin-privacy.md) provides supplemental marketplace details.

芯异构（福州）信息科技有限公司 (“we”, “us”) operates the [official Haohanyh Harness online service](https://chat.567890123.xyz/). This policy explains how we process personal information and what your browser, the relay and your chosen model providers can access. The [User Agreement](./terms.md) covers use of the service.

**Chats are stored locally. Calling a remote model still transmits data.** The official website relays requests through a Cloudflare Worker. Third-party plugins may send data to approved destinations. Plugin list sync is off by default. An Anthropic-compatible interface can start uploading a file when you attach it. Optional Passkey protection covers only saved API keys for custom model providers.

## 1. How we use information

We process the information needed to connect to your selected services, return results, carry out authorized operations, respond to feedback and keep the service secure. The official website currently requires no account with us. You can leave location unset, decline key storage, skip attachments or decline workspace access and still use unrelated features. Model calls require a working model connection.

We do not separately collect or store chats, attachments, workspace files or model responses for analytics. We do not profile you or analyze private content for advertising, sell user data, or use inputs, outputs or files to train or fine-tune our models. These commitments cover our own processing. Providers may have different retention and use policies.

## 2. What stays in your browser

- **Preferences and connections.** Browser localStorage remembers language, theme, permission settings, your selected region, connection names, API endpoints, model lists and parameters. Section 3 explains how keys are handled separately.
- **Chats and files.** IndexedDB stores chats, tool results, available attachment copies, images and workspace directory handles to restore history and reopen workspaces. Text drafts are held in page memory. Closing the page cannot recall files already uploaded.
- **Site storage and cookies.** We use browser storage and session mechanisms for these features. The application sets no tracking cookies for advertising profiles. Network infrastructure may use necessary cookies or similar technology for security.

Local records generally remain until you delete them, clear site data or your browser reclaims space. Different devices, browsers, site addresses and ports can have separate records. Ending a private browsing session or losing a device can erase them. We have no server-side chat library to restore them from.

**Local plugins.** Local settings hold the index address. Separate IndexedDB storage holds scripts, sources, digests, approvals, settings, private plugin data, pending entries and sync state. Chats retain tool text and bounded card data. File-enabled plugins have separate private storage per workspace. The model key vault does not protect plugin settings or sync codes. Keep secrets out of settings and source URLs.

## 3. What API key encryption covers

By default, a custom API key entered in the web app is used only in page memory. You will generally need to re-enter it after closing or refreshing the page. Provider addresses and model preferences are saved separately.

On devices and browsers supporting WebAuthn PRF, you can enable encrypted storage in Settings → Data → Save keys in this browser. The app uses a passkey supplied by the system or authenticator to protect an encryption key. It uses AES-GCM to encrypt custom provider API keys in the current browser. The system or authenticator verifies you. We receive no fingerprint or facial templates.

**This encryption covers only the locally saved copies of those API keys.** It does not cover chats, prompts, images, attachments, workspace files, tool results, provider URLs, model settings or general preferences. Keys pasted into chats, files or connection names are outside this protection.

After unlocking, the app needs usable keys in memory to make calls. Tabs on the same site in the same browser may share access, depending on the duration and scope you choose. Disabling storage deletes encrypted browser copies. Keys may remain temporarily available on unlocked pages. Close all relevant tabs on shared devices. To revoke a key, use the provider’s controls.

Keys supplied through a local server’s environment configuration are managed by its operator, outside this browser protection.

## 4. What goes to a provider and when

- **Connections and tests.** Listing models, refreshing and testing connections send authentication and necessary request details to the selected endpoint. Protocol detection sends test material and can generate actual test images.
- **Chats and attachments.** Your selected model service may receive the current prompt, relevant history, system instructions, filenames, file contents or identifiers, date, language and a region you set. In Chat or Advanced mode with an Anthropic-compatible interface, **selecting a file can start an upload to the provider’s file API before you press Send.** Removing it from a draft cannot guarantee deletion of a received copy.
- **Images and multiple models.** Prompts, reference images and related context may go to different chat and image providers. Continuous image generation may resubmit reference images on subsequent turns. When a provider returns a temporary image URL, your browser may retrieve it directly, sharing necessary network information with the image host.
- **Workspaces.** After you authorize a folder, its name, filenames, relative paths, text excerpts and tool results may be sent to your model as context. Read-only operations can run even under Ask every time. Full access also permits writes without separate prompts. Only grant access to folders needed for the task.

**Changing models, resuming a conversation or retrying can send previous context again.** Ensure you have a lawful basis to share another person’s information. Avoid unnecessary sensitive personal information, trade secrets and credentials.

**Plugin traffic.** Browsing an index, inspecting a source or checking for updates on first use contacts the respective host, which can receive network information such as your IP address. Once approved, a plugin can use its granted access to read or change workspace files, send data to approved HTTPS origins, submit its own text to the selected model at possible cost, or propose a draft. Tool text can reach providers in chat or summary requests. Path filters cannot identify every secret inside a file. Limit access to necessary folders and trusted sources and check recipients’ privacy and deletion policies. The supplemental categories, retention and deletion details appear in the [Plugin Marketplace Privacy Notice](./plugin-privacy.md).

**Optional list sync.** When enabled or paired, the configured HTTPS service receives public plugin IDs, sources, versions, SHA-256 digests, desired switches, operation types, random device and operation IDs, installation generations and logical clocks. A code sent in a request header gives its holder read and write access. The Worker uses a derived identifier for Cloudflare Workers KV list, operation, expiry and revocation records. Rate limiting temporarily uses an IP address or list identifier. Sync records exclude the raw code, scripts, settings, permissions, private plugin data, chats, workspace paths and model keys. Processing locations depend on the operator and infrastructure. Self-hosted builds may disable sync or select another service.

## 5. Official relay, local use and other deployments

**Official website.** For HTTPS providers, the browser normally sends requests through our Cloudflare Worker. The Worker temporarily processes the destination, API key, request body and response to authenticate, forward requests and return results. The browser-to-Worker and Worker-to-provider connections use separate encrypted links. The relay has access to request data during processing.

**Logs and retention.** Logging and retention depend on deployment and infrastructure settings. The model relay code does not store provider keys, request bodies or responses in the sync database. If an upstream connection fails, the code can output an error name and message with the API key masked to the runtime for troubleshooting. Emitting a diagnostic is separate from enabling persistent log collection.

Cloudflare may still process technical information, including IP addresses, request times, paths, status codes and traffic volumes, or keep necessary records to deliver, secure and operate its network. See the [Cloudflare Privacy Policy](https://www.cloudflare.com/privacypolicy/). We cannot promise that no records exist anywhere along the network path.

**Local and independent installations.** The local build can use a gateway on your machine. Static builds and some local endpoints can connect directly from your browser. Self-hosted and modified instances may use different gateways, storage and logging. Check with the actual operator. Using the open source code alone does not sync chats to our official site.

## 6. Third parties and processing locations

The API endpoint you choose may belong to a model provider or an intermediary that forwards requests. Check the recipient, processing regions, retention period, training choices and deletion options before connecting. A provider may keep requests, files and usage records under its terms. Our commitments cannot replace that provider’s policy.

Local copies reside on your device. Cloudflare, models and relay providers may process data outside your country or region. Consider whether the material is suitable for those services before sending it. We will provide additional notices, obtain separate consent or meet other cross-border requirements where required by law. This policy alone does not replace those procedures.

We do not disclose or share your personal information beyond what is needed for the functions you choose, our legal obligations or your authorization. Where disclosure is legally required, we verify the requirement and limit the scope to what is necessary.

## 7. Backups, deletion and revoking access

Review or delete chats in the chat list. Edit or remove connections under Settings → Models & API. Under Settings → Data, export chats, images and model settings separately or follow the prompts to clear local data. You can also clear site storage in your browser. Back up existing records before importing chats, which may replace them.

**Model exports exclude keys by default.** If you choose to include keys, the app’s JSON and CC Switch SQL exports contain custom keys in plain text. Magpie backups use a separate export password. Passkey protection does not extend to exported files. Check chats, files, tool results and credentials before sharing a backup.

To withdraw workspace access, stop related tasks, remove the folder from the list and revoke site permissions in your browser as needed. Switching chats does not stop background work. Clearing local data cannot undo file operations or automatically erase independent backups, system passkeys or data received by providers. Manage each copy with the relevant device or service.

**Removal and retention.** Chat ZIPs exclude plugin packages, card data, private storage, configuration and grants. Clearing chats leaves installations in place. Disabling retains data. Uninstalling removes local code and approval, retains settings and lets you delete private data. Remote uninstall preserves local data. Clear site storage to remove local copies. Separate JSON exports contain shareable list fields and remain under your control. Stopping sync clears local pairing, queued changes and pending entries from that list. Installed plugins and independent imports remain. After successful rotation, pair other devices again. Retry failed migrations. Changes and revocation may take over 60 seconds to propagate. This implementation expires lists and operations 180 days after list creation. Stopping or rotating does not immediately erase remote records or remove copies already downloaded or exported.

## 8. Security, feedback and your rights

We maintain transport and key protection and address faults and security issues. If a personal information incident occurs, we will take prompt remedial steps and meet applicable notification and reporting requirements.

You may request access, copies, correction, completion or deletion of personal information we process. Where applicable you may request transfer, restrict or object to processing, withdraw consent or ask us to explain our practices. Withdrawing consent does not affect lawful processing already carried out on that basis. We can guide you through local controls but cannot remotely read or delete information held only in your browser.

Contact 芯异构（福州）信息科技有限公司 at [lmj-mc@outlook.com](mailto:lmj-mc@outlook.com). We receive your email address, description and any material you provide to verify necessary details, resolve the issue and respond. Redact materials and omit API keys, full private chats and unrelated identity documents. We retain correspondence only as needed to handle requests, resolve disputes or meet legal requirements, then delete or anonymize it. We will respond promptly as required by law and explain any refusal.

## 9. Minors and policy updates

Minors should read this policy and use the service with a guardian. Do not submit personal information of children under 14 without guardian consent and appropriate safeguards. Guardians who suspect improper handling of a child’s information can contact us at the email above.

We publish revisions and effective dates under Settings → Terms & Privacy. We will draw attention to material changes in purposes, data categories, recipients or rights and obtain fresh consent where required.
