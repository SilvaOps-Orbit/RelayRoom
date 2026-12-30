# Relay Room

**Work in progress · Windows desktop application · v2.4.0**

Relay Room brings cloud AI assistants into one desktop workspace for planning, drafting, reviewing and combining work. Built by [EchoOps](https://github.com/SilvaOps-Orbit) to increase productivity and consolidate AI tools.

The app runs locally while model requests go to your configured providers. It requires provider API credentials for live AI calls. The demo works without credentials.

## Screenshots

### First-run welcome and account setup
![Welcome screen](docs/screenshots/01-welcome.png)

### Collaboration workspace
![Collaboration workspace](docs/screenshots/02-workspace.png)

### Simulated collaboration
![Demo collaboration](docs/screenshots/03-collaboration-demo.png)

### Project studio
![Project studio](docs/screenshots/04-project-studio.png)

## Install on Windows

### Download the app

Open [the latest GitHub release](https://github.com/SilvaOps-Orbit/RelayRoom/releases/latest) and download `RelayRoom-VERSION-Setup-x64.exe` when available. Run the installer to install for your Windows user account. It creates a Start menu shortcut and offers an optional desktop shortcut. Windows may display a SmartScreen warning because the installer is not code-signed.

For a portable installation, download `RelayRoom-VERSION-win32-x64.zip`, extract the entire archive to a writable folder, and run `RelayRoom.exe`. The app checks the signed GitHub release feed and can install verified updates when it closes.

### Run from source

For a source installation, install Node.js 22 or newer, Git and pnpm. Open PowerShell in the project folder after cloning.

```powershell
git clone https://github.com/SilvaOps-Orbit/RelayRoom.git
cd RelayRoom
corepack enable
pnpm install
node node_modules/electron/install.js
pnpm start
```

If Corepack is unavailable, install pnpm using its official installation instructions. To produce a portable Windows build, run the following from the project folder.

```powershell
./build-portable.ps1
```

Extract the complete portable ZIP if one is provided by a release and run `RelayRoom.exe` from the extracted folder. The build script creates a versioned folder and refuses to overwrite an existing build.

## First setup

1. Select **Continue to workspace** on the welcome screen. Account services can be configured later.
2. Open **Settings**, enable OpenAI, Claude, Gemini or a custom HTTPS OpenAI-compatible provider, and enter each API key and model ID. Provider API billing is separate from consumer subscriptions.
3. Select providers and send a prompt, or choose **Try the demo** for simulated responses.
4. Open **Project studio → Tools** to choose a project folder. Create projects and set up roles, memory, tasks and budgets in the other tabs.
5. For email, GitHub and Apple accounts, follow [Account service setup](docs/ACCOUNT_SETUP.md). A Supabase project is required and is not included.

## Features

- **AI collaboration** runs parallel drafts, optional peer reviews and lead-model synthesis. Compare outputs and inspect activity timelines.
- **Chat history** supports saved conversations, search, pinning, deletion, file attachments and keyboard shortcuts.
- **Project studio** offers software, Roblox, research and design templates, project switching, shared memory, task boards and delegation.
- **Agent customization** includes roles, instructions, team presets, planning, review rounds and automatic routing.
- **Change review** provides file and Studio proposals, diffs, approval, rejection and undo. The split-screen editor can attach buffers or propose changes.
- **Usage controls** show reported tokens and estimated costs with configurable prices and optional local budget limits.
- **Developer integrations** include a VS Code extension, Roblox Studio plugin, local pairing bridge, project explorer, static import viewer and Git/Rojo command presets.
- **Workflow integrations** include configurable GitHub, Linear, Jira/Confluence, Drive, Figma, Teams and Discord connections and Outlook drafts. See the workspace guide for setup and limitations.
- **Appearance** defaults to dark mode, with a light-mode option and project accent customization.
- **Accounts** support email/password, GitHub and Apple through configurable Supabase authentication. First-run creator links are editable.
- **Updates** support signed HTTPS release manifests, automatic checks and downloads, and optional installation on exit. A publisher must configure a release channel first.
- **Local data** includes encrypted provider credentials, daily snapshots and portable project backup import/export.

## Integrations and updates

Read the [workspace guide](docs/WORKSPACE.md) for VS Code and Roblox installation, service permissions, commands and backups. The [release guide](docs/RELEASES.md) explains GitHub Actions, signing and automatic updates. Integration packages are under `integrations/` and are also included in the portable build.

The local bridge binds to loopback while enabled and uses a temporary pairing token. Review changes and external writes before approving them. Update publishing requires an Ed25519 signing key kept outside the repository.

## Example workflow

1. Create a project in **Project studio** and save its goals and conventions in shared memory.
2. Configure the team under **Agents**, then start a conversation with a task or attach a relevant file.
3. Expand the independent drafts, peer reviews and synthesis to inspect the team's work.
4. Propose a code change from the response or editor. Review the diff under **Changes** before approving it.
5. Check **Usage** for token counts and estimated costs. Use **Tools** to connect VS Code or Roblox Studio and manage project files.

## Release downloads

Get the latest Windows x64 portable build from [GitHub Releases](https://github.com/SilvaOps-Orbit/RelayRoom/releases/latest). Extract the entire ZIP before launching `RelayRoom.exe`. The app checks the signed release channel at startup and periodically, and can install verified updates when it closes.

## Task scheduling and token usage

Use **Task queue** to choose serial or parallel execution, set per-project limits, and handle provider quotas. Queue tasks directly from the project dashboard or a chat. See the [queue guide](docs/QUEUE.md).

## Storage

Chats are saved incrementally in SQLite and project memory is stored separately. Existing JSON workspaces migrate automatically, with the original retained. See the [storage guide](docs/STORAGE.md) for backups and limitations.

## Privacy and costs

Chats and project content are stored locally in plain text. Credentials and account sessions use operating-system secure storage where available. Selected prompts, attachments, project memory and collaboration outputs are sent to the configured model providers. Provider calls may incur charges. Account sign-in currently provides identity only and does not sync workspace data.

## Development and tests

```powershell
pnpm test
./build-roblox-plugin.ps1
./build-portable.ps1
```

Tests cover provider requests, collaboration, routing, budgets, diffs, service requests, the local bridge and update verification. Live provider accounts, OAuth, installed editors and Roblox Studio require environment-specific testing.

## Project links

- [Creator GitHub](https://github.com/SilvaOps-Orbit)
- Portfolio and Ko-fi links will be added when available.

This project is under active development. Please review the source and setup guide before using it with sensitive projects.
