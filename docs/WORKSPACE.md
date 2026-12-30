# Relay Room 2.1

A Windows desktop workspace for cloud AI teams, project planning and reviewed code changes.

## Start

Extract the complete Windows ZIP and run **RelayRoom.exe** from its folder. Open **Settings** to enter API keys and model IDs for OpenAI, Claude, Gemini or an HTTPS OpenAI-compatible endpoint. Consumer subscriptions do not automatically include API credits. **Try the demo** works without keys.

Open **Project studio** to create a project from a software, Roblox, research or UI template. The existing workspace is migrated into the initial project. Use the project selector to switch projects.

## Project studio

- **Dashboard** stores shared memory and a task board. Assign tasks, move them between states, or delegate them into a new chat.
- **Agents** sets provider roles and custom instructions, saves team presets, and enables planning, multiple review rounds or automatic routing. Routing uses role matches and configured prices. It may select fewer providers for short requests.
- **Changes** shows proposed file or Studio edits with a line diff. Approve, reject or undo changes. File writes check the original content and project root. Studio changes require a second action in the Studio widget.
- **Usage** records reported token counts and estimated costs. Enter current input and output prices per million tokens for each model. The optional project budget reserves estimated costs before calls and requires prices for each provider. It is a local estimate and cannot guarantee the provider’s final bill.
- **Tools** includes the project explorer, static import viewer, Git and Rojo command presets, Roblox prompts, service connections, notifications, accent color and backups.

Open **Editor** in the top bar for a split-screen text editor. Choose a project root in **Project studio → Tools**, then open a file. Attach the buffer to chat or propose it for approval. Save open editor buffers in VS Code before applying a disk change to avoid conflicts. You can also propose a fenced code block from a synthesis.

Chats are searchable and pinnable. Ctrl+K focuses search and Ctrl+N starts a conversation. Draft comparisons and activity timelines appear under each response. Memory is included in future project runs; use **Add to project memory** to review a synthesis before saving it.

## VS Code and Roblox Studio

The portable build includes an **Integrations** folder.

1. In VS Code, use **Extensions: Install from VSIX** and select `relay-room-1.0.0.vsix`.
2. Close Studio and copy `RelayRoom.rbxmx` to `%LOCALAPPDATA%\Roblox\Plugins`, creating the folder if needed. Reopen Studio and open the Relay Room widget from Plugins.
3. In Relay Room, open **Workflow & integrations**, enable the local bridge and copy its temporary token. In VS Code run **Relay Room: Pair Local Bridge**. In Studio paste the token into the widget.
4. Send a selection from VS Code or select a script in Studio and choose **Send selected script**. Studio can also send a script inventory.
5. For Studio edits, request a complete replacement in a fenced code block, choose **Propose Studio edit** in the chat, review and approve it in **Changes**, then select the same script and choose **Apply approved edit** in Studio. The plugin checks the original editor text.

Studio may request HTTP and script permissions. The bridge listens on 127.0.0.1:32147 only while enabled and uses a new token each time it starts. Re-pair after restarting it. Disable it when finished.

## Connections

The **Tools** page offers clipboard handoffs for GitHub, Drive, Teams, Discord, Figma, Notion and Linear. Optional API connections provide GitHub issue creation, Linear issue creation, Notion child-page creation, Drive text uploads and Figma file inspection. Configure a token with the appropriate permissions and enter the target repository, team ID, parent page ID, folder ID or Figma file key. Drive requires an OAuth access token supplied by you and may need renewal. There is no automatic OAuth sign-in.

Teams and Discord support HTTPS webhooks. Configure the webhook URL, then choose **Send draft**. External writes show a confirmation before sending. Outlook drafts use the default Windows mail application; set Outlook as default to use it. No email is sent automatically.

## Commands, data and backups

The command runner is noninteractive. Enter a command in **Tools → Terminal & Git** and confirm the exact command and working directory. Commands can change files or contact remote services. Git commits, branches and pull requests require the relevant local tools and credentials. AI responses never execute commands automatically.

API keys, service tokens and webhook URLs are encrypted with Electron secure storage on Windows. Chats and project content are stored locally in plain text. Prompts, memory, attachments, drafts and reviews are sent to the selected cloud providers during a run. Review sensitive content before sending it.

The app saves a daily workspace snapshot under its user-data directory. Use **Export backup** and **Import backup** to move project data. Imports create new projects and omit credentials, local paths and pending edits. Full daily snapshots include device-encrypted credentials and are intended for local recovery.

## Development

Install Node.js and pnpm, then run

```powershell
pnpm install
node node_modules/electron/install.js
pnpm start
pnpm test
./build-portable.ps1
```

The build script creates a versioned Windows folder and refuses to overwrite an existing build. Rebuild the Studio plugin with `./build-roblox-plugin.ps1`. Repackage the VS Code extension from `integrations/vscode` with the VS Code extension packaging tool if its source changes.

## Automatic updates

Open **Updates** in the top bar. Set the HTTPS manifest URL and the publisher's Ed25519 public key, then save. Verify the key with the publisher through a trusted channel. The app checks on startup and every six hours, downloads newer signed packages, and can install them when you close the app. You can disable automatic checks or installation on exit and use **Restart and install** manually.

This distribution has no hosted release channel configured. A publisher must host a signed `latest.json` and its ZIP over HTTPS. The updater verifies the manifest signature, target platform, version, package size and SHA-256 before installing. It replaces the portable app folder after exit and keeps the previous folder beside it. Workspace data remains in the user-data directory. The installation folder's parent must be writable. Close any files opened inside the app folder before updating.

### Publish a release

From the source folder, install dependencies as above. Generate a key pair once, using a private path outside the project.

```powershell
node tools/release.cjs keys C:\secure\relay-signing
node tools/release.cjs channel https://github.com/OWNER/REPO/releases/latest/download/latest.json C:\secure\relay-signing.public.pem
```

Keep the private key secure and out of source control and releases. The channel command writes only the public key and feed URL into `update-channel.json`. Rebuild the app to bundle that channel. Alternatively, users can configure it in Updates.

For each release, increment `package.json`'s version, build with `./build-portable.ps1`, and create the signed assets.

```powershell
./make-update.ps1 -BuildDir .\RelayRoom-2.2.0-Windows `
  -AssetBaseUrl https://github.com/OWNER/REPO/releases/download/v2.2.0 `
  -PrivateKey C:\secure\relay-signing.private.pem -OutputDir .\release-2.2.0
```

Upload the generated ZIP and `latest.json` to that release. The feed URL should point to the latest release's manifest. Replace the example owner, repository, versions and paths with your own. The script defaults to x64; pass `-Arch arm64` for an ARM64 build. Keep using the same signing key for future releases. A different key requires users to verify and configure the new public key.

Update logs, cached packages and installer plans live under the app's user-data `updates` directory. Failed installs attempt to restore the previous folder. Old application backups and cached packages are retained for recovery and can be removed manually after verifying the new version.

## Verification

Automated tests cover provider request construction, collaboration, routing, budgets, diffs, service request construction and the local bridge. Live provider accounts, service permissions, installed editors and Roblox Studio runtime behavior require testing in your environment.
