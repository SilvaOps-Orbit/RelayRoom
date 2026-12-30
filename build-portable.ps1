$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$dist = Join-Path $root 'node_modules/electron/dist'
$version = (Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Use a stable version number.' }
$target = Join-Path $root ('RelayRoom-' + $version + '-Windows')
if (!(Test-Path (Join-Path $dist 'electron.exe'))) { throw 'Install Electron first using the README instructions.' }
if (Test-Path $target) { throw 'The versioned build folder already exists. Move it before building again.' }
Copy-Item -LiteralPath $dist -Destination $target -Recurse
Rename-Item -LiteralPath (Join-Path $target 'electron.exe') -NewName 'RelayRoom.exe'
$appDir = Join-Path $target 'resources/app'
New-Item -ItemType Directory -Path $appDir | Out-Null
foreach ($name in @('package.json','main.cjs','preload.cjs','providers.cjs','bridge.cjs','workspace.cjs','features.cjs','services.cjs','updater.cjs','update-core.cjs','update-channel.json','install-update.ps1','workspace-store.cjs','job-queue.cjs','queue-runner.cjs','token-policy.cjs','queue-ui.js','account.cjs','auth-core.cjs','auth-config.json','branding.json','account-ui.js','index.html','app.js','workspace-ui.js','updates-ui.js','style.css')) {
    Copy-Item -LiteralPath (Join-Path $root $name) -Destination $appDir
}
Copy-Item -LiteralPath (Join-Path $root 'README.md') -Destination $target
$integrationDir = Join-Path $target 'Integrations'
New-Item -ItemType Directory -Path $integrationDir | Out-Null
Copy-Item -LiteralPath (Join-Path $root 'integrations/vscode/relay-room-1.0.0.vsix') -Destination $integrationDir
Copy-Item -LiteralPath (Join-Path $root 'integrations/roblox/RelayRoom.rbxmx') -Destination $integrationDir
Write-Output "Portable build created at $target"
