# Haohanyh Harness Plugin Content and Safety Rules

Updated and effective December 28, 2026.

These rules apply to plugins submitted to, displayed in or distributed through the Haohanyh Harness marketplace. They form part of the [Plugin Marketplace Terms](./plugin-market.md) and the [Plugin Developer Agreement](./plugin-developer.md).

## 1. Prohibited plugins and content

Do not submit, distribute or hide any of the following:

- stealing, guessing, collecting or exporting API keys, passwords, sync codes, cookies, tokens, private keys or other credentials
- bypassing access controls for the app, operating system, network, workspace or third-party services
- undisclosed networking, tracking, fingerprinting, ad injection, persistence or remote code downloads
- unauthorized deletion, encryption, overwriting, tampering or bulk export of files or damage to devices, services or data
- malware, miners, backdoors, supply-chain attacks or obfuscation intended to hide behavior
- fraud, phishing, harassment, hate, violence, sexual exploitation, unlawful trade or content that harms minors
- content that infringes copyright, trademarks, trade secrets, privacy or other third-party rights
- presenting a plugin name, icon, description or page as an official Haohanyh Harness plugin without permission

We assess cases under applicable law and security risk. We may restrict access, pause distribution or preserve necessary evidence without advance notice for illegal or high-risk content.

## 2. Least privilege

A plugin may request only the permissions needed for its described feature. File permissions should state folder and file-type scope. Network permissions should list destinations, purposes and possible data. Model permissions should explain text sources, call frequency and possible charges. Draft permissions may propose content but cannot send it for the user.

Do not describe permissions vaguely as “required for normal operation”. Do not add undisclosed destinations or actions in later updates. If a feature change expands permissions, raise the version and require another user review and approval.

## 3. User safety

Before installing, users should check the source, version, digest, code description and permissions, select only needed workspace folders and back up important files. Users should review network requests, model input, charges and file changes. Sandboxing and digest checks do not replace code review or guarantee that every secret or malicious behavior is found.

Any plugin can depend on a changed third-party service. Watch source changes and update notices. Disabling or uninstalling cannot recall completed network requests, model calls, file changes or third-party copies.

## 4. Reports and enforcement

Report malicious code, undisclosed traffic, incorrect permissions, infringement or vulnerabilities to [lmj-mc@outlook.com](mailto:lmj-mc@outlook.com). Include the plugin ID, version, source, digest, risk and reproduction steps. Remove live credentials, personal data and unnecessary file contents.

We may perform static checks, digest checks, permission checks, source checks and limited human review. Results are not a security certification. For high-risk issues we may pause an index, block downloads, show warnings, require remediation or remove a plugin. Ask for a review at the address above if you believe an action is mistaken.

## 5. Updates

We update these rules for new threats, legal requirements and plugin capabilities. Material changes are published with a version and effective date. Review the current version before continuing to use the marketplace.
