param(
    [Parameter(Mandatory=$true)][string]$BuildDir,
    [Parameter(Mandatory=$true)][string]$AssetBaseUrl,
    [Parameter(Mandatory=$true)][string]$PrivateKey,
    [Parameter(Mandatory=$true)][string]$OutputDir,
    [ValidateSet('x64','arm64')][string]$Arch = 'x64'
)
$ErrorActionPreference = 'Stop'
$build = (Resolve-Path -LiteralPath $BuildDir).Path
$key = (Resolve-Path -LiteralPath $PrivateKey).Path
$output = [System.IO.Path]::GetFullPath($OutputDir)
if (Test-Path -LiteralPath $output) { throw 'Choose a new output directory.' }
if ($output.StartsWith($build + [System.IO.Path]::DirectorySeparatorChar, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw 'The output directory must be outside the build.'
}
if ($key.StartsWith($build + [System.IO.Path]::DirectorySeparatorChar, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw 'Keep the private signing key outside the app build.'
}
$package = Get-Content -LiteralPath (Join-Path $build 'resources\app\package.json') -Raw | ConvertFrom-Json
if ($package.name -ne 'relay-room' -or $package.version -notmatch '^\d+\.\d+\.\d+$' -or
    !(Test-Path -LiteralPath (Join-Path $build 'RelayRoom.exe'))) { throw 'Invalid portable build.' }
$uri = [uri]$AssetBaseUrl
if (!$uri.IsAbsoluteUri -or $uri.Scheme -ne 'https' -or $uri.UserInfo -or $uri.Query -or $uri.Fragment) {
    throw 'Use an HTTPS asset base URL without credentials, query or fragment.'
}
New-Item -ItemType Directory -Path $output | Out-Null
$name = 'RelayRoom-' + $package.version + '-win32-' + $Arch + '.zip'
$zip = Join-Path $output $name
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($build, $zip, [System.IO.Compression.CompressionLevel]::Optimal, $false)
$url = $AssetBaseUrl.TrimEnd('/') + '/' + $name
& node (Join-Path $PSScriptRoot 'tools\release.cjs') sign $zip $package.version $url $key (Join-Path $output 'latest.json') $Arch
if ($LASTEXITCODE -ne 0) { throw 'Manifest signing failed.' }
Write-Output "Upload $name and latest.json from $output to the release host."
