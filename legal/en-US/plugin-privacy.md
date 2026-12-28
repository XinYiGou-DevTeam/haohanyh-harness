# Haohanyh Harness Plugin Marketplace Privacy Notice

Updated and effective December 28, 2026.

This notice supplements the [Privacy Policy](./privacy.md) and describes data handling for the plugin marketplace, indexes, scripts and optional sync. It does not replace the privacy policies of plugin authors, model providers, plugin servers or other third parties.

## 1. Controllers and scope

芯异构（福州）信息科技有限公司 controls marketplace functions in the official online service. A self-hosted or modified deployment may have another operator. Plugin authors and services used by plugins may be independent controllers. Read their notices before approving access.

## 2. Information during browsing and installation

- Browsing an index requests public JSON from its address. The index host may receive an IP address, request time, path, response status and necessary network information.
- Inspecting or downloading a script requests the script address. Its host may receive similar network information and can know that the resource was requested.
- The app stores index addresses, scripts, sources, versions, SHA-256 digests, installation state, approvals, settings, private plugin data and pending entries in the current browser’s localStorage or IndexedDB.
- After approval, a plugin can read or change the workspace, send data to approved HTTPS destinations, submit plugin text to the current model or create cards and drafts. Each recipient handles the data under its own policy.

Plugin tool text, cards and bounded results may remain in local chat history and may later be sent to your selected model in chat or summary requests. Plugin private data is separate from the model key vault. Passkeys do not automatically protect plugin settings, scripts or sync codes.

## 3. Optional list sync

When sync is enabled or paired, the configured HTTPS sync service may receive public plugin IDs, sources, versions, SHA-256 digests, desired switches, operation types, random device and operation IDs, installation generations and logical clocks. The sync code is sent in a request header. Anyone holding it can view and edit the list.

Sync records do not include the raw code, plugin scripts, settings, approvals, private plugin data, chats, workspace paths or model keys. The operator may still record IP addresses, times, rate-limit information and necessary security logs. This implementation expires lists and operation records 180 days after list creation. Stopping sync or regenerating a code does not immediately delete copies that were downloaded, exported or backed up. Revocation can take more than 60 seconds to propagate.

## 4. Purposes, basis and sharing

We process this information to provide index browsing, integrity checks, installation management, updates, sync, troubleshooting and security. We do not use plugin scripts, settings, tool text or workspace content for our model training and do not sell user data. Third-party plugin and service processing can exceed our control. Authors should explain their purposes, data categories, recipients and retention in their own notices.

Cloudflare, network infrastructure or sync operators may process technical information outside your country or region. Choose sources, workspaces and services according to the sensitivity of your content and check cross-border and deletion options.

## 5. Retention and deletion

Clearing site data can remove browser copies, settings, approvals and sync state. It cannot recall data already sent to third parties or delete copies held by another device, author or provider. Uninstalling removes local code and grants and normally retains settings. The app offers a choice to delete private plugin data. Clearing chats does not automatically uninstall plugins.

Manage sources, inspections, approvals, disabling, uninstalling, private data, exports and sync in the app. An exported list can contain public sources, versions and digests. You control its storage and deletion.

## 6. Your rights and contact

For personal information we control, you may request access, copies, correction, completion, deletion, restriction, withdrawal of consent or an explanation of processing where law allows. We cannot remotely read or delete information kept only in your browser. We may verify the scope and security of a request.

Contact 芯异构（福州）信息科技有限公司 at [lmj-mc@outlook.com](mailto:lmj-mc@outlook.com). Include the plugin, source, time and request, and redact keys, sync codes, full chats and unrelated identity materials. We handle requests within applicable deadlines and explain any refusal.

## 7. Updates

When purposes, data categories, recipients or user rights materially change, we publish a revised version and effective date on the terms page and seek consent again where required by law.
