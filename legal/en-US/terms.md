# Haohanyh Harness User Agreement

Original version effective December 22, 2026. The December 28, 2026 update covers plugins, the plugin marketplace and optional sync. Availability depends on the deployment. Marketplace details appear in the [Plugin Marketplace Terms](./plugin-market.md), [Plugin Developer Agreement](./plugin-developer.md), [Plugin Content and Safety Rules](./plugin-safety.md) and [Plugin Marketplace Privacy Notice](./plugin-privacy.md).

Welcome to Haohanyh Harness. We want to give people another way to use AI. Connect a browser to models you trust and work on creative projects, research and development in your own environment. We publish our source code and welcome you to study, improve and share it.

## Our Purpose

**We believe that openness creates more possibilities and choice advances technology.**

Haohanyh Harness comes from our passion for the internet, open source software and artificial intelligence. Through our technical work and continued exploration, we hope to offer the internet a lightweight, open and free AI agent that respects user privacy. We want every user to choose the models they trust, the tools they need and the way they prefer to work.

We have opened the complete project source code to everyone. We hope it can be a starting point for more developers exploring artificial intelligence, and that it can make a small, sincere contribution to the development of AI.

**Offer the internet one more choice, and contribute one more possibility to artificial intelligence.**

This is the purpose behind creating Haohanyh Harness.

**Please pay particular attention to third-party charges, attachment uploads and workspace permissions.** The software and official website are currently free. Model calls can cost money, selecting an attachment can start an upload, and full access lets the agent change files directly. Read this agreement and the [Privacy Policy](./privacy.md) before choosing which features to use.

## 1. Who provides the service

芯异构（福州）信息科技有限公司 (“we”, “us”) operates the [official Haohanyh Harness online service](https://chat.567890123.xyz/). Our research department, 芯异构公司人工智能与区块链基础前沿技术研究部, leads development and maintenance under the team name 芯异构（浩瀚银河）团队. You may also see the name Haohanyh AI in the interface.

This agreement governs your use of the official online service. Please use it only if you understand and accept this agreement. If you disagree, stop using the official service. The [MIT License](./license.md) governs downloading, modifying and self-hosting the open source code. Check who runs any third-party deployment and review that operator’s terms.

## 2. Features and eligibility

Our lightweight browser agent lets you manage model connections, chat, generate images, call tools and work with authorized folders. Availability depends on your browser, device, deployment, model capabilities and upstream services. You currently need no account with us. You will need to configure a model service to make model calls.

Act within your authority. If you represent an organization, obtain permission and follow its confidentiality and data requirements. Minors should read these terms and the Privacy Policy with a guardian, obtain any legally required consent and meet their provider’s age requirements before using the relevant features.

## 3. Providers and charges

You choose your model provider or intermediary. Check its endpoint, key permissions, pricing, data practices and content rules. Only use API keys you are authorized to use. Keep them out of chats, screenshots, public repositories and shared backups. If a key may have been exposed, revoke or replace it with the provider immediately.

**We currently charge no fee for the software, the official website or connecting third-party models.** Model providers and intermediaries may charge you directly. Protocol detection makes actual model calls, including test generation for image models. Multiple agent steps, continuous image generation and retries can trigger multiple charges. Requests already submitted may run and incur charges even after you press Stop. Check usage and task status with your provider before retrying.

If we offer our own model calls in the future, they may include a free allowance or separately priced services. We will describe the service, prices and rules before charging and let you decide whether to use it. Current use will not automatically become a paid subscription.

## 4. Attachments and workspace access

In Chat or Advanced mode with an Anthropic-compatible interface, **selecting an attachment can start uploading it before you press Send.** Continuing a conversation after switching connections can send earlier context to the new provider. Check that you have permission to share the relevant material before adding a file or switching connections.

After you authorize a workspace, the agent can list folders, read text and send directory names, relative paths, file excerpts and tool results to your chosen model. Select only the folder needed for the task. Keep credentials, personal records and confidential material outside it.

- **Ask every time** asks before creating, overwriting or editing files. Listing folders and reading files can proceed without a separate prompt.
- **Full access** lets the agent create, overwrite or edit files within the authorized workspace without asking each time. Back up important files or use version control and review the resulting changes.

To end access, stop relevant tasks, remove the workspace and revoke site permissions in your browser as needed. Switching chats does not stop background tasks. Revoking access cannot undo completed writes or recall delivered requests.

**Third-party plugins.** Review the script source, digest, tools, file and network permissions and model costs. Plugins may be written by third parties or AI. Isolation, path filtering and digest checks have limits and cannot guarantee safe code. File contents may leave your device through tool results, network calls or model requests. Ensure you can share them and back up your files. Full access waives write prompts only for authorized file operations in that chat. Page model calls require cost confirmation. Tools can also incur separate charges. You send any proposed draft yourself. Stopping or uninstalling cannot undo operations already submitted. Marketplace distribution, developer submissions and safety handling are governed by the [Plugin Marketplace Terms](./plugin-market.md), [Plugin Developer Agreement](./plugin-developer.md) and [Plugin Content and Safety Rules](./plugin-safety.md).

**List sharing.** Optional sync requires a configured deployment. Protect your sync code because holders can view and modify the list. Retry failed rotations. Revocation can take over 60 seconds to propagate. Stopping unpairs this browser. This implementation retains remote records for 180 days from list creation. New entries from imports or sync require local review and approval. See the [Privacy Policy](./privacy.md).

## 5. Lawful and safe use

When using the service in mainland China, follow the applicable laws and regulations of the People’s Republic of China. Elsewhere and when self-hosting, follow applicable laws, including those that apply where you use or operate the service or serve users. Independent operators are responsible for their own security, personal information protection and content obligations.

Do not use the official service for unlawful activities, infringe privacy or intellectual property, misuse credentials, bypass access controls, abuse the relay, disrupt operations or distribute illegal content. To address abuse or security risks we may limit requests or suspend affected features as necessary and take legally required action. You may request a review by email.

## 6. Inputs, outputs and AI risks

You retain your existing rights in submitted material. Make sure you can use it and send it to your chosen services. We process it only to fulfill your requests and legal obligations. Providing the tool gives us no ownership of your work. We do not use your content to train our models.

Rights in generated material and conditions for commercial use depend on applicable law, third-party rights and the model service terms. **The MIT License on the software does not determine copyright or commercial use rights in model outputs.** We cannot guarantee originality, uniqueness or fitness for a specific purpose.

Models may invent facts, generate faulty code or misunderstand instructions. Verify results before publishing, running code or making decisions. Consult qualified professionals on important medical, legal or financial matters. Follow applicable labeling rules when publishing generated material. Do not unlawfully remove, falsify or conceal AI labels.

## 7. Open source and branding

Under the [MIT License](./license.md) you may use, copy, modify, merge, publish, distribute, sublicense, sell copies of or self-host the software, including for commercial purposes. Include the copyright and permission notices in all copies or substantial portions of the software.

The conditions for the official service do not narrow the software rights granted by MIT. Third-party components, models and icons remain subject to their respective licenses and rights. Do not use names, marks or advertising to falsely suggest that we operate or endorse an independent deployment.

## 8. Maintenance, changes and responsibility

We maintain the official service on Cloudflare Workers, improve transport and local key protection, address faults and security issues, and provide reasonable technical support for the open source project. Networks, infrastructure, provider APIs and maintenance may cause delays, outages or changes. We will make reasonable efforts to restore service and, where feasible, give advance notice of material changes or closure so you can back up data.

**Chats and images are stored primarily in the current browser.** Clearing site data, reinstalling a browser, replacing records through import or losing a device may permanently erase them. Back up chats, images and model settings separately and protect exported files. We cannot restore material stored only on your device from our servers.

Each party is responsible under applicable law for its own conduct. Contact the relevant provider about its failures, fees or disputes. We will offer reasonable assistance with our part of the service. The MIT warranty and liability terms apply to the licensed software. Nothing here excludes non-waivable liability or limits your statutory consumer rights.

## 9. Updates, disputes and contact

When features, operations or laws change, we will publish revised terms and effective dates in Terms & Privacy. We will draw attention to material changes affecting your rights and seek separate consent where required.

The laws of mainland China govern this agreement, subject to applicable mandatory protections. You may discuss a dispute with us, bring a claim in a court with jurisdiction or pursue other lawful remedies.

For technical support, fault reports, infringement complaints or review requests, contact 芯异构（福州）信息科技有限公司 at [lmj-mc@outlook.com](mailto:lmj-mc@outlook.com). Describe the issue, time and essential steps to reproduce it. Redact evidence and omit API keys, full private conversations and unrelated personal details.
